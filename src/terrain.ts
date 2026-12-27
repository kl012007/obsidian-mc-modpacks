import { Biome, hash } from "./pack";

/** Small landscapes from blocks, a different one for each pack. Everything is made up from the pack's name. */

interface Look {
  sky: [string, string];
  night: [string, string];
  far: string;
  top: string;
  soil: string;
  stone: string;
  ores: string[];
  plant: "oak" | "cherry" | "cactus" | "spruce" | "coral" | "mushroom" | "fungus" | "chorus";
  leaf: string;
  trunk: string;
  /** Used for the pack's own colour in the interface. */
  tint: string;
}

export const LOOKS: Record<Biome, Look> = {
  Plains: { sky: ["#8fc7f5", "#c4e4fb"], night: ["#101a38", "#1f2f5c"], far: "#7fb58e", top: "#69a63f", soil: "#8a5f3f", stone: "#7d7f86", ores: ["#5fe3dc", "#f4d35e", "#2f3238"], plant: "oak", leaf: "#4f8a31", trunk: "#6a4a2c", tint: "#5a9a3a" },
  Cherry: { sky: ["#a9cdf7", "#f8dcec"], night: ["#1f1838", "#40305f"], far: "#c79cc0", top: "#7fb35a", soil: "#8d6249", stone: "#82828c", ores: ["#ef7fb4", "#f4d35e", "#5fe3dc"], plant: "cherry", leaf: "#f3a5cb", trunk: "#50303a", tint: "#d8649a" },
  Desert: { sky: ["#86c5ee", "#fbe7bd"], night: ["#1a1b3a", "#4a3452"], far: "#dcb67c", top: "#e6cf92", soil: "#d3b472", stone: "#b58c57", ores: ["#e07b39", "#f4d35e", "#3fa7a0"], plant: "cactus", leaf: "#5d8f3b", trunk: "#4b7a30", tint: "#c98a2b" },
  Snow: { sky: ["#a5c9e8", "#e3eff8"], night: ["#0f1b33", "#27466b"], far: "#a9bfd2", top: "#f3f8fc", soil: "#8b7a70", stone: "#76818f", ores: ["#7fd0f5", "#5fe3dc", "#2f3238"], plant: "spruce", leaf: "#3c6350", trunk: "#4b3524", tint: "#4c93c4" },
  Ocean: { sky: ["#2f7fc0", "#2a6aa8"], night: ["#0d2b52", "#0a2244"], far: "#265f96", top: "#dccb8e", soil: "#c2ad74", stone: "#55748a", ores: ["#7ff0d8", "#f4d35e", "#bfe6f2"], plant: "coral", leaf: "#f0725f", trunk: "#e05a8a", tint: "#2b7fc4" },
  Mushroom: { sky: ["#b3b6dc", "#dcd6ea"], night: ["#1d1a35", "#3a3158"], far: "#9b8fae", top: "#86788f", soil: "#74584c", stone: "#75757f", ores: ["#e05548", "#f4d35e", "#c99be0"], plant: "mushroom", leaf: "#cf4038", trunk: "#e6ddcc", tint: "#8a6db0" },
  Nether: { sky: ["#4a1512", "#7c2419"], night: ["#2b0b0b", "#561611"], far: "#611d18", top: "#b8282f", soil: "#6f2a2a", stone: "#5b2222", ores: ["#ffb52e", "#f6ede2", "#ff7a1c"], plant: "fungus", leaf: "#d63a35", trunk: "#6b2447", tint: "#d1432f" },
  End: { sky: ["#1b1230", "#2b1c49"], night: ["#0c0817", "#1b1230"], far: "#3a2a5c", top: "#e3e0a6", soil: "#d3cf90", stone: "#bdb87c", ores: ["#a35fd6", "#5b2a86", "#f2e9ff"], plant: "chorus", leaf: "#c58be8", trunk: "#80549f", tint: "#9a63d0" },
};

function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shade = (color: string, by: number): string => {
  const n = parseInt(color.slice(1), 16);
  const part = (shift: number) => Math.max(0, Math.min(255, Math.round(((n >> shift) & 255) * (1 + by))));
  return `rgb(${part(16)} ${part(8)} ${part(0)})`;
};

type Paint = Pick<CanvasRenderingContext2D, "fillRect"> & { fillStyle: unknown };
/** Pixels along the edge of a block. */
const B = 4;

/** Draws on a canvas that is `w` by `h` pixels small. The more mods there are, the more ores are in the ground. */
export function drawTerrain(c: Paint, w: number, h: number, name: string, biome: Biome, dark: boolean, mods: number): void {
  const look = LOOKS[biome];
  const seed = hash(name);
  const dot = (color: string, x: number, y: number, width = 1, height = 1) => {
    c.fillStyle = color;
    c.fillRect(x, y, width, height);
  };
  const block = (color: string, x: number, y: number, rnd: () => number, contrast = 0.1) => {
    for (let i = 0; i < B; i++) for (let j = 0; j < B; j++) dot(shade(color, Math.round((rnd() - 0.5) * 4) * contrast * 0.5), x + i, y + j);
  };
  const [high, low] = dark ? look.night : look.sky;
  dot(high, 0, 0, w, h);
  dot(low, 0, Math.round(h * 0.38), w, h);
  // A checked line where the two colours of the sky meet.
  for (let x = 0; x < w; x += 2) dot(low, x, Math.round(h * 0.38) - 1);

  // The shape of the land comes first, so that it stays the same by day, by night and in every width.
  const shape = random(seed ^ 77);
  const [p, q, sun] = [shape() * 9, shape() * 9, 0.62 + shape() * 0.12];
  const air = random(seed ^ 78);
  if (biome === "Ocean") {
    for (let i = 0; i < w / 7; i++) dot(shade(low, 0.45), Math.floor(air() * w), Math.floor(air() * h * 0.6));
  } else if (biome === "End" || dark) {
    for (let i = 0; i < w / 5; i++) dot(biome === "Nether" ? "#ff9a4a" : i % 4 ? "#ffffff80" : "#ffffffd0", Math.floor(air() * w), Math.floor(air() * h * 0.45));
  } else if (biome === "Nether") {
    for (let i = 0; i < w / 9; i++) dot("#ff9a4a", Math.floor(air() * w), Math.floor(air() * h * 0.5));
  } else {
    for (let x = Math.floor(air() * 20); x < w; x += 26 + Math.floor(air() * 30)) {
      const y = 2 + Math.floor(air() * h * 0.14);
      dot("#ffffffc8", x, y + 1, 13, 2);
      dot("#ffffffc8", x + 3, y, 6, 1);
    }
  }
  if (!["Ocean", "Nether", "End"].includes(biome)) dot(dark ? "#e9edf7" : "#fff3b8", Math.floor(w * sun), 3, 5, 5);

  for (let x = 0; x < w; x++) {
    const y = Math.round(h * 0.42 + Math.sin(x / 17 + p) * 2.5 + Math.sin(x / 7 + q) * 1.2);
    dot(shade(look.far, dark && biome !== "End" ? -0.55 : 0), x, y, 1, h - y);
  }

  const dim = dark && !["Nether", "End"].includes(biome) ? -0.22 : 0;
  const rich = Math.min(0.3, 0.04 + mods / 700);
  let last = 0;
  for (let i = 0; i * B < w; i++) {
    // Each column has its own numbers, so a wider window shows more land and not another one.
    const rnd = random(seed + i * 7919);
    const level = Math.round(Math.sin(i / 3.1 + p) * 0.8 + Math.sin(i / 1.7 + q) * 0.5);
    const y = Math.round((h * 0.6) / B) * B + level * B;
    const x = i * B;
    for (let k = 0; y + k * B < h; k++) {
      const base = k === 0 ? look.top : k <= 1 + (rnd() < 0.4 ? 1 : 0) ? look.soil : look.stone;
      block(shadeHex(base, dim), x, y + k * B, rnd);
      if (k === 0) for (let e = 0; e < B; e++) if (rnd() < 0.6) dot(shade(shadeHex(look.soil, dim), -0.08), x + e, y + B - 1);
      if (base === look.stone && rnd() < rich) {
        const ore = look.ores[Math.floor(rnd() * look.ores.length)];
        for (const [a, b] of [[0, 1], [1, 1], [2, 2], [1, 3], [3, 0]]) if (rnd() < 0.85) dot(ore, x + a, y + k * B + b);
      }
    }
    if (i - last > 3 && rnd() < 0.3) {
      last = i;
      plant(look, x, y, rnd, (color, a, b, ww, hh) => dot(shade(color, dim), a, b, ww, hh));
    }
  }
}

const shadeHex = (color: string, by: number): string => {
  if (!by) return color;
  const n = parseInt(color.slice(1), 16);
  return `#${[16, 8, 0].map((s) => Math.round(((n >> s) & 255) * (1 + by)).toString(16).padStart(2, "0")).join("")}`;
};

function plant(look: Look, x: number, y: number, rnd: () => number, dot: (color: string, x: number, y: number, w: number, h: number) => void): void {
  const { leaf, trunk } = look;
  const tall = Math.floor(rnd() * 3);
  switch (look.plant) {
    case "oak":
    case "cherry":
      dot(trunk, x + 1, y - 5 - tall, 2, 5 + tall);
      dot(leaf, x - 3, y - 9 - tall, 10, 4);
      dot(leaf, x - 1, y - 11 - tall, 6, 2);
      for (let i = 0; i < 7; i++) dot(shadeHex(leaf, i % 2 ? 0.0 : -0.18), x - 3 + Math.floor(rnd() * 10), y - 9 - tall + Math.floor(rnd() * 4), 1, 1);
      break;
    case "spruce":
      dot(trunk, x + 1, y - 2, 2, 2);
      for (let i = 0; i < 4; i++) dot(i % 2 ? shadeHex(leaf, -0.15) : leaf, x - 2 + i, y - 4 - i * 2, 8 - i * 2, 2);
      dot("#eef5fa", x + 1, y - 11, 2, 1);
      break;
    case "cactus":
      dot(leaf, x + 1, y - 6 - tall, 2, 6 + tall);
      dot(trunk, x - 1, y - 5, 1, 2);
      dot(trunk, x - 1, y - 3, 2, 1);
      dot(trunk, x + 4, y - 6, 1, 2);
      dot(trunk, x + 3, y - 4, 2, 1);
      break;
    case "coral":
      dot(rnd() < 0.5 ? leaf : trunk, x + 1, y - 4 - tall, 1, 4 + tall);
      dot(rnd() < 0.5 ? leaf : "#f2c14e", x + 3, y - 3, 1, 3);
      dot("#3f9a6b", x - 1, y - 6 - tall, 1, 6 + tall);
      break;
    case "mushroom":
    case "fungus":
      dot(trunk, x + 1, y - 5 - tall, 2, 5 + tall);
      dot(leaf, x - 2, y - 7 - tall, 8, 3);
      dot(leaf, x - 1, y - 8 - tall, 6, 1);
      dot(look.plant === "fungus" ? "#ffb52e" : "#f3ece0", x, y - 7 - tall, 1, 1);
      dot(look.plant === "fungus" ? "#ffb52e" : "#f3ece0", x + 4, y - 6 - tall, 1, 1);
      break;
    case "chorus":
      dot(trunk, x + 1, y - 6 - tall, 1, 6 + tall);
      dot(trunk, x + 1, y - 4, 4, 1);
      dot(trunk, x + 4, y - 7, 1, 3);
      dot(leaf, x, y - 8 - tall, 3, 2);
      dot(leaf, x + 3, y - 9, 3, 2);
      break;
  }
}

/** A small mirrored picture for a mod, as 8 by 8 pixels. 0 is empty, 1 and 2 are the two colours. */
export function modPixels(name: string): { hue: number; pixels: number[] } {
  const seed = hash(name.toLowerCase());
  const rnd = random(seed);
  const pixels: number[] = [];
  for (let y = 0; y < 8; y++) {
    const half = Array.from({ length: 4 }, (_, x) => {
      const middle = 1 - (Math.abs(x - 3) + Math.abs(y - 3.5)) / 8;
      return rnd() < middle * 0.95 ? (rnd() < 0.32 ? 2 : 1) : 0;
    });
    pixels.push(...half, ...half.reverse());
  }
  return { hue: seed % 360, pixels };
}
