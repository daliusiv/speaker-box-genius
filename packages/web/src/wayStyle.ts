/** How each way looks: one colour and a letter per role (the letter is the second cue, for colour-blind safety). */
import { shownVbOf } from "./sim.ts";
import { speakerDesign, type WayRole } from "./speaker.ts";
import type { AppState } from "./state.ts";
import { roundVb_l } from "./presets.ts";
import { fmtVb, type UnitSystem } from "./units.ts";

export const WAY_COLOR: Record<WayRole, string> = {
  subwoofer: "#a98bd0",
  woofer: "#5aa2ec",
  driver: "#929ba8",
  fullrange: "#6fb8ad",
  midbass: "#62c593",
  mid: "#a0debf",
  tweeter: "#ea9444",
  supertweeter: "#dcbf52",
};

export const WAY_LETTER: Record<WayRole, string> = { subwoofer: "SW", woofer: "W", driver: "D", midbass: "MB", fullrange: "FR", mid: "M", tweeter: "T", supertweeter: "ST" };

/** Database driver types that suit a role, best first. A "driver" way takes any type. */
export const ROLE_TYPES: Record<WayRole, string[]> = {
  subwoofer: ["subwoofer", "woofer", "car-audio"],
  woofer: ["woofer", "subwoofer", "midbass", "car-audio"],
  driver: ["woofer", "subwoofer", "midbass", "full-range", "midrange", "tweeter", "car-audio", "other"],
  fullrange: ["full-range", "midrange", "midbass"],
  midbass: ["midbass", "woofer", "full-range"],
  // A 5″ "woofer" is a common midrange in a 3-way (DC130A, RS125): offered, after the rest (#1081).
  mid: ["midrange", "full-range", "midbass", "woofer"],
  tweeter: ["tweeter"],
  supertweeter: ["tweeter"],
};

/** Roles that usually need no box of their own (their back is closed, and their T/S include it). */
export const NO_BOX_ROLES: WayRole[] = ["tweeter", "supertweeter"];
/** "Sealed 6.5 L", "no box", "in the woofer's box": the box a way puts in the speaker. */
export function boxSummary(w: AppState, inSpeaker?: string | null, sharesWith?: string, chamber?: boolean, units: UnitSystem = "metric"): string {
  if (sharesWith) return `in the ${sharesWith}'s box`;
  const d = speakerDesign(w, inSpeaker);
  if (!d || d.kind === "ib") return "no box";
  // A board has no volume (#1970).
  if (d.kind === "ob") return d.name;
  const vol = (l: number) => (units === "metric" ? `${roundVb_l(l)} L` : fmtVb(l, units));
  if (chamber) return `chamber ${vol(d.vb_l)}`;
  // The volume as built: a cabinet sized in Build, not the box's own field (they part when the cabinet changes); a line's less its drivers, as in the Boxes table.
  return `${d.name} ${vol(shownVbOf(w, d))}`;
}

/** A database row, as far as fitting it to a way goes. */
type FitRow = { size_in?: number; fs?: number; qts?: number; xmax_mm?: number; sd_cm2?: number };

/**
 * How well a driver suits a way, for the Add-a-way list: whether it passes the role's filter (a mid
 * 3–5″ with Fs under 150 Hz; a subwoofer 8″ and up with Fs under 50 Hz; a tweeter 1.25″ or smaller) and a 0–100 score to sort by (low Fs first;
 * for a mid, some Xmax; drivers without full T/S last). Woofers and mid-basses: no filter, no score.
 */
export function roleFit(role: WayRole, r: FitRow): { ok: boolean; score: number } | null {
  const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
  const sim = r.qts !== undefined ? 0 : 15;
  if (role === "mid") {
    // Size from the datasheet, else from Sd (a 3–5¼″ cone is about 25–100 cm²).
    const sized = r.size_in !== undefined ? r.size_in >= 3 && r.size_in <= 5.25 : r.sd_cm2 === undefined || (r.sd_cm2 >= 20 && r.sd_cm2 <= 110);
    const ok = sized && (r.fs === undefined || r.fs < 150);
    const fs = r.fs ?? 150;
    return { ok, score: clamp(100 - Math.max(0, fs - 35) * 0.5 - Math.max(0, 3 - (r.xmax_mm ?? 0)) * 5 - sim) };
  }
  if (role === "subwoofer") {
    // 8″ and up from the datasheet, else from Sd (an 8″ cone is about 200 cm²), with Fs under 50 Hz (#1301 item 9).
    const sized = r.size_in !== undefined ? r.size_in >= 8 : r.sd_cm2 === undefined || r.sd_cm2 >= 180;
    const ok = sized && (r.fs === undefined || r.fs < 50);
    const fs = r.fs ?? 50;
    // Vd (cm³): Sd × Xmax; a sub wants a few hundred.
    const vd = ((r.sd_cm2 ?? 0) * (r.xmax_mm ?? 0)) / 10;
    return { ok, score: clamp(100 - Math.max(0, fs - 20) * 1.5 - Math.max(0, 400 - vd) / 20 - sim) };
  }
  if (role === "woofer") {
    // 5″ and up from the datasheet, else from Sd (a 5″ cone is about 80 cm²) (#1286 item 6, T-018).
    const ok = r.size_in !== undefined ? r.size_in >= 5 : r.sd_cm2 === undefined || r.sd_cm2 >= 80;
    const fs = r.fs ?? 60;
    return { ok, score: clamp(100 - Math.max(0, fs - 25) * 0.8 - Math.max(0, 4 - (r.xmax_mm ?? 0)) * 5 - sim) };
  }
  if (role === "tweeter" || role === "supertweeter") {
    const ok = r.size_in !== undefined ? r.size_in <= 1.25 : r.sd_cm2 === undefined || r.sd_cm2 <= 12;
    const fs = r.fs ?? 1500;
    return { ok, score: clamp(100 - Math.max(0, fs - 400) * 0.03 - sim) };
  }
  return null;
}

/**
 * A driver picker's columns for the way it was opened from: tweeter and super-tweeter ways show
 * sensitivity (`sens`) where EBP, Vas and Vd were (#1128); every other picker keeps its columns.
 */
export function columnsForRole<C extends { key: string }>(columns: C[], role: WayRole | undefined, sens: C): C[] {
  if (!role || !NO_BOX_ROLES.includes(role)) return columns;
  return columns.filter((c) => c.key !== "vas" && c.key !== "vd").map((c) => (c.key === "ebp" ? sens : c));
}
