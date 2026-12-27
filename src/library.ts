import { App, FrontMatterCache, normalizePath, parseYaml, stringifyYaml, TFile, TFolder } from "obsidian";
import { Change, compare, describe, sortMods, State } from "./changes";
import { guessMod } from "./import";
import { checksum, Config, fileName, Mod, PackInfo, readConfigBody, readInfo, readMods, readSection, readSnapshot, replaceMods, Snapshot, writeConfigBody, writeInfo, writeSnapshotBody } from "./pack";
import type { Answer, Bundle, Entry, Store } from "./sync";
import { ConfigUnit, configKey, Key, newId, packKey, PackUnit, readKey, sumOf, Unit, versionKey } from "./units";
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
      for (const [, key, number] of yaml.matchAll(/^(version|minecraft|loader_version):[ \t]*(\d+\.\d+)[ \t]*$/gm)) props[key] = number;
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
    return pack.snapshots.length ? compare(pack.snapshots[0], stateOf(pack)) : [];
  }

  /** Sets the pack's version, and keeps its lists as they are now. */
  async saveVersion(path: string, version: string, note: string): Promise<void> {
    const pack = this.pack(path);
    if (!pack) throw new Error("This pack is gone.");
    const now = new Date();
    const date = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
    const state = stateOf(pack);
    const snapshot: Snapshot = { ...state, version, date, note, changes: this.changes(pack).map(describe) };
    await this.addSnapshot(path, snapshot);
    await this.write(path, { props: (props) => writeInfo(props, { ...pack.info, version }) });
  }

  private async addSnapshot(pack: string, s: Snapshot): Promise<void> {
    const folder = `${folderOf(pack)}/Versions`;
    await this.folder(folder);
    await this.add(this.free(folder, fileName(s.version)), { type: "modpack-version", version: s.version, date: s.date, minecraft: s.minecraft, loader: s.loader, loader_version: s.loaderVersion }, writeSnapshotBody(s));
    this.group();
  }

  /** The mod list, loader and Minecraft version of back then. Configs stay, because only their checksums were kept. */
  async restore(path: string, s: Snapshot): Promise<void> {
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
    return this.create({ ...pack.info, name: `${pack.info.name} copy` }, pack.mods, pack.configs.map(({ path: p, text }) => ({ path: p, text })));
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
    return { id, units };
  }

  has(id: string): Pack | undefined {
    return this.byId(id);
  }

  /** Saves a pack that someone sent. Gives back its note. */
  async receive({ id, units }: Bundle, as: Answer): Promise<string> {
    const mine = as === "new" && this.byId(id) ? newId() : id;
    const order = (k: Key) => (k.startsWith("p:") ? 0 : 1);
    for (const [k, unit] of Object.entries(units).sort(([a], [b]) => order(a) - order(b))) {
      const { kind, rest } = readKey(k)!;
      const key = kind === "p" ? packKey(mine) : kind === "c" ? configKey(mine, rest) : versionKey(mine, rest);
      const now = this.index().get(key);
      if (now?.sum !== sumOf(kind, unit)) await this.put(key, unit, !!now);
    }
    return this.byId(mine)!.file;
  }
}
