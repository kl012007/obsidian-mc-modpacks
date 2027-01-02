import { expect, test } from "vitest";
import { newMod, PackInfo, SIMPLE, Snapshot } from "../src/pack";
import { Engine } from "obsidian-lan-link/src/sync/engine";
import { Answer, Bundle, readMemory, Release, Role, Store, Sync, syncBefore } from "../src/sync";
import { ConfigUnit, configKey, Key, mergePacks, packKey, PackUnit, readKey, sumOf, Unit, versionKey } from "../src/units";

const P = "cozy00";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const info = (name: string, more: Partial<PackInfo> = {}): PackInfo => ({ name, version: "1.0.0", minecraft: "1.21.1", loader: "Fabric", loaderVersion: "", status: "Playing", biome: "Plains", summary: "", ...SIMPLE, ...more });

class Disk implements Store {
  units = new Map<Key, { unit: Unit; at: number }>();
  trash: Unit[] = [];
  onChange = () => {};
  onGone = (_: Key[]) => {};
  async prepare() {}
  index() {
    return new Map([...this.units].map(([k, { unit, at }]) => [k, { sum: sumOf(readKey(k)!.kind, unit), at }]));
  }
  get(k: Key) {
    const u = this.units.get(k);
    return u && copy(u.unit);
  }
  async put(k: Key, unit: Unit, replaced: boolean) {
    await sleep(Math.random() * 2);
    if (replaced && this.units.has(k)) this.trash.push(this.units.get(k)!.unit);
    this.set(k, unit);
  }
  async remove(k: Key) {
    await sleep(Math.random() * 2);
    this.drop(k);
  }
  set(k: Key, unit: Unit, at = Date.now()) {
    this.units.set(k, { unit: copy(unit), at });
    this.onChange();
  }
  drop(k: Key) {
    const keys = [...this.units.keys()].filter((x) => x === k || (k[0] === "p" && x.slice(2).startsWith(`${k.slice(2)}:`)));
    keys.forEach((x) => (this.trash.push(this.units.get(x)!.unit), this.units.delete(x)));
    this.onGone(keys);
    this.onChange();
  }
}

class Phone {
  disk = new Disk();
  peers = new Map<string, Phone>();
  answer: Answer = "new";
  got: [Bundle, Answer][] = [];
  asked: string[] = [];
  arrived: [string, Role][] = [];
  problems: unknown[] = [];
  waits: number[] = [];
  release: Release | null = null;
  known: Record<string, Release> = {};
  sync: Sync;
  engine: Engine<Unit>;
  sent = 0;
  offered = 0;
  releaseUnits: Bundle["units"] | null = null;
  constructor(readonly name: string, device: string, saved: object = { device }) {
    this.sync = new Sync(this.disk, readMemory(saved), {
      changed: () => {}, save: () => {},
      offered: async () => (this.offered++, this.answer),
      asked: (p) => void this.asked.push(p.name),
      arrived: (p, as) => void this.arrived.push([p.name, as]),
      received: async (b, as) => void this.got.push([b, as]),
      problem: (e) => void this.problems.push(e),
      waiting: (_, n) => void this.waits.push(n),
      latest: () => this.release,
      released: (packs) => void Object.assign(this.known, packs),
      release: async (id, have) => (this.release && !have.includes("broken") ? { id, units: this.releaseUnits ?? { [packKey(id)]: { info: info("Cozy", { version: this.release.version }), mods: [] } }, follow: true } : null),
      following: () => [P],
    }, 1500);
    this.engine = new Engine(this.sync.options, { send: (m, to) => this.send(m, to), load: async () => null, save() {}, patience: 1500 });
    this.sync.engine = () => this.engine;
    this.disk.onChange = () => this.engine.touch();
    this.disk.onGone = (k) => this.engine.deleted(k);
  }
  send(m: unknown, to: string) {
    const other = this.peers.get(to);
    if (!other) throw new Error("Not connected");
    const text = JSON.stringify(m);
    if (text.length > 60_000) throw new Error("Too long");
    this.sent++;
    setTimeout(() => other.peers.get(this.name) === this && other.engine.receive(JSON.parse(text), { id: this.name, name: this.name }), 1);
  }
  tell() {
    this.engine.setPeers([...this.peers.keys()].map((id) => ({ id, name: id })));
  }
  state(other: Phone) {
    return this.sync.devices.find((d) => d.id === other.name)?.state;
  }
}
const connect = (a: Phone, b: Phone) => (a.peers.set(b.name, b), b.peers.set(a.name, a), a.tell(), b.tell());
const disconnect = (a: Phone, b: Phone) => (a.peers.delete(b.name), b.peers.delete(a.name), a.tell(), b.tell());
const sums = (p: Phone) => Object.fromEntries([...p.disk.index()].map(([k, e]): [string, string] => [k, e.sum]).sort());
async function until(ok: () => boolean, ms = 4000) {
  for (const end = Date.now() + ms; !ok(); await sleep(5)) if (Date.now() > end) throw new Error("Took too long");
}
const quiet = (...pairs: [Phone, Phone][]) => until(() => pairs.every(([a, b]) => a.state(b) === "synced" && b.state(a) === "synced" && JSON.stringify(sums(a)) === JSON.stringify(sums(b))));
async function pair(first = "aaaaaa", second = "bbbbbb") {
  const [a, b] = [new Phone("A", first), new Phone("B", second)];
  connect(a, b);
  await until(() => a.state(b) === "off" && b.state(a) === "off");
  a.sync.setRole("B", "mine");
  b.sync.setRole("A", "mine");
  return [a, b];
}
async function synced(first?: string, second?: string) {
  const [a, b] = await pair(first, second);
  a.sync.setSync("B", true);
  await until(() => b.state(a) === "asked");
  b.sync.setSync("A", true);
  await quiet([a, b]);
  return [a, b];
}
const pack = (d: Phone) => d.disk.get(packKey(P)) as PackUnit;
const edit = (d: Phone, change: (p: PackUnit) => void, at?: number) => {
  const p = pack(d);
  change(p);
  d.disk.set(packKey(P), p, at);
};

test("nothing is synced until both turned it on", async () => {
  const [a, b] = await pair();
  a.disk.set(packKey(P), { info: info("Cozy"), mods: [] });
  a.sync.setSync("B", true);
  await sleep(60);
  expect(a.state(b)).toBe("waiting");
  expect(b.state(a)).toBe("asked");
  expect(b.asked).toEqual(["A"]);
  expect(b.disk.units.size).toBe(0);
  b.sync.setSync("A", true);
  await quiet([a, b]);
  expect(pack(b).info.name).toBe("Cozy");
  b.sync.setSync("A", false);
  await until(() => a.state(b) === "waiting");
  edit(a, (p) => void (p.info.version = "2"));
  await sleep(60);
  expect(pack(b).info.version).toBe("1.0.0");
});

test.each([["aaaaaa", "bbbbbb"], ["bbbbbb", "aaaaaa"]])("changes, conflicts and deletions, with %s and %s", async (x, y) => {
  const [a, b] = await synced(x, y);
  a.disk.set(packKey(P), { info: info("Cozy"), mods: [newMod({ name: "Sodium", version: "1" }), newMod({ name: "Iris", version: "1" }), newMod({ name: "Old" })] });
  a.disk.set(configKey(P, "config/a.json"), { text: "1", mod: "", note: "" });
  a.disk.set(configKey(P, "config/b.json"), { text: "1", mod: "", note: "" });
  await quiet([a, b]);
  // Back to an earlier state, which must not be taken for one that was already sent.
  edit(b, (p) => void (p.info.status = "Archived"));
  await quiet([a, b]);
  edit(b, (p) => void (p.info.status = "Playing"));
  await quiet([a, b]);
  expect(pack(a).info.status).toBe("Playing");

  disconnect(a, b);
  edit(a, (p) => ((p.mods[0].version = "2"), (p.info.version = "1.1.0"), void p.mods.push(newMod({ name: "New A" }))));
  edit(b, (p) => ((p.mods[1].version = "3"), (p.mods[0].note = "fast"), (p.mods = p.mods.filter((m) => m.name !== "Old")), void p.mods.push(newMod({ name: "New B" }))));
  a.disk.set(configKey(P, "config/a.json"), { text: "from A", mod: "", note: "" }, 1000);
  b.disk.set(configKey(P, "config/a.json"), { text: "from B", mod: "", note: "" }, 2000);
  b.disk.drop(configKey(P, "config/b.json"));
  connect(a, b);
  await quiet([a, b]);
  expect(pack(a).info.version).toBe("1.1.0");
  expect(pack(a).mods.map((m) => [m.name, m.version, m.note].join(" ").trim()).sort()).toEqual(["Iris 3", "New A", "New B", "Sodium 2 fast"]);
  expect((a.disk.get(configKey(P, "config/a.json")) as ConfigUnit).text).toBe("from B");
  expect(a.disk.trash).toContainEqual({ text: "from A", mod: "", note: "" });
  expect(a.disk.units.has(configKey(P, "config/b.json"))).toBe(false);

  // Deleted on one side, untouched on the other.
  disconnect(a, b);
  a.disk.drop(packKey(P));
  connect(a, b);
  await quiet([a, b]);
  expect(b.disk.units.size).toBe(0);
});

test("a pack that was deleted on one side and changed on the other comes back", async () => {
  const [a, b] = await synced();
  a.disk.set(packKey(P), { info: info("Cozy"), mods: [] });
  a.disk.set(configKey(P, "x"), { text: "1", mod: "", note: "" });
  await quiet([a, b]);
  disconnect(a, b);
  b.disk.drop(packKey(P));
  a.disk.set(configKey(P, "x"), { text: "2", mod: "", note: "" });
  connect(a, b);
  await quiet([a, b]);
  expect(b.disk.units.size).toBe(2);
});

test("notes that are missing without being deleted come back", async () => {
  const [a, b] = await synced();
  a.disk.set(packKey(P), { info: info("Cozy"), mods: [] });
  await quiet([a, b]);
  disconnect(a, b);
  b.disk.units.clear();
  connect(a, b);
  await quiet([a, b]);
  expect(b.disk.units.size).toBe(1);
});

test.concurrent.each([7, 21, 99, 1234])("three devices, with changes at random and a connection that drops, seed %i", async (start) => {
  let seed = start;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const [a, b, c] = [new Phone("A", "mmmmmm"), new Phone("B", "bbbbbb"), new Phone("C", "zzzzzz")];
  const on = async (x: Phone, y: Phone) => {
    connect(x, y);
    await until(() => x.state(y) === "off" && y.state(x) === "off");
    x.sync.setRole(y.name, "mine");
    y.sync.setRole(x.name, "mine");
    x.sync.setSync(y.name, true);
    y.sync.setSync(x.name, true);
  };
  await on(a, b);
  await on(a, c);
  for (let i = 0; i < 150; i++) {
    const d = [a, b, c][rnd(3)];
    const id = ["pack0one", "pack0two"][rnd(2)];
    const key = packKey(id);
    const now = d.disk.get(key) as PackUnit | undefined;
    if (!now) d.disk.set(key, { info: info(`Pack ${rnd(3)}`), mods: [] });
    else if (rnd(12) === 0) d.disk.drop(key);
    else if (rnd(3) === 0) rnd(4) ? d.disk.set(configKey(id, `f${rnd(3)}`), { text: String(rnd(50)), mod: "", note: "" }) : d.disk.drop(configKey(id, `f${rnd(3)}`));
    else {
      const name = `Mod ${rnd(8)}`;
      now.mods = rnd(4) ? [...now.mods.filter((m) => m.name !== name), newMod({ name, version: String(rnd(30)) })] : now.mods.filter((m) => m.name !== name);
      d.disk.set(key, now);
    }
    if (rnd(15) === 0) {
      const other = [b, c][rnd(2)];
      if (a.peers.has(other.name)) disconnect(a, other);
      else connect(a, other);
    }
    if (rnd(2)) await sleep(rnd(12));
  }
  for (const x of [b, c]) if (!a.peers.has(x.name)) connect(a, x);
  await until(() => JSON.stringify(sums(a)) === JSON.stringify(sums(b)) && JSON.stringify(sums(a)) === JSON.stringify(sums(c)) && [a.state(b), a.state(c), b.state(a), c.state(a)].every((s) => s === "synced"), 8000);
  // One more round follows when both sides started at once.
  await sleep(400);
  const sent = a.sent + b.sent + c.sent;
  await sleep(500);
  // It comes to rest.
  expect(a.sent + b.sent + c.sent).toBe(sent);
}, 20_000);

test("sending one pack asks first", async () => {
  const [a, b] = await pair();
  const units = { [packKey(P)]: { info: info("Cozy"), mods: [newMod({ name: "Sodium" })] }, [configKey(P, "a")]: { text: Array.from({ length: 60_000 }, () => Math.random().toString(36)).join("\n"), mod: "", note: "" }, [configKey("other0", "a")]: { text: "", mod: "", note: "" } };
  const offer = { id: P, name: "Cozy", minecraft: "1.21.1", loader: "Fabric", version: "1", mods: 1, configs: 1, versions: 0, follow: false };
  expect(await a.sync.share("B", offer, { id: P, units })).toBe("sent");
  await until(() => b.got.length === 1);
  expect(Object.keys(b.got[0][0].units)).toEqual([packKey(P), configKey(P, "a")]);
  expect(b.got[0][0].units[configKey(P, "a")]).toEqual(units[configKey(P, "a")]);
  b.answer = "no";
  expect(await a.sync.share("B", offer, { id: P, units })).toBe("no");
  b.answer = "new";
  const lost = a.sync.share("B", offer, { id: P, units });
  await sleep(6);
  disconnect(a, b);
  expect(await lost).toBe("failed");
  expect(b.got.length).toBe(1);
});

test("nobody can send without being asked, and the demo device is ignored", async () => {
  const [a, b] = await pair();
  expect(await a.engine.tell("B", "pack abcdef", { id: P, units: {} })).toBe(false);
  for (const bad of [null, 1, "x", [], { v: 2 }, { v: 1 }, { v: 1, type: "offer" }, { v: 1, type: "part", id: "x", kind: "index", part: 1, parts: 1e9, data: "" }, { v: 1, type: "got" }, { v: 1, type: "hello", device: "<img>" }]) b.engine.receive(bad, { id: "A", name: "A" });
  expect(b.state(a)).toBe("off");
  const alone = new Phone("X", "xxxxxx");
  alone.peers.set("X", alone);
  alone.tell();
  await sleep(20);
  expect(alone.sync.devices[0].state).toBe("absent");
});

test("merging without having synced before keeps the mods of both", () => {
  const a: PackUnit = { info: info("A"), mods: [newMod({ name: "X", version: "1" })] };
  const b: PackUnit = { info: info("B"), mods: [newMod({ name: "X", version: "2" }), newMod({ name: "Y" })] };
  const m = mergePacks(undefined, a, b, true);
  expect([m.info.name, m.mods.map((x) => x.name + x.version)]).toEqual(["B", ["X2", "Y"]]);
});

const text = (d: Phone, path: string) => (d.disk.get(configKey(P, path)) as ConfigUnit | undefined)?.text;
const config = (t: string): ConfigUnit => ({ text: t, mod: "", note: "" });

test.each([["aaaaaa", "bbbbbb"], ["bbbbbb", "aaaaaa"]])("manual: changes wait until they are accepted, with %s and %s", async (x, y) => {
  const [a, b] = await synced(x, y);
  a.disk.set(packKey(P), { info: info("Cozy"), mods: [newMod({ name: "Sodium", version: "1" })] });
  a.disk.set(configKey(P, "one"), config("1"));
  a.disk.set(configKey(P, "two"), config("1"));
  await quiet([a, b]);
  b.sync.setManual("A", true);
  await quiet([a, b]);

  // From a, which is held back. From b, which isn't, because a is automatic.
  edit(a, (p) => void (p.mods[0].version = "2"));
  a.disk.set(configKey(P, "one"), config("2"));
  a.disk.drop(configKey(P, "two"));
  await until(() => b.state(a) === "review" && b.sync.waiting("A", P).size === 3);
  b.disk.set(configKey(P, "three"), config("b"));
  await until(() => text(a, "three") === "b");
  await until(() => b.state(a) === "review" && a.state(b) === "synced");
  // One more round follows when both sides started at once.
  await sleep(400);
  expect([pack(b).mods[0].version, text(b, "one"), text(b, "two")]).toEqual(["1", "1", "1"]);
  const sent = a.sent + b.sent;
  await sleep(300);
  expect(a.sent + b.sent).toBe(sent);
  expect(b.waits.length).toBeGreaterThan(0);

  // Nothing is lost when they meet again.
  disconnect(a, b);
  connect(a, b);
  await until(() => b.state(a) === "review" && b.sync.waiting("A", P).size === 3);
  await b.sync.accept("A", [P]);
  await quiet([a, b]);
  expect([pack(b).mods[0].version, text(b, "one"), b.disk.units.has(configKey(P, "two"))]).toEqual(["2", "2", false]);

  // Kept as it is here, until it changes again over there.
  a.disk.set(configKey(P, "one"), config("3"));
  await until(() => b.state(a) === "review");
  b.sync.skip("A", P);
  await until(() => b.state(a) === "synced" && a.state(b) === "synced");
  disconnect(a, b);
  connect(a, b);
  await until(() => b.state(a) === "synced" && a.state(b) === "synced");
  await sleep(100);
  expect([text(a, "one"), text(b, "one"), b.sync.devices[0].skipped]).toEqual(["3", "2", 1]);
  b.sync.unskip("A");
  await until(() => b.state(a) === "review");
  b.sync.skip("A", P);
  a.disk.set(configKey(P, "one"), config("4"));
  await until(() => b.state(a) === "review");

  // Both changed: accepting puts them together.
  edit(a, (p) => void p.mods.push(newMod({ name: "From A" })));
  edit(b, (p) => void p.mods.push(newMod({ name: "From B" })));
  await until(() => b.sync.waiting("A", P).has(packKey(P)));
  await sleep(100);
  expect(pack(b).mods.map((m) => m.name)).not.toContain("From A");
  await b.sync.accept("A", [P]);
  await quiet([a, b]);
  expect(pack(a).mods.map((m) => m.name).sort()).toEqual(["From A", "From B", "Sodium"]);

  // Back to automatic takes what waits.
  a.disk.drop(packKey(P));
  await until(() => b.state(a) === "review");
  expect(b.disk.units.size).toBeGreaterThan(0);
  b.sync.setManual("A", false);
  await quiet([a, b]);
  expect(b.disk.units.size).toBe(0);
});

test.concurrent.each([[3, true, false], [44, false, true], [505, true, true], [6006, true, true]])("manual with changes at random, seed %i", async (start, manualA, manualB) => {
  let seed = start;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const [a, b] = await synced("mmmmmm", "bbbbbb");
  a.sync.setManual("B", manualA);
  b.sync.setManual("A", manualB);
  for (let i = 0; i < 120; i++) {
    const [d, other] = rnd(2) ? [a, b] : [b, a];
    const now = d.disk.get(packKey(P)) as PackUnit | undefined;
    if (!now) d.disk.set(packKey(P), { info: info("Cozy"), mods: [] });
    else if (rnd(15) === 0) d.disk.drop(packKey(P));
    else if (rnd(2)) rnd(4) ? d.disk.set(configKey(P, `f${rnd(3)}`), config(String(rnd(50)))) : d.disk.drop(configKey(P, `f${rnd(3)}`));
    else d.disk.set(packKey(P), { ...now, mods: [...now.mods.filter((m) => m.name !== `Mod ${i % 5}`), newMod({ name: `Mod ${i % 5}`, version: String(rnd(30)) })] });
    const what = rnd(8);
    if (what === 0) await d.sync.accept(other.name, [P]);
    if (what === 1) d.sync.skip(other.name, P);
    if (rnd(25) === 0) (disconnect(a, b), connect(a, b));
    if (rnd(2)) await sleep(rnd(12));
  }
  const rest = () => until(() => [a.state(b), b.state(a)].every((s) => s === "synced" || s === "review"), 8000);
  await rest();
  await sleep(500);
  await rest();
  const sent = a.sent + b.sent;
  await sleep(500);
  expect(a.sent + b.sent).toBe(sent);
  // Whatever was skipped or waits, taking everything makes them the same.
  a.sync.setManual("B", false);
  b.sync.setManual("A", false);
  await quiet([a, b]);
}, 25_000);

test("older versions of the plugin don't sync, so that they can't lose releases", async () => {
  const [a, b] = [new Phone("A", "aaaaaa"), new Phone("B", "bbbbbb")];
  a.peers.set("B", b);
  a.tell();
  await a.engine.ready;
  a.engine.isOld("B");
  expect(a.state(b)).toBe("old");
  a.sync.setSync("B", true);
  expect(a.state(b)).toBe("old");
  expect(a.asked).toEqual([]);
});

test("new releases only go to devices that may have them, and only come from where the pack came from", async () => {
  const [a, b] = await pair();
  const c = new Phone("C", "cccccc");
  connect(b, c);
  const offer = { id: P, name: "Cozy", minecraft: "", loader: "Fabric", version: "1", mods: 0, configs: 0, versions: 0, follow: false };
  const units = { [packKey(P)]: { info: info("Cozy"), mods: [] } };
  a.release = { version: "1.1.0", date: "2026-01-01T10:00:00" };
  await a.sync.share("B", offer, { id: P, units });
  await until(() => b.got.length === 1);
  a.sync.announce(P);
  expect(await b.sync.getRelease("A", P, [])).toBe(null);
  expect(b.known).toEqual({});

  await a.sync.share("B", { ...offer, follow: true }, { id: P, units, follow: true });
  await until(() => !!b.sync.source(P));
  a.sync.announce(P);
  await until(() => b.known[P]?.version === "1.1.0");
  expect((await b.sync.getRelease("A", P, []))?.units[packKey(P)]).toMatchObject({ info: { version: "1.1.0" } });
  expect(await b.sync.getRelease("A", P, ["broken"])).toBe(null);
  await until(() => !!c.engine.devices[0]?.device);
  expect(await c.engine.tell("B", "latest", { packs: { [P]: { version: "6.6.6", date: "" } } })).toBe(true);
  await sleep(20);
  expect(b.known[P].version).toBe("1.1.0");

  // Asked for again when they meet, and not given any more once it's taken back.
  disconnect(a, b);
  a.release = { version: "1.2.0", date: "2026-02-01T10:00:00" };
  connect(a, b);
  await until(() => b.known[P].version === "1.2.0");
  a.sync.unfollow(P, "B/bbbbbb");
  a.release = { version: "1.3.0", date: "2026-03-01T10:00:00" };
  a.sync.announce(P);
  await sleep(20);
  expect(b.known[P].version).toBe("1.2.0");
  expect(await b.sync.getRelease("A", P, [])).toBe(null);
});

test("something that never arrives as it was announced doesn't sync without end", async () => {
  const [a, b] = await synced();
  a.disk.set(packKey(P), { info: info("Cozy"), mods: [] });
  await quiet([a, b]);
  const s: Snapshot = { version: "1", date: "", minecraft: "", loader: "Fabric", loaderVersion: "", note: "x".repeat(30_000), changes: [], mods: [], configs: [], title: "", archived: false, files: [] };
  b.disk.set(versionKey(P, "1"), s);
  await until(() => a.state(b) === "synced" && b.state(a) === "synced");
  await sleep(200);
  const sent = a.sent + b.sent;
  await sleep(300);
  expect(a.sent + b.sent).toBe(sent);
});

test("what version 1.1.0 remembered goes on, without allowing it again", async () => {
  const old: PackUnit = { info: info("Cozy"), mods: [newMod({ name: "Sodium", version: "1" }), newMod({ name: "Lithium", version: "1" })] };
  const gone = configKey(P, "gone");
  const base = { [packKey(P)]: sumOf("p", old), [gone]: sumOf("c", config("1")) };
  const saved = (device: string, other: string, name: string) => ({ device, partners: { [`${name}/${other}`]: { name, last: 5, base, packs: { [packKey(P)]: old }, manual: false, skipped: {} } }, gone: {}, followers: {}, sources: {} });
  const [a, b] = [new Phone("A", "aaaaaa", saved("aaaaaa", "bbbbbb", "B")), new Phone("B", "bbbbbb", { ...saved("bbbbbb", "aaaaaa", "A"), gone: { [gone]: Date.now() } })];
  const change = (d: Phone, i: number) => d.disk.set(packKey(P), { ...old, mods: old.mods.map((m, n) => (n === i ? { ...m, version: "2" } : m)) });
  change(a, 0);
  change(b, 1);
  a.disk.set(gone, config("1"));
  connect(a, b);
  await quiet([a, b]);
  expect([a.asked, b.asked]).toEqual([[], []]);
  expect([a.sync.role("B"), b.sync.role("A")]).toEqual(["mine", "mine"]);
  expect(pack(a).mods.map((m) => m.version)).toEqual(["2", "2"]);
  expect(a.disk.units.has(gone)).toBe(false);
  expect(syncBefore(readMemory(null))).toBe(null);
});

test("only your own devices sync, whatever the other side wants", async () => {
  const [a, b] = await pair();
  a.disk.set(packKey(P), { info: info("Cozy"), mods: [] });
  b.sync.setRole("A", "friend");
  b.sync.setSync("A", true);
  expect(b.state(a)).toBe("off");
  a.sync.setSync("B", true);
  await until(() => a.state(b) === "declined");
  expect([b.asked, b.disk.units.size]).toEqual([[], 0]);
  // Nobody said whose it is: asked about, but not turned on.
  const c = new Phone("C", "cccccc");
  connect(a, c);
  a.sync.setRole("C", "mine");
  await until(() => c.state(a) === "off");
  a.sync.setSync("C", true);
  await until(() => c.state(a) === "asked");
  expect(c.asked).toEqual(["A"]);
  c.sync.setSync("A", true);
  await sleep(40);
  expect([c.state(a), c.disk.units.size]).toEqual(["asked", 0]);
  c.sync.setRole("A", "friend");
  await until(() => a.state(c) === "declined");
  expect(c.disk.units.size).toBe(0);
});

test("a device that becomes a friend stops syncing, also when it isn't here", async () => {
  const [a, b] = await synced();
  a.disk.set(packKey(P), { info: info("Cozy"), mods: [] });
  await quiet([a, b]);
  a.sync.setRole("B", "friend");
  await until(() => b.state(a) === "declined");
  edit(b, (p) => void (p.info.version = "9"));
  edit(a, (p) => void (p.info.version = "2"));
  await sleep(60);
  expect([pack(a).info.version, pack(b).info.version]).toEqual(["2", "9"]);

  const [x, y] = await synced();
  disconnect(x, y);
  expect(x.sync.away).toMatchObject([{ id: "B", role: "mine" }]);
  x.sync.setRole("B", "friend");
  expect(x.engine.away).toEqual([]);
  connect(x, y);
  await until(() => y.state(x) === "declined");
  expect(x.state(y)).toBe("off");
  disconnect(x, y);
  x.sync.forget("B");
  expect([x.sync.away, x.sync.role("B")]).toEqual([[], undefined]);
});

test("a friend only gets what they may have, in packs and in releases", async () => {
  const [a, b] = await pair();
  const mods = [newMod({ name: "Sodium", note: "secret" })];
  const version = (v: string, archived: boolean): Snapshot => ({ version: v, date: "", minecraft: "", loader: "Fabric", loaderVersion: "", note: "For all", changes: ["Sodium added", "Config a changed"], mods, configs: [{ path: "a", sum: "1" }], title: "", archived, files: [{ path: "a", text: "1" }] });
  const full = (): Bundle => ({ id: P, units: { [packKey(P)]: { info: info("Cozy"), mods }, [configKey(P, "a")]: { text: "1", mod: "", note: "secret" }, [versionKey(P, "1")]: version("1", false), [versionKey(P, "0")]: version("0", true) } });
  const offer = { id: P, name: "Cozy", minecraft: "", loader: "Fabric", version: "1", mods: 1, configs: 1, versions: 2, follow: false };
  const get = async () => {
    const n = b.got.length;
    expect(await a.sync.share("B", offer, full())).toBe("sent");
    await until(() => b.got.length > n);
    return b.got[n][0];
  };
  expect(await get()).toMatchObject({ units: full().units });
  expect((await get()).limits).toBe(undefined);

  a.sync.setRole("B", "friend");
  const some = await get();
  expect(Object.keys(some.units)).toEqual([packKey(P), configKey(P, "a"), versionKey(P, "1")]);
  expect(JSON.stringify(some)).not.toContain("secret");
  expect(some.limits).toEqual({ configs: true, notes: false });

  a.sync.setAccess("B", { limits: { configs: false, notes: true } });
  const bare = await get();
  expect(Object.keys(bare.units)).toEqual([packKey(P), versionKey(P, "1")]);
  expect(bare.units[versionKey(P, "1")]).toMatchObject({ files: [], configs: [], changes: ["Sodium added"], note: "For all" });
  expect(JSON.stringify(bare)).toContain("secret");

  // Releases are fetched later, and go through the same.
  a.release = { version: "1.1.0", date: "" };
  a.sync.memory.followers[P] = { "B/bbbbbb": "B" };
  a.releaseUnits = full().units;
  expect(Object.keys((await b.sync.getRelease("A", P, []))!.units)).toEqual([packKey(P), versionKey(P, "1")]);

  // Who isn't chosen yet is treated like a friend.
  const c = new Phone("C", "cccccc");
  connect(a, c);
  await until(() => a.state(c) === "off");
  await a.sync.share("C", offer, full());
  await until(() => c.got.length === 1);
  expect(JSON.stringify(c.got[0])).not.toContain("secret");
  expect(c.got[0][0].units[versionKey(P, "0")]).toBe(undefined);
});

test("a friend who may not send is turned down without a question", async () => {
  const [a, b] = await pair();
  const offer = { id: P, name: "Cozy", minecraft: "", loader: "Fabric", version: "1", mods: 0, configs: 0, versions: 0, follow: false };
  b.sync.setRole("A", "friend");
  b.sync.setAccess("A", { sends: false });
  expect(await a.sync.share("B", offer, { id: P, units: { [packKey(P)]: { info: info("Cozy"), mods: [] } } })).toBe("no");
  expect([b.offered, b.got.length]).toEqual([0, 0]);
  b.sync.setRole("A", "mine"); // what was chosen for a friend doesn't count for your own
  expect(await a.sync.share("B", offer, { id: P, units: { [packKey(P)]: { info: info("Cozy"), mods: [] } } })).toBe("sent");
  expect(b.offered).toBe(1);
});

test("a new device after Connect is asked about, once, and a known one isn't", async () => {
  const [a, b] = [new Phone("A", "aaaaaa"), new Phone("B", "bbbbbb")];
  a.sync.expect("friend");
  connect(a, b);
  await until(() => a.arrived.length > 0 && b.state(a) === "off");
  expect([a.arrived, b.arrived, a.sync.role("B")]).toEqual([[["B", "friend"]], [], undefined]);
  a.sync.setRole("B", "mine");
  a.sync.expect("friend");
  disconnect(a, b);
  connect(a, b);
  await until(() => a.state(b) === "off");
  await sleep(20);
  expect([a.arrived.length, a.sync.role("B")]).toEqual([1, "mine"]);
});

test("what is remembered about people is checked", () => {
  const { people } = readMemory({ people: { a: { name: "A", role: "friend", sends: false, limits: { configs: false } }, b: { role: "admin" }, c: 1, d: { name: "D", role: "mine" } } });
  expect(people).toEqual({ a: { name: "A", role: "friend", sends: false, limits: { configs: false, notes: false } }, d: { name: "D", role: "mine", sends: true, limits: { configs: true, notes: false } } });
  expect(readMemory({ people: [] }).people).toEqual({});
});
