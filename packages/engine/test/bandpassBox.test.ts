import { test } from "node:test";
import assert from "node:assert/strict";
import { bandpassBox, CONE_ROOM_MM, type BandpassBoxInput } from "../src/bandpassBox.ts";

// A 12" in a 4th-order box: rear chamber 400 × 500 × 450 outside, 18 mm walls; 30 L front, one 100 mm port.
const BASE: BandpassBoxInput = {
  width: 400,
  height: 500,
  depth: 450,
  wall: 18,
  order: "4",
  drivers: { count: 1, cutout: 282, frame: 310, above: 40, takes_l: 0.4 },
  front: { vb_l: 30, opening: { kind: "port", count: 1, diameter: 110, length: 250, takes_l: (Math.PI / 4) * 0.11 ** 2 * 0.25 * 1000 } },
};

test("the front chamber sits on the rear one: its height comes from its volume and the box's inside", () => {
  const b = bandpassBox(BASE);
  const Wi = 364, Di = 414;
  const takes = 0.4 + BASE.front.opening!.takes_l;
  const h = Math.ceil(((30 + takes) * 1e6) / (Wi * Di));
  assert.equal(b.frontInside.height, h);
  assert.equal(b.outside.height, 500 + h + 18);
  assert.equal(b.dividerTop, 500);
  assert.ok(Math.abs(b.frontNet_l - 30) < 0.15, `front net ${b.frontNet_l}`);
  assert.deepEqual(b.rearInside, { width: Wi, height: 464, depth: Di });
  assert.deepEqual(b.cut.warnings, []);
});

test("cut list: the outside panels span the whole cabinet, the divider fits inside, the driver cutout is in the divider", () => {
  const b = bandpassBox(BASE);
  const by = (n: string) => b.cut.panels.find((p) => p.name === n)!;
  const Ht = b.outside.height;
  assert.deepEqual([by("Front (baffle)").a, by("Front (baffle)").b], [Ht, 400]);
  assert.deepEqual([by("Sides").a, by("Sides").b], [Ht - 36, 414]);
  assert.deepEqual([by("Divider").a, by("Divider").b], [414, 364]);
  const drv = b.cut.holes.find((h) => h.name === "Driver cutout")!;
  assert.match(drv.where, /^Divider/);
  assert.deepEqual(drv.at, [{ x: 200, y: 225 }]);
  const port = b.cut.holes.find((h) => /^Port/.test(h.name))!;
  assert.equal(port.where, "Front, into the front chamber");
  // In the middle of the front chamber, measured from the outside top.
  assert.equal(port.at![0]!.y, Math.round(18 + b.frontInside.height / 2));
});

test("the inside volume is the two chambers and the divider", () => {
  const b = bandpassBox(BASE);
  const inside = (b.set.cavity.profile[2]![0] - b.set.cavity.profile[0]![0]) * (b.set.cavity.profile[2]![1] - b.set.cavity.profile[0]![1]) * (b.set.cavity.z1 - b.set.cavity.z0);
  const rear = 364 * 464 * 414, front = 364 * b.frontInside.height * 414, divider = 364 * 18 * 414;
  assert.equal(inside, rear + front + divider);
  const div = b.set.panels.find((p) => p.id === "bandpass-divider")!;
  assert.equal(div.holes!.length, 1);
  assert.deepEqual(div.holes![0]!.normal, [0, 1, 0]);
  assert.equal(div.holes![0]!.center[1], 500);
});

test("a small front chamber is made tall enough for the cone, with a warning that it holds more", () => {
  const b = bandpassBox({ ...BASE, front: { ...BASE.front, vb_l: 2 }, drivers: { ...BASE.drivers, above: 60 } });
  assert.ok(b.frontInside.height >= 60 + CONE_ROOM_MM);
  assert.ok(b.frontNet_l > 2);
  assert.match(b.cut.warnings.join(" "), /front chamber has to be \d+ mm tall \(the (cone|port)/);
});

test("6th order parallel: the rear chamber's port is on the front below the divider", () => {
  const rear = { kind: "port" as const, count: 1, diameter: 110, length: 200, takes_l: 1.9 };
  const b = bandpassBox({ ...BASE, order: "6p", rear });
  const holes = b.cut.holes.filter((h) => /^Port/.test(h.name));
  assert.deepEqual(holes.map((h) => h.where), ["Front, into the front chamber", "Front, into the rear chamber"]);
  assert.equal(holes[1]!.at![0]!.y, Math.round(b.outside.height - (18 + 464 / 2)));
  assert.equal(b.set.panels.find((p) => p.id === "baffle")!.holes!.length, 2);
});

test("6th order series: the rear chamber's port goes through the divider", () => {
  const rear = { kind: "port" as const, count: 1, diameter: 80, length: 600, takes_l: 1 };
  const b = bandpassBox({ ...BASE, order: "6s", rear });
  const h = b.cut.holes.find((x) => /^Port/.test(x.name) && /^Divider/.test(x.where))!;
  assert.ok(h);
  assert.equal(b.set.panels.find((p) => p.id === "bandpass-divider")!.holes!.length, 2);
  // 600 mm is longer than the 464 mm rear chamber.
  assert.match(b.cut.warnings.join(" "), /rear chamber's port \(600 mm\) is longer than the rear chamber is tall/);
});

test("4th order: no rear opening, whatever is passed", () => {
  const b = bandpassBox({ ...BASE, rear: { kind: "port", count: 1, diameter: 80, length: 100, takes_l: 1 } });
  assert.equal(b.cut.holes.filter((h) => /rear chamber/.test(h.where)).length, 0);
});

test("drivers that don't fit side by side on the divider: two rows when it's deep enough, else a warning", () => {
  const two = bandpassBox({ ...BASE, width: 500, depth: 720, drivers: { ...BASE.drivers, count: 2 } });
  assert.equal(new Set(two.driverAt.map((a) => a.y)).size, 2);
  assert.doesNotMatch(two.cut.warnings.join(" "), /divider/);
  const tight = bandpassBox({ ...BASE, drivers: { ...BASE.drivers, count: 2 } });
  assert.match(tight.cut.warnings.join(" "), /2 drivers don't fit on the divider/);
});

test("walls thicker than the box: a RangeError", () => {
  assert.throws(() => bandpassBox({ ...BASE, wall: 250 }), RangeError);
});

test("FreeCAD: the macro has the divider with its driver hole", async () => {
  const { freecadMacro } = await import("../src/freecad.ts");
  const text = freecadMacro(bandpassBox(BASE).set, { name: "BP" });
  assert.match(text, /Divider/);
});
