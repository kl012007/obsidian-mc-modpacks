import { Notice, Platform } from "obsidian";
import { useEffect, useRef, useState } from "preact/hooks";
import { lacking, writePack } from "../export";
import type ModpackTracker from "../main";
import type { Resolved } from "../modrinth";
import { Actions, Button, count, SheetHead, Switch, usePlugin } from "./kit";

export function openExport(plugin: ModpackTracker, file: string): void {
  plugin.sheet((close) => <Export file={file} close={close} />);
}

function Export({ file, close }: { file: string; close: () => void }) {
  const plugin = usePlugin();
  const pack = plugin.library.pack(file);
  const [found, setFound] = useState<Resolved[] | null>(null);
  const [done, setDone] = useState(0);
  const [error, setError] = useState("");
  const [others, setOthers] = useState(true);
  const [saved, setSaved] = useState("");
  const gone = useRef(false);
  const problem = !pack ? "This pack is gone." : lacking(pack.info) || (plugin.settings.modrinth ? "" : "Turn on “Use Modrinth” in the settings first. The files of the mods are looked up there.");

  const look = async () => {
    if (!pack || problem) return;
    setError("");
    setDone(0);
    try {
      const all = await plugin.modrinth.resolveAll(pack.mods, pack.info.loader, pack.info.minecraft, () => !gone.current && setDone((n) => n + 1), () => gone.current);
      if (!gone.current) setFound(all);
    } catch (e) {
      if (!gone.current) setError((e as Error).message);
    }
  };
  useEffect(() => {
    void look();
    return () => void (gone.current = true);
  }, []);

  if (!pack || problem || error) {
    return (
      <>
        <SheetHead title="Export as .mrpack" />
        <div class="mpk-notice"><span>{problem || error}</span></div>
        <Actions>
          <Button onClick={close}>Close</Button>
          {error && <Button kind="main" onClick={() => void look()}>Try again</Button>}
        </Actions>
      </>
    );
  }
  if (!found) {
    return (
      <>
        <SheetHead title="Export as .mrpack" />
        <p class="mpk-quiet">{`Looking up the files on Modrinth: ${done} of ${pack.mods.length}`}</p>
        <div class="mpk-progress"><i style={{ width: `${(done / Math.max(1, pack.mods.length)) * 100}%` }} /></div>
      </>
    );
  }
  const other = found.filter((r) => r.state === "other");
  const none = found.filter((r) => r.state === "none");
  const taken = found.filter((r) => r.state === "same" || (others && r.state === "other"));
  const save = () =>
    plugin.attempt(async () => {
      const out = writePack(pack.info, taken, pack.configs);
      const path = await plugin.library.saveFile(file, out.name, out.data);
      if (out.skipped.length) new Notice(`${count(out.skipped.length, "config")} left out, because ${out.skipped.length === 1 ? "its path leads" : "their paths lead"} out of the game folder: ${out.skipped.join(", ")}`, 10_000);
      setSaved(path);
    });

  if (saved) {
    const app = plugin.app as typeof plugin.app & { showInFolder?(path: string): void };
    return (
      <>
        <SheetHead title="Exported" />
        <p>Saved in your vault as <strong>{saved}</strong>. Import it in the Modrinth app, Prism Launcher or another launcher that reads <code>.mrpack</code> files.</p>
        <Actions>
          {Platform.isDesktopApp && app.showInFolder && <Button icon="folder-open" onClick={() => app.showInFolder?.(saved)}>Show in folder</Button>}
          <Button kind="main" onClick={close}>Done</Button>
        </Actions>
      </>
    );
  }
  return (
    <>
      <SheetHead title="Export as .mrpack" />
      <p>{`${taken.length} of ${count(pack.mods.length, "mod")} and ${count(pack.configs.length, "config")} go into the file.`}</p>
      {other.length > 0 && (
        <>
          <Switch on={others} onChange={setOthers} label={`Use the newest version for ${count(other.length, "mod")}`} hint="Modrinth doesn't have the version on your list. Without this, they are left out." />
          <ul class="mpk-old">{other.map((r, i) => <li key={i}><span>{r.mod.name}</span><span class="mpk-mono">{`${r.mod.version || "no version"} → ${r.state === "other" ? r.version : ""}`}</span></li>)}</ul>
        </>
      )}
      {none.length > 0 && (
        <>
          <div class="mpk-notice"><span>{`${count(none.length, "mod")} can't go in, because ${none.length === 1 ? "it isn't" : "they aren't"} on Modrinth for this pack. Add ${none.length === 1 ? "it" : "them"} in your launcher afterwards.`}</span></div>
          <ul class="mpk-old">{none.map((r, i) => <li key={i}><span>{r.mod.name}</span><span class="mpk-mono">{r.mod.version}</span></li>)}</ul>
        </>
      )}
      <Actions>
        <Button onClick={close}>Cancel</Button>
        <Button kind="main" icon="package-check" disabled={!taken.length && !pack.configs.length} onClick={() => void save()}>Export</Button>
      </Actions>
    </>
  );
}
