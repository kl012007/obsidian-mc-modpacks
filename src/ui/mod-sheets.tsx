import { Notice } from "obsidian";
import { useEffect, useRef, useState } from "preact/hooks";
import { findMod } from "../changes";
import { readList } from "../import";
import type { Pack } from "../library";
import type ModpackTracker from "../main";
import type { Hit } from "../modrinth";
import { CATEGORIES, Mod, newMod, SIDES } from "../pack";
import { Actions, Area, Button, Chips, cls, count, Field, Group, Icon, LoaderTag, ModIcon, Search, SheetHead, Switch, Text, usePlugin } from "./kit";

export function openMod(plugin: ModpackTracker, pack: Pack, mod?: Mod): void {
  plugin.sheet((close) => <ModForm pack={pack} mod={mod} close={close} />);
}
export function openAddMods(plugin: ModpackTracker, pack: Pack): void {
  plugin.sheet((close) => <AddMods file={pack.file} close={close} />);
}

const same = (a: Mod, b: Mod) => a.name === b.name && a.url === b.url && a.version === b.version;

function ModForm({ pack, mod, close }: { pack: Pack; mod?: Mod; close: () => void }) {
  const plugin = usePlugin();
  const [now, set] = useState(mod ?? newMod({ name: "" }));
  const change = (c: Partial<Mod>) => set({ ...now, ...c });
  const categories = [...new Set([...pack.mods.map((m) => m.category).filter(Boolean), ...CATEGORIES])];
  const save = async (next: Mod | null) => {
    const done = await plugin.attempt(async () => {
      await plugin.library.saveMods(pack.file, (all) => {
        const at = mod ? all.findIndex((m) => same(m, mod)) : -1;
        if (at < 0) return next ? [...all, next] : all;
        return next ? all.map((m, i) => (i === at ? next : m)) : all.filter((_, i) => i !== at);
      });
      return true;
    });
    if (done) close();
  };
  const ready = !!now.name.trim();
  const submit = () => ready && void save({ ...now, name: now.name.trim(), version: now.version.trim(), url: now.url.trim(), category: now.category.trim(), note: now.note.trim() });
  return (
    <>
      <SheetHead title={mod ? mod.name : "New mod"} />
      <div class="mpk-form">
        <div class="mpk-columns">
          <Field label="Name"><Text value={now.name} onChange={(name) => change({ name })} focus={!mod} onEnter={submit} /></Field>
          <Field label="Version"><Text mono value={now.version} onChange={(version) => change({ version })} onEnter={submit} placeholder="Optional" /></Field>
        </div>
        <Switch on={!now.off} onChange={(on) => change({ off: !on })} label="In use" hint="Switch it off to keep it on the list without using it." />
        <Group label="Needed on"><Chips label="Needed on" value={now.side} onChange={(side) => change({ side })} options={SIDES.map((s) => ({ value: s, text: s }))} /></Group>
        <Field label="Category"><Text value={now.category} onChange={(category) => change({ category })} placeholder="Optional" /></Field>
        <Chips label="Categories" value={now.category} onChange={(c) => change({ category: c === now.category ? "" : c })} options={categories.map((c) => ({ value: c, text: c }))} />
        <Field label="Link">
          <span class="mpk-with-button">
            <Text kind="url" value={now.url} onChange={(url) => change({ url })} placeholder="https://modrinth.com/mod/…" />
            {/^https?:\/\//i.test(now.url) && <Button icon="external-link" label="Open the link" onClick={() => window.open(now.url)} />}
          </span>
        </Field>
        <Field label="Note"><Area value={now.note} onChange={(note) => change({ note })} rows={2} placeholder="Why it's in, what it breaks, …" /></Field>
      </div>
      <Actions>
        {mod && <Button kind="danger" icon="trash-2" label={`Remove ${mod.name}`} onClick={() => void save(null)} />}
        <Button onClick={close}>Cancel</Button>
        <Button kind="main" disabled={!ready} onClick={submit}>{mod ? "Save" : "Add mod"}</Button>
      </Actions>
    </>
  );
}

function AddMods({ file, close }: { file: string; close: () => void }) {
  const plugin = usePlugin();
  const [, redraw] = useState(0);
  useEffect(() => plugin.library.subscribe(() => redraw((n) => n + 1)), []);
  const [way, setWay] = useState<"search" | "list">(plugin.settings.modrinth ? "search" : "list");
  const pack = plugin.library.pack(file);
  if (!pack) return <SheetHead title="This pack is gone" />;
  return (
    <>
      <SheetHead title="Add mods" />
      {plugin.settings.modrinth && <Chips label="How" value={way} onChange={setWay} options={[{ value: "search", text: "Search Modrinth" }, { value: "list", text: "Type or paste" }]} />}
      {way === "search" ? <SearchMods pack={pack} close={close} /> : <PasteMods pack={pack} close={close} />}
    </>
  );
}

function HitIcon({ hit }: { hit: Hit }) {
  const [failed, setFailed] = useState(false);
  return hit.icon && !failed ? <img class="mpk-mod-icon" src={hit.icon} alt="" loading="lazy" onError={() => setFailed(true)} /> : <ModIcon name={hit.title} />;
}

const short = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

function SearchMods({ pack, close }: { pack: Pack; close: () => void }) {
  const plugin = usePlugin();
  const { info, mods } = pack;
  const [words, setWords] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const asked = useRef(0);
  useEffect(() => {
    const mine = ++asked.current;
    const wait = window.setTimeout(async () => {
      try {
        const found = await plugin.modrinth.search(words.trim(), info.loader, info.minecraft);
        if (mine === asked.current) (setHits(found), setError(""));
      } catch (e) {
        if (mine === asked.current) setError((e as Error).message);
      }
    }, words ? 350 : 0);
    return () => window.clearTimeout(wait);
  }, [words]);
  const linkOf = (h: Hit) => ({ name: h.title, url: `https://modrinth.com/mod/${h.slug}` });
  const add = (hit: Hit) =>
    plugin.attempt(async () => {
      setBusy(hit.id);
      try {
        const { mod, needs } = await plugin.modrinth.pick(hit, info.loader, info.minecraft);
        let fresh: Mod[] = [];
        await plugin.library.saveMods(pack.file, (all) => {
          fresh = [mod, ...needs].filter((m) => findMod(all, m) < 0);
          return [...all, ...fresh];
        });
        const also = fresh.filter((m) => m !== mod).map((m) => m.name);
        new Notice(`Added ${mod.name}${also.length ? `, and ${also.join(", ")} because it needs ${also.length === 1 ? "it" : "them"}` : ""}`);
      } finally {
        setBusy("");
      }
    });
  return (
    <>
      <Search value={words} onChange={setWords} placeholder="Search Modrinth" />
      <p class="mpk-hint">Only mods for <LoaderTag loader={info.loader} /> {info.minecraft && <span class="mpk-mono">{info.minecraft}</span>}. The newest version is noted, with the mods that it needs.</p>
      {error ? <p class="mpk-notice is-bad"><Icon name="wifi-off" />{error}</p> : (
        <ul class="mpk-list mpk-hits" aria-busy={!hits}>
          {!hits && Array.from({ length: 5 }, (_, i) => <li key={i} class="mpk-ghost" />)}
          {hits?.map((h) => {
            const has = findMod(mods, linkOf(h)) >= 0;
            return (
              <li key={h.id}>
                <button type="button" class={cls("mpk-item", has && "is-done")} disabled={has || !!busy} aria-label={has ? `${h.title}, already on the list` : `Add ${h.title}`} onClick={() => void add(h)}>
                  <HitIcon hit={h} />
                  <span class="mpk-item-text"><strong>{h.title}</strong><small>{h.description}</small></span>
                  <span class="mpk-quiet mpk-wide-only">{short.format(h.downloads)}</span>
                  <span class="mpk-add"><Icon name={has ? "check" : busy === h.id ? "loader" : "plus"} /></span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {hits && !hits.length && !error && <p class="mpk-hint">Nothing found. Under Type or paste you can add any mod by its name.</p>}
      <Actions><Button kind="main" onClick={close}>Done</Button></Actions>
    </>
  );
}

function PasteMods({ pack, close }: { pack: Pack; close: () => void }) {
  const plugin = usePlugin();
  const [list, setList] = useState("");
  const found = readList(list, pack.info.minecraft);
  const fresh = found.filter((m) => findMod(pack.mods, m) < 0);
  const newer = found.filter((m) => {
    const at = findMod(pack.mods, m);
    return at >= 0 && m.version && m.version !== pack.mods[at].version;
  });
  const save = async () => {
    const done = await plugin.attempt(async () => {
      await plugin.library.saveMods(pack.file, (all) => {
        const out = [...all];
        for (const m of found) {
          const at = findMod(out, m);
          if (at < 0) out.push(m);
          else out[at] = { ...out[at], version: m.version || out[at].version, url: out[at].url || m.url };
        }
        return out;
      });
      return true;
    });
    if (done) close();
  };
  return (
    <>
      <div class="mpk-form">
        <Field label="One mod in each line" hint="Names, links or the names of jar files. A version after the name is read too."><Area mono rows={8} value={list} onChange={setList} placeholder={"Sodium 0.6.5\nlithium-fabric-0.14.3+mc1.21.1.jar\nhttps://modrinth.com/mod/iris"} /></Field>
        {found.length > 0 && (
          <ul class="mpk-list is-preview">
            {found.map((m, i) => <li key={i}><span class="mpk-item"><ModIcon name={m.name} /><span class="mpk-item-text"><strong>{m.name}</strong><small>{fresh.includes(m) ? "" : newer.includes(m) ? "New version" : "Already on the list"}</small></span><span class="mpk-mono">{m.version || "–"}</span></span></li>)}
          </ul>
        )}
      </div>
      <Actions>
        <Button onClick={() => (close(), openMod(plugin, pack))}>Fill in a form</Button>
        <Button kind="main" disabled={!fresh.length && !newer.length} onClick={() => void save()}>{fresh.length || !newer.length ? `Add ${fresh.length ? count(fresh.length, "mod") : "mods"}` : `Update ${count(newer.length, "mod")}`}</Button>
      </Actions>
    </>
  );
}
