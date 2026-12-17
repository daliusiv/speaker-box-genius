/**
 * A general circuit solver (modified nodal analysis, complex, one frequency at a time). The
 * ladder is the format a network is stored and edited in; it's compiled to a netlist and solved
 * here, so any topology can come later without a new engine, and every part's voltage and
 * current falls out for the parts list's ratings.
 *
 * Node 0 is ground. The amplifier is an ideal source (EMF 1 V) behind its output resistance rg,
 * driving the input node; the driver bank is the load between the load node and ground.
 */
import { cx, type Complex } from "../complex.ts";
import { partZ, type Part } from "./parts.ts";

export interface Branch {
  /** Nodes it joins (0 = ground). */
  a: number;
  b: number;
  /** Its impedance at w. */
  z: (w: number) => Complex;
  /** Index of the part it came from, if any. */
  part?: number;
}

export interface Netlist {
  /** Number of nodes, ground excluded (nodes are 1…nodes). */
  nodes: number;
  /** The node the amplifier drives (through rg). */
  input: number;
  /** The node the driver bank's + goes to (its − to ground). */
  load: number;
  branches: Branch[];
}

/** The ladder as a netlist: series parts open a new node, shunt parts go to ground. */
export function ladderNetlist(parts: readonly Part[]): Netlist {
  let node = 1;
  let nodes = 1;
  const branches: Branch[] = [];
  parts.forEach((p, i) => {
    if (p.off) return;
    if (p.pos === "series") {
      nodes += 1;
      branches.push({ a: node, b: nodes, z: (w) => partZ(p, w), part: i });
      node = nodes;
    } else {
      branches.push({ a: node, b: 0, z: (w) => partZ(p, w), part: i });
    }
  });
  return { nodes, input: 1, load: node, branches };
}

export interface Solution {
  /** Node voltages (index 0 = ground = 0). */
  v: Complex[];
  /** Current through each branch, a → b. */
  i: Complex[];
  /** Voltage across the load. */
  vLoad: Complex;
  /** Current into the load. */
  iLoad: Complex;
  /** Current from the amplifier. */
  iSource: Complex;
  /** What the amplifier sees at its terminals (rg not included). */
  zin: Complex;
}

export class CircuitError extends Error {}

/** Solve A·x = b in place (complex, partial pivoting). Throws on a singular system (a part of the circuit left floating). */
function solveLinear(re: number[][], im: number[][], br: number[], bi: number[]): { re: number[]; im: number[] } {
  const n = br.length;
  let scale = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) scale = Math.max(scale, Math.hypot(re[r]![c]!, im[r]![c]!));
  for (let col = 0; col < n; col++) {
    let piv = col;
    let best = 0;
    for (let r = col; r < n; r++) {
      const m = Math.hypot(re[r]![col]!, im[r]![col]!);
      if (m > best) {
        best = m;
        piv = r;
      }
    }
    if (!(best > 1e-14 * scale)) throw new CircuitError("A part of the circuit isn't connected to anything (a floating node).");
    if (piv !== col) {
      [re[col], re[piv]] = [re[piv]!, re[col]!];
      [im[col], im[piv]] = [im[piv]!, im[col]!];
      [br[col], br[piv]] = [br[piv]!, br[col]!];
      [bi[col], bi[piv]] = [bi[piv]!, bi[col]!];
    }
    const pr = re[col]![col]!;
    const pi = im[col]![col]!;
    const pd = pr * pr + pi * pi;
    for (let r = col + 1; r < n; r++) {
      const ar = re[r]![col]!;
      const ai = im[r]![col]!;
      if (ar === 0 && ai === 0) continue;
      // f = a / p
      const fr = (ar * pr + ai * pi) / pd;
      const fi = (ai * pr - ar * pi) / pd;
      for (let c = col; c < n; c++) {
        const xr = re[col]![c]!;
        const xi = im[col]![c]!;
        re[r]![c]! -= fr * xr - fi * xi;
        im[r]![c]! -= fr * xi + fi * xr;
      }
      br[r]! -= fr * br[col]! - fi * bi[col]!;
      bi[r]! -= fr * bi[col]! + fi * br[col]!;
    }
  }
  const xr = new Array<number>(n).fill(0);
  const xi = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sr = br[r]!;
    let si = bi[r]!;
    for (let c = r + 1; c < n; c++) {
      sr -= re[r]![c]! * xr[c]! - im[r]![c]! * xi[c]!;
      si -= re[r]![c]! * xi[c]! + im[r]![c]! * xr[c]!;
    }
    const pr = re[r]![r]!;
    const pi = im[r]![r]!;
    const pd = pr * pr + pi * pi;
    xr[r] = (sr * pr + si * pi) / pd;
    xi[r] = (si * pr - sr * pi) / pd;
  }
  return { re: xr, im: xi };
}

/**
 * Solve the network at w with the bank's impedance zl (null = no load: open circuit), the
 * amplifier's EMF (1 V unless given) behind rg, and optionally a current injected into the load node.
 */
export function solveCircuit(net: Netlist, w: number, zl: Complex | null, rg: number, opts: { emf?: number; inject?: Complex } = {}): Solution {
  const emf = opts.emf ?? 1;
  const n = net.nodes;
  // Unknowns: node voltages 1…n, then the source current (into the source's + node).
  const viaRg = rg > 0;
  const src = viaRg ? n + 1 : net.input; // the source's + node
  const nodes = viaRg ? n + 1 : n;
  const size = nodes + 1;
  const re = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const im = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const br = new Array<number>(size).fill(0);
  const bi = new Array<number>(size).fill(0);
  const stamp = (a: number, b: number, y: Complex) => {
    if (a > 0) {
      re[a - 1]![a - 1]! += y.re;
      im[a - 1]![a - 1]! += y.im;
    }
    if (b > 0) {
      re[b - 1]![b - 1]! += y.re;
      im[b - 1]![b - 1]! += y.im;
    }
    if (a > 0 && b > 0) {
      re[a - 1]![b - 1]! -= y.re;
      im[a - 1]![b - 1]! -= y.im;
      re[b - 1]![a - 1]! -= y.re;
      im[b - 1]![a - 1]! -= y.im;
    }
  };
  const adm = (z: Complex): Complex => {
    const d = z.re * z.re + z.im * z.im;
    return { re: z.re / d, im: -z.im / d };
  };
  const zs = net.branches.map((b) => b.z(w));
  net.branches.forEach((b, k) => stamp(b.a, b.b, adm(zs[k]!)));
  if (zl) stamp(net.load, 0, adm(zl));
  if (viaRg) stamp(src, net.input, cx(1 / rg));
  // The voltage source: V(src) = emf; its current is the last unknown.
  const s = size - 1;
  re[src - 1]![s] = 1;
  re[s]![src - 1] = 1;
  br[s] = emf;
  if (opts.inject) {
    br[net.load - 1]! += opts.inject.re;
    bi[net.load - 1]! += opts.inject.im;
  }
  const x = solveLinear(re, im, br, bi);
  const v: Complex[] = [cx(0)];
  for (let k = 0; k < n; k++) v.push({ re: x.re[k]!, im: x.im[k]! });
  const i = net.branches.map((b, k) => {
    const d = { re: v[b.a]!.re - v[b.b]!.re, im: v[b.a]!.im - v[b.b]!.im };
    const y = adm(zs[k]!);
    return { re: d.re * y.re - d.im * y.im, im: d.re * y.im + d.im * y.re };
  });
  const vLoad = v[net.load]!;
  const iLoad = zl ? (() => {
    const y = adm(zl);
    return { re: vLoad.re * y.re - vLoad.im * y.im, im: vLoad.re * y.im + vLoad.im * y.re };
  })() : cx(0);
  // MNA's source current flows into the source's + terminal from the circuit; the amplifier delivers its negative.
  const iSource = { re: -x.re[s]!, im: -x.im[s]! };
  const vin = v[net.input]!;
  const d = iSource.re * iSource.re + iSource.im * iSource.im;
  const zin = d > 0 ? { re: (vin.re * iSource.re + vin.im * iSource.im) / d, im: (vin.im * iSource.re - vin.re * iSource.im) / d } : cx(Infinity);
  return { v, i, vLoad, iLoad, iSource, zin };
}

/** What the driver bank sees: the open-circuit voltage per volt of EMF and the source impedance at its terminals (rg included). */
export function theveninAtLoad(net: Netlist, w: number, rg: number): { v: Complex; z: Complex } {
  const open = solveCircuit(net, w, null, rg);
  const shorted = solveCircuit(net, w, null, rg, { emf: 0, inject: cx(1) });
  return { v: open.vLoad, z: shorted.vLoad };
}
