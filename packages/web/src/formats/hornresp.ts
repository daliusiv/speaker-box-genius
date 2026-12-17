import { ventDistancesOf } from "../ventPlace.ts";
import { toHornresp } from "../hornresp.ts";
import { hornrespBoxKind, toHornrespBox } from "../hornrespBox.ts";
import { ampVoltsOf, builtVbOf, driverInputOf, passiveForExport, simOptionsOf, solveDriver, ventDistanceOf } from "../sim.ts";
import { stuffFactor } from "../stuffing.ts";
import { safeName, type ExportFormat, type OutFile } from "./types.ts";
import { projectName } from "./project.ts";

export const hornrespFormat: ExportFormat = {
  id: "hornresp",
  group: "sim",
  label: "Hornresp record",
  ext: ".txt",
  icon: "file",
  help: "One record per box or line, for Hornresp's File → Import. Sealed, ported and passive radiator boxes, lines and horns; a port's distance from the cone is its Acoustic Path Length.",
  scope: "designs",
  supports: (d) => d.kind === "line" || hornrespBoxKind(d) || (d.kind === "ob" ? "Open baffles aren't exported to Hornresp yet" : "Bandpass boxes are set up in Hornresp's wizard"),
  run({ state }, ids) {
    const solved = solveDriver(state);
    if (solved.missing.length > 0) return "Enter enough driver parameters to simulate first.";
    const driver = driverInputOf(state, solved);
    // The way's crossover parts as Hornresp's four filter branches (in line, across, in line, across), when they fit them.
    const sim = { ...simOptionsOf(state, true), passive: passiveForExport(state) };
    // Across the whole driver bank, as the app drives it (one driver's Re was wrong for several).
    const eg = ampVoltsOf(driver, sim);
    const files: OutFile[] = [];
    const notes = new Set<string>();
    if (!sim.passive && state.speaker.ways[state.speaker.viewWay ?? 0]?.network.some((p) => !p.off)) notes.add("The crossover parts aren't written: they don't fit Hornresp's four filter branches.");
    for (const d of state.designs.filter((x) => ids.includes(x.id))) {
      const common = { eg, drivers: state.drivers, wiring: sim.wiring, pmax: driver.pe_w ?? undefined, xmax_mm: driver.xmax_mm ?? undefined, sim };
      const out =
        d.kind === "line"
          ? toHornresp(d, driver, { ...common, name: d.name })
          : hornrespBoxKind(d)
            ? toHornrespBox(d, driver, { ...common, vb_l: builtVbOf(state, d) * stuffFactor(d), distance_cm: ventDistancesOf(state, d, "power")?.[0] ?? ventDistanceOf(d, state.volume), stuffed: stuffFactor(d) !== 1 })
            : "Bandpass boxes are set up in Hornresp's wizard.";
      if (typeof out === "string") return `${d.name}: ${out}`;
      out.warnings.forEach((n) => notes.add(n));
      // Hornresp has one path length (#1076): PR groups at their own distances are written at the first group's.
      const dists = ventDistancesOf(state, d, "power");
      if (dists && dists.some((x) => x !== dists[0])) notes.add(`${d.name}: Hornresp has one path length, so every passive radiator group is written ${Math.round(dists[0]!)} cm from the cone (the first group's); the app hears each group at its own place.`);
      files.push({ name: `${safeName(`${projectName(state)} ${d.name}`)}.txt`, data: out.text, type: "text/plain" });
    }
    return files.length ? { files, notes: [...notes] } : "Pick at least one box.";
  },
};
