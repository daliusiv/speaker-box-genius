/** Notes under a multi-way speaker's share link: its length against forum and chat limits, and its packed files. */
import { placeOf } from "./chartProps.ts";
import { shareSubtitle } from "./formats/csv.ts";
import type { Complex } from "@sbg/engine";
import type { Design } from "./sim.ts";
import { allWays, canonical, usedFiles, wayCount, wayName } from "./speaker.ts";
import type { SpeakerResult } from "./speakerSim.ts";
import { crossoverPoints } from "./startingPoint.ts";
import type { AppState } from "./state.ts";
import { boxSummary, WAY_COLOR } from "./wayStyle.ts";

/** Links past this length get cut or refused by some forums. */
export const FORUM_LIMIT = 8000;
/** A Discord message's limit (without Nitro). */
export const DISCORD_LIMIT = 2000;

/** Past this, a link's smoothed file copies move the sum enough to warn about. */
export const LINK_SHIFT_WARN = 0.5;

/** How far (dB) a link's sum, from its packed files, strays from the exact sum between 100 Hz and 20 kHz. */
export function sumShift(f: ArrayLike<number>, exact: Complex[] | null, packed: Complex[] | null): number | null {
  if (!exact || !packed) return null;
  const dB = (z: Complex) => 20 * Math.log10(Math.hypot(z.re, z.im) + 1e-12);
  let worst = 0;
  for (let k = 0; k < f.length; k++) if (f[k]! >= 100 && f[k]! <= 20000) worst = Math.max(worst, Math.abs(dB(packed[k]!) - dB(exact[k]!)));
  return worst;
}

/** `shift`: how far the link's smoothed file copies move the sum (sumShift), when known. */
export function linkNotes(state0: AppState, link: string, shift?: number | null): string[] {
  const state = canonical(state0);
  if (!state.speaker || wayCount(state) < 2) return [];
  const n = link.length;
  const notes = [`${n.toLocaleString("en")} characters.`];
  if (n > FORUM_LIMIT) notes.push(`Longer than some forums take (${FORUM_LIMIT.toLocaleString("en")}): post the project file (Save & Export) or the image with its QR code.`);
  else if (n > DISCORD_LIMIT) notes.push(`Fine for forums; too long for a Discord message (${DISCORD_LIMIT.toLocaleString("en")}): send it as a file or a link shortener's link.`);
  else notes.push("Fine for forums and Discord.");
  const files = Object.keys(usedFiles(state.speaker)).length;
  if (files > 0 && shift != null && shift > LINK_SHIFT_WARN) notes.push(`${files === 1 ? "Its measured file travels as a smoothed copy" : `Its ${files} measured files travel as smoothed copies`}, which ${files === 1 ? "moves" : "move"} the sum by up to ${shift.toFixed(1)} dB: share the project file for the exact result.`);
  return notes;
}

/** The forum image's line under the title: how it's driven, then where the curves are drawn, in the response chart's own words (#906). */
export function imageSubtitle(state: AppState, designs: Design[]): string {
  return `${shareSubtitle(state)} · 1 m, ${placeOf(state, designs.filter((d) => !d.compare))}`;
}

/** What a multi-way speaker's share shows (System's results), so the image and posts cover every way, not just the woofer. */
export interface SpeakerShare {
  result: SpeakerResult;
  /** Each way's cone excursion through its network, as System's Excursion chart (speakerSim.ts wayExcursions). */
  excursion: { id: string; f: Float64Array; pctXmax: Float64Array | null; /** Where the limits are checked from (Hz): the peak is taken from here up, as the app's is. */ peakFrom?: number }[];
  /** System's excursion scale for its level (1 at the drive). */
  xScale: number;
}

/** The share's summary table: its column heads and one row per way. */
export interface ShareTable {
  head: string[];
  rows: { name: string; color: string; cells: string[]; over: boolean[] }[];
}

const hzText = (hz: number) => (hz >= 1000 ? `${Number((hz / 1000).toPrecision(2))} kHz` : `${Math.round(hz)} Hz`);

/** A multi-way speaker's table: each way's driver, box, crossover band and peak excursion at the drive. */
export function speakerTable(state0: AppState, sp: SpeakerShare): ShareTable {
  const s = canonical(state0);
  const xo = s.speaker.ways;
  const views = allWays(s);
  const n = views.length;
  // The crossover points in use (typed, else suggested), as System shows them (T-085: the levels'
  // crossings read 315 Hz with the point at 341 Hz). Without the ways' results, the crossings, when
  // they are lowest first, one per neighbouring pair: only then do they map onto the ways' bands.
  const cx = sp.result.ways?.length === n ? crossoverPoints(s, sp.result) : sp.result.crossings.length === n - 1 ? sp.result.crossings : null;
  const rows = views.map((v, i) => {
    const x = xo[i]!;
    const host = x.sharesBoxWith ? xo.findIndex((w) => w.id === x.sharesBoxWith) : -1;
    const band = !cx ? "–" : i === 0 ? `up to ${hzText(cx[0]!)}` : i === n - 1 ? `from ${hzText(cx[i - 1]!)}` : `${hzText(cx[i - 1]!)} – ${hzText(cx[i]!)}`;
    const e = sp.excursion.find((w) => w.id === x.id);
    let peak = -1;
    let at = 0;
    if (e?.pctXmax) {
      const from = e.peakFrom ?? 0;
      for (let k = 0; k < e.pctXmax.length; k++) {
        let hz = e.f[k]!;
        let pct = e.pctXmax[k]!;
        if (hz < from) {
          // The floor between two points: the value there counts too, as on System's Cone excursion chart.
          const next = e.f[k + 1];
          if (next === undefined || next <= from) continue;
          pct += (Math.log(from / hz) / Math.log(next / hz)) * (e.pctXmax[k + 1]! - pct);
          hz = from;
        }
        const p = pct * sp.xScale;
        if (p > peak) [peak, at] = [p, hz];
      }
    }
    return {
      name: wayName(s, i),
      color: WAY_COLOR[x.role],
      cells: [v.driverName.trim() || "unnamed driver", boxSummary(v, x.inSpeaker, host >= 0 ? wayName(s, host).toLowerCase() : undefined), band, peak >= 0 ? `${Math.round(peak)} % Xmax at ${hzText(at)}` : "–"],
      over: [false, false, false, peak > 100],
    };
  });
  return { head: ["Way", "Driver", "Box", "Crossover", "Peak cone"], rows };
}
