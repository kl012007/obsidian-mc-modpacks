import type { Loader, Mod, PackInfo } from "./pack";

export interface State {
  minecraft: string;
  loader: Loader;
  loaderVersion: string;
  mods: Mod[];
  configs: { path: string; sum: string }[];
}
export type ChangeKind = "added" | "removed" | "updated" | "switched" | "game" | "config";
export interface Change {
  kind: ChangeKind;
  what: string;
  from?: string;
  to?: string;
}

const key = (name: string): string => name.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^\p{L}\p{N}]+/gu, "") || name.toLowerCase();
const address = (url: string): string => url.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "");

/** The same mod in a list: by its link if both have one on the same site, and otherwise by its name. */
export function findMod(mods: Mod[], mod: Pick<Mod, "name" | "url">): number {
  if (mod.url) {
    const at = mods.findIndex((m) => m.url && address(m.url) === address(mod.url));
    if (at >= 0) return at;
  }
  const wanted = key(mod.name);
  return mods.findIndex((m) => key(m.name) === wanted);
}

const loaderText = (s: State): string => [s.loader, s.loaderVersion].filter(Boolean).join(" ");

export function compare(before: State, after: State): Change[] {
  const out: Change[] = [];
  if (before.minecraft !== after.minecraft) out.push({ kind: "game", what: "Minecraft", from: before.minecraft, to: after.minecraft });
  if (loaderText(before) !== loaderText(after)) out.push({ kind: "game", what: "Loader", from: loaderText(before), to: loaderText(after) });
  const rest = [...before.mods];
  const added: Change[] = [];
  const updated: Change[] = [];
  const switched: Change[] = [];
  for (const mod of after.mods) {
    const at = findMod(rest, mod);
    if (at < 0) {
      added.push({ kind: "added", what: mod.name, to: mod.version });
      continue;
    }
    const [old] = rest.splice(at, 1);
    if (old.version !== mod.version) updated.push({ kind: "updated", what: mod.name, from: old.version, to: mod.version });
    if (old.off !== mod.off) switched.push({ kind: "switched", what: mod.name, to: mod.off ? "off" : "on" });
  }
  out.push(...added, ...updated, ...switched, ...rest.map((m): Change => ({ kind: "removed", what: m.name, from: m.version })));
  const sums = new Map(before.configs.map((c) => [c.path, c.sum]));
  for (const c of after.configs) {
    const old = sums.get(c.path);
    if (old !== c.sum) out.push({ kind: "config", what: c.path, to: old === undefined ? "added" : "changed" });
    sums.delete(c.path);
  }
  for (const path of sums.keys()) out.push({ kind: "config", what: path, to: "removed" });
  return out;
}

const DETAILS: [keyof PackInfo, string][] = [["name", "Name"], ["version", "Pack version"], ["status", "Status"], ["biome", "Look"], ["summary", "Description"], ["origin", "Comes from"], ["originVersion", "Follows release"]];
/** What is different in the details of a pack that `compare` doesn't look at. */
export function describeInfo(before: PackInfo, after: PackInfo): string[] {
  const out = DETAILS.filter(([k]) => before[k] !== after[k]).map(([k, name]) => (k === "summary" ? "New description" : `${name} ${before[k] || "?"} → ${after[k] || "?"}`));
  if (before.releases !== after.releases) out.push(`Turned ${after.releases ? "on" : "off"} releases`);
  if (before.autoArchive !== after.autoArchive) out.push(`Turned ${after.autoArchive ? "on" : "off"} archiving old versions`);
  return out;
}

export function describe(c: Change): string {
  const v = (text?: string) => (text ? ` ${text}` : "");
  switch (c.kind) {
    case "added": return `Added ${c.what}${v(c.to)}`;
    case "removed": return `Removed ${c.what}${v(c.from)}`;
    case "updated":
    case "game": return `${c.what} ${c.from || "?"} → ${c.to || "?"}`;
    case "switched": return `Turned ${c.to} ${c.what}`;
    case "config": return `Config ${c.what} ${c.to}`;
  }
}

/** Puts a freshly read list over the current one. What was written by hand, such as notes, stays. */
export function mergeMods(current: Mod[], fresh: Mod[], removeMissing: boolean): Mod[] {
  const rest = [...current];
  const merged = fresh.map((mod) => {
    const at = findMod(rest, mod);
    if (at < 0) return mod;
    const [old] = rest.splice(at, 1);
    return { ...mod, name: old.name, version: mod.version || old.version, url: old.url || mod.url, category: old.category || mod.category, side: old.side === "Both" ? mod.side : old.side, note: old.note || mod.note };
  });
  return sortMods(removeMissing ? merged : [...rest, ...merged]);
}

export const sortMods = (mods: Mod[]): Mod[] => [...mods].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
