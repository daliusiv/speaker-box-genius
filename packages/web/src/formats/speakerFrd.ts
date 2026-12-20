/**
 * Save & Export → Crossover tools → Speaker response (multi-way): each way before the crossover
 * (its response on this speaker's baffle and its driver impedance) and the whole speaker after it
 * (the sum at the listening point and what the amplifier sees), as .frd/.zma for another tool.
 */
import { parseCurve, writeFrd, writeZma, type Complex, type Curve } from "@sbg/engine";
import { unpackCurve } from "../curveCodec.ts";
import { knownFiles } from "../fileStore.ts";
import { canonical, wayCount } from "../speaker.ts";
import { simulateSpeaker } from "../speakerSim.ts";
import type { AppState } from "../state.ts";
import { safeName, type ExportFormat, type OutFile } from "./types.ts";

const DEG = 180 / Math.PI;
const toCurve = (f: number[], z: Complex[], db: boolean) => ({
  f,
  v: z.map((x) => (db ? 20 * Math.log10(Math.max(Math.hypot(x.re, x.im), 1e-12)) : Math.hypot(x.re, x.im))),
  phase: z.map((x) => Math.atan2(x.im, x.re) * DEG),
});

/** The speaker's files: the originals this browser knows, else the link's packed copies. */
export function speakerFileCurve(s0: AppState): (id: string) => Curve | null {
  const s = canonical(s0);
  return (id) => {
    const f = s.speaker.files?.[id];
    if (!f) return null;
    const text = knownFiles([id])[id];
    try {
      if (text) return parseCurve(text, f.kind === "frd" ? "spl" : "impedance", 10, { phase: true });
    } catch {
      // Fall back to the packed copy.
    }
    return f.packed ? unpackCurve(f.packed).curve : null;
  };
}

/** Every way's files and the system's, or why they can't be written. */
export function speakerFrdFiles(state: AppState, shareUrl: string): OutFile[] | string {
  // The files are at 2.83 V: a coil heated by the project's own drive (#1662) isn't in them, as before.
  const heated = state.settings.coilMode === "heated";
  const r = simulateSpeaker(heated ? { ...state, settings: { ...state.settings, coilMode: "cold" } } : state, { file: speakerFileCurve(state) });
  if (!r.sum || !r.zin) return "No way can be simulated yet: give each way a driver or a response file.";
  const at = `at the listening point (${r.listening.distance_m} m, scaled to 1 m), 2.83 V`;
  const head = (what: string) => [`Speaker Box Genius: ${what}`, `Link: ${shareUrl}`];
  const files: OutFile[] = [
    { name: "System response.frd", data: writeFrd(toCurve(r.f, r.sum, true), head(`the whole speaker ${at}, through the crossover`)), type: "text/plain" },
    { name: "System impedance.zma", data: writeZma(toCurve(r.f, r.zin, false), head("what the amplifier sees: every way's network and drivers")), type: "text/plain" },
  ];
  for (const w of r.ways) {
    if (!w.source || !w.zBank) continue;
    const stem = safeName(w.name, "Way");
    files.push(
      { name: `${stem} before the crossover.frd`, data: writeFrd(toCurve(r.f, w.source, true), head(`${w.name}, one driver on this speaker's baffle, 2.83 V / 1 m, no network (no offset or level)`)), type: "text/plain" },
      { name: `${stem} impedance.zma`, data: writeZma(toCurve(r.f, w.zBank, false), head(`${w.name}: the driver(s) as wired, no network`)), type: "text/plain" },
    );
  }
  return files;
}

export const speakerFrdFormat: ExportFormat = {
  id: "speaker-frd",
  group: "crossover",
  label: "Speaker response",
  ext: ".frd + .zma",
  icon: "passive",
  help: "The whole speaker through its crossover (response at the listening point and the amplifier's load), and each way before the crossover (on this baffle) with its impedance: for VituixCAD, XSim or a DSP.",
  scope: "workspace",
  shown: (s) => wayCount(canonical(s)) > 1,
  run({ state, shareUrl }) {
    const out = speakerFrdFiles(state, shareUrl);
    return typeof out === "string" ? out : { files: out };
  },
};
