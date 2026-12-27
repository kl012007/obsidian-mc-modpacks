import { Notice } from "obsidian";
import { useEffect, useState } from "preact/hooks";
import type ModpackTracker from "../main";
import type { Answer, Device, Offer, Peer, SyncState } from "../sync";
import { asLoader } from "../pack";
import { Actions, Button, count, Icon, LoaderTag, SheetHead, usePlugin } from "./kit";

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
  absent: "Modpack Tracker isn't running there",
  off: "Connected",
  asked: "Wants to keep packs in sync",
  waiting: "Turn it on there too",
  syncing: "Syncing…",
  synced: "In sync",
  failed: "Syncing stopped",
};

/** On the button there is only room for a few words. */
const SHORT = { asked: "Sync request", failed: "Sync stopped", syncing: "Syncing…", synced: "In sync", waiting: "Sync waiting", off: "Devices" };
/** For the button that opens the devices: the state that matters most. */
export function syncSummary(plugin: ModpackTracker): { state: SyncState; text: string } | null {
  const states = (plugin.sync?.devices ?? []).map((d) => d.state);
  const state = (["asked", "failed", "syncing", "synced", "waiting", "off"] as const).find((s) => states.includes(s));
  return state ? { state, text: SHORT[state] } : null;
}

/** What to do when nobody is connected. */
function Connect() {
  const plugin = usePlugin();
  if (plugin.link !== "ready") {
    return (
      <div class="mpk-notice">
        <span>
          {plugin.link === "old" ? "LAN Link is too old. Update it to 0.4.0 or newer." : <>This works over Wi-Fi with the plugin <strong>LAN Link</strong>. In BRAT, choose <strong>Add beta plugin</strong> and enter <code>kl012007/obsidian-lan-link</code>, on both devices.</>}
        </span>
      </div>
    );
  }
  return (
    <div class="mpk-notice">
      <span>No device is connected. Open LAN Link on both devices and scan the code.</span>
      <Button icon="scan-qr-code" onClick={() => plugin.openLink()}>Connect</Button>
    </div>
  );
}

function Devices({ close }: { close: () => void }) {
  const plugin = usePlugin();
  const devices = useDevices();
  const away = plugin.sync?.away ?? [];
  const on = (s: SyncState) => ["waiting", "syncing", "synced", "failed"].includes(s);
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
                <span class="mpk-item-text"><strong>{d.name}</strong><small>{SAYS[d.state]}</small></span>
                {d.state === "failed" && <Button icon="refresh-cw" label="Try again" onClick={() => plugin.sync.retry(d.id)} />}
                {d.state !== "absent" && <Button kind={d.state === "asked" ? "main" : "plain"} onClick={() => plugin.sync.setSync(d.id, !on(d.state))}>{on(d.state) ? "Stop syncing" : d.state === "asked" ? "Allow" : "Sync all packs"}</Button>}
              </li>
            ))}
          </ul>
        )}
        {devices.length > 0 && <p class="mpk-hint">Syncing starts once both devices have turned it on. Both then have all packs of the other. A pack that is deleted on one goes to the trash on the other too. If you both change the same thing, the later change wins.</p>}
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

function Share({ file, close }: { file: string; close: () => void }) {
  const plugin = usePlugin();
  const devices = useDevices();
  const [status, setStatus] = useState<Record<string, string>>({});
  const pack = plugin.library.pack(file);
  if (!pack) return <SheetHead title="This pack is gone" />;
  const { info } = pack;
  const send = async (d: Device) => {
    const say = (text: string) => setStatus((all) => ({ ...all, [d.id]: text }));
    say(`Waiting for ${d.name} to accept…`);
    const result = await plugin.attempt(async () => {
      const bundle = await plugin.library.bundle(file);
      return plugin.sync.share(d.id, { id: bundle.id, name: info.name, minecraft: info.minecraft, loader: info.loader, version: info.version, mods: pack.mods.length, configs: pack.configs.length, versions: pack.snapshots.length }, bundle);
    });
    say(result === "sent" ? "Sent" : result === "no" ? `${d.name} said no` : "It didn't arrive. Try again.");
    if (result === "sent") new Notice(`${info.name} was sent to ${d.name}`);
  };
  return (
    <>
      <SheetHead title={`Send ${info.name}`}>{`With ${count(pack.mods.length, "mod")}, ${count(pack.configs.length, "config")} and ${count(pack.snapshots.length, "saved version")}. The other device is asked first.`}</SheetHead>
      <div class="mpk-form">
        {!devices.length ? <Connect /> : (
          <ul class="mpk-list">
            {devices.map((d) => {
              const now = status[d.id];
              return (
                <li key={d.id} class="mpk-device">
                  <span class="mpk-file"><Icon name="smartphone" /></span>
                  <span class="mpk-item-text"><strong>{d.name}</strong><small aria-live="polite">{d.state === "absent" ? SAYS.absent : now || "Connected"}</small></span>
                  <Button kind="main" icon="send" disabled={d.state === "absent" || !!now?.startsWith("Waiting")} onClick={() => void send(d)}>Send</Button>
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
                <span>{count(offer.mods, "mod")}, {count(offer.configs, "config")}, {count(offer.versions, "saved version")}</span>
              </div>
              {mine && <p class="mpk-hint">You already have this pack as {mine.info.name}. Updating replaces its mods, platform and versions with theirs. Configs that differ go to the trash, and ones that only you have stay.</p>}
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
