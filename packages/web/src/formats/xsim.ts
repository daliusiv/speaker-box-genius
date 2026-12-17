/**
 * XSim crossover designs (.dxo): read the file, join its wires into nodes, and turn each driver's
 * circuit into a ladder of parts, the way the app stores a way's network. A circuit that isn't a
 * ladder per way (a part two ways share, a bridge, an XSim sub-circuit) is refused with the parts
 * named, rather than imported wrong.
 *
 * The file is text: sections written as `N //Name`, `M //Lines Per …`, then N blocks of M lines,
 * each value before a `//comment`. Each driver block (`!Driver k`) is followed by its embedded
 * FRD and ZMA data once XSim has saved the design.
 */
import type { Part } from "@sbg/engine";

export interface DxoPart {
  /** "R3", "C1", "L2": XSim's reference designator. */
  ref: string;
  type: "R" | "C" | "L";
  /** Ω, F or H. */
  value: number;
  /** A coil's DC resistance, a capacitor's ESR (Ω); none for a resistor. */
  esr: number;
  rating: number;
  x: number;
  y: number;
  horizontal: boolean;
  /** 0 shorted, 1 in circuit, 2 open. */
  state: number;
  subckt: number;
}

export interface DxoDriver {
  ref: string;
  name: string;
  x: number;
  y: number;
  inverted: boolean;
  muted: boolean;
  gainDb: number;
  /** As written in the file (units checked against XSim before use). */
  delay: number;
  /** Positions XSim 4 keeps (0 when unset). */
  offsets: { x: number; y: number; z: number };
  frdName: string;
  zmaName: string;
  /** XSim worked out the phase from the magnitude (Hilbert) rather than using the file's. */
  hilbert: boolean;
  /** Embedded data (the file's text), when XSim saved it. */
  frd: string | null;
  zma: string | null;
}

export interface Dxo {
  vrms: number;
  ampInverted: boolean;
  amp: { x: number; y: number };
  subckts: number;
  parts: DxoPart[];
  grounds: { x: number; y: number }[];
  wires: [[number, number], [number, number]][];
  drivers: DxoDriver[];
}

export class DxoError extends Error {}
/** More drivers than any design has; a longer list is cut here. */
const MAX_DXO_DRIVERS = 64;

const value = (line: string | undefined) => (line ?? "").split("//")[0]!.trim();
const num = (line: string | undefined) => {
  const v = Number(value(line));
  return Number.isFinite(v) ? v : 0;
};
const yes = (line: string | undefined) => /^t/i.test(value(line));
/** A section's head line, trimmed first (a lazy match up to trailing spaces is quadratic on a long line). */
const HEAD_LINE = /^(-?\d+)\s*\/\/\s*(.*)$/;
const HEAD = { exec: (line: string) => HEAD_LINE.exec(line.trim()) };
/** The first line from `from` on that starts with `start` (-1: none). */
const lineFrom = (L: string[], from: number, start: string) => {
  for (let j = from; j < L.length; j++) if (L[j]!.startsWith(start)) return j;
  return -1;
};

/** Read a .dxo file. Throws DxoError when it isn't one. */
export function parseDxo(text: string): Dxo {
  const L = text.split(/\r?\n/);
  const sections = new Map<string, string[][]>();
  const drivers: DxoDriver[] = [];
  let i = 0;
  while (i < L.length - 1) {
    const a = HEAD.exec(L[i]!);
    const b = HEAD.exec(L[i + 1]!);
    if (!a || !b || !/^Lines/i.test(b[2]!)) {
      i++;
      continue;
    }
    const n = Number(a[1]);
    const per = Number(b[1]);
    const name = a[2]!;
    i += 2;
    // XSim 4 writes "drivers" and "!driver 0" in lower case (older files: "Drivers", "!Driver").
    if (/^drivers$/i.test(name)) {
      // Each driver block may be followed by its FRD and ZMA data.
      if (per < 0 || per > 2000) throw new DxoError("Unreadable drivers section.");
      for (let k = 0; k < Math.min(n, MAX_DXO_DRIVERS); k++) {
        while (i < L.length && !/^!driver/i.test(L[i]!)) i++;
        if (i >= L.length) break;
        const blk = L.slice(i, i + per);
        i += per;
        const d = driverFrom(blk, k);
        // Embedded data for this driver, up to the next driver or section.
        for (const [kind, key] of [["FRD 1", "frd"], ["ZMA Data", "zma"]] as const) {
          const start = lineFrom(L, i, `**${kind} for driver ${k}`);
          if (start < 0) continue;
          const end = lineFrom(L, start + 1, `**END ${kind} for driver ${k}`);
          if (end < 0) continue;
          // XSim repeats the file name on the first line after the marker.
          const body = L.slice(start + 1, end).filter((l) => !/\/\/\s*(frd|zma) filename/i.test(l));
          d[key] = body.join("\n");
        }
        drivers.push(d);
      }
      continue;
    }
    // A count the file can't hold (a damaged or made-up head line) would build that many empty blocks.
    if (n < 0 || per < 0 || per > 200 || n > L.length || n * per > L.length - i) throw new DxoError(`Unreadable section "${name.slice(0, 40)}".`);
    const blocks: string[][] = [];
    for (let k = 0; k < n; k++) blocks.push(L.slice(i + k * per, i + (k + 1) * per));
    sections.set(name, blocks);
    i += n * per;
  }
  const src = sections.get("VoltageSource")?.[0];
  if (!src) throw new DxoError("Not an XSim design: no amplifier found.");
  const refs = { R: 0, C: 0, L: 0 };
  const parts: DxoPart[] = (sections.get("Passives") ?? []).map((b) => {
    const t = num(b[0]);
    const type = t === 0 ? "R" : t === 1 ? "C" : t === 2 ? "L" : null;
    if (!type) throw new DxoError(`Unknown part type ${t}.`);
    refs[type]++;
    const ref = value(b[1]) ? `${type}${value(b[1])}` : `${type}${refs[type]}`;
    return { ref, type, value: num(b[3]), esr: Math.max(0, num(b[4])), rating: num(b[5]), x: num(b[6]), y: num(b[7]), horizontal: yes(b[8]), state: num(b[10]), subckt: num(b[11]) };
  });
  return {
    vrms: num(src[0]),
    ampInverted: yes(src[1]),
    amp: { x: num(src[2]), y: num(src[3]) },
    subckts: (sections.get("Subckts") ?? []).length,
    parts,
    grounds: (sections.get("Grounds") ?? []).map((b) => ({ x: num(b[0]), y: num(b[1]) })),
    wires: (sections.get("Wires") ?? []).map((b) => [[num(b[0]), num(b[1])], [num(b[2]), num(b[3])]]),
    drivers,
  };
}

function driverFrom(b: string[], k: number): DxoDriver {
  // Find fields by their comments: the block is 34 lines in older files, 39 in XSim 4.
  const field = (re: RegExp) => b.find((l) => re.test(l.split("//")[1] ?? ""));
  const ref = value(field(/^\s*RefDes/i)) || String(k + 1);
  return {
    ref: `D${ref}`,
    name: value(field(/^\s*Name/i)),
    x: num(field(/^\s*position X/i)),
    y: num(field(/^\s*position Y/i)),
    inverted: yes(field(/^\s*Inverted/i)),
    muted: yes(field(/^\s*Muted/i)),
    gainDb: num(field(/^\s*dBGain/i)),
    delay: num(field(/^\s*Delay\s*$/i)),
    offsets: { x: num(field(/^\s*Xoffs/i)), y: num(field(/^\s*Yoffs/i)), z: num(field(/^\s*Zoffs/i)) },
    frdName: value(field(/^\s*FRD filename/i)),
    zmaName: value(field(/^\s*ZMA filename/i)),
    hilbert: yes(field(/^\s*Phase from Hilbert/i)),
    frd: null,
    zma: null,
  };
}

/* ---------------------------------------------------------------- the circuit */

type Pt = string;
const pt = (x: number, y: number): Pt => `${x},${y}`;

/** A one-port made of the file's parts: a part, or parts in series or in parallel. */
type Tree = { leaf: DxoPart } | { series: Tree[] } | { parallel: Tree[] };
interface Edge {
  a: Pt;
  b: Pt;
  tree: Tree;
}

/** Where a part's, driver's or the amplifier's pins sit, from their symbol's position. */
export function pins(kind: "part" | "driver" | "amp", x: number, y: number, horizontal = true): [Pt, Pt] {
  if (kind === "amp") return [pt(x + 3, y - 2), pt(x + 3, y + 2)];
  if (kind === "driver") return [pt(x - 1, y - 1), pt(x - 1, y + 1)];
  return horizontal ? [pt(x - 3, y), pt(x + 3, y)] : [pt(x, y - 3), pt(x, y + 3)];
}

export interface XsimWay {
  /** Indices into Dxo.drivers: one, or a bank of the same driver. */
  drivers: number[];
  wiring: "single" | "parallel" | "series";
  /** From the amplifier to the driver(s). */
  network: Part[];
  invert: boolean;
  levelDb: number;
}

export type XsimRefusal =
  | { reason: "subckt" }
  | { reason: "no-drivers" }
  /** One driver: nothing to cross over (the app's speaker has 2 ways or more). */
  | { reason: "one-way" }
  | { reason: "shared"; refs: string[]; drivers: string[] }
  /** Drivers wired together that the app can't hold as one way: different files, or series-parallel. */
  | { reason: "bank"; why: "files" | "series-parallel"; drivers: string[] }
  | { reason: "not-ladder"; refs: string[] }
  | { reason: "too-big"; what: "parts" | "ways"; count: number };

export interface XsimResult {
  ways: XsimWay[];
  /** What was left out or changed on the way in, in words. */
  notes: string[];
}

export const MAX_XSIM_WAYS = 5;
export const MAX_XSIM_PARTS = 12;
/** A capacitor's ESR at or above this (Ω) is kept, as a resistor in series. */
export const ESR_KEEP = 0.1;

/** XSim's circuit as ways of ladder parts, or why it can't be. */
export function xsimWays(d: Dxo): XsimResult | XsimRefusal {
  if (d.subckts > 0) return { reason: "subckt" };
  const notes: string[] = [];
  // Nodes: wire ends, pins at the same point, every ground and the amplifier's − pin.
  const parent = new Map<Pt, Pt>();
  const find = (p: Pt): Pt => {
    if (!parent.has(p)) parent.set(p, p);
    let r = p;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let q = p;
    while (parent.get(q) !== r) {
      const n = parent.get(q)!;
      parent.set(q, r);
      q = n;
    }
    return r;
  };
  const join = (a: Pt, b: Pt) => parent.set(find(a), find(b));
  for (const [[x1, y1], [x2, y2]] of d.wires) join(pt(x1, y1), pt(x2, y2));
  const [ap, am] = pins("amp", d.amp.x, d.amp.y);
  // A pin or a wire's end that lies along another wire is connected to it (XSim joins them).
  const points = new Set<Pt>([ap, am, ...d.grounds.map((g) => pt(g.x, g.y)), ...d.wires.flatMap(([a, b]) => [pt(a[0], a[1]), pt(b[0], b[1])])]);
  for (const p of d.parts) for (const q of pins("part", p.x, p.y, p.horizontal)) points.add(q);
  for (const x of d.drivers) for (const q of pins("driver", x.x, x.y)) points.add(q);
  for (const [[x1, y1], [x2, y2]] of d.wires) {
    for (const q of points) {
      const [x, y] = q.split(",").map(Number) as [number, number];
      const along = (x1 === x2 && x === x1 && y >= Math.min(y1, y2) && y <= Math.max(y1, y2)) || (y1 === y2 && y === y1 && x >= Math.min(x1, x2) && x <= Math.max(x1, x2));
      if (along) join(q, pt(x1, y1));
    }
  }
  for (const g of d.grounds) join(pt(g.x, g.y), am);
  const live = d.parts.filter((p) => p.subckt < 0 || p.subckt === undefined);
  for (const p of live) if (p.state === 0) join(...pins("part", p.x, p.y, p.horizontal));
  const A = () => find(ap);
  const G = () => find(am);
  let edges: Edge[] = live.filter((p) => p.state === 1).map((p) => {
    const [a, b] = pins("part", p.x, p.y, p.horizontal);
    return { a: find(a), b: find(b), tree: { leaf: p } };
  });
  const open = live.filter((p) => p.state === 2).map((p) => p.ref);
  if (open.length) notes.push(`Left out (open in XSim): ${open.join(", ")}.`);
  const shorted = live.filter((p) => p.state === 0).map((p) => p.ref);
  if (shorted.length) notes.push(`Shorted in XSim, so left out: ${shorted.join(", ")}.`);

  const active = d.drivers.map((x, k) => ({ x, k })).filter(({ x }) => !x.muted);
  const muted = d.drivers.filter((x) => x.muted).map(label);
  if (muted.length) notes.push(`Muted in XSim, so left out: ${muted.join(", ")}.`);
  if (!active.length) return { reason: "no-drivers" };
  const loads = active.map(({ x, k }) => {
    const [p, m] = pins("driver", x.x, x.y);
    return { k, p: find(p), m: find(m) };
  });
  // Every node name from here on is its root.
  edges = edges.map((e) => ({ ...e, a: find(e.a), b: find(e.b) })).filter((e) => e.a !== e.b);

  // Banks: drivers on the same two nodes (parallel), or in a chain through nodes nothing else
  // touches (series).
  const banks: { drivers: number[]; wiring: XsimWay["wiring"]; p: Pt; m: Pt }[] = [];
  const left = [...loads];
  while (left.length) {
    const first = left.shift()!;
    const bank = { drivers: [first.k], wiring: "single" as XsimWay["wiring"], p: first.p, m: first.m };
    for (let j = left.length - 1; j >= 0; j--) {
      const o = left[j]!;
      if (o.p === bank.p && o.m === bank.m) {
        bank.drivers.push(o.k);
        bank.wiring = "parallel";
        left.splice(j, 1);
      }
    }
    // A parallel group feeding more drivers (2 × 2 and the like): the app holds a way's
    // drivers in parallel or in series, not both.
    if (bank.wiring === "parallel" && bank.m !== G() && !edges.some((e) => e.a === bank.m || e.b === bank.m) && left.some((o) => o.p === bank.m)) {
      return { reason: "bank", why: "series-parallel", drivers: [...bank.drivers, ...left.filter((o) => o.p === bank.m).map((o) => o.k)].map((k) => label(d.drivers[k]!)) };
    }
    // Series: the bank's − node touches only the next driver's + (no part, no ground).
    for (;;) {
      if (bank.wiring === "parallel") break;
      const nextIdx = left.findIndex((o) => o.p === bank.m);
      if (nextIdx < 0) break;
      const touched = edges.some((e) => e.a === bank.m || e.b === bank.m) || bank.m === G() || bank.m === A();
      const others = loads.filter((o) => o.p === bank.m || o.m === bank.m).length;
      if (touched || others !== 2) break;
      const next = left.splice(nextIdx, 1)[0]!;
      bank.drivers.push(next.k);
      bank.wiring = "series";
      bank.m = next.m;
    }
    banks.push(bank);
  }
  // Drivers parked on the drawing with no path to the amplifier (XSim allows it) are left out.
  const fromAmp = new Set<Pt>([A()]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const e of edges) {
      for (const [x, y] of [[e.a, e.b], [e.b, e.a]] as const) {
        if (fromAmp.has(x) && !fromAmp.has(y) && x !== G()) {
          fromAmp.add(y);
          grew = true;
        }
      }
    }
  }
  const parked = banks.filter((b) => !fromAmp.has(b.p));
  if (parked.length) notes.push(`Not connected to the amplifier, left out: ${parked.flatMap((b) => b.drivers.map((k) => label(d.drivers[k]!))).join(", ")}.`);
  for (const b of parked) banks.splice(banks.indexOf(b), 1);
  if (!banks.length) return { reason: "no-drivers" };
  if (banks.length === 1) return { reason: "one-way" };
  for (const b of banks) {
    if (b.drivers.length < 2) continue;
    const files = new Set(b.drivers.map((k) => d.drivers[k]!.frdName.toLowerCase()));
    if (files.size > 1) return { reason: "bank", why: "files", drivers: b.drivers.map((k) => label(d.drivers[k]!)) };
  }
  if (banks.length > MAX_XSIM_WAYS) return { reason: "too-big", what: "ways", count: banks.length };

  // Parts straight across the amplifier don't change what the drivers get.
  const across = edges.filter((e) => (e.a === A() && e.b === G()) || (e.a === G() && e.b === A()));
  if (across.length) notes.push(`Across the amplifier only (no effect on the drivers), left out: ${across.flatMap((e) => refsOf(e.tree)).join(", ")}.`);
  edges = edges.filter((e) => !across.includes(e));

  // Each bank's parts: everything reachable from its nodes without passing the amplifier's
  // + or ground.
  const reach = (start: Pt[]) => {
    const seen = new Set<Edge>();
    const nodes = new Set<Pt>(start);
    const stack = start.filter((n) => n !== A() && n !== G());
    while (stack.length) {
      const n = stack.pop()!;
      for (const e of edges) {
        if (seen.has(e) || (e.a !== n && e.b !== n)) continue;
        seen.add(e);
        const o = e.a === n ? e.b : e.a;
        if (!nodes.has(o)) {
          nodes.add(o);
          if (o !== A() && o !== G()) stack.push(o);
        }
      }
    }
    return seen;
  };
  const owned = banks.map((b) => reach([b.p, b.m]));
  const used = new Set<Edge>();
  for (let i = 0; i < owned.length; i++) {
    for (let j = i + 1; j < owned.length; j++) {
      const both = [...owned[i]!].filter((e) => owned[j]!.has(e));
      if (both.length) return { reason: "shared", refs: both.flatMap((e) => refsOf(e.tree)), drivers: [banks[i]!, banks[j]!].map((b) => label(d.drivers[b.drivers[0]!]!)) };
    }
    for (const e of owned[i]!) used.add(e);
  }
  const loose = edges.filter((e) => !used.has(e)).flatMap((e) => refsOf(e.tree));
  if (loose.length) notes.push(`Not connected to a driver, left out: ${loose.join(", ")}.`);

  const ways: XsimWay[] = [];
  const escNotes = new Set<string>();
  for (let i = 0; i < banks.length; i++) {
    const b = banks[i]!;
    const net = ladderOf([...owned[i]!], A(), G(), b.p, b.m, escNotes);
    if ("refs" in net) return { reason: "not-ladder", refs: net.refs };
    if (net.parts.length > MAX_XSIM_PARTS) return { reason: "too-big", what: "parts", count: net.parts.length };
    const first = d.drivers[b.drivers[0]!]!;
    ways.push({ drivers: b.drivers, wiring: b.wiring, network: net.parts, invert: first.inverted !== d.ampInverted, levelDb: first.gainDb });
  }
  notes.push(...escNotes);
  return { ways, notes };
}

const label = (x: DxoDriver) => x.name || x.frdName || x.ref;

function refsOf(t: Tree): string[] {
  if ("leaf" in t) return [t.leaf.ref];
  return ("series" in t ? t.series : t.parallel).flatMap(refsOf);
}

/**
 * One way's parts as a ladder from the amplifier (A) to the driver (+ at P, − at M), ground G.
 * Parallel parts between the same nodes merge, parts in a row through a node nothing else
 * touches merge; what's left must be a chain A → … → P with at most one shunt to ground at each
 * node, and from M a chain back to ground with no shunts (parts in the return wire, moved to the
 * hot side: the same circuit for a way on its own).
 */
function ladderOf(own: Edge[], A: Pt, G: Pt, P: Pt, M: Pt, notes: Set<string>): { parts: Part[] } | { refs: string[] } {
  let es = own.map((e) => ({ ...e }));
  const keep = new Set([A, G, P, M]);
  for (let changed = true; changed; ) {
    changed = false;
    // Parallel: same two nodes.
    const byPair = new Map<string, Edge[]>();
    for (const e of es) {
      const key = [e.a, e.b].sort().join("|");
      byPair.set(key, [...(byPair.get(key) ?? []), e]);
    }
    if ([...byPair.values()].some((g) => g.length > 1)) {
      es = [...byPair.values()].map((g) => (g.length === 1 ? g[0]! : { a: g[0]!.a, b: g[0]!.b, tree: { parallel: g.flatMap((e) => ("parallel" in e.tree ? e.tree.parallel : [e.tree])) } }));
      changed = true;
      continue;
    }
    // Series: a node with exactly two parts and nothing else.
    const deg = new Map<Pt, Edge[]>();
    for (const e of es) for (const n of [e.a, e.b]) deg.set(n, [...(deg.get(n) ?? []), e]);
    for (const [n, two] of deg) {
      if (keep.has(n) || two.length !== 2) continue;
      const [e1, e2] = two as [Edge, Edge];
      const o1 = e1.a === n ? e1.b : e1.a;
      const o2 = e2.a === n ? e2.b : e2.a;
      // In a row, in order from o1 to o2 (a series list runs from its edge's a to its b).
      const from = (e: Edge, start: Pt) => {
        const list = "series" in e.tree ? e.tree.series : [e.tree];
        return e.a === start ? list : [...list].reverse();
      };
      es = es.filter((e) => e !== e1 && e !== e2);
      es.push({ a: o1, b: o2, tree: { series: [...from(e1, o1), ...from(e2, n)] } });
      changed = true;
      break;
    }
  }
  const all = es.flatMap((e) => refsOf(e.tree));
  // Return wire: M back to G through series parts only.
  const back: Tree[] = [];
  let at = M;
  while (at !== G) {
    const touching = es.filter((e) => e.a === at || e.b === at);
    if (touching.length !== 1) return { refs: touching.length ? touching.flatMap((e) => refsOf(e.tree)) : all };
    const e = touching[0]!;
    back.push(e.a === at || !("series" in e.tree) ? e.tree : { series: [...e.tree.series].reverse() });
    es = es.filter((x) => x !== e);
    at = e.a === at ? e.b : e.a;
    if (at === A || at === P) return { refs: all };
  }
  // Hot side: walk from A to P.
  const chain: { pos: "series" | "shunt"; tree: Tree }[] = [];
  const shuntAt = (n: Pt) => {
    const s = es.filter((e) => (e.a === n && e.b === G) || (e.b === n && e.a === G));
    for (const e of s) {
      chain.push({ pos: "shunt", tree: e.tree });
      es = es.filter((x) => x !== e);
    }
  };
  at = A;
  const visited = new Set<Pt>([A]);
  while (at !== P) {
    shuntAt(at);
    const next = es.filter((e) => (e.a === at || e.b === at) && e.a !== G && e.b !== G);
    if (next.length !== 1) return { refs: next.length ? next.flatMap((e) => refsOf(e.tree)) : all };
    const e = next[0]!;
    chain.push({ pos: "series", tree: e.a === at || !("series" in e.tree) ? e.tree : { series: [...e.tree.series].reverse() } });
    es = es.filter((x) => x !== e);
    at = e.a === at ? e.b : e.a;
    if (visited.has(at)) return { refs: refsOf(e.tree) };
    visited.add(at);
  }
  shuntAt(P);
  for (const t of back) chain.push({ pos: "series", tree: t });
  if (es.length) return { refs: es.flatMap((e) => refsOf(e.tree)) };
  // Shunts across the amplifier were taken out above; a shunt at A here means the chain
  // started with one, which the ladder holds as a first shunt part.
  const parts: Part[] = [];
  for (const c of chain) {
    const got = partsOf(c.tree, c.pos, notes);
    if (!got) return { refs: refsOf(c.tree) };
    parts.push(...got);
  }
  return { parts };
}

const mH = (h: number) => h * 1e3;
const uF = (f: number) => f * 1e6;

/** A capacitor's ESR becomes a resistor in series when it's big enough to matter. */
function capR(p: DxoPart, notes: Set<string>): number {
  if (p.esr >= ESR_KEEP) return p.esr;
  if (p.esr > 0) notes.add(`Capacitor ESR under ${ESR_KEEP} Ω is left out.`);
  return 0;
}

/**
 * The app's parts for one branch of the ladder. Parts in a row in the line are written as
 * several series parts, branches side by side across it as several shunts; what's left must
 * be one of the app's part kinds.
 */
function partsOf(t: Tree, pos: "series" | "shunt", notes: Set<string>): Part[] | null {
  if (pos === "series" && "series" in t) {
    const out: Part[] = [];
    for (const c of t.series) {
      const p = partsOf(c, "series", notes);
      if (!p) return single(t, pos, notes);
      out.push(...p);
    }
    return out;
  }
  if (pos === "shunt" && "parallel" in t) {
    const out: Part[] = [];
    for (const c of t.parallel) {
      const p = single(c, pos, notes);
      if (!p) return single(t, pos, notes);
      out.push(...p);
    }
    return out;
  }
  return single(t, pos, notes);
}

/** One branch as a single app part (or a coil + resistor folded into the coil's DCR). */
function single(t: Tree, pos: "series" | "shunt", notes: Set<string>): Part[] | null {
  if ("leaf" in t) {
    const p = t.leaf;
    // XSim's resistor rating is in watts, as the app's; its coil and capacitor ratings aren't
    // in the app's units, so they're left for the builder to type.
    if (p.type === "R") return [{ pos, kind: "R", R: p.value, ...(p.rating > 0 ? { rating: p.rating } : {}) }];
    if (p.type === "L") return [{ pos, kind: "L", L: mH(p.value), rL: p.esr }];
    const r = capR(p, notes);
    return [r ? { pos, kind: "RC", R: r, C: uF(p.value) } : { pos, kind: "C", C: uF(p.value) }];
  }
  if ("series" in t) {
    // R, L and C in a row: one of R+L (coil DCR), R+C, L+C, R+L+C. A group of resistors (or of
    // capacitors) side by side in the row counts as one, like a Zobel with two resistors in parallel.
    const ps: DxoPart[] = [];
    let R = 0;
    let groupInvC = 0;
    for (const c of t.series) {
      if ("leaf" in c) ps.push(c.leaf);
      else if (onlyR(c) !== null) R += onlyR(c)!;
      else if (onlyC(c, notes) !== null) groupInvC += 1 / Math.max(onlyC(c, notes)!, 1e-18);
      else return null;
    }
    const Ls = ps.filter((p) => p.type === "L");
    const Cs = ps.filter((p) => p.type === "C");
    R += ps.filter((p) => p.type === "R").reduce((s, p) => s + p.value, 0);
    let rL = 0;
    let L = 0;
    for (const l of Ls) {
      L += l.value;
      rL += l.esr;
    }
    let invC = groupInvC;
    for (const c of Cs) {
      invC += 1 / Math.max(c.value, 1e-18);
      R += capR(c, notes);
    }
    const hasC = Cs.length > 0 || groupInvC > 0;
    const C = hasC ? 1 / invC : 0;
    if (Ls.length && hasC) return [{ pos, kind: "RLC", R, L: mH(L), rL, C: uF(C) }];
    if (Ls.length) return [{ pos, kind: "L", L: mH(L), rL: rL + R }];
    if (hasC) return R > 0 ? [{ pos, kind: "RC", R, C: uF(C) }] : [{ pos, kind: "C", C: uF(C) }];
    return [{ pos, kind: "R", R }];
  }
  // Side by side: R ∥ C, R ∥ L ∥ C, L ∥ C, R ∥ L, each with at most one of each (like ones combine).
  let g = 0;
  let C = 0;
  let coil: { L: number; rL: number } | null = null;
  for (const c of t.parallel) {
    const r = onlyR(c);
    const cap = onlyC(c, notes);
    if (r !== null) g += 1 / Math.max(r, 1e-12);
    else if (cap !== null) C += cap;
    else {
      const k = coilOf(c);
      if (!k || coil) return null;
      coil = k;
    }
  }
  const R = g > 0 ? 1 / g : 0;
  if (coil) return [{ pos, kind: "RLCp", R, L: mH(coil.L), rL: coil.rL, C: uF(C) || 1e-9 }];
  if (C > 0 && R > 0) return [{ pos, kind: "RCp", R, C: uF(C) }];
  if (C > 0) return [{ pos, kind: "C", C: uF(C) }];
  return [{ pos, kind: "R", R }];
}

/** A coil, or a coil with resistors in series (more DCR). */
function coilOf(t: Tree): { L: number; rL: number } | null {
  if ("leaf" in t) return t.leaf.type === "L" ? { L: t.leaf.value, rL: t.leaf.esr } : null;
  if (!("series" in t)) return null;
  let L = 0;
  let rL = 0;
  for (const c of t.series) {
    if (!("leaf" in c) || c.leaf.type === "C") return null;
    if (c.leaf.type === "L") {
      L += c.leaf.value;
      rL += c.leaf.esr;
    } else rL += c.leaf.value;
  }
  return L > 0 ? { L, rL } : null;
}

/** A branch of resistors only (in a row or side by side): its resistance. */
function onlyR(t: Tree): number | null {
  if ("leaf" in t) return t.leaf.type === "R" ? t.leaf.value : null;
  const rs = ("series" in t ? t.series : t.parallel).map(onlyR);
  if (rs.some((r) => r === null)) return null;
  return "series" in t ? rs.reduce((a, b) => a! + b!, 0)! : 1 / rs.reduce((a, b) => a! + 1 / Math.max(b!, 1e-12), 0)!;
}

/** A branch of capacitors only, with no ESR worth keeping: its capacitance (F). */
function onlyC(t: Tree, notes: Set<string>): number | null {
  if ("leaf" in t) return t.leaf.type === "C" && capR(t.leaf, notes) === 0 ? t.leaf.value : null;
  const cs = ("series" in t ? t.series : t.parallel).map((c) => onlyC(c, notes));
  if (cs.some((c) => c === null)) return null;
  return "series" in t ? 1 / cs.reduce((a, b) => a! + 1 / Math.max(b!, 1e-18), 0)! : cs.reduce((a, b) => a! + b!, 0)!;
}
