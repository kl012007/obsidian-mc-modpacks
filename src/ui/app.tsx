import { useLayoutEffect, useRef } from "preact/hooks";
import { LibraryPage } from "./library-page";
import { PackPage } from "./pack-page";
import { cls, usePlugin, useWidth } from "./kit";

export type PackTab = "mods" | "configs" | "versions";
export type Route = { page: "library" } | { page: "pack"; file: string; tab?: PackTab };

export function Main({ route, go }: { route: Route; go: (r: Route) => void }) {
  const plugin = usePlugin();
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const pack = route.page === "pack" ? plugin.library.pack(route.file) : undefined;
  const place = route.page === "pack" ? route.file : "";
  useLayoutEffect(() => void (ref.current && (ref.current.scrollTop = 0)), [place]);
  return (
    <div ref={ref} class={cls("mpk-scroll", width < 620 && "is-narrow")}>
      {width > 0 && (pack ? <PackPage key={pack.file} pack={pack} tab={(route.page === "pack" && route.tab) || "mods"} go={go} /> : <LibraryPage go={go} gone={route.page === "pack"} />)}
    </div>
  );
}
