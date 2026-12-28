import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { check } from "./cabinetChecks.ts";
import { build as buildCabinetCase } from "./cabinetCases.ts";
import { CABINETS, caseOf } from "./cabinetMatrix.ts";
import { cabinetStep, setSpeakerVb } from "../src/cabinet.ts";
import { cabinetIssues } from "../src/checksBuild.ts";
import { framesOnOpen, withFrames } from "../src/driverFrames.ts";
import { cabinetPlan } from "../src/sections.ts";
import { decodeStateAny } from "../src/state.ts";
import { allWays, canonical, viewOf } from "../src/speaker.ts";

// The app matrix's designs that broke a rule in the nightly (#1684), with the drivers the nightly drew for
// them from the whole database then (DRIVERS): a new draw follows every driver added, and would be another
// design. Set before the matrix's modules load, which read it once.
process.env.APP_MATRIX_DRIVERS = "all";
const { SIZES, build, valid } = await import("./appMatrix/cases.ts");
const { pinDrivers } = await import("./appMatrix/drivers.ts");

const DRIVERS: Record<string, Parameters<typeof pinDrivers>[0]> = {
  "set5.variant1.box0.upper0.drive0.coil2.count0.units0.topo1.source3.xo10.fork14": { woofer: "18-sound/15mb1000", mid: "dayton-audio/dma80-4", tweeter: "sb-acoustics/sb29rdac-c000-4" },
  "set5.variant2.box0.upper0.drive0.coil2.count0.units1.topo1.xo13.fork11": { woofer: "dayton-audio/rs225p-8a", mid: "seas/exotic-f8-x1-04", tweeter: "sb-acoustics/sb29sdnc-c000-4" },
  "set5.variant2.box1.upper1.drive1.coil2.count0.units0.topo1.xo8.fork7": { woofer: "beyma/12mi100", mid: "seas/fa22rcz", tweeter: "sb-acoustics/sb26stcn-c000-4" },
  "set7.variant3.box1.upper1.drive1.coil2.count0.units0.source3.xo7.fork13": { subwoofer: "bc-speakers/18sw100-8ohm", woofer: "18-sound/8ntlw2500-8ohm", mid: "markaudio/chr-120", tweeter: "sb-acoustics/tw29rn-b" },
  "set7.variant2.box1.upper0.drive3.coil2.count0.units0.source3.xo4.fork14": { subwoofer: "dayton-audio/ss12-22", woofer: "bc-speakers/12fl64", mid: "lowther/pm6c-concert-aluminium-15", tweeter: "sb-acoustics/tw29txnwg-4" },
  "set8.variant0.box0.upper0.drive2.coil1.count0.units1.topo4.xo10.fork1": { subwoofer: "bc-speakers/18nbx100-8ohm", woofer: "bc-speakers/10nw76-4ohm", mid: "dayton-audio/pc68-8", tweeter: "sb-acoustics/tw29rn-8", supertweeter: "sb-acoustics/sb29sdac-c000-4" },
  "set7.variant0.box0.upper2.drive3.coil1.count0.units0.xo12": { subwoofer: "redcatt/21xr", woofer: "seas/u16rcy-p", mid: "dayton-audio/dsa90-8", tweeter: "sb-acoustics/tw29dn-b" },
  "set6.variant0.box2.upper1.drive3.coil2.count0.units0.xo6.fork1": { subwoofer: "hoqs/n185c", midbass: "beyma/6cx200nd-n", tweeter: "sb-acoustics/tw29b" },
  "set5.variant1.box2.upper2.drive1.coil0.count0.units1.source1.xo12.fork6": { woofer: "seas/w16nx001-e0049-08s", mid: "redcatt/30ff", tweeter: "dayton-audio/rst28a-4" },
  "set6.variant2.box2.upper1.drive0.coil0.count0.units0.xo14.fork10": { subwoofer: "volt/rv2550", midbass: "18-sound/6nmb420-8ohm", tweeter: "sb-acoustics/tw29bnwg-8" },
};

type AppPick = Parameters<typeof build>[0];
/** A project from its key (appMatrix/cases.ts keyOf). */
function ofKey(key: string, drivers = DRIVERS[key]!) {
  const p = Object.fromEntries(Object.keys(SIZES).map((k) => [k, 0])) as unknown as AppPick;
  for (const part of key.split(".")) {
    const [, name, n] = /^([a-z]+)(\d+)$/.exec(part)!;
    p[name as keyof AppPick] = Number(n);
  }
  pinDrivers(drivers);
  try {
    return build(valid(p));
  } finally {
    pinDrivers({});
  }
}
/** A project of the cabinet matrix from its pick: the way set, the boxes, Built as, the cabinet and the pinned drivers. */
function ofPick(set: number, boxes: number, built: number, cabinet: number, pin: number) {
  const c = caseOf({ set, boxes, built, cabinet, pin });
  const front = buildCabinetCase(c).volume;
  return buildCabinetCase({ ...c, cabinet: { width_cm: front.width_cm, height_cm: front.height_cm, ...CABINETS[cabinet]!.of(front) } });
}

test("#1687: a box two ways share is built round both ways' drivers, less both ways' displacement", () => {
  for (const key of [
    "set5.variant1.box0.upper0.drive0.coil2.count0.units0.topo1.source3.xo10.fork14",
    "set5.variant2.box0.upper0.drive0.coil2.count0.units1.topo1.xo13.fork11",
    "set5.variant2.box1.upper1.drive1.coil2.count0.units0.topo1.xo8.fork7",
  ]) {
    const s = ofKey(key);
    const plan = cabinetPlan(s)!;
    const ways = canonical(s).speaker.ways;
    const shared = ways.findIndex((w) => w.sharesBoxWith);
    const box = plan.spaces.find((sp) => sp.holds.includes(shared))!;
    const y = plan.places[shared]!.y_cm * 10, r = viewOf(s, shared).volume.driverCutout_mm / 2;
    assert.ok(r > 0 && y - r >= box.outer.y && y + r <= box.outer.y + box.outer.h, `${key}: the shared way's cutout is inside its box`);
    assert.deepEqual(check(s).broken, [], key);
  }
});

test("#1688: a box next to a section keeps a board at each end, the section the cabinet's whole depth, and no back stands just short of the cabinet's", () => {
  for (const key of ["set7.variant3.box1.upper1.drive1.coil2.count0.units0.source3.xo7.fork13", "set7.variant2.box1.upper0.drive3.coil2.count0.units0.source3.xo4.fork14", "set8.variant0.box0.upper0.drive2.coil1.count0.units1.topo4.xo10.fork1", "set7.variant0.box0.upper2.drive3.coil1.count0.units0.xo12"]) assert.deepEqual(check(ofKey(key)).broken, [], key);
  const picks: [number, number, number, number, number][] = [
    [7, 8, 3, 9, 0],
    [7, 3, 3, 0, 0],
    [8, 4, 5, 7, 0],
  ];
  for (const pick of picks) {
    const s = ofPick(...pick);
    assert.deepEqual(check(s).broken, [], pick.join("."));
    const plan = cabinetPlan(s)!, t = s.volume.wall_mm, Di = plan.spaces[0]!.inside.d;
    for (const sp of plan.spaces) if (sp.shape === "box" && !sp.open.back) assert.ok(Di - sp.outer.d >= t - 1, `${pick.join(".")}: way ${sp.way + 1}'s back is ${Di - sp.outer.d} mm from the cabinet's`);
  }
});

test("#1689: a tweeter with no box counts in the box it sits in once the boxes are in place", () => {
  for (const key of ["set6.variant0.box2.upper1.drive3.coil2.count0.units0.xo6.fork1", "set5.variant1.box2.upper2.drive1.coil0.count0.units1.source1.xo12.fork6", "set6.variant2.box2.upper1.drive0.coil0.count0.units0.xo14.fork10"]) {
    const s = ofKey(key);
    assert.deepEqual(check(s).broken, [], key);
    const plan = cabinetPlan(s)!;
    const top = canonical(s).speaker.ways.length - 1;
    assert.equal(plan.spaces.filter((sp) => sp.holds.includes(top)).length, 1, `${key}: in one space`);
  }
});

test("#1889: a depth held by a box that turns into a section a millimetre below says so", () => {
  // At 364 mm the mid's box is a section and the woofer has 36.9 L; at 365 it is a box again and the woofer has 50.6 for its 50.
  const made = ofKey("set7.variant0.box0.upper2.drive3.coil1.count0.units0.xo12", { subwoofer: "rcf/lf21n451", woofer: "dayton-audio/da135-8", mid: "sb-acoustics/sb16frpc25-7", tweeter: "dayton-audio/dc28f-8" });
  assert.deepEqual(check(made).broken, []);
  // The cabinet as it was sized before the datasheets' frames placed the drivers (#1975): the jump is at that size.
  const bare = withFrames(made, new Map(allWays(made).map((w) => [w.driverOrigin!, {}])));
  const s = cabinetStep(setSpeakerVb({ ...bare, volume: { ...bare.volume, height_cm: 112 } }, 2, 29.6));
  assert.deepEqual(check(s).broken, []);
  assert.deepEqual(cabinetPlan(s)!.floor, { mm: 365, why: "the boxes inside it" });
});

/** The ways whose boxes Checks' narrow passage rows name; each area is under the cone's it is held against. */
const passages = (s: ReturnType<typeof ofKey>) =>
  cabinetIssues(s)
    .filter((i) => i.kind === "cabinet_passage")
    .map((i) => {
      const [, area, cone] = /(\d+) cm² to reach the air beyond, less than its cone \((\d+) cm²\)/.exec(i.detail)!.map(Number);
      assert.ok(area! < cone!, i.detail);
      return canonical(s).speaker.ways.find((w) => i.id.endsWith(`:${w.id}`))!.role;
    });

test("#1867: a neck left by a board two boxes share has its narrow passage row", () => {
  const cases: [string, Parameters<typeof pinDrivers>[0], string][] = [
    ["set7.variant3.box0.upper0.drive0.coil2.count0.units1.source3.xo5.fork2", { subwoofer: "bc-speakers/21ds115-8ohm", woofer: "purifi/ptt8-0x08-nab-02", mid: "lii-song/fast-8", tweeter: "sb-acoustics/tw29b-b" }, "woofer"],
    ["set8.variant2.box1.upper0.drive3.coil1.count0.units1.xo6.fork1", { subwoofer: "sb-acoustics/sw26dac76-4", woofer: "18-sound/10w650-16ohm", mid: "sb-acoustics/mr16pnw-8", tweeter: "sb-acoustics/tw29rn-b-8", supertweeter: "dayton-audio/nd16fa-6" }, "mid"],
    ["set7.variant1.box0.upper0.drive3.coil2.count0.units0.source2.xo14.fork3", { subwoofer: "dayton-audio/rss390hf-4", woofer: "18-sound/12lw800", mid: "sb-acoustics/mr16p-4", tweeter: "purifi/ptt1-3t04-hag-10" }, "mid"],
  ];
  for (const [key, drivers, way] of cases) {
    const s = ofKey(key, drivers);
    assert.deepEqual(check(s).broken, [], key);
    assert.deepEqual(passages(s), [way], key);
  }
});

test("#1867: a passage that has its row gets no second one for the board above it", () => {
  // 5-way, all sealed: the woofer's box runs wall to wall, the mid-bass's stands on it.
  assert.deepEqual(passages(ofPick(8, 0, 0, 0, 0)), ["woofer"]);
});

test("#1231: two boxes at the same height that leave a neck together have a narrow passage row", () => {
  // The mid-bass's and the woofer's boxes stand 188 mm into each other's height: together, not alone, they leave less than the subwoofer's cone.
  const s = ofPick(8, 3, 0, 5, 0);
  assert.deepEqual(check(s).broken, []);
  assert.equal(passages(s).length, 1);
});

test("#1231: a section squeezed to nothing between pinned drivers holds 0 L, and Checks says why", () => {
  const s = ofPick(7, 0, 0, 4, 1);
  assert.deepEqual(check(s).broken, []);
  const squeezed = cabinetPlan(s)!.spaces.find((sp) => sp.inside.h === 0)!;
  assert.equal(squeezed.net_l, 0);
  const kinds = cabinetIssues(s).map((i) => i.kind);
  assert.ok(kinds.includes("section_small") && kinds.includes("box_overlap"));
});

test("#1231: a try with a section squeezed below nothing isn't picked for holding 0 L", () => {
  const s = ofPick(8, 8, 6, 4, 1);
  const plan = cabinetPlan(s)!;
  for (const sp of plan.spaces) assert.ok(sp.net_l > 1, `way ${sp.way}: ${sp.net_l} L`);
});

test("#1231: the height worked out for pinned drivers stays at the next step", () => {
  const picks: Parameters<typeof ofPick>[] = [[2, 4, 3, 1, 2], [5, 0, 6, 1, 1], [7, 2, 6, 1, 1]];
  for (const pick of picks) {
    const s = ofPick(...pick);
    assert.equal(cabinetStep(s), s, pick.join("."));
  }
});

test("#1231: a board shared by two boxes never shuts off the air behind the lower one", () => {
  const picks: Parameters<typeof ofPick>[] = [[8, 1, 6, 7, 0], [8, 2, 6, 7, 0]];
  for (const pick of picks) {
    const s = ofPick(...pick);
    assert.deepEqual(check(s).broken, [], pick.join("."));
    const plan = cabinetPlan(s)!, main = plan.spaces[0]!;
    for (const sp of plan.spaces) assert.ok(!sp.board || sp.board.w < main.inside.w - 1 || sp.board.d < main.inside.d - 1, pick.join("."));
  }
});

/** A saved 4-way of database drivers (sb23mfcl45-8, 18w2000, pls-75f25al02-08, cf18n-4mp), all sealed, nothing placed or forced: its woofer's and subwoofer's shared board shut the mid's main space in two. */
const SHARED_BOARD =
  "z=pZVLc6M4EID_CtVnWdELI-uWR-WUyWYrhzlMbbkEyDYVQARhO1Mu_vuUMBhsZzNTuzfoFiD193VzgB0ogSCts52pn3VhQMHrXXCb2K1rssQFr3eMf3u8fxLhTMKw8K7WZXqxEhCUtshKnS_tpnCgJILGgTrAyoFiEocI3n08whzBu3GgCBZzBO_N8ZIj2Gm3zEHxCEFtQM0xQ-DSZVIwUIwSBEXhlmtQIUcQ56AoxbxFkJtlsQFFMWEIPgr9sSwKUJTgOYLKLPegaEgQVHZvalAUQaxXq9z4vdkSVFNvTYtgZ_Nt0QXzrHwDBSkFBPssbTbLpAAlpN_OxmTrTdMFFhGC1FR9mnMsEaSZLkxj6i7EFv6oja2-n15CZR96OD3I2FDWh8xV_vzUrzmG7reN3TbdeRjxZz2G_6qzdVaCAhfP9EDgxsWMF6skH1gZl61LB-rHAbJ0ONBb1qFzRucm9dB66MP9LvZbYAwvEFS1caYBBX83SUBwRCJo_0HgKqPffCkPsNc_Jx_Y-w_U1pcW3DbeW7syNbRoSLMxfZXjY67I0klCjIlmb3xxu03YZmPq47fP7KUyeLXbMg2o_M4IIVfSDgvgqphUzpzP3FC57x_9QmlvaS80W5yMZqPRLDwZzTg5Kh16SQalKeXi5DQVvdQswnQq9WLiNDkJzQj5f4S58Jb9C-GxF77w_xgYO4DNMb3oAC789s86gFFfgvMO6Br9vAcWmC4-aQJB561X4wz5izF1bpwLXp5eZ1H4yMLbJ8Jm5HpgDSuv2Vd95qbK3SwKVyzU-fCOLySgHkNnwRxH9GSB5KMGkThpQDGRw2jjk9EmfZV6Dxiei6MIHIdyFIFgspiON465HGzwpv0XF_4Y9Zz6WTqiFt3tlDSVOLqcdbQPjaSpuORMMAmviT7on40tg9ttmtng_pHK55n49nKFc7rsGmnaZWfaZ2-SFZXlTBQVnOEb-bEeHvcSd-ioL4KHxXEoJrRwGJ5hoUwgyNnp1v-9mJelGwIi_Kx_xe-6N4tHWs82iO3HBa2-jF1pOx_k-NeYFJd-0kR8jhetf1tSW-fs7jjK11bnoCDWuS4TLweCRMdZ6cfDAZzNd34vnQPQtu0v";

test("#1231: of two boxes whose shared board shuts the air off, the one that wastes less becomes a section", async () => {
  const s = cabinetStep((await decodeStateAny(SHARED_BOARD))!);
  assert.deepEqual(check(s).broken, []);
  const [main, ...rest] = cabinetPlan(s)!.spaces;
  assert.deepEqual(rest.map((sp) => sp.shape).sort(), ["box", "section"]);
  // The other of the two as the section: 83 L for the mid's 40, the cabinet 10 cm deeper.
  assert.ok(main!.net_l < main!.vb_l + 1, `${main!.net_l} L`);
  assert.ok(s.volume.depth_cm < 38, `${s.volume.depth_cm} cm`);
});

test("#1231: a box standing on the one below isn't stretched to a box further down", () => {
  // The mid-bass's box reached 5 mm into the woofer's, which had no board above or below it.
  const s = ofPick(8, 6, 6, 0, 0);
  assert.deepEqual(check(s).broken, []);
  const boxes = cabinetPlan(s)!.spaces.filter((sp) => sp.shape === "box");
  for (const [k, sp] of boxes.slice(1).entries()) assert.ok(sp.outer.y >= boxes[k]!.outer.y + boxes[k]!.outer.h - 1);
});

const driverFile = (id: string) => JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"));

/** A saved 5-way of database drivers (colossus-prime-18xs, 285-2000-mk2, sb15nac30-8, tc5fb00-04, tw29b-b), nothing placed or forced: the woofer's box reaches into the subwoofer's (Checks says so), and the mid-bass's stands on the woofer's. */
const OVERLAP_BELOW =
  "z=rZbbbuM2EIZfRZhrmuFJx7t1FrkpNt0iC2yBYmFQFm0L0SmibKcI_O4FacmUrDQpmtzZ4pAazv_9M3qBAyQCQdbmB9Xey1JBAneyUt5tXdRa77X3vc1L5dHozwcY4patrLI-EBBUdZlXsljVu1JDEiHoNCQvsNGQcI7gyT7FDMGT0pAQLIhA8NTZ3zzyERykXhWQMD9E0CpIfBOss9W6ZJBQRgmCstSrLSQ0ihCkJpZhcUJQqFW5g4RiH0GjVkcTTgiCpj6qFhKKIJWbTaFMPnUFSdfu1QnBoS72pX1Y5NUjJJAxQHDMs263WpeQiAgHCHYq3-46-4CyEEGmmn49FOaFWS5L1am234Kgq5uflzM4sQ--XjbxYKjf11w35sIxjsLh2e2-q_fdqjRH0RhHwWlY-b3Nt3kFCWxkpW7WvS6LxuiyoNGzNroonW8rDclfL5AbaTIKCB5zK5NWslCZEeqs78Pw_5CaLChlOEbQtEqrDhL4o1t7BIckhBMaTmPutIOquvFp3-u2G53GaID5VW0YMUpV274QLMYRgk0hW2X_-wg62W5Vd5caYsyiS2bJR2lwl0bTjlKQWucH5bUyy2VXtxpOvxDoRslHQ8ELHOXfo9ocTW3a2lABep8e63qjzGl59TBsMTe-vPbIXPz7wdwFl3mWSq3fihaT6OtIOor0XWR3VKa29pZ1t1Pt-XITEz_sm1Ye6mePRf6CEUK8b7-xmYOHKJjBpvuVm2H_onxkb5tdhL3ZQ0NAb3bGLl5n9GJ16sdnqwfGSIPVhWDGd73XDTXG6pRjFjivExxSBM-lfLZm4c763P-gEQIsPs8HwnA8sQFlJteRESg113VGIGMjRMJU8TOM4Lqd63BcYDrpcFyYXFyLY_7cxiEOr5octVJP2hwjOLxudByL1xodC_2TudMU3KX3ZV3vdZevtfewpP79l1tOFtGc3VHgK_ymCzms3uiU-pVc98e8Na98I5GFOLggzGM3rkKHsK3GeVyFjuGIuWFFcD-tfByPAaZiBLBwAPvkYwAHJpFP4peymf58Ci8xU8PBSydd3M77j8I7zUVmmcq-SW1ry-28ffN9_0I-I6bgI_KZf0X-fHyZHVPuGY6uuKdnw0y4J5i9xj1lHMdz8r8r1RZKa-_HrX-3JGRBxAz6IWYOfNOv3HRrf5MOux3azNBlyRY4ED3cDAvew217Uc82waRnm48_xULs-xe6CRamEac2PI7ZGHDiByPCqa1Cj_j_I_w_t7HzBHFi8miOsd0zkZPReRs7U3ElJ6HvNKwfP1m8XCw_0qy6I4vTRToRLyCDePZbzWpnc-77Uj9NudMqHk1SgkXQfzZPVGIjkQhmlz4UvdeH8tQpdF97af18pVBfN1tNO6XZa-Yw1fyFYC3TvDK-fQFdFwdzqBUQTqfTPw";

/** Opened as the app does it, with the drivers' sizes read from the database. */
async function opened(link: string) {
  const saved = (await decodeStateAny(link))!;
  const first = cabinetStep(saved);
  const mech = new Map(allWays(canonical(saved)).map((w) => [w.driverOrigin!, { physical: driverFile(w.driverOrigin!).physical }]));
  return framesOnOpen(first, { saved, first }, mech, cabinetStep);
}

test("#1231: a box standing on one that overlaps the next doesn't end up inside that one too", async () => {
  const s = await opened(OVERLAP_BELOW);
  assert.ok(cabinetPlan(s)!.overlaps.length > 0, "the woofer's and subwoofer's boxes overlap");
  assert.deepEqual(check(s).broken, []);
});

/** A saved 5-way (pd-1850-3, bm165-1, 81xr, chn40p-mica, rst28f-4), the height worked out: with the mid as the main space, the woofer's box slides to the cabinet's wall and its side board stands in its own cutout. */
const CUT_THROUGH =
  "z=rZbLbus2EIZfxZi1zPAqS9olcQ_aRdI0CdoCxYFBW7RNRBdHpO0cGH73grR1i3JZJDubHI7I-b_5yQPsIOEBpJXeqepW5goSuKvUQhtdFqOp2umFMqO7KSKRwBcM6tCrShbpW7FNxJ-VXukCEtjUIeP0FHKxSccu3dilK8pcFzKblevcQBIFYA0kB1gaSBhDRATw7CaIQJwG8KwMJBhRHsCzbX7upJllkFDMUMQDqBQkAlEagElni5xCQkjIEQkDyHMzW0FCifAL5xkkDKM4PgaQqVm-hoQgxgJ4yeXLLM_dSoRFABs120MSYRzAptyrChISwFwul5lyuy0LSGy1VccAdmW2zf1gposnSCClEMBep3Y9W-SQ8BhNAlgrvVpbP0AoQU4BLXNlVeXHGEOuEuXmn2YdJYj4oana1EMCNdJNtdm4GhCKuDgGkCqjV4WB5L8DaCdUSiCAJ-1FM0pmKnXFPwn-UP_fzX0dQxQGTjajLCTwl12MMJrgCRyDOhltk-1UYbvJ7srKdpJxjMSr0xHsql2szscgAsUBLDNZqdOx3AIrq5WyP-aQCF-LdjdXrLMP1u5jU3X2II3ROzWqZKqlLSsDx58BmI2ST067A-zlr05t9q42Vem0BLOd78tyqVw2XTzUS9yRm8_uaRv_eTBrg3OdzqUxH0XzXvTrSNKJFG2k3StXXX_K0q5VdTpcr6v_LjM7urohoUBk0MZucti5uzKzF_OchGJMPmlVfO5TjkinTcO32pRjNBF1l4pOkwqGYt72qDj1Z4yiY6chQ8TqdiSuHb8CunCt-E2cRy5Xv4n7lOMu46RLOJ8g-nXCexuRaarSG2l8JRmmn33uZ9e4WrOi1DlBx6ycKGljQCR2nds7NMWvfIuc2rnrW87U-66FffH80PXWllt78t4QH10hehjf_za9vnx8HEXk3_sBxufJIcmVShfS2ouIvFQfkzxh9Y2D-KQhmU0aklkDsq_jAGOKScMwi04Mk7C9YDAicZ_n5n6hXwWafKNx04Fv94GO3OnfIToOv5Nov5Me0dRj9uHn3iNaOAF7RLuBlunYlbB_Xfn7qQd1fB7pME18K_TvYv_kGGIdhSiKhmTfyOpJblNdjq5_v-X4bnTzx_XlAPEmagh5Xk9dLNYFx5txrhfyY9oJDlEYkzPyFEVC8Ab6cBKRBnvBowZ8d7AoOrEfutu5YZ816BPEYl4_sRAOey3Q4Z-hBv_JV-GP3ob_HRQIf4UCmbgMHXsL3ZOrz4Jf02MhGrLQsbPW4TAfSj6Vv2xZjC696vcPjzT6MeYDybtRQ9VTPzs-CV8ZS6Olz9GxNIIbgUV9OxPE29s5PhsZa6X0b8CzlhgRFp-dDBHW9TKMBeEBZLT-z51VVtTB5hlyN0YjNm5f0p9oreetzrflaF6-vNLxXF5fdJea8-FjGCNMjm7ZQs514bA4gCmznUt60h2Ox-P_";

test("#1231: a plan whose box cuts through its own driver's hole isn't picked", async () => {
  assert.deepEqual(check(await opened(CUT_THROUGH)).broken, []);
});

/** A saved 5-way, 54 × 168 × 51 cm, every side typed: the woofer's cutout runs 3 mm out of its box, on main too. */
const CUT_A_LITTLE =
  "z=rZbLbuM2FIZfxThrmiEpUbfdJGl2TdOmaAsUA4OyaFuIJGpE2s4g8LsPSFsWZeWySHYSeXg7__cf8gV2kIUIiq7cye5e1BIyoMnsUW2bYkb5_c1_KSXXv0Efct2JpvBiAEGj6rIR1UJtag1ZgsBoyF5gpSHjHMEP14oZgh9SQ0ZwECL4YY6fAYKd0IsKMkpiBJ2EjCPQxWJZM8iShCKoa71YQ5ZECPIKMkYPCCq5qDeQUUwRPNfieVHXkMUIWrnYQxZygqBVe9lBRhHkYrWqpN2SaiAz3VYeEOxUta1dY1U2T5BBwQDBvizMZrGsIeMhgo0s1xvjfmmUIChk2_dSBEUpamlk5xqCAAcIjGr_Pc_ACE5c0-15GON9Gm9L3dpTRziJ-7abrVFb444S8OjQN__RleuycSmfa5vyK8qb5XNKSS6tLFKX60ZD9v8LlFaZggKCp9KppKWopNPoqOxj_7_L7eoBsbK0ndTSQAZ_muWM4JjEcED9ZGyYbCcb40_2oDrjTcYJTi-yQrmVqlmfjk8dBatKdNL9hwiM6NbS3OWQRRzH_l6uA28XwbCLtvN2ILQud3LWiaIURnUaDt8R6FaKJ6v9C-zFTy8ze5uZTlkWQG_zvVIraWcrm8d-iD3wedk9G-I_Dg6G4LoscqH1e9HhKPoyknqRfIg0e2lz606pzEZ2x8ONzPuPqszsmjGC2cS0tg8mXO1UZa5yxsicve_mgJ3cTHE62JklZztbvk92DtOjm6PBzYyGZzdb41s3U4oTz8-em7mb7Whoag39GdAja8Uv4pwSHF5wHo4xZ5j7mFMfc05s52cxH-9FFIUsfhfaZZamH6733S9_Q8lj3GbJK3ossn4dqh5N3b9_ckYvqh4NML2oetQ5e1z3XG2clD2asoPNxgjoW_HTqGb2bVuUanb7-I3GfJ5M0PajpogXrncubO9VoUU_x3uwJziIzrxH0XB98YH3dLi-EtzfX_ZoPfOUufYT9Sy0CbTcpzjmA_cEJ3yEftCTH38S_MDW5C8CP8KTW--C-7epp19R3EcbGUEfxNFHy70FPR0jz5y5B3bjCfI0tjkdQ09t1Bj6AIdT6MPgNerDcEr9nSiNqGYPnZpFD39RTibEDxFT3leub9526ipqu-Pod1inhJzfaclroNsnW1_Ycdpz7r3UaDBQTgPbc6rukU-5vSrOlDMcfV2Bp-MqN3D-puzWY77wrsETnkyFD3F0IXw6LXbHV9CF7vxV2eOp7A9SdpXUevb3Db-7JmROpqWuj5nK3p56rsySr_J-9DvCM94LHw5XeoCtKZzyFA8VjuD-hR75ysc4Ts_SExzG8Ul7zAJfe5L44lPMzs91_oH0ZT7Ifq9muXq-kPUy24QebMBS5GVjeXgBraqdHd6oRsLhcPgF";

test("#1231: a saved cabinet isn't turned round for a cutout a few mm out of its box", async () => {
  // The subwoofer keeps the main space; avoiding the cut gave it to the woofer and moved the subwoofer's port to the front.
  assert.equal(cabinetPlan(await opened(CUT_A_LITTLE))!.spaces[0]!.way, 0);
});

/** A saved 5-way, the height worked out: with the mid as the main space, the mid-bass's box stands on the woofer's and the subwoofer's, 1 mm apart. */
const STANDS_ON_TWO =
  "z=rZbbbts4EIZfRZirXYBmxIOOd22DYoFNs1nkoheLhUFbtC1EB1eU7RSBH6gvs8-0GMqWqMhNUCR3NjUacub__hGfYA-pJJA1-V43t6rUkAKLvft6V2Uei2--csl977fY--_H73CO-9ioKnMC-wd_Nfk6r-yTmcEnVywuDphiFtebEghUdZlXqpjXm9JAGhNoDaRPsDKQCkHgG65GBL5pA6lP7VLb_WQE9srMC0h5EBBoNKQBAZPNlyWHlHEeEChLM19DyhJOYIGRkoZHAoWelxtIGY0JPJbqcV6WkDKfwFbPD5Ay4ePv-qAbSBmBhVqtCo3HqitI22anjwT2dbEr7WKRVw-QQsaBwCHP2s18WUIqY5oQ2Oh8vWntAhOccgKZ3p4iAkYgy1WpW910rzAqCbT19mufhQeYpa231_1rWHjX3evcbLH-hGJ93dqnXVvvWluQ5PyI-5l8XRlI_3mCHEXKGBB4yK1gRqtCo1xVp_T9-f9-gYnDADu0bbTRLaTwd7v0fBr5ERzJORkfku111brJ7uqmdZIxP6bhs4pZgGJU63O1AhuwKlSju4YQaFWz1u3nBaTSHx_mo3COIYZjbBvnCMqYfK-9RmW5auvGwPFfAmar1QNq-wQH9d1pzQFb09SoNZjd4lDXK43Z8ur-_ApW3G974EP868FiCC7zbKGMeSlajqKfRzInMhgi24PG3toq63ajm664kZvv86XymO99evSEd3fj3U1sjBFTC5t8qa6YP1s-zsRsW8y2L7s3SE7ulZSJwcCsNzBPegOLkLKTg2k0eFjIEHk4mVhIKjoXs4AKPtjYp7F0fByebSzRxW_BP8Ld34t-O2wc1pnEhQHvKKHB--A9TKZhGvEEd3OmUbcwDCMWTczJ7bwajSMmJuOIhSjZeCAxmsgLA4kLfsSapjjG3p8Wxl9BMZ49WBBfxjCMES0LoqBx0IPIowHEoAeR2ZI7EMMBRM4EdusEIoJrMQwpcykUkUNh8G4UsnecwdyK7oosRlCG7vRlLp7Ml9jIt_I5OojKMp19Uab7Rovk1f1-BncwRjtwwba2evbRQWJHXFszjLFmU6x9Gl_6zrJYTrG---PG-7DL8tpjYezfZl9mzJ_Q3QdNEd9uipnCR1f4fpWV3fsvkM6w7tPE9eNh4sqLVyb0ccc5dy9NyXBnOg9bTgOX8kiGDubcdvcNdPvY5kt0_0xrhl8BV227MOgd2UvWSG97yJHe0UTvhMqp3JeGGJPhVO1r9b2tq5Pgt9c8-Hw7kxO53aip4pl9ehK9yniwqmwOV-HE7yUO2UliToOzxIyGspNVYFPOskZjBX0_jPDexc__OeLScISqU9gdZP2tmL82x_LFoPJt7S3qx2cqntpre27hmdxkfeqzCz0X8oiZlmqRV8jJE5i62OM-HQhwPB7_Bw";

test("#1231: a box standing on two others has one board under it, not two", async () => {
  assert.deepEqual(check(await opened(STANDS_ON_TWO)).broken, []);
});

/** Two saved cabinets of database drivers, nothing placed or forced, whose air a shared board shuts off: a 3-way with the height worked out (67.8 cm) and a 4-way with the depth worked out (about 71 cm). */
const DEAR_TO_OPEN = [
  "z=pZTRbts2FIZfxThXG0AzJEVKNi-TothNuwwZ0AFDYdAWbQuRRIWk7RSBHqgv02cqSEmRFGcYsN1Z5OHhz_N__l_gDJIjyG1x1vazqjRIoKvFgznV-YKKz3d_ZYL8BkPFrVV1PikBBLWpilqVG3OsHMgVAu9AvsDegeRrBE9hNcUJQ_CkHUiCOYInH38lGYKzcpsSJOUUgdUgRdh3-WZXMZCrFUVQVW5zALkiOEWwDbUrLFoEpd5Ux9AmTRE8V-p5U1XhvEDQ6M0FJCcEQWMu2oKkCLZqvy910GZqkN6edIvgbMpTFRfLon4ECTkFBJci98fNrgLJWbj1qIvD0ceFNMMrBLlu-oKMIMgLVWmvbVxI1jhB4E3z5bUJ46GJN82H12NsHXR2Q_1QuCbMIMWMDmt3J29OPr4oSUk7LP9ui0NRRwOWLhhwQ0W9e84EOQaPtCsOtQP59wsU-fCYxyJa5rQqdTSsc_lh-D5vw-Uivqux2mkPEv7wuwXBGcmg_YrANVo9hjG-wEV9m1xwCRdYE8YKF2P22gKCon4Y6oOCFg3FbCyuinyrnHtbzSbVyaz6nb5fERh_1LbTM0P4k6nVztjFw_0yJYtf-OLH91-vIO6L4Gq4Vbdx45plSpbcHCuYYp2KHmuG6SvV6Yh1wL7HOu2gTgISA9RCvDLNO6AZXk95ZhOc2QBzQv6fv-n75g7TztnY6axrP-10b6yfdKJJePaMeRHU14eebRpx35fK6u47oO6VPWj_cQtSsPAXH8XcBqPDnR1eZQkStmr3CO2oLhnVNXaiTDlXnPXCqrxQ3lj3RqTKc51_Ui4Om1L-LzICUWMgjCFA1zibhQDjYWEMAcaCabORdGdmMUBZnwxjDFAe02QWAwRT_k4MrNM4jxnm91rbUju3-PNOfLwlZEn4FeVDzTXmTb9z43divx1Oj5wzQXrQeYe3jszzpCedBpt70Akm2cA6G1nP8IR2gnlGO-IJXq_ZlHkipiFOMcsG8MV_4_6fvEx4AGPiZZfwo5fJKrg0j_R4Zh7p9MpLJmKjN14S2gYpO7Utah0Rd6Y8B6GdBmjb9ic",
  "z=rVZZb9s4EP4rxjzTLA9RB9-2yRZ9aNMsjGIfFguDtmibiK6Isp0i8H9fkLIs-miDtvtmDkfkcL5j_Ao7kBGCvDU73T6oUoOER63bQls7mX2aTR9TTuI4hSHnfauqPEgCBFVdmkoV83pTWpApgs6CfIWVBckFgmcXTTBLETxrC5LgOIoRPHf-t8gQ7JSdFyBjhjMErQYpcIzA5vNlyUByl12Wdr4GKRLMESwKkJRgfkBQ6Hm5AUmxS3op1cu8LP1mhqDR8z3IhCBo6r1uQVIEC7VaFdqVV1cgu3arDwh2dbEtfbAw1RNIyBkg2Ju828yXJUhBEGy0WW86v6SEIMh1c9xNKILcqFJ3uvWBKHXld3Xz9-kETnDkQ_enz3iMxdDUe2Mb1wGGCTsMwS-tWZsKJDTHVr-zhZ02Ix7amnVlQf7zCsZBklNA8GQ8PFarQucOnB7T2bDeLdxFlAmcImhabXUHEv7qlhOCkwgOaDiMjYftdNWFhz3WbRccxliC2UUPqHDYVOvhsdS9f1WoVvs1QdCpdq27DwuQjLvNsZb3PCiDj2U0bVCCstbs9KRVuVFd3drLalSe6_yzsp42_M37_kVgG62eHE1eYa--BX3du762taMN2O1iX9cr7Uox1Wz4xLXrVPOejfm3k4MH7vmYXJr8MpMGmdGY2e21a7Wvu-42uu3LPZfxx0-TP7a5qSeCUPr5If96LeIhBa5Jtymmym29c1-XVb59Q-npUekci-ikdC_6XugsPgmdxrd0nmbspHPKSC9zxnESyjxOs0DniZNQL3PRi_LXJdHT5lIRJPklSUTUGdC5Ihg-1wRjmIaa4CFHhXeH_00TvlGu5p7dRQESFmr5BAfHoNH_Rs-LmGtH4Hp9YLQ9Jrx_hU_kFCcXxkcz5zNnxse4C50bX4RPQ-hu29XbzsPLRXxwrz6j9b361tXVkdl3fwr2MI2uiB0mXXM797tHei-1YJU_YiQzjaMjmyNMgrmV3RpbBNOkpzN3w2mgM2V4nFt0GFsMCzrymWDKAjoTnI58_j02-zl5w96_gzb1_hzOOOpBOoGW-mUIdnacaCPWwnH-DOrEMfwcaYIJuwF1lGDxBtb3dyz9MJte_xX5CbDzJUtX1p_xAy_LyPC3hWFGj_BTnPAT_FkyGFg0Ih7jOISWsCxGULBhGQmKoGXuQkcVGgI_utgbsJvFCPlDPVnULxeYHrvtIfAaim8gEN9AIEm9FyzVwlTa-4Sti527x7MADofDfw",
];

test("#1231: opening the air a shared board shuts off doesn't change the cabinet by more than 5 cm", async () => {
  // Without the limit the first came out 300 cm tall, and the second 16 cm deeper.
  for (const link of DEAR_TO_OPEN) {
    const { volume: was } = (await decodeStateAny(link))!, { volume: is } = await opened(link);
    assert.ok(Math.abs(is.height_cm - was.height_cm) <= 5.1, `${was.height_cm} to ${is.height_cm} cm high`);
    assert.ok(Math.abs(is.depth_cm - was.depth_cm) <= 5.1, `${was.depth_cm} to ${is.depth_cm} cm deep`);
  }
});
