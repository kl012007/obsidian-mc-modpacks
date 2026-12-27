import { expect, test } from "vitest";
import { newMod, PackInfo } from "../src/pack";
import { Answer, Bundle, Peer, readMemory, Store, Sync } from "../src/sync";
import { ConfigUnit, configKey, Key, mergePacks, packKey, PackUnit, readKey, sumOf, Unit } from "../src/units";
import { Wire } from "../src/wire";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const info = (name: string, more: Partial<PackInfo> = {}): PackInfo => ({ name, version: "1.0.0", minecraft: "1.21.1", loader: "Fabric", loaderVersion: "", status: "Playing", biome: "Plains", summary: "", ...more });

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
  problems: unknown[] = [];
  sync: Sync;
  sent = 0;
  constructor(readonly name: string, device: string) {
    this.sync = new Sync(this.disk, readMemory({ device }), (m, to) => this.send(m, to), {
      changed: () => {}, save: () => {},
      offered: async () => this.answer,
      asked: (p) => void this.asked.push(p.name),
      received: async (b, as) => void this.got.push([b, as]),
      problem: (e) => void this.problems.push(e),
    }, 1500);
    this.disk.onChange = () => this.sync.touch();
    this.disk.onGone = (k) => this.sync.deleted(k);
  }
  send(m: unknown, to: string) {
    const other = this.peers.get(to);
    if (!other) throw new Error("Not connected");
    const text = JSON.stringify(m);
    if (text.length > 60_000) throw new Error("Too long");
    this.sent++;
    setTimeout(() => other.peers.get(this.name) === this && other.sync.receive(JSON.parse(text), { id: this.name, name: this.name }), 1);
  }
  tell() {
    this.sync.setPeers([...this.peers.keys()].map((id): Peer => ({ id, name: id })));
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
const P = "cozy00";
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
    await until(() => x.state(y) !== "absent" && y.state(x) !== "absent");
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
  const offer = { id: P, name: "Cozy", minecraft: "1.21.1", loader: "Fabric", version: "1", mods: 1, configs: 1, versions: 0 };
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
  expect(await a.sync.wire.transfer("B", "pack abcdef", { id: P, units: {} })).toBe(false);
  expect(await a.sync.wire.transfer("B", "index", { index: {} })).toBe(false);
  for (const bad of [null, 1, "x", [], { v: 2 }, { v: 1 }, { v: 1, type: "offer" }, { v: 1, type: "part", id: "x", kind: "index", part: 1, parts: 1e9, data: "" }, { v: 1, type: "got" }, { v: 1, type: "hello", device: "<img>" }]) b.sync.receive(bad, { id: "A", name: "A" });
  expect(b.state(a)).toBe("off");
  const alone = new Phone("X", "xxxxxx");
  alone.peers.set("X", alone);
  alone.tell();
  await sleep(20);
  expect(alone.sync.devices[0].state).toBe("absent");
});

test("a transfer in parts", async () => {
  let got: unknown;
  const wires: Wire[] = [];
  const link = (n: number) => (m: unknown) => void setTimeout(() => wires[1 - n].message(m as Record<string, unknown>, "x"), 0);
  wires.push(new Wire(link(0), () => {}, () => false), new Wire(link(1), (_, d) => (got = d), () => true));
  const data = { text: "Ünïcödé 🟩 " + Array.from({ length: 90_000 }, () => Math.random()).join() };
  expect(await wires[0].transfer("x", "k", data)).toBe(true);
  expect(got).toEqual(data);
});

test("merging without having synced before keeps the mods of both", () => {
  const a: PackUnit = { info: info("A"), mods: [newMod({ name: "X", version: "1" })] };
  const b: PackUnit = { info: info("B"), mods: [newMod({ name: "X", version: "2" }), newMod({ name: "Y" })] };
  const m = mergePacks(undefined, a, b, true);
  expect([m.info.name, m.mods.map((x) => x.name + x.version)]).toEqual(["B", ["X2", "Y"]]);
});
