import { Menu } from "obsidian";
import { useState } from "preact/hooks";
import type { Pack } from "../library";
import { Loader, LOADERS } from "../pack";
import { LOOKS } from "../terrain";
import { compareVersions } from "../versions";
import type { Route } from "./app";
import { openDevices, syncSummary } from "./device-sheets";
import { openImport } from "./import-sheet";
import { Button, Chips, count, Empty, Icon, LoaderTag, Search, Terrain, usePlugin } from "./kit";
import { openPackForm } from "./pack-form";

type Sort = "changed" | "name" | "minecraft" | "mods";
/** Kept while Obsidian is open, so that going back to the list shows the same one. */
const last = { words: "", loader: "all" as Loader | "all", minecraft: "", sort: "changed" as Sort };

export function LibraryPage({ go, gone }: { go: (r: Route) => void; gone: boolean }) {
  const plugin = usePlugin();
  const { packs } = plugin.library;
  const [filter, set] = useState(last);
  const change = (c: Partial<typeof last>) => set(Object.assign(last, c) && { ...last });
  const create = () => openPackForm(plugin, undefined, (file) => go({ page: "pack", file }));
  const bring = () => openImport(plugin, undefined, (file) => go({ page: "pack", file }));

  if (!packs.length) {
    return (
      <div class="mpk-page is-first">
        <Terrain name="Modpack Tracker" biome="Plains" mods={250} height={168} pixel={4} />
        <Empty title="No modpacks yet" actions={<><Button kind="main" icon="import" onClick={bring}>Import a pack</Button><Button icon="plus" onClick={create}>Start from nothing</Button><DevicesButton /></>}>
          Import a <code>.mrpack</code>, a CurseForge zip, a Prism or MultiMC instance, or the jars from your mods folder. Mods, versions and configs are read from it.
        </Empty>
      </div>
    );
  }

  const loaders = LOADERS.filter((l) => packs.some((p) => p.info.loader === l));
  const games = [...new Set(packs.map((p) => p.info.minecraft).filter(Boolean))].sort((a, b) => compareVersions(b, a));
  const loader = filter.loader !== "all" && loaders.includes(filter.loader) ? filter.loader : "all";
  const minecraft = games.includes(filter.minecraft) ? filter.minecraft : "";
  const words = filter.words.toLowerCase().split(/\s+/).filter(Boolean);
  // A mod's name finds the packs that have it.
  const withMod = (p: Pack) => words.length > 0 && p.mods.filter((m) => words.every((w) => m.name.toLowerCase().includes(w)));
  const shown = packs
    .filter((p) => (loader === "all" || p.info.loader === loader) && (!minecraft || p.info.minecraft === minecraft))
    .map((p) => ({ pack: p, own: words.every((w) => `${p.info.name} ${p.info.summary} ${p.info.minecraft} ${p.info.loader} ${p.info.status}`.toLowerCase().includes(w)), mods: withMod(p) || [] }))
    .filter((x) => x.own || x.mods.length);
  shown.sort(({ pack: a }, { pack: b }) =>
    filter.sort === "name" ? a.info.name.localeCompare(b.info.name) : filter.sort === "minecraft" ? compareVersions(b.info.minecraft, a.info.minecraft) : filter.sort === "mods" ? b.mods.length - a.mods.length : b.changed - a.changed
  );
  const add = (e: MouseEvent) => {
    const menu = new Menu();
    menu.addItem((i) => i.setTitle("Import a pack").setIcon("import").onClick(bring));
    menu.addItem((i) => i.setTitle("Start from nothing").setIcon("plus").onClick(create));
    menu.showAtMouseEvent(e);
  };

  return (
    <div class="mpk-page">
      <header class="mpk-top">
        <h1>Modpacks</h1>
        <div class="mpk-row">
          <DevicesButton />
          <span class="mpk-row mpk-wide-only">
            <Button icon="import" onClick={bring}>Import</Button>
            <Button kind="main" icon="plus" onClick={create}>New pack</Button>
          </span>
        </div>
      </header>
      {gone && <p class="mpk-notice"><Icon name="info" />This pack was moved or deleted.</p>}
      <div class="mpk-tools">
        <Search value={filter.words} onChange={(v) => change({ words: v })} placeholder="Search packs and mods" />
        <div class="mpk-row">
          {games.length > 1 && (
            <select class="dropdown mpk-select" aria-label="Minecraft version" value={minecraft} onChange={(e) => change({ minecraft: e.currentTarget.value })}>
              <option value="">All versions</option>
              {games.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          )}
          <select class="dropdown mpk-select" aria-label="Sort by" value={filter.sort} onChange={(e) => change({ sort: e.currentTarget.value as Sort })}>
            <option value="changed">Last changed</option>
            <option value="name">Name</option>
            <option value="minecraft">Newest Minecraft</option>
            <option value="mods">Most mods</option>
          </select>
        </div>
      </div>
      {loaders.length > 1 && (
        <Chips label="Loader" value={loader} onChange={(v) => change({ loader: v })}
          options={[{ value: "all" as Loader | "all", text: "All", count: packs.length }, ...loaders.map((l) => ({ value: l, text: l, loader: l, count: packs.filter((p) => p.info.loader === l).length }))]} />
      )}
      {shown.length ? (
        <div class="mpk-cards">{shown.map(({ pack, own, mods }) => <Card key={pack.file} pack={pack} found={own ? [] : mods.map((m) => m.name)} open={() => go({ page: "pack", file: pack.file })} />)}</div>
      ) : (
        <Empty title="Nothing found" actions={<Button onClick={() => change({ words: "", loader: "all", minecraft: "" })}>Show all packs</Button>}>No pack or mod matches this search.</Empty>
      )}
      <button type="button" class="mpk-fab" aria-label="Add a modpack" onClick={add}><Icon name="plus" /></button>
    </div>
  );
}

function DevicesButton() {
  const plugin = usePlugin();
  const now = syncSummary(plugin);
  return (
    <button type="button" class="mpk-button is-plain mpk-devices" data-state={now?.state} onClick={() => openDevices(plugin)}>
      <Icon name="smartphone" />
      <span>{now?.text ?? "Devices"}</span>
    </button>
  );
}

function Card({ pack, found, open }: { pack: Pack; found: string[]; open: () => void }) {
  const plugin = usePlugin();
  const { info } = pack;
  const changes = plugin.library.changes(pack).length;
  const release = plugin.newRelease(pack);
  return (
    <button type="button" class="mpk-card" style={{ "--tint": LOOKS[info.biome].tint }} data-status={info.status} onClick={open}>
      <Terrain name={info.name} biome={info.biome} mods={pack.mods.length} height={96} />
      <span class="mpk-card-text">
        <span class="mpk-card-name">
          <strong>{info.name}</strong>
          {info.version && <span class="mpk-mono">{info.version}</span>}
        </span>
        <span class="mpk-tags">
          <LoaderTag loader={info.loader} />
          {info.minecraft && <span class="mpk-tag"><Icon name="box" /><span class="mpk-mono">{info.minecraft}</span></span>}
          {info.status !== "Playing" && <span class="mpk-tag is-quiet">{info.status}</span>}
        </span>
        <span class="mpk-card-foot">
          {found.length ? <span>Has {found.slice(0, 2).join(", ")}{found.length > 2 && ` and ${found.length - 2} more`}</span> : (
            <>
              <span>{count(pack.mods.length, "mod")}</span>
              <span>{count(pack.configs.length, "config")}</span>
              {release ? <span class="is-tinted">{release.version} is out</span> : changes > 0 && <span class="is-tinted">{count(changes, "change")}</span>}
            </>
          )}
        </span>
      </span>
    </button>
  );
}
