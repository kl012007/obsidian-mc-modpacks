import { strFromU8, unzipSync } from "fflate";
import { expect, test } from "vitest";
import { lacking, writePack } from "../src/export";
import { readZip } from "../src/import";
import { type Get, Modrinth, type ModFile, type Resolved } from "../src/modrinth";
import { newMod, type PackInfo, SIMPLE } from "../src/pack";

const info: PackInfo = { name: "Cozy: Pack", version: "1.2.0", minecraft: "1.21.1", loader: "Fabric", loaderVersion: "0.16.5", status: "Playing", biome: "Plains", summary: "Small", ...SIMPLE };
const file = (id: string, filename: string, more: Partial<ModFile> = {}): ModFile => ({ url: `https://cdn.modrinth.com/data/${id}/versions/x/${encodeURIComponent(filename)}`, filename, hashes: { sha1: "a".repeat(40), sha512: "b".repeat(128) }, size: 1234, primary: true, ...more });
const link = (id: string) => `https://modrinth.com/mod/${id}`;
const mods: Resolved[] = [
  { state: "same", version: "0.6.5", file: file("SOD", "sodium-fabric-0.6.5+mc1.21.1.jar"), mod: newMod({ name: "Sodium", version: "0.6.5", side: "Client", url: link("SOD") }) },
  { state: "same", version: "1.0.0", file: file("LIT", "lithium-1.0.0.jar"), mod: newMod({ name: "Lithium", version: "1.0.0", off: true, url: link("LIT") }) },
  { state: "other", version: "4.0", file: file("SHA", "Shades 4.0.zip"), mod: newMod({ name: "Shades", version: "3.0", category: "Shader", url: link("SHA") }) },
  { state: "none", mod: newMod({ name: "Elsewhere", version: "1" }) },
];

test("a pack that is exported comes back when it is imported", () => {
  const out = writePack(info, mods, [{ path: "config/sodium-options.json", text: '{"a":1}' }, { path: "options.txt", text: "fov:90" }]);
  expect([out.name, out.mods, out.configs, out.skipped]).toEqual(["Cozy Pack 1.2.0.mrpack", 3, 2, []]);
  const found = readZip(out.name, out.data);
  expect(found).toMatchObject({ kind: "Modrinth pack", name: "Cozy: Pack", version: "1.2.0", summary: "Small", minecraft: "1.21.1", loader: "Fabric", loaderVersion: "0.16.5", problems: [] });
  expect(found.mods.map((m) => [m.version, m.side, m.off, m.category, m.url]).sort()).toEqual([
    ["0.6.5", "Client", false, "", "https://modrinth.com/project/SOD"],
    ["1.0.0", "Both", true, "", "https://modrinth.com/project/LIT"],
    ["4.0", "Both", false, "Shader", "https://modrinth.com/project/SHA"],
  ]);
  expect(found.configs).toEqual([{ path: "config/sodium-options.json", text: '{"a":1}' }, { path: "options.txt", text: "fov:90" }]);
});

test("has what the format asks for", () => {
  const index = JSON.parse(strFromU8(unzipSync(writePack(info, mods, []).data)["modrinth.index.json"]));
  expect(index).toMatchObject({ formatVersion: 1, game: "minecraft", versionId: "1.2.0", dependencies: { minecraft: "1.21.1", "fabric-loader": "0.16.5" } });
  expect(index.files[0]).toEqual({ path: "mods/sodium-fabric-0.6.5+mc1.21.1.jar", hashes: { sha1: "a".repeat(40), sha512: "b".repeat(128) }, env: { client: "required", server: "unsupported" }, downloads: ["https://cdn.modrinth.com/data/SOD/versions/x/sodium-fabric-0.6.5%2Bmc1.21.1.jar"], fileSize: 1234 });
  for (const [loader, id] of [["Quilt", "quilt-loader"], ["Forge", "forge"], ["NeoForge", "neoforge"]] as const) {
    expect(JSON.parse(strFromU8(unzipSync(writePack({ ...info, loader }, [], []).data)["modrinth.index.json"])).dependencies).toEqual({ minecraft: "1.21.1", [id]: "0.16.5" });
  }
});

test("never writes outside of the game's folder", () => {
  const bad = ["../x", "config/../../x", "/etc/x", "C:\\x", "config//x", ""];
  const out = writePack(info, [{ ...mods[0], file: file("SOD", "../../evil.jar") } as Resolved], [...bad, "config/ok.toml"].map((path) => ({ path, text: "" })));
  expect(out.skipped).toEqual(bad);
  const zip = unzipSync(out.data);
  expect(Object.keys(zip)).toEqual(["modrinth.index.json", "overrides/config/ok.toml"]);
  expect(JSON.parse(strFromU8(zip["modrinth.index.json"])).files[0].path).toBe("mods/.._.._evil.jar");
});

test("asks for the versions that a launcher needs", () => {
  expect(lacking(info)).toBe("");
  expect(lacking({ ...info, minecraft: "" })).toContain("Minecraft");
  expect(lacking({ ...info, loaderVersion: "" })).toContain("Fabric");
  expect(lacking({ ...info, loader: "Vanilla", loaderVersion: "" })).toBe("");
  expect(() => writePack({ ...info, loaderVersion: "" }, [], [])).toThrow("Fabric");
});

const version = (n: string, day: number, minecraft: string[], files: ModFile[]) => ({ id: n, project_id: "", version_number: n, version_type: "release", date_published: `2026-01-0${day}T00:00:00Z`, dependencies: [], files, minecraft });
const LIST: Record<string, ReturnType<typeof version>[]> = {
  A: [version("mc1.21.1-2.0.0-fabric", 3, ["1.21.1"], [file("A", "a-sources.jar", { primary: false }), file("A", "a-2.jar")]), version("mc1.21.1-1.0.0-fabric", 2, ["1.21.1"], [file("A", "a-1.jar")]), version("0.9.0", 1, ["1.21"], [file("A", "a-09.jar")])],
  Gone: [],
  Odd: [version("1", 1, ["1.21.1"], [file("Odd", "odd.jar", { url: "https://example.com/odd.jar" })])],
};
const get: Get = async (address) => {
  const url = new URL(address);
  const list = LIST[/project\/(\w+)\/version/.exec(url.pathname)?.[1] ?? ""];
  const game = JSON.parse(url.searchParams.get("game_versions") ?? "[]")[0];
  return list ? { status: 200, headers: {}, json: list.filter((v) => !game || v.minecraft.includes(game)) } : { status: 404, headers: {}, json: null };
};

test.each([
  ["A", "1.0.0", "same", "a-1.jar"],
  ["A", "mc1.21.1-2.0.0-fabric", "same", "a-2.jar"],
  // Marked for another version of Minecraft, but it is what is on the list.
  ["A", "0.9.0", "same", "a-09.jar"],
  ["A", "7", "other", "a-2.jar"],
  ["A", "", "other", "a-2.jar"],
  ["Gone", "1", "none", undefined],
  ["Nope", "1", "none", undefined],
  ["Odd", "1", "none", undefined],
])("the file of %s %s", async (id, v, state, name) => {
  const r = await new Modrinth(get).resolve(newMod({ name: id, version: v, url: link(id) }), "Fabric", "1.21.1");
  expect([r.state, r.state === "none" ? undefined : r.file.filename]).toEqual([state, name]);
});

test("the files of a whole list, in its order", async () => {
  let n = 0;
  const all = await new Modrinth(get).resolveAll(["A", "Nope", "Gone", "A"].map((id) => newMod({ name: id, version: "1.0.0", url: link(id) })), "Fabric", "1.21.1", () => n++, () => false);
  expect([n, all.map((r) => [r.mod.name, r.state])]).toEqual([4, [["A", "same"], ["Nope", "none"], ["Gone", "none"], ["A", "same"]]]);
});
