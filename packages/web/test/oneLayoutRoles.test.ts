// One layout (#727, step #733): ways are named by what the driver does; the first way can be any
// role; a lower way can be added under the first (it becomes the project's top level).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addWay, removeWay, roleOfType, ROLE_NAME, rolesOk, setRole, wayCount, wayName, WAY_ROLES } from "../src/speaker.ts";
import { DEFAULT_STATE, decodeState, encodeState, type AppState } from "../src/state.ts";
import { WAY_COLOR, WAY_LETTER } from "../src/wayStyle.ts";
import { CONTEXT } from "../src/telemetrySchema.ts";

const ok = <T>(r: T | string): T => {
  if (typeof r === "string") throw new Error(r);
  return r;
};
const roles = (s: AppState) => s.speaker.ways.map((w) => w.role);

test("every role has a name, a colour and a letter", () => {
  for (const r of WAY_ROLES) {
    assert.ok(ROLE_NAME[r], r);
    assert.match(WAY_COLOR[r], /^#[0-9a-f]{6}$/, r);
    assert.ok(WAY_LETTER[r], r);
  }
  assert.equal(new Set(Object.values(WAY_LETTER)).size, WAY_ROLES.length, "letters tell the ways apart");
});

test("the driver's database type names its way", () => {
  assert.equal(roleOfType("subwoofer"), "subwoofer");
  assert.equal(roleOfType("woofer"), "woofer");
  assert.equal(roleOfType("midbass"), "midbass");
  assert.equal(roleOfType("full-range"), "fullrange");
  assert.equal(roleOfType("midrange"), "mid");
  assert.equal(roleOfType("tweeter"), "tweeter");
  for (const t of ["car-audio", "other", undefined, "nonsense"]) assert.equal(roleOfType(t), "driver", String(t));
});

test("rank: Subwoofer < Woofer = Driver < Mid-bass < Full-range < Mid < Tweeter < Super-tweeter", () => {
  assert.ok(rolesOk(["subwoofer", "woofer", "midbass", "fullrange", "mid"]));
  assert.ok(rolesOk(["subwoofer", "fullrange"]));
  assert.ok(rolesOk(["fullrange", "tweeter"]));
  assert.ok(rolesOk(["driver", "tweeter"]));
  assert.ok(rolesOk(["driver", "woofer"]), "a 2.5-way: the second is a woofer");
  assert.ok(!rolesOk(["woofer", "driver"]), "only a woofer repeats a rank");
  assert.ok(!rolesOk(["mid", "fullrange"]));
  assert.ok(!rolesOk(["tweeter", "subwoofer"]));
});

test("the first way can be any role, and is named by it", () => {
  for (const r of WAY_ROLES) {
    const s = ok(setRole(DEFAULT_STATE, 0, r));
    assert.equal(wayName(s, 0), ROLE_NAME[r]);
    assert.deepEqual(decodeState(encodeState(s))!.speaker.ways[0]!.role, r, "kept in links");
  }
});

test("a lower way goes under the first and takes the top level", () => {
  const fr = ok(setRole({ ...DEFAULT_STATE, driverName: "FR 4" }, 0, "fullrange"));
  const r = ok(addWay(fr, "subwoofer", { driverName: "Sub 12" }));
  assert.equal(r.index, 0);
  assert.deepEqual(roles(r.state), ["subwoofer", "fullrange"]);
  assert.equal(r.state.driverName, "Sub 12", "the top level is the new lowest way");
  assert.equal(r.state.speaker.others[0]!.driverName, "FR 4");
  assert.equal(r.state.baffle.on, true, "the second way turns the baffle step on");
  // Undone the other way round: removing the subwoofer brings the full-range back to the top.
  const back = removeWay(r.state, 0);
  assert.equal(back.driverName, "FR 4");
  assert.deepEqual(roles(back), ["fullrange"]);
  // A tweeter first, then its woofer.
  const tw = ok(setRole({ ...DEFAULT_STATE, driverName: "T1" }, 0, "tweeter"));
  const two = ok(addWay(tw, "woofer", { driverName: "W8" }));
  assert.deepEqual(roles(two.state), ["woofer", "tweeter"]);
  assert.equal(two.state.driverName, "W8");
  assert.equal(wayCount(two.state), 2);
});

test("a role the order forbids is refused, with the reason", () => {
  const s = ok(addWay(DEFAULT_STATE, "tweeter", { driverName: "T" })).state;
  assert.equal(typeof setRole(s, 0, "supertweeter"), "string");
  assert.equal(typeof setRole(s, 1, "subwoofer"), "string");
  assert.deepEqual(roles(ok(setRole(s, 0, "fullrange"))), ["fullrange", "tweeter"]);
  assert.equal(typeof addWay(s, "tweeter"), "string", "one tweeter");
});

test("usage context says how many ways (a count, never the design)", () => {
  assert.equal(CONTEXT.ways, "count");
});
