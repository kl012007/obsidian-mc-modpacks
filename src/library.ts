import { App, FrontMatterCache, normalizePath, parseYaml, stringifyYaml, TFile, TFolder } from "obsidian";
import { Change, compare, describe, describeInfo, findMod, sortMods, State } from "./changes";
import { guessMod } from "./import";
import { checksum, Config, fileName, Mod, PackInfo, readConfigBody, readInfo, readMods, readSection, readSnapshot, replaceMods, SIMPLE, Snapshot, writeConfigBody, writeInfo, writeSnapshotBody } from "./pack";
import type { Answer, Bundle, Entry, Release, Store } from "./sync";
import { ConfigUnit, configKey, Limits, limitUnits, Key, mergePacks, newId, packKey, PackUnit, readKey, sumOf, Unit, versionKey } from "./units";
import { compareVersions } from "./versions";

export interface ConfigNote extends Config {
  file: string;
  sum: string;
  changed: number;
}
export interface SnapshotNote extends Snapshot {
  file: string;
  changed: number;
}
export interface Pack {
  file: string;
  /** The same on all devices. Empty for notes that were made by hand, until they are sent somewhere. */
  id: string;
  info: PackInfo;
  mods: Mod[];
  configs: ConfigNote[];
  /** Newest first. */
  snapshots: SnapshotNote[];
  changed: number;
}
type Note = { kind: "pack"; id: string; info: PackInfo; mods: Mod[]; changed: number } | { kind: "config"; config: ConfigNote } | { kind: "version"; snapshot: SnapshotNote };

const KINDS = ["modpack", "modpack-config", "modpack-version"];
const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const baseOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");

export const stateOf = (pack: Pack): State => ({ minecraft: pack.info.minecraft, loader: pack.info.loader, loaderVersion: pack.info.loaderVersion, mods: pack.mods, configs: pack.configs.map(({ path, sum }) => ({ path, sum })) });

/** What a pack is compared with: the version that it is on, or else the newest one that isn't archived. */
export const baseOfPack = ({ info, snapshots }: Pack): SnapshotNote | undefined => (info.releases ? snapshots.find((s) => s.version === info.version) : undefined) ?? snapshots.find((s) => !s.archived) ?? snapshots[0];
/** Whether everything of back then can be brought back or sent. Simple versions only note which configs changed. */
export const isComplete = (s: Snapshot): boolean => s.files.length === s.configs.length;
export const releaseName = (r: { version: string; date: string }): string => `${r.version} ${r.date}`;
export const latestOf = (pack: Pack): SnapshotNote | undefined => (pack.info.releases ? pack.snapshots.find((s) => !s.archived && isComplete(s)) : undefined);

/** All modpacks in the vault. The notes are the only place where anything is kept. */
export class Library implements Store {
  packs: Pack[] = [];
  private notes = new Map<string, Note>();
  private listeners = new Set<() => void>();
  private pending = 0;
  private entries: Map<Key, Entry> | null = null;
  /** Called with what was deleted, whoever did it. */
  onGone: (keys: Key[]) => void = () => undefined;

  constructor(private app: App, private root: () => string) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  pack(file: string): Pack | undefined {
    return this.packs.find((p) => p.file === file);
  }

  // Reading

  async scan(): Promise<void> {
    const files = this.app.vault.getMarkdownFiles().filter((f) => this.isOurs(this.app.metadataCache.getFileCache(f)?.frontmatter));
    await Promise.all(files.map(async (f) => this.read(f, await this.app.vault.cachedRead(f))));
    this.group();
  }

  isOurs(props: FrontMatterCache | undefined): boolean {
    return KINDS.includes(String(props?.type ?? ""));
  }

  /** After a note changed, by us or anyone else. */
  changed(file: TFile, text: string): void {
    if (this.read(file, text)) this.later();
  }
  removed(path: string): void {
    this.gone([path]);
    if (this.notes.delete(path)) this.later();
  }
  renamed(file: TFile, from: string): void {
    const note = this.notes.get(from);
    if (!note) return;
    this.notes.delete(from);
    if (note.kind === "pack") note.info = { ...note.info, name: file.basename };
    if (note.kind === "config") note.config = { ...note.config, file: file.path };
    if (note.kind === "version") note.snapshot = { ...note.snapshot, file: file.path };
    this.notes.set(file.path, note);
    this.later();
  }

  private read(file: TFile, text: string): boolean {
    const props = this.props(text);
    const kind = props?.type;
    if (!props || !KINDS.includes(String(kind))) return this.notes.delete(file.path);
    if (kind === "modpack") {
      this.notes.set(file.path, { kind: "pack", id: typeof props.id === "string" && readKey(packKey(props.id)) ? props.id : "", info: readInfo(file.basename, props), mods: readMods(readSection(text, "Mods")), changed: file.stat.mtime });
    } else if (kind === "modpack-config") {
      const body = readConfigBody(text);
      const old = this.notes.get(file.path);
      if (old?.kind === "config" && old.config.path !== props.path) this.gone([file.path]);
      const of = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
      this.notes.set(file.path, { kind: "config", config: { file: file.path, path: of(props.path) || file.basename, mod: of(props.mod), note: of(props.note), text: body, sum: checksum(body), changed: file.stat.mtime } });
    } else this.notes.set(file.path, { kind: "version", snapshot: { ...readSnapshot(props, text), file: file.path, changed: file.stat.mtime } });
    return true;
  }

  private props(text: string): Record<string, unknown> | null {
    const yaml = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)?.[1];
    if (!yaml) return null;
    try {
      const props = parseYaml(yaml) as Record<string, unknown> | null;
      if (!props || typeof props !== "object") return null;
      // Without quotes, YAML takes 1.20 for a number and makes 1.2 of it.
      for (const [, key, number] of yaml.matchAll(/^(version|minecraft|loader_version|origin_version|title):[ \t]*(\d+\.\d+)[ \t]*$/gm)) props[key] = number;
      return props;
    } catch {
      return null;
    }
  }

  /** Many notes can change at once, for example while syncing. */
  private later(): void {
    window.clearTimeout(this.pending);
    this.pending = window.setTimeout(() => this.group(), 40);
  }

  stop(): void {
    window.clearTimeout(this.pending);
    this.listeners.clear();
  }

  /** Configs and versions belong to the pack in the nearest folder above them. */
  private group(): void {
    this.entries = null;
    const packs = new Map<string, Pack>();
    const byFolder = new Map<string, Pack>();
    for (const [file, note] of this.notes) {
      if (note.kind !== "pack") continue;
      const pack: Pack = { file, id: note.id, info: note.info, mods: note.mods, configs: [], snapshots: [], changed: note.changed };
      packs.set(file, pack);
      const folder = folderOf(file);
      if (!byFolder.has(folder)) byFolder.set(folder, pack);
    }
    for (const [file, note] of this.notes) {
      if (note.kind === "pack") continue;
      let folder = folderOf(file);
      while (folder && !byFolder.has(folder)) folder = folderOf(folder);
      const pack = byFolder.get(folder);
      if (!pack) continue;
      if (note.kind === "config") pack.configs.push(note.config);
      else pack.snapshots.push(note.snapshot);
    }
    for (const pack of packs.values()) {
      pack.configs.sort((a, b) => a.path.localeCompare(b.path));
      pack.snapshots.sort((a, b) => b.date.localeCompare(a.date) || compareVersions(b.version, a.version));
    }
    this.packs = [...packs.values()].sort((a, b) => b.changed - a.changed);
    this.listeners.forEach((run) => run());
  }

  // Writing

  private file(path: string): TFile {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`The note ${path} is gone.`);
    return file;
  }

  /** Writes to a note, and shows it right away instead of waiting for Obsidian to read it again. */
  private async write(path: string, change: { props?: (props: Record<string, unknown>) => void; body?: (text: string) => string }): Promise<void> {
    const file = this.file(path);
    if (change.body) await this.app.vault.process(file, change.body);
    if (change.props) await this.app.fileManager.processFrontMatter(file, change.props);
    this.read(file, await this.app.vault.read(file));
    this.group();
  }

  private async folder(path: string): Promise<void> {
    let at = "";
    for (const part of normalizePath(path).split("/").filter(Boolean)) {
      at = at ? `${at}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(at)) await this.app.vault.createFolder(at).catch(() => undefined);
    }
  }

  /** Not case-sensitive, because Windows, macOS and iOS aren't either. */
  private free(folder: string, name: string, end = ".md"): string {
    const parent = folder ? this.app.vault.getAbstractFileByPath(folder) : this.app.vault.getRoot();
    const taken = new Set(parent instanceof TFolder ? parent.children.map((c) => c.name.toLowerCase()) : []);
    let out = name;
    for (let n = 2; taken.has(`${out}${end}`.toLowerCase()); n++) out = `${name} ${n}`;
    return normalizePath(`${folder}/${out}${end}`);
  }

  /** Puts a file next to a pack's note, and says where. One with the same name stays. */
  async saveFile(pack: string, name: string, data: Uint8Array): Promise<string> {
    const end = /\.[a-z0-9]+$/i.exec(name)?.[0] ?? "";
    const path = this.free(folderOf(pack), name.slice(0, name.length - end.length), end);
    await this.app.vault.createBinary(path, data.slice().buffer);
    return path;
  }

  private async add(path: string, props: Record<string, unknown>, body: string): Promise<void> {
    const file = await this.app.vault.create(path, `---\n${stringifyYaml(props)}---\n${body}`);
    this.read(file, await this.app.vault.read(file));
  }

  async create(info: PackInfo, mods: Mod[], configs: { path: string; text: string }[] = [], id = newId()): Promise<string> {
    const root = normalizePath(this.root() || "Modpacks");
    await this.folder(root);
    const folder = this.free(root, fileName(info.name), "");
    await this.folder(folder);
    const props: Record<string, unknown> = {};
    writeInfo(props, info);
    props.id = id;
    const path = `${folder}/${baseOf(folder)}.md`;
    await this.add(path, props, `\n${replaceMods("", sortMods(mods)).trim()}\n\n## Notes\n\n`);
    this.group();
    await this.saveConfigs(path, configs);
    return path;
  }

  private ownsFolder(path: string): boolean {
    const folder = folderOf(path);
    return !!folder && baseOf(folder) === baseOf(path) && !this.packs.some((p) => p.file !== path && p.file.startsWith(`${folder}/`));
  }

  /** Gives back where the note is now, because a new name moves it. */
  async saveInfo(path: string, info: PackInfo): Promise<string> {
    await this.write(path, { props: (props) => writeInfo(props, info) });
    const name = fileName(info.name);
    if (name === baseOf(path)) return path;
    const file = this.file(path);
    const owns = this.ownsFolder(path);
    const folder = file.parent;
    if (owns && folder) {
      const target = this.free(folder.parent?.isRoot() ? "" : (folder.parent?.path ?? ""), name, "");
      await this.app.fileManager.renameFile(file, `${folder.path}/${baseOf(target)}.md`);
      await this.app.fileManager.renameFile(folder, target);
    } else await this.app.fileManager.renameFile(file, this.free(folderOf(path), name));
    this.group();
    return file.path;
  }

  async saveMods(path: string, change: (mods: Mod[]) => Mod[]): Promise<void> {
    await this.write(path, { body: (text) => replaceMods(text, sortMods(change(readMods(readSection(text, "Mods"))))) });
  }

  async saveConfig(pack: string, config: Config, file?: string): Promise<void> {
    const props = (p: Record<string, unknown>) => {
      p.type = "modpack-config";
      p.path = config.path;
      p.mod = config.mod;
      p.note = config.note;
    };
    const old = file ?? this.pack(pack)?.configs.find((c) => c.path === config.path)?.file;
    if (old) {
      await this.write(old, {
        props,
        // Only the code block. Someone may have written more into the note.
        body: (text) => {
          const lines = text.split("\n");
          const from = lines.findIndex((l, i) => i > 0 && /^`{3,}/.test(l));
          const size = from < 0 ? 0 : /^`+/.exec(lines[from])![0].length;
          const to = lines.findIndex((l, i) => i > from && new RegExp(`^\`{${size},}\\s*$`).test(l));
          const block = writeConfigBody(config.path, config.text).trimEnd();
          return from < 0 || to < 0 ? `${/^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/.exec(text)?.[0] ?? ""}${block}\n` : [...lines.slice(0, from), block, ...lines.slice(to + 1)].join("\n");
        },
      });
      return;
    }
    const folder = `${folderOf(pack)}/Configs`;
    await this.folder(folder);
    const all: Record<string, unknown> = {};
    props(all);
    await this.add(this.free(folder, fileName(config.path.split("/").pop() ?? config.path)), all, writeConfigBody(config.path, config.text));
    this.group();
  }

  async saveConfigs(pack: string, configs: { path: string; text: string }[]): Promise<void> {
    const found = this.pack(pack);
    for (const c of configs) {
      const old = found?.configs.find((x) => x.path === c.path);
      if (old && old.sum === checksum(c.text)) continue;
      await this.saveConfig(pack, { path: c.path, text: c.text, mod: old?.mod || guessMod(c.path, found?.mods ?? []), note: old?.note ?? "" }, old?.file);
    }
  }

  changes(pack: Pack): Change[] {
    const base = baseOfPack(pack);
    return base ? compare(base, stateOf(pack)) : [];
  }

  private snapshot(pack: Pack, more: { version: string; note?: string; title?: string; archived?: boolean }): Snapshot {
    const now = new Date();
    const date = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
    const files = pack.info.releases ? pack.configs.map((c) => ({ path: c.path, text: c.text })) : [];
    return { ...stateOf(pack), date, note: "", title: "", archived: false, changes: this.changes(pack).map(describe), files, ...more };
  }

  /** Sets the pack's version, and keeps its lists as they are now. With releases, also the configs themselves. */
  async saveVersion(path: string, version: string, note: string, title = ""): Promise<void> {
    const pack = this.pack(path);
    if (!pack) throw new Error("This pack is gone.");
    await this.addSnapshot(path, this.snapshot(pack, { version, note, title }));
    await this.write(path, { props: (props) => writeInfo(props, { ...pack.info, version }) });
    await this.archiveOld(path, version);
  }

  // Releases

  async setArchived(files: string[], on: boolean): Promise<void> {
    for (const file of files)
      await this.write(file, {
        props: (props) => {
          if (on) props.archived = true;
          else delete props.archived;
        },
      });
  }
  /** Leaves only the given version out of the archive, if the pack wants that. */
  private async archiveOld(path: string, version: string): Promise<void> {
    const pack = this.pack(path);
    if (pack?.info.releases && pack.info.autoArchive) await this.setArchived(pack.snapshots.filter((s) => s.version !== version && !s.archived).map((s) => s.file), true);
  }
  /** Before something replaces the pack: puts it into the archive as it is, if that is turned on and it isn't saved yet. */
  async keepOld(path: string): Promise<void> {
    const pack = this.pack(path);
    if (!pack?.info.releases || !pack.info.autoArchive || !(pack.mods.length || pack.configs.length)) return;
    if (pack.snapshots.length && !this.changes(pack).length) return;
    const taken = (v: string) => pack.snapshots.some((s) => s.version === v);
    const now = pack.info.version || "1.0.0";
    const day = `${now}+${new Date().toISOString().slice(0, 10)}`;
    let version = taken(now) ? day : now;
    for (let n = 2; taken(version); n++) version = `${day}.${n}`;
    await this.addSnapshot(path, this.snapshot(pack, { version, title: "Saved automatically", archived: true }));
  }

  /** If the sender keeps their notes, the ones here stay. */
  private keepNotes(fresh: Mod[], old: Mod[], limits?: Limits): Mod[] {
    return !limits || limits.notes ? fresh : fresh.map((m) => ({ ...m, note: old[findMod(old, m)]?.note ?? "" }));
  }
  /** Whether what is here is the same as what was sent, apart from what the sender kept. */
  private isHere(key: Key, kind: "p" | "c" | "v", sent: Unit, limits?: Limits): boolean {
    const here = this.get(key);
    const same = here && (limits ? limitUnits({ [key]: here }, limits)[key] : here);
    return !!same && sumOf(kind, same) === sumOf(kind, sent);
  }

  /** The newest release of a pack that others can get. */
  latest(id: string): Release | null {
    const pack = this.byId(id);
    const s = pack && latestOf(pack);
    return s ? { version: s.version, date: s.date } : null;
  }
  /** The newest release as a pack of its own, without anything that isn't released yet. `have` are releases that aren't needed. */
  releaseBundle(id: string, have: string[] = []): Bundle | null {
    const pack = this.byId(id);
    const s = pack && latestOf(pack);
    if (!pack || !s) return null;
    const info: PackInfo = { ...pack.info, ...SIMPLE, version: s.version, minecraft: s.minecraft, loader: s.loader, loaderVersion: s.loaderVersion };
    const units: Bundle["units"] = { [packKey(id)]: { info, mods: s.mods } };
    for (const f of s.files) {
      const now = pack.configs.find((c) => c.path === f.path);
      units[configKey(id, f.path)] = { text: f.text, mod: now?.mod ?? guessMod(f.path, s.mods), note: now?.note ?? "" };
    }
    for (const r of pack.snapshots) if (!r.archived && isComplete(r) && !have.includes(releaseName(r))) units[versionKey(id, r.version)] = this.get(versionKey(id, r.version))!;
    return { id, units, follow: true };
  }

  /** Brings a pack to a newer release. What was changed here since the last one stays, unless the release changes the same thing. */
  async pull(path: string, { id, units, limits }: Bundle): Promise<void> {
    await this.prepare();
    await this.keepOld(path);
    const pack = this.pack(path);
    const theirs = units[packKey(id)] as PackUnit | undefined;
    if (!pack || !theirs) throw new Error("This pack is gone.");
    const base = pack.snapshots.find((s) => s.version === pack.info.originVersion && !s.archived) ?? pack.snapshots.find((s) => s.version === pack.info.originVersion);
    const at = (v: Pick<PackInfo, "version" | "minecraft" | "loader" | "loaderVersion">): PackInfo => ({ ...pack.info, version: v.version, minecraft: v.minecraft, loader: v.loader, loaderVersion: v.loaderVersion });
    const merged = mergePacks(base && { info: at(base), mods: base.mods }, { info: pack.info, mods: pack.mods }, { info: at(theirs.info), mods: this.keepNotes(theirs.mods, pack.mods, limits) }, true);
    const before = new Map(base?.configs.map((c) => [c.path, c.sum]));
    const after = new Set<string>();
    for (const [k, unit] of Object.entries(units)) {
      const { kind, rest } = readKey(k)!;
      const key = kind === "c" ? configKey(pack.id, rest) : versionKey(pack.id, rest);
      if (kind === "v" && !this.isHere(key, "v", unit, limits)) await this.put(key, unit, true);
      if (kind !== "c") continue;
      after.add(rest);
      const mine = pack.configs.find((c) => c.path === rest);
      const sum = checksum((unit as ConfigUnit).text);
      // The same, or only changed here.
      if (mine ? mine.sum === sum || before.get(rest) === sum : before.get(rest) === sum) continue;
      const { text, mod, note } = unit as ConfigUnit;
      await this.put(key, { text, mod: mine?.mod || mod, note: mine?.note || note }, !!mine && mine.sum !== before.get(rest));
    }
    if (limits?.configs !== false) await this.trash(pack.configs.filter((c) => !after.has(c.path) && before.get(c.path) === c.sum).map((c) => c.file));
    await this.saveMods(path, () => merged.mods);
    await this.write(path, { props: (props) => writeInfo(props, { ...merged.info, version: theirs.info.version, originVersion: theirs.info.version }) });
    await this.archiveOld(path, theirs.info.version);
  }

  /** What would change here if these pieces were taken over, in words. */
  preview(id: string, units: Map<Key, Unit | null>): { name: string; state: "new" | "gone" | "changed"; changes: string[] } {
    const pack = this.byId(id);
    const unit = units.get(packKey(id)) as PackUnit | null | undefined;
    if (unit === null) return { name: pack?.info.name ?? "", state: "gone", changes: [] };
    if (!pack) {
      const size = (kind: string) => [...units.keys()].filter((k) => k.startsWith(kind)).length;
      const parts = [[unit?.mods.length ?? 0, "mod"], [size("c:"), "config"], [size("v:"), "saved version"]] as [number, string][];
      return { name: unit?.info.name ?? "", state: "new", changes: parts.filter(([n]) => n).map(([n, what]) => `Added ${n} ${what}${n === 1 ? "" : "s"}`) };
    }
    const info = unit?.info ?? pack.info;
    const configs = new Map(pack.configs.map((c) => [c.path, c.sum]));
    const versions: string[] = [];
    for (const [k, u] of units) {
      const { kind, rest } = readKey(k)!;
      if (kind === "c") {
        const old = pack.configs.find((c) => c.path === rest);
        if (u && old && checksum((u as ConfigUnit).text) === old.sum) versions.push(`Config ${rest} has another note`);
        if (u) configs.set(rest, checksum((u as ConfigUnit).text));
        else configs.delete(rest);
      }
      if (kind === "v") versions.push(!u ? `Removed version ${rest}` : pack.snapshots.some((s) => s.version === rest) ? ((u as Snapshot).archived ? `Version ${rest} goes to the archive` : `Version ${rest} was edited`) : `Added version ${rest}`);
    }
    const after: State = { minecraft: info.minecraft, loader: info.loader, loaderVersion: info.loaderVersion, mods: unit?.mods ?? pack.mods, configs: [...configs].map(([path, sum]) => ({ path, sum })) };
    const changes = [...describeInfo(pack.info, info), ...compare(stateOf(pack), after).map(describe), ...versions];
    return { name: pack.info.name, state: "changed", changes: changes.length ? changes : ["Details of some mods, such as notes or categories, are different"] };
  }

  private async addSnapshot(pack: string, s: Snapshot): Promise<void> {
    const folder = `${folderOf(pack)}/Versions`;
    await this.folder(folder);
    await this.add(this.free(folder, fileName(s.version)), { type: "modpack-version", version: s.version, date: s.date, minecraft: s.minecraft, loader: s.loader, loader_version: s.loaderVersion, ...(s.title && { title: s.title }), ...(s.archived && { archived: true }) }, writeSnapshotBody(s));
    this.group();
  }

  /** The mod list, loader and Minecraft version of back then. Releases bring back their configs too, and simple versions leave them. */
  async restore(path: string, s: Snapshot): Promise<void> {
    await this.keepOld(path);
    if (s.files.length && isComplete(s)) {
      await this.trash((this.pack(path)?.configs ?? []).filter((c) => s.files.every((f) => f.path !== c.path)).map((c) => c.file));
      await this.saveConfigs(path, s.files);
    }
    await this.write(path, {
      body: (text) => replaceMods(text, s.mods),
      props: (props) => {
        props.minecraft = s.minecraft;
        props.loader = s.loader;
        props.loader_version = s.loaderVersion;
        props.version = s.version;
      },
    });
  }

  async duplicate(path: string): Promise<string> {
    const pack = this.pack(path);
    if (!pack) throw new Error("This pack is gone.");
    return this.create({ ...pack.info, ...SIMPLE, name: `${pack.info.name} copy` }, pack.mods, pack.configs.map(({ path: p, text }) => ({ path: p, text })));
  }

  /** What deleting the pack puts in the trash. */
  trashOf(path: string): string[] {
    if (this.ownsFolder(path)) return [folderOf(path)];
    const pack = this.pack(path);
    return pack ? [path, ...pack.configs.map((c) => c.file), ...pack.snapshots.map((s) => s.file)] : [];
  }

  async trash(paths: string[]): Promise<void> {
    this.gone([...this.notes.keys()].filter((known) => paths.some((p) => known === p || known.startsWith(`${p}/`))));
    for (const path of paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file) await this.app.fileManager.trashFile(file);
      for (const known of [...this.notes.keys()]) if (known === path || known.startsWith(`${path}/`)) this.notes.delete(known);
    }
    this.group();
  }

  // For other devices

  private gone(files: string[]): void {
    const wanted = new Set(files);
    const keys: Key[] = [];
    for (const { id, file, configs, snapshots } of this.packs) {
      if (!id) continue;
      if (wanted.has(file)) keys.push(packKey(id));
      for (const c of configs) if (wanted.has(c.file)) keys.push(configKey(id, c.path));
      for (const s of snapshots) if (wanted.has(s.file)) keys.push(versionKey(id, s.version));
    }
    if (keys.length) this.onGone(keys);
  }

  /** Gives an id to packs without one, and a new one to copies that were made in the file list. */
  async prepare(): Promise<void> {
    const seen = new Set<string>();
    const age = (p: Pack) => this.app.vault.getFileByPath(p.file)?.stat.ctime ?? 0;
    for (const pack of [...this.packs].sort((a, b) => age(a) - age(b))) {
      if (pack.id && !seen.has(pack.id)) seen.add(pack.id);
      else await this.write(pack.file, { props: (props) => void (props.id = newId()) });
    }
  }

  private byId(id: string): Pack | undefined {
    return this.packs.find((p) => p.id === id);
  }

  index(): Map<Key, Entry> {
    if (this.entries) return this.entries;
    const all = new Map<Key, Entry>();
    for (const p of this.packs) {
      if (!p.id || all.has(packKey(p.id))) continue;
      all.set(packKey(p.id), { sum: sumOf("p", { info: p.info, mods: p.mods }), at: p.changed });
      for (const c of p.configs) all.set(configKey(p.id, c.path), { sum: sumOf("c", c), at: c.changed });
      for (const s of p.snapshots) all.set(versionKey(p.id, s.version), { sum: sumOf("v", s), at: s.changed });
    }
    return (this.entries = all);
  }

  private find(key: Key): { pack?: Pack; config?: ConfigNote; snapshot?: SnapshotNote; kind: string; id: string; rest: string } {
    const { kind, id, rest } = readKey(key) ?? { kind: "", id: "", rest: "" };
    const pack = this.byId(id);
    // The last one of two with the same path, just like in the index.
    return { kind, id, rest, pack, config: kind === "c" ? pack?.configs.filter((c) => c.path === rest).pop() : undefined, snapshot: kind === "v" ? pack?.snapshots.filter((s) => s.version === rest).pop() : undefined };
  }

  get(key: Key): Unit | undefined {
    const { kind, pack, config, snapshot } = this.find(key);
    if (kind === "p") return pack && { info: pack.info, mods: pack.mods };
    if (config) return { text: config.text, mod: config.mod, note: config.note };
    if (!snapshot) return undefined;
    const { file: _file, changed: _changed, ...rest } = snapshot;
    return rest;
  }

  async put(key: Key, unit: Unit, replaced: boolean): Promise<void> {
    const { kind, id, rest, pack, config, snapshot } = this.find(key);
    if (kind === "p") {
      const { info, mods } = unit as PackUnit;
      if (!pack) return void (await this.create(info, mods, [], id));
      await this.saveMods(pack.file, () => mods);
      await this.saveInfo(pack.file, info);
      return;
    }
    if (!pack) return;
    if (kind === "c") {
      if (config && replaced) await this.trash([config.file]);
      await this.saveConfig(pack.file, { path: rest, ...(unit as ConfigUnit) }, replaced ? undefined : config?.file);
      return;
    }
    if (snapshot) await this.trash([snapshot.file]);
    await this.addSnapshot(pack.file, { ...(unit as Snapshot), version: rest });
  }

  async remove(key: Key): Promise<void> {
    const { kind, pack, config, snapshot } = this.find(key);
    if (kind === "p" && pack) await this.trash(this.trashOf(pack.file));
    else if (config) await this.trash([config.file]);
    else if (snapshot) await this.trash([snapshot.file]);
  }

  /** Everything about one pack, to send it to someone. */
  async bundle(file: string): Promise<Bundle> {
    await this.prepare();
    const id = this.pack(file)?.id;
    if (!id) throw new Error("This pack is gone.");
    const units: Bundle["units"] = {};
    for (const key of this.index().keys()) if (readKey(key)?.id === id) units[key] = this.get(key)!;
    const { info, mods } = units[packKey(id)] as PackUnit;
    units[packKey(id)] = { info: { ...info, ...SIMPLE }, mods };
    return { id, units };
  }

  /** The pack that someone else knows by this id. */
  has(id: string): Pack | undefined {
    return this.byId(id) ?? this.packs.find((p) => p.info.originId === id);
  }

  /** Saves a pack that someone sent. With `follow`, it gets their new releases later. Gives back its note. */
  async receive(bundle: Bundle, as: Answer, from = ""): Promise<string> {
    const { id, units, follow, limits } = bundle;
    const old = as === "update" ? this.has(id) : undefined;
    if (old && follow && old.info.originId === id) return (await this.pull(old.file, bundle), old.file);
    if (old) await this.keepOld(old.file);
    // One that follows someone is a pack of its own, so that syncing never mixes the two.
    const mine = old ? old.id : follow || this.byId(id) ? newId() : id;
    const sent = units[packKey(id)] as PackUnit;
    const { releases, autoArchive, origin, originId, originVersion } = old?.info ?? { ...SIMPLE };
    const extra = follow ? { releases: true, autoArchive, origin: from, originId: id, originVersion: sent.info.version } : { releases, autoArchive, origin, originId, originVersion };
    units[packKey(id)] = { info: { ...sent.info, ...extra }, mods: this.keepNotes(sent.mods, old?.mods ?? [], limits) };
    const order = (k: Key) => (k.startsWith("p:") ? 0 : 1);
    for (const [k, unit] of Object.entries(units).sort(([a], [b]) => order(a) - order(b))) {
      const { kind, rest } = readKey(k)!;
      const key = kind === "p" ? packKey(mine) : kind === "c" ? configKey(mine, rest) : versionKey(mine, rest);
      const now = this.get(key);
      if (kind === "c" && now && limits?.notes === false) (unit as ConfigUnit).note = (now as ConfigUnit).note;
      if (!this.isHere(key, kind, unit, kind === "v" ? limits : undefined)) await this.put(key, unit, !!now);
    }
    return this.byId(mine)!.file;
  }
}
