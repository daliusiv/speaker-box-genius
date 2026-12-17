/**
 * Draws XSim circuits as .dxo text, in XSim's own layout, for the import tests.
 */
/* -------- A small .dxo writer, in XSim's own layout, so each test draws its circuit. -------- */

export type Pt = [number, number];
export interface Draw {
  parts: { type: "R" | "C" | "L"; value: number; esr?: number; at: Pt; h: boolean; state?: number; ref?: number }[];
  grounds: Pt[];
  wires: [Pt, Pt][];
  drivers: { plus: Pt; name?: string; frd?: string; zma?: string; inverted?: boolean; muted?: boolean; delay?: number; gain?: number; hilbert?: boolean; data?: boolean; frdText?: string; zmaText?: string }[];
  subckts?: number;
  xsim4?: boolean;
}
export const AMP: Pt = [100, 100];
export const AP: Pt = [103, 98];
export const AM: Pt = [103, 102];

/** A part from a to b (they must be 6 apart, in a line). */
export function part(type: "R" | "C" | "L", value: number, a: Pt, b: Pt, esr?: number) {
  const h = a[1] === b[1];
  return { type, value, esr, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Pt, h };
}

export function write(d: Draw): string {
  const L: string[] = ["1 //VoltageSource", "7 //Lines", "  2.82842712474619 //Vrms", "  F //Inverted", `  ${AMP[0]} //position X`, `  ${AMP[1]} //position Y`, "  0 //overall delay", "  1 //Power", "  8 //Ohms for Power level"];
  const subs = d.subckts ?? 0;
  L.push(`${subs} //Subckts`, "27 //Lines Per Subckt");
  for (let s = 0; s < subs; s++) for (let k = 0; k < 27; k++) L.push("  0 //x");
  L.push(`${d.parts.length} //Passives`, "20 //Lines Per Passive");
  const refs = { R: 0, C: 0, L: 0 };
  for (const p of d.parts) {
    refs[p.type]++;
    L.push(
      ` ${p.type === "R" ? 0 : p.type === "C" ? 1 : 2} //PartType`,
      ` ${p.ref ?? refs[p.type]} //RefDes`,
      "   //Part#",
      `  ${p.value} //Value`,
      `  ${p.type === "R" ? -1 : (p.esr ?? 0)} //ESR`,
      `  ${p.type === "R" ? 10 : 250} //Rating`,
      `  ${p.at[0]} //position X`,
      `  ${p.at[1]} //position Y`,
      `  ${p.h ? "T" : "F"}  //Is Horizontal`,
      "  1 //StepMode",
      `  ${p.state ?? 1} //0short/1val/2open`,
      "  -1 //Subckt#,-1 if none",
      "  //No Subckt equation1",
      "  //No Subckt equation2",
      "  F  //Is HighSpec",
      "  0 //Specd component manuf tolerance",
      "  0 //Search tolerance for nom values",
      "  0 //ESR tolerance for search",
      "  0 //Tolerance of chosen part tol",
      "   //vendor of part number",
    );
  }
  L.push(`${d.grounds.length} //Grounds`, "3 //Lines Per Ground");
  for (const g of d.grounds) L.push(` ${g[0]} //position X`, `  ${g[1]} //position Y`, "  -1 //Subckt#,-1 if none");
  L.push(`${d.wires.length} //Wires`, "5 //Lines Per Wire");
  for (const [a, b] of d.wires) L.push(` ${a[0]} //End1 X`, `  ${a[1]} //End1 Y`, `  ${b[0]} //End2 X`, `  ${b[1]} //End2 Y`, "  -1 //");
  L.push("0 //Texts", "6 //Lines Per Text");
  const per = d.xsim4 ? 39 : 34;
  L.push(`${d.drivers.length} //Drivers`, `${per} //Lines Per Driver`);
  d.drivers.forEach((x, k) => {
    const frd = x.frd ?? `drv${k}.frd`;
    const zma = x.zma ?? `drv${k}.zma`;
    const blk = [
      `!Driver ${k}`,
      `  ${k + 1} //RefDes`,
      `  ${x.name ?? ""} //Name`,
      "   //PartNumber",
      `  ${x.plus[0] + 1} //position X`,
      `  ${x.plus[1] + 1} //position Y`,
      `  ${x.inverted ? "T" : "F"} //Inverted`,
      `  ${x.muted ? "T" : "F"} //Muted`,
      "  10 //Rating",
      `  ${x.gain ?? 0} //dBGain`,
      `  ${x.delay ?? 0} //Delay`,
      "  0 //Xoffs",
      "  0 //Yoffs",
      "  0 //Zoffs",
      "  0 //Htilt",
      "  0 //Vtilt",
      "  0 //dia",
      `  ${frd} //FRD filename`,
      `  ${zma} //ZMA filename`,
      `  ${x.hilbert ? "T" : "F"} //Phase from Hilbert transform`,
      "  450 //Lower Hilbert extrapolation frequency",
      "  19000 //Upper Hilbert extrapolation frequency",
      "  18 //Lower Extrapolation slope",
      "  24 //Upper Extrapolation slope",
      "  F //Invert Hilbert phase if used",
      "  0 //Hilbert Delay to add",
      "  F //get acoust info from a model",
      "   //ACOUstic FRD filename",
      "   //Vendor name",
      "  6.5  //Nominal Dia.",
      "  0  //rectang. Ht",
      "  0  //rectang. Wt",
      "   //",
      "  T //Z Phase from Hilbert transform",
    ];
    // XSim 4 adds five lines; the reader finds fields by their comments.
    if (d.xsim4) blk.splice(17, 0, "  0 //Xrot", "  0 //Yrot", "  0 //Zrot", "  0 //Baffle W", "  0 //Baffle H");
    L.push(...blk);
    if (x.data !== false) {
      L.push(`**FRD 1 for driver ${k}`, `${frd} //frd filename`, x.frdText ?? "100\t85\t0\n1000\t86\t-10", `**END FRD 1 for driver ${k}`);
      L.push(`**ZMA Data for driver ${k}`, `${zma} //zma filename`, x.zmaText ?? "100\t8\t0\n1000\t6.5\t5", `**END ZMA Data for driver ${k}`);
    }
  });
  L.push("1 //Setup", "0 //Lines");
  return L.join("\r\n");
}

/** 2-way, 2nd order: woofer L series + C shunt; tweeter C series + L shunt. */
export function twoWay(opts: { tweeterInverted?: boolean; xsim4?: boolean; hilbert?: boolean; data?: boolean; woofer?: Partial<Draw["drivers"][number]>; tweeter?: Partial<Draw["drivers"][number]> } = {}): Draw {
  return {
    parts: [
      part("L", 0.0018, [103, 98], [109, 98], 0.35), // woofer series coil
      part("C", 22e-6, [109, 98], [109, 104]), // woofer shunt cap
      part("C", 6.8e-6, [103, 80], [109, 80], 0.05), // tweeter series cap
      part("L", 0.00033, [109, 80], [109, 86], 0.25), // tweeter shunt coil
    ],
    grounds: [AM, [109, 104], [109, 86], [120, 100], [120, 82]],
    wires: [
      [[103, 98], [103, 80]], // amp + up to the tweeter branch
      [[109, 98], [120, 98]], // to the woofer
      [[109, 80], [120, 80]], // to the tweeter
    ],
    drivers: [
      { plus: [120, 98], name: "Woofer", frd: "W18.frd", zma: "W18.zma", delay: 1.6e-5, data: opts.data, ...opts.woofer },
      { plus: [120, 80], name: "Tweeter", frd: "T25.frd", zma: "T25.zma", inverted: opts.tweeterInverted, gain: -1.5, hilbert: opts.hilbert, data: opts.data, ...opts.tweeter },
    ],
    xsim4: opts.xsim4,
  };
}

/** Add a tweeter way (C in line, at y 70), so a test's circuit is a speaker of two ways. */
export function withTweeter(d: Draw): Draw {
  return {
    ...d,
    parts: [...d.parts, part("C", 4.7e-6, [103, 70], [109, 70])],
    grounds: [...d.grounds, [150, 72]],
    wires: [...d.wires, [[103, 98], [103, 70]], [[109, 70], [150, 70]]],
    drivers: [...d.drivers, { plus: [150, 70], name: "Tweeter", frd: "T.frd" }],
  };
}

