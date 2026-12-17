// #1304: System's first open reuses the sum Checks' worker already worked out on the other tabs,
// instead of running every way on the page. Only when it is that very project's sum.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Curve } from "@sbg/engine";
import { keptSimFor, silentKeyOf, speakerChecksSim, type KeptSpeakerSim } from "../src/speakerChecks.ts";
import { setWayXo } from "../src/speaker.ts";
import { DEFAULT_STATE } from "../src/state.ts";

const none = () => null;
const s = DEFAULT_STATE;
const kept = (): KeptSpeakerSim => ({ s, silent: "", curves: {}, sim: speakerChecksSim(s, none, new Set()) });

test("#1304: the kept sum is System's for the same project, muted ways, curves and no angles", () => {
  const k = kept();
  assert.equal(keptSimFor(k, s, new Set(), none, []), k.sim);
});

test("#1304: anything else runs System's own sum", () => {
  const k = kept();
  assert.equal(keptSimFor(null, s, new Set(), none, []), null);
  // Another project (an edit since), even one equal in value: only the very state counts.
  assert.equal(keptSimFor(k, setWayXo(s, 0, { level_db: -1 }), new Set(), none, []), null);
  assert.equal(keptSimFor(k, { ...s }, new Set(), none, []), null);
  // A way muted since.
  const id = s.speaker.ways[0]?.id ?? "w1";
  assert.equal(keptSimFor(k, s, new Set([id]), none, []), null);
  // System's vertical angles aren't in Checks' sum.
  assert.equal(keptSimFor(k, s, new Set(), none, [15, -15]), null);
  // A curve that arrived since (a way's FRD was still loading).
  const frd = { f: [100], v: [90] } as unknown as Curve;
  const withFile = setWayXo(s, 0, { source: { ...s.speaker.ways[0]!.source, frd: "f1" } });
  const k2: KeptSpeakerSim = { ...kept(), s: withFile, curves: { f1: null } };
  assert.equal(keptSimFor(k2, withFile, new Set(), () => frd, []), null);
  assert.equal(keptSimFor(k2, withFile, new Set(), none, []), k2.sim);
});

test("silentKeyOf ignores order", () => {
  assert.equal(silentKeyOf(new Set(["b", "a"])), silentKeyOf(new Set(["a", "b"])));
});

test("useSpeakerChecks keeps the sum it works out while rendering, for System (#1468, from #1563 nit 1)", async () => {
  const { createElement } = await import("react");
  const { renderToString } = await import("react-dom/server");
  const { useSpeakerChecks } = await import("../src/speakerChecks.ts");
  const run = (on: boolean) => {
    const ref: { current: KeptSpeakerSim | null } = { current: null };
    let shown: unknown;
    // No worker (make → null): the sum is worked out in the render (the synchronous path).
    const Probe = () => ((shown = useSpeakerChecks(on, s, new Set(), none, 0, () => null, ref)), null);
    renderToString(createElement(Probe));
    return { ref, shown };
  };
  const { ref, shown } = run(true);
  assert.ok(ref.current, "kept is filled on the first render");
  assert.equal(ref.current.s, s);
  assert.equal(ref.current.silent, silentKeyOf(new Set()));
  assert.equal(ref.current.sim, shown, "the very sum the hook returns");
  assert.deepEqual(ref.current.sim, speakerChecksSim(s, none, new Set()));
  // What System asks for that project is that sum.
  assert.equal(keptSimFor(ref.current, s, new Set(), none, []), ref.current.sim);
  // Off: nothing is worked out or kept.
  const off = run(false);
  assert.equal(off.ref.current, null);
  assert.equal(off.shown, null);
});
