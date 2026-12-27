/** What a modpack is, and how it is written down in its note. Nothing in here needs Obsidian. */

export const LOADERS = ["Fabric", "Forge", "NeoForge", "Quilt", "Vanilla"] as const;
export type Loader = (typeof LOADERS)[number];
export const STATUSES = ["Planned", "Building", "Playing", "Archived"] as const;
export type Status = (typeof STATUSES)[number];
export const SIDES = ["Both", "Client", "Server"] as const;
export type Side = (typeof SIDES)[number];
export const BIOMES = ["Plains", "Cherry", "Desert", "Snow", "Ocean", "Mushroom", "Nether", "End"] as const;
export type Biome = (typeof BIOMES)[number];
export const CATEGORIES = ["Performance", "Library", "Graphics", "Interface", "World", "Mobs", "Tech", "Magic", "Building", "Items", "Food", "Utility"];

export interface Mod {
  name: string;
  version: string;
  side: Side;
  category: string;
  /** Switched off, but still on the list. */
  off: boolean;
  url: string;
  note: string;
}

export interface PackInfo {
  name: string;
  version: string;
  minecraft: string;
  loader: Loader;
  loaderVersion: string;
  status: Status;
  biome: Biome;
  summary: string;
  /** Has a page with releases instead of simple saved versions. */
  releases: boolean;
  /** Old versions go to the archive by themselves. */
  autoArchive: boolean;
  /** For a pack that follows someone else's releases: whose it is, its id over there, and the release it is on. */
  origin: string;
  originId: string;
  originVersion: string;
}
export const SIMPLE = { releases: false, autoArchive: false, origin: "", originId: "", originVersion: "" };

export interface Config {
  /** Where the file is in the game's folder, such as `config/sodium-options.json`. */
  path: string;
  mod: string;
  note: string;
  text: string;
}

export interface Snapshot {
  version: string;
  date: string;
  minecraft: string;
  loader: Loader;
  loaderVersion: string;
  note: string;
  changes: string[];
  mods: Mod[];
  /** Path and a short checksum, to see later which files changed. */
  configs: { path: string; sum: string }[];
  title: string;
  archived: boolean;
  /** The configs themselves. Only releases keep them. */
  files: { path: string; text: string }[];
}

export const newMod = (mod: Partial<Mod> & { name: string }): Mod => ({ version: "", side: "Both", category: "", off: false, url: "", note: "", ...mod });

const pick = <T extends string>(list: readonly T[], value: unknown, otherwise: T): T => {
  const wanted = String(value ?? "").trim().toLowerCase();
  return list.find((x) => x.toLowerCase() === wanted) ?? otherwise;
};
export const asLoader = (value: unknown): Loader => pick(LOADERS, value, "Vanilla");
export const asSide = (value: unknown): Side => pick(SIDES, value, "Both");

/** Text of a property. YAML reads `1.20` as the number 1.2, so versions are always written with quotes. */
const str = (value: unknown): string => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : value instanceof Date ? value.toISOString().slice(0, 10) : "");

export function readInfo(name: string, props: Record<string, unknown>): PackInfo {
  return {
    name,
    version: str(props.version),
    minecraft: str(props.minecraft),
    loader: asLoader(props.loader),
    loaderVersion: str(props.loader_version),
    status: pick(STATUSES, props.status, "Playing"),
    biome: pick(BIOMES, props.biome, biomeFor(name)),
    summary: str(props.summary),
    releases: props.releases === true,
    autoArchive: props.archive_old === true,
    origin: str(props.origin),
    originId: /^[a-z0-9]{6,40}$/.test(str(props.origin_id)) ? str(props.origin_id) : "",
    originVersion: str(props.origin_version),
  };
}

export function writeInfo(props: Record<string, unknown>, info: PackInfo): void {
  props.type = "modpack";
  props.version = info.version;
  props.minecraft = info.minecraft;
  props.loader = info.loader;
  props.loader_version = info.loaderVersion;
  props.status = info.status;
  props.biome = info.biome;
  props.summary = info.summary;
  // Most packs don't use these, and then their notes don't have them.
  const extra = { releases: info.releases, archive_old: info.autoArchive, origin: info.origin, origin_id: info.originId, origin_version: info.originVersion };
  for (const [k, v] of Object.entries(extra)) {
    if (v) props[k] = v;
    else delete props[k];
  }
}

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
export const checksum = (text: string): string => hash(text.replace(/\r\n/g, "\n").trimEnd()).toString(16).padStart(8, "0");
export const biomeFor = (name: string): Biome => BIOMES[hash(name) % BIOMES.length];

// Tables

const cell = (text: string): string => text.replace(/\s+/g, " ").trim().replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
const table = (head: string[], rows: string[][]): string =>
  [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");

function cells(line: string): string[] {
  const out: string[] = [];
  let now = "";
  const s = line.trim().replace(/^\|/, "");
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && (s[i + 1] === "|" || s[i + 1] === "\\")) now += s[++i];
    else if (s[i] === "|") (out.push(now.trim()), (now = ""));
    else now += s[i];
  }
  if (now.trim()) out.push(now.trim());
  return out;
}

/** The first table in the text, as rows with the lower-case heading of each column. */
function readTable(text: string): Record<string, string>[] {
  const lines = text.split("\n");
  const rule = lines.findIndex((l, i) => i > 0 && l.includes("-") && /^\s*\|?[\s:|-]+$/.test(l) && lines[i - 1].includes("|"));
  if (rule < 0) return [];
  const head = cells(lines[rule - 1]).map((h) => h.toLowerCase());
  const rows: Record<string, string>[] = [];
  for (const line of lines.slice(rule + 1)) {
    if (!line.includes("|")) break;
    const row = cells(line);
    rows.push(Object.fromEntries(head.map((h, i) => [h, row[i] ?? ""])));
  }
  return rows;
}

const urlSafe = (url: string): string => url.replace(/\s/g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");

export const writeMods = (mods: Mod[]): string =>
  table(
    ["Mod", "Version", "Side", "Category", "Status", "Note"],
    mods.map((m) => {
      const name = cell(m.name);
      return [m.url ? `[${name.replace(/([[\]])/g, "\\$1")}](${urlSafe(m.url)})` : name, cell(m.version), m.side, cell(m.category), m.off ? "Off" : "On", cell(m.note)];
    })
  );

export function readMods(text: string): Mod[] {
  return readTable(text).flatMap((row) => {
    const raw = row.mod ?? row.name ?? "";
    const link = /^\[(.*)\]\(([^)]*)\)$/.exec(raw);
    const name = (link ? link[1].replace(/\\([[\]])/g, "$1") : raw).trim();
    if (!name) return [];
    return [newMod({ name, url: link ? link[2] : "", version: row.version ?? "", side: asSide(row.side), category: row.category ?? "", off: /^(off|disabled|no)$/i.test(row.status ?? ""), note: row.note ?? "" })];
  });
}

// Sections. A note can have anything else in it, and that is left alone.

/** Line numbers of a `## heading`: where it starts and where the next section begins. Skips code blocks. */
function findSection(lines: string[], heading: string): [number, number] | null {
  let fence = "";
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (mark) {
      if (!fence) fence = mark[1];
      else if (mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = "";
      continue;
    }
    if (fence) continue;
    const title = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(lines[i]);
    if (!title) continue;
    if (start < 0 && title[1].length === 2 && title[2].toLowerCase() === heading.toLowerCase()) start = i;
    else if (start >= 0 && title[1].length <= 2) return [start, i];
  }
  return start < 0 ? null : [start, lines.length];
}

const bodyStart = (text: string): number => /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(text)?.[0].length ?? 0;
export const bodyOf = (text: string): string => text.slice(bodyStart(text)).replace(/\r\n/g, "\n");

export function readSection(text: string, heading: string): string {
  const lines = bodyOf(text).split("\n");
  const at = findSection(lines, heading);
  return at ? lines.slice(at[0] + 1, at[1]).join("\n").trim() : "";
}

/** Puts the table into the section `## Mods`. Text before or after the table in that section stays. */
export function replaceMods(text: string, mods: Mod[]): string {
  const head = text.slice(0, bodyStart(text));
  const body = bodyOf(text);
  const lines = body.split("\n");
  const at = findSection(lines, "Mods");
  const fresh = writeMods(mods);
  if (!at) return `${head}${body.trimEnd() ? `${body.trimEnd()}\n\n` : "\n"}## Mods\n\n${fresh}\n`;
  const inside = lines.slice(at[0] + 1, at[1]);
  const rule = inside.findIndex((l, i) => i > 0 && l.includes("-") && /^\s*\|?[\s:|-]+$/.test(l) && inside[i - 1].includes("|"));
  let from = 0;
  let to = 0;
  if (rule > 0) {
    from = rule - 1;
    to = rule + 1;
    while (to < inside.length && inside[to].includes("|")) to++;
  }
  const parts = [inside.slice(0, from).join("\n").trim(), fresh, inside.slice(to).join("\n").trim()].filter(Boolean);
  return head + [...lines.slice(0, at[0] + 1), "", parts.join("\n\n"), "", ...lines.slice(at[1])].join("\n");
}

// Notes for configs and versions

const LANGUAGES: Record<string, string> = { json: "json", json5: "json5", jsonc: "json", toml: "toml", yml: "yaml", yaml: "yaml", properties: "properties", cfg: "ini", ini: "ini", conf: "ini", txt: "txt", js: "js", zs: "java", snbt: "json", mcmeta: "json", xml: "xml" };
export const extension = (path: string): string => /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase() ?? "";

export function writeConfigBody(path: string, text: string): string {
  const longest = Math.max(2, ...(text.match(/`{3,}/g) ?? []).map((f) => f.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${LANGUAGES[extension(path)] ?? "txt"}\n${text.replace(/\r\n/g, "\n").replace(/\n$/, "")}\n${fence}\n`;
}

export function readConfigBody(note: string): string {
  const lines = bodyOf(note).split("\n");
  const start = lines.findIndex((l) => /^`{3,}/.test(l));
  if (start < 0) return lines.join("\n").trim();
  const fence = /^`+/.exec(lines[start])![0].length;
  const end = lines.findIndex((l, i) => i > start && new RegExp(`^\`{${fence},}\\s*$`).test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

/** The note stands before our own sections, so its headings have to be smaller than theirs, and its code blocks closed. */
export function tidyNote(note: string): string {
  const out = note.replace(/\r\n/g, "\n").trim().replace(/^#{1,2}(?=\s)/gm, "###");
  let fence = "";
  const lines = out.split("\n").map((line) => {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!mark) return line;
    if (fence) {
      if (mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = "";
      return line;
    }
    fence = mark[1];
    // Other plugins run code blocks with names such as `dataviewjs`, and this note can come from someone else.
    return Object.values(LANGUAGES).includes(mark[2].trim()) ? line : fence;
  });
  return [...lines, ...(fence ? [fence] : [])].join("\n");
}

function readFiles(section: string): { path: string; text: string }[] {
  const lines = section.split("\n");
  const files: { path: string; text: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const path = /^### (.+)$/.exec(lines[i])?.[1].trim();
    if (!path) continue;
    while (i + 1 < lines.length && !lines[i + 1].trim()) i++;
    const fence = /^`{3,}/.exec(lines[i + 1] ?? "")?.[0];
    if (!fence) continue;
    const end = lines.findIndex((l, n) => n > i + 1 && l.startsWith(fence) && !l.replace(/^`+/, "").trim());
    files.push({ path, text: lines.slice(i + 2, end < 0 ? undefined : end).join("\n") });
    i = end < 0 ? lines.length : end;
  }
  return files;
}

export function writeSnapshotBody(s: Snapshot): string {
  const parts: string[] = [];
  if (s.note.trim()) parts.push(tidyNote(s.note));
  if (s.changes.length) parts.push(`## Changes\n\n${s.changes.map((c) => `- ${c}`).join("\n")}`);
  parts.push(`## Mods\n\n${writeMods(s.mods)}`);
  if (s.configs.length) parts.push(`## Configs\n\n${table(["Path", "Checksum"], s.configs.map((c) => [cell(c.path), c.sum]))}`);
  if (s.files.length) parts.push(`## Config files\n\n${s.files.map((f) => `### ${f.path}\n\n${writeConfigBody(f.path, f.text)}`).join("\n")}`);
  return `${parts.join("\n\n")}\n`;
}

export function readSnapshot(props: Record<string, unknown>, text: string): Snapshot {
  const body = bodyOf(text);
  const first = body.search(/^## /m);
  return {
    version: str(props.version),
    date: str(props.date),
    minecraft: str(props.minecraft),
    loader: asLoader(props.loader),
    loaderVersion: str(props.loader_version),
    note: tidyNote(first < 0 ? body : body.slice(0, first)),
    changes: readSection(text, "Changes").split("\n").flatMap((l) => /^[-*] (.*)$/.exec(l)?.[1] ?? []),
    mods: readMods(readSection(text, "Mods")),
    configs: readTable(readSection(text, "Configs")).map((r) => ({ path: r.path ?? "", sum: r.checksum ?? "" })),
    title: str(props.title),
    archived: props.archived === true,
    files: readFiles(readSection(text, "Config files")),
  };
}

/** A name that works as a file name on all systems, and in links. */
export const fileName = (name: string): string => name.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 100).trim() || "Untitled";
