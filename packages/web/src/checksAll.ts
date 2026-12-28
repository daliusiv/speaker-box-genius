/**
 * The Checks list, as App puts it together from each way's run, Build's front and findings, the data
 * notes and System's sum. Plain functions, so the list can be worked out without the app on the page
 * (the app matrix test, #1571).
 */
import { applyAccepted, limitIssues, scopeIssues, scopeOf, type CheckedIssue, type Issue, type Scope } from "./checks.ts";
import { buildIssues, cabinetIssues, lineFoldIssues, portIssues } from "./checksBuild.ts";
import { dataIssues, noCrossover } from "./checksData.ts";
import type { CurvesNote } from "./dbCurves.ts";
import type { Mechanics } from "./driverMechanics.ts";
import type { Clearance, FrameClash } from "./frames.ts";
import { clearancesOf, frameClashesOf, frontOf, offBaffleOf } from "./frontGeometry.ts";
import { portContext, portFixOf, refitPort } from "./portContext.ts";
import { shortName } from "./shortName.ts";
import { airLimitOf, portLimitOf, ratedDriveOf, type Design } from "./sim.ts";
import { allWays, canonical, wayName } from "./speaker.ts";
import type { AppState } from "./state.ts";
import { ventIssues } from "./ventChecks.ts";

/** One way's boxes as Checks sees them: which one counts, and whether the way is silent (no crossover yet). */
export interface CheckWay {
  k: number;
  id: string;
  label: string;
  view: AppState;
  designs: Design[];
  scope: Scope;
  silent: boolean;
}

/** Each way's run (its view and simulated boxes) as Checks sees it; compared boxes are left out. */
export function checkWaysOf(stored: AppState, runs: readonly { k: number; view: AppState; designs: readonly Design[] }[]): CheckWay[] {
  const canon = canonical(stored);
  return runs.map(({ k, view, designs: all }) => {
    const ds = all.filter((d) => !d.compare);
    return {
      k,
      id: stored.speaker.ways[k]?.id ?? String(k),
      label: wayName(stored, k),
      view,
      designs: ds,
      scope: scopeOf(ds.map((d) => d.design.id), canon.speaker.ways[k]?.inSpeaker),
      silent: noCrossover(canon, k),
    };
  });
}

/** Driver cutouts off the front (multi-way, or a line's or a board's front, #874), frames that clash (#836) and the room behind each motor (#837). */
export function frontChecksOf(stored: AppState, builtKind: string, mech: ReadonlyMap<string, Mechanics | null>): { offFront: ReturnType<typeof offBaffleOf>; frameClashes: FrameClash[]; motorRoom: Clearance[] } {
  const tryOr = <T>(f: () => T, or: T): T => {
    try {
      return f();
    } catch {
      return or;
    }
  };
  const offFront =
    stored.speaker.ways.length < 2 && builtKind === "box"
      ? []
      : tryOr(() => {
          const { W, H, ways } = frontOf(stored);
          return offBaffleOf({ ways }, allWays(stored), W, H);
        }, []);
  return { offFront, frameClashes: tryOr(() => frameClashesOf(stored, mech), []), motorRoom: tryOr(() => clearancesOf(stored, mech), []) };
}

export interface CheckInput {
  stored: AppState;
  ways: readonly CheckWay[];
  front: ReturnType<typeof frontChecksOf>;
  /** The cut list's and the 3D view's notes (buildFindingsOf). */
  buildFindings: readonly Issue[];
  curvesOf?: (driverId: string) => CurvesNote | undefined;
  /** System's sum (systemIssues). */
  systemFindings: readonly Issue[];
  /** Findings only a mounted screen works out (pasted values), by source. */
  reported?: readonly Issue[];
}

/** Every issue in the project, scoped to the boxes that count, with the accepted ones marked. */
export function checkIssuesOf(p: CheckInput): CheckedIssue[] {
  const { stored } = p;
  const all = [
    ...p.ways.flatMap((w) => {
      const way = { id: w.id, label: w.label };
      const limits = w.silent
        ? []
        : limitIssues({
            way,
            boxes: w.designs.map((d) => ({ id: d.design.id, name: shortName(d.label), color: d.color, result: d.result, portFix: portFixOf(w.view, w.designs, d) })),
            state: w.view,
            portLimit: portLimitOf(w.view),
            airLimit: airLimitOf(w.view),
            counted: w.scope.mode === "picked" ? w.scope.id : null,
            rated: w.k === 0 ? ratedDriveOf(stored) : null,
          });
      // The way's ports: fit and flares (the cabinet from Build when the box is the one in the speaker).
      const inSpeaker = w.k === 0 ? stored.speaker.ways[0]?.inSpeaker : undefined;
      const ports = w.designs.flatMap((d) => {
        const ctx = portContext(w.view, w.designs, d.design.id, inSpeaker);
        return portIssues(way, d.design, d.color, d.vb_l, {
          internalMax_cm: ctx.internalMax_cm,
          inside_cm: ctx.inside_cm,
          portWall: ctx.portWall,
          bentStart_cm: ctx.bentStart_cm,
          legs: ctx.legs,
          own: !!ctx.own_cm,
          folds: !!ctx.fold,
          canRefit: () => refitPort(w.view, d) !== null,
        });
      });
      // Lines that can't be folded as set (#900: counted with the line's card closed too).
      const folds = lineFoldIssues(way, w.view, w.designs.map((d) => d.design));
      return [...limits, ...ports, ...folds];
    }),
    ...buildIssues(stored, p.front.offFront, p.front.frameClashes, p.front.motorRoom),
    ...ventIssues(stored),
    ...cabinetIssues(stored),
    ...p.buildFindings,
    ...dataIssues(stored, p.curvesOf),
    ...p.systemFindings,
    ...(p.reported ?? []),
  ];
  const scoped = scopeIssues(all, new Map(p.ways.map((w) => [w.id, w.scope] as [string, Scope])));
  // One id is one row: a line's fold warning, which the cut list gives too (#1970). The one that counts stays, in the
  // line's words: its row knows the driver's depth (#1983).
  const once = scoped.flatMap((i, n) => {
    const same = scoped.filter((x) => x.id === i.id);
    if (same.length < 2) return [i];
    return scoped.indexOf(same.find((x) => !x.alt) ?? same[0]!) === n ? [{ ...i, title: same[0]!.title, detail: same[0]!.detail }] : [];
  });
  return applyAccepted(once, stored.speaker.accepted);
}
