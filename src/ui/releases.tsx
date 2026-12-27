import { Menu, Notice } from "obsidian";
import { useState } from "preact/hooks";
import { describe } from "../changes";
import { baseOfPack, isComplete, latestOf, Pack, SnapshotNote } from "../library";
import type ModpackTracker from "../main";
import { Button, cls, confirm, count, dayOf, Empty, Icon, LoaderTag, Notes, SheetHead, usePlugin } from "./kit";
import { ChangeList } from "./pack-page";
import { openReleaseSettings, openSaveVersion } from "./version-sheet";

function goBack(plugin: ModpackTracker, pack: Pack, s: SnapshotNote): void {
  const { releases, autoArchive } = pack.info;
  const whole = s.files.length > 0 && isComplete(s);
  const unsaved = plugin.library.changes(pack).length > 0;
  const text = [
    `The mod list, Minecraft version and platform will be as they were in ${s.version}.`,
    whole ? "So will the configs, and ones that it didn't have go to the trash." : "Configs stay as they are.",
    unsaved && (releases && autoArchive ? "What you have now goes to the archive first." : "Changes that you haven't saved as a version are lost."),
  ];
  confirm(plugin, `Go back to ${s.version}?`, text.filter(Boolean).join(" "), "Go back", () => plugin.library.restore(pack.file, s), "main");
}

export function versionMenu(e: MouseEvent, plugin: ModpackTracker, pack: Pack, s: SnapshotNote): void {
  const menu = new Menu();
  menu.addItem((i) => i.setTitle("Open the note").setIcon("file-text").onClick(() => void plugin.openNote(s.file)));
  if (pack.info.releases) {
    menu.addItem((i) => i.setTitle("Copy the notes").setIcon("copy").onClick(() => void plugin.attempt(async () => {
      await navigator.clipboard.writeText([`# ${pack.info.name} ${s.version}${s.title && `: ${s.title}`}`, s.note, s.changes.map((c) => `- ${c}`).join("\n")].filter(Boolean).join("\n\n"));
      new Notice("Release notes copied");
    })));
    menu.addItem((i) => i.setTitle(s.archived ? "Take out of the archive" : "Move to the archive").setIcon(s.archived ? "archive-restore" : "archive").onClick(() => void plugin.attempt(() => plugin.library.setArchived([s.file], !s.archived))));
  }
  menu.addItem((i) => i.setTitle("Go back to this version").setIcon("history").onClick(() => goBack(plugin, pack, s)));
  menu.addItem((i) => i.setTitle("Delete").setIcon("trash-2").setWarning(true).onClick(() => confirm(plugin, `Delete version ${s.version}?`, "Its note goes to the trash. The pack stays as it is.", "Delete", () => plugin.library.trash([s.file]))));
  menu.showAtMouseEvent(e);
}

export function Releases({ pack }: { pack: Pack }) {
  const plugin = usePlugin();
  const [archive, setArchive] = useState(false);
  const changes = plugin.library.changes(pack);
  const base = baseOfPack(pack);
  const latest = latestOf(pack);
  const shown = pack.snapshots.filter((s) => !s.archived);
  const old = pack.snapshots.filter((s) => s.archived);
  return (
    <section>
      {pack.info.originId && <Origin pack={pack} />}
      <div class="mpk-now">
        <div>
          <h3>{base ? (changes.length ? `${count(changes.length, "change")} since ${base.version}` : `Nothing changed since ${base.version}`) : "No release yet"}</h3>
          <p>{base ? "Publish a release when you're done. Devices that follow this pack only get releases." : "The first release keeps the mods and configs as they are now."}</p>
        </div>
        <div class="mpk-row">
          <Button icon="settings-2" label="Release settings" onClick={() => openReleaseSettings(plugin, pack.file)} />
          <Button kind="main" icon="tag" onClick={() => openSaveVersion(plugin, pack)}>New release</Button>
        </div>
        {changes.length > 0 && <ChangeList changes={changes.map(describe)} />}
      </div>
      {shown.map((s) => <Release key={s.file} pack={pack} s={s} latest={s === latest} />)}
      {!shown.length && old.length > 0 && <Empty title="All releases are in the archive">Others only get releases that aren't archived.</Empty>}
      {old.length > 0 && (
        <button type="button" class="mpk-button is-plain mpk-archive" aria-expanded={archive} onClick={() => setArchive(!archive)}>
          <Icon name="archive" /><span>{`Archive, ${count(old.length, "version")}`}</span><Icon name={archive ? "chevron-up" : "chevron-down"} />
        </button>
      )}
      {archive && old.map((s) => <Release key={s.file} pack={pack} s={s} latest={false} />)}
    </section>
  );
}

/** Where the pack comes from, and whether there is something newer. */
function Origin({ pack }: { pack: Pack }) {
  const plugin = usePlugin();
  const [busy, setBusy] = useState(false);
  const { origin, originId, originVersion, autoArchive } = pack.info;
  const next = plugin.newRelease(pack);
  const here = !!plugin.sync?.source(originId);
  const from = origin || "the other device";
  const get = async () => {
    setBusy(true);
    await plugin.attempt(() => plugin.getRelease(pack));
    setBusy(false);
  };
  const ask = () =>
    confirm(plugin, `Update to ${next?.version}?`, `What you changed yourself stays, unless the release changes the same thing. ${autoArchive ? "What you have now goes to the archive first, if it isn't saved yet." : "To be able to go back, publish a release first or turn on the automatic archive."}`, "Update", get, "main");
  return (
    <div class={cls("mpk-notice", next && "is-new")}>
      <Icon name={next ? "sparkles" : "git-fork"} />
      <span>{next ? <><strong>{next.version} is out.</strong> You have {originVersion || "an older one"} from {from}.</> : <>From {from}, release {originVersion}. {here ? "This is the newest one." : "New releases show up when it's connected."}</>}</span>
      {next && <Button kind="main" icon="download" disabled={busy || !here} onClick={ask}>{busy ? "Getting it…" : here ? "Update" : "Not connected"}</Button>}
    </div>
  );
}

function Release({ pack, s, latest }: { pack: Pack; s: SnapshotNote; latest: boolean }) {
  const plugin = usePlugin();
  const [open, setOpen] = useState<"" | "mods" | "configs">("");
  const toggle = (what: "mods" | "configs") => setOpen(open === what ? "" : what);
  return (
    <article class={cls("mpk-release", latest && "is-latest", s.archived && "is-archived")}>
      <header>
        <h2>{s.title || s.version}</h2>
        <button type="button" class="mpk-more" aria-label={`More for ${s.version}`} onClick={(e) => versionMenu(e, plugin, pack, s)}><Icon name="more-horizontal" /></button>
      </header>
      <div class="mpk-tags">
        <span class="mpk-tag"><Icon name="tag" /><span class="mpk-mono">{s.version}</span></span>
        {latest && <span class="mpk-badge is-latest">Latest</span>}
        {s.version === pack.info.version && !latest && <span class="mpk-badge">You're on this</span>}
        {!isComplete(s) && <span class="mpk-badge">Without configs</span>}
        <span class="mpk-quiet">{dayOf(s.date)}</span>
      </div>
      {s.note && <Notes text={s.note} />}
      {s.changes.length > 0 && <ChangeList changes={s.changes} />}
      <div class="mpk-tags"><LoaderTag loader={s.loader} version={s.loaderVersion} />{s.minecraft && <span class="mpk-tag"><Icon name="box" /><span class="mpk-mono">{s.minecraft}</span></span>}</div>
      <div class="mpk-assets">
        <button type="button" class="mpk-item" aria-expanded={open === "mods"} onClick={() => toggle("mods")}><Icon name="package" /><span>{count(s.mods.length, "mod")}</span><Icon name={open === "mods" ? "chevron-up" : "chevron-down"} /></button>
        {open === "mods" && <ul class="mpk-old">{s.mods.map((m, i) => <li key={i} class={cls(m.off && "is-off")}><span>{m.name}</span><span class="mpk-mono">{m.version}</span></li>)}</ul>}
        {s.files.length > 0 && <button type="button" class="mpk-item" aria-expanded={open === "configs"} onClick={() => toggle("configs")}><Icon name="file-cog" /><span>{count(s.files.length, "config")}</span><Icon name={open === "configs" ? "chevron-up" : "chevron-down"} /></button>}
        {open === "configs" && <ul class="mpk-old">{s.files.map((f) => <li key={f.path}><button type="button" class="mpk-link mpk-mono" onClick={() => openFile(plugin, s.version, f)}>{f.path}</button></li>)}</ul>}
      </div>
    </article>
  );
}

function openFile(plugin: ModpackTracker, version: string, f: { path: string; text: string }): void {
  plugin.sheet(
    (close) => (
      <>
        <SheetHead title={f.path.split("/").pop() ?? f.path}>{`${f.path}, as it was in ${version}`}</SheetHead>
        <pre class="mpk-code" tabIndex={0}><code>{f.text}</code></pre>
        <footer class="mpk-actions">
          <Button icon="copy" onClick={() => void plugin.attempt(async () => (await navigator.clipboard.writeText(f.text), new Notice("Copied")))}>Copy</Button>
          <Button kind="main" onClick={close}>Done</Button>
        </footer>
      </>
    ),
    "large"
  );
}
