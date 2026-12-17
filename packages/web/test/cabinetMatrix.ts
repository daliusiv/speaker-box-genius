/** The matrix of one-cabinet speakers the Build test runs (#1190): what varies, and how the cases are picked. */
import type { BoxKind, CabinetSpec, Case, WaySpec } from "./cabinetCases.ts";

type Role = WaySpec["role"];

/** Way sets, lowest way first. `mtm`: two drivers of that role; `shared`: a 2.5-way's second woofer. */
const SETS: { name: string; roles: (Role | "mtm-midbass" | "woofer-shared")[] }[] = [
  { name: "1-way", roles: ["woofer"] },
  { name: "2-way", roles: ["woofer", "tweeter"] },
  { name: "2-way, boxed mid", roles: ["woofer", "mid"] },
  { name: "2.5-way", roles: ["woofer", "woofer-shared", "tweeter"] },
  { name: "MTM", roles: ["mtm-midbass", "tweeter"] },
  { name: "3-way", roles: ["woofer", "mid", "tweeter"] },
  { name: "3-way with a subwoofer", roles: ["subwoofer", "midbass", "tweeter"] },
  { name: "4-way", roles: ["subwoofer", "woofer", "mid", "tweeter"] },
  { name: "5-way", roles: ["subwoofer", "woofer", "midbass", "mid", "tweeter"] },
];

/** Box kinds for the boxed ways, lowest first (the pattern repeats); tweeters have no box. */
const BOXES: { name: string; kinds: { box: BoxKind; wall?: WaySpec["wall"] }[] }[] = [
  { name: "all sealed", kinds: [{ box: "sealed" }] },
  { name: "ported on the front", kinds: [{ box: "ported" }] },
  { name: "ported on the back", kinds: [{ box: "ported", wall: "back" }] },
  { name: "PRs on the front", kinds: [{ box: "pr" }, { box: "sealed" }] },
  { name: "PRs on the back", kinds: [{ box: "pr", wall: "back" }, { box: "sealed" }] },
  { name: "PRs on the sides", kinds: [{ box: "pr", wall: "sides" }, { box: "sealed" }] },
  { name: "ported, then sealed", kinds: [{ box: "ported" }, { box: "sealed" }] },
  { name: "sealed, then ported", kinds: [{ box: "sealed" }, { box: "ported" }] },
  { name: "PR, then ported at the back", kinds: [{ box: "pr" }, { box: "ported", wall: "back" }, { box: "sealed" }] },
];

/** Built as, for the higher boxed ways (the lowest stays worked out unless named). */
const BUILT: { name: string; as: (WaySpec["builtAs"] | undefined)[] }[] = [
  { name: "worked out", as: [] },
  { name: "second way a section", as: [undefined, "section"] },
  { name: "second way a box", as: [undefined, "box"] },
  { name: "second way the main space", as: [undefined, "main"] },
  { name: "higher ways sections", as: [undefined, "section", "section", "section"] },
  { name: "higher ways boxes", as: [undefined, "box", "box", "box"] },
  { name: "lowest way a box", as: ["box"] },
];

/** Cabinets. Sizes with `x` are multiples of the front the app made for the ways. */
export const CABINETS: { name: string; of: (front: { width_cm: number; height_cm: number; depth_cm: number }) => CabinetSpec }[] = [
  { name: "depth worked out", of: () => ({ solve: "depth" }) },
  { name: "height worked out", of: (f) => ({ solve: "height", depth_cm: Math.round(f.depth_cm) }) },
  { name: "height worked out, shallow", of: (f) => ({ solve: "height", depth_cm: Math.round(f.depth_cm * 0.6) }) },
  { name: "every side typed, roomy", of: (f) => ({ solve: "none", depth_cm: Math.round(f.depth_cm * 1.3) }) },
  { name: "every side typed, tight", of: (f) => ({ solve: "none", depth_cm: Math.round(f.depth_cm * 0.8) }) },
  { name: "narrow tower", of: (f) => ({ solve: "depth", width_cm: Math.round(f.width_cm * 0.85), height_cm: Math.round(f.height_cm * 1.3) }) },
  { name: "wide", of: (f) => ({ solve: "depth", width_cm: Math.round(f.width_cm * 1.6) }) },
  { name: "tall, depth held by the drivers", of: (f) => ({ solve: "depth", width_cm: Math.round(f.width_cm * 1.3), height_cm: Math.round(f.height_cm * 1.8) }) },
  { name: "a sealed space below", of: (f) => ({ solve: "depth", height_cm: Math.round(f.height_cm + 15), below_cm: 15 }) },
  { name: "12 mm walls", of: () => ({ solve: "depth", wall_mm: 12 }) },
  { name: "25 mm walls", of: () => ({ solve: "depth", wall_mm: 25 }) },
];

const PINS: { name: string; gap?: number }[] = [{ name: "placed by Layout" }, { name: "pinned 3 cm apart", gap: 3 }, { name: "pinned 1 cm apart", gap: 1 }];

export interface Pick {
  set: number;
  boxes: number;
  built: number;
  cabinet: number;
  pin: number;
}

export const SIZES = { set: SETS.length, boxes: BOXES.length, built: BUILT.length, cabinet: CABINETS.length, pin: PINS.length };

/** The case for a pick; its cabinet comes later, from the front the app makes (see `cabinetOf`). */
export function caseOf(p: Pick): Case & { cabinetName: string; pick: Pick } {
  const set = SETS[p.set]!, kinds = BOXES[p.boxes]!.kinds, built = BUILT[p.built]!.as;
  let boxed = 0;
  const ways: WaySpec[] = set.roles.map((r): WaySpec => {
    if (r === "tweeter") return { role: "tweeter", box: "none" };
    if (r === "woofer-shared") return { role: "woofer", box: "none", shares: true };
    const k = kinds[boxed % kinds.length]!;
    const as = built[boxed];
    boxed++;
    // A mid's ported or PR box makes little sense: it stays sealed (its Built as still varies).
    const kind = r === "mid" ? { box: "sealed" as const } : k;
    return { role: r === "mtm-midbass" ? "midbass" : r, ...kind, ...(r === "mtm-midbass" ? { drivers: 2 as const } : {}), ...(as ? { builtAs: as } : {}) };
  });
  const names = [set.name, BOXES[p.boxes]!.name, BUILT[p.built]!.name, CABINETS[p.cabinet]!.name, PINS[p.pin]!.name];
  return { name: names.join(" · "), ways, cabinet: { solve: "depth" }, ...(PINS[p.pin]!.gap !== undefined ? { pinGap_cm: PINS[p.pin]!.gap } : {}), cabinetName: CABINETS[p.cabinet]!.name, pick: p };
}

/** A small repeatable random number generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The picks to run: every way set with each option changed on its own from the plain case (so each
 * option meets each way count), then `sample` more drawn at random from the whole matrix.
 */
export function picks(sample: number, seed = 1190): Pick[] {
  const out = new Map<string, Pick>();
  const add = (p: Pick) => out.set(`${p.set}.${p.boxes}.${p.built}.${p.cabinet}.${p.pin}`, p);
  for (let set = 0; set < SIZES.set; set++) {
    const base: Pick = { set, boxes: 1, built: 0, cabinet: 0, pin: 0 };
    add(base);
    for (let k = 0; k < SIZES.boxes; k++) add({ ...base, boxes: k });
    for (let k = 0; k < SIZES.built; k++) add({ ...base, built: k });
    for (let k = 0; k < SIZES.cabinet; k++) add({ ...base, cabinet: k });
    for (let k = 0; k < SIZES.pin; k++) add({ ...base, pin: k });
  }
  const r = rng(seed);
  const at = (n: number) => Math.floor(r() * n);
  for (let n = 0; n < sample; n++) add({ set: at(SIZES.set), boxes: at(SIZES.boxes), built: at(SIZES.built), cabinet: at(SIZES.cabinet), pin: at(SIZES.pin) });
  return [...out.values()];
}

/** Orders to add a case's ways in: lowest first, highest first, and one shuffle. */
export function ordersOf(n: number, seed: number): number[][] {
  const up = Array.from({ length: n }, (_, i) => i);
  if (n < 2) return [up];
  const down = [...up].reverse();
  const r = rng(seed);
  const mixed = [...up];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j]!, mixed[i]!];
  }
  const same = (a: number[], b: number[]) => a.every((x, i) => x === b[i]);
  return same(mixed, up) || same(mixed, down) ? [up, down] : [up, down, mixed];
}
