import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { build, keyOf, nameOf, picks, seedOf } from "./appMatrix/cases.ts";
import { fullSet } from "./appMatrix/fullSet.ts";
import { KNOWN_SEQUENCES, type AnyRule } from "./appMatrix/known.ts";
import { digestOf, runCase } from "./appMatrix/run.ts";
import { actionSequence } from "./appMatrix/sequences.ts";

/**
 * The app matrix's tier T2 (#1575): from every sixth of the matrix's cases (appMatrix.test.ts is
 * tier T1), 5 to 20 seeded random user actions through the app's own state functions
 * (appMatrix/sequences.ts), the cheap rules (A, 36, 39) after every action and every rule on the
 * project the sequence ends with. A file of its own so `pnpm test` runs it beside T1 (scripts/test.ts SLOW).
 *
 * KNOWN_SEQUENCES holds, by `seq:<case key>`, the rules a sequence breaks today. APP_MATRIX=<n> as
 * in T1 (KNOWN is for the default). APP_MATRIX_DUMP=<file> writes every broken sequence's key and
 * rules to <file> with `-sequences` before its extension (T1 writes <file>).
 */
const DEFAULT_SAMPLE = 60;
const SAMPLE = process.env.APP_MATRIX ? Number(process.env.APP_MATRIX) : DEFAULT_SAMPLE;

test("app matrix, action sequences: the cheap rules after every action, every rule at the end", async () => {
  const bad: string[] = [];
  const now = new Map<string, AnyRule[]>();
  for (const p of picks(SAMPLE).filter((_, i) => i % 6 === 0)) {
    const key = `seq:${keyOf(p)}`;
    const seed = seedOf(key);
    const out: [AnyRule, string][] = [];
    let steps: string[] = [];
    // A crash is this case's own broken rule: the other sequences still run (#1799).
    try {
      const q = actionSequence(build(p), seed);
      steps = q.steps;
      out.push(...q.broken);
      if (!out.length) {
        const r = runCase(q.state);
        out.push(...(await fullSet(q.state, r)));
        // Rule 3: the same sequence again ends with the same result.
        if (digestOf(runCase(actionSequence(build(p), seed).state)) !== digestOf(r)) out.push(["same", "the same sequence again gives another result"]);
      }
    } catch (e) {
      out.push(["throws", (e as Error).stack?.split("\n").slice(0, 3).join(" | ") ?? String(e)]);
    }
    const rules = [...new Set(out.map(([x]) => x))];
    if (rules.length) now.set(key, rules);
    const unknown = out.filter(([x]) => !KNOWN_SEQUENCES[key]?.includes(x));
    if (unknown.length)
      bad.push(
        `${nameOf(p)} [${key}], after ${steps.join(" → ")}\n    ${unknown
          .slice(0, 4)
          .map(([x, t]) => `${x}: ${t}`)
          .join("\n    ")}`,
      );
  }
  const dump = process.env.APP_MATRIX_DUMP;
  if (dump)
    writeFileSync(
      dump.replace(/(\.[^./]*)?$/, (ext) => `-sequences${ext}`),
      JSON.stringify(Object.fromEntries(now), null, 1),
    );
  assert.equal(bad.length, 0, `${bad.length} sequence(s) break a rule, such as:\n  ${bad.slice(0, 5).join("\n  ")}`);
  if (SAMPLE !== DEFAULT_SAMPLE) return;
  const fixed = Object.entries(KNOWN_SEQUENCES)
    .filter(([k, rules]) => rules.some((x) => !now.get(k)?.includes(x)))
    .map(([k]) => k);
  assert.deepEqual(fixed, [], "these sequences hold now for a rule KNOWN_SEQUENCES lists: take it off");
});
