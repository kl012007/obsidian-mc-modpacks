import { expect, test } from "vitest";
import { bodyOf, fileName, newMod, readConfigBody, readInfo, readMods, readSection, readSnapshot, replaceMods, writeConfigBody, writeInfo, writeSnapshotBody } from "../src/pack";
import { highlight } from "../src/highlight";

const mods = [
  newMod({ name: "Sodium", version: "0.6.5", side: "Client", category: "Performance", url: "https://modrinth.com/mod/sodium" }),
  newMod({ name: "A | B [x] \\ c", version: "1.0", off: true, note: "two\nlines | here", url: "https://example.com/a_(b)" }),
];

test("a mod list survives being written and read", () => {
  const text = replaceMods("---\ntype: modpack\n---\nHello\n\n## Notes\n\nKeep me\n", mods);
  expect(text).toContain("Hello\n\n## Notes\n\nKeep me\n\n## Mods");
  const read = readMods(readSection(text, "Mods"));
  expect(read[0]).toEqual(mods[0]);
  expect(read[1]).toEqual({ ...mods[1], note: "two lines | here", url: "https://example.com/a_%28b%29" });
  expect(replaceMods(text, read)).toBe(text);
});

test("only the table is replaced", () => {
  const note = "## Mods\n\nMy favourites:\n\n| Mod | Version |\n| --- | --- |\n| Old | 1 |\n\nAfter\n\n## Notes\n\n```\n## Mods\n```\n";
  const text = replaceMods(note, [mods[0]]);
  expect(text).toContain("My favourites:");
  expect(text).toContain("After\n\n## Notes\n\n```\n## Mods\n```");
  expect(text).not.toContain("Old");
  expect(replaceMods(text, [mods[0]])).toBe(text);
});

test("an emptied list keeps its place, and dollar signs are only text", () => {
  const text = replaceMods("## Mods\n\n## Notes\n", [newMod({ name: "$& $1" })]);
  expect(readMods(readSection(text, "Mods"))[0].name).toBe("$& $1");
  expect(readMods(readSection(replaceMods(text, []), "Mods"))).toEqual([]);
  expect(replaceMods(text, [])).toContain("## Notes");
});

test("tables typed by hand, in another order and with columns missing", () => {
  expect(readMods("| Version | Mod |\n|:--|--:|\n| 1.2 | [Lithium](https://modrinth.com/mod/lithium) |\n| | Iris |")).toEqual([
    newMod({ name: "Lithium", version: "1.2", url: "https://modrinth.com/mod/lithium" }),
    newMod({ name: "Iris" }),
  ]);
});

test("notes with Windows line breaks", () => {
  const note = "---\r\ntype: modpack\r\n---\r\n\r\n## Mods\r\n\r\n| Mod |\r\n| --- |\r\n| A |\r\n";
  expect(readMods(readSection(note, "Mods"))[0].name).toBe("A");
  expect(replaceMods(note, mods).startsWith("---\r\ntype: modpack\r\n---\r\n")).toBe(true);
});

test("properties", () => {
  const info = readInfo("Cozy", { version: 1.2, minecraft: "1.21.1", loader: "fabric", status: "building", biome: "cherry" });
  expect(info).toMatchObject({ version: "1.2", loader: "Fabric", status: "Building", biome: "Cherry" });
  const props = { mine: 1 };
  writeInfo(props, info);
  expect(readInfo("Cozy", props)).toEqual(info);
  expect(props.mine).toBe(1);
});

test("configs with code fences, blank lines and Windows line breaks", () => {
  for (const text of ["a = 1\n", "x\n```js\ny\n```\nz", "", "\n\na\n\n", "---\na: 1\n---"]) {
    const note = `---\ntype: modpack-config\n---\n${writeConfigBody("config/a.toml", text)}`;
    expect(readConfigBody(note)).toBe(text.replace(/\n$/, ""));
  }
  expect(writeConfigBody("a.json", "{\r\n}")).toBe("```json\n{\n}\n```\n");
});

test("a saved version", () => {
  const s = { version: "1.1.0", date: "2026-12-27", minecraft: "1.21.1", loader: "Fabric" as const, loaderVersion: "0.16.9", note: "Faster.\n\nMuch.", changes: ["Added Sodium 0.6.5", "Removed X"], mods: [mods[0]], configs: [{ path: "config/a.json", sum: "00ff00ff" }], title: "Winter", archived: true, files: [{ path: "config/a.json", text: "{\n## Mods\n}" }] };
  const { note, changes, mods: m, configs, ...props } = s;
  expect(readSnapshot({ ...props, loader_version: s.loaderVersion }, `---\nx: 1\n---\n${writeSnapshotBody(s)}`)).toEqual(s);
  void [note, changes, m, configs];
});

test("file names", () => {
  expect(fileName(" All: the/Mods #9 [x]. ")).toBe("All the Mods 9 x");
  expect(fileName("???")).toBe("Untitled");
  expect(bodyOf("no properties")).toBe("no properties");
});

test("highlighting never changes the text", () => {
  const text = '# hi\n[a.b]\nkey = "v" # c\n  "x": [1, true, "s"], // d\nfov:0.5\n{"a":1,"b":"c"}\nhttps://a.b/c';
  for (const path of ["a.json", "a.toml", "a.json5", "options.txt"]) expect(highlight(path, text).map((l) => l.map((t) => t.text).join("")).join("\n")).toBe(text);
  expect(highlight("a.toml", 'a = "b"')[0].map((t) => t.kind)).toEqual([undefined, "key", undefined, undefined, "string"]);
  expect(highlight("a.json", '{"a":1}')[0].filter((t) => t.kind).map((t) => t.kind)).toEqual(["key", "value"]);
});
