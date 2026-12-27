import { App, debounce, ItemView, Modal, Notice, Plugin, PluginSettingTab, requestUrl, Setting, TAbstractFile, TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { ComponentChild, h, render } from "preact";
import { Library, Pack, releaseName } from "./library";
import { Modrinth, Update } from "./modrinth";
import type { Mod } from "./pack";
import { Peer, readMemory, Release, Sync } from "./sync";
import { Main, Route } from "./ui/app";
import { askOffer, openDevices } from "./ui/device-sheets";
import { openImport } from "./ui/import-sheet";
import { openPackForm } from "./ui/pack-form";
import { Context } from "./ui/kit";

const VIEW = "modpack-tracker";
const LINK = "lan-link";
const MEMORY = "modpack-tracker-sync";

/** The part of LAN Link's API that is used here. See github.com/kl012007/obsidian-lan-link */
interface LanLink {
  version: number;
  open(): void;
  channel(id: string): {
    send(data: unknown, to?: string): void;
    onMessage(cb: (data: unknown, from?: Peer) => void): () => void;
    /** Came with LAN Link 0.4.0. */
    onPeers?(cb: (peers: Peer[]) => void): () => void;
  };
}

interface Settings {
  folder: string;
  modrinth: boolean;
}

export default class ModpackTracker extends Plugin {
  settings: Settings = { folder: "Modpacks", modrinth: true };
  library!: Library;
  sync!: Sync;
  ready = false;
  /** What the last check found, by pack and mod. Only kept until Obsidian closes. */
  updates = new Map<string, Map<string, Update>>();
  /** The newest releases of packs that came from someone else, by their id over there. */
  releases = new Map<string, Release>();
  modrinth = new Modrinth(async (url) => {
    const answer = await requestUrl({ url, throw: false, headers: { "User-Agent": "modpack-tracker (Obsidian plugin)" } });
    return { status: answer.status, headers: answer.headers, json: answer.status === 200 ? answer.json : null };
  });
  private sheets = new Set<Modal>();
  private lanLink: LanLink | null = null;
  private channel: ReturnType<LanLink["channel"]> | null = null;
  private detach: (() => void)[] = [];
  private listeners = new Set<() => void>();

  async onload(): Promise<void> {
    this.settings = { ...this.settings, ...((await this.loadData()) as Partial<Settings> | null) };
    this.library = new Library(this.app, () => this.settings.folder);
    this.registerView(VIEW, (leaf) => new PacksView(leaf, this));
    this.addRibbonIcon("package", "Modpacks", () => void this.open());
    this.addCommand({ id: "open", name: "Open modpacks", icon: "package", callback: () => void this.open() });
    this.addCommand({ id: "new", name: "New modpack", icon: "plus", callback: () => openPackForm(this) });
    this.addCommand({ id: "import", name: "Import a modpack", icon: "import", callback: () => openImport(this) });
    this.addCommand({ id: "devices", name: "Sync and share with other devices", icon: "radio-tower", callback: () => openDevices(this) });
    this.addCommand({
      id: "show",
      name: "Show this note as a modpack",
      icon: "package-open",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const pack = file && this.packOf(file);
        if (pack && !checking) void this.open({ page: "pack", file: pack });
        return !!pack;
      },
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        const pack = file instanceof TFile && this.packOf(file);
        if (pack) menu.addItem((i) => i.setTitle("Show as a modpack").setIcon("package-open").onClick(() => void this.open({ page: "pack", file: pack })));
      })
    );
    this.addSettingTab(new Tab(this.app, this));
    this.app.workspace.onLayoutReady(() => void this.start());
  }

  private async start(): Promise<void> {
    this.registerEvent(this.app.metadataCache.on("changed", (file, text) => this.library.changed(file, text)));
    this.registerEvent(this.app.vault.on("delete", (file: TAbstractFile) => this.library.removed(file.path)));
    this.registerEvent(
      this.app.vault.on("rename", (file, from) => {
        const known = this.updates.get(from);
        if (known) this.updates.set(file.path, known);
        if (file instanceof TFile) this.library.renamed(file, from);
        else if (from === this.settings.folder) void this.save({ folder: file.path });
      })
    );
    await this.library.scan();
    this.startSync();
    this.ready = true;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) if (leaf.view instanceof PacksView) leaf.view.draw();
  }

  private startSync(): void {
    // This belongs to this vault on this device. Plugin settings get copied along with a vault, and this must not.
    const memory = readMemory(this.app.loadLocalStorage(MEMORY));
    const write = () => this.app.saveLocalStorage(MEMORY, memory);
    write();
    this.sync = new Sync(
      this.library,
      memory,
      (message, to) => {
        if (!this.channel) throw new Error("Not connected");
        this.channel.send(message, to);
      },
      {
        changed: () => this.listeners.forEach((run) => run()),
        save: debounce(write, 300),
        offered: (offer, from) => askOffer(this, offer, from),
        asked: (from) => void new Notice(`${from.name} wants to keep modpacks in sync with this device. To allow it, open Devices in Modpacks.`, 12_000),
        waiting: (from, packs) => void new Notice(`${from.name} has changes for ${packs === 1 ? "a pack" : `${packs} packs`}. To look at them, open Devices in Modpacks.`, 10_000),
        latest: (id) => this.library.latest(id),
        release: async (id, have) => this.library.releaseBundle(id, have),
        following: () => this.library.packs.map((p) => p.info.originId).filter(Boolean),
        released: (packs, from) => {
          for (const [id, r] of Object.entries(packs)) {
            const known = this.releases.get(id);
            this.releases.set(id, r);
            const pack = this.library.packs.find((p) => p.info.originId === id && this.newRelease(p));
            if (pack && (!known || releaseName(known) !== releaseName(r))) new Notice(`${pack.info.name} ${r.version} is out, from ${from.name}`, 8000);
          }
          this.listeners.forEach((run) => run());
        },
        received: async (bundle, as, from) => {
          const file = await this.library.receive(bundle, as, from.name);
          new Notice(`${this.library.pack(file)?.info.name} from ${from.name} is here`);
          await this.open({ page: "pack", file });
        },
        problem: (e) => void this.attempt(() => Promise.reject(e)),
      }
    );
    this.library.onGone = (keys) => this.sync.deleted(keys);
    const touch = debounce(() => this.sync.touch(), 1200, true);
    this.register(this.library.subscribe(touch));
    this.attach();
    this.registerEvent(this.app.workspace.on("lan-link:ready" as "quit", () => this.attach()));
    // LAN Link can be turned off or updated at any time, and says nothing then.
    this.registerInterval(window.setInterval(() => this.findLink() !== this.lanLink && this.attach(), 2000));
  }

  private findLink(): LanLink | null {
    return (this.app as unknown as { plugins: { plugins: Record<string, { api?: LanLink } | undefined> } }).plugins.plugins[LINK]?.api ?? null;
  }
  private attach(): void {
    this.detach.forEach((run) => run());
    [this.detach, this.channel] = [[], null];
    this.lanLink = this.findLink();
    const channel = this.lanLink?.version === 1 ? this.lanLink.channel(this.manifest.id) : null;
    if (channel?.onPeers) {
      this.channel = channel;
      this.detach = [channel.onMessage((data, from) => this.sync.receive(data, from)), channel.onPeers((peers) => this.sync.setPeers(peers))];
    } else this.sync.setPeers([]);
    this.listeners.forEach((run) => run());
  }

  /** A release that this pack could be updated to. */
  newRelease({ info, snapshots }: Pack): Release | null {
    const r = info.originId ? this.releases.get(info.originId) : undefined;
    return r && r.version !== info.originVersion && !snapshots.some((s) => releaseName(s) === releaseName(r)) ? r : null;
  }
  async getRelease(pack: Pack): Promise<void> {
    const { originId, origin } = pack.info;
    const from = this.sync.source(originId);
    if (!from) throw new Error(`${origin || "The other device"} isn't connected.`);
    const bundle = await this.sync.getRelease(from.id, originId, pack.snapshots.map(releaseName));
    if (!bundle) throw new Error(`The release didn't arrive. Try again, or ask ${from.name} to send the pack again.`);
    await this.sync.quietly(() => this.library.pull(pack.file, bundle));
    new Notice(`${pack.info.name} is on ${this.library.pack(pack.file)?.info.version} now`);
  }

  get link(): "missing" | "old" | "ready" {
    return this.channel ? "ready" : this.lanLink ? "old" : "missing";
  }
  openLink(): void {
    this.lanLink?.open();
  }
  /** Called when devices come, go or sync. */
  onDevices(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
  onunload(): void {
    this.listeners.clear();
    this.detach.forEach((run) => run());
    this.sync?.stop();
    this.sheets.forEach((s) => s.close());
    this.library.stop();
  }

  async save(change: Partial<Settings>): Promise<void> {
    Object.assign(this.settings, change);
    await this.saveData(this.settings);
  }

  /** The pack that a note belongs to: its own note, or one of its configs or versions. */
  private packOf(file: TFile): string | null {
    return this.library.packs.find((p) => p.file === file.path || p.configs.some((c) => c.file === file.path) || p.snapshots.some((s) => s.file === file.path))?.file ?? null;
  }

  async open(route: Route = { page: "library" }): Promise<void> {
    const { workspace } = this.app;
    const leaf = workspace.getLeavesOfType(VIEW)[0] ?? workspace.getLeaf(workspace.getMostRecentLeaf()?.view.getViewType() === "empty" ? false : "tab");
    await leaf.setViewState({ type: VIEW, active: true, state: { ...route } });
    await workspace.revealLeaf(leaf);
  }

  async openNote(path: string): Promise<void> {
    await this.app.workspace.openLinkText(path, "", "tab");
  }

  /** Opens a window, which is a sheet from below on phones. */
  sheet(content: (close: () => void) => ComponentChild, size: "small" | "normal" | "large" = "normal", closed?: () => void): void {
    const modal = new Modal(this.app);
    modal.modalEl.addClass("mpk-sheet", `is-${size}`);
    modal.contentEl.addClass("mpk");
    modal.onOpen = () => render(h(Context.Provider, { value: this, children: content(() => modal.close()) }), modal.contentEl);
    modal.onClose = () => {
      render(null, modal.contentEl);
      this.sheets.delete(modal);
      closed?.();
    };
    this.sheets.add(modal);
    modal.open();
  }

  /** Runs something, and tells the person if it went wrong. */
  async attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
    try {
      return await work();
    } catch (e) {
      console.error("Modpack Tracker", e);
      new Notice(e instanceof Error ? e.message : String(e), 8000);
      return undefined;
    }
  }

  updateOf(file: string, mod: Mod): Update | undefined {
    const found = this.updates.get(file)?.get(mod.url);
    return found?.state === "update" && found.version === mod.version ? { state: "current" } : found;
  }
}

class PacksView extends ItemView {
  private route: Route = { page: "library" };
  private opened = false;

  constructor(leaf: WorkspaceLeaf, private plugin: ModpackTracker) {
    super(leaf);
    this.navigation = true;
  }
  getViewType(): string {
    return VIEW;
  }
  getDisplayText(): string {
    return (this.route.page === "pack" && this.plugin.library.pack(this.route.file)?.info.name) || "Modpacks";
  }
  getIcon(): string {
    return "package";
  }
  getState(): Record<string, unknown> {
    return { ...super.getState(), tab: undefined, file: undefined, ...this.route };
  }
  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const { page, file, tab } = (state ?? {}) as Record<string, unknown>;
    const next: Route = page === "pack" && typeof file === "string" ? { page, file, tab: tab === "configs" || tab === "versions" ? tab : "mods" } : { page: "library" };
    // The back button and the back gesture of Android then go back to the list.
    if (this.opened && (next.page !== this.route.page || (next.page === "pack" && this.route.page === "pack" && next.file !== this.route.file))) result.history = true;
    this.opened = true;
    this.route = next;
    await super.setState(state, result);
    this.draw();
  }
  private go(route: Route): void {
    // A tab isn't a step to go back from, and neither is a pack that only moved.
    if (route.page === "pack" && this.route.page === "pack") {
      this.route = route;
      this.draw();
      this.app.workspace.requestSaveLayout();
    } else void this.leaf.setViewState({ type: VIEW, active: true, state: { ...route } });
  }
  async onOpen(): Promise<void> {
    this.contentEl.addClass("mpk", "mpk-view");
    this.register(this.plugin.library.subscribe(() => this.draw()));
    this.register(this.plugin.onDevices(() => this.draw()));
    this.registerEvent(this.app.workspace.on("css-change", () => this.draw()));
    this.draw();
  }
  async onClose(): Promise<void> {
    render(null, this.contentEl);
  }
  draw(): void {
    if (!this.plugin.ready) return;
    render(h(Context.Provider, { value: this.plugin, children: h(Main, { route: this.route, go: (r: Route) => this.go(r) }) }), this.contentEl);
    // Obsidian only asks for the title when the tab is opened.
    const { leaf, titleEl } = this as unknown as { leaf: { updateHeader?: () => void }; titleEl?: HTMLElement };
    leaf.updateHeader?.();
    titleEl?.setText(this.getDisplayText());
  }
}

class Tab extends PluginSettingTab {
  constructor(app: App, private plugin: ModpackTracker) {
    super(app, plugin);
  }
  display(): void {
    this.containerEl.empty();
    new Setting(this.containerEl)
      .setName("Folder for new modpacks")
      .setDesc("Packs that you already have stay where they are, and you can move them anywhere.")
      .addText((t) => t.setPlaceholder("Modpacks").setValue(this.plugin.settings.folder).onChange((folder) => void this.plugin.save({ folder: folder.trim() || "Modpacks" })));
    new Setting(this.containerEl)
      .setName("Use Modrinth")
      .setDesc("For searching mods, checking for updates and the names of mods in imported packs. Modrinth then sees what you search for and which mods you check. Without it, the plugin never goes online.")
      .addToggle((t) => t.setValue(this.plugin.settings.modrinth).onChange((modrinth) => void this.plugin.save({ modrinth })));
  }
}
