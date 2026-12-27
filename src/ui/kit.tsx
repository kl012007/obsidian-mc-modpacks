import { setIcon } from "obsidian";
import { ComponentChildren, createContext, RefObject } from "preact";
import { useContext, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type ModpackTracker from "../main";
import type { Biome, Loader } from "../pack";
import { drawTerrain, modPixels } from "../terrain";

export const Context = createContext<ModpackTracker>(null as unknown as ModpackTracker);
export const usePlugin = (): ModpackTracker => useContext(Context);
export const cls = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

export function dayOf(date: string): string {
  const day = new Date(date);
  return isNaN(+day) ? date : day.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function Icon({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    ref.current.replaceChildren();
    setIcon(ref.current, name);
  }, [name]);
  return <span ref={ref} class="mpk-icon" aria-hidden="true" />;
}

type ButtonProps = { onClick: (e: MouseEvent) => void; children?: ComponentChildren; icon?: string; kind?: "main" | "plain" | "danger" | "ghost"; disabled?: boolean; label?: string };
export function Button({ onClick, children, icon, kind = "plain", disabled, label }: ButtonProps) {
  return (
    <button type="button" class={cls("mpk-button", `is-${kind}`, !children && "is-icon")} onClick={onClick} disabled={disabled} aria-label={label}>
      {icon && <Icon name={icon} />}
      {children && <span>{children}</span>}
    </button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ComponentChildren; children: ComponentChildren }) {
  return (
    <label class="mpk-field">
      <span class="mpk-label">{label}</span>
      {children}
      {hint && <span class="mpk-hint">{hint}</span>}
    </label>
  );
}
/** Like a field, for more than one thing to tap. */
export const Group = ({ label, children }: { label: string; children: ComponentChildren }) => (
  <div class="mpk-field" role="group" aria-label={label}>
    <span class="mpk-label">{label}</span>
    {children}
  </div>
);

type TextProps = { value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean; focus?: boolean; label?: string; kind?: "url" | "decimal"; onEnter?: () => void };
export function Text({ value, onChange, placeholder, mono, focus, label, kind, onEnter }: TextProps) {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => void (focus && ref.current?.focus()), []);
  return (
    <input ref={ref} type="text" class={cls("mpk-input", mono && "is-mono")} value={value} placeholder={placeholder} aria-label={label} inputMode={kind} autocomplete="off" autocapitalize={mono || kind ? "off" : undefined} spellcheck={false}
      onInput={(e) => onChange(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && !e.isComposing && onEnter?.()} />
  );
}
export function Area({ value, onChange, placeholder, mono, rows = 3, label }: { value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean; rows?: number; label?: string }) {
  return <textarea class={cls("mpk-input", mono && "is-mono")} rows={rows} value={value} placeholder={placeholder} aria-label={label} spellcheck={!mono} autocapitalize={mono ? "off" : undefined} wrap={mono ? "off" : undefined} onInput={(e) => onChange(e.currentTarget.value)} />;
}

export function Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div class="mpk-search">
      <Icon name="search" />
      <Text value={value} onChange={onChange} placeholder={placeholder} label={placeholder} />
      {value && <button type="button" class="mpk-clear" aria-label="Clear the search" onClick={() => onChange("")}><Icon name="x" /></button>}
    </div>
  );
}

export function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; text: string; count?: number; loader?: Loader }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div class="mpk-chips" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={o.value} role="radio" aria-checked={o.value === value} class={cls("mpk-chip", o.value === value && "is-on")} data-loader={o.loader} onClick={() => onChange(o.value)}>
          {o.loader && <i class="mpk-dot" />}
          {o.text}
          {o.count !== undefined && <small>{o.count}</small>}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, label, hint }: { on: boolean; onChange: (on: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" class="mpk-switch" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <i class={cls(on && "is-on")} />
    </button>
  );
}

export const LoaderTag = ({ loader, version }: { loader: Loader; version?: string }) => (
  <span class="mpk-tag" data-loader={loader}><i class="mpk-dot" />{loader}{version && <span class="mpk-mono">{version}</span>}</span>
);

export function Empty({ title, children, actions }: { title: string; children: ComponentChildren; actions?: ComponentChildren }) {
  return (
    <div class="mpk-empty">
      <strong>{title}</strong>
      <p>{children}</p>
      {actions && <div class="mpk-row">{actions}</div>}
    </div>
  );
}

export function useWidth(ref: RefObject<HTMLDivElement | null>): number {
  const [width, set] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    set(el.clientWidth);
    const watch = new ResizeObserver(() => set(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return width;
}

/** The pack's landscape. `pixel` is the size of one drawn pixel on the screen. */
export function Terrain({ name, biome, mods, height, pixel = 3 }: { name: string; biome: Biome; mods: number; height: number; pixel?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = useWidth(box);
  const dark = document.body.classList.contains("theme-dark");
  useLayoutEffect(() => {
    const c = canvas.current;
    const paint = c?.getContext("2d");
    if (!c || !paint || !width) return;
    c.width = Math.ceil(width / pixel);
    c.height = Math.ceil(height / pixel);
    drawTerrain(paint, c.width, c.height, name, biome, dark, mods);
  }, [name, biome, mods, width, height, pixel, dark]);
  return (
    <div class="mpk-terrain" ref={box} style={{ height: `${height}px` }} aria-hidden="true">
      <canvas ref={canvas} style={{ width: `${Math.ceil(width / pixel) * pixel}px`, height: `${Math.ceil(height / pixel) * pixel}px` }} />
    </div>
  );
}

export function ModIcon({ name }: { name: string }) {
  const { hue, path } = useMemo(() => {
    const { hue, pixels } = modPixels(name);
    const path = (kind: number) => pixels.map((p, i) => (p === kind ? `M${i % 8} ${Math.floor(i / 8)}h1v1h-1z` : "")).join("");
    return { hue, path: [path(1), path(2)] };
  }, [name]);
  return (
    <svg class="mpk-mod-icon" viewBox="-1.5 -1.5 11 11" shape-rendering="crispEdges" aria-hidden="true" style={{ "--h": hue }}>
      <path d={path[0]} />
      <path d={path[1]} />
    </svg>
  );
}

export function SheetHead({ title, children }: { title: string; children?: ComponentChildren }) {
  return (
    <header class="mpk-sheet-head">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </header>
  );
}

/** Bold, code and links in a line of a note. */
function Line({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>)]+)/).map((part, i) => {
        if (i % 2 === 0) return part;
        if (part[0] === "`") return <code key={i}>{part.slice(1, -1)}</code>;
        if (part[0] === "*") return <strong key={i}>{part.slice(2, -2)}</strong>;
        const link = /^\[([^\]]+)\]\((.+)\)$/.exec(part);
        return <a key={i} href={link ? link[2] : part} target="_blank" rel="noopener">{link ? link[1] : part}</a>;
      })}
    </>
  );
}
/** Release notes with simple Markdown. Not Obsidian's own, because that would also run the code of other plugins, and this can come from someone else. */
export function Notes({ text }: { text: string }) {
  const out: ComponentChildren[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const gather = (is: RegExp) => {
      const from = i;
      while (i + 1 < lines.length && is.test(lines[i + 1])) i++;
      return lines.slice(from, i + 1);
    };
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      const end = lines.findIndex((l, n) => n > i && l.trim().startsWith(fence));
      out.push(<pre key={i}>{lines.slice(i + 1, end < 0 ? undefined : end).join("\n")}</pre>);
      i = end < 0 ? lines.length : end;
    } else if (/^#{1,6}\s/.test(line)) out.push(<h4 key={i}><Line text={line.replace(/^#+\s+/, "").replace(/\s+#+$/, "")} /></h4>);
    else if (/^\s*[-*+]\s/.test(line)) out.push(<ul key={i}>{gather(/^\s*[-*+]\s/).map((l, n) => <li key={n}><Line text={l.replace(/^\s*[-*+]\s+/, "")} /></li>)}</ul>);
    else if (/^\s*\d+[.)]\s/.test(line)) out.push(<ol key={i}>{gather(/^\s*\d+[.)]\s/).map((l, n) => <li key={n}><Line text={l.replace(/^\s*\d+[.)]\s+/, "")} /></li>)}</ol>);
    else if (line.trim()) out.push(<p key={i}><Line text={gather(/^(?!\s*([-*+]|\d+[.)])\s|#{1,6}\s| {0,3}(`{3,}|~{3,}))\s*\S/).join("\n")} /></p>);
  }
  return <div class="mpk-notes">{out}</div>;
}

/** Buttons at the bottom of a window. They stay in sight while the rest scrolls. */
export const Actions = ({ children }: { children: ComponentChildren }) => <footer class="mpk-actions">{children}</footer>;

export function confirm(plugin: ModpackTracker, title: string, text: string, action: string, run: () => Promise<unknown>, kind: "main" | "danger" = "danger"): void {
  plugin.sheet(
    (close) => (
      <>
        <SheetHead title={title}>{text}</SheetHead>
        <Actions>
          <Button onClick={close}>Cancel</Button>
          <Button kind={kind} onClick={() => (close(), void plugin.attempt(run))}>{action}</Button>
        </Actions>
      </>
    ),
    "small"
  );
}
