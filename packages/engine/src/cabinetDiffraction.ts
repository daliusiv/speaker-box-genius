/**
 * A driver on the front of a closed rectangular cabinet, heard far away in any direction: the
 * pressure against a free point source of the same volume velocity at the cone's centre.
 *
 * Edge diffraction (Biot–Tolstoy–Medwin edge sources; Svensson, Fred & Vanderkooy, JASA 106(5),
 * 1999), the model of validation/bem/btm_box.py: the twelve cabinet edges are 90° wedges (wedge
 * index ν = 2/3). The cone lights the four front edges; every edge re-radiates to the listener and
 * along the faces it shares to the other edges, and so on. Each hop along a face carries ½.
 *
 *   F(u) = D(u) + Σ₁ + Σ₂ + …
 *
 * D(u): the direct sound — 2 × the piston's own directivity on the front side (the front is a
 * wall for its own cone), 1 when grazing the front, 0 behind. Σₙ: n-th order edge paths. A small
 * cabinet at low frequency gives F → 1 in every direction (a free point source); a big front at
 * high frequency gives 2 × the piston in front.
 *
 * Checked against a closed-box BEM (validation/bem/bem_box.py) and the Python model it ports.
 * The cone lights the edges as a point source at its centre times the piston's grazing
 * directivity 2·J₁(ka)/(ka) (the edges lie in the cone's own plane).
 *
 * Cost: below ~1.2 kHz all orders on 5 cm nodes (front edges at most D/6 apart), stopping once an
 * order adds < 0.1 % (orderTol); above it fewer orders on nodes spaced to the
 * wavelength (orders ≤ 3 to 2.4 kHz, ≤ 2 above: within ~0.05 / 0.4 dB of the full sum). The
 * field is worked out on its own log grid and interpolated to the caller's frequencies.
 */
import type { Complex } from "./complex.ts";
import { gauss } from "./edgeDiffraction.ts";
import { besselJ1 } from "./line.ts";

export interface Cabinet {
  /** Outside width, height and depth (m). */
  w: number;
  h: number;
  d: number;
}

/** A cone on the front: centre from the left and bottom edges (m), radius (m; 0 for a point). */
export interface FrontSource {
  x: number;
  y: number;
  a: number;
}

export type Dir3 = readonly [number, number, number];

/**
 * A direction at `deg` from the front axis in the horizontal plane (+ towards the cabinet's
 * right as seen from the front, +x) or the vertical plane (+ up).
 */
export function cabinetDirection(deg: number, plane: "hor" | "ver"): Dir3 {
  const t = (deg * Math.PI) / 180;
  const s = Math.sin(t);
  const c = Math.cos(t);
  return plane === "hor" ? [s, 0, c] : [0, s, c];
}

const TWO_PI = 2 * Math.PI;
const THW = 1.5 * Math.PI;
const NU = 2 / 3;
const KN = -NU / (4 * Math.PI);
/** Gauss points (at least) per piece of a lit edge for the first order. */
const APEX_NODES = 40;

type Face = "F" | "R" | "L" | "Rt" | "B" | "Tp";
const NORMAL: Record<Face, Dir3> = { F: [0, 0, 1], R: [0, 0, -1], L: [-1, 0, 0], Rt: [1, 0, 0], B: [0, -1, 0], Tp: [0, 1, 0] };

interface Edge {
  p0: Dir3;
  t: Dir3;
  len: number;
  /** Into face A (along the face) and face A's outward normal. */
  a: Dir3;
  nA: Dir3;
  faces: [Face, Face];
  corner: boolean;
}

const dot = (p: Dir3, q: Dir3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const neg = (p: Dir3): Dir3 => [-p[0], -p[1], -p[2]];

function cabinetEdges(W: number, H: number, D: number): Edge[] {
  const E: Edge[] = [];
  const edge = (p0: Dir3, p1: Dir3, fA: Face, fB: Face) => {
    const v: Dir3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const len = Math.hypot(v[0], v[1], v[2]);
    const corner = fA !== "F" && fA !== "R" && fB !== "F" && fB !== "R";
    E.push({ p0, t: [v[0] / len, v[1] / len, v[2] / len], len, a: neg(NORMAL[fB]), nA: NORMAL[fA], faces: [fA, fB], corner });
  };
  const sides: [Face, number, number, number, number][] = [["B", 0, 0, W, 0], ["Rt", W, 0, W, H], ["Tp", W, H, 0, H], ["L", 0, H, 0, 0]];
  for (const [f, x0, y0, x1, y1] of sides) {
    edge([x0, y0, 0], [x1, y1, 0], f, "F");
    edge([x0, y0, -D], [x1, y1, -D], "R", f);
  }
  const corners: [number, number, Face, Face][] = [[0, 0, "L", "B"], [W, 0, "B", "Rt"], [W, H, "Rt", "Tp"], [0, H, "Tp", "L"]];
  for (const [x, y, f1, f2] of corners) edge([x, y, 0], [x, y, -D], f1, f2);
  return E;
}

/** Angles within 1e-9 of a multiple of π/2 snapped onto it (faces, zone boundaries). */
function snap(th: number): number {
  const q = Math.round(th / (Math.PI / 2));
  return Math.abs(th - (q * Math.PI) / 2) < 1e-9 ? (((q * Math.PI) / 2) % TWO_PI + TWO_PI) % TWO_PI : th;
}

/** Angle from face A (0…2π through the air), distance from the edge's line, and coordinate along it. */
function edgeCoords(e: Edge, q: Dir3): [number, number, number] {
  const rel: Dir3 = [q[0] - e.p0[0], q[1] - e.p0[1], q[2] - e.p0[2]];
  const c = dot(rel, e.t);
  const v: Dir3 = [rel[0] - c * e.t[0], rel[1] - c * e.t[1], rel[2] - c * e.t[2]];
  const r = Math.hypot(v[0], v[1], v[2]);
  const th = snap(((Math.atan2(dot(v, e.nA), dot(v, e.a)) % TWO_PI) + TWO_PI) % TWO_PI);
  return [th, r, c];
}

/** sin and cos of ν·φ for the four φ = π ± θS ± θR of the BTM β (sin 0 where it vanishes: a zone boundary). */
function trig(thS: number, thR: number): Float64Array {
  const t = new Float64Array(8);
  let q = 0;
  for (const s1 of [1, -1])
    for (const s2 of [1, -1]) {
      const phi = Math.PI + s1 * thS + s2 * thR;
      const sn = Math.sin(NU * phi);
      t[q++] = Math.abs(sn) < 1e-12 ? 0 : sn;
      t[q++] = Math.cos(NU * phi);
    }
  return t;
}

/** The BTM β for a 90° wedge, from trig(θS, θR) and cosh η. */
function betaT(t: Float64Array, chEta: number): number {
  const x = Math.max(chEta, 1);
  const r = x + Math.sqrt(x * x - 1);
  const rn = Math.exp(NU * Math.log(r));
  const C = (rn + 1 / rn) / 2; // cosh(ν·acosh x)
  let out = 0;
  if (t[0] !== 0) out += t[0]! / (C - t[1]!);
  if (t[2] !== 0) out += t[2]! / (C - t[3]!);
  if (t[4] !== 0) out += t[4]! / (C - t[5]!);
  if (t[6] !== 0) out += t[6]! / (C - t[7]!);
  return out;
}


const faceAngle = (e: Edge, f: Face) => (e.faces[0] === f ? 0 : THW);

/** Nodes on every edge at spacing h (front edges at most D/6, rear edges D/2, so front–rear hops are resolved). */
interface Nodes {
  E: Edge[];
  n: number;
  P: Float64Array; // 3n
  w: Float64Array;
  eid: Int32Array;
  /** Shared face between edges (index into faces list) or -1. */
  share: Int8Array; // 12 × 12
  /** Per node pair i→j: distance; edge coords of node j seen from node i's edge (θ, r, c). */
  d: Float64Array;
  th: Float64Array;
  r: Float64Array;
  c: Float64Array;
  cSelf: Float64Array;
  /** Node pairs i → j along a shared face (flat index i·n + j). */
  pairs: Int32Array;
}
const FACES: Face[] = ["F", "R", "L", "Rt", "B", "Tp"];

function nodes(cab: Cabinet, h: number): Nodes {
  const E = cabinetEdges(cab.w, cab.h, cab.d);
  // Front edges at most D/6 apart: the hop front edge → rear edge across a side face is only D
  // long, and behind a shallow box (D ≈ 15 cm) 5 cm nodes leave up to ~3 dB (closed-box BEM).
  const hF = Math.min(h, Math.max(cab.d, 1e-3) / 6);
  const hD = Math.min(h, Math.max(cab.d, 1e-3) / 2);
  const Ps: number[] = [];
  const ws: number[] = [];
  const ids: number[] = [];
  E.forEach((e, k) => {
    const m = Math.max(6, Math.ceil(e.len / (e.corner ? h : e.faces.includes("F") ? hF : hD)));
    const { s, w: wq } = gauss(m);
    for (let i = 0; i < m; i++) {
      const u = s[i]!;
      const t = u * u * (3 - 2 * u) * e.len;
      ws.push(wq[i]! * 6 * u * (1 - u) * e.len);
      Ps.push(e.p0[0] + t * e.t[0], e.p0[1] + t * e.t[1], e.p0[2] + t * e.t[2]);
      ids.push(k);
    }
  });
  const n = ids.length;
  const P = Float64Array.from(Ps);
  const share = new Int8Array(144).fill(-1);
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 12; j++) {
      if (i === j) continue;
      const f = E[i]!.faces.find((x) => E[j]!.faces.includes(x));
      if (f) share[i * 12 + j] = FACES.indexOf(f);
    }
  const d = new Float64Array(n * n);
  const th = new Float64Array(n * n);
  const r = new Float64Array(n * n);
  const c = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    const e = E[ids[i]!]!;
    for (let j = 0; j < n; j++) {
      const q: Dir3 = [P[3 * j]!, P[3 * j + 1]!, P[3 * j + 2]!];
      d[i * n + j] = Math.hypot(q[0] - P[3 * i]!, q[1] - P[3 * i + 1]!, q[2] - P[3 * i + 2]!);
      const [a, b, cc] = edgeCoords(e, q);
      th[i * n + j] = a;
      r[i * n + j] = b;
      c[i * n + j] = cc;
    }
  }
  const cSelf = new Float64Array(n);
  for (let i = 0; i < n; i++) cSelf[i] = c[i * n + i]!;
  const pairs: number[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (share[ids[i]! * 12 + ids[j]!]! >= 0) pairs.push(i * n + j);
  return { E, n, P, w: Float64Array.from(ws), eid: Int32Array.from(ids), share, d, th, r, c, cSelf, pairs: Int32Array.from(pairs) };
}

/** Geometry that doesn't depend on frequency or direction: the cone's first hop and the edge-to-edge hops. */
interface SourceKernels {
  /** Cone → node i distance, and whether node i's edge has the front as a face (with its angle). */
  m: Float64Array;
  ok: Uint8Array;
  thS: Float64Array;
  cS: Float64Array;
  rS: Float64Array;
  /** First hop cone → i → j (real), n × n. */
  first: Float64Array;
}

function sourceKernels(N: Nodes, cab: FrontSource): SourceKernels {
  const { n, E, eid, P, d, c, r, cSelf, w, share } = N;
  const S: Dir3 = [cab.x, cab.y, 0];
  const m = new Float64Array(n);
  const ok = new Uint8Array(n);
  const thS = new Float64Array(n);
  const cS = new Float64Array(n);
  const rS = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const e = E[eid[i]!]!;
    m[i] = Math.hypot(P[3 * i]! - S[0], P[3 * i + 1]! - S[1], P[3 * i + 2]! - S[2]);
    ok[i] = e.faces.includes("F") ? 1 : 0;
    thS[i] = ok[i] ? faceAngle(e, "F") : 0;
    const [, rr, cc] = edgeCoords(e, S);
    cS[i] = cc;
    rS[i] = rr;
  }
  const first = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    if (!ok[i]) continue;
    const ei = eid[i]!;
    const t0 = trig(thS[i]!, 0);
    const t1 = trig(thS[i]!, THW);
    for (let j = 0; j < n; j++) {
      const f = share[ei * 12 + eid[j]!]!;
      if (f < 0) continue;
      const ch = (m[i]! * d[i * n + j]! + (cSelf[i]! - cS[i]!) * (cSelf[i]! - c[i * n + j]!)) / (rS[i]! * r[i * n + j]!);
      const t = faceAngle(E[ei]!, FACES[f]!) === 0 ? t0 : t1;
      first[i * n + j] = (KN * betaT(t, ch) * w[i]!) / m[i]!;
    }
  }
  return { m, ok, thS, cS, rS, first };
}

/**
 * Hop i → j → l for orders ≥ 3, stored per face pair i → j (the index into `Nodes.pairs`) over
 * the nodes l that node j shares a face with: `outs[j]` lists those l, `at[q]` is where pair q's
 * row starts (Float32).
 */
interface Mid {
  outs: Int32Array[];
  at: Int32Array;
  val: Float32Array;
}
function midKernel(N: Nodes): Mid {
  const { n, E, eid, d, c, r, cSelf, w, share, pairs } = N;
  const T = [trig(0, 0), trig(0, THW), trig(THW, 0), trig(THW, THW)];
  const outs: Int32Array[] = [];
  for (let j = 0; j < n; j++) {
    const o: number[] = [];
    for (let l = 0; l < n; l++) if (share[eid[j]! * 12 + eid[l]!]! >= 0) o.push(l);
    outs.push(Int32Array.from(o));
  }
  const at = new Int32Array(pairs.length + 1);
  for (let q = 0; q < pairs.length; q++) at[q + 1] = at[q]! + outs[pairs[q]! % n]!.length;
  const val = new Float32Array(at[pairs.length]!);
  for (let q = 0; q < pairs.length; q++) {
    const p = pairs[q]!;
    const i = (p / n) | 0;
    const j = p - i * n;
    const ej = eid[j]!;
    const fang = faceAngle(E[ej]!, FACES[share[eid[i]! * 12 + ej]!]!);
    const o = outs[j]!;
    for (let t = 0; t < o.length; t++) {
      const l = o[t]!;
      const fl = share[ej * 12 + eid[l]!]!;
      const ch = (d[i * n + j]! * d[j * n + l]! + (cSelf[j]! - c[j * n + i]!) * (cSelf[j]! - c[j * n + l]!)) / (r[j * n + i]! * r[j * n + l]!);
      val[at[q]! + t] = KN * betaT(T[(fang === 0 ? 0 : 2) + (faceAngle(E[ej]!, FACES[fl]!) === 0 ? 0 : 1)]!, ch) * w[j]!;
    }
  }
  return { outs, at, val };
}

/** Per direction (shared by every cone on the cabinet): each node's path gain P·u and the last hop i → j → listener, per face pair. */
interface Listener {
  pu: Float64Array;
  /** Last-hop weight per entry of `Nodes.pairs`. */
  last: Float64Array;
  uz: number;
}

function listenerKernels(N: Nodes, u: Dir3, withLast: boolean): Listener {
  const { n, E, eid, P, d, c, r, cSelf, w, share, pairs } = N;
  const st = new Float64Array(n);
  const thR = new Float64Array(n);
  const wr = new Float64Array(n);
  const pu = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const e = E[eid[i]!]!;
    const s = dot(u, e.t);
    st[i] = s;
    pu[i] = P[3 * i]! * u[0] + P[3 * i + 1]! * u[1] + P[3 * i + 2]! * u[2];
    if (Math.abs(s) > 1 - 1e-12) continue;
    const v: Dir3 = [u[0] - s * e.t[0], u[1] - s * e.t[1], u[2] - s * e.t[2]];
    const th = snap(((Math.atan2(dot(v, e.nA), dot(v, e.a)) % TWO_PI) + TWO_PI) % TWO_PI);
    thR[i] = th;
    wr[i] = th > THW + 1e-12 ? 0 : th === 0 || th === THW ? 0.5 : 1;
  }
  const last = new Float64Array(withLast ? pairs.length : 0);
  if (withLast) {
    const T0 = Array.from({ length: n }, (_, j) => trig(0, thR[j]!));
    const T1 = Array.from({ length: n }, (_, j) => trig(THW, thR[j]!));
    for (let q = 0; q < pairs.length; q++) {
      const p = pairs[q]!;
      const i = (p / n) | 0;
      const j = p - i * n;
      if (wr[j] === 0) continue;
      const ej = eid[j]!;
      const f = share[eid[i]! * 12 + ej]!;
      const sq = Math.sqrt(Math.max(1 - st[j]! ** 2, 1e-30));
      const ch = (d[p]! - (cSelf[j]! - c[j * n + i]!) * st[j]!) / (r[j * n + i]! * sq);
      last[q] = KN * betaT(faceAngle(E[ej]!, FACES[f]!) === 0 ? T0[j]! : T1[j]!, ch) * w[j]! * wr[j]!;
    }
  }
  return { pu, last, uz: u[2] };
}

/**
 * First order for one cone and direction, on its own quadrature: each lit edge split at its apex
 * (the shortest path cone → edge → listener) and graded towards both ends of each piece. Near a
 * shadow or reflection boundary the integrand peaks sharply at the apex, which shared nodes miss.
 * Returns weight and path (cone → edge point, less its gain towards the listener, against the
 * cone centre's) per quadrature point.
 */
function firstOrder(E: Edge[], src: FrontSource, u: Dir3, h: number): { g: Float64Array; path: Float64Array } {
  const g: number[] = [];
  const path: number[] = [];
  for (const e of E) {
    if (!e.faces.includes("F")) continue;
    const s = dot(u, e.t);
    if (Math.abs(s) > 1 - 1e-12) continue;
    const v: Dir3 = [u[0] - s * e.t[0], u[1] - s * e.t[1], u[2] - s * e.t[2]];
    const th = snap(((Math.atan2(dot(v, e.nA), dot(v, e.a)) % TWO_PI) + TWO_PI) % TWO_PI);
    if (th > THW + 1e-12) continue;
    const wre = th === 0 || th === THW ? 0.5 : 1;
    const [, rS0, cS0] = edgeCoords(e, [src.x, src.y, 0]);
    const sq = Math.sqrt(1 - s * s);
    const cStar = Math.min(Math.max(cS0 + (rS0 * s) / sq, 0), e.len);
    const tt = trig(faceAngle(e, "F"), th);
    for (const [lo, hi] of [[0, cStar], [cStar, e.len]] as const) {
      if (hi - lo < 1e-9) continue;
      const nq = Math.max(APEX_NODES, Math.ceil((1.5 * (hi - lo)) / h));
      const { s: gs, w: gw } = gauss(nq);
      for (let q = 0; q < nq; q++) {
        const z = gs[q]!;
        const cc = lo + z * z * (3 - 2 * z) * (hi - lo);
        const wq = gw[q]! * 6 * z * (1 - z) * (hi - lo);
        const Q: Dir3 = [e.p0[0] + cc * e.t[0], e.p0[1] + cc * e.t[1], e.p0[2] + cc * e.t[2]];
        const mq = Math.hypot(Q[0] - src.x, Q[1] - src.y, Q[2]);
        const ch = (mq - (cc - cS0) * s) / (rS0 * sq);
        g.push((KN * betaT(tt, ch) * wq * wre) / mq);
        path.push(mq - ((Q[0] - src.x) * u[0] + (Q[1] - src.y) * u[1] + Q[2] * u[2]));
      }
    }
  }
  return { g: Float64Array.from(g), path: Float64Array.from(path) };
}

/** 2·J₁(x)/x (1 at x = 0). */
const jinc = (x: number) => (Math.abs(x) < 1e-6 ? 1 : (2 * besselJ1(x)) / x);

/** One band: [source][dir][freq]. */
function bandField(cab: Cabinet, srcs: readonly FrontSource[], fs: number[], dirs: readonly Dir3[], h: number, orders: number, c0: number, orderTol: number): Complex[][][] {
  const N = nodes(cab, h);
  const { n, d, pairs } = N;
  const mid = orders >= 3 ? midKernel(N) : null;
  const Ls = dirs.map((u) => listenerKernels(N, u, orders >= 2));
  const out = srcs.map(() => dirs.map(() => fs.map(() => ({ re: 0, im: 0 }))));
  const invd = new Float64Array(n * n);
  for (const p of pairs) invd[p] = 0.5 / d[p]!;
  const Xr = new Float64Array(n * n);
  const Xi = new Float64Array(n * n);
  const Ar = new Float64Array(n * n);
  const Ai = new Float64Array(n * n);
  const Yr = new Float64Array(n * n);
  const Yi = new Float64Array(n * n);
  const edr = new Float64Array(n * n);
  const edi = new Float64Array(n * n);
  const erR = new Float64Array(n);
  const erI = new Float64Array(n);
  srcs.forEach((src, qs) => {
    const K = sourceKernels(N, src);
    const F1 = dirs.map((u) => firstOrder(N.E, src, u, h));
    fs.forEach((f, qf) => {
      const k = (TWO_PI * f) / c0;
      const gp = jinc(k * src.a);
      if (orders >= 2) {
        // Edge-to-edge amplitudes summed over orders ≥ 2 (the same for every listener).
        Xr.fill(0);
        Xi.fill(0);
        for (const p of pairs) {
          edr[p] = Math.cos(k * d[p]!) * invd[p]!;
          edi[p] = -Math.sin(k * d[p]!) * invd[p]!;
          const fr = K.first[p]!;
          if (fr === 0) continue;
          const i = (p / n) | 0;
          const ph = -k * K.m[i]!;
          const ar = gp * fr * Math.cos(ph);
          const ai = gp * fr * Math.sin(ph);
          Xr[p] = ar * edr[p]! - ai * edi[p]!;
          Xi[p] = ar * edi[p]! + ai * edr[p]!;
        }
        Ar.set(Xr);
        Ai.set(Xi);
        let size0 = 0;
        for (const p of pairs) size0 += Math.abs(Xr[p]!) + Math.abs(Xi[p]!);
        for (let ord = 3; ord <= orders && mid; ord++) {
          Yr.fill(0);
          Yi.fill(0);
          for (let q = 0; q < pairs.length; q++) {
            const p = pairs[q]!;
            const xr = Xr[p]!;
            const xi = Xi[p]!;
            if (xr === 0 && xi === 0) continue;
            const j = p % n;
            const o = mid.outs[j]!;
            const base = mid.at[q]!;
            const row = j * n;
            for (let t = 0; t < o.length; t++) {
              const mm = mid.val[base + t]!;
              const ix = row + o[t]!;
              Yr[ix] = Yr[ix]! + xr * mm;
              Yi[ix] = Yi[ix]! + xi * mm;
            }
          }
          let size = 0;
          for (const p of pairs) {
            const yr = Yr[p]!;
            const yi = Yi[p]!;
            const xr = yr * edr[p]! - yi * edi[p]!;
            const xi = yr * edi[p]! + yi * edr[p]!;
            Xr[p] = xr;
            Xi[p] = xi;
            Ar[p] = Ar[p]! + xr;
            Ai[p] = Ai[p]! + xi;
            size += Math.abs(xr) + Math.abs(xi);
          }
          if (size < orderTol * size0) break;
        }
      }
      dirs.forEach((u, qd) => {
        const L = Ls[qd]!;
        const sinT = Math.sqrt(Math.max(1 - L.uz * L.uz, 0));
        let re = (L.uz > 1e-12 ? 2 : Math.abs(L.uz) <= 1e-12 ? 1 : 0) * jinc(k * src.a * sinT);
        let im = 0;
        const F = F1[qd]!;
        for (let q = 0; q < F.g.length; q++) {
          const g = gp * F.g[q]!;
          re += g * Math.cos(k * F.path[q]!);
          im -= g * Math.sin(k * F.path[q]!);
        }
        if (orders >= 2) {
          const s0 = src.x * u[0] + src.y * u[1];
          for (let i = 0; i < n; i++) {
            erR[i] = Math.cos(k * (L.pu[i]! - s0));
            erI[i] = Math.sin(k * (L.pu[i]! - s0));
          }
          for (let q = 0; q < pairs.length; q++) {
            const w = L.last[q]!;
            if (w === 0) continue;
            const p = pairs[q]!;
            const j = p % n;
            const ar = Ar[p]! * w;
            const ai = Ai[p]! * w;
            re += ar * erR[j]! - ai * erI[j]!;
            im += ar * erI[j]! + ai * erR[j]!;
          }
        }
        out[qs]![qd]![qf] = { re, im };
      });
    });
  });
  return out;
}

export interface CabinetOptions {
  /** Speed of sound (m/s). Default 343.2. */
  c?: number;
  /** Points per octave of the field's own grid above 500 Hz (half that below), interpolated to the caller's; 0 = work out exactly the caller's frequencies. Default 12. */
  perOctave?: number;
  /** Edge nodes per wavelength above 2.5 kHz (at each band's top). Default 4. */
  nodesPerWavelength?: number;
  /** Above this, first order only (front within ~0.2 dB, rear within ~2 dB of orders ≤ 2 from 7 kHz up). Default 8 kHz. */
  order2TopHz?: number;
  /** Orders stop once one adds less than this share of the second order's size (summed over edge pairs). 1e-3 is within ~0.003 dB / 0.02° of the full sum. Default 1e-3. */
  orderTol?: number;
  /**
   * Work out only the caller's frequencies within [lo, hi] (Hz); the rest come back as 0. The grid,
   * nodes and orders are those of the whole call, so parts of one call merged together equal the
   * whole call (for splitting the work across Web Workers).
   */
  range?: readonly [number, number];
  /** Highest frequency worked out (Hz); above it the field is held at its last value. Default 20 kHz. */
  topHz?: number;
}

/**
 * Each cone's field in each direction at the given frequencies ([source][dir][freq]), against a
 * free point source at that cone's centre (phase referred to it). Cones on one cabinet share the
 * listener-side work, so pass all of a speaker's cones in one call.
 */
export function cabinetFields(cab: Cabinet, srcs: readonly FrontSource[], freqs: readonly number[], dirs: readonly Dir3[], opts: CabinetOptions = {}): Complex[][][] {
  // Every cone on the vertical centre line: left and right are mirror images, so each direction
  // with x < 0 is the mirror of one with x > 0 (worked out once).
  if (srcs.every((s) => Math.abs(s.x - cab.w / 2) < 1e-9) && dirs.some((u) => u[0] < -1e-12)) {
    const key = (u: Dir3) => `${Math.abs(u[0]).toFixed(12)},${u[1].toFixed(12)},${u[2].toFixed(12)}`;
    const uniq = new Map<string, number>();
    const half: Dir3[] = [];
    const map = dirs.map((u) => {
      const k = key(u);
      let i = uniq.get(k);
      if (i === undefined) {
        i = half.length;
        uniq.set(k, i);
        half.push([Math.abs(u[0]), u[1], u[2]]);
      }
      return i;
    });
    const res = cabinetFields(cab, srcs, freqs, half, opts);
    return res.map((perDir) => map.map((i) => perDir[i]!));
  }
  const c0 = opts.c ?? 343.2;
  const po = opts.perOctave ?? 12;
  const npw = opts.nodesPerWavelength ?? 4;
  const order2TopHz = opts.order2TopHz ?? 8000;
  const orderTol = opts.orderTol ?? 1e-3;
  const lo = Math.min(...freqs);
  const top = Math.min(opts.topHz ?? 20000, Math.max(...freqs));
  // The field's own grid (coarser where the field is smooth), split into bands with their node spacing and orders.
  const grid: number[] = [];
  if (po === 0) grid.push(...[...new Set(freqs.map((f) => Math.min(f, top)))].sort((x, y) => x - y));
  else
    for (let f = lo; ; ) {
      grid.push(Math.min(f, top));
      if (f >= top) break;
      f *= 2 ** (1 / (f < 500 ? po / 2 : po));
    }
  // Grid points to work out: all, or those that bracket the range's frequencies.
  const [rLo, rHi] = opts.range ?? [-Infinity, Infinity];
  let g0 = 0;
  let g1 = grid.length - 1;
  if (opts.range) {
    while (g0 < grid.length - 1 && grid[g0 + 1]! <= rLo) g0++;
    while (g1 > 0 && grid[g1 - 1]! >= Math.min(rHi, top)) g1--;
  }
  const bands: { fs: number[]; at: number[]; h: number; orders: number }[] = [];
  for (let gi = g0; gi <= g1; gi++) {
    const f = grid[gi]!;
    let h = 0.05;
    let orders = 200;
    if (f > 1200) {
      const fTop = Math.min(2 ** Math.ceil(Math.log2(f / 1200)) * 1200, top);
      h = Math.min(0.05, c0 / (fTop * (f <= 2400 ? 6 : npw)));
      orders = f <= 2400 ? 3 : f <= order2TopHz ? 2 : 1;
    }
    const b = bands.find((x) => x.h === h && x.orders === orders);
    if (b) {
      b.fs.push(f);
      b.at.push(gi);
    } else bands.push({ fs: [f], at: [gi], h, orders });
  }
  const field: Complex[][][] = srcs.map(() => dirs.map(() => grid.map(() => ({ re: 0, im: 0 }))));
  for (const b of bands) {
    const part = bandField(cab, srcs, b.fs, dirs, b.h, b.orders, c0, orderTol);
    part.forEach((perDir, qs) => perDir.forEach((row, qd) => row.forEach((z, k) => (field[qs]![qd]![b.at[k]!] = z))));
  }
  const lg = grid.map(Math.log);
  // Interpolate (log f; level and unwrapped phase) onto the caller's frequencies.
  return field.map((perDir) =>
    perDir.map((row) => {
      const L = row.map((z) => Math.log(Math.hypot(z.re, z.im) + 1e-30));
      const ph: number[] = [];
      row.forEach((z, i) => {
        let p = Math.atan2(z.im, z.re);
        if (i > 0) {
          const prev = ph[i - 1]!;
          while (p - prev > Math.PI) p -= TWO_PI;
          while (p - prev < -Math.PI) p += TWO_PI;
        }
        ph.push(p);
      });
      return freqs.map((f) => {
        if (f < rLo || f > rHi) return { re: 0, im: 0 };
        if (grid.length === 1) return row[0]!;
        const x = Math.log(Math.min(Math.max(f, lo), top));
        let i = 0;
        while (i < lg.length - 2 && lg[i + 1]! < x) i++;
        const t = (x - lg[i]!) / (lg[i + 1]! - lg[i]! || 1);
        const mag = Math.exp(L[i]! + t * (L[i + 1]! - L[i]!));
        const p = ph[i]! + t * (ph[i + 1]! - ph[i]!);
        return { re: mag * Math.cos(p), im: mag * Math.sin(p) };
      });
    }),
  );
}

/** One cone's field ([dir][freq]); see cabinetFields. */
export function cabinetField(cab: Cabinet & FrontSource, freqs: readonly number[], dirs: readonly Dir3[], opts: CabinetOptions = {}): Complex[][] {
  return cabinetFields(cab, [cab], freqs, dirs, opts)[0]!;
}
