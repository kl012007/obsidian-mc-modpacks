import { useState } from "preact/hooks";
import { describe } from "../changes";
import type { Pack } from "../library";
import type ModpackTracker from "../main";
import { bump } from "../versions";
import { Actions, Area, Button, Chips, count, Field, SheetHead, Text, usePlugin } from "./kit";
import { ChangeList } from "./pack-page";

export function openSaveVersion(plugin: ModpackTracker, pack: Pack): void {
  plugin.sheet((close) => <SaveVersion pack={pack} close={close} />);
}

function SaveVersion({ pack, close }: { pack: Pack; close: () => void }) {
  const plugin = usePlugin();
  const now = pack.info.version || "1.0.0";
  const taken = (v: string) => pack.snapshots.some((s) => s.version === v);
  const options = [...(taken(now) ? [] : [now]), bump(now, "patch"), bump(now, "minor"), bump(now, "major")];
  const [version, setVersion] = useState(options[0]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const changes = plugin.library.changes(pack).map(describe);
  const wrong = !version.trim() || taken(version.trim());
  const save = async () => {
    setBusy(true);
    const done = await plugin.attempt(async () => (await plugin.library.saveVersion(pack.file, version.trim(), note.trim()), true));
    setBusy(false);
    if (done) close();
  };
  return (
    <>
      <SheetHead title="Save version">{`Keeps the list of ${count(pack.mods.length, "mod")} and which configs changed.`}</SheetHead>
      <div class="mpk-form">
        <Field label="Version" hint={taken(version.trim()) ? `${version.trim()} is already saved. Choose another number.` : undefined}><Text mono value={version} onChange={setVersion} /></Field>
        <Chips label="Next versions" value={version} onChange={setVersion} options={options.map((o) => ({ value: o, text: o }))} />
        <Field label="What's new"><Area value={note} onChange={setNote} placeholder="Optional" /></Field>
        {changes.length > 0 && <ChangeList changes={changes} />}
      </div>
      <Actions>
        <Button onClick={close}>Cancel</Button>
        <Button kind="main" disabled={wrong || busy} onClick={() => void save()}>Save version</Button>
      </Actions>
    </>
  );
}
