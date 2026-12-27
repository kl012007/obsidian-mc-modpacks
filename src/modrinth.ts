import { CATEGORIES, Loader, Mod, newMod, Side } from "./pack";
import { cleanVersion, compareVersions } from "./versions";

/** Gets a page and gives back its status, headers and JSON. Given from outside, so that it can be tested. */
export type Get = (url: string) => Promise<{ status: number; headers: Record<string, string>; json: unknown }>;

export interface Hit {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon: string;
  downloads: number;
  side: Side;
  category: string;
}
interface Version {
  id: string;
  project_id: string;
  version_number: string;
  version_type: "release" | "beta" | "alpha";
  date_published: string;
  dependencies: { project_id: string | null; dependency_type: string }[];
  files?: ModFile[];
}
export interface ModFile {
  url: string;
  filename: string;
  hashes: { sha1: string; sha512: string };
  size: number;
  primary: boolean;
}
/** A mod with the file to download for it. `version` is what the file is, which differs from the list if `state` is "other". */
export type Resolved = { mod: Mod; state: "same" | "other"; version: string; file: ModFile } | { mod: Mod; state: "none" };

interface Project {
  id?: string;
  project_id?: string;
  slug: string;
  title: string;
  description: string;
  icon_url: string | null;
  downloads: number;
  client_side: string;
  server_side: string;
  categories: string[];
  project_type: string;
}

const API = "https://api.modrinth.com/v2";
const WORDS: Record<string, string> = {
  optimization: "Performance", library: "Library", worldgen: "World", mobs: "Mobs", technology: "Tech", magic: "Magic", decoration: "Building", equipment: "Items", food: "Food", utility: "Utility", management: "Utility", storage: "Items", transportation: "Tech", "game-mechanics": "Utility", adventure: "World",
};

const sideOf = (p: Project): Side => (p.server_side === "unsupported" ? "Client" : p.client_side === "unsupported" ? "Server" : "Both");
const categoryOf = (p: Project): string => {
  if (p.project_type === "resourcepack") return "Resource pack";
  if (p.project_type === "shader") return "Shader";
  const all = p.categories.map((c) => WORDS[c]).filter(Boolean);
  return all.find((c) => c === "Performance" || c === "Library") ?? all.find((c) => CATEGORIES.includes(c)) ?? "";
};

/** The project's id or short name, if the link goes to Modrinth. */
export const modrinthId = (url: string): string => /^https?:\/\/(?:www\.)?modrinth\.com\/(?:mod|project|plugin|resourcepack|shader|datapack)\/([\w!@$().+,"'-]+)/i.exec(url)?.[1] ?? "";

/** Quilt also runs most Fabric mods. */
const loadersFor = (loader: Loader, minecraft: string): string[] =>
  loader === "Quilt" ? ["quilt", "fabric"] : loader === "NeoForge" && minecraft === "1.20.1" ? ["neoforge", "forge"] : loader === "Vanilla" ? [] : [loader.toLowerCase()];

/** Resource packs and shaders have other loaders than mods. */
const isFree = (mod: Mod): boolean => /^(resource pack|shader|data pack)$/i.test(mod.category);

export type Update = { state: "current" } | { state: "update"; version: string } | { state: "missing" } | { state: "unknown" };

export class Modrinth {
  constructor(private get: Get, private wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))) {}

  private async ask<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    const query = new URLSearchParams(params).toString();
    for (let attempt = 0; ; attempt++) {
      const answer = await this.get(`${API}${path}${query ? `?${query}` : ""}`).catch(() => {
        throw new Error("Modrinth can't be reached. Are you online?");
      });
      if (answer.status === 200) return answer.json as T;
      if (answer.status === 429 && attempt < 2) {
        const reset = Object.entries(answer.headers).find(([k]) => k.toLowerCase() === "x-ratelimit-reset")?.[1];
        await this.wait(Math.min(60, Number(reset) || 10) * 1000);
        continue;
      }
      throw new ApiError(answer.status);
    }
  }

  async search(words: string, loader: Loader, minecraft: string): Promise<Hit[]> {
    const facets: string[][] = [["project_type:mod"]];
    const loaders = loadersFor(loader, minecraft);
    if (loaders.length) facets.push(loaders.map((l) => `categories:${l}`));
    if (minecraft) facets.push([`versions:${minecraft}`]);
    const { hits } = await this.ask<{ hits: Project[] }>("/search", { query: words, facets: JSON.stringify(facets), limit: "20", index: "relevance" });
    return hits.map((p) => this.hit(p));
  }

  private hit(p: Project): Hit {
    return { id: p.project_id ?? p.id ?? "", slug: p.slug, title: p.title, description: p.description, icon: p.icon_url ?? "", downloads: p.downloads, side: sideOf(p), category: categoryOf(p) };
  }

  private async projects(ids: string[]): Promise<Project[]> {
    const out: Project[] = [];
    for (let i = 0; i < ids.length; i += 100) out.push(...(await this.ask<Project[]>("/projects", { ids: JSON.stringify(ids.slice(i, i + 100)) })));
    return out;
  }

  private versions(id: string, loader: Loader, minecraft: string): Promise<Version[]> {
    const params: Record<string, string> = { include_changelog: "false" };
    const loaders = loadersFor(loader, minecraft);
    if (loaders.length) params.loaders = JSON.stringify(loaders);
    if (minecraft) params.game_versions = JSON.stringify([minecraft]);
    return this.ask<Version[]>(`/project/${encodeURIComponent(id)}/version`, params);
  }

  /** The newest release, or the newest beta if there is no release. */
  private newest(list: Version[]): Version | undefined {
    const sorted = [...list].sort((a, b) => b.date_published.localeCompare(a.date_published));
    return sorted.find((v) => v.version_type === "release") ?? sorted[0];
  }

  /** The mod as an entry for the list, and the mods that it needs. */
  async pick(hit: Hit, loader: Loader, minecraft: string): Promise<{ mod: Mod; needs: Mod[] }> {
    const entry = async (h: Hit): Promise<{ mod: Mod; needs: string[] }> => {
      const version = this.newest(await this.versions(h.id, loader, minecraft));
      return {
        mod: newMod({ name: h.title, version: version ? cleanVersion(version.version_number, minecraft) : "", url: `https://modrinth.com/mod/${h.slug}`, side: h.side, category: h.category }),
        needs: (version?.dependencies ?? []).filter((d) => d.dependency_type === "required" && d.project_id).map((d) => d.project_id!),
      };
    };
    const first = await entry(hit);
    const needs: Mod[] = [];
    const seen = new Set([hit.id]);
    let next = first.needs;
    while ((next = [...new Set(next)].filter((id) => !seen.has(id))).length && seen.size < 40) {
      next.forEach((id) => seen.add(id));
      const found = await Promise.all((await this.projects(next)).map((p) => entry(this.hit(p))));
      needs.push(...found.map((f) => f.mod));
      next = found.flatMap((f) => f.needs);
    }
    return { mod: first.mod, needs };
  }

  /** Real names, sides and categories for mods that only have an id, as in Modrinth packs. */
  async fill(mods: Mod[]): Promise<Mod[]> {
    const ids = [...new Set(mods.map((m) => modrinthId(m.url)).filter(Boolean))];
    if (!ids.length) return mods;
    const known = new Map<string, Project>();
    for (const p of await this.projects(ids)) for (const k of [p.id, p.slug]) if (k) known.set(k, p);
    return mods.map((m) => {
      const p = known.get(modrinthId(m.url));
      return p ? { ...m, name: p.title, url: `https://modrinth.com/${p.project_type === "resourcepack" || p.project_type === "shader" ? p.project_type : "mod"}/${p.slug}`, category: m.category || categoryOf(p), side: m.side === "Both" ? sideOf(p) : m.side } : m;
    });
  }

  async check(mod: Mod, loader: Loader, minecraft: string): Promise<Update> {
    const id = modrinthId(mod.url);
    if (!id) return { state: "unknown" };
    let list: Version[];
    try {
      list = await this.versions(id, isFree(mod) ? "Vanilla" : loader, minecraft);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return { state: "unknown" };
      throw e;
    }
    return judge(mod.version, list, minecraft, this.newest(list));
  }

  /** The file of exactly the version on the list, or else of the newest one that fits the pack. */
  async resolve(mod: Mod, loader: Loader, minecraft: string): Promise<Resolved> {
    const id = modrinthId(mod.url);
    if (!id) return { mod, state: "none" };
    const kind = isFree(mod) ? "Vanilla" : loader;
    const fileOf = (v: Version | undefined): ModFile | undefined => {
      const file = v?.files?.find((f) => f.primary) ?? v?.files?.[0];
      return file && /^https:\/\/cdn\.modrinth\.com\//.test(file.url) && file.hashes?.sha1 && file.hashes.sha512 ? file : undefined;
    };
    const same = (list: Version[]) => list.find((v) => v.version_number === mod.version) ?? list.find((v) => cleanVersion(v.version_number, minecraft) === cleanVersion(mod.version, minecraft));
    try {
      const fitting = await this.versions(id, kind, minecraft);
      let found = mod.version ? same(fitting) : undefined;
      // Many mods run on a Minecraft version that they weren't marked for.
      if (!found && mod.version && minecraft) found = same(await this.versions(id, kind, ""));
      const file = fileOf(found);
      if (found && file) return { mod, state: "same", version: mod.version, file };
      const newest = this.newest(fitting);
      const other = fileOf(newest);
      return newest && other ? { mod, state: "other", version: cleanVersion(newest.version_number, minecraft), file: other } : { mod, state: "none" };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return { mod, state: "none" };
      throw e;
    }
  }

  /** Checks many mods, a few at a time. */
  checkAll(mods: Mod[], loader: Loader, minecraft: string, each: (mod: Mod, update: Update) => void, stopped: () => boolean): Promise<void> {
    return this.some(mods, async (mod) => each(mod, await this.check(mod, loader, minecraft)), stopped);
  }

  /** In the order of the list. */
  async resolveAll(mods: Mod[], loader: Loader, minecraft: string, each: () => void, stopped: () => boolean): Promise<Resolved[]> {
    const out = new Map<Mod, Resolved>();
    await this.some(mods, async (mod) => (out.set(mod, await this.resolve(mod, loader, minecraft)), each()), stopped);
    return mods.flatMap((m) => out.get(m) ?? []);
  }

  private async some(mods: Mod[], run: (mod: Mod) => Promise<void>, stopped: () => boolean): Promise<void> {
    const queue = [...mods];
    let failure: unknown;
    const work = async () => {
      for (let mod = queue.shift(); mod && !failure && !stopped(); mod = queue.shift()) {
        try {
          await run(mod);
        } catch (e) {
          failure ??= e;
        }
      }
    };
    await Promise.all([work(), work(), work(), work()]);
    if (failure) throw failure;
  }
}

class ApiError extends Error {
  constructor(readonly status: number) {
    super(status === 429 ? "Modrinth asks to slow down. Try again in a minute." : `Modrinth answered with error ${status}. Try again later.`);
  }
}

function judge(version: string, list: Version[], minecraft: string, newest: Version | undefined): Update {
  if (!newest) return { state: "missing" };
  const latest = cleanVersion(newest.version_number, minecraft);
  if (!version) return { state: "update", version: latest };
  const mine = cleanVersion(version, minecraft);
  if (mine === latest) return { state: "current" };
  // Someone on a beta that is newer than the last release has nothing to update.
  const own = list.find((v) => cleanVersion(v.version_number, minecraft) === mine);
  const older = own ? own.date_published < newest.date_published : compareVersions(mine, latest) < 0;
  return older ? { state: "update", version: latest } : { state: "current" };
}
