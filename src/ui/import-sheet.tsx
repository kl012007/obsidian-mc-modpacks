import { useState } from "preact/hooks";
import { compare, describe, mergeMods } from "../changes";
import { Found, readFiles } from "../import";
import { stateOf } from "../library";
import type ModpackTracker from "../main";
import { modrinthId } from "../modrinth";
import { biomeFor, checksum, Loader, LOADERS, PackInfo, SIMPLE } from "../pack";
import { Actions, Button, Chips, count, Field, Group, Icon, LoaderTag, Search, SheetHead, Switch, Text, usePlugin } from "./kit";
import { ChangeList } from "./pack-page";

/** Into a new pack, or into the one that is given. */
export function openImport(plugin: ModpackTracker, into?: string, done?: (file: string) => void): void {
  plugin.sheet((close) => <Import into={into} close={close} done={(file) => (close(), done ? done(file) : void plugin.open({ page: "pack", file }))} />);
}

/** With more configs than this, people choose which ones they want. Each one becomes a note. */
const MANY = 40;

function Import({ into, close, done }: { into?: string; close: () => void; done: (file: string) => void }) {
  const plugin = usePlugin();
  const pack = into ? plugin.library.pack(into) : undefined;
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [loader, setLoader] = useState<Loader>("Fabric");
  const [minecraft, setMinecraft] = useState("");
  const [removeMissing, setRemoveMissing] = useState(true);
  const [configs, setConfigs] = useState<Set<string>>(new Set());

  const choose = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    input.value = "";
    if (!files.length) return;
    setError("");
    setBusy("Reading…");
    // Lets the window draw first, because reading a large zip takes a moment.
    await new Promise((next) => window.setTimeout(next, 30));
    try {
      const result = readFiles(await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
      if (plugin.settings.modrinth && result.mods.some((m) => modrinthId(m.url))) {
        setBusy("Getting names from Modrinth…");
        try {
          result.mods = await plugin.modrinth.fill(result.mods);
        } catch (e) {
          result.problems.push(`${(e as Error).message} The names are from the file names for now.`);
        }
      }
      setName(result.name);
      setLoader(result.loader || pack?.info.loader || "Fabric");
      setMinecraft(result.minecraft || pack?.info.minecraft || "");
      setRemoveMissing(result.kind !== "Mod files");
      const known = new Set(pack?.configs.map((c) => c.path));
      setConfigs(new Set(result.configs.filter((c) => result.configs.length <= MANY || known.has(c.path)).map((c) => c.path)));
      setFound(result);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy("");
  };

  if (!found) {
    return (
      <>
        <SheetHead title={pack ? `Update ${pack.info.name}` : "Import a pack"} />
        <label class="mpk-drop is-large">
          {/* No list of file types: phones don't know .mrpack, and would show these files in grey. */}
          <input type="file" multiple disabled={!!busy} onChange={(e) => void choose(e.target as HTMLInputElement)} />
          <Icon name={busy ? "loader" : "package-open"} />
          <strong>{busy || "Choose a file"}</strong>
          <span>Modrinth <code>.mrpack</code>, CurseForge <code>.zip</code>, Prism or MultiMC instance <code>.zip</code>, or your mods as <code>.jar</code> files</span>
        </label>
        {error && <p class="mpk-notice is-bad"><Icon name="triangle-alert" />{error}</p>}
        <Actions><Button onClick={close}>Cancel</Button></Actions>
      </>
    );
  }

  const chosen = found.configs.filter((c) => configs.has(c.path));
  const hasGame = found.kind !== "Mod files";
  const info: PackInfo = pack
    ? { ...pack.info, ...(hasGame ? { version: found.version || pack.info.version, minecraft: found.minecraft || pack.info.minecraft, loader: found.loader || pack.info.loader, loaderVersion: found.loaderVersion } : {}) }
    : { name: name.trim(), version: found.version || "1.0.0", minecraft: minecraft.trim(), loader, loaderVersion: loader === found.loader ? found.loaderVersion : "", status: "Playing", biome: biomeFor(name.trim()), summary: found.summary, ...SIMPLE };
  const merged = pack && mergeMods(pack.mods, found.mods, removeMissing);
  const sums = new Map(pack?.configs.map((c) => [c.path, c.sum]));
  for (const c of chosen) sums.set(c.path, checksum(c.text));
  const changes = pack && merged ? compare(stateOf(pack), { ...info, mods: merged, configs: [...sums].map(([path, sum]) => ({ path, sum })) }).map(describe) : [];
  if (pack && info.version !== pack.info.version) changes.unshift(`Pack version ${pack.info.version || "?"} → ${info.version}`);

  const save = async () => {
    setBusy("Saving…");
    const file = await plugin.attempt(async () => {
      if (!pack) return plugin.library.create(info, found.mods, chosen);
      await plugin.library.keepOld(pack.file);
      await plugin.library.saveMods(pack.file, (mods) => mergeMods(mods, found.mods, removeMissing));
      if (hasGame) await plugin.library.saveInfo(pack.file, info);
      await plugin.library.saveConfigs(pack.file, chosen);
      return pack.file;
    });
    setBusy("");
    if (file) done(file);
  };

  return (
    <>
      <SheetHead title={pack ? `Update ${pack.info.name}` : "Import a pack"}>{`${found.kind} with ${count(found.mods.length, "mod")} and ${count(found.configs.length, "config")}`}</SheetHead>
      <div class="mpk-form">
        {found.problems.map((p, i) => <p key={i} class="mpk-notice"><Icon name="info" />{p}</p>)}
        {!pack && (
          <>
            <Field label="Name"><Text value={name} onChange={setName} placeholder="Name of the pack" focus={!name} /></Field>
            {hasGame ? <p class="mpk-tags"><LoaderTag loader={loader} version={found.loaderVersion} /><span class="mpk-tag"><Icon name="box" /><span class="mpk-mono">{minecraft}</span></span>{found.version && <span class="mpk-tag">Pack version <span class="mpk-mono">{found.version}</span></span>}</p> : (
              <>
                <Group label="Platform"><Chips label="Platform" value={loader} onChange={setLoader} options={LOADERS.map((l) => ({ value: l, text: l, loader: l }))} /></Group>
                <Field label="Minecraft" hint="Jar files don't say this reliably, so check it."><Text mono value={minecraft} onChange={setMinecraft} placeholder="1.21.1" /></Field>
              </>
            )}
          </>
        )}
        {pack && found.mods.length > 0 && <Switch on={removeMissing} onChange={setRemoveMissing} label="Remove mods that aren't in the file" />}
        {pack && (changes.length ? <ChangeList key={String(removeMissing)} changes={changes} /> : <p class="mpk-hint">Nothing is different from the list that you have.</p>)}
        {found.configs.length > 0 && <PickConfigs all={found.configs.map((c) => c.path)} chosen={configs} onChange={setConfigs} />}
      </div>
      <Actions>
        <Button onClick={close}>Cancel</Button>
        <Button kind="main" disabled={!!busy || (pack ? !changes.length : !name.trim())} onClick={() => void save()}>{busy || (pack ? "Update pack" : "Import pack")}</Button>
      </Actions>
    </>
  );
}

function PickConfigs({ all, chosen, onChange }: { all: string[]; chosen: Set<string>; onChange: (s: Set<string>) => void }) {
  const [words, setWords] = useState("");
  const shown = all.filter((p) => p.toLowerCase().includes(words.toLowerCase().trim()));
  const every = shown.length > 0 && shown.every((p) => chosen.has(p));
  const toggle = (paths: string[], on: boolean) => {
    const next = new Set(chosen);
    for (const p of paths) on ? next.add(p) : next.delete(p);
    onChange(next);
  };
  return (
    <Group label={`Configs to keep, ${chosen.size} of ${all.length}`}>
      {all.length > 8 && <Search value={words} onChange={setWords} placeholder="Search configs" />}
      <div class="mpk-picks">
        {shown.length > 1 && <label class="is-all"><input type="checkbox" checked={every} onChange={() => toggle(shown, !every)} />{words ? "All of these" : "All"}</label>}
        {shown.slice(0, 200).map((p) => <label key={p}><input type="checkbox" checked={chosen.has(p)} onChange={(e) => toggle([p], e.currentTarget.checked)} /><span class="mpk-mono">{p}</span></label>)}
        {shown.length > 200 && <p class="mpk-hint">{`${shown.length - 200} more. Search to see them.`}</p>}
      </div>
      <span class="mpk-hint">Each config becomes a note. The ones that you changed are usually enough.</span>
    </Group>
  );
}
