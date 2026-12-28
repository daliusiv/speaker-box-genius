/**
 * The app matrix's rules for state and actions (#1575, plan F: rules 35–41). Each takes a case's
 * built project (and its run) and returns what is broken, in plain words. Async: the short link and
 * the headless pipeline are.
 */
import { buildState } from "../../../headless/src/build.ts";
import { fromState } from "../../../headless/src/fromState.ts";
import { addWayStep } from "../../src/addWayStep.ts";
import { cabinetStep } from "../../src/cabinet.ts";
import { unpackCurve } from "../../src/curveCodec.ts";
import { projectJson, readProjectFile } from "../../src/formats/project.ts";
import { fitCabinet } from "../../src/sections.ts";
import { asBuilt, runDesigns, solveDriver, volumeFor, type Design } from "../../src/sim.ts";
import { framesBack } from "../frames.ts";
import { shareLink, stateFromLink } from "../../../headless/src/run.ts";
import { reshape } from "../../src/cabinetLimits.ts";
import { WAY_KEYS, canonical, speakerDesign, isHighPassPart, isLowPassPart, removeWay, setWayDesign, viewOf, wayCount } from "../../src/speaker.ts";
import { compactState, decodeState, decodeStateAny, encodeState, encodeStateShort, type AppState } from "../../src/state.ts";
import { curvesFor, driverFor } from "./drivers.ts";
import { fillCurves, pendingCurves } from "../../src/dbCurves.ts";
import { sim, type Ran } from "./run.ts";

export const STATE_RULES = ["round-trip", "idempotent", "view-only", "add-remove", "one-way-action", "shape", "headless"] as const;
export type StateRule = (typeof STATE_RULES)[number];
export type StateBroken = [StateRule, string][];

/** JSON with its keys sorted (two objects that differ only in key order write the same). */
const sorted = (x: unknown): unknown =>
  Array.isArray(x)
    ? x.map(sorted)
    : x && typeof x === "object"
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, sorted((x as Record<string, unknown>)[k])]),
        )
      : x;

/** The project as a link has it (compactState: what differs from the defaults), each file's packed curve read back. */
function digest(s: AppState): { json: Record<string, unknown>; curves: Record<string, { f: number[]; v: number[] }> } {
  const c = canonical(s);
  const files = c.speaker.files ?? {};
  const curves = Object.fromEntries(Object.entries(files).map(([id, f]) => [id, f.packed ? unpackCurve(f.packed).curve : { f: [], v: [] }]));
  const json = sorted(compactState({ ...c, speaker: { ...c.speaker, files: Object.fromEntries(Object.entries(files).map(([id, f]) => [id, { ...f, packed: "" }])) } })) as Record<string, unknown>;
  return { json, curves };
}

/** Where two projects differ: null when the same (key order aside; packed curves to the codec's 0.05 dB / 0.05 Ω and 0.5 %·f). */
function differs(a: AppState, b: AppState): string | null {
  const x = digest(a);
  const y = digest(b);
  const keys = Object.keys({ ...x.json, ...y.json }).filter((k) => JSON.stringify(x.json[k]) !== JSON.stringify(y.json[k]));
  if (keys.length) return `the project differs in ${keys.slice(0, 4).join(", ")}`;
  for (const [id, c] of Object.entries(x.curves)) {
    const d = y.curves[id];
    if (!d || d.f.length !== c.f.length || c.f.some((f, i) => Math.abs(d.f[i]! / f - 1) > 0.005 || Math.abs(d.v[i]! - c.v[i]!) > 0.05 + 1e-9)) return `file ${id}'s curve differs`;
  }
  return null;
}

/** The project with its database curves fetched, as App does on open (pendingCurves → fillCurves). */
function fetched(s0: AppState): AppState {
  let s = s0;
  for (const [id, hash] of pendingCurves(s)) {
    const c = curvesFor(id);
    if (c && c.hash === hash) s = fillCurves(s, id, hash, c.file);
  }
  return s;
}

/**
 * Rule 35: saving and opening again gives the project as opening it gives (cabinetStep of what was
 * read), and that is a fixed point three times over: the project file, the page link and the short link.
 */
export async function roundTrip(s0: AppState): Promise<StateBroken> {
  const out: StateBroken = [];
  const formats: [string, (s: AppState) => Promise<AppState | null>][] = [
    ["project file", async (s) => readProjectFile(projectJson(s, new Date(0), {}))?.state ?? null],
    ["page link", async (s) => decodeState(encodeState(s))],
    ["short link", async (s) => decodeStateAny(await encodeStateShort(s))],
  ];
  for (const [name, through] of formats) {
    let s = s0;
    for (let n = 1; n <= 3; n++) {
      const read = await through(s);
      if (!read) {
        out.push(["round-trip", `${name}: open #${n} can't read what was saved`]);
        break;
      }
      // A link carries a database curve by its name; the app fetches it on open (fillCurves).
      // The drivers' frame sizes aren't saved: the app reads them again too (#1975).
      const opened = cabinetStep(framesBack(cabinetStep(fetched(read)), s0));
      const d = differs(opened, s);
      if (d) {
        out.push(["round-trip", `${name}: save and open #${n}: ${d}`]);
        break;
      }
      // From the first open on, saving writes the same link text (a fixed point, key order and all).
      if (n > 1 && encodeState(opened) !== encodeState(s)) {
        out.push(["round-trip", `${name}: open #${n} writes another link text than open #${n - 1}`]);
        break;
      }
      s = opened;
    }
  }
  return out;
}

/** Rule 36: canonical, cabinetStep and fitCabinet applied twice give what they give once. */
export function idempotent(s: AppState): StateBroken {
  const out: StateBroken = [];
  for (const [name, f] of [
    ["canonical", canonical],
    ["cabinetStep", cabinetStep],
    ["fitCabinet", fitCabinet],
  ] as const) {
    const once = f(s);
    const d = differs(f(once), once);
    if (d) out.push(["idempotent", `${name} twice: ${d}`]);
  }
  return out;
}

/**
 * Rule 37: looking changes nothing: switching to each way and back leaves the project as it was, and
 * hiding boxes (only their curves hide, #1251) leaves System's sum as it was: every box of a way with
 * a box chosen for the speaker, the others of a way that plays the first box that's on.
 */
export function viewOnly(r: Ran): StateBroken {
  const out: StateBroken = [];
  const s = canonical(r.state);
  const n = wayCount(s);
  for (let k = 0; k < n; k++) {
    const back = canonical(viewOf(s, k));
    const d = differs(back, s);
    if (d) out.push(["view-only", `switching to way ${k + 1} and back: ${d}`]);
  }
  if (n > 1 && r.after?.sum && !r.silent) {
    // Every box hidden but the one a way plays through when it has none chosen (the first that's on).
    let hidden: AppState = s;
    for (let k = 0; k < n; k++) {
      const playing = speakerDesign(viewOf(s, k), s.speaker.ways[k]!.inSpeaker);
      for (const d of viewOf(hidden, k).designs) if (s.speaker.ways[k]!.inSpeaker || d.id !== playing?.id) hidden = setWayDesign(hidden, k, d.id, { on: false });
    }
    const sum = sim(hidden).sum;
    const i = r.after.f.findIndex((_, i) => !sum || Math.abs(sum[i]!.re - r.after!.sum![i]!.re) + Math.abs(sum[i]!.im - r.after!.sum![i]!.im) > 1e-12);
    if (i >= 0) out.push(["view-only", `hiding every box changes System's sum at ${Math.round(r.after.f[i]!)} Hz`]);
  }
  return out;
}

/**
 * Rule 38: adding a way and removing it again gives the project back, but for what adding may change
 * (the baffle, a front grown for it) and the filter parts that faced it.
 */
export function addRemove(s0: AppState): StateBroken {
  const s = canonical(s0);
  const n = wayCount(s);
  if (n >= 5) return [];
  // The first role the speaker has room for (Add a way offers each role once).
  const role = (["tweeter", "supertweeter", "mid"] as const).find((x) => !s.speaker.ways.some((w) => w.role === x));
  if (!role) return [];
  const d = driverFor(role, 1);
  const added = addWayStep(s, { role, id: d.id, box: "none", drivers: 1 }, d.driver);
  if (typeof added === "string") return [["add-remove", `can't add a ${role}: ${added}`]];
  const back = canonical(removeWay(cabinetStep(added.least?.state ?? added.state), added.index));
  const out: StateBroken = [];
  const keep = WAY_KEYS.filter((k) => k !== "volume");
  for (let k = 0; k < n; k++) {
    const a = viewOf(s, k) as unknown as Record<string, unknown>;
    const b = viewOf(back, k) as unknown as Record<string, unknown>;
    const keys = keep.filter((x) => JSON.stringify(a[x]) !== JSON.stringify(b[x]));
    if (keys.length) out.push(["add-remove", `way ${k + 1} comes back with other ${keys.join(", ")}`]);
    const x = s.speaker.ways[k]!;
    const y = back.speaker.ways[k]!;
    const filters = (p: { kind: string; pos: string }) => isHighPassPart(p as never) || isLowPassPart(p as never);
    const { network: nx, ...rx } = x;
    const { network: ny, ...ry } = y;
    if (JSON.stringify(rx) !== JSON.stringify(ry)) out.push(["add-remove", `way ${k + 1}'s crossover side comes back changed`]);
    if (JSON.stringify(nx.filter((p) => !filters(p))) !== JSON.stringify(ny.filter((p) => !filters(p)))) out.push(["add-remove", `way ${k + 1} comes back with other parts than its filters changed`]);
  }
  return out;
}

/** Rule 39: changing way k's box (its Vb, 10 % bigger) changes no other way's boxes, driver or crossover side. */
export function oneWayAction(s0: AppState): StateBroken {
  const s = canonical(s0);
  const n = wayCount(s);
  const out: StateBroken = [];
  const keep = WAY_KEYS.filter((k) => k !== "volume");
  for (let k = 0; k < n; k++) {
    const d = viewOf(s, k).designs.find((x) => "vb_l" in x && x.vb_l > 0);
    if (!d || !("vb_l" in d)) continue;
    const t = canonical(cabinetStep(setWayDesign(s, k, d.id, { vb_l: Math.round(d.vb_l * 11) / 10 })));
    for (let j = 0; j < n; j++) {
      if (j === k) continue;
      const a = viewOf(s, j) as unknown as Record<string, unknown>;
      const b = viewOf(t, j) as unknown as Record<string, unknown>;
      const keys = keep.filter((x) => JSON.stringify(a[x]) !== JSON.stringify(b[x]));
      if (keys.length || JSON.stringify(s.speaker.ways[j]) !== JSON.stringify(t.speaker.ways[j])) out.push(["one-way-action", `way ${k + 1}'s Vb changes way ${j + 1}'s ${keys.join(", ") || "crossover side"}`]);
    }
  }
  return out;
}

/** Rule 40: a one-way box built in another shape (Build's Shape: reshape) holds the same net volume, to 2 %, where a size holds it. */
export function shape(s0: AppState): StateBroken {
  const s = asBuilt(canonical(s0));
  if (wayCount(s) !== 1) return [];
  const d = speakerDesign(s, s.speaker.ways[0]!.inSpeaker);
  if (!d || (d.kind !== "sealed" && d.kind !== "vented" && d.kind !== "pr") || s.volume.link !== d.id) return [];
  const keep = volumeFor(s, d).net_l;
  const out: StateBroken = [];
  for (const k of ["wedge", "cylinder", "sphere", "frustum", "box"] as const) {
    if (k === s.volume.shape) continue;
    const v = reshape(s, k);
    if (v.shape !== k) continue;
    const net = volumeFor({ ...s, volume: v }, d).net_l;
    // reshape keeps the outside as it was when no size holds the volume: only a size that holds it counts.
    // The outside is cut to 1 mm: in a box of a few litres that alone moves the volume about 1 %.
    if (Math.abs(net / keep - 1) > 0.02 && JSON.stringify({ ...v, shape: s.volume.shape }) !== JSON.stringify(s.volume)) out.push(["shape", `as a ${k} the box holds ${net.toFixed(2)} L, not ${keep.toFixed(2)} L`]);
  }
  return out;
}

/**
 * Rule 41: the headless pipeline gives the same numbers as the app for the lowest way (each box's Vb,
 * Fb, Fc, Qtc and F3): the MCP server's share link read back, and a one-way state as a request.
 */
export async function headless(s0: AppState): Promise<StateBroken> {
  // Every box shown: hiding one only hides its curve (#1251), and a request has no hidden boxes.
  const c0 = canonical(s0);
  const shown = c0.speaker.ways.reduce((x, _, k) => viewOf(x, k).designs.reduce((y, d) => (d.on ? y : setWayDesign(y, k, d.id, { on: true })), x), c0 as AppState);
  return headlessShown(canonical(shown));
}

async function headlessShown(s: AppState): Promise<StateBroken> {
  const v = viewOf(s, 0);
  const solved = solveDriver(v);
  if (solved.missing.length) return [];
  const app = runDesigns(v, solved).filter((d) => !d.compare);
  const out: StateBroken = [];
  const compare = (how: string, b: Design[]) => {
    if (app.length !== b.length) return out.push(["headless", `${how}: ${app.length} boxes in the app, ${b.length} headless`]);
    app.forEach((x, i) => {
      const y = b[i]!;
      for (const k of ["fb", "fc", "qtc", "f3"] as const) {
        const p = x.result.summary[k] as number | null | undefined;
        const q = y.result.summary[k] as number | null | undefined;
        if ((p ?? null) !== (q ?? null) && !(typeof p === "number" && typeof q === "number" && Math.abs(p - q) <= 1e-6 * Math.max(1, Math.abs(p)))) out.push(["headless", `${how}, ${x.label}: ${k} ${p} in the app, ${q} headless`]);
      }
      if (Math.abs(x.vb_l - y.vb_l) > 1e-6) out.push(["headless", `${how}, ${x.label}: Vb ${x.vb_l} in the app, ${y.vb_l} headless`]);
    });
  };
  // The MCP server's link path: the share link it writes, read back, simulated (simulateState runs these boxes).
  const back = await stateFromLink(await shareLink(s));
  if (!back) return [["headless", "the MCP server can't read its own share link"]];
  const bv = viewOf(canonical(framesBack(fetched(back), s)), 0);
  compare(
    "from its share link",
    runDesigns(bv, solveDriver(bv)).filter((d) => !d.compare),
  );
  // The request path (one way: a request is one way): the state as a request, built back.
  if (wayCount(s) === 1) {
    const req = fromState(v);
    delete req.driver.id;
    try {
      // Without the database here the request carries the driver's values, not its id: the id (and
      // the brand that comes with it) goes back on, as the MCP server's lookup gives it.
      const b = (await buildState(req)).state;
      const built = { ...b, driverBrand: v.driverBrand, ...(v.driverOrigin ? { driverOrigin: v.driverOrigin } : {}) };
      compare(
        "as a request",
        runDesigns(built, solveDriver(built)).filter((d) => !d.compare),
      );
    } catch (e) {
      out.push(["headless", `the request can't be built: ${(e as Error).message.slice(0, 120)}`]);
    }
  }
  return out;
}

export async function stateRules(built: AppState, r: Ran): Promise<StateBroken> {
  return [...(await roundTrip(r.state)), ...idempotent(r.state), ...viewOnly(r), ...addRemove(r.state), ...oneWayAction(r.state), ...shape(r.state), ...(await headless(built))];
}
