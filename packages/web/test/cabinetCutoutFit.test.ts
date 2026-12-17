// #1106: a cabinet the app sizes itself never trips the cut list's "driver cutout needs … across"
// warning: the sizer (frontMinimum) and the cut list use one margin and one cutout.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCutOf } from "../src/buildCut.ts";
import { dimensionsFor } from "../src/sim.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

const none = new Map();

test("#1106: one driver of 8-18 inches, with and without a cutout in the database: the sized cabinet fits it", () => {
  for (const inch of [8, 10, 12, 15, 18]) {
    // Effective cone diameter about 0.8 × the nominal size; a real cutout about 0.9 × it.
    const sd = Math.PI * ((inch * 2.54 * 0.8) / 2) ** 2;
    for (const cutout of [0, Math.round(inch * 25.4 * 0.9)]) {
      for (const kind of ["sealed", "vented", "pr"] as const) {
        const d = DEFAULT_STATE.designs.find((x) => x.kind === kind)!;
        for (const vb of [15, 40, 110, 200]) {
          const s0: AppState = { ...DEFAULT_STATE, ts: { ...DEFAULT_STATE.ts, sd_cm2: sd }, volume: { ...DEFAULT_STATE.volume, link: d.id, driverCutout_mm: cutout } };
          for (const proportions of ["keep", "golden"] as const) {
            const v = dimensionsFor(s0, { ...d, vb_l: vb } as typeof d, vb, proportions);
            if (!v) continue;
            const cut = buildCutOf({ ...s0, volume: v }, "box", none, none, sd);
            assert.equal(cut.kind, "cut");
            const warnings = cut.kind === "cut" ? cut.c.warnings : [];
            const bad = warnings.filter((w) => /driver cutout (needs \d+ mm across|is wider than the baffle)/.test(w));
            assert.deepEqual(bad, [], `${inch}" ${kind} ${vb} L cutout ${cutout} (${proportions}): ${v.width_cm} × ${v.height_cm} cm`);
          }
        }
      }
    }
  }
});

test("#1106: a project whose box in the speaker isn't linked yet is checked in the cabinet Build would size", async () => {
  const { asBuilt, buildFindingsOf } = await import("../src/buildCut.ts");
  const pr = DEFAULT_STATE.designs.find((x) => x.kind === "pr")!;
  // A 15" driver (cutout estimated from its cone) in a 110 L PR box, the calculator still at its unlinked default.
  const sd = Math.PI * ((15 * 2.54 * 0.8) / 2) ** 2;
  const s: AppState = {
    ...DEFAULT_STATE,
    ts: { ...DEFAULT_STATE.ts, sd_cm2: sd },
    designs: DEFAULT_STATE.designs.map((d) => (d.id === pr.id ? { ...d, vb_l: 110 } : d)),
    volume: { ...DEFAULT_STATE.volume, link: "none" },
    speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) },
  };
  const cutout = (issues: { detail: string }[]) => issues.filter((i) => /driver cutout needs \d+ mm across/.test(i.detail));
  assert.ok(cutout(buildFindingsOf(s, "box", none, sd)).length > 0, "the unlinked default box is too narrow (the bug's case)");
  assert.equal(asBuilt(s).volume.link, pr.id);
  assert.deepEqual(cutout(buildFindingsOf(asBuilt(s), "box", none, sd)), []);
  // Already linked: unchanged.
  const linked = asBuilt(s);
  assert.equal(asBuilt(linked), linked);
});

test("#1282: a 12″ (RSS315HO-4, 146 mm deep) in a 12.8 L sealed box: the sized cabinet carries the driver, a little over the volume", async () => {
  const { readFileSync } = await import("node:fs");
  const { withDriver } = await import("../src/assistant.ts");
  const { driverFromRecord } = await import("../src/library.ts");
  const { frontMinimum } = await import("../src/placement.ts");
  const { volumeFor } = await import("../src/sim.ts");
  const p = "dayton-audio/rss315ho-4";
  const s0 = withDriver(DEFAULT_STATE, driverFromRecord(p, JSON.parse(readFileSync(new URL(`../../../drivers/${p}.json`, import.meta.url), "utf8"))));
  const d = { ...s0.designs.find((x) => x.kind === "sealed")!, vb_l: 12.8 };
  const min = frontMinimum(s0)!;
  for (const proportions of ["keep", "golden"] as const) {
    const v = dimensionsFor(s0, d, 12.8, proportions)!;
    assert.ok(v.width_cm >= min.width_cm && v.height_cm >= min.height_cm, `${proportions}: ${v.width_cm} × ${v.height_cm} cm, needs ${min.width_cm} × ${min.height_cm}`);
    // Room for the magnet behind the front, and no more than that: the nearest box to 12.8 L.
    assert.ok(v.depth_cm * 10 >= 2 * v.wall_mm + s0.volume.driverDepth_mm, `${proportions}: depth ${v.depth_cm} cm`);
    const net = volumeFor({ ...s0, volume: v }, d).net_l;
    assert.ok(net > 12.8 && net < 15, `${proportions}: ${net.toFixed(1)} L`);
    const cut = buildCutOf({ ...s0, volume: v }, "box", none, none, s0.ts.sd_cm2!);
    const bad = cut.kind === "cut" ? cut.c.warnings.filter((w) => /driver cutout (needs \d+ mm across|is wider than the baffle)/.test(w)) : [];
    assert.deepEqual(bad, [], proportions);
  }
  // Until Build's box is linked (#1251) the charts use the 12.8 L set: Checks says Build makes more,
  // and offers its volume; at that volume there's nothing to say.
  const { cabinetIssues } = await import("../src/checksBuild.ts");
  const { asBuilt: asBuiltOf } = await import("../src/sim.ts");
  const unlinked = { ...s0, designs: s0.designs.map((x) => (x.id === d.id ? d : x)), volume: { ...s0.volume, link: "none" } };
  const withBox = { ...unlinked, speaker: { ...unlinked.speaker, ways: unlinked.speaker.ways.map((w) => ({ ...w, inSpeaker: d.id })) } };
  const issue = cabinetIssues(withBox).find((i) => i.kind === "section_small");
  assert.ok(issue, "a Checks issue");
  assert.match(issue.title, /12\.8 L can't be built round its driver/);
  assert.equal(issue.actions?.[0]?.id, "use_vb");
  const least = issue.actions![0]!.data as number;
  assert.ok(least > 12.8 && least < 15, String(least));
  const used = { ...withBox, designs: withBox.designs.map((x) => (x.id === d.id ? { ...x, vb_l: least } : x)) };
  assert.deepEqual(cabinetIssues(used).filter((i) => i.kind === "section_small"), []);
  // The text's litres round as Build's Net volume does; "Use" rounds up (#1581). Over a range of
  // board thicknesses (each a different least box) some net volumes end in .x1–.x4, where the two differ.
  let differ = 0;
  for (let wall = 12; wall <= 20; wall = Math.round((wall + 0.1) * 10) / 10) {
    const dv = d;
    const st = { ...withBox, volume: { ...withBox.volume, wall_mm: wall } };
    const row = cabinetIssues(st).find((i) => i.kind === "section_small");
    if (!row) continue;
    const net = volumeFor(asBuiltOf(st), dv).net_l;
    assert.match(row.detail!, new RegExp(`Build makes ${net.toFixed(1).replace(".", "\\.")} L`), `${wall} mm: net ${net}`);
    assert.equal(row.actions![0]!.data, Math.ceil(net * 10) / 10);
    if (net.toFixed(1) !== (Math.ceil(net * 10) / 10).toFixed(1)) differ++;
  }
  assert.ok(differ > 0, "a size where rounding up and to nearest differ");
  // Linked, the charts use what's built: nothing to say.
  const { asBuilt } = await import("../src/sim.ts");
  assert.deepEqual(cabinetIssues(asBuilt(withBox)).filter((i) => i.kind === "section_small"), []);
});
