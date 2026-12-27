import { extension } from "./pack";

export type Token = { text: string; kind?: "comment" | "section" | "key" | "string" | "value" };

/** Colours for config files. Only looks at single lines, which is enough to read them. */
export function highlight(path: string, text: string): Token[][] {
  const type = extension(path);
  const hash = !/^(json|json5|jsonc|js|zs|snbt|mcmeta|xml)$/.test(type);
  const slashes = /^(json5|jsonc|json|js|zs)$/.test(type);
  return text.split("\n").map((line) => {
    if (hash && /^\s*[#;!]/.test(line)) return [{ text: line, kind: "comment" }];
    if (slashes && /^\s*(\/\/|\/\*|\*)/.test(line)) return [{ text: line, kind: "comment" }];
    if (hash && /^\s*\[.*\]\s*$/.test(line)) return [{ text: line, kind: "section" }];
    const out: Token[] = [];
    let rest = line;
    const key = /^(\s*(?:-\s+)?)("(?:[^"\\]|\\.)*"|'[^']*'|[^\s"'=:#{}[\],][^=:#{}"',]*?)(\s*[:=])/.exec(line);
    if (key) {
      out.push({ text: key[1] }, { text: key[2], kind: "key" }, { text: key[3] });
      rest = line.slice(key[0].length);
    }
    const parts = /("(?:[^"\\]|\\.)*"(?=\s*:))|("(?:[^"\\]|\\.)*"|'[^']*')|(\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?(?:e[+-]?\d+)?(?![\w.]))|(\s#.*$|\s\/\/.*$)/gi;
    let at = 0;
    for (const m of rest.matchAll(parts)) {
      if (m[4] && !(m[4].trim()[0] === "#" ? hash : slashes)) continue;
      if (m.index > at) out.push({ text: rest.slice(at, m.index) });
      out.push({ text: m[0], kind: m[1] ? "key" : m[2] ? "string" : m[3] ? "value" : "comment" });
      at = m.index + m[0].length;
    }
    if (at < rest.length) out.push({ text: rest.slice(at) });
    return out;
  });
}
