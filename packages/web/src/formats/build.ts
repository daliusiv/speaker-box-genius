/**
 * Save & Export → Build: the build's own exports, listed with the rest (#1128). The workshop pack,
 * the cut list PDF and the FreeCAD macro run in Build's cut list (App hands them over: `app`); the
 * parts list is System › Parts' Export .csv.
 */
import { defaultBuildWhat } from "../buildCut.ts";
import { buildKind } from "../buildKind.ts";
import { ampWOf, partsCsv, partsList } from "../partsList.ts";
import { canonical, viewOf } from "../speaker.ts";
import { simulateSpeaker } from "../speakerSim.ts";
import type { AppState } from "../state.ts";
import { speakerFileCurve } from "./speakerFrd.ts";
import type { ExportFormat } from "./types.ts";

/** Build's Export menu is there: a box, car wedge or folded line (not an infinite or open baffle). */
const cutListShown = (s: AppState) => {
  const k = buildKind(s).kind;
  if (k === "ib" || k === "ob") return false;
  const shape = viewOf(canonical(s), 0).volume.shape;
  return shape === "box" || shape === "wedge" || defaultBuildWhat(s) !== "box";
};

/** Build › Cut list › Export: the speaker's pages and the cut list, printed (Workshop pack). */
export const workshopPackFormat: ExportFormat = {
  id: "workshop-pack",
  group: "build",
  label: "Workshop pack",
  ext: "PDF",
  icon: "print",
  help: "",
  scope: "workspace",
  app: true,
  shown: cutListShown,
  run: () => "Runs in Build's cut list.",
};

/** Build › Cut list › Export: the cut list alone, printed. */
export const cutListFormat: ExportFormat = { ...workshopPackFormat, id: "cut-list", label: "Cut list" };

/** Build › Cut list › Export: the FreeCAD macro (not for a folded line, as there). */
export const freecadFormat: ExportFormat = {
  ...workshopPackFormat,
  id: "freecad",
  label: "FreeCAD macro",
  ext: ".FCMacro",
  icon: "cad",
  shown: (s) => {
    const k = buildKind(s).kind;
    return k !== "ib" && k !== "ob" && defaultBuildWhat(s) === "box";
  },
};

/** The crossover's parts list as CSV, as System › Parts › Export .csv writes it (values as typed). */
export function partsCsvText(s: AppState): string | null {
  const c = canonical(s);
  const r = simulateSpeaker(c, { file: speakerFileCurve(c) });
  const networks = c.speaker.ways.map((w) => w.network);
  const ampW = ampWOf(c);
  const list = partsList(r, networks, ampW, "exact");
  return list.length ? partsCsv(list, r.ways.map((w) => w.name), ampW, "exact") : null;
}

/** System › Parts › Export .csv: shown when a way has a passive network. */
export const partsCsvFormat: ExportFormat = {
  id: "parts-csv",
  group: "build",
  label: "Parts list",
  ext: ".csv",
  icon: "download",
  help: "",
  scope: "workspace",
  shown: (s) => canonical(s).speaker.ways.some((w) => w.network.length > 0),
  run({ state }) {
    const text = partsCsvText(state);
    return text ? { files: [{ name: "crossover-parts.csv", data: text, type: "text/csv" }] } : "No crossover parts yet.";
  },
};
