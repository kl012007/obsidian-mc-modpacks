import { strToU8, zipSync, type Zippable } from "fflate";
import type { Resolved } from "./modrinth";
import { type Config, fileName, type Loader, type Mod, type PackInfo } from "./pack";

/** Writes a modpack as a `.mrpack`, which the Modrinth app, Prism Launcher and others can install. Nothing in here needs Obsidian. */

const LOADER_ID: Record<Loader, string> = { Fabric: "fabric-loader", Quilt: "quilt-loader", Forge: "forge", NeoForge: "neoforge", Vanilla: "" };
const FOLDER: Record<string, string> = { "resource pack": "resourcepacks", shader: "shaderpacks", "data pack": "datapacks" };

/** What has to be filled in first. A launcher can't install a pack without it. */
export function lacking(info: PackInfo): string {
  if (!info.minecraft) return "Set the Minecraft version of this pack first.";
  if (info.loader !== "Vanilla" && !info.loaderVersion) return `Set the version of ${info.loader} for this pack first.`;
  return "";
}

/** A file inside of the game's folder, and nowhere else. */
const isInside = (path: string): boolean => !!path && !/^[/\\]|^[a-z]:|[\u0000-\u001f]/i.test(path) && !path.split(/[/\\]/).some((p) => p === ".." || p === "." || !p.trim());

const envOf = ({ side }: Mod) => ({ client: side === "Server" ? "unsupported" : "required", server: side === "Client" ? "unsupported" : "required" });

export interface Exported {
  name: string;
  data: Uint8Array;
  mods: number;
  configs: number;
  /** Configs whose path leads out of the game's folder. */
  skipped: string[];
}

export function writePack(info: PackInfo, mods: Resolved[], configs: Pick<Config, "path" | "text">[]): Exported {
  const missing = lacking(info);
  if (missing) throw new Error(missing);
  const files = new Map<string, object>();
  for (const r of mods) {
    if (r.state === "none") continue;
    const { mod, file } = r;
    const name = file.filename.replace(/[/\\\u0000-\u001f]/g, "_");
    const path = `${FOLDER[mod.category.toLowerCase()] ?? "mods"}/${name}${mod.off ? ".disabled" : ""}`;
    if (!files.has(path)) files.set(path, { path, hashes: { sha1: file.hashes.sha1, sha512: file.hashes.sha512 }, env: envOf(mod), downloads: [file.url], fileSize: file.size });
  }
  const loader = LOADER_ID[info.loader];
  const index = {
    formatVersion: 1,
    game: "minecraft",
    versionId: info.version || "1.0.0",
    name: info.name,
    ...(info.summary ? { summary: info.summary } : {}),
    files: [...files.values()],
    dependencies: { minecraft: info.minecraft, ...(loader ? { [loader]: info.loaderVersion } : {}) },
  };
  const zip: Zippable = { "modrinth.index.json": strToU8(JSON.stringify(index, null, 2)) };
  const inside = configs.filter((c) => isInside(c.path));
  for (const c of inside) zip[`overrides/${c.path.replace(/\\/g, "/")}`] = strToU8(c.text);
  return { name: `${fileName(`${info.name} ${info.version}`.trim())}.mrpack`, data: zipSync(zip), mods: files.size, configs: inside.length, skipped: configs.filter((c) => !isInside(c.path)).map((c) => c.path) };
}
