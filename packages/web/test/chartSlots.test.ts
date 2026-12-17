import { test } from "node:test";
import assert from "node:assert/strict";
import { CHART_GROUPS, defaultSlots, parseSlots, pickSlot, resolveSlots, slotPlace, type ChartKey } from "../src/chartSlots.ts";

const all = new Set<ChartKey>(CHART_GROUPS.flatMap((g) => g.charts.map((c) => c.key)));

test("slots start as response, excursion, max SPL and impedance; the old tab pick seeds the third", () => {
  assert.deepEqual(defaultSlots(), ["response", "excursion", "maxspl", "impedance"]);
  assert.deepEqual(defaultSlots("port"), ["response", "excursion", "port", "impedance"]);
  assert.deepEqual(defaultSlots("impedance"), ["response", "excursion", "impedance", "maxspl"]);
  // The phones' Excursion tab and anything unknown fall back to Max SPL.
  assert.deepEqual(defaultSlots("excursion"), defaultSlots());
  assert.deepEqual(defaultSlots("nonsense"), defaultSlots());
});

test("saved slots read back only when they're four known charts", () => {
  assert.deepEqual(parseSlots('["response","excursion","port","delay"]'), ["response", "excursion", "port", "delay"]);
  assert.equal(parseSlots('["response","excursion"]'), null);
  assert.equal(parseSlots('["response","excursion","port","bogus"]'), null);
  assert.equal(parseSlots("not json"), null);
  assert.equal(parseSlots(null), null);
});

test("a slot whose chart this project doesn't have shows the first chart no slot shows", () => {
  const sealedOnly = new Set<ChartKey>(["response", "excursion", "maxspl", "impedance", "delay", "transient"]);
  // Port speed (no ported box) → the first chart in menu order that no slot holds: Max SPL.
  assert.deepEqual(resolveSlots(["response", "excursion", "port", "impedance"], sealedOnly), ["response", "excursion", "maxspl", "impedance"]);
  // A chart in two slots shows once.
  assert.deepEqual(resolveSlots(["response", "response", "maxspl", "impedance"], all), ["response", "excursion", "maxspl", "impedance"]);
  assert.deepEqual(resolveSlots(["response", "excursion", "maxspl", "impedance"], all), ["response", "excursion", "maxspl", "impedance"]);
});

test("picking a chart another slot shows swaps the two", () => {
  const slots: ChartKey[] = ["response", "excursion", "maxspl", "impedance"];
  assert.deepEqual(pickSlot(slots, slots, 2, "impedance"), ["response", "excursion", "impedance", "maxspl"]);
  assert.deepEqual(pickSlot(slots, slots, 0, "excursion"), ["excursion", "response", "maxspl", "impedance"]);
  assert.deepEqual(pickSlot(slots, slots, 2, "port"), ["response", "excursion", "port", "impedance"]);
  // One per row shows three: the fourth slot keeps its chart.
  assert.deepEqual(pickSlot(slots, slots.slice(0, 3), 2, "delay"), ["response", "excursion", "delay", "impedance"]);
});

test("slot places read naturally", () => {
  assert.equal(slotPlace(1, 2), "top right");
  assert.equal(slotPlace(3, 2), "bottom right");
  assert.equal(slotPlace(2, 1), "third");
});

test("System (#1021, #1273): the schematic then VituixCAD's charts by default; a pick swaps; cone excursion only when a way has Xmax", async () => {
  const { defaultSystemSlots, parseSystemSlots, SYSTEM_KEYS } = await import("../src/chartSlots.ts");
  type K = (typeof SYSTEM_KEYS)[number];
  const d = defaultSystemSlots();
  assert.deepEqual(d, ["schematic", "response", "delay", "spin", "filter", "impedance"]);
  const all = new Set<K>(SYSTEM_KEYS);
  assert.deepEqual(resolveSlots<K>(d, all, SYSTEM_KEYS), d);
  // Excursion into slot 3 (Power & DI out); Filter into slot 1 swaps with Response.
  assert.deepEqual(pickSlot<K>(d, d, 3, "excursion"), ["schematic", "response", "delay", "excursion", "filter", "impedance"]);
  assert.deepEqual(pickSlot<K>(d, d, 1, "filter"), ["schematic", "filter", "delay", "spin", "response", "impedance"]);
  // One way, no network, no filter: the schematic still leads; Filter's slot shows the first chart not shown.
  const oneWay = new Set<K>(SYSTEM_KEYS.filter((k) => k !== "filter"));
  assert.deepEqual(resolveSlots<K>(d, oneWay, SYSTEM_KEYS), ["schematic", "response", "delay", "spin", "excursion", "impedance"]);
  // A saved Excursion with no Xmax on any way: the first chart not shown takes its place.
  const saved: K[] = ["response", "excursion", "spin", "filter", "dir_hor", "impedance"];
  const noX = new Set<K>(SYSTEM_KEYS.filter((k) => k !== "excursion"));
  assert.deepEqual(resolveSlots<K>(saved, noX, SYSTEM_KEYS), ["response", "schematic", "spin", "filter", "dir_hor", "impedance"]);
  assert.deepEqual(parseSystemSlots(JSON.stringify(d)), d);
  assert.equal(parseSystemSlots('["response","delay"]'), null);
  assert.equal(parseSystemSlots('["response","delay","spin","filter","dir_hor","maxspl"]'), null);
});

test("System's loading cards (#1128): the shown slots' charts in their places, not the off-axis ones", async () => {
  const { systemLoadingSlots } = await import("../src/chartSlots.ts");
  // Default: schematic, response, delay, spin, filter, impedance.
  assert.deepEqual(systemLoadingSlots(null), [
    { key: "schematic", slot: 0 },
    { key: "response", slot: 1 },
    { key: "delay", slot: 2 },
    { key: "filter", slot: 4 },
    { key: "impedance", slot: 5 },
  ]);
  const saved = JSON.stringify(["impedance", "off_axis", "response", "excursion", "dir_ver", "filter"]);
  assert.deepEqual(
    systemLoadingSlots(saved).map((s) => s.key),
    ["impedance", "response", "excursion", "filter"],
  );
  // Unreadable saved slots: the defaults.
  assert.deepEqual(systemLoadingSlots("nonsense"), systemLoadingSlots(null));
});

test("System has the schematic for every project, one way with no parts and no curves included (#1568)", async () => {
  const { availableSystemCharts, defaultSystemSlots, SYSTEM_KEYS } = await import("../src/chartSlots.ts");
  const none = availableSystemCharts({ filter: false, excursion: false, delay: false, impedance: false });
  assert.ok(none.has("schematic"));
  assert.equal(resolveSlots(defaultSystemSlots(), none, SYSTEM_KEYS)[0], "schematic");
  // Only these four wait for something to draw.
  assert.deepEqual(SYSTEM_KEYS.filter((k) => !none.has(k)).sort(), ["delay", "excursion", "filter", "impedance"]);
  for (const k of ["filter", "excursion", "delay", "impedance"] as const) {
    const one = availableSystemCharts({ filter: false, excursion: false, delay: false, impedance: false, [k]: true });
    assert.deepEqual(SYSTEM_KEYS.filter((x) => one.has(x) && !none.has(x)), [k]);
  }
});
