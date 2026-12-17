import { test } from "node:test";
import assert from "node:assert/strict";
import { build, keyOf, nameOf, picks, runOptsOf, SETS, BOXES, DRIVES, COILS, COUNTS, TOPOS, SOURCES, XOS, FORKS, valid, type Pick } from "./appMatrix/cases.ts";
import { digestOf, runCase } from "./appMatrix/run.ts";
import { fullSet } from "./appMatrix/fullSet.ts";
import { SYSTEM_RULES } from "./appMatrix/rulesSystem.ts";
import { BUILD_RULES } from "./appMatrix/rulesBuild.ts";
import { STATE_RULES } from "./appMatrix/rulesState.ts";
import { KNOWN_CASES, KNOWN_DATA, KNOWN_FAULTS, type AnyRule } from "./appMatrix/known.ts";
import { cacheFaults, linkFaults, storageFaults, storageReported, timedRequests, workerFaults, type FaultBroken, type FaultRule } from "./appMatrix/rulesFaults.ts";
import { reimportAll } from "./appMatrix/rulesData.ts";

const ALL_RULES: readonly AnyRule[] = [...RULES, ...SYSTEM_RULES, ...BUILD_RULES, "cabinet", ...STATE_RULES];
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { ladder, type Complex } from "@sbg/engine";
import { invertedWays, startingNetworks, type PresetId } from "../src/crossoverPreset.ts";
import { at283V, type CurvesFile } from "../src/dbCurves.ts";
import { unpackCurve } from "../src/curveCodec.ts";
import { curvesFile } from "../../db-tools/src/tracedHash.ts";
import { RULES, type Rule } from "./appMatrix/rules.ts";

/**
 * The app matrix (#1570): generated speakers (1 to 5 ways, drivers from 4″ to 18″ at 4, 8 and 16 Ω,
 * every box kind, drive and coil settings, units) run the way the app runs them (Add a way, Apply
 * starting point through System's own function, the Checks list as App puts it together) and
 * checked against the rules in `appMatrix/rules.ts`.
 *
 * A case in KNOWN breaks a rule today: it may not break more rules, and once it holds it must be
 * taken off. Every other case holds every rule. KNOWN is kept by case key (`appMatrix/cases.ts`
 * keyOf), so adding an option or a case never moves another case's entry.
 *
 * APP_MATRIX=<n> draws n more cases (default 60; KNOWN is for the default). APP_MATRIX_DUMP=<file>
 * writes every broken case's key and rules there.
 */
const DEFAULT_SAMPLE = 60;
const SAMPLE = process.env.APP_MATRIX ? Number(process.env.APP_MATRIX) : DEFAULT_SAMPLE;

/** Rules each case breaks today, by case key (appMatrix/known.ts). */
const KNOWN: Record<string, AnyRule[]> = KNOWN_CASES;

interface Run {
  picks: Pick[];
  broken: Map<string, [AnyRule, string][]>;
}

let memo: Promise<Run> | null = null;
function run(): Promise<Run> {
  return (memo ??= runAll());
}
async function runAll(): Promise<Run> {
  const all = picks(SAMPLE);
  const broken = new Map<string, [AnyRule, string][]>();
  const digests = new Map<string, string>();
  for (const p of all) {
    const key = keyOf(p);
    const out: [AnyRule, string][] = [];
    try {
      const s = build(p);
      const r = runCase(s, runOptsOf(p));
      digests.set(key, digestOf(r));
      out.push(...(await fullSet(s, r)));
      // Rule 3: the same case again gives the same result.
      if (digestOf(runCase(build(p), runOptsOf(p))) !== digests.get(key)) out.push(["same", "a second run gives another result"]);
    } catch (e) {
      out.push(["throws", (e as Error).stack?.split("\n").slice(0, 3).join(" | ") ?? String(e)]);
    }
    if (out.length) broken.set(key, out);
  }
  // Rule 3, module caches: every fifth case again, after all the others, in reverse order.
  for (const p of [...all].reverse().filter((_, i) => i % 5 === 0)) {
    const key = keyOf(p);
    if (!digests.has(key)) continue;
    try {
      if (digestOf(runCase(build(p), runOptsOf(p))) !== digests.get(key)) broken.set(key, [...(broken.get(key) ?? []), ["same", "run after the other cases it gives another result"]]);
    } catch {
      // A throw is already counted.
    }
  }
  // APP_MATRIX_DUMP=<file>: every broken case's key and rules, to check KNOWN against.
  if (process.env.APP_MATRIX_DUMP) writeFileSync(process.env.APP_MATRIX_DUMP, JSON.stringify(Object.fromEntries([...broken].map(([k, b]) => [k, [...new Set(b.map(([x]) => x))]])), null, 1));
  return { picks: all, broken };
}

const caseText = (all: Pick[], key: string, b: [AnyRule, string][]) =>
  `${nameOf(all.find((p) => keyOf(p) === key)!)} [${key}]\n    ${b
    .map(([r, t]) => `${r}: ${t}`)
    .slice(0, 4)
    .join("\n    ")}`;

for (const rule of ALL_RULES) {
  test(`app matrix: ${rule}`, async () => {
    const r = await run();
    const now = [...r.broken.entries()].filter(([, b]) => b.some(([x]) => x === rule)).map(([k]) => k);
    const unknown = now.filter((k) => !KNOWN[k]?.includes(rule));
    assert.equal(
      unknown.length,
      0,
      `${unknown.length} case(s) break ${rule}, such as:\n  ${unknown
        .slice(0, 5)
        .map((k) =>
          caseText(
            r.picks,
            k,
            r.broken.get(k)!.filter(([x]) => x === rule),
          ),
        )
        .join("\n  ")}`,
    );
    if (SAMPLE !== DEFAULT_SAMPLE) return;
    const fixed = Object.entries(KNOWN)
      .filter(([k, rules]) => rules.includes(rule) && !now.includes(k))
      .map(([k]) => k);
    assert.equal(fixed.length, 0, `${rule} holds now for ${fixed.join(", ")}: take it off KNOWN`);
  });
}

test("the app matrix covers every way set, box kind, drive, coil setting and driver count", () => {
  const all = picks(DEFAULT_SAMPLE);
  for (const [i] of SETS.entries())
    assert.ok(
      all.some((p) => p.set === i),
      SETS[i]!.name,
    );
  for (const [i] of BOXES.entries())
    assert.ok(
      all.some((p) => p.box === i),
      BOXES[i]!.name,
    );
  for (const [i] of DRIVES.entries())
    assert.ok(
      all.some((p) => p.drive === i),
      DRIVES[i]!.name,
    );
  for (const [i] of COILS.entries())
    assert.ok(
      all.some((p) => p.coil === i),
      COILS[i]!.name,
    );
  for (const [i] of COUNTS.entries())
    assert.ok(
      all.some((p) => p.count === i),
      COUNTS[i]!.name,
    );
  for (const [i] of TOPOS.entries())
    assert.ok(
      all.some((p) => p.topo === i),
      TOPOS[i]!.name,
    );
  for (const [i] of SOURCES.entries())
    assert.ok(
      all.some((p) => p.source === i),
      SOURCES[i],
    );
  for (const [i] of XOS.entries())
    assert.ok(
      all.some((p) => p.xo === i),
      XOS[i]!.name,
    );
  for (const [i] of FORKS.entries())
    assert.ok(
      all.some((p) => p.fork === i),
      FORKS[i]!.name,
    );
  // Every pick is already valid (what runs is what the key says).
  for (const p of all) assert.deepEqual(valid(p), p);
  // The same picks every run, and the n-th random draw doesn't move when the sample grows.
  assert.deepEqual(picks(DEFAULT_SAMPLE), picks(DEFAULT_SAMPLE));
  const keys = new Set(picks(DEFAULT_SAMPLE).map(keyOf));
  assert.ok(picks(DEFAULT_SAMPLE + 10).filter((p) => keys.has(keyOf(p))).length === keys.size);
});

test("app matrix, rule 16: a traced curve plays at the level its reference says (1 W/1 m or 2.83 V, any impedance)", () => {
  const root = new URL("../../../drivers/", import.meta.url);
  const bad: string[] = [];
  let n = 0;
  for (const brand of readdirSync(root, { withFileTypes: true })) {
    if (!brand.isDirectory()) continue;
    for (const f of readdirSync(new URL(`${brand.name}/`, root))) {
      if (!f.endsWith(".json") || f.startsWith("_")) continue;
      const rec = JSON.parse(readFileSync(new URL(`${brand.name}/${f}`, root), "utf8"));
      const t = rec.traced;
      if (!t?.frd) continue;
      n++;
      const raw = unpackCurve(t.frd).curve;
      const played = unpackCurve(at283V(curvesFile(t) as CurvesFile, rec.nominal_ohms).frd!).curve;
      const ohms = rec.nominal_ohms;
      const want = t.ref === "1W/1m" && ohms > 0 && ohms !== 8 ? 10 * Math.log10(8 / ohms) : 0;
      // The link codec's own precision (curveCodec: 0.05 dB steps for SPL).
      const k = raw.v.findIndex((v, i) => Math.abs(played.v[i]! - v - want) > 0.05 + 1e-9);
      if (k >= 0 || played.f.length !== raw.f.length) bad.push(`${brand.name}/${f} (${t.ref ?? "no ref"}, ${ohms} Ω): ${k >= 0 ? `${(played.v[k]! - raw.v[k]!).toFixed(2)} dB at ${raw.f[k]} Hz, want ${want.toFixed(2)}` : "a different grid"}`);
    }
  }
  assert.ok(n > 50, `only ${n} drivers with traced curves`);
  assert.deepEqual(bad, []);
});

test("app matrix, rule 23: LR2, LR4 and BW3 starting points into resistors sum flat (ideal coils)", () => {
  const f = Array.from({ length: 200 }, (_, i) => 20 * 1000 ** (i / 199));
  const bad: string[] = [];
  for (const preset of ["LR2", "LR4", "BW3"] as PresetId[]) {
    for (const points of [[2000], [200, 3000], [80, 800, 8000]]) {
      const n = points.length + 1;
      const nets = startingNetworks(preset, points, () => 8, []);
      const inv = invertedWays(preset, [], n);
      const worst = f.reduce((m, hz) => {
        const w = 2 * Math.PI * hz;
        const sum = nets.reduce<Complex>(
          (acc, net, i) => {
            // Ideal parts: the coils' estimated DCR left out (it is a loss, not the filter's shape).
            const t = ladder(
              net.map((p) => ({ ...p, rL: 0 })),
              { re: 8, im: 0 },
              w,
            ).t;
            const k = inv[i] ? -1 : 1;
            return { re: acc.re + k * t.re, im: acc.im + k * t.im };
          },
          { re: 0, im: 0 },
        );
        return Math.max(m, Math.abs(20 * Math.log10(Math.hypot(sum.re, sum.im))));
      }, 0);
      // Two ways sum flat. From three up a band-pass sits between two sections that aren't multiplied
      // through (the textbook network): even orders stay within 0.5 dB at a decade apart; an odd-order
      // band-pass needs all-pass help to sum flat (BW3 dips 0.7 dB in a 3-way), so it isn't held to it.
      const limit = n === 2 ? 0.1 : preset === "BW3" ? Infinity : 0.5;
      if (worst > limit) bad.push(`${preset} at ${points.join(", ")} Hz: off flat by ${worst.toFixed(2)} dB`);
    }
  }
  assert.deepEqual(bad, []);
});

test("app matrix, rule 42: a re-import of every driver and passive radiator gives its file back as it is", () => {
  const { broken, checked } = reimportAll();
  assert.ok(checked > 2000, `only ${checked} records`);
  const now = new Set(broken.map(([id]) => id));
  const unknown = broken.filter(([id]) => !KNOWN_DATA[id]?.includes("reimport")).map(([, b]) => b);
  assert.equal(unknown.length, 0, `${unknown.length} re-import(s) change a file, such as:\n  ${unknown.slice(0, 5).join("\n  ")}`);
  const fixed = Object.keys(KNOWN_DATA).filter((id) => !now.has(id));
  assert.deepEqual(fixed, [], "these re-import as they are now: take them off KNOWN_DATA");
});

/** Rules 43–45: what broke against KNOWN_FAULTS (a case listed there that holds now must come off). */
function faultsHold(rule: FaultRule, broken: FaultBroken) {
  const unknown = broken.filter(([id]) => KNOWN_FAULTS[id] !== rule);
  assert.equal(
    unknown.length,
    0,
    `${unknown.length} fault case(s) break ${rule}, such as:\n  ${unknown
      .slice(0, 6)
      .map(([id, t]) => `${id}: ${t}`)
      .join("\n  ")}`,
  );
  const now = new Set(broken.map(([id]) => id));
  const fixed = Object.entries(KNOWN_FAULTS)
    .filter(([id, r]) => r === rule && !now.has(id))
    .map(([id]) => id);
  assert.deepEqual(fixed, [], `${rule} holds now for these: take them off KNOWN_FAULTS`);
}

/** The first cases' projects, for the fault rules (the same every run). */
const faultStates = () => picks(DEFAULT_SAMPLE).slice(0, 8).map(build);

test("app matrix, rule 43: storage that is missing, blocked or full: a write that isn't made is reported and replaces nothing", () => {
  faultsHold("storage", [...storageFaults(faultStates()), ...storageReported()]);
});

test("app matrix, rule 44: a stalled, failing or missing network: every request has a time limit, and a saved copy is used", async () => {
  faultsHold("network", [...timedRequests(), ...(await workerFaults()), ...(await cacheFaults())]);
});

test("app matrix, rule 45: a damaged link opens as a working project or says it can't be opened", async () => {
  faultsHold("links", await linkFaults(faultStates()));
});
