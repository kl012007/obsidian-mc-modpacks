import { useState } from "preact/hooks";
import type { Pack } from "../library";
import type ModpackTracker from "../main";
import { biomeFor, BIOMES, LOADERS, PackInfo, SIMPLE, STATUSES } from "../pack";
import { compareVersions } from "../versions";
import { Actions, Area, Button, Chips, cls, Field, Group, SheetHead, Terrain, Text, usePlugin } from "./kit";

export function openPackForm(plugin: ModpackTracker, pack?: Pack, done?: (file: string) => void): void {
  plugin.sheet((close) => <PackForm pack={pack} done={(file) => (close(), done ? done(file) : void plugin.open({ page: "pack", file }))} cancel={close} />);
}

function PackForm({ pack, done, cancel }: { pack?: Pack; done: (file: string) => void; cancel: () => void }) {
  const plugin = usePlugin();
  const [info, set] = useState<PackInfo>(pack?.info ?? { name: "", version: "1.0.0", minecraft: "", loader: "Fabric", loaderVersion: "", status: "Building", biome: "Plains", summary: "", ...SIMPLE });
  const [picked, setPicked] = useState(!!pack);
  const [busy, setBusy] = useState(false);
  const change = (c: Partial<PackInfo>) => set({ ...info, ...c });
  const biome = picked ? info.biome : biomeFor(info.name);
  // The versions of the other packs first, then ones that many mods are made for.
  const games = [...new Set([...plugin.library.packs.map((p) => p.info.minecraft).filter(Boolean).sort((a, b) => compareVersions(b, a)).slice(0, 4), "1.21.1", "1.20.1", "1.19.2", "1.12.2"])].slice(0, 6);
  const save = async () => {
    if (!info.name.trim() || busy) return;
    setBusy(true);
    const clean = { ...info, biome, name: info.name.trim(), version: info.version.trim(), minecraft: info.minecraft.trim(), loaderVersion: info.loader === "Vanilla" ? "" : info.loaderVersion.trim(), summary: info.summary.trim() };
    const file = await plugin.attempt(async () => {
      if (!pack) return plugin.library.create(clean, []);
      if (clean.version !== pack.info.version) await plugin.library.keepOld(pack.file);
      return plugin.library.saveInfo(pack.file, clean);
    });
    setBusy(false);
    if (file) done(file);
  };
  return (
    <>
      <SheetHead title={pack ? "Edit pack" : "New pack"} />
      <div class="mpk-form">
        <Field label="Name"><Text value={info.name} onChange={(name) => change({ name })} placeholder="Cozy Valley" focus={!pack} onEnter={() => void save()} /></Field>
        <Group label="Platform">
          <Chips label="Platform" value={info.loader} onChange={(loader) => change({ loader, loaderVersion: loader === info.loader ? info.loaderVersion : "" })} options={LOADERS.map((l) => ({ value: l, text: l, loader: l }))} />
        </Group>
        <div class="mpk-columns">
          <Field label="Minecraft"><Text mono value={info.minecraft} onChange={(minecraft) => change({ minecraft })} placeholder="1.21.1" /></Field>
          {info.loader !== "Vanilla" && <Field label={`${info.loader} version`}><Text mono value={info.loaderVersion} onChange={(loaderVersion) => change({ loaderVersion })} placeholder="Optional" /></Field>}
          <Field label="Pack version"><Text mono value={info.version} onChange={(version) => change({ version })} placeholder="1.0.0" /></Field>
        </div>
        <Chips label="Minecraft versions" value={info.minecraft} onChange={(minecraft) => change({ minecraft })} options={games.map((g) => ({ value: g, text: g }))} />
        <Group label="Status"><Chips label="Status" value={info.status} onChange={(status) => change({ status })} options={STATUSES.map((s) => ({ value: s, text: s }))} /></Group>
        <Group label="Look">
          <div class="mpk-biomes" role="radiogroup" aria-label="Look">
            {BIOMES.map((b) => (
              <button type="button" key={b} role="radio" aria-checked={b === biome} class={cls("mpk-biome", b === biome && "is-on")} onClick={() => (setPicked(true), change({ biome: b }))}>
                <Terrain name={info.name || "New pack"} biome={b} mods={pack?.mods.length ?? 120} height={48} pixel={2} />
                <span>{b}</span>
              </button>
            ))}
          </div>
        </Group>
        <Field label="Description"><Area value={info.summary} onChange={(summary) => change({ summary })} rows={2} placeholder="Optional" /></Field>
      </div>
      <Actions>
        <Button onClick={cancel}>Cancel</Button>
        <Button kind="main" disabled={!info.name.trim() || busy} onClick={() => void save()}>{pack ? "Save" : "Create pack"}</Button>
      </Actions>
    </>
  );
}
