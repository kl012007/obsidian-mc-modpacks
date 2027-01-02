/** The pieces that are compared and sent between devices: a pack with its mods, each config, and each saved version. */
import { findMod } from "./changes";
import { asLoader, asSide, BIOMES, checksum, Mod, newMod, PackInfo, readInfo, Snapshot, STATUSES, tidyNote } from "./pack";

export interface PackUnit {
  info: PackInfo;
  mods: Mod[];
}
export interface ConfigUnit {
  text: string;
  mod: string;
  note: string;
}
export type Unit = PackUnit | ConfigUnit | Snapshot;

export type Key = string;
export const packKey = (id: string): Key => `p:${id}`;
export const configKey = (id: string, path: string): Key => `c:${id}:${path}`;
export const versionKey = (id: string, version: string): Key => `v:${id}:${version}`;
export function readKey(key: Key): { kind: "p" | "c" | "v"; id: string; rest: string } | null {
  const m = /^([pcv]):([a-z0-9]{6,40})(?::([\s\S]{1,500}))?$/.exec(key);
  return m && (m[1] === "p") === (m[3] === undefined) ? { kind: m[1] as "p", id: m[2], rest: m[3] ?? "" } : null;
}

export const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => (n % 36).toString(36)).join("");

const INFO = ["name", "version", "minecraft", "loader", "loaderVersion", "status", "biome", "summary"] as const;
/** Came with 1.1.0. They only count when they are used, so that everything else keeps its checksum. */
const EXTRA = ["releases", "autoArchive", "origin", "originId", "originVersion"] as const;
const MOD = ["name", "version", "side", "category", "off", "url", "note"] as const;
const modLine = (m: Mod): string => JSON.stringify(MOD.map((k) => m[k]));
const modLines = (mods: Mod[]): string[] => mods.map(modLine).sort();

/** Doesn't depend on the order of the mods, because devices sort by their own language. */
export function sumOf(kind: "p" | "c" | "v", unit: Unit): string {
  if (kind === "p") {
    const { info, mods } = unit as PackUnit;
    return checksum(JSON.stringify([INFO.map((k) => info[k]), modLines(mods), ...(EXTRA.some((k) => info[k]) ? [EXTRA.map((k) => info[k])] : [])]));
  }
  if (kind === "c") {
    const { text, mod, note } = unit as ConfigUnit;
    return checksum(JSON.stringify([checksum(text), mod, note]));
  }
  const s = unit as Snapshot;
  return checksum(JSON.stringify([s.version, s.date, s.minecraft, s.loader, s.loaderVersion, s.note, s.changes, modLines(s.mods), s.configs.map((c) => [c.path, c.sum]).sort(), ...(s.title || s.archived || s.files.length ? [[s.title, s.archived, s.files.map((f) => [f.path, checksum(f.text)]).sort()]] : [])]));
}

// What comes from another device is checked before anything is done with it.

const text = (value: unknown, most = 2000): string => (typeof value === "string" ? value.slice(0, most) : "");
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.slice(0, 5000).filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);
const checkMods = (value: unknown): Mod[] =>
  list(value).flatMap((m) => (text(m.name).trim() ? [newMod({ name: text(m.name), version: text(m.version), side: asSide(m.side), category: text(m.category), off: m.off === true, url: text(m.url), note: text(m.note) })] : []));

export function checkUnit(kind: "p" | "c" | "v", value: unknown): Unit | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (kind === "c") return typeof v.text === "string" && v.text.length <= 5_000_000 ? { text: v.text, mod: text(v.mod), note: text(v.note) } : null;
  if (kind === "v") {
    if (!text(v.version).trim()) return null;
    return {
      version: text(v.version, 100), date: text(v.date, 40), minecraft: text(v.minecraft, 100), loader: asLoader(v.loader), loaderVersion: text(v.loaderVersion, 100), note: tidyNote(text(v.note, 20_000)),
      changes: Array.isArray(v.changes) ? v.changes.slice(0, 10_000).map((c) => text(c)).filter(Boolean) : [],
      mods: checkMods(v.mods),
      configs: list(v.configs).map((c) => ({ path: text(c.path), sum: text(c.sum, 20) })),
      title: text(v.title, 200).trim(),
      archived: v.archived === true,
      files: list(v.files).flatMap((f) => (text(f.path, 500).trim() && typeof f.text === "string" && f.text.length <= 5_000_000 ? [{ path: text(f.path, 500).replace(/\s+/g, " ").trim(), text: f.text }] : [])),
    };
  }
  const info = (v.info ?? {}) as Record<string, unknown>;
  const name = text(info.name, 100).trim();
  if (!name) return null;
  const known = readInfo(name, { ...info, loader_version: info.loaderVersion, archive_old: info.autoArchive, origin_id: info.originId, origin_version: info.originVersion });
  return { info: { ...known, biome: BIOMES.includes(known.biome) ? known.biome : "Plains", status: STATUSES.includes(known.status) ? known.status : "Playing" }, mods: checkMods(v.mods) };
}

/** What someone gets to see of a pack that is sent to them. */
export interface Limits {
  configs: boolean;
  /** What you wrote about single mods and configs. */
  notes: boolean;
}
/** The pieces of a pack for a friend. The archive is never among them, as it also has what was never released. */
export function limitUnits(units: Record<Key, Unit>, { configs, notes }: Limits): Record<Key, Unit> {
  const plain = (mods: Mod[]) => (notes ? mods : mods.map((m) => ({ ...m, note: "" })));
  const out: Record<Key, Unit> = {};
  for (const [k, unit] of Object.entries(units)) {
    const kind = readKey(k)?.kind;
    if (kind === "p") out[k] = { ...(unit as PackUnit), mods: plain((unit as PackUnit).mods) };
    if (kind === "c" && configs) out[k] = { ...(unit as ConfigUnit), ...(notes ? {} : { note: "" }) };
    if (kind === "v" && !(unit as Snapshot).archived) {
      const s = unit as Snapshot;
      out[k] = { ...s, mods: plain(s.mods), ...(configs ? {} : { configs: [], files: [], changes: s.changes.filter((c) => !/^Config .* (added|changed|removed)$/.test(c)) }) };
    }
  }
  return out;
}

/** Each field on its own: whoever changed it wins, and if both did, the newer one. */
function mergeFields<T extends object>(keys: readonly (keyof T)[], base: T | undefined, mine: T, theirs: T, theirsNewer: boolean): T {
  const out = { ...mine };
  for (const k of keys) {
    if (mine[k] === theirs[k]) continue;
    if (base && mine[k] === base[k]) out[k] = theirs[k];
    else if (!(base && theirs[k] === base[k]) && theirsNewer) out[k] = theirs[k];
  }
  return out;
}

/** Puts together what two devices did to a pack since `base`, when they last had the same. */
export function mergePacks(base: PackUnit | undefined, mine: PackUnit, theirs: PackUnit, theirsNewer: boolean): PackUnit {
  const before = [...(base?.mods ?? [])];
  const other = [...theirs.mods];
  const take = (from: Mod[], mod: Mod): Mod | undefined => {
    const at = findMod(from, mod);
    return at < 0 ? undefined : from.splice(at, 1)[0];
  };
  const mods: Mod[] = [];
  for (const m of mine.mods) {
    const b = take(before, m);
    const t = take(other, m);
    if (t) mods.push(mergeFields(MOD, b, m, t, theirsNewer));
    // Gone over there. It stays if it was changed here in the meantime.
    else if (!b || modLine(b) !== modLine(m)) mods.push(m);
  }
  for (const t of other) {
    const b = take(before, t);
    if (!b || modLine(b) !== modLine(t)) mods.push(t);
  }
  return { info: mergeFields([...INFO, ...EXTRA], base?.info, mine.info, theirs.info, theirsNewer), mods };
}
