# Boundary Lab: 3D FEM + BEM reference curves

Reference curves from [Boundary Lab](https://github.com/JWSound/boundary-lab) v0.5.1 (BEAT Engine 0.9.0, CPU). It solves the box's air (FEM), the outside air (BEM) and the driver's lumped electro-mechanics together. These curves check the engine's lumped box model and the cabinet edge-diffraction model (`src/cabinetDiffraction.ts`) against a full 3D solve. They are not used by the app at run time.

Boundary Lab is GPL-3.0. Only its results are stored here; none of its code is.

## Files

| File | What |
|---|---|
| `run.sh` | `bash run.sh setup` once (Julia, Boundary Lab, solver), then `bash run.sh run`: solves the cases and packs `blab-reference-results.tgz` |
| `extract.py` | Boils the tarball's `reports/` down to the two JSON files |
| `simple_sealed.json`, `vented_sub.json` | Frequency, on-axis SPL (2.83 V) and phase, impedance, peak excursion, and horizontal/vertical off-axis levels relative to on axis (30–180°) |
| `compare.ts` | The engine against the curves. Run from `packages/engine`: `node --experimental-strip-types validation/boundary-lab/compare.ts` |

## Cases

Boundary Lab's own example projects. Geometry was read from their meshes.

| Case | Cabinet (W × H × D) | Driver | Box | Sweep, distance |
|---|---|---|---|---|
| `simple_sealed` | 33 × 33 × 27.8 cm, driver centred | Re 3.3 Ω, Le 0.29 mH, Bl 7.9, Mmd 39.7 g, Cms 0.86 mm/N, Rms 1.25, Sd 202 cm² | sealed, 20.5 L air, no losses | 20–2000 Hz, 60 pts, 1 m |
| `vented_sub` | 133 × 49.7 × 50 cm, two cones at x = ±40 cm | 2 × 18RS115-8: Re 4.5 Ω, Le 5.1 mH, Bl 40, Mmd 362 g, Cms 0.059 mm/N, Rms 9.01, Sd 1223 cm² (surround at 0.71) | vented, ~247 L, centre slot port 13.8 × 46.1 cm, tapered panel; bulk loss 0.02 | 10–500 Hz, 60 pts, 3 m |

In the engine, Mms = Mmd + the air load of a baffled piston on both sides. The vented box's tapered slot is entered as a straight slot with the same air mass; its bulk loss factor 0.02 is entered as Qa 50, with no leakage and no port loss.

## Results (7 Dec 2026)

| Check | Sealed | Vented |
|---|---|---|
| Impedance, dB rms | 0.22 | 0.38 |
| Excursion below 200 Hz, dB rms | 0.04 | 0.49 |
| On-axis level offset, engine − Boundary Lab (40–100 Hz) | −1.00 dB | −0.54 dB |
| On-axis shape after that offset, dB rms | 0.01 (20–100 Hz), 1.5 (100–2000 Hz) | 0.2 (20–100 Hz), 2.5 (100–500 Hz) |
| Off-axis vs on axis, 30 / 60 / 90 / 180°, dB rms | horizontal 0.22 / 0.44 / 0.74 / 2.0; vertical the same | vertical 0.19 / 0.53 / 0.56 / 1.7; horizontal not comparable (below) |

- **Box model:** impedance and excursion agree closely, so the lumped box, driver and port are right.
- **Level offset:** Boundary Lab is 1.0 dB (sealed) and 0.5 dB (vented) louder than the engine at the same cone motion. Our level matches a point source of the same volume velocity: 67.9 dB at 20 Hz for the sealed case, against Boundary Lab's 68.9 dB. Neither side is off: this is the cabinet's own near-field gain. Measured close by, a driver on a rigid cabinet is louder than a point source of the same volume velocity, because the cabinet blocks the air behind it. Boundary Lab solves the cabinet, so it has this; the engine gives the far-field level referred to 1 m (or 3 m), so it doesn't. See the next section.
- **Sealed above ~500 Hz:** the curves part by up to 2.4 dB. The engine treats the cone as a flat piston; the mesh has a real cone 3.9 cm deep, and the box's first internal mode is near 590 Hz.
- **Vented above 100 Hz:** the box is 1.3 m long, so its internal modes (from ~130 Hz) radiate through the centre port. A lumped model can't show that, and the pipe port model doesn't help.
- **Vented horizontal off-axis:** the port and those modes dominate the 0–90° horizontal pattern. The script models only the two cones, so this row is not a test of the diffraction model. The vertical plane (through the port, between the cones) does compare.

## The level offset, checked separately (15 Dec 2026)

A small exterior BEM written for this (a rigid box with one vibrating patch, single-layer, no code shared with the engine or Boundary Lab) gives the level on axis against a point source of the same volume velocity at the same distance:

| Case | 20 Hz | 40 Hz | 70 Hz | 100 Hz | Boundary Lab − engine |
|---|---|---|---|---|---|
| Sealed, 1 m | +1.01 dB | +1.03 dB | +1.10 dB | +1.26 dB | +1.00 dB |
| Vented, the cones only, 3 m | +0.57 dB | +0.67 dB | +1.26 dB | +2.40 dB | +0.54 dB |
| Vented, the port only, 3 m | +0.72 dB | +0.84 dB | +1.49 dB | +2.76 dB | |

- The gain fades with distance: the sealed box gives +0.37 dB at 3 m and +0.1 dB at 10 m.
- The rise from 40 to 100 Hz is the baffle step, which the engine's diffraction model already adds. The 20 Hz column is the part it leaves out.
- Check of the BEM: a 20 cm sphere with the source on its pole, heard at 1 m, gives +0.73 dB; the closed form 2 − (d/a)·ln(1 + a/d) gives +0.74 dB. A finer mesh moves the box numbers by 0.02 dB.
- The vented case agrees in size only: its cones and port were solved separately, not summed with their real phases.
