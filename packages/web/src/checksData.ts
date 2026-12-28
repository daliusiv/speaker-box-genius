/**
 * Checks from each way's driver data, crossover parts and stuffing (plan: Checks, #798): T/S still
 * missing, a dome with no maker's FRD (an ideal piston up top), a dome's Le that looks wrong, a
 * network that misses what its role needs, stuffing packed too tight or filling a tuned box.
 * Ids: `<kind>:<way id>` (or `<kind>:<way id>:<design id>` for a box, `:<n>` for one of several).
 */
import type { Issue, IssueGroup } from "./checks.ts";
import { titleOf } from "./checks.ts";
import { networkWarnings } from "./partsList.ts";
import { solveDriver } from "./sim.ts";
import { allWays, canonical, pistonOnly, PISTON_ABOVE_HZ, unusualDomeLe, wayName } from "./speaker.ts";
import type { AppState } from "./state.ts";
import { outdatedCurves, type CurvesNote } from "./dbCurves.ts";
import { BEST_MAX_GL } from "./stuffing.ts";
import { TS_PARAMS } from "@sbg/engine";

/**
 * A way above the lowest with no crossover parts yet (canonical project): driven full range its
 * limits say nothing about the finished speaker, so Checks asks for the crossover instead.
 */
export function noCrossover(s: AppState, k: number): boolean {
  const x = s.speaker.ways[k];
  return !!x && k > 0 && s.speaker.ways.length > 1 && !x.network.some((p) => !p.off);
}

/** The same by way id, on any view of the project: a way with no crossover yet gets no limit notes either (#1178). */
export function noCrossoverWay(s: AppState, id: string): boolean {
  const c = canonical(s);
  return noCrossover(c, c.speaker.ways.findIndex((x) => x.id === id));
}

export function dataIssues(project: AppState, curvesOf?: (driverId: string) => CurvesNote | undefined): Issue[] {
  const s = canonical(project);
  const views = allWays(s);
  const out: Issue[] = [];
  // Datasheet curves the database has traced again since this design took them (#1085).
  const outdated = curvesOf ? outdatedCurves(s, curvesOf) : new Map<number, string>();
  views.forEach((v, k) => {
    const x = s.speaker.ways[k];
    if (!x) return;
    const name = wayName(s, k);
    const way: IssueGroup = { kind: "way", id: x.id, label: `${name} · Driver` };
    const missing = solveDriver(v).missing;
    // A way played from the maker's files needs no T/S to be heard.
    if (missing.length && x.source.kind === "sim")
      out.push({
        id: `missing_ts:${x.id}`,
        kind: "missing_ts",
        tone: "missing",
        group: way,
        title: "T/S still needed",
        detail: `Still needed to simulate the ${name.toLowerCase()}: ${missing.map((p) => TS_PARAMS[p].label).join(", ")} (or enough other parameters to work them out). Type them from the datasheet, or use the maker's FRD/ZMA.`,
        actions: [{ id: "show_driver", label: "Edit T/S" }],
      });
    if (pistonOnly(s, k))
      out.push({
        id: `piston:${x.id}`,
        kind: "piston",
        tone: "missing",
        group: way,
        title: `Piston model above ${PISTON_ABOVE_HZ / 1000} kHz`,
        detail: "The simulation doesn't know the dome's bumps, its faceplate or breakup: load the maker's FRD (and ZMA), or trace the curve from the datasheet, before designing the crossover on it.",
        actions: [
          { id: "way_files", label: "Load FRD/ZMA…" },
          { id: "way_trace", label: "Trace from the datasheet…" },
        ],
      });
    if (outdated.has(k))
      out.push({
        id: `curves_updated:${x.id}`,
        kind: "curves_updated",
        tone: "warn",
        group: { kind: "way", id: x.id, label: `${name} · Response data` },
        title: `Newer datasheet curves for the ${name.toLowerCase()}`,
        detail: `The database has a better trace of the ${v.driverName || "driver"} datasheet than the one this design was made with. The design keeps the curves it was made with until you switch.`,
        actions: [{ id: "use_curves", label: "Use the new curves" }],
      });
    if (unusualDomeLe(v))
      out.push({
        id: `le_dome:${x.id}`,
        kind: "le_dome",
        tone: "warn",
        group: way,
        title: "Le unusual for a dome",
        detail: `Le ${v.le_mh} mH is unusual for a dome (most are under 0.1 mH) and rolls the top end off early: check the datasheet, or fit it from the maker's impedance file.`,
        actions: [{ id: "show_driver", label: "Edit T/S" }],
      });
    if (noCrossover(s, k))
      out.push({
        id: `no_crossover:${x.id}`,
        kind: "no_crossover",
        tone: "missing",
        group: { kind: "crossover", id: x.id, label: `${name} · Crossover` },
        title: `${name} has no crossover yet`,
        detail: `Without a filter the ${name.toLowerCase()} would get the whole signal, bass included, so its excursion isn't checked yet: it is once the way has its crossover parts.`,
        actions: [{ id: "show_system", label: "Open the crossover" }],
        where: "checked once it has a filter",
      });
    else
      // One way can carry parts too (a coil in line on a subwoofer): its values are checked the same.
      networkWarnings(s.speaker.ways.length > 1 ? x.role : "single", x.network).forEach((w, n) =>
        out.push({
          id: `network:${x.id}:${n}`,
          kind: "network",
          tone: "warn",
          group: { kind: "crossover", id: x.id, label: `${name} · Crossover` },
          title: titleOf(w),
          detail: w,
          actions: [{ id: "show_system", label: "Show its parts" }],
        }),
      );
    for (const d of v.designs) {
      const st = d.stuffing;
      if (!d.on || !st || st.mode !== "fill") continue;
      const box: IssueGroup = { kind: "box", id: `${x.id}:${d.id}`, label: `${name} · ${d.name}` };
      if (st.gL > BEST_MAX_GL)
        out.push({
          id: `stuffing_pack:${x.id}:${d.id}`,
          kind: "stuffing_pack",
          tone: "warn",
          group: box,
          title: "Stuffing packed too tight",
          detail: `${st.gL} g/L: past about ${BEST_MAX_GL} g/L the fibres pack together and stop working; the gain shrinks, and around 40–50 g/L a box acts smaller than empty.`,
          value: { now: st.gL, worse: "up", text: `${st.gL} g/L`, show: (g) => `${g} g/L` },
          actions: [{ id: "show_box", label: "Show the stuffing" }],
          designIds: [d.id],
        });
      if (d.kind === "vented" || d.kind === "pr")
        out.push({
          id: `stuffing_tuning:${x.id}:${d.id}`,
          kind: "stuffing_tuning",
          tone: "warn",
          group: box,
          title: "Filling lowers the tuning",
          detail: `Filling a ${d.kind === "pr" ? "passive radiator" : "ported"} box lowers its tuning and softens the ${d.kind === "pr" ? "radiators'" : "port's"} output. Lining the walls is the usual choice; if you fill it, measure the tuning and ${d.kind === "pr" ? "adjust the added mass" : "recut the port"}.`,
          actions: [{ id: "show_box", label: "Show the stuffing" }],
          designIds: [d.id],
        });
    }
  });
  return out;
}
