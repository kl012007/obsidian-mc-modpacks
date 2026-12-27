import { expect, test } from "vitest";
import { Get, Modrinth, modrinthId } from "../src/modrinth";
import { newMod } from "../src/pack";

const project = (id: string, more = {}) => ({ id, project_id: id, slug: id.toLowerCase(), title: `Mod ${id}`, description: "", icon_url: null, downloads: 1, client_side: "required", server_side: "required", categories: [], project_type: "mod", ...more });
const version = (n: string, day: number, type = "release", needs: string[] = []) => ({ id: n, project_id: "", version_number: n, version_type: type, date_published: `2026-01-${String(day).padStart(2, "0")}T00:00:00Z`, dependencies: needs.map((project_id) => ({ project_id, dependency_type: "required" })) });
const VERSIONS: Record<string, unknown[]> = {
  A: [version("mc1.21.1-2.0.0-fabric", 9, "release", ["B"]), version("mc1.21.1-1.0.0-fabric", 1), version("mc1.21.1-2.1.0-beta.1-fabric", 12, "beta")],
  B: [version("1.0+1.21.1", 1, "release", ["C", "A"])],
  C: [version("3", 1)],
  Empty: [],
};
const asked: string[] = [];
const get: Get = async (address) => {
  asked.push(address);
  const url = new URL(address);
  const ok = (json: unknown) => ({ status: 200, headers: {}, json });
  if (url.pathname.endsWith("/search")) return ok({ hits: [project("A", { server_side: "unsupported", categories: ["fabric", "utility", "optimization"] })] });
  if (url.pathname.endsWith("/projects")) return ok((JSON.parse(url.searchParams.get("ids")!) as string[]).filter((i) => i !== "gone").map((i) => project(i)));
  const list = VERSIONS[/project\/(\w+)\/version/.exec(url.pathname)?.[1] ?? ""];
  return list ? ok(list) : { status: 404, headers: {}, json: null };
};
const link = (id: string) => `https://modrinth.com/mod/${id}`;

test("searching and adding a mod with everything that it needs", async () => {
  const m = new Modrinth(get);
  const [hit] = await m.search("a", "Quilt", "1.21.1");
  expect(new URL(asked[0]).searchParams.get("facets")).toBe('[["project_type:mod"],["categories:quilt","categories:fabric"],["versions:1.21.1"]]');
  const { mod, needs } = await m.pick(hit, "Fabric", "1.21.1");
  expect(mod).toEqual(newMod({ name: "Mod A", version: "2.0.0", side: "Client", category: "Performance", url: link("a") }));
  expect(needs.map((n) => [n.name, n.version])).toEqual([["Mod B", "1.0"], ["Mod C", "3"]]);
});

test.each([
  ["A", "1.0.0", { state: "update", version: "2.0.0" }],
  ["A", "2.0.0", { state: "current" }],
  ["A", "2.1.0-beta.1", { state: "current" }],
  ["A", "1.5", { state: "update", version: "2.0.0" }],
  ["A", "9.9", { state: "current" }],
  ["A", "", { state: "update", version: "2.0.0" }],
  ["Empty", "1", { state: "missing" }],
  ["Nope", "1", { state: "unknown" }],
])("update of %s %s", async (id, v, result) => expect(await new Modrinth(get).check(newMod({ name: id, version: v, url: link(id) }), "Fabric", "1.21.1")).toEqual(result));

test("names for mods that only have an id", async () => {
  const mods = [newMod({ name: "file", url: "https://modrinth.com/project/A" }), newMod({ name: "other", url: "https://example.com" }), newMod({ name: "kept", url: link("gone") })];
  expect((await new Modrinth(get).fill(mods)).map((m) => [m.name, m.url])).toEqual([["Mod A", link("a")], ["other", "https://example.com"], ["kept", link("gone")]]);
  expect(modrinthId("https://evil.com/modrinth.com/mod/x")).toBe("");
});

test("waits when Modrinth says so, and stops at errors", async () => {
  const waits: number[] = [];
  let n = 0;
  const busy = new Modrinth(async (u) => (n++ ? get(u) : { status: 429, headers: { "X-Ratelimit-Reset": "7" }, json: null }), async (ms) => void waits.push(ms));
  expect(await busy.search("a", "Fabric", "")).toHaveLength(1);
  expect(waits).toEqual([7000]);
  const down = new Modrinth(async () => ({ status: 500, headers: {}, json: null }));
  await expect(down.checkAll([newMod({ name: "A", url: link("A") })], "Fabric", "1", () => {}, () => false)).rejects.toThrow("error 500");
  await expect(new Modrinth(() => Promise.reject(new Error("x"))).search("a", "Fabric", "1")).rejects.toThrow("can't be reached");
});
