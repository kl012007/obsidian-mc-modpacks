import { Menu, Notice } from "obsidian";
import { useRef, useState } from "preact/hooks";
import { describe } from "../changes";
import type { ConfigNote, Pack, SnapshotNote } from "../library";
import { Mod, writeMods } from "../pack";
import { LOOKS } from "../terrain";
import { modrinthId, Update } from "../modrinth";
import type { PackTab, Route } from "./app";
import { openConfig, openConfigForm } from "./config-sheets";
import { openShare } from "./device-sheets";
import { openImport } from "./import-sheet";
import { Button, Chips, cls, confirm, count, Empty, Icon, LoaderTag, ModIcon, Search, Terrain, usePlugin } from "./kit";
import { openAddMods, openMod } from "./mod-sheets";
import { openPackForm } from "./pack-form";
import { openSaveVersion } from "./version-sheet";

type Props = { pack: Pack; go: (r: Route) => void };

export function PackPage({ pack, tab, go }: Props & { tab: PackTab }) {
  const plugin = usePlugin();
  const { info } = pack;
  const { library } = plugin;
  const changes = library.changes(pack);
  const copy = async () => {
    const lines = pack.mods.map((m) => `- ${m.name}${m.version && ` ${m.version}`}${m.off ? " (off)" : ""}`);
    await navigator.clipboard.writeText(`${info.name} ${info.version}\nMinecraft ${info.minecraft}, ${info.loader} ${info.loaderVersion}`.trim() + `\n\n${lines.join("\n")}`);
    new Notice("Mod list copied");
  };
  const more = (e: MouseEvent) => {
    const menu = new Menu();
    menu.addItem((i) => i.setTitle("Update from a file").setIcon("import").onClick(() => openImport(plugin, pack.file)));
    menu.addItem((i) => i.setTitle("Open the note").setIcon("file-text").onClick(() => void plugin.openNote(pack.file)));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle("Copy mod list").setIcon("copy").onClick(() => void plugin.attempt(copy)));
    menu.addItem((i) => i.setTitle("Copy mod list as a table").setIcon("table").onClick(() => void plugin.attempt(async () => (await navigator.clipboard.writeText(writeMods(pack.mods)), new Notice("Table copied")))));
    menu.addItem((i) => i.setTitle("Duplicate").setIcon("copy-plus").onClick(() => void plugin.attempt(async () => go({ page: "pack", file: await library.duplicate(pack.file) }))));
    menu.addSeparator();
    menu.addItem((i) =>
      i.setTitle("Delete").setIcon("trash-2").setWarning(true).onClick(() => {
        const trash = library.trashOf(pack.file);
        confirm(plugin, `Delete ${info.name}?`, trash.length === 1 && !trash[0].endsWith(".md") ? `The folder ${trash[0]} and everything in it goes to the trash.` : `${count(trash.length, "note")} ${trash.length === 1 ? "goes" : "go"} to the trash.`, "Delete", async () => {
          await library.trash(trash);
          go({ page: "library" });
        });
      })
    );
    menu.showAtMouseEvent(e);
  };
  const tabs: [PackTab, string, number][] = [["mods", "Mods", pack.mods.length], ["configs", "Configs", pack.configs.length], ["versions", "Versions", pack.snapshots.length]];

  return (
    <div class="mpk-page is-pack" style={{ "--tint": LOOKS[info.biome].tint }}>
      <div class="mpk-hero">
        <Terrain name={info.name} biome={info.biome} mods={pack.mods.length} height={148} pixel={4} />
        <div class="mpk-hero-bar">
          <button type="button" class="mpk-round" aria-label="All modpacks" onClick={() => go({ page: "library" })}><Icon name="arrow-left" /></button>
          <span />
          <button type="button" class="mpk-round" aria-label="Send to another device" onClick={() => openShare(plugin, pack.file)}><Icon name="send" /></button>
          <button type="button" class="mpk-round" aria-label="Edit pack" onClick={() => openPackForm(plugin, pack, (file) => go({ page: "pack", file, tab }))}><Icon name="pencil" /></button>
          <button type="button" class="mpk-round" aria-label="More" onClick={more}><Icon name="more-vertical" /></button>
        </div>
      </div>
      <header class="mpk-pack-head">
        <h1>{info.name}</h1>
        {info.summary && <p>{info.summary}</p>}
        <dl class="mpk-facts">
          <div><dt>Minecraft</dt><dd class="mpk-mono">{info.minecraft || "Not set"}</dd></div>
          <div><dt>Platform</dt><dd><LoaderTag loader={info.loader} version={info.loaderVersion} /></dd></div>
          <div><dt>Pack version</dt><dd class="mpk-mono">{info.version || "Not set"}{changes.length > 0 && <button type="button" class="mpk-plus" onClick={() => go({ page: "pack", file: pack.file, tab: "versions" })}>+{count(changes.length, "change")}</button>}</dd></div>
          <div><dt>Status</dt><dd>{info.status}</dd></div>
        </dl>
      </header>
      <nav class="mpk-tabs" role="tablist">
        {tabs.map(([id, name, n]) => (
          <button type="button" key={id} role="tab" aria-selected={tab === id} class={cls(tab === id && "is-on")} onClick={() => go({ page: "pack", file: pack.file, tab: id })}>
            {name}<small>{n}</small>
          </button>
        ))}
      </nav>
      {tab === "mods" ? <Mods pack={pack} /> : tab === "configs" ? <Configs pack={pack} /> : <Versions pack={pack} />}
    </div>
  );
}

function Mods({ pack }: { pack: Pack }) {
  const plugin = usePlugin();
  const [words, setWords] = useState("");
  const [filter, setFilter] = useState("all");
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const stop = useRef(false);
  const file = pack.file;
  const { info, mods } = pack;
  const updates = mods.flatMap((mod) => {
    const u = plugin.updateOf(file, mod);
    return u?.state === "update" ? [{ mod, version: u.version }] : [];
  });
  const checked = plugin.updates.has(file) && !progress;
  const missing = mods.filter((m) => plugin.updateOf(file, m)?.state === "missing");
  const online = mods.filter((m) => modrinthId(m.url));

  const check = async () => {
    const found = new Map<string, Update>();
    let n = 0;
    stop.current = false;
    plugin.updates.set(file, found);
    setProgress([0, online.length]);
    const done = await plugin.attempt(async () => {
      await plugin.modrinth.checkAll(online, info.loader, info.minecraft, (mod, update) => {
        found.set(mod.url, update);
        setProgress([++n, online.length]);
      }, () => stop.current);
      return true;
    });
    setProgress(null);
    if (!done) return;
    const all = [...found.values()].filter((u) => u.state === "update").length;
    setFilter(all ? "updates" : "all");
    if (!all && !stop.current) new Notice(online.length === mods.length ? "Everything is up to date" : `The ${count(online.length, "mod")} from Modrinth ${online.length === 1 ? "is" : "are"} up to date`);
  };
  const setVersions = (list: typeof updates) =>
    plugin.attempt(async () => {
      await plugin.library.saveMods(file, (all) => all.map((m) => ({ ...m, version: list.find((u) => u.mod.name === m.name && u.mod.url === m.url)?.version ?? m.version })));
      new Notice(`${count(list.length, "version")} updated on the list`);
    });

  const categories = [...new Set(mods.map((m) => m.category).filter(Boolean))].sort();
  const filters: Record<string, (m: Mod) => boolean> = {
    all: () => true,
    updates: (m) => updates.some((u) => u.mod === m),
    missing: (m) => missing.includes(m),
    off: (m) => m.off,
    client: (m) => m.side === "Client",
    server: (m) => m.side === "Server",
    ...Object.fromEntries(categories.map((c) => [`c:${c}`, (m: Mod) => m.category === c])),
  };
  const names: Record<string, string> = { all: "All", updates: "Updates", missing: `Not for ${info.minecraft || "this version"}`, off: "Off", client: "Client only", server: "Server only" };
  const options = Object.keys(filters).map((value) => ({ value, text: names[value] ?? value.slice(2), count: mods.filter(filters[value]).length })).filter((o) => o.value === "all" || o.count);
  const on = options.some((o) => o.value === filter) ? filter : "all";
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = mods.filter((m) => filters[on](m) && wanted.every((w) => `${m.name} ${m.category} ${m.note} ${m.version}`.toLowerCase().includes(w)));

  if (!mods.length) {
    return <Empty title="No mods on the list" actions={<><Button kind="main" icon="plus" onClick={() => openAddMods(plugin, pack)}>Add mods</Button><Button icon="import" onClick={() => openImport(plugin, file)}>Import from a file</Button></>}>Search Modrinth, paste a list, or read them from a pack or your jar files.</Empty>;
  }
  return (
    <section>
      <div class="mpk-tools">
        <Search value={words} onChange={setWords} placeholder="Search mods" />
        <div class="mpk-row">
          {plugin.settings.modrinth && online.length > 0 && (progress ? <Button icon="x" onClick={() => void (stop.current = true)}>{`${progress[0]} of ${progress[1]}`}</Button> : <Button icon="refresh-cw" disabled={!info.minecraft} onClick={() => void check()}>Check updates</Button>)}
          <Button kind="main" icon="plus" onClick={() => openAddMods(plugin, pack)}>Add mods</Button>
        </div>
      </div>
      {progress && <div class="mpk-progress"><i style={{ width: `${(progress[0] / Math.max(1, progress[1])) * 100}%` }} /></div>}
      {options.length > 1 && <Chips label="Show" value={on} options={options} onChange={setFilter} />}
      {on === "updates" && checked && (
        <div class="mpk-notice">
          <span>This only changes your list. Update the files in your launcher.</span>
          <Button onClick={() => void setVersions(updates)}>Mark all as updated</Button>
        </div>
      )}
      {shown.length ? (
        <ul class="mpk-list">
          {shown.map((m, i) => {
            const update = updates.find((u) => u.mod === m);
            return (
              <li key={`${m.name}${m.url}${i}`} class={cls(m.off && "is-off")}>
                <button type="button" class="mpk-item" onClick={() => openMod(plugin, pack, m)}>
                  <ModIcon name={m.name} />
                  <span class="mpk-item-text">
                    <strong>{m.name}</strong>
                    <small>{[m.off && "Off", m.category, m.side !== "Both" && `${m.side} only`, m.note].filter(Boolean).join(" · ") || host(m.url)}</small>
                  </span>
                  <span class="mpk-item-version mpk-mono">
                    <span>{m.version || "–"}</span>
                    {update && <em>{update.version}</em>}
                  </span>
                </button>
                {update && <button type="button" class="mpk-tick" aria-label={`Mark ${m.name} as updated to ${update.version}`} onClick={() => void setVersions([update])}><Icon name="check" /></button>}
              </li>
            );
          })}
        </ul>
      ) : <Empty title="Nothing found">No mod on this list matches.</Empty>}
    </section>
  );
}

/** Only where a link goes to, for mods that say nothing else. */
const host = (url: string): string => /^https?:\/\/(?:www\.)?([^/]+)/i.exec(url)?.[1] ?? "";

function Configs({ pack }: { pack: Pack }) {
  const plugin = usePlugin();
  const [words, setWords] = useState("");
  if (!pack.configs.length) {
    return <Empty title="No configs yet" actions={<><Button kind="main" icon="plus" onClick={() => openConfigForm(plugin, pack)}>Add a config</Button><Button icon="import" onClick={() => openImport(plugin, pack.file)}>Import from a file</Button></>}>Keep the config files that you changed, so you can copy them back after an update.</Empty>;
  }
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = pack.configs.filter((c) => wanted.every((w) => `${c.path} ${c.mod} ${c.note}`.toLowerCase().includes(w) || (w.length > 2 && c.text.toLowerCase().includes(w))));
  const folders = new Map<string, ConfigNote[]>();
  for (const c of shown) {
    const folder = c.path.split("/").slice(0, -1).join("/") || "Game folder";
    folders.set(folder, [...(folders.get(folder) ?? []), c]);
  }
  return (
    <section>
      <div class="mpk-tools">
        <Search value={words} onChange={setWords} placeholder="Search configs and settings" />
        <div class="mpk-row"><Button kind="main" icon="plus" onClick={() => openConfigForm(plugin, pack)}>Add config</Button></div>
      </div>
      {!shown.length && <Empty title="Nothing found">No config has this in its name or text.</Empty>}
      {[...folders].map(([folder, list]) => (
        <div key={folder} class="mpk-folder">
          <h3><Icon name="folder" />{folder}</h3>
          <ul class="mpk-list">
            {list.map((c) => (
              <li key={c.file}>
                <button type="button" class="mpk-item" onClick={() => openConfig(plugin, pack.file, c.file)}>
                  <span class="mpk-file"><Icon name="file-cog" /></span>
                  <span class="mpk-item-text"><strong>{c.path.split("/").pop()}</strong><small>{[c.mod, c.note].filter(Boolean).join(" · ") || count(c.text.split("\n").length, "line")}</small></span>
                  <Icon name="chevron-right" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function Versions({ pack }: { pack: Pack }) {
  const plugin = usePlugin();
  const changes = plugin.library.changes(pack);
  const newest = pack.snapshots[0];
  return (
    <section>
      <div class="mpk-now">
        <div>
          <h3>{newest ? (changes.length ? `${count(changes.length, "change")} since ${newest.version}` : `Nothing changed since ${newest.version}`) : "No version saved yet"}</h3>
          <p>{newest ? "Save a version when you're done, to keep the list as it is now." : "Save the list as it is now. Later you see here what changed since then."}</p>
        </div>
        <Button kind="main" icon="bookmark-plus" onClick={() => openSaveVersion(plugin, pack)}>Save version</Button>
        {changes.length > 0 && <ChangeList changes={changes.map(describe)} />}
      </div>
      <ol class="mpk-timeline">
        {pack.snapshots.map((s) => <Version key={s.file} pack={pack} s={s} />)}
      </ol>
    </section>
  );
}

const SIGNS: [RegExp, string, string][] = [[/^Added /, "plus", "add"], [/^Removed /, "minus", "remove"], [/^Turned /, "power", "other"], [/^Config /, "file-cog", "other"], [/ → /, "arrow-right", "update"]];
export function ChangeList({ changes }: { changes: string[] }) {
  const [all, setAll] = useState(false);
  const shown = all || changes.length <= 9 ? changes : changes.slice(0, 8);
  return (
    <ul class="mpk-changes">
      {shown.map((c, i) => {
        const [, icon, kind] = SIGNS.find(([r]) => r.test(c)) ?? [null, "dot", "other"];
        return <li key={i} class={`is-${kind}`}><Icon name={icon} /><span>{c}</span></li>;
      })}
      {shown.length < changes.length && <li><button type="button" class="mpk-link" onClick={() => setAll(true)}>{`Show ${changes.length - shown.length} more`}</button></li>}
    </ul>
  );
}

function Version({ pack, s }: { pack: Pack; s: SnapshotNote }) {
  const plugin = usePlugin();
  const [open, setOpen] = useState(false);
  const day = new Date(s.date);
  const more = (e: MouseEvent) => {
    const menu = new Menu();
    menu.addItem((i) => i.setTitle("Open the note").setIcon("file-text").onClick(() => void plugin.openNote(s.file)));
    menu.addItem((i) =>
      i.setTitle("Go back to this version").setIcon("history").onClick(() =>
        confirm(plugin, `Go back to ${s.version}?`, `The mod list, Minecraft version and platform will be as they were in ${s.version}. Configs stay as they are.${plugin.library.changes(pack).length ? " Changes that you haven't saved as a version are lost." : ""}`, "Go back", () => plugin.library.restore(pack.file, s), "main")
      )
    );
    menu.addItem((i) => i.setTitle("Delete").setIcon("trash-2").setWarning(true).onClick(() => confirm(plugin, `Delete version ${s.version}?`, "Its note goes to the trash. The pack stays as it is.", "Delete", () => plugin.library.trash([s.file]))));
    menu.showAtMouseEvent(e);
  };
  return (
    <li>
      <header>
        <strong class="mpk-mono">{s.version}</strong>
        <span>{isNaN(+day) ? s.date : day.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</span>
        <button type="button" class="mpk-more" aria-label={`More for ${s.version}`} onClick={more}><Icon name="more-horizontal" /></button>
      </header>
      {s.note && <p>{s.note}</p>}
      {s.changes.length > 0 && <ChangeList changes={s.changes} />}
      <button type="button" class="mpk-link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide mods" : `Show ${count(s.mods.length, "mod")}`}<span class="mpk-quiet">Minecraft {s.minecraft}, {s.loader} {s.loaderVersion}</span>
      </button>
      {open && <ul class="mpk-old">{s.mods.map((m, i) => <li key={i} class={cls(m.off && "is-off")}><span>{m.name}</span><span class="mpk-mono">{m.version}</span></li>)}</ul>}
    </li>
  );
}
