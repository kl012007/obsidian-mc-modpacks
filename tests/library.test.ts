import type { App } from "obsidian";
import { expect, test, vi } from "vitest";
import { Library } from "../src/library";
import { checksum, newMod, PackInfo, SIMPLE, tidyNote } from "../src/pack";
import { ConfigUnit, configKey, packKey, PackUnit, versionKey } from "../src/units";

const { File, Folder } = vi.hoisted(() => {
  class Any {
    constructor(public path: string) {}
    get name() { return this.path.split("/").pop()!; }
  }
  class File extends Any {
    text = "";
    stat = { mtime: 1, ctime: 1 };
    get basename() { return this.name.replace(/\.md$/, ""); }
  }
  class Folder extends Any {
    children: Any[] = [];
  }
  return { File, Folder };
});
vi.mock("obsidian", () => ({
  TFile: File, TFolder: Folder,
  normalizePath: (p: string) => p.replace(/^\/+|\/+$/g, ""),
  // Enough YAML for flat properties.
  stringifyYaml: (o: object) => Object.entries(o).map(([k, v]) => `${k}: ${JSON.stringify(v)}\n`).join(""),
  parseYaml: (t: string) => Object.fromEntries(t.split("\n").map((l) => [l.slice(0, l.indexOf(":")), JSON.parse(l.slice(l.indexOf(":") + 1)) as unknown])),
}));
vi.stubGlobal("window", globalThis);

function vault() {
  const all = new Map<string, InstanceType<typeof File> | InstanceType<typeof Folder>>([["", new Folder("")]]);
  const trash: string[] = [];
  const parent = (p: string) => all.get(p.slice(0, Math.max(0, p.lastIndexOf("/")))) as InstanceType<typeof Folder>;
  const put = <T extends InstanceType<typeof File> | InstanceType<typeof Folder>>(f: T): T => (all.set(f.path, f), parent(f.path).children.push(f), f);
  const app = {
    vault: {
      getRoot: () => all.get(""),
      getAbstractFileByPath: (p: string) => all.get(p) ?? null,
      getFileByPath: (p: string) => all.get(p) ?? null,
      createFolder: async (p: string) => put(new Folder(p)),
      create: async (p: string, text: string) => Object.assign(put(new File(p)), { text }),
      read: async (f: InstanceType<typeof File>) => f.text,
      process: async (f: InstanceType<typeof File>, run: (t: string) => string) => (f.text = run(f.text)),
    },
    fileManager: {
      processFrontMatter: async (f: InstanceType<typeof File>, run: (p: Record<string, unknown>) => void) => {
        const [, yaml, rest] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(f.text)!;
        const props = Object.fromEntries(yaml.split("\n").map((l) => [l.slice(0, l.indexOf(":")), JSON.parse(l.slice(l.indexOf(":") + 1)) as unknown]));
        run(props);
        f.text = `---\n${Object.entries(props).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n")}\n---\n${rest}`;
      },
      trashFile: async (f: { path: string }) => {
        trash.push(f.path);
        for (const p of [...all.keys()]) if (p === f.path || p.startsWith(`${f.path}/`)) ((parent(p).children = parent(p).children.filter((c) => c.path !== p)), all.delete(p));
      },
    },
  };
  return { library: new Library(app as unknown as App, () => "Modpacks"), trash, all };
}
const info = (more: Partial<PackInfo> = {}): PackInfo => ({ name: "Cozy", version: "1.0.0", minecraft: "1.21.1", loader: "Fabric", loaderVersion: "0.16", status: "Playing", biome: "Plains", summary: "", ...SIMPLE, ...more });
const mods = (o: Record<string, string>) => Object.entries(o).map(([name, version]) => newMod({ name, version }));
const show = (l: Library, file: string) => {
  const p = l.pack(file)!;
  return { version: p.info.version, mods: p.mods.map((m) => `${m.name} ${m.version}`), configs: Object.fromEntries(p.configs.map((c) => [c.path, c.text])), all: p.snapshots.map((s) => `${s.version}${s.archived ? " archived" : ""}`).sort() };
};
const set = (l: Library, file: string, m: Record<string, string>) => l.saveMods(file, () => mods(m));

test("simple versions stay as they were", async () => {
  const { library: l, all } = vault();
  const file = await l.create(info(), mods({ Sodium: "1" }), [{ path: "config/a.json", text: "1" }]);
  await l.saveVersion(file, "1.0.0", "First");
  const note = (all.get("Modpacks/Cozy/Versions/1.0.0.md") as InstanceType<typeof File>).text;
  expect(note).not.toMatch(/title|archived|Config files/);
  expect((all.get(file) as InstanceType<typeof File>).text).not.toMatch(/releases|archive_old|origin/);
  await set(l, file, { Sodium: "2" });
  await l.keepOld(file);
  await l.saveConfigs(file, [{ path: "config/a.json", text: "2" }]);
  await l.restore(file, l.pack(file)!.snapshots[0]);
  expect(show(l, file)).toEqual({ version: "1.0.0", mods: ["Sodium 1"], configs: { "config/a.json": "2" }, all: ["1.0.0"] });
  expect(l.latest(l.pack(file)!.id)).toBe(null);
});

test("releases keep the configs, and old ones are archived if that is on", async () => {
  const { library: l, trash } = vault();
  const tricky = "### not/a/file\n## Mods\n```\n````toml\n| a |\n";
  const file = await l.create(info({ releases: true }), mods({ Sodium: "1" }), [{ path: "config/a.json", text: tricky }, { path: "b.txt", text: "" }]);
  await l.saveVersion(file, "1.0.0", "# Hello\n\n## Mods\n```dataviewjs\nx()", "First");
  const first = l.pack(file)!.snapshots[0];
  expect(first.note).toBe("### Hello\n\n### Mods\n```\nx()\n```");
  expect(tidyNote(first.note)).toBe(first.note);
  expect([first.title, first.mods.length, first.files.map((f) => f.path), first.files[0].text]).toEqual(["First", 1, ["b.txt", "config/a.json"], ""]);
  expect(first.files[1].text).toBe(tricky.trimEnd());

  await set(l, file, { Sodium: "2" });
  await l.saveVersion(file, "1.1.0", "");
  expect(show(l, file).all).toEqual(["1.0.0", "1.1.0"]);
  await l.saveInfo(file, { ...l.pack(file)!.info, autoArchive: true });
  await set(l, file, { Sodium: "3" });
  await l.saveVersion(file, "1.2.0", "");
  expect(show(l, file).all).toEqual(["1.0.0 archived", "1.1.0 archived", "1.2.0"]);

  // Something unsaved is kept before going back. What wasn't there goes to the trash.
  await set(l, file, { Sodium: "4" });
  await l.saveConfigs(file, [{ path: "new.txt", text: "n" }]);
  await l.restore(file, l.pack(file)!.snapshots.find((s) => s.version === "1.0.0")!);
  const day = new Date().toISOString().slice(0, 10);
  expect(show(l, file)).toEqual({ version: "1.0.0", mods: ["Sodium 1"], configs: { "b.txt": "", "config/a.json": tricky.trimEnd() }, all: ["1.0.0 archived", "1.1.0 archived", "1.2.0", `1.2.0+${day} archived`] });
  expect(trash).toEqual(["Modpacks/Cozy/Configs/new.txt.md"]);
  expect(l.changes(l.pack(file)!)).toEqual([]);
  // Nothing new, so nothing more is kept.
  await l.keepOld(file);
  expect(show(l, file).all.length).toBe(4);
});

test("a pack that follows someone gets releases and keeps its own changes", async () => {
  const [{ library: a }, { library: b, trash }] = [vault(), vault()];
  const file = await a.create(info({ releases: true, summary: "Mine" }), mods({ Sodium: "1", Iris: "1", Gone: "1" }), [{ path: "same", text: "1" }, { path: "both", text: "1" }, { path: "gone", text: "1" }]);
  const id = a.pack(file)!.id;
  expect(a.releaseBundle(id)).toBe(null);
  await a.saveVersion(file, "1.0.0", "");
  await set(a, file, { Secret: "0" });
  const first = a.releaseBundle(id)!;
  expect((first.units[packKey(id)] as PackUnit).mods.length).toBe(3);

  const copy = await b.receive(first, "new", "Desk");
  const got = b.pack(copy)!;
  expect(got.id).not.toBe(id);
  expect(got.info).toMatchObject({ releases: true, origin: "Desk", originId: id, originVersion: "1.0.0", version: "1.0.0" });
  expect(b.changes(got)).toEqual([]);
  expect(b.has(id)?.file).toBe(copy);
  await b.saveInfo(copy, { ...got.info, autoArchive: true, summary: "Theirs" });
  await set(b, copy, { Sodium: "1", Iris: "9", Gone: "1", Extra: "1" });
  await b.saveConfigs(copy, [{ path: "both", text: "b" }, { path: "own", text: "b" }]);

  await set(a, file, { Sodium: "2", Iris: "2", New: "1" });
  await a.saveConfigs(file, [{ path: "same", text: "2" }, { path: "both", text: "2" }]);
  await a.trash(a.pack(file)!.configs.filter((c) => c.path === "gone").map((c) => c.file));
  await a.saveVersion(file, "1.1.0", "News");
  const next = a.releaseBundle(id, ["1.0.0 " + got.snapshots[0].date])!;
  expect(Object.keys(next.units).filter((k) => k[0] === "v")).toEqual([versionKey(id, "1.1.0")]);
  await b.pull(copy, next);
  const day = new Date().toISOString().slice(0, 10);
  expect(show(b, copy)).toEqual({ version: "1.1.0", mods: ["Extra 1", "Iris 2", "New 1", "Sodium 2"], configs: { same: "2", both: "2", own: "b" }, all: ["1.0.0 archived", `1.0.0+${day} archived`, "1.1.0"] });
  expect(trash.sort()).toEqual(["Modpacks/Cozy/Configs/both.md", "Modpacks/Cozy/Configs/gone.md"]);
  expect(b.pack(copy)!.info).toMatchObject({ summary: "Theirs", originVersion: "1.1.0", autoArchive: true });

  // A plain copy says nothing about where it came from, and an update keeps the settings here.
  const plain = await b.bundle(copy);
  expect((plain.units[packKey(plain.id)] as PackUnit).info).toMatchObject(SIMPLE);
  const full = await a.bundle(file);
  await b.receive(full, "update", "Desk");
  expect(b.pack(copy)!.info).toMatchObject({ releases: true, autoArchive: true, originId: id, summary: "Mine" });
  expect(b.packs.length).toBe(1);
  await b.receive(await a.bundle(file), "new", "Desk");
  expect(b.packs.length).toBe(2);
});

test("what waits is described in words", async () => {
  const { library: l } = vault();
  const file = await l.create(info(), mods({ Sodium: "1" }), [{ path: "a", text: "1" }]);
  const { id } = l.pack(file)!;
  const unit = { info: info({ version: "2", status: "Archived" }), mods: mods({ Sodium: "2" }) };
  expect(l.preview(id, new Map([[packKey(id), unit], [configKey(id, "a"), null], [configKey(id, "b"), { text: "x", mod: "", note: "" } as ConfigUnit]]))).toEqual({
    name: "Cozy", state: "changed", changes: ["Pack version 1.0.0 → 2", "Status Playing → Archived", "Sodium 1 → 2", "Config b added", "Config a removed"],
  });
  expect(l.preview("other0", new Map([[packKey("other0"), unit]]))).toEqual({ name: "Cozy", state: "new", changes: ["Added 1 mod"] });
  expect(l.preview(id, new Map([[packKey(id), null]])).state).toBe("gone");
});

test("what a friend keeps isn't lost here", async () => {
  const { library: l, trash } = vault();
  const noted = (version: string, note: string) => [newMod({ name: "Sodium", version, note })];
  const file = await l.receive({ id: "friend00", follow: true, units: { [packKey("friend00")]: { info: info(), mods: noted("1", "") }, [configKey("friend00", "a")]: { text: "1", mod: "", note: "" }, [versionKey("friend00", "1.0.0")]: { version: "1.0.0", date: "", minecraft: "1.21.1", loader: "Fabric", loaderVersion: "0.16", note: "", changes: [], mods: noted("1", ""), configs: [{ path: "a", sum: checksum("1") }], title: "", archived: false, files: [{ path: "a", text: "1" }] } } }, "new", "Friend");
  await l.saveMods(file, () => noted("1", "mine"));
  await l.receive({ id: "friend00", follow: true, limits: { configs: false, notes: false }, units: { [packKey("friend00")]: { info: info({ version: "1.1.0" }), mods: noted("2", "") }, [versionKey("friend00", "1.0.0")]: { version: "1.0.0", date: "", minecraft: "1.21.1", loader: "Fabric", loaderVersion: "0.16", note: "", changes: [], mods: noted("1", ""), configs: [], title: "", archived: false, files: [] } } }, "update", "Friend");
  expect(l.pack(file)!.mods).toMatchObject([{ version: "2", note: "mine" }]);
  expect(show(l, file)).toMatchObject({ version: "1.1.0", configs: { a: "1" } });
  expect(l.pack(file)!.snapshots.find((s) => s.version === "1.0.0")!.files.length).toBe(1);
  expect(trash).toEqual([]);

  // A plain copy, over one that is here.
  const other = await l.receive({ id: "plain000", units: { [packKey("plain000")]: { info: info({ name: "Plain" }), mods: noted("1", "") }, [configKey("plain000", "a")]: { text: "1", mod: "", note: "mine" } } }, "new");
  await l.saveMods(other, () => noted("1", "mine"));
  await l.receive({ id: "plain000", limits: { configs: true, notes: false }, units: { [packKey("plain000")]: { info: info({ name: "Plain" }), mods: noted("2", "") }, [configKey("plain000", "a")]: { text: "1", mod: "", note: "" } } }, "update");
  expect(l.pack(other)!.mods).toMatchObject([{ version: "2", note: "mine" }]);
  expect(l.pack(other)!.configs).toMatchObject([{ note: "mine" }]);
  expect(trash).toEqual([]);
});
