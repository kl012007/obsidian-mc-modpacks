import { useEffect, useState } from "preact/hooks";
import { describe } from "../changes";
import type { Pack } from "../library";
import type ModpackTracker from "../main";
import type { PackInfo } from "../pack";
import { bump } from "../versions";
import { Actions, Area, Button, Chips, count, Field, Icon, SheetHead, Switch, Text, usePlugin } from "./kit";
import { ChangeList } from "./pack-page";

export function openSaveVersion(plugin: ModpackTracker, pack: Pack): void {
  plugin.sheet((close) => <SaveVersion pack={pack} close={close} />);
}

function SaveVersion({ pack, close }: { pack: Pack; close: () => void }) {
  const plugin = usePlugin();
  const now = pack.info.version || "1.0.0";
  const { releases, autoArchive } = pack.info;
  const taken = (v: string) => pack.snapshots.some((s) => s.version === v);
  const options = [...(taken(now) ? [] : [now]), bump(now, "patch"), bump(now, "minor"), bump(now, "major")];
  const [version, setVersion] = useState(options[0]);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const changes = plugin.library.changes(pack).map(describe);
  const wrong = !version.trim() || taken(version.trim());
  const save = async () => {
    setBusy(true);
    const done = await plugin.attempt(async () => (await plugin.library.saveVersion(pack.file, version.trim(), note.trim(), title.trim()), true));
    if (done && releases && pack.id) plugin.sync.announce(pack.id);
    setBusy(false);
    if (done) close();
  };
  return (
    <>
      {releases ? <SheetHead title="New release">{`Keeps ${count(pack.mods.length, "mod")} and ${count(pack.configs.length, "config")} as they are now.${autoArchive && pack.snapshots.some((s) => !s.archived) ? " Older releases go to the archive." : ""}`}</SheetHead>
        : <SheetHead title="Save version">{`Keeps the list of ${count(pack.mods.length, "mod")} and which configs changed.`}</SheetHead>}
      <div class="mpk-form">
        <Field label="Version" hint={taken(version.trim()) ? `${version.trim()} is already saved. Choose another number.` : undefined}><Text mono value={version} onChange={setVersion} /></Field>
        <Chips label="Next versions" value={version} onChange={setVersion} options={options.map((o) => ({ value: o, text: o }))} />
        {releases && <Field label="Title"><Text value={title} onChange={setTitle} placeholder="Optional, such as Winter update" /></Field>}
        <Field label="What's new" hint={releases ? "Headings, lists, links, **bold** and `code` work here." : undefined}><Area value={note} onChange={setNote} rows={releases ? 5 : 3} placeholder="Optional" /></Field>
        {changes.length > 0 && <ChangeList changes={changes} />}
      </div>
      <Actions>
        <Button onClick={close}>Cancel</Button>
        <Button kind="main" disabled={wrong || busy} onClick={() => void save()}>{releases ? "Publish release" : "Save version"}</Button>
      </Actions>
    </>
  );
}

export function openReleaseSettings(plugin: ModpackTracker, file: string): void {
  plugin.sheet((close) => <ReleaseSettings file={file} close={close} />);
}

function ReleaseSettings({ file, close }: { file: string; close: () => void }) {
  const plugin = usePlugin();
  const [, redraw] = useState(0);
  useEffect(() => plugin.library.subscribe(() => redraw((n) => n + 1)), []);
  useEffect(() => plugin.onDevices(() => redraw((n) => n + 1)), []);
  const pack = plugin.library.pack(file);
  if (!pack) return <SheetHead title="This pack is gone" />;
  const { info } = pack;
  const change = (c: Partial<PackInfo>) => void plugin.attempt(() => plugin.library.saveInfo(file, { ...info, ...c }));
  const followers = Object.entries((pack.id && plugin.sync?.memory.followers[pack.id]) || {});
  return (
    <>
      <SheetHead title="Releases">{`For ${info.name}. Other packs have their own settings.`}</SheetHead>
      <div class="mpk-form">
        <Switch on={info.releases} onChange={(releases) => change({ releases })} label="Use releases" hint="Each version gets a title, notes and its own copy of the configs, and others can get your new releases. Turning this off deletes nothing." />
        {info.releases && <Switch on={info.autoArchive} onChange={(autoArchive) => change({ autoArchive })} label="Save and archive old versions automatically" hint="Before an update, a new version number or going back replaces something unsaved, it is saved. Older releases move to the archive when a new one comes." />}
        {info.releases && info.originId && (
          <div class="mpk-notice">
            <span>Gets new releases from {info.origin || "another device"}.</span>
            <Button onClick={() => change({ origin: "", originId: "", originVersion: "" })}>Stop</Button>
          </div>
        )}
        {info.releases && followers.length > 0 && (
          <div class="mpk-field">
            <span class="mpk-label">Can get your releases</span>
            <ul class="mpk-list">
              {followers.map(([key, name]) => (
                <li key={key} class="mpk-device">
                  <span class="mpk-file"><Icon name="smartphone" /></span>
                  <span class="mpk-item-text"><strong>{name}</strong></span>
                  <Button onClick={() => plugin.sync.unfollow(pack.id, key)}>Stop</Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <Actions><Button kind="main" onClick={close}>Done</Button></Actions>
    </>
  );
}
