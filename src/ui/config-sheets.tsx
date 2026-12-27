import { Notice } from "obsidian";
import { useEffect, useState } from "preact/hooks";
import { highlight } from "../highlight";
import { guessMod, readText } from "../import";
import type { ConfigNote, Pack } from "../library";
import type ModpackTracker from "../main";
import type { Config } from "../pack";
import { Actions, Area, Button, confirm, count, Field, SheetHead, Text, usePlugin } from "./kit";

export function openConfig(plugin: ModpackTracker, pack: string, file: string): void {
  plugin.sheet((close) => <ConfigPage pack={pack} file={file} close={close} />, "large");
}
export function openConfigForm(plugin: ModpackTracker, pack: Pack, config?: ConfigNote): void {
  plugin.sheet((close) => <ConfigForm pack={pack} config={config} close={close} />, "large");
}

/** Longer files are shown without colours, to stay quick on phones. */
const COLOURED = 3000;

function ConfigPage({ pack: packFile, file, close }: { pack: string; file: string; close: () => void }) {
  const plugin = usePlugin();
  const [, redraw] = useState(0);
  useEffect(() => plugin.library.subscribe(() => redraw((n) => n + 1)), []);
  const pack = plugin.library.pack(packFile);
  const config = pack?.configs.find((c) => c.file === file);
  if (!pack || !config) return <SheetHead title="This config is gone" />;
  const lines = config.text.split("\n").length;
  const copy = () => plugin.attempt(async () => (await navigator.clipboard.writeText(`${config.text}\n`), new Notice("Config copied")));
  const remove = () => confirm(plugin, `Delete ${config.path.split("/").pop()}?`, "Its note goes to the trash. The file in your game isn't touched.", "Delete", async () => (await plugin.library.trash([file]), close()));
  return (
    <>
      <SheetHead title={config.path.split("/").pop() ?? ""}>{[config.path, config.mod, count(lines, "line")].filter(Boolean).join(" · ")}</SheetHead>
      {config.note && <p class="mpk-notice">{config.note}</p>}
      <pre class="mpk-code" tabIndex={0}>
        <code>{lines > COLOURED ? config.text : highlight(config.path, config.text).map((line, i) => <span key={i} class="mpk-line">{line.map((t, k) => (t.kind ? <span key={k} class={`is-${t.kind}`}>{t.text}</span> : t.text))}{"\n"}</span>)}</code>
      </pre>
      <Actions>
        <Button kind="danger" icon="trash-2" label="Delete this config" onClick={remove} />
        <Button icon="pencil" onClick={() => openConfigForm(plugin, pack, config)}>Edit</Button>
        <Button kind="main" icon="copy" onClick={() => void copy()}>Copy</Button>
      </Actions>
    </>
  );
}

function ConfigForm({ pack, config, close }: { pack: Pack; config?: ConfigNote; close: () => void }) {
  const plugin = usePlugin();
  const [now, set] = useState<Config>(config ?? { path: "config/", mod: "", note: "", text: "" });
  const change = (c: Partial<Config>) => set({ ...now, ...c });
  const path = now.path.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  const taken = pack.configs.some((c) => c.path === path && c.file !== config?.file);
  const ready = !!path && !path.endsWith("/") && !taken;
  const guess = now.mod || guessMod(path, pack.mods);
  const choose = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    input.value = "";
    const read = await Promise.all(files.map(async (f) => ({ name: f.name, text: readText(new Uint8Array(await f.arrayBuffer())) })));
    const good = read.filter((f): f is { name: string; text: string } => f.text !== null);
    if (good.length < read.length) new Notice(`${count(read.length - good.length, "file")} too large or not text`);
    if (good.length === 1) return change({ path: path.endsWith("/") || !path ? `${path}${good[0].name}` : path, text: good[0].text });
    if (!good.length) return;
    // Files that are chosen together all go to the folder that is typed above.
    const folder = path.slice(0, path.lastIndexOf("/") + 1);
    if (await plugin.attempt(async () => (await plugin.library.saveConfigs(pack.file, good.map((f) => ({ path: folder + f.name, text: f.text }))), true))) close();
  };
  const save = async () => {
    if (await plugin.attempt(async () => (await plugin.library.saveConfig(pack.file, { ...now, path, mod: guess, note: now.note.trim() }, config?.file), true))) close();
  };
  return (
    <>
      <SheetHead title={config ? "Edit config" : "Add a config"} />
      <div class="mpk-form">
        {!config && (
          <label class="mpk-drop">
            <input type="file" multiple onChange={(e) => void plugin.attempt(() => choose(e.target as HTMLInputElement))} />
            <strong>Choose files</strong>
            <span>or paste the text below</span>
          </label>
        )}
        <Field label="Where it is in the game folder" hint={taken ? "This pack already has a config with this path." : undefined}><Text mono value={now.path} onChange={(p) => change({ path: p })} placeholder="config/sodium-options.json" /></Field>
        <Field label="Text"><Area mono rows={12} value={now.text} onChange={(text) => change({ text })} /></Field>
        <div class="mpk-columns">
          <Field label="Mod">
            <select class="dropdown mpk-select" value={guess} onChange={(e) => change({ mod: e.currentTarget.value })}>
              <option value="">None</option>
              {guess && !pack.mods.some((m) => m.name === guess) && <option value={guess}>{guess}</option>}
              {pack.mods.map((m, i) => <option key={i} value={m.name}>{m.name}</option>)}
            </select>
          </Field>
          <Field label="Note"><Text value={now.note} onChange={(note) => change({ note })} placeholder="What you changed" /></Field>
        </div>
      </div>
      <Actions>
        <Button onClick={close}>Cancel</Button>
        <Button kind="main" disabled={!ready} onClick={() => void save()}>{config ? "Save" : "Add config"}</Button>
      </Actions>
    </>
  );
}
