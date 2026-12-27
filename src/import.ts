import { unzipSync } from "fflate";
import { parse as parseToml } from "smol-toml";
import { extension, Loader, Mod, newMod } from "./pack";
import { findMod, sortMods } from "./changes";
import { cleanVersion, fromFileName } from "./versions";

export interface Found {
  kind: "Modrinth pack" | "CurseForge pack" | "Launcher instance" | "Mod files" | "Mod list";
  name: string;
  version: string;
  minecraft: string;
  loader: Loader | "";
  loaderVersion: string;
  summary: string;
  mods: Mod[];
  configs: { path: string; text: string }[];
  /** What couldn't be read, in words for people. */
  problems: string[];
}

type Files = Record<string, Uint8Array>;
type Json = Record<string, any>;
const TEXT = new Set(["json", "json5", "jsonc", "toml", "yml", "yaml", "properties", "cfg", "ini", "conf", "txt", "js", "zs", "snbt", "xml", "mcmeta"]);
export const LARGEST = 300_000;

const empty = (kind: Found["kind"]): Found => ({ kind, name: "", version: "", minecraft: "", loader: "", loaderVersion: "", summary: "", mods: [], configs: [], problems: [] });
const decode = (data: Uint8Array): string => new TextDecoder().decode(data).replace(/^\uFEFF/, "");
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");
const web = (value: unknown): string => (/^https?:\/\/\S+$/i.test(text(value)) ? text(value) : "");

/** Some mods have line breaks inside of their JSON's texts, which isn't allowed but works in the game. */
function json(data: Uint8Array): Json {
  const raw = decode(data);
  try {
    return JSON.parse(raw);
  } catch {
    return JSON.parse(raw.replace(/[\u0000-\u001f]+/g, " "));
  }
}

/** Text of a file, or null if it is something else, such as a picture. */
export function readText(data: Uint8Array): string | null {
  if (data.length > LARGEST) return null;
  try {
    const out = new TextDecoder("utf-8", { fatal: true }).decode(data).replace(/^\uFEFF/, "");
    return out.includes("\0") ? null : out;
  } catch {
    return null;
  }
}

const isMod = (path: string): boolean => /(^|\/)mods\/[^/]+\.jar(\.disabled)?$/i.test(path);
const isConfig = (path: string): boolean => /^((config|defaultconfigs|kubejs|scripts)\/.+|options\.txt)$/i.test(path) && TEXT.has(extension(path));

/** What a mod's jar says about itself. */
export function readJar(file: string, data: Uint8Array, minecraft = ""): { mod: Mod; loaders: Loader[] } {
  const guess = fromFileName(file, minecraft);
  const mod = newMod({ ...guess, off: /\.disabled$/i.test(file) });
  const loaders: Loader[] = [];
  let files: Files = {};
  try {
    files = unzipSync(data, { filter: (f) => ["fabric.mod.json", "quilt.mod.json", "META-INF/mods.toml", "META-INF/neoforge.mods.toml", "META-INF/MANIFEST.MF"].includes(f.name) });
  } catch {
    return { mod, loaders };
  }
  const apply = (name: unknown, version: unknown, url: unknown) => {
    if (text(name)) mod.name = text(name);
    if (/^\d|^v\d|^mc/i.test(text(version))) mod.version = cleanVersion(text(version), minecraft);
    mod.url ||= web(url);
  };
  const toml = (path: string, loader: Loader) => {
    if (!files[path]) return;
    loaders.push(loader);
    try {
      const first = ((parseToml(decode(files[path])) as Json).mods as Json[] | undefined)?.[0];
      if (!first) return;
      const built = files["META-INF/MANIFEST.MF"] ? /^Implementation-Version:\s*(\S+)/im.exec(decode(files["META-INF/MANIFEST.MF"]))?.[1] : "";
      apply(first.displayName, text(first.version).includes("${") ? built : first.version, first.displayURL);
    } catch {
      // Then the file name has to do.
    }
  };
  toml("META-INF/mods.toml", "Forge");
  toml("META-INF/neoforge.mods.toml", "NeoForge");
  try {
    if (files["quilt.mod.json"]) {
      loaders.push("Quilt");
      const q = json(files["quilt.mod.json"]).quilt_loader ?? {};
      apply(q.metadata?.name, q.version, q.metadata?.contact?.homepage);
    }
    if (files["fabric.mod.json"]) {
      loaders.push("Fabric");
      const f = json(files["fabric.mod.json"]);
      apply(f.name, f.version, f.contact?.homepage);
      if (f.environment === "client") mod.side = "Client";
      if (f.environment === "server") mod.side = "Server";
    }
  } catch {
    // Same here.
  }
  return { mod, loaders };
}

function addJars(found: Found, jars: [string, Uint8Array][]): void {
  const votes = new Map<Loader, number>();
  for (const [path, data] of jars) {
    const { mod, loaders } = readJar(path, data, found.minecraft);
    for (const l of loaders) votes.set(l, (votes.get(l) ?? 0) + 1);
    if (findMod(found.mods, mod) < 0) found.mods.push(mod);
  }
  if (!found.loader && votes.size) found.loader = [...votes].sort((a, b) => b[1] - a[1])[0][0];
}

function addConfigs(found: Found, files: [string, Uint8Array][]): void {
  let skipped = 0;
  const seen = new Map<string, string>();
  for (const [path, data] of files) {
    const content = readText(data);
    if (content === null) skipped++;
    else seen.set(path, content);
  }
  found.configs = [...seen].map(([path, content]) => ({ path, text: content })).sort((a, b) => a.path.localeCompare(b.path));
  if (skipped) found.problems.push(`${skipped} config ${skipped === 1 ? "file was" : "files were"} too large or not text.`);
}

const loaderOf = (id: string): [Loader, string] | null => {
  const m = /^(neoforge|forge|fabric|quilt)(?:-loader)?-?(.*)$/i.exec(id);
  if (!m) return null;
  return [({ neoforge: "NeoForge", forge: "Forge", fabric: "Fabric", quilt: "Quilt" } as const)[m[1].toLowerCase() as "forge"], m[2]];
};

function modrinthPack(found: Found, index: Json): void {
  found.name = text(index.name);
  found.version = text(index.versionId);
  found.summary = text(index.summary);
  for (const [id, version] of Object.entries(index.dependencies ?? {})) {
    if (id === "minecraft") found.minecraft = text(version);
    else {
      const loader = loaderOf(id);
      if (loader) [found.loader, found.loaderVersion] = [loader[0], text(version)];
    }
  }
  if (!found.loader) found.loader = "Vanilla";
  for (const file of (index.files ?? []) as Json[]) {
    const path = text(file.path);
    const folder = path.split("/")[0];
    if (!/^(mods|resourcepacks|shaderpacks|datapacks)$/.test(folder)) continue;
    const id = ((file.downloads ?? []) as unknown[]).map((d) => /cdn\.modrinth\.com\/data\/([^/]+)\//.exec(text(d))?.[1]).find(Boolean);
    const [client, server] = [file.env?.client, file.env?.server];
    found.mods.push(
      newMod({
        ...fromFileName(path, found.minecraft),
        url: id ? `https://modrinth.com/project/${id}` : "",
        side: server === "unsupported" ? "Client" : client === "unsupported" ? "Server" : "Both",
        category: { resourcepacks: "Resource pack", shaderpacks: "Shader", datapacks: "Data pack" }[folder] ?? "",
        off: /\.disabled$/.test(path),
      })
    );
  }
}

const unescape = (s: string): string =>
  s.replace(/<[^>]*>/g, "").replace(/&#(x?)([0-9a-f]+);/gi, (_, x: string, n: string) => String.fromCodePoint(Math.min(0x10ffff, parseInt(n, x ? 16 : 10) || 32)))
    .replace(/&(lt|gt|quot|apos|amp);/g, (_, n: string) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[n]!);

function curseForgePack(found: Found, manifest: Json, list: string): void {
  found.name = text(manifest.name);
  found.version = text(manifest.version);
  found.minecraft = text(manifest.minecraft?.version);
  const loaders = (manifest.minecraft?.modLoaders ?? []) as Json[];
  const loader = loaderOf(text((loaders.find((l) => l.primary) ?? loaders[0])?.id));
  [found.loader, found.loaderVersion] = loader ?? ["Vanilla", ""];
  for (const [, url, label] of list.matchAll(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const name = unescape(label).replace(/\s*\(by [^()]*\)\s*$/, "").trim();
    if (name) found.mods.push(newMod({ name, url: web(unescape(url)) }));
  }
  const count = ((manifest.files ?? []) as unknown[]).length;
  if (count) {
    const missing = count - found.mods.length;
    found.problems.push(
      found.mods.length
        ? `CurseForge packs only have numbers for the versions of their mods, so versions are empty.${missing > 0 ? ` ${missing} of ${count} mods have no name in the file and were left out.` : ""}`
        : `This file has numbers for its ${count} mods but no names. Export it again with the mod list (modlist.html).`
    );
  }
}

/** MultiMC, Prism Launcher and others that are made from them. */
function instance(found: Found, pack: Json, cfg: string): void {
  found.name = /^name=(.*)$/m.exec(cfg)?.[1].trim() ?? "";
  found.loader = "Vanilla";
  for (const c of (pack.components ?? []) as Json[]) {
    const version = text(c.version) || text(c.cachedVersion);
    const loader = ({ "net.fabricmc.fabric-loader": "Fabric", "net.minecraftforge": "Forge", "net.neoforged": "NeoForge", "org.quiltmc.quilt-loader": "Quilt" } as Record<string, Loader>)[text(c.uid)];
    if (text(c.uid) === "net.minecraft") found.minecraft = version;
    else if (loader) [found.loader, found.loaderVersion] = [loader, version];
  }
}

export function readZip(name: string, data: Uint8Array): Found {
  const names: string[] = [];
  try {
    unzipSync(data, { filter: (f) => (names.push(f.name), false) });
  } catch {
    throw new Error(`${name} can't be opened. It may be damaged, or not a zip file.`);
  }
  // Some zips have everything inside of one more folder.
  const marker = names.filter((n) => /(^|\/)(modrinth\.index\.json|manifest\.json|mmc-pack\.json)$/.test(n) && !/(^|\/)(overrides|mods|config|\.?minecraft)\//.test(n)).sort((a, b) => a.length - b.length)[0];
  const top = marker?.slice(0, marker.lastIndexOf("/") + 1) ?? "";
  const main = marker?.slice(top.length) ?? "";
  const inside = (path: string): string => {
    const rest = path.startsWith(top) ? path.slice(top.length) : path;
    return rest.replace(/^((client-|server-)?overrides|\.?minecraft)\//, "");
  };
  const files = unzipSync(data, {
    filter: (f) => {
      const path = inside(f.name);
      return f.name === marker || /^(modlist\.html|instance\.cfg)$/.test(path) || isMod(path) || (isConfig(path) && f.originalSize <= LARGEST);
    },
  });
  const found = empty(main === "modrinth.index.json" ? "Modrinth pack" : main === "manifest.json" ? "CurseForge pack" : main ? "Launcher instance" : "Mod files");
  const get = (path: string) => (files[top + path] ? decode(files[top + path]) : "");
  if (main) {
    let meta: Json;
    try {
      meta = json(files[marker]);
    } catch {
      throw new Error(`${main} in ${name} can't be read.`);
    }
    if (main === "modrinth.index.json") modrinthPack(found, meta);
    else if (main === "manifest.json") curseForgePack(found, meta, get("modlist.html"));
    else instance(found, meta, get("instance.cfg"));
  }
  const entries = Object.entries(files);
  addJars(found, entries.filter(([p]) => isMod(inside(p))));
  addConfigs(found, entries.filter(([p]) => isConfig(inside(p))).map(([p, d]) => [inside(p), d]));
  const large = names.filter((n) => isConfig(inside(n)) && !files[n]).length;
  if (large) found.problems.push(`${large} config ${large === 1 ? "file is" : "files are"} too large to keep in a note.`);
  found.name ||= main ? name.replace(/\.(mrpack|zip)$/i, "") : "";
  found.mods = sortMods(found.mods);
  if (!main && !found.mods.length && !found.configs.length) throw new Error(`${name} has no mods or configs that can be read. Choose a .mrpack file, a CurseForge zip, a launcher instance or mod files.`);
  return found;
}

/** Everything that was chosen at once: one pack, or any number of jars. */
export function readFiles(files: { name: string; data: Uint8Array }[]): Found {
  const packs = files.filter((f) => /\.(mrpack|zip)$/i.test(f.name));
  const jars = files.filter((f) => /\.jar(\.disabled)?$/i.test(f.name));
  if (packs.length > 1) throw new Error("Choose one pack at a time.");
  if (!packs.length && !jars.length) throw new Error("Choose a .mrpack, .zip or .jar file.");
  const found = packs.length ? readZip(packs[0].name, packs[0].data) : empty("Mod files");
  addJars(found, jars.map((f) => [f.name, f.data]));
  found.mods = sortMods(found.mods);
  return found;
}

/** A typed or pasted list: one mod in each line, as a name, a file name, a link or `Name 1.2.3`. */
export function readList(list: string, minecraft = ""): Mod[] {
  const mods: Mod[] = [];
  for (const raw of list.split("\n")) {
    let line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/^\[[ x]\]\s+/i, "").trim();
    if (!line) continue;
    const link = /^\[(.+?)\]\((https?:[^)\s]+)\)\s*(.*)$/.exec(line);
    const bare = /https?:\/\/\S+/.exec(line)?.[0] ?? "";
    let mod: Mod;
    if (link) mod = newMod({ name: link[1], url: link[2], version: link[3].replace(/^[-–—:|@\s]+/, "") });
    else {
      line = line.replace(bare, "").replace(/[-–—:|\s]+$/, "").trim();
      const slug = bare.replace(/[?#].*$/, "").replace(/\/$/, "").split("/").pop() ?? "";
      if (/\.jar(\.disabled)?$/i.test(line)) mod = newMod({ ...fromFileName(line, minecraft), off: /\.disabled$/i.test(line) });
      else if (!line) mod = newMod(fromFileName(slug));
      else {
        const m = /^(.*?)[\s:|@–—-]+(v?\d+(?:\.\d+)+\S*)$/.exec(line);
        mod = newMod(m && m[1] ? { name: m[1].trim(), version: cleanVersion(m[2], minecraft) } : { name: line });
      }
      mod.url = bare;
    }
    if (findMod(mods, mod) < 0) mods.push(mod);
  }
  return mods;
}

/** Which mod a config belongs to, judging by its file name. */
export function guessMod(path: string, mods: Mod[]): string {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const parts = path.split("/").slice(1).map((p) => plain(p.replace(/\.[^.]+$/, "")));
  let best = "";
  for (const { name, url } of mods) {
    for (const id of [plain(name), plain(url.split("/").pop() ?? "")]) {
      if (id.length > 2 && id.length > plain(best).length && parts.some((p) => p.startsWith(id))) best = name;
    }
  }
  return best;
}
