import type { ChartId } from "./App.tsx";

/** A chart a desktop slot can show: the response or any of the tabbed charts. */
export type ChartKey = ChartId | "response";

/** Names and units in the chart menus, grouped as the menu lists them. */
export const CHART_GROUPS: readonly { heading: string; charts: readonly { key: ChartKey; name: string; unit: string }[] }[] = [
  {
    heading: "Response and limits",
    charts: [
      { key: "response", name: "Response", unit: "dB" },
      { key: "excursion", name: "Cone excursion", unit: "mm" },
      { key: "pr", name: "PR excursion", unit: "mm" },
      { key: "port", name: "Port speed", unit: "m/s" },
      { key: "maxspl", name: "Max SPL", unit: "dB" },
      { key: "power", name: "Power & heat", unit: "%" },
    ],
  },
  { heading: "Electrical", charts: [{ key: "impedance", name: "Impedance", unit: "Ω" }, { key: "za", name: "Line load (Za)", unit: "Ω" }] },
  { heading: "Box", charts: [{ key: "pressure", name: "Box pressure", unit: "Pa" }, { key: "air", name: "Air distortion", unit: "%" }] },
  { heading: "Time", charts: [{ key: "delay", name: "Group delay", unit: "ms" }, { key: "transient", name: "Impulse / step", unit: "" }] },
];

const ALL_KEYS: readonly ChartKey[] = CHART_GROUPS.flatMap((g) => g.charts.map((c) => c.key));

/** Slots on a wide desktop: two rows of two. One per row shows the first three. */
export const SLOT_COUNT = 4;

/** The charts the slots start with; a third slot picked before (the old "More charts" tab) is kept. */
export function defaultSlots(legacyPick?: string | null): ChartKey[] {
  const third: ChartKey = legacyPick && ALL_KEYS.includes(legacyPick as ChartKey) && legacyPick !== "excursion" ? (legacyPick as ChartKey) : "maxspl";
  return ["response", "excursion", third, third === "impedance" ? "maxspl" : "impedance"];
}

/** Saved slots read back: four known charts, else null. */
export function parseSlots(text: string | null): ChartKey[] | null {
  if (!text) return null;
  try {
    const v: unknown = JSON.parse(text);
    if (!Array.isArray(v) || v.length !== SLOT_COUNT || !v.every((k) => ALL_KEYS.includes(k as ChartKey))) return null;
    return v as ChartKey[];
  } catch {
    return null;
  }
}

/**
 * What each slot shows: its chosen chart if this project has it and no slot before it shows it
 * too, else the first chart this project has that no slot shows yet (in menu order).
 */
export function resolveSlots<K extends string = ChartKey>(slots: readonly K[], available: ReadonlySet<K>, all: readonly K[] = ALL_KEYS as unknown as readonly K[]): K[] {
  const out: K[] = [];
  for (const k of slots) out.push(available.has(k) && !out.includes(k) ? k : (all.find((x) => available.has(x) && !out.includes(x) && !slots.includes(x)) ?? all.find((x) => available.has(x) && !out.includes(x)) ?? k));
  return out;
}

/** Slot `i` shows `key`; a slot already showing it gets slot i's chart instead (the two swap). */
export function pickSlot<K extends string = ChartKey>(slots: readonly K[], shown: readonly K[], i: number, key: K): K[] {
  const next = [...shown, ...slots.slice(shown.length)];
  const j = shown.indexOf(key);
  if (j >= 0 && j !== i) next[j] = next[i]!;
  next[i] = key;
  return next;
}

/** Where slot `j` sits, for "Shown top left: picking it swaps". */
export const slotPlace = (j: number, perRow: 1 | 2) =>
  perRow === 2 ? (["top left", "top right", "bottom left", "bottom right"][j] ?? "") : (["first", "second", "third"][j] ?? "");

/** A chart System's slots can show. */
export type SystemChartKey = "schematic" | "response" | "filter" | "excursion" | "spin" | "dir_hor" | "dir_ver" | "off_axis" | "impedance" | "delay";

/** System's chart menu, grouped as it lists them. */
export const SYSTEM_GROUPS: readonly { heading: string; charts: readonly { key: SystemChartKey; name: string; unit: string }[] }[] = [
  { heading: "Crossover", charts: [{ key: "schematic", name: "Schematic", unit: "" }] },
  {
    heading: "Response",
    charts: [
      { key: "response", name: "Response", unit: "dB" },
      { key: "filter", name: "Filter", unit: "dB" },
      { key: "excursion", name: "Cone excursion", unit: "mm" },
    ],
  },
  {
    heading: "Off axis",
    charts: [
      { key: "spin", name: "Power & DI", unit: "dB" },
      { key: "dir_hor", name: "Directivity horizontal", unit: "" },
      { key: "dir_ver", name: "Directivity vertical", unit: "" },
      { key: "off_axis", name: "Off-axis curves", unit: "dB" },
    ],
  },
  { heading: "Electrical", charts: [{ key: "impedance", name: "Impedance", unit: "Ω" }] },
  { heading: "Time", charts: [{ key: "delay", name: "Group delay", unit: "ms" }] },
];

export const SYSTEM_KEYS: readonly SystemChartKey[] = SYSTEM_GROUPS.flatMap((g) => g.charts.map((c) => c.key));

/**
 * The charts System has to show. The schematic is always there, one way or many, with or without
 * parts: System starts the same way every time.
 */
export const availableSystemCharts = (has: { filter: boolean; excursion: boolean; delay: boolean; impedance: boolean }): Set<SystemChartKey> =>
  new Set(SYSTEM_KEYS.filter((k) => (k === "filter" || k === "excursion" || k === "delay" || k === "impedance" ? has[k] : true)));

/** System's slots: VituixCAD's six panels, two a row on a wide screen. */
export const SYSTEM_SLOT_COUNT = 6;

/** Every way's network first (#1273), then VituixCAD's order: SPL, GD & phase, Power & DI, Filter, Impedance (Directivity horizontal is in the menu). */
export const defaultSystemSlots = (): SystemChartKey[] => ["schematic", "response", "delay", "spin", "filter", "impedance"];

/** Saved System slots read back: six known charts, else null. */
export function parseSystemSlots(text: string | null): SystemChartKey[] | null {
  if (!text) return null;
  try {
    const v: unknown = JSON.parse(text);
    if (!Array.isArray(v) || v.length !== SYSTEM_SLOT_COUNT || !v.every((k) => SYSTEM_KEYS.includes(k as SystemChartKey))) return null;
    return v as SystemChartKey[];
  } catch {
    return null;
  }
}

/**
 * The slots System's loading cards stand in for while its charts load (#1128): the saved slots'
 * charts, less the off-axis ones (they show their own "Working out…" once there), each with its place.
 */
export function systemLoadingSlots(saved: string | null): { key: SystemChartKey; slot: number }[] {
  const slots = parseSystemSlots(saved) ?? defaultSystemSlots();
  const offAxis: readonly SystemChartKey[] = ["spin", "dir_hor", "dir_ver", "off_axis"];
  return slots.map((key, slot) => ({ key, slot })).filter((s) => !offAxis.includes(s.key));
}

/** Where System's slot `j` sits. */
export const systemSlotPlace = (j: number, perRow: 1 | 2) =>
  perRow === 2 ? (["top left", "top right", "middle left", "middle right", "bottom left", "bottom right"][j] ?? "") : (["first", "second", "third", "fourth", "fifth", "sixth"][j] ?? "");
