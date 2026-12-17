/**
 * Save & Export → Crossover tools → Box response: each box's simulated response (.frd) and
 * impedance (.zma) for VituixCAD, XSim or another crossover tool. The maths is in the engine
 * (simFrd.ts); this file picks the box, the baffle and the names.
 */
import { baffleTrustedTo, kaOneHz, simFrdHeader, simulatedFrd, writeFrd, writeZma, type Baffle } from "@sbg/engine";
import { actingFactor, baffleGeometry, builtVbOf, driverInputOf, enclosureOf, enclosureOptsOf, lossesFor, onlyOpenBaffles, simOptionsOf, solveDriver } from "../sim.ts";
import type { AppState, DesignState } from "../state.ts";
import { safeName, type ExportFormat, type OptionField, type OutFile } from "./types.ts";
import { projectName } from "./project.ts";

const cm = (m: number) => Number((m * 100).toFixed(1)).toString();

/** The Baffle step's board (typed or the box's front), whether or not the step is on. */
const boardOf = (s: AppState, sd_cm2: number): Baffle | null => baffleGeometry(s, sd_cm2);

/** "On this baffle (25 × 40 cm)" */
export function baffleChoice(s: AppState): string {
  const g = baffleGeometry(s);
  return g ? `On this baffle (${cm(g.width)} × ${cm(g.height)} cm)` : "On this baffle";
}

/** One line on where the curve stops being exact, for this driver and (with the step on) this baffle: as the files' header. */
export function approxLine(s: AppState): string {
  const solved = solveDriver(s);
  if (solved.missing.length > 0) return "Enter enough driver parameters to simulate first.";
  const sd = driverInputOf(s, solved).sd_cm2;
  const g = s.baffle.on ? boardOf(s, sd) : null;
  const f = Math.min(kaOneHz(sd), g ? baffleTrustedTo(g) : Infinity);
  return `Approximate above about ${Math.round(f / 10) * 10} Hz for this driver (ka = 1): cone breakup and beaming aren't modelled. Above that, join the datasheet's curve in your crossover tool.`;
}

/** Both files for one box, or why it can't be written. */
export function simFrdFiles(s: AppState, d: DesignState, space: string, shareUrl: string): OutFile[] | string {
  const solved = solveDriver(s);
  if (solved.missing.length > 0) return "Enter enough driver parameters to simulate first.";
  const vb = builtVbOf(s, d) * actingFactor(s, d);
  if (!(vb > 0) && d.kind !== "ob") return `${d.name}: the box has no volume.`;
  const driver = driverInputOf(s, solved);
  const ob = d.kind === "ob";
  // An open baffle's board is its own dipole model: never a baffle step on top.
  const baffle = !ob && space !== "half" ? boardOf(s, driver.sd_cm2) : null;
  if (!ob && space !== "half" && !baffle) return "Set the cabinet's size in Build (its front is the baffle), or pick Half space.";
  const r = simulatedFrd(driver, enclosureOf(d, vb, lossesFor(s, d), s.volume.wall_mm, s.volume, enclosureOptsOf(s)), simOptionsOf(s, true), baffle);
  const header = simFrdHeader({
    program: "Speaker Box Genius",
    driver: s.driverName.trim() || "custom driver",
    design: `${d.name}${ob ? "" : `, ${Number(vb.toFixed(1))} L`}`,
    drivers: s.drivers,
    wiring: s.wiring,
    baffle,
    approxAboveHz: r.approxAboveHz,
    link: shareUrl,
  }).map((h) => (ob && h.startsWith("Half space") ? "Open baffle: the board's own dipole model (full space)" : h));
  const stem = safeName(`${projectName(s)} ${d.name}`);
  return [
    { name: `${stem} response.frd`, data: writeFrd(r.response, header), type: "text/plain" },
    { name: `${stem} impedance.zma`, data: writeZma(r.impedance, header), type: "text/plain" },
  ];
}

function responseOption(onBaffle: string): OptionField {
  return {
    key: "space",
    label: "Response",
    kind: "select",
    choices: [
      { value: "baffle", text: onBaffle, line: "With this baffle's diffraction and phase: ready for XSim or VituixCAD's crossover" },
      { value: "half", text: "Half space, no baffle", short: "Half space", line: "For VituixCAD's Diffraction tool, which adds the baffle itself" },
    ],
    help: (v) => (v === "half" ? "For VituixCAD's Diffraction tool, which adds the baffle itself." : "With this baffle's diffraction and phase: ready for XSim or VituixCAD's crossover."),
  };
}

export const simFrdFormat: ExportFormat = {
  id: "sim-frd",
  group: "crossover",
  label: "Box response",
  ext: ".frd + .zma",
  icon: "spl",
  help: "Each box's simulated response (.frd) and impedance (.zma) at 2.83 V / 1 m, 5 Hz–40 kHz, for VituixCAD, XSim or another crossover tool. The driver alone in its box: no filters, EQ or passive parts.",
  detail: approxLine,
  scope: "designs",
  filesPerDesign: 2,
  options: [responseOption("On this baffle")],
  optionsFor: (s) => (onlyOpenBaffles(s) ? [] : [responseOption(baffleChoice(s))]),
  defaults: (s) => ({ space: s.baffle.on ? "baffle" : "half" }),
  run({ state, shareUrl }, ids, opts) {
    const files: OutFile[] = [];
    for (const d of state.designs.filter((x) => ids.includes(x.id))) {
      const out = simFrdFiles(state, d, opts.space ?? (state.baffle.on ? "baffle" : "half"), shareUrl);
      if (typeof out === "string") return out;
      files.push(...out);
    }
    return files.length ? { files } : "Pick at least one box.";
  },
};
