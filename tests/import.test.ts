import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { compare, describe as say, mergeMods } from "../src/changes";
import { guessMod, readFiles, readList, readZip } from "../src/import";
import { newMod } from "../src/pack";

const j = (o: unknown) => strToU8(JSON.stringify(o));
const jar = (files: Record<string, Uint8Array>) => zipSync(files);
const fabricJar = jar({ "fabric.mod.json": strToU8('{"id":"lithium","name":"Lithium","version":"0.14.3+mc1.21.1","environment":"*","description":"a\nb","contact":{"homepage":"https://modrinth.com/mod/lithium"}}') });
const forgeJar = jar({
  "META-INF/mods.toml": strToU8('modLoader="javafml"\n[[mods]]\nmodId="create"\nversion="${file.jarVersion}"\ndisplayName="Create"\n'),
  "META-INF/MANIFEST.MF": strToU8("Manifest-Version: 1.0\r\nImplementation-Version: 0.5.1.f\r\n"),
});

test("a Modrinth pack", () => {
  const pack = readZip("x.mrpack", zipSync({
    "modrinth.index.json": j({
      name: "Cozy", versionId: "1.4.0", summary: "Nice", dependencies: { minecraft: "1.21.1", "fabric-loader": "0.16.9" },
      files: [
        { path: "mods/sodium-fabric-0.6.5+mc1.21.1.jar", downloads: ["https://cdn.modrinth.com/data/AANobbMI/versions/x/sodium.jar"], env: { client: "required", server: "unsupported" } },
        { path: "shaderpacks/Complementary_r5.2.zip", downloads: [] },
      ],
    }),
    "overrides/mods/lithium-0.14.3.jar": fabricJar,
    "overrides/config/sodium-options.json": strToU8("{}"),
    "client-overrides/options.txt": strToU8("fov:0.5"),
    "overrides/config/pic.png": strToU8("no"),
    "overrides/config/bad.json": new Uint8Array([0xff, 0xfe, 0x00]),
  }));
  expect(pack).toMatchObject({ kind: "Modrinth pack", name: "Cozy", version: "1.4.0", minecraft: "1.21.1", loader: "Fabric", loaderVersion: "0.16.9" });
  expect(pack.mods.map((m) => [m.name, m.version, m.side, m.category])).toEqual([["Complementary", "r5.2", "Both", "Shader"], ["Lithium", "0.14.3", "Both", ""], ["Sodium", "0.6.5", "Client", ""]]);
  expect(pack.mods[2].url).toBe("https://modrinth.com/project/AANobbMI");
  expect(pack.configs.map((c) => c.path)).toEqual(["config/sodium-options.json", "options.txt"]);
  expect(pack.problems).toEqual(["1 config file was too large or not text."]);
});

test("a CurseForge pack", () => {
  const pack = readZip("x.zip", zipSync({
    "manifest.json": j({ name: "ATM", version: "0.3", minecraft: { version: "1.20.1", modLoaders: [{ id: "forge-47.2.0", primary: true }] }, files: [{ projectID: 1, fileID: 2 }, { projectID: 3, fileID: 4 }] }),
    "modlist.html": strToU8('<ul>\n<li><a href="https://www.curseforge.com/minecraft/mc-mods/jei">Just Enough Items (JEI) (by mezz)</a></li>\n</ul>'),
    "overrides/config/jei/jei.toml": strToU8("a=1"),
  }));
  expect(pack).toMatchObject({ name: "ATM", loader: "Forge", loaderVersion: "47.2.0", minecraft: "1.20.1" });
  expect(pack.mods).toEqual([newMod({ name: "Just Enough Items (JEI)", url: "https://www.curseforge.com/minecraft/mc-mods/jei" })]);
  expect(pack.problems[0]).toContain("1 of 2 mods");
  expect(guessMod("config/jei/jei.toml", pack.mods)).toBe("Just Enough Items (JEI)");
});

test("a Prism instance inside of a folder", () => {
  const pack = readZip("My.zip", zipSync({
    "My/mmc-pack.json": j({ components: [{ uid: "net.minecraft", version: "1.21.1" }, { uid: "net.neoforged", version: "21.1.90" }] }),
    "My/instance.cfg": strToU8("[General]\nname=My instance\n"),
    "My/.minecraft/mods/create.jar.disabled": forgeJar,
    "My/minecraft/config/create.toml": strToU8("a=1"),
  }));
  expect(pack).toMatchObject({ name: "My instance", loader: "NeoForge", loaderVersion: "21.1.90", minecraft: "1.21.1" });
  expect(pack.mods).toEqual([newMod({ name: "Create", version: "0.5.1.f", off: true })]);
  expect(pack.configs[0].path).toBe("config/create.toml");
});

test("jars, and files that are something else", () => {
  const found = readFiles([{ name: "lithium.jar", data: fabricJar }, { name: "broken-1.0.jar", data: strToU8("no") }]);
  expect(found.loader).toBe("Fabric");
  expect(found.mods.map((m) => m.name)).toEqual(["Broken", "Lithium"]);
  expect(() => readZip("x.zip", strToU8("no"))).toThrow("can't be opened");
  expect(() => readZip("x.zip", zipSync({ a: strToU8("b") }))).toThrow("no mods or configs");
  expect(() => readFiles([{ name: "x.png", data: strToU8("") }])).toThrow("Choose");
});

test("a pasted list", () => {
  expect(readList("- Sodium 0.6.5\n1. [Iris](https://modrinth.com/mod/iris) 1.8\n\nhttps://modrinth.com/mod/mod-menu\n* Lithium\nlithium-fabric-0.14.jar\nJourneyMap 2\n[ ] Create: 6.0.1", "1.21.1").map((m) => [m.name, m.version, m.url])).toEqual([
    ["Sodium", "0.6.5", ""], ["Iris", "1.8", "https://modrinth.com/mod/iris"], ["Mod Menu", "", "https://modrinth.com/mod/mod-menu"], ["Lithium", "", ""], ["JourneyMap 2", "", ""], ["Create", "6.0.1", ""],
  ]);
});

test("what changed", () => {
  const base = { minecraft: "1.21", loader: "Fabric" as const, loaderVersion: "0.16", configs: [{ path: "a", sum: "1" }, { path: "b", sum: "1" }] };
  const before = { ...base, mods: [newMod({ name: "Sodium", version: "0.5" }), newMod({ name: "Old" }), newMod({ name: "Iris" })] };
  const after = { ...base, minecraft: "1.21.1", configs: [{ path: "a", sum: "2" }, { path: "c", sum: "1" }], mods: [newMod({ name: "sodium", version: "0.6" }), newMod({ name: "New", version: "1" }), newMod({ name: "Iris", off: true })] };
  expect(compare(before, after).map(say)).toEqual(["Minecraft 1.21 → 1.21.1", "Added New 1", "sodium 0.5 → 0.6", "Turned off Iris", "Removed Old", "Config a changed", "Config c added", "Config b removed"]);
  expect(compare(after, after)).toEqual([]);
});

test("reading a pack again keeps what was written by hand", () => {
  const mine = [newMod({ name: "Sodium", version: "0.5", note: "keep", category: "Fast" }), newMod({ name: "Mine" })];
  const fresh = [newMod({ name: "sodium", version: "0.6", side: "Client" })];
  expect(mergeMods(mine, fresh, true)).toEqual([newMod({ name: "Sodium", version: "0.6", note: "keep", category: "Fast", side: "Client" })]);
  expect(mergeMods(mine, fresh, false).map((m) => m.name)).toEqual(["Mine", "Sodium"]);
});
