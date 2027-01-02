import type { LanLinkSync, SyncBefore, SyncChange, SyncDevice, SyncEntry, SyncOptions, SyncStore } from "obsidian-lan-link/src/client";
import { checkUnit, Key, Limits, limitUnits, mergePacks, newId, packKey, PackUnit, readKey, sumOf, Unit } from "./units";

export type { SyncState } from "obsidian-lan-link/src/client";
export interface Peer {
  id: string;
  name: string;
}
export type Entry = SyncEntry;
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

/** What the engine of LAN Link has to know about packs. A config or saved version is a part of its pack. */
export class PackStore implements SyncStore<Unit> {
  constructor(private packs: Store) {}

  async read(): Promise<Map<Key, Entry>> {
    await this.packs.prepare();
    return this.packs.index();
  }
  get = (key: Key): Unit | undefined => this.packs.get(key);
  check(key: Key, value: unknown): Unit | null {
    const known = readKey(key);
    return known && checkUnit(known.kind, value);
  }
  sum = (key: Key, unit: Unit): string => sumOf(readKey(key)!.kind, unit);
  parent(key: Key): Key | undefined {
    const known = readKey(key);
    return known && known.kind !== "p" ? packKey(known.id) : undefined;
  }
  /** Only what is in a pack can be put together. Of a config and a version the newer one stays. */
  base = (key: Key, unit: Unit): unknown => (key.startsWith("p:") ? unit : undefined);
  merge = (key: Key, base: unknown, mine: Unit, theirs: Unit, theirsNewer: boolean): Unit | null =>
    key.startsWith("p:") ? mergePacks(base as PackUnit | undefined, mine as PackUnit, theirs as PackUnit, theirsNewer) : null;

  async write(changes: SyncChange<Unit>[]): Promise<void> {
    const sumNow = (k: Key) => this.packs.index().get(k)?.sum ?? "";
    // Packs that are here first, as a new name can make room for another pack.
    const order = ({ key, unit }: SyncChange<Unit>) => (!unit ? 0 : key.startsWith("p:") ? (sumNow(key) ? 1 : 2) : 3);
    for (const { key, was, unit, replaced } of [...changes].sort((a, b) => order(a) - order(b))) {
      if (sumNow(key) !== was) continue;
      try {
        if (unit) await this.packs.put(key, unit, replaced);
        else await this.packs.remove(key);
      } catch (e) {
        console.error(`Modpack Tracker: couldn't write ${key}`, e);
      }
    }
  }
}

/** Whose device it is. Until someone says so, it is treated like a friend's. */
export type Role = "mine" | "friend";
export interface Person {
  name: string;
  role: Role;
  /** They may send packs to this device. Each one is asked about anyway. */
  sends: boolean;
  /** What they get of a pack that is sent to them, or of its releases. */
  limits: Limits;
}
const STRANGER = { sends: true, limits: { configs: true, notes: false } };

export interface Memory {
  /** By LAN Link's id, which a device can't make up. */
  people: Record<string, Person>;
  /** Who may get new releases of a pack: names by device, by the pack's id. */
  followers: Record<string, Record<string, string>>;
  /** The only device that new releases of a pack are taken from. */
  sources: Record<string, string>;
  /** Up to 1.1.0 this plugin synced by itself. LAN Link takes this over, so that syncing goes on where it was. */
  device?: string;
  partners?: Record<string, { name: string; last: number; base: Record<Key, string>; packs: Record<Key, PackUnit>; manual?: boolean; skipped?: Record<Key, string> }>;
  gone?: Record<Key, number>;
}
export function readMemory(saved: unknown): Memory {
  const m = saved && typeof saved === "object" ? (saved as Partial<Memory>) : {};
  const people = Object.entries(isObject(m.people) ? m.people : {}).flatMap(([id, p]): [string, Person][] => {
    if (!isObject(p) || (p.role !== "mine" && p.role !== "friend")) return [];
    const limits = (isObject(p.limits) ? p.limits : {}) as Partial<Limits>;
    return [[id, { name: String(p.name), role: p.role, sends: p.sends !== false, limits: { configs: limits.configs !== false, notes: limits.notes === true } }]];
  });
  return { ...m, people: Object.fromEntries(people), followers: m.followers ?? {}, sources: m.sources ?? {} };
}
export function syncBefore({ device, partners, gone }: Memory): SyncBefore | null {
  if (typeof device !== "string") return null;
  return {
    device,
    partners: Object.fromEntries(
      Object.entries(partners ?? {}).map(([key, { name, last, base, packs, manual, skipped }]) => [
        key,
        { name, last, ...(manual ? { manual } : {}), ...(skipped ? { skipped } : {}), base: Object.fromEntries(Object.entries(base ?? {}).map(([k, sum]) => [k, { sum, data: packs?.[k] }])) },
      ])
    ),
    gone: Object.fromEntries(Object.entries(gone ?? {}).map(([k, at]) => [k, { at }])),
  };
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
  /** The other device can get later releases too. */
  follow: boolean;
}
export type Bundle = { id: string; units: Record<Key, Unit>; follow?: boolean; /** What the sender kept. Nothing, if this isn't there. */ limits?: Limits };
export interface Release {
  version: string;
  date: string;
}
export type Answer = "no" | "new" | "update";

export interface Device extends Omit<SyncDevice, "waiting" | "skipped"> {
  /** Ids of packs with changes that wait to be accepted. */
  waiting: string[];
  skipped: number;
  /** Nobody said yet whose it is if this isn't there. */
  role?: Role;
}
/** A device that isn't connected now. */
export interface Away {
  /** LAN Link's id. */
  id: string;
  name: string;
  role: Role;
  /** When it was last in sync, or 0. */
  last: number;
}

const PATIENCE = 60_000;
/** How long a tap on Connect says whose device comes next. */
const EXPECTED = 10 * 60_000;
const ID = /^[a-z0-9]{6,40}$/;
const has = (object: object, key: string): boolean => Object.prototype.hasOwnProperty.call(object, key);
const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
/** LAN Link's id proves which device it is, and the other one tells vaults on it apart. */
const keyOf = (d: Pick<SyncDevice, "id" | "device">): string => `${d.id}/${d.device}`;
const isOf = (key: string, id: string): boolean => key.slice(0, key.lastIndexOf("/")) === id;
const packsOf = (keys: Key[]): string[] => [...new Set(keys.map((k) => readKey(k)!.id))];

/** Syncing all packs, which LAN Link does, and sending a single one to someone, with its new releases. */
export class Sync {
  /** The engine, while LAN Link is there. */
  engine: () => LanLinkSync<Unit> | null = () => null;
  readonly options: SyncOptions<Unit>;
  private offers = new Map<string, { peer: string; answer: (a: Answer) => void }>();
  private awaited = new Map<string, { peer: string; done: (b: Bundle | null) => void }>();
  private asking = new Set<string>();
  private expected: { role: Role; until: number } | null = null;

  constructor(
    store: Store,
    readonly memory: Memory,
    private hooks: {
      changed(): void;
      save(): void;
      /** Someone wants to send a pack. */
      offered(offer: Offer, from: Peer): Promise<Answer>;
      /** Another device turned on syncing with this one. */
      asked(from: Peer): void;
      /** A new device came after someone tapped Connect for one of theirs, or a friend's. */
      arrived(device: Peer, expected: Role): void;
      received(bundle: Bundle, as: Answer, from: Peer): Promise<void>;
      problem(e: unknown): void;
      /** Changes from a manual device wait to be looked at. */
      waiting(from: Peer, packs: number): void;
      latest(pack: string): Release | null;
      released(packs: Record<string, Release>, from: Peer): void;
      release(pack: string, have: string[]): Promise<Bundle | null>;
      /** Packs here that follow someone. */
      following(): string[];
    },
    private patience = PATIENCE
  ) {
    this.options = {
      store: new PackStore(store),
      partners: "ask",
      format: 3,
      before: () => syncBefore(memory),
      changed: () => {
        this.dropMissing();
        this.settle();
        hooks.changed();
      },
      asked: ({ id, name }) => (this.role(id) === "friend" ? this.engine()?.decline(id) : hooks.asked({ id, name })),
      waiting: (d) => hooks.waiting({ id: d.id, name: d.name }, packsOf(d.waiting).length),
      met: (d) => {
        this.askLatest(d.id);
        if (this.role(d.id) || !this.expected) return;
        const { role, until } = this.expected;
        this.expected = null;
        if (Date.now() < until) hooks.arrived({ id: d.id, name: d.name }, role);
      },
      // A whole pack only arrives if someone here said yes to it.
      takes: (kind, d) => !kind.startsWith("pack ") || this.awaited.get(kind.slice(5))?.peer === d.id,
      heard: (kind, data, d) => this.heard(kind, data, d),
    };
  }

  get devices(): Device[] {
    return (this.engine()?.devices ?? []).map((d) => ({ ...d, waiting: packsOf(d.waiting), skipped: packsOf(d.skipped).length, role: this.role(d.id) }));
  }

  // Whose device it is

  role(id: string): Role | undefined {
    return has(this.memory.people, id) ? this.memory.people[id].role : undefined;
  }
  person(id: string): Pick<Person, "sends" | "limits"> {
    return has(this.memory.people, id) ? this.memory.people[id] : STRANGER;
  }
  /** Your own devices get everything. */
  limits(id: string): Limits | undefined {
    return this.role(id) === "mine" ? undefined : this.person(id).limits;
  }
  /** The next new device is probably one of these. */
  expect(role: Role): void {
    this.expected = { role, until: Date.now() + EXPECTED };
  }
  setRole(id: string, role: Role): void {
    const name = this.device(id)?.name ?? (has(this.memory.people, id) ? this.memory.people[id].name : "");
    this.memory.people[id] = { sends: STRANGER.sends, limits: { ...STRANGER.limits }, ...(has(this.memory.people, id) ? this.memory.people[id] : {}), name, role };
    if (role === "friend") this.stopSync(id);
    this.hooks.save();
    this.hooks.changed();
  }
  setAccess(id: string, change: Partial<Pick<Person, "sends" | "limits">>): void {
    if (!has(this.memory.people, id)) return;
    Object.assign(this.memory.people[id], change);
    this.hooks.save();
    this.hooks.changed();
  }
  /** Also with other vaults on that device, and it's told so if it waits for this. */
  private stopSync(id: string): void {
    const s = this.device(id);
    if (s && s.state !== "off" && s.state !== "absent") this.engine()?.decline(id);
    for (const { key } of this.partnersOf(id)) this.engine()?.forget(key);
  }
  private partnersOf(id: string): { key: string; name: string; last: number }[] {
    return (this.engine()?.away ?? []).filter((a) => isOf(a.key, id));
  }
  /** Only your own devices sync. Up to 1.3.0 there was no such choice, so those that sync already are yours. */
  private settle(): void {
    const { people } = this.memory;
    const now = JSON.stringify(people);
    const syncs = (this.engine()?.devices ?? []).filter((d) => ["waiting", "declined", "syncing", "synced", "review", "failed"].includes(d.state));
    const away = (this.engine()?.away ?? []).map(({ key, name }) => ({ id: key.slice(0, key.lastIndexOf("/")), name }));
    for (const { id, name } of [...syncs, ...away]) {
      if (!this.role(id)) people[id] = { name, role: "mine", sends: STRANGER.sends, limits: { ...STRANGER.limits } };
      else if (this.role(id) === "friend") this.stopSync(id);
    }
    for (const d of this.engine()?.devices ?? []) if (has(people, d.id)) people[d.id].name = d.name;
    if (JSON.stringify(people) !== now) this.hooks.save();
  }
  /** Known devices that aren't here at the moment. */
  get away(): Away[] {
    return Object.entries(this.memory.people)
      .filter(([id]) => !this.device(id))
      .map(([id, { name, role }]) => ({ id, name, role, last: Math.max(0, ...this.partnersOf(id).map((p) => p.last)) }));
  }
  setSync(peer: string, on: boolean): void {
    if (!on || this.role(peer) === "mine") this.engine()?.setSync(peer, on);
  }
  /** On manual, changes that come from this device wait until someone accepts them. */
  setManual(peer: string, on: boolean): void {
    this.engine()?.setManual(peer, on);
  }
  /** What waits for one pack. A unit is null if it would be deleted. */
  waiting(peer: string, id: string): Map<Key, Unit | null> {
    return new Map([...(this.engine()?.held(peer) ?? [])].filter(([k]) => readKey(k)?.id === id));
  }
  private keysOf(peer: string, ids: string[]): Key[] {
    return [...(this.engine()?.held(peer).keys() ?? [])].filter((k) => ids.includes(readKey(k)!.id));
  }
  /** Makes the changes to these packs. Resolves when they are made. */
  async accept(peer: string, ids: string[]): Promise<void> {
    await this.engine()?.accept(peer, this.keysOf(peer, ids));
  }
  /** Leaves a pack as it is here. The other device keeps its own changes. */
  skip(peer: string, id: string): void {
    this.engine()?.skip(peer, this.keysOf(peer, [id]));
  }
  unskip(peer: string): void {
    this.engine()?.unskip(peer);
  }
  retry(peer: string): void {
    this.engine()?.syncNow(peer);
  }
  /** As if it had never been here. */
  forget(id: string): void {
    this.stopSync(id);
    delete this.memory.people[id];
    for (const [pack, key] of this.followed(id)) delete this.memory.followers[pack][key];
    this.hooks.save();
    this.hooks.changed();
  }
  /** Writes notes while no sync does. */
  quietly<T>(run: () => Promise<T>): Promise<T> {
    return this.engine()?.quietly(run) ?? run();
  }

  // Sending one pack

  private say(peer: string, kind: string, data: unknown): Promise<boolean> {
    return this.engine()?.tell(peer, kind, data).catch(() => false) ?? Promise.resolve(false);
  }
  private device(peer: string): SyncDevice | undefined {
    return this.engine()?.devices.find((d) => d.id === peer);
  }
  /** Nobody will answer any more. */
  private dropMissing(): void {
    const here = new Set(this.engine()?.devices.map((d) => d.id));
    for (const [k, a] of [...this.awaited]) if (!here.has(a.peer)) (this.awaited.delete(k), a.done(null));
    for (const [k, o] of [...this.offers]) if (!here.has(o.peer)) (this.offers.delete(k), o.answer("no"));
  }

  private heard(kind: string, data: unknown, s: SyncDevice): void {
    if (!isObject(data)) return;
    if (kind.startsWith("pack ")) {
      const wanted = this.awaited.get(kind.slice(5));
      this.awaited.delete(kind.slice(5));
      return wanted?.done(checkBundle(data));
    }
    switch (kind) {
      case "latest?": {
        const packs: Record<string, Release> = {};
        for (const id of Array.isArray(data.packs) ? (data.packs as unknown[]).slice(0, 500) : []) {
          const latest = typeof id === "string" && this.mayFollow(s, id) && this.hooks.latest(id);
          if (latest) packs[id as string] = latest;
        }
        if (Object.keys(packs).length) void this.say(s.id, "latest", { packs });
        return;
      }
      case "latest": {
        const packs: Record<string, Release> = {};
        for (const [id, r] of Object.entries((data.packs ?? {}) as Record<string, Partial<Release> | null>)) if (ID.test(id) && this.follows(s, id) && typeof r?.version === "string" && r.version) packs[id] = { version: r.version.slice(0, 100), date: typeof r.date === "string" ? r.date.slice(0, 40) : "" };
        return this.hooks.released(packs, { id: s.id, name: s.name });
      }
      case "get":
        return void this.sendRelease(data, s).catch((e) => this.hooks.problem(e));
      case "offer":
        return void this.offered(data, s).catch((e) => this.hooks.problem(e));
      case "answer": {
        const o = this.offers.get(String(data.id));
        if (o?.peer !== s.id) return;
        this.offers.delete(String(data.id));
        o.answer(data.as === "new" || data.as === "update" ? data.as : "no");
      }
    }
  }

  /** Only leaves what this device may have. Everything that goes out as a whole pack comes through here. */
  private limited(peer: string, bundle: Bundle): Bundle {
    const limits = this.limits(peer);
    return limits ? { ...bundle, units: limitUnits(bundle.units, limits), limits } : bundle;
  }

  /** Offers a pack, and sends it if the other side wants it. */
  async share(peer: string, pack: Offer, full: Bundle): Promise<"sent" | "no" | "failed"> {
    const id = newId();
    const bundle = this.limited(peer, full);
    const many = (kind: string) => Object.keys(bundle.units).filter((k) => k.startsWith(kind)).length;
    const offer: Offer = { ...pack, configs: many("c:"), versions: many("v:") };
    const answer = await new Promise<Answer | null>((answer) => {
      this.offers.set(id, { peer, answer });
      void this.say(peer, "offer", { id, pack: offer }).then((ok) => ok || (this.offers.delete(id), answer(null)));
    });
    if (answer === null) return "failed";
    if (answer === "no") return this.device(peer) ? "no" : "failed";
    if (!(await this.say(peer, `pack ${id}`, bundle))) return "failed";
    const s = this.device(peer);
    if (bundle.follow && s?.device) {
      (this.memory.followers[bundle.id] ??= {})[keyOf(s)] = s.name;
      this.hooks.save();
    }
    return "sent";
  }

  private async offered(m: Record<string, unknown>, s: SyncDevice): Promise<void> {
    const id = String(m.id);
    const pack = m.pack as Record<string, unknown> | null;
    if (!ID.test(id) || !isObject(pack) || !readKey(packKey(String(pack.id)))) return;
    // One question at a time from each device.
    if ((this.role(s.id) !== "mine" && !this.person(s.id).sends) || this.asking.has(s.id)) return void this.say(s.id, "answer", { id, as: "no" });
    this.asking.add(s.id);
    const short = (v: unknown) => (typeof v === "string" ? v.slice(0, 100) : "");
    const size = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0);
    const offer: Offer = { id: String(pack.id), name: short(pack.name) || "Untitled", minecraft: short(pack.minecraft), loader: short(pack.loader), version: short(pack.version), mods: size(pack.mods), configs: size(pack.configs), versions: size(pack.versions), follow: pack.follow === true };
    const from = { id: s.id, name: s.name };
    try {
      const as = await this.hooks.offered(offer, from);
      if (as === "no") return void this.say(s.id, "answer", { id, as });
      const bundle = await new Promise<Bundle | null>((done) => {
        this.awaited.set(id, { peer: s.id, done });
        setTimeout(() => this.awaited.delete(id) && done(null), this.patience * 5);
        void this.say(s.id, "answer", { id, as }).then((ok) => ok || (this.awaited.delete(id), done(null)));
      });
      if (!bundle || bundle.id !== offer.id) throw new Error(`${offer.name} didn't arrive. Ask ${s.name} to send it again.`);
      bundle.follow = bundle.follow && offer.follow;
      // Not while a sync is writing.
      await this.quietly(() => this.hooks.received(bundle, as, from));
      if (bundle.follow) {
        this.memory.sources[offer.id] = keyOf(s);
        this.hooks.save();
      }
    } finally {
      this.asking.delete(s.id);
    }
  }

  // Following the releases of a pack

  private mayFollow(s: SyncDevice, pack: string): boolean {
    return !!s.device && has(this.memory.followers, pack) && has(this.memory.followers[pack], keyOf(s));
  }
  private follows(s: SyncDevice, pack: string): boolean {
    return !!s.device && has(this.memory.sources, pack) && this.memory.sources[pack] === keyOf(s);
  }
  /** Packs that a device gets new releases of, each with its key for `unfollow`. */
  followed(id: string): [pack: string, key: string][] {
    return Object.entries(this.memory.followers).flatMap(([pack, keys]) => Object.keys(keys).filter((key) => isOf(key, id)).map((key): [string, string] => [pack, key]));
  }
  /** The device that new releases of a pack come from, if it's connected. */
  source(pack: string): Peer | null {
    const s = this.engine()?.devices.find((d) => this.follows(d, pack));
    return s ? { id: s.id, name: s.name } : null;
  }
  unfollow(pack: string, key: string): void {
    delete this.memory.followers[pack]?.[key];
    this.hooks.save();
    this.hooks.changed();
  }
  /** Asks what the newest releases are of packs that came from someone else. */
  askLatest(peer?: string): void {
    const all = this.hooks.following();
    for (const s of this.engine()?.devices ?? []) {
      const packs = all.filter((id) => this.follows(s, id));
      if (packs.length && (!peer || s.id === peer)) void this.say(s.id, "latest?", { packs });
    }
  }
  /** Tells everyone who follows a pack about its new release. */
  announce(pack: string): void {
    const latest = this.hooks.latest(pack);
    if (latest) for (const s of this.engine()?.devices ?? []) if (this.mayFollow(s, pack)) void this.say(s.id, "latest", { packs: { [pack]: latest } });
  }
  /** Gets the newest release. `have` are the versions that are already here. */
  async getRelease(peer: string, pack: string, have: string[]): Promise<Bundle | null> {
    const id = newId();
    const bundle = await new Promise<Bundle | null>((done) => {
      const end = (b: Bundle | null) => (this.offers.delete(id), this.awaited.delete(id), clearTimeout(timer), done(b));
      const timer = setTimeout(() => end(null), this.patience);
      this.awaited.set(id, { peer, done: end });
      this.offers.set(id, { peer, answer: () => end(null) });
      void this.say(peer, "get", { id, pack, have }).then((ok) => ok || end(null));
    });
    return bundle?.id === pack ? bundle : null;
  }
  private async sendRelease(m: Record<string, unknown>, s: SyncDevice): Promise<void> {
    const [id, pack] = [String(m.id), String(m.pack)];
    if (!ID.test(id)) return;
    const bundle = this.mayFollow(s, pack) ? await this.hooks.release(pack, Array.isArray(m.have) ? (m.have as unknown[]).map(String) : []) : null;
    if (!bundle || !(await this.say(s.id, `pack ${id}`, this.limited(s.id, bundle)))) void this.say(s.id, "answer", { id, as: "no" });
  }
}

export function checkBundle(d: Record<string, unknown>): Bundle | null {
  const id = String(d.id);
  const units: Record<Key, Unit> = {};
  for (const [k, u] of Object.entries((d.units ?? {}) as Record<Key, unknown>)) {
    const key = readKey(k);
    const unit = key && key.id === id ? checkUnit(key.kind, u) : null;
    if (unit) units[k] = unit;
  }
  const limits = isObject(d.limits) ? { configs: d.limits.configs === true, notes: d.limits.notes === true } : undefined;
  return units[packKey(id)] ? { id, units, follow: d.follow === true, ...(limits && { limits }) } : null;
}
