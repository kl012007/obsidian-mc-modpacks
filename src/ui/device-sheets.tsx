import { Notice } from "obsidian";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type ModpackTracker from "../main";
import type { Answer, Away, Device, Offer, Peer, Role, SyncState } from "../sync";
import { latestOf, Pack } from "../library";
import { asLoader } from "../pack";
import { Actions, Button, Chips, cls, confirm, count, Empty, Icon, LoaderTag, SheetHead, Switch, usePlugin } from "./kit";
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
  const devices = plugin.sync?.devices ?? [];
  if (devices.some((d) => !d.role && !CLOSED.includes(d.state) && d.state !== "asked")) return { state: "asked", text: "New device" };
  // Friends don't sync, so they have nothing to say here.
  const states = devices.filter((d) => d.role !== "friend").map((d) => d.state);
  const state = (["asked", "review", "failed", "syncing", "synced", "waiting", "off"] as const).find((s) => states.includes(s));
  return state ? { state, text: SHORT[state] } : null;
}

/** What has to be done before any device can be connected. */
function NoLink() {
  const plugin = usePlugin();
  return (
    <div class="mpk-notice">
      <span>
        {plugin.link === "old" ? "LAN Link is too old. Update it to 1.0.0 or newer." : <>This works over Wi-Fi with the plugin <strong>LAN Link</strong>. In BRAT, choose <strong>Add beta plugin</strong> and enter <code>kl012007/obsidian-lan-link</code>, on both devices.</>}
      </span>
    </div>
  );
}

const ICON: Record<Role, string> = { mine: "smartphone", friend: "user-round" };
function connect(plugin: ModpackTracker, role: Role): void {
  plugin.sync.expect(role);
  plugin.openLink();
}

/** Asks whose device it is. Nothing is chosen until someone taps one. */
export function openWhose(plugin: ModpackTracker, device: Peer, expected?: Role, then?: () => void): void {
  plugin.sheet((close) => {
    const choose = (role: Role) => (close(), plugin.sync.setRole(device.id, role), then?.());
    const both: { role: Role; title: string; text: string }[] = [
      { role: "mine", title: "My device", text: "It can keep all packs in sync, once you turn that on. Packs you send arrive complete." },
      { role: "friend", title: "A friend's device", text: "It never syncs and can't see your packs. It only gets what you send, without your own notes." },
    ];
    if (expected === "friend") both.reverse();
    return (
      <>
        <SheetHead title={`Whose device is ${device.name}?`}>You can change this later in Devices.</SheetHead>
        <div class="mpk-form">
          {both.map(({ role, title, text }) => (
            <button type="button" key={role} class={cls("mpk-choice", role === expected && "is-on")} onClick={() => choose(role)}>
              <span class="mpk-file"><Icon name={ICON[role]} /></span>
              <span class="mpk-item-text"><strong>{title}</strong><small>{text}</small></span>
            </button>
          ))}
        </div>
        <Actions><Button onClick={close}>Not now</Button></Actions>
      </>
    );
  }, "small");
}

function DeviceRow({ role, name, text, state, children }: { role?: Role; name: string; text: string; state?: SyncState; children?: ComponentChildren }) {
  return (
    <li class="mpk-device">
      <span class={cls("mpk-file", state && `is-${state}`)}><Icon name={role ? ICON[role] : "circle-help"} /></span>
      <span class="mpk-item-text"><strong>{name}</strong><small>{text}</small></span>
      {children}
    </li>
  );
}

const SYNCS: SyncState[] = ["waiting", "declined", "syncing", "synced", "failed", "review"];

function MyDevice({ d }: { d: Device }) {
  const plugin = usePlugin();
  const on = SYNCS.includes(d.state);
  return (
    <DeviceRow role="mine" name={d.name} state={d.state} text={d.state === "review" ? `Has changes for ${count(d.waiting.length, "pack")}` : SAYS[d.state]}>
      {d.state === "review" && <Button kind="main" onClick={() => openReview(plugin, d.id)}>Look at changes</Button>}
      {d.state === "failed" && <Button icon="refresh-cw" label="Try again" onClick={() => plugin.sync.retry(d.id)} />}
      {!CLOSED.includes(d.state) && <Button kind={d.state === "asked" ? "main" : "plain"} onClick={() => plugin.sync.setSync(d.id, !on)}>{on ? "Stop syncing" : d.state === "asked" ? "Allow" : "Sync all packs"}</Button>}
      <div class="mpk-device-more">
        {on && (
          <>
            <Chips label={`Changes from ${d.name}`} value={d.manual ? "manual" : "automatic"} onChange={(v) => setManual(plugin, d, v === "manual")} options={[{ value: "automatic", text: "Automatic" }, { value: "manual", text: "Manual" }]} />
            <small class="mpk-hint">{d.manual ? "Changes from there wait until you accept them." : "Changes from there are made here right away."}</small>
            {d.skipped > 0 && <button type="button" class="mpk-link" onClick={() => plugin.sync.unskip(d.id)}>{`${count(d.skipped, "pack")} kept as here. Look again`}</button>}
          </>
        )}
        <button type="button" class="mpk-link" onClick={() => toFriend(plugin, d.id, d.name, on)}>This is a friend's device</button>
      </div>
    </DeviceRow>
  );
}
function toFriend(plugin: ModpackTracker, id: string, name: string, syncs: boolean): void {
  const change = () => plugin.sync.setRole(id, "friend");
  if (!syncs) return change();
  confirm(plugin, `Move ${name} to friends?`, "Syncing with it stops. The packs that are there already stay there.", "Move to friends", async () => change(), "main");
}

/** What a friend may do, in a few words. */
function access(plugin: ModpackTracker, id: string): string {
  const { sends, limits } = plugin.sync.person(id);
  return [sends ? "Can send you packs" : "Can't send you packs", `gets yours ${limits.configs ? (limits.notes ? "with configs and notes" : "with configs") : limits.notes ? "with notes" : "without configs"}`].join(", ");
}
function FriendSheet({ id, name, close }: { id: string; name: string; close: () => void }) {
  const plugin = usePlugin();
  useDevices();
  const { sends, limits } = plugin.sync.person(id);
  const packs = plugin.sync.followed(id).map(([pack, key]) => ({ pack, key, name: plugin.library.packs.find((p) => p.id === pack)?.info.name })).filter((p) => p.name);
  return (
    <>
      <SheetHead title={name}>What this friend can do with your modpacks. They never sync, and can't see which packs you have.</SheetHead>
      <div class="mpk-form">
        <Switch on={sends} onChange={(on) => plugin.sync.setAccess(id, { sends: on })} label="Can send me packs" hint="You are asked about each one. Off turns them down without asking." />
        <Switch on={limits.configs} onChange={(configs) => plugin.sync.setAccess(id, { limits: { ...limits, configs } })} label="Gets configs" hint="With each pack or release that you send. Off sends only the mods." />
        <Switch on={limits.notes} onChange={(notes) => plugin.sync.setAccess(id, { limits: { ...limits, notes } })} label="Gets my notes" hint="What you wrote about single mods and configs. Descriptions and release notes are always sent." />
        {packs.length > 0 && (
          <div class="mpk-field">
            <span class="mpk-label">Gets new releases of</span>
            <ul class="mpk-list">
              {packs.map((p) => (
                <li key={p.key + p.pack} class="mpk-device">
                  <span class="mpk-item-text"><strong>{p.name}</strong></span>
                  <Button onClick={() => plugin.sync.unfollow(p.pack, p.key)}>Stop</Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <button type="button" class="mpk-link" onClick={() => (plugin.sync.setRole(id, "mine"), close())}>This is my own device</button>
      </div>
      <Actions><Button kind="main" onClick={close}>Done</Button></Actions>
    </>
  );
}

function Devices({ close }: { close: () => void }) {
  const plugin = usePlugin();
  const devices = useDevices();
  const away = plugin.sync?.away ?? [];
  const fresh = devices.filter((d) => !d.role);
  const synced = (last: number) => `Not connected. ${last ? `Last in sync ${new Date(last).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : "Never synced"}`;
  const open = (id: string, name: string) => plugin.sheet((done) => <FriendSheet id={id} name={name} close={done} />);
  const forget = (a: Away) => confirm(plugin, `Forget ${a.name}?`, "If it connects again, you are asked whose it is. No packs are deleted.", "Forget", async () => plugin.sync.forget(a.id));
  const Part = ({ role, title, text }: { role: Role; title: string; text: string }) => {
    const [here, gone] = [devices.filter((d) => d.role === role), away.filter((a) => a.role === role)];
    return (
      <section class="mpk-field">
        <div class="mpk-part">
          <h3>{title}</h3>
          {plugin.link === "ready" && <Button icon="scan-qr-code" label={role === "mine" ? "Connect my device" : "Connect a friend"} onClick={() => connect(plugin, role)}>Connect</Button>}
        </div>
        <p class="mpk-hint">{text}</p>
        {here.length + gone.length > 0 && (
          <ul class="mpk-list">
            {here.map((d) => role === "mine" ? <MyDevice key={d.id} d={d} /> : (
              <DeviceRow key={d.id} role="friend" name={d.name} text={CLOSED.includes(d.state) ? SAYS[d.state] : access(plugin, d.id)}>
                <Button onClick={() => open(d.id, d.name)}>Access</Button>
              </DeviceRow>
            ))}
            {gone.map((a) => (
              <DeviceRow key={a.id} role={role} name={a.name} text={role === "mine" ? synced(a.last) : `Not connected. ${access(plugin, a.id)}`}>
                {role === "friend" && <Button onClick={() => open(a.id, a.name)}>Access</Button>}
                <Button icon="trash-2" label={`Forget ${a.name}`} onClick={() => forget(a)} />
              </DeviceRow>
            ))}
          </ul>
        )}
      </section>
    );
  };
  return (
    <>
      <SheetHead title="Devices">To connect, tap Connect on both devices, show the code on one and scan it on the other.</SheetHead>
      <div class="mpk-form">
        {plugin.link !== "ready" && <NoLink />}
        {fresh.length > 0 && (
          <section class="mpk-field">
            <div class="mpk-part"><h3>New</h3></div>
            <ul class="mpk-list">
              {fresh.map((d) => (
                <DeviceRow key={d.id} name={d.name} state={d.state} text={CLOSED.includes(d.state) || d.state === "asked" ? SAYS[d.state] : "Say whose it is to use it"}>
                  {!CLOSED.includes(d.state) && <Button kind="main" onClick={() => openWhose(plugin, d)}>Whose is it?</Button>}
                </DeviceRow>
              ))}
            </ul>
          </section>
        )}
        {Part({ role: "mine", title: "My devices", text: "Keep all packs the same on them. Both have to turn it on, and a pack that is deleted on one goes to the trash on the other." })}
        {Part({ role: "friend", title: "Friends", text: "They only get the packs that you send from a pack's page, and never see the others." })}
      </div>
      <Actions><Button kind="main" onClick={close}>Done</Button></Actions>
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

/** Whose device it is, and what of this pack stays here. */
function keeps(plugin: ModpackTracker, d: Device, pack: Pack, release: boolean): string {
  if (!d.role) return "New. You are asked whose it is first";
  if (d.role === "mine") return "My device";
  const { configs, notes } = plugin.sync.person(d.id).limits;
  const without = [
    !configs && pack.configs.length > 0 && "configs",
    !notes && (pack.mods.some((m) => m.note) || pack.configs.some((c) => c.note)) && "your notes",
    !release && pack.snapshots.some((s) => s.archived) && "the archive",
  ].filter(Boolean);
  return `Friend${without.length ? `, without ${without.join(" and ")}` : ""}`;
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
      <SheetHead title={`Send ${info.name}`}>{following ? `The newest release, ${latest.version}, with ${count(latest.mods.length, "mod")} and ${count(latest.files.length, "config")}. What you changed since then isn't sent.` : `It has ${count(pack.mods.length, "mod")}, ${count(pack.configs.length, "config")} and ${count(pack.snapshots.length, "saved version")}.`} The other device is asked first.</SheetHead>
      <div class="mpk-form">
        {latest && <Switch on={follow} onChange={setFollow} label="Offer new releases later" hint="The other device can then update to each release that you publish." />}
        {plugin.link !== "ready" ? <NoLink /> : !devices.length ? (
          <div class="mpk-notice">
            <span>No device is connected for Modpack Tracker. Tap Connect on both devices, show the code on one and scan it on the other.</span>
            <div class="mpk-row">
              <Button onClick={() => connect(plugin, "mine")}>My device</Button>
              <Button kind="main" onClick={() => connect(plugin, "friend")}>A friend</Button>
            </div>
          </div>
        ) : (
          <ul class="mpk-list">
            {devices.map((d) => {
              const now = status[d.id];
              return (
                <li key={d.id} class="mpk-device">
                  <span class="mpk-file"><Icon name={d.role ? ICON[d.role] : "circle-help"} /></span>
                  <span class="mpk-item-text"><strong>{d.name}</strong><small aria-live="polite">{CLOSED.includes(d.state) ? SAYS[d.state] : now || keeps(plugin, d, pack, following)}</small></span>
                  <Button kind="main" icon="send" disabled={CLOSED.includes(d.state) || !!now?.startsWith("Waiting")} onClick={() => (d.role ? void send(d) : openWhose(plugin, d, "friend", () => void send(d)))}>Send</Button>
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
