import { Notice } from "obsidian";
import { useEffect, useState } from "preact/hooks";
import type ModpackTracker from "../main";
import type { Answer, Device, Offer, Peer, SyncState } from "../sync";
import { latestOf } from "../library";
import { asLoader } from "../pack";
import { Actions, Button, Chips, confirm, count, Empty, Icon, LoaderTag, SheetHead, Switch, usePlugin } from "./kit";
import { ChangeList } from "./pack-page";

export function openDevices(plugin: ModpackTracker): void {
  plugin.sheet((close) => <Devices close={close} />);
}
export function openShare(plugin: ModpackTracker, file: string): void {
  plugin.sheet((close) => <Share file={file} close={close} />);
}

function useDevices(): Device[] {
  const plugin = usePlugin();
  const [, redraw] = useState(0);
  useEffect(() => plugin.onDevices(() => redraw((n) => n + 1)), []);
  return plugin.sync?.devices ?? [];
}

const SAYS: Record<SyncState, string> = {
  absent: "Modpack Tracker isn't running there, or it can't use this device, or something is too old",
  old: "To sync, update Modpack Tracker there",
  newer: "To sync, update Modpack Tracker on this device",
  declined: "Turned down there",
  review: "Has changes for you",
  off: "Connected",
  asked: "Wants to keep packs in sync",
  waiting: "Turn it on there too",
  syncing: "Syncing…",
  synced: "In sync",
  failed: "Syncing stopped",
};

/** Nothing can be sent there. */
const CLOSED: SyncState[] = ["absent", "old", "newer"];

/** On the button there is only room for a few words. */
const SHORT = { asked: "Sync request", review: "Look at changes", failed: "Sync stopped", syncing: "Syncing…", synced: "In sync", waiting: "Sync waiting", off: "Devices" };
/** For the button that opens the devices: the state that matters most. */
export function syncSummary(plugin: ModpackTracker): { state: SyncState; text: string } | null {
  const states = (plugin.sync?.devices ?? []).map((d) => d.state);
  const state = (["asked", "review", "failed", "syncing", "synced", "waiting", "off"] as const).find((s) => states.includes(s));
  return state ? { state, text: SHORT[state] } : null;
}

/** What to do when nobody is connected. */
function Connect() {
  const plugin = usePlugin();
  if (plugin.link !== "ready") {
    return (
      <div class="mpk-notice">
        <span>
          {plugin.link === "old" ? "LAN Link is too old. Update it to 1.0.0 or newer." : <>This works over Wi-Fi with the plugin <strong>LAN Link</strong>. In BRAT, choose <strong>Add beta plugin</strong> and enter <code>kl012007/obsidian-lan-link</code>, on both devices.</>}
        </span>
      </div>
    );
  }
  return (
    <div class="mpk-notice">
      <span>No device is connected for Modpack Tracker. Tap Connect on both devices, show the code on one and scan it on the other.</span>
      <Button icon="scan-qr-code" onClick={() => plugin.openLink()}>Connect</Button>
    </div>
  );
}

function Devices({ close }: { close: () => void }) {
  const plugin = usePlugin();
  const devices = useDevices();
  const away = plugin.sync?.away ?? [];
  const on = (s: SyncState) => ["waiting", "declined", "syncing", "synced", "failed", "review"].includes(s);
  return (
    <>
      <SheetHead title="Devices">Keep all your packs the same on two devices, or send a single one from its page.</SheetHead>
      <div class="mpk-form">
        {!devices.length && <Connect />}
        {devices.length > 0 && (
          <ul class="mpk-list">
            {devices.map((d) => (
              <li key={d.id} class="mpk-device">
                <span class={`mpk-file is-${d.state}`}><Icon name="smartphone" /></span>
                <span class="mpk-item-text"><strong>{d.name}</strong><small>{d.state === "review" ? `Has changes for ${count(d.waiting.length, "pack")}` : SAYS[d.state]}</small></span>
                {d.state === "review" && <Button kind="main" onClick={() => openReview(plugin, d.id)}>Look at changes</Button>}
                {d.state === "failed" && <Button icon="refresh-cw" label="Try again" onClick={() => plugin.sync.retry(d.id)} />}
                {!CLOSED.includes(d.state) && <Button kind={d.state === "asked" ? "main" : "plain"} onClick={() => plugin.sync.setSync(d.id, !on(d.state))}>{on(d.state) ? "Stop syncing" : d.state === "asked" ? "Allow" : "Sync all packs"}</Button>}
                {on(d.state) && (
                  <div class="mpk-device-more">
                    <Chips label={`Changes from ${d.name}`} value={d.manual ? "manual" : "automatic"} onChange={(v) => setManual(plugin, d, v === "manual")} options={[{ value: "automatic", text: "Automatic" }, { value: "manual", text: "Manual" }]} />
                    <small class="mpk-hint">{d.manual ? "Changes from there wait until you accept them." : "Changes from there are made here right away."}</small>
                    {d.skipped > 0 && <button type="button" class="mpk-link" onClick={() => plugin.sync.unskip(d.id)}>{`${count(d.skipped, "pack")} kept as here. Look again`}</button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {devices.length > 0 && <p class="mpk-hint">Syncing starts once both devices have turned it on. Both then have all packs of the other. A pack that is deleted on one goes to the trash on the other too. If you both change the same thing, the later change wins. Automatic or manual only counts for this device, and the other one has its own choice.</p>}
        {away.length > 0 && (
          <div class="mpk-field">
            <span class="mpk-label">Not connected now</span>
            <ul class="mpk-list">
              {away.map((a) => (
                <li key={a.key} class="mpk-device">
                  <span class="mpk-file"><Icon name="smartphone" /></span>
                  <span class="mpk-item-text"><strong>{a.name}</strong><small>{a.last ? `Last in sync ${new Date(a.last).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : "Never synced"}</small></span>
                  <Button onClick={() => plugin.sync.forget(a.key)}>Forget</Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <Actions>
        {devices.length > 0 && <Button icon="scan-qr-code" onClick={() => plugin.openLink()}>Connect another</Button>}
        <Button kind="main" onClick={close}>Done</Button>
      </Actions>
    </>
  );
}

/** Automatic also makes the changes that were held back or turned down, so it asks first if there are any. */
function setManual(plugin: ModpackTracker, d: Device, on: boolean): void {
  const n = d.waiting.length + d.skipped;
  if (on || !n) return plugin.sync.setManual(d.id, on);
  confirm(plugin, "Make all changes now?", `${count(n, "pack")} ${n === 1 ? "is" : "are"} different on ${d.name}. Automatic makes those changes here right away, also where you kept yours. Packs that were deleted there go to the trash here.`, "Turn on automatic", async () => plugin.sync.setManual(d.id, false), "main");
}

function openReview(plugin: ModpackTracker, peer: string): void {
  plugin.sheet((close) => <Review peer={peer} close={close} />);
}

/** The changes from one device that wait to be accepted. */
function Review({ peer, close }: { peer: string; close: () => void }) {
  const plugin = usePlugin();
  const device = useDevices().find((d) => d.id === peer);
  const [busy, setBusy] = useState(false);
  const ids = device?.waiting ?? [];
  const accept = async (packs: string[]) => {
    setBusy(true);
    await plugin.sync.accept(peer, packs);
    setBusy(false);
  };
  const says = { new: "New pack", gone: "Deleted there. Accepting puts it in the trash here too.", changed: "" };
  return (
    <>
      <SheetHead title={device ? `Changes from ${device.name}` : "This device is gone"}>{ids.length ? "Nothing changes here until you accept it. If you keep yours, the other device keeps its own too." : undefined}</SheetHead>
      <div class="mpk-form">
        {device && !ids.length && <Empty title="Nothing to look at">You have looked at all changes.</Empty>}
        {ids.map((id) => {
          const p = plugin.library.preview(id, plugin.sync.waiting(peer, id));
          return (
            <article key={id} class="mpk-review">
              <h3>{p.name}</h3>
              {says[p.state] && <p class="mpk-hint">{says[p.state]}</p>}
              {p.changes.length > 0 && <ChangeList changes={p.changes} />}
              <div class="mpk-row">
                <Button disabled={busy} onClick={() => plugin.sync.skip(peer, id)}>{p.state === "new" ? "Not now" : "Keep mine"}</Button>
                <Button disabled={busy} kind={p.state === "gone" ? "danger" : "main"} onClick={() => void accept([id])}>{p.state === "gone" ? "Delete here too" : "Accept"}</Button>
              </div>
            </article>
          );
        })}
      </div>
      <Actions>
        <Button onClick={close}>Close</Button>
        {ids.length > 1 && <Button kind="main" disabled={busy} onClick={() => void accept(ids)}>Accept all</Button>}
      </Actions>
    </>
  );
}

function Share({ file, close }: { file: string; close: () => void }) {
  const plugin = usePlugin();
  const devices = useDevices();
  const [status, setStatus] = useState<Record<string, string>>({});
  const [follow, setFollow] = useState(false);
  const pack = plugin.library.pack(file);
  if (!pack) return <SheetHead title="This pack is gone" />;
  const { info } = pack;
  const latest = latestOf(pack);
  const following = follow && !!latest;
  const send = async (d: Device) => {
    const say = (text: string) => setStatus((all) => ({ ...all, [d.id]: text }));
    say(`Waiting for ${d.name} to accept…`);
    const result = await plugin.attempt(async () => {
      const full = await plugin.library.bundle(file);
      const bundle = following ? plugin.library.releaseBundle(full.id) : full;
      if (!bundle) throw new Error("This pack has no release to send.");
      const now = following ? { ...latest, configs: latest.files } : { ...info, mods: pack.mods, configs: pack.configs };
      const versions = Object.keys(bundle.units).filter((k) => k.startsWith("v:")).length;
      return plugin.sync.share(d.id, { id: bundle.id, name: info.name, minecraft: now.minecraft, loader: now.loader, version: now.version, mods: now.mods.length, configs: now.configs.length, versions, follow: following }, bundle);
    });
    say(result === "sent" ? "Sent" : result === "no" ? `${d.name} said no` : "It didn't arrive. Try again.");
    if (result === "sent") new Notice(`${info.name} was sent to ${d.name}`);
  };
  return (
    <>
      <SheetHead title={`Send ${info.name}`}>{following ? `The newest release, ${latest.version}, with ${count(latest.mods.length, "mod")} and ${count(latest.files.length, "config")}. What you changed since then isn't sent.` : `With ${count(pack.mods.length, "mod")}, ${count(pack.configs.length, "config")} and ${count(pack.snapshots.length, "saved version")}.`} The other device is asked first.</SheetHead>
      <div class="mpk-form">
        {latest && <Switch on={follow} onChange={setFollow} label="Offer new releases later" hint="The other device can then update to each release that you publish." />}
        {!devices.length ? <Connect /> : (
          <ul class="mpk-list">
            {devices.map((d) => {
              const now = status[d.id];
              return (
                <li key={d.id} class="mpk-device">
                  <span class="mpk-file"><Icon name="smartphone" /></span>
                  <span class="mpk-item-text"><strong>{d.name}</strong><small aria-live="polite">{CLOSED.includes(d.state) ? SAYS[d.state] : now || "Connected"}</small></span>
                  <Button kind="main" icon="send" disabled={CLOSED.includes(d.state) || !!now?.startsWith("Waiting")} onClick={() => void send(d)}>Send</Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <Actions><Button onClick={close}>Close</Button></Actions>
    </>
  );
}

/** Asks whether to take a pack. Closing the window means no. */
export function askOffer(plugin: ModpackTracker, offer: Offer, from: Peer): Promise<Answer> {
  return new Promise((answer) => {
    const mine = plugin.library.has(offer.id);
    plugin.sheet(
      (close) => {
        const say = (a: Answer) => (answer(a), close());
        return (
          <>
            <SheetHead title={`${from.name} sends you a pack`} />
            <div class="mpk-form">
              <div class="mpk-offer">
                <strong>{offer.name}</strong>
                <span class="mpk-tags"><LoaderTag loader={asLoader(offer.loader)} />{offer.minecraft && <span class="mpk-tag"><Icon name="box" /><span class="mpk-mono">{offer.minecraft}</span></span>}{offer.version && <span class="mpk-tag">Pack version <span class="mpk-mono">{offer.version}</span></span>}</span>
                <span>{count(offer.mods, "mod")}, {count(offer.configs, "config")}, {count(offer.versions, offer.follow ? "release" : "saved version")}</span>
              </div>
              {offer.follow && <p class="mpk-hint">{from.name} can also tell this device about new releases. You choose each time whether to update.</p>}
              {mine && offer.follow && mine.info.originId === offer.id ? <p class="mpk-hint">You already have this pack as {mine.info.name}. Updating brings it to this release and keeps what you changed yourself.</p> : mine && <p class="mpk-hint">You already have this pack as {mine.info.name}. Updating replaces its mods, platform and versions with theirs. Configs that differ go to the trash, and ones that only you have stay.</p>}
            </div>
            <Actions>
              <Button onClick={() => say("no")}>No, thanks</Button>
              {mine && <Button onClick={() => say("new")}>Keep both</Button>}
              <Button kind="main" onClick={() => say(mine ? "update" : "new")}>{mine ? "Update mine" : "Accept"}</Button>
            </Actions>
          </>
        );
      },
      "normal",
      () => answer("no")
    );
  });
}
