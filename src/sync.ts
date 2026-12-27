import { checkUnit, Key, mergePacks, newId, PackUnit, readKey, sumOf, Unit } from "./units";
import { Wire } from "./wire";

export interface Peer {
  id: string;
  name: string;
}
export interface Entry {
  sum: string;
  /** When it was last changed, in milliseconds. */
  at: number;
}
/** The packs on this device. */
export interface Store {
  /** Makes sure that every pack has an id of its own. */
  prepare(): Promise<void>;
  index(): Map<Key, Entry>;
  get(key: Key): Unit | undefined;
  /** Writes it, and creates it if it isn't there yet. `replaced` keeps the old text in the trash. */
  put(key: Key, unit: Unit, replaced: boolean): Promise<void>;
  remove(key: Key): Promise<void>;
}

/** A device to sync with. `base` is what both had when they were last the same. */
interface Partner {
  name: string;
  last: number;
  base: Record<Key, string>;
  packs: Record<Key, PackUnit>;
}
export interface Memory {
  /** This vault on this device. */
  device: string;
  partners: Record<string, Partner>;
  /** What was deleted here, and when. */
  gone: Record<Key, number>;
}
export function readMemory(saved: unknown): Memory {
  const m = saved as Partial<Memory> | null;
  return m && typeof m === "object" && typeof m.device === "string" ? { device: m.device, partners: m.partners ?? {}, gone: m.gone ?? {} } : { device: newId(), partners: {}, gone: {} };
}

export interface Offer {
  id: string;
  name: string;
  minecraft: string;
  loader: string;
  version: string;
  mods: number;
  configs: number;
  versions: number;
}
export type Bundle = { id: string; units: Record<Key, Unit> };
export type Answer = "no" | "new" | "update";

export type SyncState = "absent" | "off" | "asked" | "waiting" | "syncing" | "synced" | "failed";
export interface Device extends Peer {
  state: SyncState;
}

interface Session extends Peer {
  /** The vault over there, once it said hello. */
  device: string;
  wants: boolean;
  running: boolean;
  again: boolean;
  failed: boolean;
  /** Sum over everything, from when both were last the same. */
  agreed: string;
  timer: number;
  /** Whether we last said that we want to sync. */
  told: boolean;
}

type Index = Record<Key, [sum: string, at: number]>;
const GIVE_UP = 60_000;
const YEAR = 366 * 24 * 3600_000;

/**
 * Keeps packs the same on two devices. The one with the smaller device id leads: it compares, merges and
 * says what to change, and the other one follows. So the two never decide about the same thing at once.
 *
 * follower → `index` → leader → `want` → follower → `give` → leader → `apply` → follower → `index` …
 */
export class Sync {
  private sessions = new Map<string, Session>();
  private work: Promise<unknown> = Promise.resolve();
  /** Pieces that come out different no matter how often they are sent. They wait for the next change. */
  private stuck = new Map<string, { pair: string; tries: number }>();
  private offers = new Map<string, { peer: string; answer: (a: Answer) => void }>();
  private awaited = new Map<string, { peer: string; as: Answer; done: (b: Bundle | null) => void }>();
  readonly wire: Wire;

  constructor(
    private store: Store,
    readonly memory: Memory,
    private send: (message: unknown, to: string) => void,
    private hooks: {
      changed(): void;
      save(): void;
      /** Someone wants to send a pack. */
      offered(offer: Offer, from: Peer): Promise<Answer>;
      /** Another device turned on syncing with this one. */
      asked(from: Peer): void;
      received(bundle: Bundle, as: Answer, from: Peer): Promise<void>;
      problem(e: unknown): void;
    },
    private patience = GIVE_UP
  ) {
    this.wire = new Wire(send, (kind, data, from) => this.data(kind, data, from), (kind, from) => this.accepts(kind, from));
    const old = Date.now() - YEAR;
    for (const [k, at] of Object.entries(memory.gone)) if (at < old) delete memory.gone[k];
  }

  // Devices

  get devices(): Device[] {
    return [...this.sessions.values()].map((s) => ({ id: s.id, name: s.name, state: this.stateOf(s) }));
  }
  /** Devices that syncing is turned on for, but that aren't here at the moment. */
  get away(): { key: string; name: string; last: number }[] {
    const here = new Set([...this.sessions.values()].map((s) => this.key(s)));
    return Object.entries(this.memory.partners).filter(([k]) => !here.has(k)).map(([key, p]) => ({ key, name: p.name, last: p.last }));
  }
  private stateOf(s: Session): SyncState {
    if (!s.device) return "absent";
    if (!this.partner(s)) return s.wants ? "asked" : "off";
    if (!s.wants) return "waiting";
    return s.failed ? "failed" : s.running || !s.agreed ? "syncing" : "synced";
  }
  /** LAN Link's id proves which device it is, and the other one tells vaults on it apart. */
  private key(s: Session): string {
    return `${s.id}/${s.device}`;
  }
  private partner(s: Session): Partner | undefined {
    return s.device ? this.memory.partners[this.key(s)] : undefined;
  }

  setPeers(peers: Peer[]): void {
    for (const [id, s] of this.sessions) {
      if (peers.some((p) => p.id === id)) continue;
      clearTimeout(s.timer);
      this.sessions.delete(id);
      this.wire.drop(id);
      for (const [k, a] of [...this.awaited]) if (a.peer === id) (this.awaited.delete(k), a.done(null));
      for (const [k, o] of [...this.offers]) if (o.peer === id) (this.offers.delete(k), o.answer("no"));
    }
    for (const p of peers) {
      const known = this.sessions.get(p.id);
      if (known) known.name = p.name;
      else {
        this.sessions.set(p.id, { ...p, device: "", wants: false, running: false, again: false, failed: false, agreed: "", timer: 0, told: false });
        this.hello(p.id, "hello");
      }
    }
    this.hooks.changed();
  }

  private say(to: string, message: Record<string, unknown>): boolean {
    try {
      this.send({ v: 1, ...message }, to);
      return true;
    } catch {
      return false;
    }
  }
  private hello(to: string, type: "hello" | "welcome"): void {
    const s = this.sessions.get(to);
    if (!s) return;
    s.told = !!this.partner(s);
    this.say(to, { type, device: this.memory.device, sync: s.told });
  }

  /** Turns syncing with a device on or off. It starts once both have turned it on. */
  setSync(peer: string, on: boolean): void {
    const s = this.sessions.get(peer);
    if (!s?.device) return;
    if (on) this.memory.partners[this.key(s)] ??= { name: s.name, last: 0, base: {}, packs: {} };
    else delete this.memory.partners[this.key(s)];
    this.finish(s);
    s.agreed = "";
    this.hooks.save();
    this.hello(peer, "hello");
    if (on) this.start(s);
    this.hooks.changed();
  }
  retry(peer: string): void {
    const s = this.sessions.get(peer);
    if (s) this.start(s);
  }
  forget(key: string): void {
    delete this.memory.partners[key];
    this.hooks.save();
    this.hooks.changed();
  }

  receive(data: unknown, from?: Peer): void {
    const m = data as Record<string, unknown> | null;
    if (!m || typeof m !== "object" || m.v !== 1 || typeof m.type !== "string" || !from) return;
    let s = this.sessions.get(from.id);
    if (!s) {
      this.setPeers([...[...this.sessions.values()].map(({ id, name }) => ({ id, name })), from]);
      s = this.sessions.get(from.id)!;
    }
    switch (m.type) {
      case "hello":
      case "welcome": {
        // LAN Link's demo sends everything back, so this would be us.
        if (typeof m.device !== "string" || !/^[a-z0-9]{6,40}$/.test(m.device) || m.device === this.memory.device) return;
        const asks = m.sync === true && !s.wants;
        if (s.device !== m.device) (this.finish(s), (s.agreed = ""));
        s.device = m.device;
        s.wants = m.sync === true;
        if (!s.wants) (this.finish(s), (s.agreed = ""));
        const partner = this.partner(s);
        if (partner) partner.name = s.name;
        // Only now we know which vault this is, and so whether we sync with it. That can differ from what we said first.
        if (m.type === "hello") this.hello(s.id, "welcome");
        else if (s.told !== !!partner) this.hello(s.id, "hello");
        if (asks && !partner) this.hooks.asked({ id: s.id, name: s.name });
        if (partner && s.wants) this.start(s);
        this.hooks.changed();
        return;
      }
      case "ask":
        this.start(s);
        return;
      case "offer":
        this.offered(m, s).catch((e) => this.hooks.problem(e));
        return;
      case "answer": {
        const o = this.offers.get(String(m.id));
        if (o && o.peer === s.id) {
          this.offers.delete(String(m.id));
          o.answer(m.as === "new" || m.as === "update" ? m.as : "no");
        }
        return;
      }
      default:
        this.wire.message(m, s.id);
    }
  }

  // Syncing

  private leads(s: Session): boolean {
    return this.memory.device < s.device;
  }
  private syncs(s: Session): boolean {
    return this.sessions.get(s.id) === s && s.wants && !!this.partner(s);
  }

  /** Something changed on this device. A round that is running looks again at its end. */
  touch(): void {
    for (const s of this.sessions.values()) if (this.syncs(s) && !s.running && total(this.store.index()) !== s.agreed) this.start(s);
  }

  private start(s: Session): void {
    if (!this.syncs(s)) return;
    if (s.running) return void (s.again = true);
    s.running = true;
    s.failed = false;
    this.alive(s);
    this.hooks.changed();
    if (this.leads(s)) this.say(s.id, { type: "ask" }) || this.fail(s);
    else this.enqueue(s, () => this.sendIndex(s));
  }
  /** A round that hears nothing for a while has failed. */
  private alive(s: Session): void {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => this.fail(s), this.patience) as unknown as number;
  }
  private fail(s: Session): void {
    if (!s.running) return;
    this.finish(s);
    s.failed = true;
    this.hooks.changed();
  }
  private finish(s: Session): void {
    clearTimeout(s.timer);
    s.running = false;
    s.failed = false;
    if (s.again) {
      s.again = false;
      setTimeout(() => this.start(s), 200);
    }
  }
  /** One thing after another, so that two devices can't change the same notes at once. */
  private enqueue(s: Session, run: () => Promise<unknown>): void {
    this.work = this.work.then(async () => {
      if (!this.syncs(s)) return;
      try {
        await run();
      } catch (e) {
        console.error("Modpack Tracker: syncing failed", e);
        this.fail(s);
      }
    });
  }
  private async pass(s: Session, kind: string, data: unknown): Promise<void> {
    // Not waited for: the answer can be here before the last confirmation.
    void this.wire.transfer(s.id, kind, data).then((ok) => ok || this.fail(s));
  }

  private async sendIndex(s: Session): Promise<void> {
    await this.store.prepare();
    const index = this.store.index();
    this.clearReturned(index);
    await this.pass(s, "index", { index: Object.fromEntries([...index].map(([k, e]) => [k, [e.sum, e.at]])), gone: this.memory.gone });
  }
  private clearReturned(index: Map<Key, Entry>): void {
    for (const k of Object.keys(this.memory.gone)) if (index.has(k)) delete this.memory.gone[k];
  }

  private accepts(kind: string, from: string): boolean {
    const s = this.sessions.get(from);
    if (!s) return false;
    if (kind.startsWith("pack ")) return this.awaited.get(kind.slice(5))?.peer === from;
    return this.syncs(s) && (this.leads(s) ? ["index", "give"] : ["want", "apply", "same"]).includes(kind);
  }

  private data(kind: string, data: unknown, from: string): void {
    const s = this.sessions.get(from);
    if (!s || !data || typeof data !== "object") return;
    const d = data as Record<string, unknown>;
    if (kind.startsWith("pack ")) {
      const wanted = this.awaited.get(kind.slice(5));
      this.awaited.delete(kind.slice(5));
      wanted?.done(checkBundle(d));
      return;
    }
    s.running = true;
    this.alive(s);
    if (kind === "index") this.enqueue(s, () => this.compare(s, d));
    if (kind === "want") this.enqueue(s, () => this.give(s, d));
    if (kind === "give") this.enqueue(s, () => this.merge(s, d));
    if (kind === "apply") this.enqueue(s, () => this.apply(s, d));
    if (kind === "same") this.enqueue(s, async () => this.agree(s, String(d.total)));
  }

  /** Leader: what is different, and what is needed from the other one to decide. */
  private plan = new Map<string, { theirs: Index; take: Key[]; both: Key[]; sendOver: Key[]; removeThere: Key[]; removeHere: Key[] }>();

  private async compare(s: Session, d: Record<string, unknown>): Promise<void> {
    await this.store.prepare();
    const theirs: Index = Object.create(null) as Index;
    for (const [k, e] of Object.entries((d.index ?? {}) as Index)) if (readKey(k) && Array.isArray(e) && typeof e[0] === "string") theirs[k] = [e[0], Number(e[1]) || 0];
    const goneThere = (d.gone && typeof d.gone === "object" ? d.gone : {}) as Record<Key, unknown>;
    const mine = this.store.index();
    this.clearReturned(mine);
    const partner = this.partner(s)!;
    const { base } = partner;
    const plan = { theirs, take: [] as Key[], both: [] as Key[], sendOver: [] as Key[], removeThere: [] as Key[], removeHere: [] as Key[] };
    const keys = [...new Set([...mine.keys(), ...Object.keys(theirs)])];
    const parts = new Map<string, Key[]>();
    for (const k of keys) {
      const { id } = readKey(k) ?? { id: "" };
      if (id) parts.set(id, [...(parts.get(id) ?? []), k]);
    }
    for (const [id, all] of parts) {
      const p = `p:${id}`;
      const [here, there] = [mine.has(p), p in theirs];
      // Configs without their pack have nowhere to go.
      if (!here && !there) continue;
      if (!here || !there) {
        // The whole pack is only on one side. It goes away if it was deleted on the other, and nobody touched it since.
        const untouched = all.every((k) => base[k] !== undefined && (here ? mine.get(k)?.sum : theirs[k]?.[0]) === base[k]);
        const deleted = here ? goneThere[p] !== undefined : this.memory.gone[p] !== undefined;
        if (deleted && untouched) (here ? plan.removeHere : plan.removeThere).push(p);
        else (here ? plan.sendOver : plan.take).push(...all);
        continue;
      }
      for (const k of all) {
        const m = mine.get(k)?.sum;
        const t = theirs[k]?.[0];
        const b = base[k];
        const stuck = this.stuck.get(`${s.id} ${k}`);
        if (m === t) {
          if (stuck) this.stuck.delete(`${s.id} ${k}`);
          continue;
        }
        if (stuck?.pair === `${m} ${t}` && stuck.tries >= 3) continue;
        if (t === undefined) (goneThere[k] !== undefined && m === b ? plan.removeHere : plan.sendOver).push(k);
        else if (m === undefined) (this.memory.gone[k] !== undefined && t === b ? plan.removeThere : plan.take).push(k);
        else if (t === b) plan.sendOver.push(k);
        else if (m === b) plan.take.push(k);
        else plan.both.push(k);
      }
    }
    // What is the same now is the new base.
    const seen = new Set(keys);
    for (const k of keys) if (mine.get(k)?.sum !== undefined && mine.get(k)?.sum === theirs[k]?.[0]) this.remember(partner, k);
    for (const k of Object.keys(base)) if (!seen.has(k)) (delete base[k], delete partner.packs[k]);
    this.plan.set(s.id, plan);
    if (!plan.take.length && !plan.both.length && !plan.sendOver.length && !plan.removeHere.length && !plan.removeThere.length) {
      const sum = total(mine);
      await this.pass(s, "same", { total: total(new Map(Object.entries(theirs).map(([k, [x, at]]) => [k, { sum: x, at }]))) });
      this.agree(s, sum);
      return;
    }
    const want = [...plan.take, ...plan.both];
    if (want.length) await this.pass(s, "want", { keys: want });
    else await this.merge(s, { units: {} });
  }
  private remember(partner: Partner, k: Key): void {
    const sum = this.store.index().get(k)?.sum;
    if (sum === undefined || partner.base[k] === sum) return;
    partner.base[k] = sum;
    const unit = k.startsWith("p:") ? this.store.get(k) : undefined;
    if (unit) partner.packs[k] = unit as PackUnit;
  }
  private agree(s: Session, sum: string): void {
    s.agreed = sum;
    const partner = this.partner(s);
    if (partner) (partner.last = Date.now()), (partner.name = s.name);
    this.finish(s);
    this.hooks.save();
    this.hooks.changed();
    // Something may have changed during this round.
    if (total(this.store.index()) !== sum) this.start(s);
  }

  /** Follower: the pieces that the leader asked for. */
  private async give(s: Session, d: Record<string, unknown>): Promise<void> {
    const units: Record<Key, Unit> = {};
    for (const k of Array.isArray(d.keys) ? d.keys : []) {
      const unit = typeof k === "string" ? this.store.get(k) : undefined;
      if (unit) units[k as Key] = unit;
    }
    await this.pass(s, "give", { units });
  }

  /** Leader: changes its own notes, then says what the other one has to change. */
  private async merge(s: Session, d: Record<string, unknown>): Promise<void> {
    const plan = this.plan.get(s.id);
    if (!plan) return;
    this.plan.delete(s.id);
    const partner = this.partner(s)!;
    const units = (d.units ?? {}) as Record<Key, unknown>;
    const over = new Set(plan.sendOver);
    const order = (a: Key, b: Key) => Number(b.startsWith("p:")) - Number(a.startsWith("p:"));
    for (const k of plan.removeHere) {
      // It could have been changed since it was compared.
      if (this.within(k).some(([x, sum]) => sum !== partner.base[x])) continue;
      await this.remove(k);
    }
    const both = new Set(plan.both);
    for (const k of [...plan.take, ...plan.both].sort(order)) {
      const key = readKey(k);
      const theirs = key && checkUnit(key.kind, units[k]);
      // Changed over there in the meantime. The next round has it.
      if (!key || !theirs || sumOf(key.kind, theirs) !== plan.theirs[k]?.[0]) continue;
      const now = this.store.index().get(k);
      const mine = now && this.store.get(k);
      if (!now || !mine || (!both.has(k) && now.sum === partner.base[k])) await this.store.put(k, theirs, false);
      else {
        const newer = plan.theirs[k][1] > now.at;
        if (key.kind === "p") await this.store.put(k, mergePacks(partner.packs[k], mine as PackUnit, theirs as PackUnit, newer), false);
        else if (newer) await this.store.put(k, theirs, true);
      }
      if (this.store.index().get(k)?.sum !== plan.theirs[k][0]) over.add(k);
    }
    const index = this.store.index();
    const set: Record<Key, { was: string; unit: Unit; replaced: boolean }> = {};
    for (const k of [...over].sort(order)) {
      const unit = this.store.get(k);
      const was = plan.theirs[k]?.[0] ?? "";
      if (!unit || index.get(k)?.sum === was) continue;
      set[k] = { was, unit, replaced: both.has(k) && !k.startsWith("p:") };
      const pair = `${index.get(k)!.sum} ${was}`;
      const stuck = this.stuck.get(`${s.id} ${k}`);
      this.stuck.set(`${s.id} ${k}`, { pair, tries: stuck?.pair === pair ? stuck.tries + 1 : 1 });
    }
    await this.pass(s, "apply", { set, remove: plan.removeThere.map((k) => [k, Object.fromEntries(Object.entries(plan.theirs).filter(([x]) => belongs(x, k)).map(([x, e]) => [x, e[0]]))]) });
  }

  /** Follower: does what the leader says, but leaves alone what was changed in the meantime. */
  private async apply(s: Session, d: Record<string, unknown>): Promise<void> {
    const sumNow = (k: Key) => this.store.index().get(k)?.sum ?? "";
    const entries = Object.entries((d.set ?? {}) as Record<Key, { was?: unknown; unit?: unknown; replaced?: unknown }>);
    // Packs that are here first, as a new name can make room for another pack.
    const order = ([k]: [Key, unknown]) => (k.startsWith("p:") ? (sumNow(k) ? 0 : 1) : 2);
    for (const [k, e] of entries.sort((a, b) => order(a) - order(b))) {
      const key = readKey(k);
      const unit = key && checkUnit(key.kind, e?.unit);
      if (!key || !unit || sumNow(k) !== e.was) continue;
      await this.store.put(k, unit, e.replaced === true);
    }
    for (const item of Array.isArray(d.remove) ? (d.remove as unknown[]) : []) {
      const [k, was] = Array.isArray(item) ? (item as unknown[]) : [];
      if (typeof k !== "string" || !readKey(k) || !was || typeof was !== "object") continue;
      const here = this.within(k);
      if (here.length && here.every(([x, sum]) => (was as Record<Key, unknown>)[x] === sum)) await this.remove(k);
    }
    await this.sendIndex(s);
  }

  /** The piece itself, and for a pack also everything in it. */
  private within(k: Key): [Key, string][] {
    return [...this.store.index()].filter(([x]) => belongs(x, k)).map(([x, e]) => [x, e.sum]);
  }
  /** Noted as deleted here too, so that it also goes away on a third device. */
  private async remove(k: Key): Promise<void> {
    const keys = this.within(k).map(([x]) => x);
    await this.store.remove(k);
    this.deleted(keys);
  }

  /** Something was deleted here, by a person or another sync. */
  deleted(keys: Key[]): void {
    if (!keys.length) return;
    for (const k of keys) this.memory.gone[k] = Date.now();
    this.hooks.save();
  }

  // Sending one pack

  /** Offers a pack, and sends it if the other side wants it. */
  async share(peer: string, offer: Offer, bundle: Bundle): Promise<"sent" | "no" | "failed"> {
    const id = newId();
    const answer = await new Promise<Answer | null>((answer) => {
      this.offers.set(id, { peer, answer });
      if (!this.say(peer, { type: "offer", id, pack: offer })) (this.offers.delete(id), answer(null));
    });
    if (answer === null) return "failed";
    if (answer === "no") return this.sessions.has(peer) ? "no" : "failed";
    return (await this.wire.transfer(peer, `pack ${id}`, bundle)) ? "sent" : "failed";
  }

  private asking = new Set<string>();
  private async offered(m: Record<string, unknown>, s: Session): Promise<void> {
    const id = String(m.id);
    const pack = m.pack as Record<string, unknown> | null;
    if (!/^[a-z0-9]{6,40}$/.test(id) || !pack || typeof pack !== "object" || !readKey(`p:${String(pack.id)}`)) return;
    // One question at a time from each device.
    if (this.asking.has(s.id)) return void this.say(s.id, { type: "answer", id, as: "no" });
    this.asking.add(s.id);
    const short = (v: unknown) => (typeof v === "string" ? v.slice(0, 100) : "");
    const size = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0);
    const offer: Offer = { id: String(pack.id), name: short(pack.name) || "Untitled", minecraft: short(pack.minecraft), loader: short(pack.loader), version: short(pack.version), mods: size(pack.mods), configs: size(pack.configs), versions: size(pack.versions) };
    const from = { id: s.id, name: s.name };
    try {
      const as = await this.hooks.offered(offer, from);
      if (as === "no") return void this.say(s.id, { type: "answer", id, as });
      const bundle = await new Promise<Bundle | null>((done) => {
        this.awaited.set(id, { peer: s.id, as, done });
        setTimeout(() => this.awaited.delete(id) && done(null), this.patience * 5);
        if (!this.say(s.id, { type: "answer", id, as })) (this.awaited.delete(id), done(null));
      });
      if (!bundle || bundle.id !== offer.id) throw new Error(`${offer.name} didn't arrive. Ask ${s.name} to send it again.`);
      // Not while a sync is writing.
      const run = this.work.then(() => this.hooks.received(bundle, as, from));
      this.work = run.catch(() => undefined);
      await run;
    } finally {
      this.asking.delete(s.id);
    }
  }

  stop(): void {
    this.setPeers([]);
  }
}

const belongs = (part: Key, whole: Key): boolean => part === whole || (whole.startsWith("p:") && part.slice(2).startsWith(`${whole.slice(2)}:`));
const total = (index: Map<Key, Entry>): string => sumTexts([...index].map(([k, e]) => `${k} ${e.sum}`));
function sumTexts(lines: string[]): string {
  return sumOf("c", { text: lines.sort().join("\n"), mod: "", note: "" });
}

export function checkBundle(d: Record<string, unknown>): Bundle | null {
  const id = String(d.id);
  const units: Record<Key, Unit> = {};
  for (const [k, u] of Object.entries((d.units ?? {}) as Record<Key, unknown>)) {
    const key = readKey(k);
    const unit = key && key.id === id ? checkUnit(key.kind, u) : null;
    if (unit) units[k] = unit;
  }
  return units[`p:${id}`] ? { id, units } : null;
}
