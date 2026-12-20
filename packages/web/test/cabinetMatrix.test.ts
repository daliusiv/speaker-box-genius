import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "./cabinetCases.ts";
import { check, planKey } from "./cabinetChecks.ts";
import { CABINETS, caseOf, ordersOf, picks } from "./cabinetMatrix.ts";
import { BUILD_RULES, buildRules } from "./appMatrix/rulesBuild.ts";
import { frontChecksOf } from "../src/checksAll.ts";
import { buildIssues, cabinetIssues } from "../src/checksBuild.ts";
import { buildKind } from "../src/buildKind.ts";
import type { AppState } from "../src/state.ts";

/** Build's own Checks rows for a project (the front's and the cabinet's), for the app matrix's Build rules. */
function buildChecks(s: AppState) {
  const front = frontChecksOf(s, buildKind(s).kind, new Map());
  return [...buildIssues(s, front.offFront, front.frameClashes, front.motorRoom), ...cabinetIssues(s)].map((i) => ({ ...i, state: "open" as const }));
}

/**
 * Build's one cabinet over a generated matrix of speakers (#1190): 1 to 5 ways (a 2.5-way and an MTM
 * among them), added lowest first, highest first and shuffled; sealed, ported and passive-radiator
 * boxes on the front, back and sides; every Built as; cabinets with the depth, the height or nothing
 * worked out, narrow, wide, tight, with a sealed space below, in 12, 18 and 25 mm board; drivers
 * where Layout puts them and pinned close together.
 *
 * Every case is checked against the rules in cabinetChecks.ts (chambers, boards, volumes,
 * cut list = 3D view = FreeCAD, the main space's air, a stable plan). A rule in KNOWN is one the
 * matrix found broken when the test was written: it may not get worse, and once fixed it must be
 * taken off the list. Every other rule holds for every case.
 *
 * The app matrix's Build rules (appMatrix/rulesBuild.ts, #1574: frames on the front, the front's
 * size, frames vs boxes, MTM, cutouts, the link) run here too: this is where Build's options vary.
 *
 * CABINET_MATRIX=<n> draws n more cases at random (default 150; the known counts are for the default).
 */
const DEFAULT_SAMPLE = 150;
const SAMPLE = process.env.CABINET_MATRIX ? Number(process.env.CABINET_MATRIX) : DEFAULT_SAMPLE;

const RULES = [
  "throws", "stable", "order", "own-air", "bounds", "boards", "apart", "flag", "vb", "air-pocket", "air-neck",
  "panels", "spare-divider", "freecad", "holes", "hole-blocked", "vents", "3d-overlap", "3d-view",
  ...BUILD_RULES,
] as const;
type Rule = (typeof RULES)[number];

/** Rules broken today, with how many of the default matrix's cases break them (#1190 lists each with its fix). */
const KNOWN: Partial<Record<Rule, number>> = {
  // #1231: a subwoofer forced to a box in a 12 mm cabinet, its box 65 cm over the woofer's (Checks says that overlap);
  // the neck the two leave together has no row of its own. Main breaks it too with the cabinet 1.1 cm taller, as #1693 makes it.
  "air-neck": 1,
};

interface Run {
  cases: number;
  broken: Map<Rule, string[]>;
}

let memo: Run | null = null;
function run(): Run {
  if (memo) return memo;
  const broken = new Map<Rule, string[]>();
  const note = (rule: string, text: string) => {
    assert.ok((RULES as readonly string[]).includes(rule), `unknown rule ${rule}`);
    broken.set(rule as Rule, [...(broken.get(rule as Rule) ?? []), text]);
  };
  const all = picks(SAMPLE);
  for (const [n, p] of all.entries()) {
    const c = caseOf(p);
    const seen = new Set<string>();
    const once = (rule: string, text: string) => {
      if (seen.has(rule)) return;
      seen.add(rule);
      note(rule, `${c.name}: ${text}`);
    };
    try {
      // The cabinet: the front the app makes for these ways, changed as the case says; the same for every order.
      const front = build(c).volume;
      const cabinet = { width_cm: front.width_cm, height_cm: front.height_cm, ...CABINETS[p.cabinet]!.of(front) };
      const keys = new Set<string>();
      for (const order of ordersOf(c.ways.length, 7 + n)) {
        const s = build({ ...c, cabinet }, order);
        keys.add(JSON.stringify(planKey(s)));
        if (!order.every((x, i) => x === i)) continue;
        // The plain case of each way set also gets the 3D view's frames (slow: a few cases only).
        const plain = p.boxes === 1 && p.built === 0 && p.cabinet === 0 && p.pin === 0;
        for (const b of check(s, { frames: plain }).broken) once(/^\[([\w-]+)\]/.exec(b)![1]!, b.replace(/^\[[\w-]+\] /, ""));
        for (const [rule, text] of buildRules(s, buildChecks(s))) once(rule, text);
      }
      if (keys.size > 1) once("order", "the plan depends on the order the ways were added in");
    } catch (e) {
      once("throws", (e as Error).stack?.split("\n").slice(0, 3).join(" | ") ?? String(e));
    }
  }
  memo = { cases: all.length, broken };
  return memo;
}

const some = (list: string[]) => `${list.length} case(s), such as:\n  ${list.slice(0, 5).join("\n  ")}`;

for (const rule of RULES) {
  const known = KNOWN[rule];
  test(`one cabinet, the matrix: ${rule}${known ? " (known broken, #1190: may not get worse)" : ""}`, () => {
    const r = run();
    const list = r.broken.get(rule) ?? [];
    if (known === undefined) return assert.equal(list.length, 0, some(list));
    if (SAMPLE !== DEFAULT_SAMPLE) return;
    assert.ok(list.length <= known, `${rule} got worse: ${known} cases before, now ${some(list)}`);
    assert.ok(list.length > 0, `${rule} holds for every case now: take it off KNOWN`);
  });
}

test("the matrix covers every way count, box kind, Built as and cabinet", () => {
  const all = picks(DEFAULT_SAMPLE).map(caseOf);
  assert.ok(all.length >= 300, `${all.length} cases`);
  for (const n of [1, 2, 3, 4, 5]) assert.ok(all.some((c) => c.ways.length === n), `${n} ways`);
  for (const what of ["sealed", "ported", "pr", "none"]) assert.ok(all.some((c) => c.ways.some((w) => w.box === what)), what);
  for (const wall of ["back", "sides"]) assert.ok(all.some((c) => c.ways.some((w) => w.wall === wall)), wall);
  for (const as of ["main", "section", "box"]) assert.ok(all.some((c) => c.ways.some((w) => w.builtAs === as)), as);
  assert.ok(all.some((c) => c.ways.some((w) => w.shares)) && all.some((c) => c.ways.some((w) => w.drivers === 2)), "a 2.5-way and an MTM");
  assert.ok(all.some((c) => c.pinGap_cm !== undefined), "pinned drivers");
  // The same picks every run.
  assert.deepEqual(picks(DEFAULT_SAMPLE), picks(DEFAULT_SAMPLE));
});
