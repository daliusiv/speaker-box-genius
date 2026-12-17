"""Boil a run.sh results tarball down to the curves compare.ts reads.

Usage: python3 extract.py <unpacked out/reports dir>   (writes <case>.json next to this file)
"""
import json, sys
from pathlib import Path
import numpy as np

here = Path(__file__).parent
reports = Path(sys.argv[1])
for case in ["simple_sealed", "vented_sub"]:
    r = reports / case
    on = json.loads((r / "on-axis-frequency-response.json").read_text())
    z = json.loads((r / "electrical-impedance.json").read_text())
    x = json.loads((r / "peak-excursion.json").read_text())
    f = np.array(on["frequencies_hz"])
    i = on["trace_names"].index("Sum")
    out = {
        "freq": [round(v, 4) for v in f],
        "spl": [round(v, 3) for v in on["quantities"]["spl_db"]["values"][i]],
        "phase": [round(v, 2) for v in on["quantities"]["propagation_aligned_phase"]["values"][i]],
        "z": [round(v, 4) for v in z["quantities"]["magnitude"]["values"][0]],
        "zphase": [round(v, 2) for v in z["quantities"]["phase_deg"]["values"][0]],
        "xmm": [round(s["values"][0], 4) for s in x["samples"]],
    }
    for plane in ["horizontal", "vertical"]:
        d = json.loads((r / f"{plane}-isobar.json").read_text())
        F = np.array(d["frequencies_hz"])
        A = np.array(d["angles_deg"])
        V = np.array(d["quantities"]["normalized_spl"]["values"])
        if V.shape != (len(A), len(F)):
            V = V.T
        a0 = np.argmin(abs(A))
        out[plane[:3]] = {
            str(a): [round(v, 3) for v in np.interp(np.log(f), np.log(F), V[np.argmin(abs(A - a))] - V[a0])]
            for a in [30, 60, 90, 120, 150, 180]
        }
    (here / f"{case}.json").write_text(json.dumps(out))
    print(case, len(f), "frequencies")
