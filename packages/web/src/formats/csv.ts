import { coilLabel, driveLabel, prGroupLabels, type Design } from "../sim.ts";
import type { AppState } from "../state.ts";
import { oneLine, type Motion } from "@sbg/engine";
import { excursionFactor } from "../chartProps.ts";
import { safeName, type ExportFormat } from "./types.ts";
import { allWays, canonical, wayCount, wayCountLabel, wayName } from "../speaker.ts";
import { boxSummary } from "../wayStyle.ts";
import { projectName } from "./project.ts";
import { csvCell } from "./csvCell.ts";

/** One line on how the designs are driven and filtered (the forum posts and the CSV header). */
export function subtitle(state: AppState): string {
  const parts = [driveLabel(state) + coilLabel(state)];
  if (state.isobaric) parts.push(`${state.drivers} isobaric pair${state.drivers > 1 ? "s" : ""}`);
  else if (state.drivers > 1) parts.push(`${state.drivers} drivers (${state.wiring})`);
  if (state.highPass.on) parts.push(`${state.highPass.order * 6} dB/oct high-pass at ${state.highPass.freq} Hz`);
  if (state.speaker.ways[state.speaker.viewWay ?? 0]?.network.some((p) => !p.off)) parts.push("crossover parts");
  if (state.roomGain.mode === "curve") parts.push(`room curve "${state.roomGain.curve?.name ?? ""}" added`);
  else if (state.roomGain.mode !== "off") parts.push(`${state.roomGain.mode === "car" ? "cabin" : "room"} gain from ${(34320 / (2 * state.roomGain.length_cm)).toFixed(0)} Hz`);
  parts.push(state.xmax_mm > 0 ? `Xmax ${state.xmax_mm} mm` : "Xmax not set");
  if (state.compare) parts.push(`compared with ${state.compare.driverName} (dashed)`);
  return parts.join(" · ");
}

/** A share's title: the driver, or with 2+ ways "3-way: woofer · mid · tweeter" by their drivers. */
export function shareTitle(state: AppState): string {
  if (wayCount(state) < 2) return state.driverName;
  return `${wayCountLabel(state)}-way: ${allWays(state)
    .map((v) => v.driverName.trim() || "unnamed driver")
    .join(" · ")}`;
}

/** A share's one line under the title: as subtitle(), or with 2+ ways each way's box and the crossover. */
export function shareSubtitle(state: AppState): string {
  const s = canonical(state);
  if (wayCount(s) < 2) return subtitle(state);
  const xo = s.speaker.ways;
  const ways = allWays(s).map((v, i) => {
    const host = xo[i]!.sharesBoxWith ? xo.findIndex((w) => w.id === xo[i]!.sharesBoxWith) : -1;
    return `${wayName(s, i)} ${boxSummary(v, xo[i]!.inSpeaker, host >= 0 ? wayName(s, host).toLowerCase() : undefined)}`;
  });
  const c = s.speaker.crossover;
  const preset = typeof c.preset === "string" ? c.preset : "LR4";
  const points = Array.isArray(c.points) ? (c.points as unknown[]).filter((p): p is number => typeof p === "number" && p > 20) : [];
  const at = points.length ? ` at ${points.map((hz) => (hz >= 1000 ? `${Number((hz / 1000).toPrecision(2))} kHz` : `${Math.round(hz)} Hz`)).join(" / ")}` : "";
  return [driveLabel(state), ...ways, `${preset} crossover${at}`].join(" · ");
}

/** Every curve of every design, one row per frequency. Opens in Excel / Sheets / LibreOffice. */
export function curvesCsv(state: AppState, designs: Design[]): string {
  if (designs.length === 0) return "";
  const vel = state.settings.velocity === "rms" ? "RMS" : "peak";
  // Excursion as Settings shows it (one way peak, peak-to-peak or RMS); always mm here, like the rest of the CSV.
  const ex = state.settings.excursion;
  const xk = excursionFactor(ex);
  const xt = ex === "pp" ? "peak-to-peak" : ex === "rms" ? "RMS" : "peak";
  const mm = (a: Float64Array | null) => a && (xk === 1 ? a : a.map((v) => v * xk));
  const cols: { head: string; data: Float64Array }[] = [];
  for (const { design: d, label, result: r } of designs) {
    const add = (what: string, data: Float64Array | null) => data && cols.push({ head: `${label}: ${what}`, data });
    add("SPL (dB)", r.spl);
    add(`Cone excursion (mm ${xt})`, mm(r.excursionMm));
    const motion = (who: string, m: Motion) => {
      add(`${who} velocity (m/s ${xt})`, mm(m.velocity_ms));
      add(`${who} acceleration (m/s² ${xt})`, mm(m.accel_ms2));
      add(`${who} force, moving mass × acceleration (N ${xt})`, mm(m.forceN));
    };
    motion("Cone", r.coneMotion);
    if (r.prGroups && (r.prGroups.length > 1 || d.kind === "bandpass")) {
      const names = prGroupLabels(d);
      r.prGroups.forEach((g, k) => add(`PR excursion, ${names[k] ?? `group ${k + 1}`} (mm ${xt})`, mm(g.excursionMm)));
      r.prGroups.forEach((g, k) => motion(`PR ${names[k] ?? `group ${k + 1}`}`, g.motion));
    } else {
      add(`PR excursion (mm ${xt})`, mm(r.prExcursionMm));
      if (r.prGroups?.[0]) motion("PR", r.prGroups[0].motion);
    }
    add(d.kind === "bandpass" ? `Front port velocity (m/s ${vel})` : `Port velocity (m/s ${vel})`, r.portVelocity);
    add(`Rear port velocity (m/s ${vel})`, r.rearPortVelocity);
    add("Impedance (ohm)", r.impedanceOhm);
    add("Impedance phase (deg)", r.impedancePhaseDeg);
    add("Group delay (ms)", r.groupDelayMs);
    add("Max SPL (dB)", r.maxSpl);
    add("Max drive power (W, before filter and EQ)", r.maxPowerW);
    add("Amp volts at max SPL (V RMS)", r.ampAtMax.volts);
    add("Amp current at max SPL (A RMS)", r.ampAtMax.amps);
    add("Amp power at max SPL (W)", r.ampAtMax.watts);
    if (r.airHd2) {
      add("Air distortion HD2 (%)", r.airHd2);
      add("Air distortion HD2 (dBc)", r.airHd2.map((v) => 20 * Math.log10(v / 100)));
      add("Air distortion HD2 at max SPL (%)", r.airHd2AtMax);
      if (r.airModel === "spring") add("Box air compression dV/Vb (%)", r.airCompression && r.airCompression.map((v) => v * 100));
    }
  }
  const q = (s: string) => csvCell(s, true);
  const freq = designs[0]!.result.freq;
  const lines = [
    q(`# ${oneLine(state.driverName)}, ${subtitle(state)}, 1 m half space, air: ${state.settings.air === "custom" ? `${state.settings.airConditions.temp_C} °C, ${state.settings.airConditions.humidity_pct} % RH, ${state.settings.airConditions.pressure_hPa} hPa` : state.settings.air}`),
    ["Frequency (Hz)", ...cols.map((c) => c.head)].map(q).join(","),
  ];
  for (let i = 0; i < freq.length; i++) {
    lines.push([freq[i]!.toFixed(3), ...cols.map((c) => (Number.isFinite(c.data[i]!) ? c.data[i]!.toPrecision(6) : ""))].join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

export const csvFormat: ExportFormat = {
  id: "csv",
  group: "sim",
  label: "Spreadsheet",
  ext: ".csv",
  icon: "table",
  help: "Every curve of the chosen boxes, one row per frequency. Opens in Excel, Google Sheets or LibreOffice.",
  scope: "designs",
  run({ state, designs }, ids) {
    const picked = designs.filter((d) => ids.includes(d.design.id));
    const csv = curvesCsv(state, picked);
    if (!csv) return "Pick at least one box.";
    return { files: [{ name: `${safeName(projectName(state))}.csv`, data: csv, type: "text/csv" }] };
  },
};
