/** Mod and pack versions. Mods write them in many ways: `mc1.21.1-0.6.5-fabric`, `0.6.5+mc1.21.1`, `v3.2`. */

const LOADER_WORD = "neoforge|fabric|forge|quilt";
const GAME = String.raw`\d+\.\d+(?:\.(?:\d+|x))?`;

/** Only the mod's own version, without the loader and Minecraft's version. Stays as it is when nothing would be left. */
export function cleanVersion(version: string, minecraft = ""): string {
  let v = version.trim();
  v = v.replace(new RegExp(String.raw`(^|[-+_. ])(?:mc|minecraft)[-_]?${GAME}(?=$|[-+_ ])`, "gi"), "$1");
  v = v.replace(new RegExp(`(^|[-+_. ])(?:${LOADER_WORD})(?=$|[-+_. ])`, "gi"), "$1");
  if (minecraft) {
    // Files for 1.21.1 often only say 1.21.
    const game = [minecraft, minecraft.split(".").slice(0, 2).join(".")].map((g) => g.replace(/\./g, "\\.")).join("|");
    const without = v.replace(new RegExp(`(^|[-+_ ])(?:${game})(?=$|[-+_ ])`, "g"), "$1");
    if (/\d/.test(without)) v = without;
  }
  v = v.replace(/([-+_. ])[-+_. ]+/g, "$1").replace(/^[-+_. ]+|[-+_. ]+$/g, "").replace(/^v(?=\d)/i, "");
  return /\d/.test(v) ? v : version.trim();
}

/** Below 0 when a is older than b. Numbers count as numbers, and `1.0-beta` comes before `1.0`. */
export function compareVersions(a: string, b: string): number {
  const split = (v: string) => v.toLowerCase().replace(/^v(?=\d)/, "").match(/\d+|[a-z]+/g) ?? [];
  const x = split(a);
  const y = split(b);
  const early = (p: string | undefined) => p !== undefined && /^(alpha|beta|pre|rc|snapshot|a|b|dev)$/.test(p);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [p, q] = [x[i], y[i]];
    if (p === q) continue;
    if (p === undefined) return early(q) ? 1 : /^0+$/.test(q) ? 0 : -1;
    if (q === undefined) return early(p) ? -1 : /^0+$/.test(p) ? 0 : 1;
    const [n, m] = [/^\d/.test(p), /^\d/.test(q)];
    if (n && m) {
      if (Number(p) !== Number(q)) return Number(p) - Number(q);
    } else if (n !== m) return n ? 1 : -1;
    else return p < q ? -1 : 1;
  }
  return 0;
}

export type Step = "major" | "minor" | "patch";
/** The next version. Keeps what comes before the numbers, such as a `v`. */
export function bump(version: string, step: Step): string {
  const m = /^(\D*)(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(version.trim());
  if (!m) return "1.0.0";
  const [major, minor, patch] = [Number(m[2]), Number(m[3] ?? 0), Number(m[4] ?? 0)];
  const next = step === "major" ? [major + 1, 0, 0] : step === "minor" ? [major, minor + 1, 0] : [major, minor, patch + 1];
  return m[1] + next.join(".");
}

/** Name and version from a file name such as `sodium-fabric-0.6.5+mc1.21.1.jar`. */
export function fromFileName(file: string, minecraft = ""): { name: string; version: string } {
  const base = decodeSafe(file).replace(/^.*[\\/]/, "").replace(/\.disabled$/i, "").replace(/\.(jar|zip)$/i, "");
  // The version starts at the first separator that is followed by a number with a dot, or by "mc1.".
  const at = /[-_ +]\[?(?=(?:v|r|mc|minecraft[-_]?)?\d+(?:\.\d+|\.x)+)/i.exec(base) ?? /[-_ ](?=v?\d+$)/i.exec(base);
  const raw = at ? base.slice(0, at.index) : base;
  const version = at ? cleanVersion(base.slice(at.index + 1).replace(/[[\]]/g, ""), minecraft) : "";
  const name = raw
    .replace(new RegExp(`(^|[-_ +([])(?:${LOADER_WORD}|mc)(?![-_ ](?:api|language))(?=$|[-_ +)\\]])[)\\]]?`, "gi"), "$1")
    .replace(/[-_+[\]()]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  return { name: name.replace(/(^|\s)([a-z])/g, (_, s: string, c: string) => s + c.toUpperCase()).replace(/\b(api|jei|rei|emi|hud|ui|fps)\b/gi, (w) => w.toUpperCase()) || base, version };
}

function decodeSafe(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
