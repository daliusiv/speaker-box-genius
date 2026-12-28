# Validation

Speaker Box Genius is checked against **WinISD 0.7.0.950** (real WinISD project files) and
**Hornresp 60.70** (re-run 10 Nov 2026; 60.60 gave identical exports; the wizard box cases B4–B6, B12, B14, B15 and S1–S5 are on 60.60 only, re-run 12 Nov 2026) (Hornresp's own exported results: SPL, impedance, cone excursion, group
delay and the line's acoustic impedance for lines and horns; SPL, impedance, excursion and the
port's or passive radiator's own output for sealed, ported, PR and bandpass boxes). Every comparison is an
automated test, and the results are published at
**[speakerboxgenius.com/validation](https://speakerboxgenius.com/validation/)**: each case,
our value next to the reference, the difference and its tolerance, charts, and the known
differences.

## How it fits together

| Piece | What it is |
|---|---|
| `packages/engine/validation/winisd.ts` | The WinISD cases: project file, setup, the values read from WinISD, tolerances, notes on known differences |
| `packages/engine/validation/hornresp.ts` | The Hornresp cases (one folder each under `packages/engine/test/fixtures/hornresp` for lines and horns, `hornresp-boxes` for boxes), tolerances and notes |
| `packages/engine/test/winisd.test.ts`, `hornresp.test.ts` | Run every case on every push |
| `packages/engine/validation/report.ts` | Writes [`docs/validation/results.json`](validation/results.json): every value, difference and curve |
| `packages/engine/test/hornresp.test.ts` (last test) | Fails when `results.json` is out of date (built from the same runs as the Hornresp tests) |
| `site/validation.ts` | Builds the /validation/ page from `results.json` at deploy |
| `packages/engine/src/winisdAlignments.ts` | The ported presets as WinISD's wizard sizes them: its QB3, BB4 and C4 curves, measured from WinISD (32 drivers, Qts 0.14–0.76) |
| `packages/engine/test/fixtures/winisd-alignments.json`, `winisd-alignments.test.ts` | WinISD's own boxes for 19 other drivers, checked on every push and shown on the page ("Ported presets") |
| `packages/engine/test/fixtures/winisd-parity.json`, `winisd-parity.test.ts` | WinISD's sealed boxes, Qtc and Fsc, driver editor values and PR tunings ("Sealed presets") |
| `packages/engine/validation/winisd-run.ts`, `test/fixtures/winisd-run/`, `winisd-run.test.ts` | The full WinISD run: 51 projects and about 1,300 values read from WinISD's graphs ("The full WinISD run") |

So the page always shows what the tests check, and a change to the engine that moves a result
has to come with the updated `results.json`.

## The ported presets

WinISD's wizard doesn't size QB3, BB4 or C4 boxes with the textbook equations: each alignment
is one curve of Vb/Vas and Fb/Fs against the driver's Qts, and that Qts includes WinISD's
amplifier resistance (Rg, 0.1 Ω by default) in series with Re: Qes' = Qes·(Re + Rg)/Re. The app puts its own Amp + cable value there, per
driver, so at the default 0.1 Ω the boxes are WinISD's.
`winisdAlignments.ts` holds the curves, read from WinISD for synthetic drivers (Fs 30 Hz,
Qms 5, Vas 50 L, Re 6 Ω, Qts 0.14 to 0.76 in steps of 0.02) and interpolated (monotone cubic).
Against 19 drivers that aren't in that sweep (Re 3–6.5 Ω, Qts 0.20–0.70) they agree within
WinISD's two-decimal display. System → Settings → Simulation → Box → Box presets → Textbook gives the lossless
equations instead (QB3/B4, Keele's alignment above B4, SQB3, C4/SC4, BB4/SBB4).

To add a check: load the driver's `.wdr` in WinISD's new-project wizard, choose Vented and the
alignment, read Vb and Fb off the Box tab (leave Rg at 0.1 Ω), and add the driver to
`packages/engine/test/fixtures/winisd-alignments.json`.

## Sealed presets, Qtc, the driver editor and passive radiators

WinISD's closed-box wizard sizes Qtc 0.577 / 0.707 / 0.8 … boxes from a Q that counts its 0.1 Ω
Rg and the box's absorption: 1/Q = 1/Qes' + 1/Qms + 1/100, Vb = Vas / ((Qtc/Q)² − 1). The app's
sealed presets do the same with its Amp + cable value as Rg (`sealedVolumeForAlignment` with `style: "winisd"`), and the summary's
Qtc counts Rg and Qa as WinISD's Box panel does with its leak off. (With its default leak,
WinISD's Qtc and Fsc readouts move in ways its own curves don't show; and the panel shows stale
values until a field is edited.) The app's Amp + cable setting defaults to WinISD's 0.1 Ω.

`fixtures/winisd-parity.json` and `winisd-parity.test.ts` hold the sealed boxes, Qtc and Fsc, the
driver editor's Mms, Cms, Rms, Bl, η0 and EBP for four database drivers (with WinISD's air), and
three passive radiator tunings (WinISD takes a PR's compliance from its Vas; the app's .wpr
export writes the Vas of the compliance it simulates). The page shows them under "Sealed presets".

## The full WinISD run (9 November 2026)

51 projects written by the app's .wpr export, opened in WinISD and read off its graph cursor at
15, 22, 33, 50, 80 and 150 Hz: sealed, ported, PR and 4th/6th-order bandpass boxes; losses; Rg;
Le; air, distance and a hot coil; 2 and 4 drivers; isobaric pairs; high-pass filters; and runs at
rated power. The values were read by OCR, so a signed value is accepted with either sign (a minus
can be lost) and values the OCR passes disagreed on were dropped. What isn't compared, and the
few leftover differences, are listed in `winisd-run.ts` and on the page.

What the run settled about how WinISD computes. The box losses and the bandpass phase are now the
app's for everyone; WinISD's watts are System → Settings → Simulation → Amplifier & cable → Watts "Into coil + cable", which
the WinISD preset and opening a WinISD project set (the default stays the amplifier's view):

- **Watts.** WinISD's watts go into the voice coil and
  its Rg together: V = √(P·(Re + Rg)) at the amplifier, with Rg in the circuit; with a hot coil,
  Re is the hot one (WinISD's dTVC, 0.39 %/°C). An isobaric pair (coils in series) is driven from
  one driver's Re, with Rg on each coil. A coil set to "Heated by the drive" is the exception: the
  amplifier keeps the cold coil's volts, the ones shown for the drive, and the coil heats at them. "Amp volts from cold Re" keeps the circuit view (as
  Hornresp: V = √(P·Re) cold, Rg taking its share), and a drive set in volts is always the
  amplifier's volts.
- **Box losses.** Each Q is at the box's tuning, as before, but WinISD takes a sealed box's Qa
  against the box in series with the driver's suspension (the compliance that sets Fc), and a
  PR box's Ql and Qa against the box in series with the radiators' suspensions. Before, PR boxes
  were up to 0.5 dB off near Fb.
- **Bandpass phase.** A bandpass box's sound is its ports': its phase is 180° from a cone facing
  the room.
- **WinISD's projects.** The export writes the driver's full record (Bl, Mms, Cms, Rms) and
  `KLe=0`: with only Fs, Qes, Qms and Vas WinISD fills its own values in, and its impedance and
  isobaric curves change; without `KLe=0` it applies its own lossy-inductance model.
- **Not followed on purpose.** WinISD's maximum SPL has no port-speed limit; WinISD plots one
  driver's impedance (one coil of an isobaric pair); and WinISD has no series 6th-order bandpass,
  so the app doesn't write one.

## Independent circuit check (SPICE)

WinISD and Hornresp are other programs' versions of the same lumped model. This check builds the
model again from the textbook equations, as an electrical equivalent circuit, and solves it with
two solvers that share no code with the engine: [ngspice](https://ngspice.sourceforge.io/) in CI
and a small standard-library Python solver (`mna.py`) on every test run. Each netlist is a plain
SPICE file. The same builder writes the app's **Save & Export → LTspice netlist** export: filters and EQ as
Laplace sources instead of ngspice's `s_xfer` blocks, every inductor with `Rser=0` (LTspice's
default is 1 mΩ), and a header saying which node is SPL, impedance, excursion and so on. A test
solves the LTspice text of every filtered case (`mna.py` reads the Laplace expressions too) and
gets the ngspice text's results, and another exports the app's example boxes and checks them
against the app.

| Piece | What it is |
|---|---|
| `packages/engine/validation/spice/elements.ts` | Element values from the case's inputs (Small's equations), the units table and the conventions ledger: every deliberate choice the engine makes (loss reference frequencies, where Qa and Ql sit, Rg, watts, air) with its source |
| `packages/engine/validation/spice/netlist.ts` | Case → netlist: coil, motor (a lossless gyrator, Bl/Sd), cone, box, port, and probes for SPL, excursion, port air speed and box pressure |
| `packages/engine/validation/spice/mna.py` | The Python solver (modified nodal analysis, LU with pivoting, residual check) |
| `packages/engine/test/fixtures/spice/inputs/*.json` | The cases, with every number resolved (driver, box, options, air); never edited once committed |
| `packages/engine/test/fixtures/spice/cases/*.cir` | The netlists written from them (`pnpm spice:netlists`) |
| `packages/engine/test/spice-analytic.test.ts` | The circuit against closed forms first: free-air and sealed resonance, Qtc and the mass-controlled level, box and far-field pressure, Helmholtz tuning, port speed, power balance of the motor, and the polarity of the port's flow |
| `packages/engine/test/spice.test.ts` | Engine vs the circuit for every case: SPL, phase, group delay, impedance and its phase, excursion, port air speed, box pressure |
| `packages/engine/test/spice-imports.test.ts` | The builder may take only types from the engine |
| `.github/workflows/spice.yml` | Every case in ngspice, against `mna.py` (within 1e-6) and the engine |

The builder never imports the engine's model code: a wrong formula on either side shows up as a
difference. Tolerances: SPL 0.01 dB (95th percentile), impedance, excursion, port speed and box
pressure 0.1 %, phase 0.1°; in practice the engine and the circuit agree to about 1e-9.

What's covered (444 cases, every one compared on every output; a 445th, the driver in free air, is checked against closed forms only):

- **Sealed, ported, passive radiator and bandpass boxes:** 60 generated cases of each kind (bandpass:
  4th order, 6th order parallel, 6th order series) plus hand-made ones. The generator
  (`pnpm spice:generate <kind> <count>`) draws database drivers in strata of Qts (0.15–0.8), box size
  (0.3–4 × Vas) and tuning (0.7–1.4 × Fs; bandpass fronts 0.9–2.5 × Fs), so every corner is
  covered. It writes the resolved numbers to new input files; committed cases never change.
- **Infinite baffle:** i01–i03, an open rear (the cone's back to ground, as in free air; one driver
  and four in parallel) and a 500 L rear space whose leak isn't heard (the leak resistor's flow
  isn't added to the radiated sum). The engine's open rear also matches a driver on an infinite
  baffle worked out by hand within 1e-6 dB, mm and Ω (`packages/engine/test/infinite-baffle.test.ts`).
  Against Hornresp 60.70 (records N16, N17: no rear chamber, Output → Horn for the cone's front
  alone, "Piston" cone load): within 0.03 dB, 0.1 % in impedance and 0.3 % in excursion (n16-ib-sub,
  n17-ib-umii under `hornresp-boxes`). WinISD has no infinite baffle; its sealed box at 100 m³ shows
  the same Fc (22.03 Hz) and Qtc (0.540 with its 0.1 Ω series resistance) as the app.
- **Passive radiators:** 1, 2 or 4 per box with added mass, some with a second, different PR; also
  as a bandpass chamber's opening.
- **Several drivers and isobaric pairs:** the circuit builds every driver as its own coil and cone
  (an isobaric pair as two real drivers, one behind the other), wired in series or parallel, with
  one shared Rg. The engine uses one equivalent driver; the two agree.
- **Flared ports:** v08 and v09 (both ends, one end). The flare's throat-equivalent length and end
  corrections follow the engine's definition (ledger #28), so these check the circuit around it, not
  the flare model itself.
- **Drive and air:** Le and L2R2 coils, Rg, hot coils, both ways of counting watts, 2.83 V, standard,
  WinISD and thin (835 hPa) air, half and full space, 1 and 2 m.
- **Signal chain:** 60 generated sealed and ported boxes with a random high-pass (Butterworth 1–4,
  Linkwitz-Riley 2 and 4), up to three EQ stages (peaking, shelves, Linkwitz Transform) and passive
  parts (the four-branch ladder, parts in series or parallel). Filters and EQ are s-domain blocks
  (ngspice's `s_xfer`), built from their textbook definitions; closed-form checks confirm each
  corner (Butterworth −3 dB, Linkwitz-Riley −6 dB, the Linkwitz Transform's (f0/fp)² bass boost, the
  6 dB/oct low shelf's full gain below and half its gain at its frequency). The first-order shelf's
  digital filter matches the analog one within 0.05 dB below fs/10 at 44.1–192 kHz (`dsp.test.ts`).

Worst difference over all of them (`pnpm spice:summary`): SPL 2e-7 dB, impedance 1e-8, excursion
2e-8, PR excursion 7e-9, port air speed 8e-7, box pressures 8e-7 (relative). In CI, ngspice and
`mna.py` agree to about 1e-13.

The /validation/ page shows the worst and mean difference per output, below, around and above
each box's resonance, and three cases' curves, from `docs/validation/spice.json`
(`pnpm spice:report`; `spice.test.ts` fails if it's stale). It's kept apart from `results.json`
because its numbers are rounding-level differences whose last digits can move between Node and
Python builds, so the test compares it loosely: the same cases and counts, each statistic within
a factor of two. Not covered: the piston cone air load (its exact radiation impedance
has no exact circuit), ports as pipes, port compression, and lines and horns, which stay with
Hornresp.

The bandpass circuits, as acoustic networks (pressure across, volume velocity through). Each
chamber is its air spring (Cab, with Qa's resistance in series) and its leak (Ql) to the room. The
cone loop (motor, Ras, Mas, Cas) joins the two chambers, and its positive flow runs from the rear
chamber into the front one.

| Kind | Rear chamber's opening | Front chamber's opening | Between the chambers | Heard |
|---|---|---|---|---|
| 4th order | none | port or PRs, to the room | cone, Qicl | front opening, both leaks |
| 6th order, parallel | port or PRs, to the room | port or PRs, to the room | cone, Qicl | both openings, both leaks |
| 6th order, series | port, into the front chamber | port or PRs, to the room | cone, Qicl, rear port | front opening, both leaks |

The cone faces into the front chamber, so it isn't heard directly; nor is any flow between the
chambers.

To look into one case: `pnpm spice:case <id> [--dump] [--frequency <Hz>] [--ngspice]` prints the
netlist, engine vs circuit per output, and with `--dump` every node voltage and current.

## Classical theory (Thiele and Small)

WinISD, Hornresp and SPICE are other simulators. `packages/engine/test/textbook.test.ts` checks
the engine against the theory itself: Small's closed-box, vented-box and passive-radiator
analyses and the 4th-order filter alignments. No table value is typed in: every reference number
is worked out in the test from a closed form stated there with its source (alignment coefficients
are multiplied out from the filter's poles or polynomial), and four published lossless alignment
points (B4, BL4, LR4, CD4, from
[speakerbench.com/doc/alignment_theory.html](https://speakerbench.com/doc/alignment_theory.html))
confirm the derivations to the four digits printed. The boxes are lossless (Ql = Qa = Qp = ∞) with
Le = 0, as the theory assumes, on the engine's defaults otherwise (cone air load in Mms, point
sources side by side, half space).

| Check | Cases | Result |
|---|---|---|
| Closed box (Small 1972): fc = fs·√(1 + α) and Qtc = Qts·√(1 + α) in the summary; fc at the impedance peak; r0 = 1 + Qms/Qes, f1·f2 = fc², and Qmc, Qec, Qtc read from the impedance curve as they are measured; Qtc as the level at fc; f3; the peak's level and place for Qtc > 0.707 | 10 (Qts 0.2–0.7, α 0.5–7, Qtc 0.5–1.2; three at Qtc = 0.7071) | relative 1.1e-15 or less (fc at the impedance peak: 5e-11, a parabola through a 1e-5 sweep); peak level within 1e-14 dB |
| Closed box: the whole response, 10 Hz–1 kHz, against s²/(s² + s/Qtc + 1); the Butterworth boxes against x⁴/(x⁴ + 1), −3.0103 dB at fc | 10 × 2001 points | within 3e-14 dB |
| Vented box (Thiele 1971, Small 1973): the whole response, 10 Hz–1 kHz, against the ideal s⁴/(s⁴ + a1·s³ + a2·s² + a3·s + 1) of B4, QB3 (three), C4 (0.1, 0.25 and 1 dB ripple), SBB4, BB4 and BL4, each box sized from the polynomial (h = a3/a1, Qts = 1/√(a1·a3), α = a2·h − h² − 1) | 10 × 2001 points (Qts 0.23–0.62) | within 4e-14 dB |
| Vented box: f3 of the simulated curve against the filter's; B4's f3 = fs | 10 | relative 2e-15 |
| The F3 readout (−3 dB, read off a 2001-point sweep) against the same closed forms | 20 | relative 2.5e-6 (interpolation between the sweep's points) |
| The textbook presets (QB3 / B4, C4, SBB4 / BB4) against the box the polynomial gives: Vb, Fb and C4's ripple | 9 | relative 2e-15 |
| Passive radiator (Small 1974, worked out from the circuit): the whole response, 10 Hz–1 kHz, against s²Ts²·Np / [Nd·(Np + δ) + α·Np]; with a lossless radiator also against its multiplied-out polynomial | 3 (δ 1, 3, 6; fp 8–20 Hz) × 2001 points | lossless within 1e-11 dB, with Qmp 10 within 3e-14 dB |
| Passive radiator: the notch at the radiator's own resonance fp; box tuning fp·√(1 + δ) | 3 | the lowest point of a 1e-5 sweep is at fp, more than 150 dB down with a lossless radiator; with Qmp 10 the level at fp equals the formula's (−35 to −59 dB) within 1e-14 dB |

The agreement is to rounding because, with losses and inductance off, the engine's circuit is the
one the theory analyses; the check is that nothing else is in it. Not checked, for want of a
source that could be read: the printed tables in Small's papers and in Dickason's Loudspeaker
Design Cookbook, lossy alignment tables (QL = 7), and Small's passive-radiator alignments.

## Adding or updating a case

1. **WinISD:** save the project into `packages/engine/test/fixtures/`, read values off WinISD's
   cursor (or its graphs, marked `graph: true`), and add an entry to `WINISD_CASES` with a
   tolerance for each value and notes for anything that differs.
   **Hornresp, lines and horns:** run the record in Hornresp, export the chart window's table
   (File > Export) as `hornresp.txt` into a new folder under
   `packages/engine/test/fixtures/hornresp/` with the design as `input.json`
   (`options.json` for more than one driver), and give it a title in `HORNRESP_TITLES`.
   **Hornresp, boxes:** the same into `packages/engine/test/fixtures/hornresp-boxes/`, with
   `case.json` (the box, its title, and the cone air Hornresp gives it; see
   `HornrespBoxCase`). Bandpass boxes come from Hornresp's Loudspeaker Wizard as
   `hornresp-power.txt`, `-ze.txt` and `-xd.txt`.
2. Run:

   ```bash
   pnpm validation:report   # rewrites docs/validation/results.json
   pnpm spice:report        # rewrites docs/validation/spice.json (after adding SPICE cases)
   pnpm test                # every comparison, with the other engine tests
   ```

3. Commit the fixture, the code and `results.json`. The page updates on the next deploy.

## Other programs (10 November 2026)

Four more programs, each given the same inputs as the engine. The setups and what came back are
in `packages/engine/test/fixtures/crosscheck/`, compared by `crosscheck.test.ts`.

| What | Program | Result |
|---|---|---|
| DSP filters (System → Input → DSP export) | REW 5.31.3, Generic EQ: peak, Butterworth high-pass, low and high shelf with Q, Linkwitz transform, saved as 48 kHz coefficients | Coefficients equal to rounding (1e-15); the Linkwitz transform within 2e-9 (prewarped at a slightly different point), 2e-5 dB |
| T/S fit from an impedance file | REW 5.31.3, Thiele-Small parameters, on three files the engine wrote (plain Le, L2R2 coil, one with ±1 % noise) | Fs, Qms and Qes within 0.3 % of REW and of the true values; the L2R2 file is fitted exactly with the L2R2 coil model |
| Passive parts | XSim 4: coil + resistance in line, capacitor across, resistor in line, Zobel across, in front of a driver's impedance file | Response within 0.045 dB and 0.16°, impedance within 0.09 % from 6 Hz to 20 kHz (XSim interpolates the files on its own grid) |
| Volume calculator | FreeCAD 1.0: walled box, cylinder with end caps, sphere, truncated pyramids (gentle and steep), a port tube | Equal (1e-6). A wedge with one vertical face equals the car wedge shape exactly; entered as tapered (all sides) it reads 0.31 % high |
| Slot ports | WinISD 0.7.0.950's vent panel, rectangular vents of four shapes | Lengths equal to WinISD's 0.01 cm: WinISD treats a slot as a round vent of the same area, as the app does, whatever its aspect ratio. WinISD's "1st port resonance" uses the physical length, without end corrections |

A slot folded along the box walls in Build (an L or U) is simulated as one straight slot of its
centre-line length: the bends aren't modelled (no program here models them either). A slot along
walls tends to tune a little low; the app's tuning range for slots along walls covers it, and the
cut list says to trim after checking the impedance dip.

WinISD's voice-coil connection (Parallel/Series) on a two-coil driver changes nothing in its
simulation: the driver's values are taken as already wired, which is how the app imports them.

### VituixCAD (System → Settings → General → Match → VituixCAD)

**F3.** WinISD reads F3 from the passband, VituixCAD from the curve's maximum. The app does either; peak mode
searches the bass up to 5 × the box's Fc or Fb, and uses the passband if the response is still
rising there. VituixCAD 3's Enclosure tool, driver Fs 30 Hz, Qms 5, Qes 0.45, Vas 50 L, Re 6 Ω,
Sd 500 cm², 2.83 V; f3 / f6 / f10 in Hz:

| Box | VituixCAD | App (peak) |
|---|---|---|
| Sealed 20 L, lossless | 52.6 / 41.2 / 31.7 | 52.4 / 41.1 / 31.8 |
| Sealed 20.3 L, Qa 100, QL 7 | 56.6 / 43.6 / 33.6 | 56.1 / 43.6 / 33.3 |
| Vented 50.1 L, Fb about 30 Hz, lossless | 27.9 / 25.2 / 22.8 | 27.7 / 25.2 / 22.6 |
| Vented 50.7 L, Qa 100, QL 7, Qp 100 | 29.5 / 25.9 / 22.4 | 29.6 / 25.9 / 22.6 |

Within 0.3 Hz, except the lossy sealed f3 (0.5 Hz). The conventions differ most on boxes with a hump or a
high Q: a vented box with a 1.3 dB hump reads 27.7 Hz from the peak and 26.6 Hz from the passband; a small
sealed box (Qtc well above 1) can move 5-10 Hz; flat boxes (Qtc 0.5-0.7) under 1 Hz. The WinISD
comparison above checks F3 from the passband. Tests: `f3ref.test.ts` (engine and web).

The preset sets F3 from the response peak, coil inductance off, leaked air lost, Absorption "damping + bigger box" and Port sound "from the port's far end". Air stays standard, and losses, Rg and units are kept, as with the other presets. With it, the Enclosure tool and the app agree: sealed and vented f3/f6/f10 within 0.3 Hz (lossy sealed f3 0.5 Hz), group delay within about 0.15 ms, impedance peaks within about 1 %.

**Coil inductance.** VituixCAD's enclosure tool leaves Le out of the SPL: with Le 2 mH its f3/f6/f10 don't move, though its impedance includes Le. The preset turns Le off for the SPL only.

**Absorption (System → Settings → Simulation → Box → Absorption).** VituixCAD's Qa makes the box act larger, as Vb × (1 + 0.9·Qa^−0.9): +1.4 % at Qa 100, +11.3 % at Qa 10, +48 % at Qa 2. Box volume it reports for 500 L typed:

| Qa | 2 | 5 | 10 | 20 | 50 | 100 | 200 | 500 | 1000 |
|---|---|---|---|---|---|---|---|---|---|
| VituixCAD (L) | 741.1 | 605.7 | 556.7 | 530.4 | 513.3 | 507.1 | 503.8 | 501.7 | 500.9 |

The formula matches within VituixCAD's display rounding (0.05 L on 500 L) for any volume and tuning. It is ignored when stuffing is set (stuffing has its own gain). Alignment presets give the slightly smaller typed volume VituixCAD's tables give; they were 1-2 % smaller than ours at Qa 100, which this explains. Bandpass chambers follow too, and exports to WinISD and LTspice carry the volume the box acts as, with a note.

**Port sound (System → Settings → Simulation → Ports → Port sound).** A ported box in VituixCAD with the port left next to the driver has its port heard later by the port's length (the physical length, no end correction), at the same level. Found by changing only the port's length at the same box and tuning (Fb 30 Hz, 50 L, and one 10 L box); the group delay peak in ms:

| Port | VituixCAD | App |
|---|---|---|
| Ø3 × 2.1 cm | 26.1 | 26.10 |
| Ø5 × 8.8 cm | 25.9 | 25.95 |
| Ø7 × 19.6 cm | 25.6 | 25.60 |
| Ø10 × 43.7 cm | 24.8 | 24.87 |
| Ø7 × 12 cm, 10 L | 11.9 | 11.93 |

All within 0.07 ms (with the end correction added, the app read 0.08-0.19 ms low). "On the back" or a set distance still wins; bandpass boxes are unchanged.

**Passive radiator boxes.** A PR left next to the driver is heard later by the spacing of their centres side by side, (driver diameter + PR diameter) / 2, which is VituixCAD's rule. Measured in VituixCAD 3 (40 L box, driver Sd 500 cm², the same acoustic PR with only its size changed); the group delay peak in ms:

| PR | VituixCAD | App |
|---|---|---|
| Sd 200 cm² | 22.9 | 22.85 |
| Sd 800 cm² | 22.5 | 22.47 |
| Two Sd 200 cm² | 21.1 | 21.11 |
| Sd 200 cm², 10 L | 8.2 | about 8.25 |

Without it the app read 0.3-1 ms higher. The number of PRs doesn't change the spacing rule. F3, F6 and F10 move by 0.1 Hz or less. The other PR checks hold too: f3, f6 and f10 within 0.4 Hz, tuning, PR and cone excursion match, and the Qa volume gain applies to PR boxes as well.

**Bandpass boxes.** The app's bandpass boxes have a leak between the chambers (Qicl 100 by default, as in WinISD and OpenISD); VituixCAD has none. Clear Qicl to compare. Rear 10 L closed, front 35 L, Ø7 × 15 cm port, all Q 1000:

| | VituixCAD | App, Qicl 100 | App, Qicl cleared |
|---|---|---|---|
| Highest impedance peak (Ω) | 70.2 | 56.3 | 70.8 |
| Group delay peak (ms) | 76.3 | 80.1 | 78.55 |
| f3 / f6 / f10 (Hz) | 34.1 / 32.7 / 30.8 | 33.7 / 32.5 / 30.7 | 33.7 / 32.5 / 30.7 |
| Port speed (m/s) | 9.7 | 9.66 | 9.69 |

A rear 40 L version agrees the same way (impedance within 1 %). VituixCAD's f3 / f6 / f10 and group delay peak are values on its frequency grid (about 1.35 % apart: 34.1 is its point at 34.13 Hz), not interpolated, which is most of the difference above. Read off its exported curves (Enclosure → SPL / Z) and interpolated, f3 / f6 / f10 are 33.77 / 32.56 / 30.75 Hz with the rear at 10 L (app 33.70 / 32.49 / 30.69) and 29.44 / 26.15 / 22.41 Hz at 40 L (app 29.35 / 26.08 / 22.35): within 0.3 %. Both impedance peaks are within 0.2 % in frequency, the SPL within 0.1 dB away from the peaks, and the group delay at the same frequency within 1.7 % (10 L, on the steep side of a 76 ms peak) and 0.6 % at its peak (40 L). The app's bandpass matches Hornresp to 0.03 dB. The preset doesn't change Qicl: like the other box losses it describes your build, and presets keep losses.

**Air.** VituixCAD's ρc² is about 0.4 % lower than standard air, which is about 0.1 Hz, so the preset leaves air standard.

Tests: `vituixcad.test.ts` (the whole preset against VituixCAD's f3/f6/f10, impedance peaks, group delay and port speed, for sealed, ported and passive radiator boxes) and `qavolume.test.ts` (the Qa volume).

### The Edge (System → Listening → Baffle step, Baffle FRD…)

The baffle step and edge diffraction compared with The Edge 4.x (Tolvan Data, 17 November 2026): closed flat baffles, sharp edges, on axis. Each case's `.edge` project and The Edge's export are in `packages/engine/test/fixtures/the-edge/`, compared by `the-edge.test.ts`. The Edge gives level relative to full space, so the app's |H| + 6.02 dB is compared; its phase has the same sign as the app's. Cones are compared up to the app's "approximate above" frequency (cone ka = 2).

| Case | Baffle, driver | Distance | Largest difference to 2 kHz | To 5 kHz | Phase to 2 kHz |
|---|---|---|---|---|---|
| bc1 | 25 × 40 cm, centred, point | 100 m | 0.07 dB | 0.22 dB | 0.4° |
| bc2 | 25 × 40 cm, centred, point | 1 m | 0.06 dB | 0.17 dB | 0.4° |
| bc3 | 25 × 40 cm, centred, point | 2 m | 0.06 dB | 0.19 dB | 0.4° |
| bc4 | 25 × 40 cm, 8 cm from left, 12 cm from top, point | 1 m | 0.05 dB | 0.08 dB | 0.2° |
| bc5 | 40 × 60 cm, centred, point | 1 m | 0.10 dB | 0.15 dB | 0.6° |
| bc6 | 40 × 60 cm, 12 cm from left, 18 cm from top, point | 2 m | 0.09 dB | 0.14 dB | 0.3° |
| bc7 | as bc4, 130 mm cone | 1 m | 0.28 dB to 1.7 kHz | | 2.7° |
| bd8 | as bc5, 200 mm cone | 1 m | 0.19 dB to 1.1 kHz | | 5.3° |
| bd9 | as bc2, 130 mm cone | 100 m | 0.11 dB to 1.7 kHz | | 1.0° |

Above 5 kHz (point) or the cone's limit, the two drift apart by up to 0.4 dB (point) and 1–2.5 dB (cone): there the cone's beaming matters, which neither models fully, and the app marks the band as approximate. bc7 uses The Edge's default disc density (3), which is itself about 0.2 dB from its result at density 10 (bd8, bd9). The run found one difference, now fixed: the sound from each edge spreads over its own distance to the listener (r / √(d² + r²)), which lifts the bass a little close up (−5.89 dB instead of −6.02 dB for a 30 cm square at 1 m) and moved the step of the baffle-step guide's example from 272 to 271 Hz.

### Box response for crossover tools (Save & Export → Crossover tools → Box response)

The `.frd` and `.zma` are the same simulation the charts use, run at 2.83 V / 1 m on a 5 Hz–40 kHz grid with the piston cone load and nothing ahead of the driver; `simFrd.test.ts` checks every box kind against a plain run, that the baffle file is the half-space file times the baffle's transfer, and that the files read back unchanged. Compared with VituixCAD 3's Enclosure tool (26 Nov 2026, `crosscheck-crossover.test.ts`): its driver "SBG Q45" (Fs 30 Hz, Qms 5, Qes 0.45, Vas 50 L, Re 6 Ω, Sd 500 cm², no Le) in lossless boxes, sealed 20 L, ported 50 L (Ø7 × 15 cm port, end correction 0.85 as VituixCAD has it) and 50 L with two passive radiators (Sd 200 cm², 46 g, Vas 214 L, Qms 10):

| | Response 10 Hz–1 kHz | Phase | Impedance | Above 1 kHz |
|---|---|---|---|---|
| Sealed | 0.27 dB | 1.3° | 2.4 % (peak within 0.06 % in frequency, 2.2 % in height) | 0.34 dB |
| Ported | 0.27 dB | 1.3° | 1.7 % (peaks within 0.06 %, 1.4 %) | 0.34 dB |
| Passive radiators | 0.27 dB | 1.3° | 3.1 % (peaks within 0.2 %, 1.6 %) | 0.34 dB |

Nearly all of it is the cone's air load: the files use the piston load, which gets lighter above ka ≈ 0.5 (+0.34 dB at the top), and VituixCAD a fixed mass. With the fixed mass the app is within 0.06–0.11 dB and 0.9°, the impedance 0.7–2.4 % (the largest on the steep side of a radiator peak). Ports and passive radiators have to be heard from the same place: VituixCAD hears a port from its far end and a passive radiator (Dd + Dpr) / 2 away (see VituixCAD above), while the files put them beside the cone. That changes the ported phase below Fb by up to 17° and the passive radiator box near its null (12 Hz) by up to 14 dB; with the same placement the table holds.

Opening the files: VituixCAD 3 reads both unchanged (its Calculator writes them back within 0.0005 dB and 0.001°), and its Diffraction tool on the half-space file (36 × 60 cm, driver 18 cm from the left and 20 cm from the top, sharp edges, 1 m) agrees with the "On this baffle" file within 0.18 dB from 200 Hz to 1 kHz and 0.6 dB to 20 kHz. Below 200 Hz VituixCAD stays 1.2–1.4 dB above full space, where the app's edge model reaches −5.9 dB (full space: −6.0 dB). XSim 4 takes the `.frd` and the `.zma` of the same name as the driver's impedance; its system export matches the files within 0.05 dB on average (0.29 dB at most, on the baffle ripple at 13.6 kHz; impedance 1.8 % on a peak), which is XSim interpolating onto its own grid. VituixCAD's Multiply A × B with the baffle-only file (Driver on baffle → Export baffle only) and a driver's curve equals the dB sum to 0.001 dB.

### Datasheet curve tracer (Measured → Trace a chart; a way's response data → Trace…)

`trace.test.ts` draws charts with gridlines and anti-aliased curves (log 20 Hz–20 kHz; 60–100 dB, or a log-ohm axis) and traces them. The response comes back within 0.3 dB and the impedance within 2 %. Two curves in the same colour: the tap picks the right one. A dashed curve is followed end to end. A full-height line in the curve's colour is a gap, not a jump. A label over the curve is a reported gap. In Chrome (27 Nov 2026), a rendered datasheet-style chart (solid response and a dashed impedance on a right-hand linear-ohm axis) traced through the app: response worst 0.16 dB (median 0.03 dB), impedance worst 2.6 % (median 0.4 %). The same chart small on page 2 of an A4 PDF, cropped: worst 0.38 dB (median 0.07 dB). The `.frd`'s minimum phase is within 2° of a 2nd-order high-pass's exact phase from 40 Hz to 10 kHz. The `.zma`'s phase (fitted driver model + minimum phase of what it misses) is within 1° of the model's own phase for a woofer with an L2R2 coil, a 38 Hz woofer and a 900 Hz tweeter, when the trace holds the resonance peak. A trace that starts at the peak falls back to the minimum phase of |Z|, which can be tens of degrees off at the low end. Real datasheets against the makers' own files (5 Dec 2026, #1085): the database's Dayton Audio curves were traced from Dayton's spec sheets and compared with the FRD/ZMA files Dayton publishes for the same drivers, from 100 Hz to 10 kHz (impedance from 10 Hz). Response: median error 0.05 dB over 49 drivers (median of the 90th percentiles 0.14 dB). Impedance: 0.4 % over 46 drivers (1.05 %). Off-axis: 0.08 dB over 95 curves (0.31 dB). The few that differ by more (up to 4 dB) differ in the maker's files themselves: drawn over the datasheet, the trace sits on the chart while the file holds another measurement. Drafted recipes (#1100, 5 Dec 2026): `pnpm db:traces-propose` drafts recipes from the charts' gridlines and OCR'd tick labels, rendered with pdf.js as on the CI runners. It added 43 Dayton Audio drivers (133 in all). Against Dayton's files from 200 Hz to 10 kHz, the median of each of the first 40 new drivers' median error is 0.83 dB for the response and 0.29 % for the impedance. The three largest (APOLLO-12LF and ND16FA-6 response, ND25FA-4 impedance) again follow the chart, not the file. PHL Audio (23 drivers) has no files to compare with; overlays of the traces on the charts sit on the curves, and the gate turns down impedance curves whose peak disagrees with PHL's own T/S table. Faital Pro (46 drivers, 26 with 45° off-axis) likewise has no files; its overlays sit on the 0° curves. Beyma (24 drivers) the same; there the gate turned down a misread axis and the coaxials' two-driver charts. 18 Sound (63 drivers) and some Eminence sheets paste their charts in as images: their labels are read and their curves traced from the image's own pixels, with the gridlines taken out first and, on 18 Sound, the heavier on-axis line kept where the thin 45° one splits off. Overlays sit on the curves. Many more 18 Sound charts trace cleanly but sit 2–5 dB below the sensitivity 18 Sound states, so the gate leaves them out. Eminence: 21 drivers (13 with impedance). Redcatt (24 drivers, 9 with impedance) pastes its charts in too. Sica (27 drivers, 16 with impedance) draws a black curve on a dense black grid, so the grid is taken out before tracing. B&C (104 in all: 71 with response, 78 with impedance; black or red curves, chosen per sheet), Peerless (15, from Tymphany's own datasheets) and Volt (1) followed the same way. The gate also turns down a response that sits dead flat on a round level for over an octave: the tracer riding a gridline. Markaudio (3 drivers) draws every chart from one template with labels too small to read: the axes come from the chart's frame, its x range picked by where the 1-2-…-9 gridlines fall, and the gate turned down two sheets where that reading was wrong (an impedance chart taken for the response, a 10–110 dB axis). SEAS stays out for now: its five black curves of one weight defeat the tracer.

### Multi-way crossover against XSim

A 2-way with every part kind, run in XSim 4 on 26 Nov 2026 (`crosscheck-crossover.test.ts`): a 6.5" woofer in a 14 L sealed box and a 1" dome, both from the engine with phase. Woofer: 1.5 mH (0.4 Ω) in line, 10 µF across, 6.8 Ω + 12 µF across, 10 Ω ∥ 0.33 mH (0.2 Ω) ∥ 8.2 µF in line, 2 Ω + 1 mH (0.3 Ω) + 22 µF across. Tweeter, inverted: 4.7 µF in line, 0.5 mH (0.25 Ω) across, 4 Ω ∥ 2.2 µF in line, 2.2 Ω in line, 8.2 Ω across. The circuit solver equals the ladder walk to 1e-9 dB.

| | App vs XSim |
|---|---|
| Input impedance | 0.14 %, 0.06° |
| Sum | 0.03 dB on average; 0.2 dB and 1.2° except near the woofer's trap notch (0.9–1.25 kHz), up to 0.4 dB there |
| Sum, tweeter 1 inch back (XSim's delay; the app's acoustic offset 25.4 mm) | 0.023 dB on average; 0.1 dB and 1.2° outside the notch |
| Each part kind alone in front of the woofer | coil, capacitor and Zobel 0.07 dB; tank in line 0.06 dB; trap across 0.27 dB at its notch |
| Power in the tweeter's 2.2 Ω at 93.8 V (read off XSim's Component Power chart) | 0.5 % from 3 to 40 kHz (the reading's resolution; 4 % on the steep rise at 2.5 kHz) |

XSim's trap notch is shallower, as if the trap had about 0.08 Ω more resistance than typed (capacitor ESR set to 0 there); the app uses the typed values. Away from the notch every part kind matches within the 0.05 dB of the 1-way check above.

**On a maker's files (26 Nov 2026, Dayton data packs DSA215-8, DS90-8, CF18N-4, ND25FA-4, ND25TA-4; the files aren't in the repository).** The maker's ZIP import picks the on-axis `@0.frd` with its phase and the free-air `.zma`, with no import warnings. The woofers' database Thiele-Small values give the files' impedance peak within 0.7 % in frequency and to the ohm in height. The splice of DSA215-8 in a 30 L sealed box with its datasheet curve at 666 Hz (½ octave fade) equals VituixCAD 3's Merger with the same files and settings to 0.00 dB, once the app's level match (−0.21 dB on the datasheet curve; Merger joins at the curves' own levels) is allowed for. A 2-way of DSA215-8 (1.2 mH, 8.2 µF, a 6.8 Ω ∥ 0.1 mH ∥ 10 µF notch at its 5 kHz breakup peak, Zobel) and ND25FA-4 (3.3 µF, 0.27 mH, 1.5 Ω, 6.8 Ω) on the files alone, read off XSim 4's chart (its file dialogs were out of reach that evening): 0.03 dB on average below 3 kHz and 0.09 dB above, within the chart's reading except on the crossover's steep dip near 3 kHz (0.76 dB there).

**MTM against VituixCAD (26 Nov 2026).** The same two drivers with no crossover, the woofers 9 cm above and below the dome, all in parallel on 2.83 V, exported from VituixCAD 3's crossover sim as polar files at its 2 m reference distance. Without off-axis files both programs treat drivers as point sources, so this checks the sum's geometry: level, combing and vertical lobing. The app's sum at the same angles is within 0.005 dB on axis, 0.04 dB at ±30° and 0.11 dB at 60°, and the horizontal 30° curve equals the axis one, as it should for drivers on a vertical line. The same check with the maker's DS90-8 pair and ND25FA-4 (woofers ±10 cm, horizontal plane): 0.012 dB on axis, 0.12 dB at ±30°, 0.33 dB at 60°, including the deep null at 1.2 kHz. VituixCAD continues a file's slope past its last point (about 18 dB/octave below ND25FA-4's 500 Hz), where the app holds 12 dB/octave; that only matters where a driver plays outside its file.

**3-way, series MTM and 5-way against VituixCAD (26 Nov 2026, `crosscheck-multiway.test.ts`).** Whole speakers through the app (each way a maker-style file source with its network, polarity and place) against VituixCAD 3's crossover simulation of the same files and parts on one 2.83 V generator: a 3-way (woofer 2nd-order low-pass with a Zobel; mid band-pass, inverted; dome high-pass with an L-pad), an MTM with its woofers in series and a 5-way (sub, mid-bass, mid, dome, super-tweeter, alternating polarity), drivers stacked vertically, heard at 2 m. On axis within 0.006, 0.006 and 0.023 dB; the amplifier's load within 0.05 %; vertical angles to ±30° within 0.1 dB except in nulls more than 15 dB down (up to 0.45 dB on a 3-way null at 3.9 kHz), and at ±60° within 0.3 dB (3-way, MTM) and 0.5 dB (the 5-way's top octave). Both put a positive vertical angle above the axis.

**2.5-way (shared box).** VituixCAD has no model for two woofers on different networks in one box either (its Enclosure tool takes one drive for all its drivers), so the app's approximation is checked against an exact coupled model of two woofers in one box instead. Each way acts in its share of the box (cone area × count over the total, with the ports or radiators shared the same way, so the tuning is the box's). With the ".5" woofer low-passed at 400 Hz, that is within 0.06 dB in SPL, 4 % of peak excursion and 1 % in impedance, sealed or ported; what's left is the coupling above the low-pass, where the ".5" woofer acts as a damped passive radiator. Giving each way the whole box (as before 26 Nov) was up to 3.8 dB out in the bass sealed and 6 dB ported, with twice the impedance near resonance.

**Off-axis (27 Nov 2026).** The cabinet's sound in any direction (a piston on the front panel, with diffraction from the front edges, sides and back) against a boundary-element model of three closed boxes, horizontal and vertical, 0–180° in 10° steps, 50 Hz–2 kHz (`packages/engine/validation/bem/`): within 0.43 dB to 1.2 kHz everywhere and within 0.35 dB at 0–60°; above 1.2 kHz within 1.3 dB, behind the box where the level is 8–16 dB down. A maker's off-axis files (Dayton DSA215-8, 0/15/30/45°) give the same curves as VituixCAD 3's polar export of the same files to 0.002 dB at the given angles and 0.001 dB on average between them (interpolated in sound pressure, with phase). VituixCAD 3's Diffraction tool on the first box (20 × 35 cm front, 13 cm cone, horizontal 0/30/60/90°, read off its chart) is 1.0–1.7 dB from the BEM at worst up to 2 kHz, where the app is within 0.16–0.24 dB: VituixCAD models a flat baffle with no box depth (no side or rear edges). Above 2 kHz the two agree within about 0.7 dB at 0° and 30°, and differ by 1–4 dB at 60° and 90°, in side lobes 15–35 dB down. Not compared yet: the cabinet above 2 kHz against BEM. **Polar sets and the spinorama against VituixCAD (27 Nov 2026, `crosscheck-offaxis.test.ts`, `spinorama.test.ts`).** A 2-way of the synthetic drivers above (woofer, dome 15 cm above it, inverted, a second-order network each), each with a polar set every 10° in both planes whose phase turns off axis (acoustic centre 5–15 mm in front of the turntable axis), in VituixCAD 3's crossover sim at a 100 m reference distance: the app's sum is within 0.15 dB of VituixCAD's polar export in all 70 directions from 400 Hz (outside nulls 15 dB down; mean 0.013 dB). Using the file's level only, with the on-axis phase, it was out by up to 9.4 dB. From VituixCAD's own 70 curves, the app's listening window, sound power and both DIs equal its CTA-2034-A export to 0.001 dB: sound power uses the standard's table of weights, with on axis and 180° in both planes, as VituixCAD and spinorama.org do. The rear wall is the standard's 19 curves (±90° to ±170° and 180°); VituixCAD counts 180° twice, which moves early reflections by up to 0.016 dB. The standard's two planes read a piston's directivity index 0.4–0.7 dB low at ka 3–5, so the app's DI does too. VituixCAD hears each driver at its own angle to the listener, where the app uses one far-field direction for all of them: on a Dayton 2-way at 2 m that is 0.53 dB on average between 2 and 5 kHz (0.08 dB with VituixCAD's convention).

**The whole spinorama, end to end (3 Dec 2026).** A 2-way of the Dayton files above, DSA215-8 and ND25FA-4 (0/15/30/45°), in a 22 × 35 × 28 cm box, the dome 15 cm above the woofer, with the app's LR4 starting networks at 2 kHz (woofer 1.2 mH, 15.8 µF, 0.6 mH, 3.52 µF; dome 10.6 µF, 0.2 mH, 21.1 µF, 0.9 mH, coil resistances included). Both programs got the same inputs: each way's polar set from the app, every 10° in both planes, with its box, baffle and off-axis fill but before its network, and the impedance its network drives. VituixCAD 3's crossover sim wired the same parts and exported its 74 polar curves and CTA-2034-A data at a 100 m reference distance. Against the app: every polar curve within 0.002 dB below 300 Hz, 0.008 dB to 2 kHz and 0.044 dB to 20 kHz (outside nulls 15 dB down; mean 0.005 dB). On axis, listening window, early reflections, sound power, predicted in-room, both DIs and every bounce are within 0.04 dB. The rear wall bounce differs by up to 0.28 dB, all of it VituixCAD counting 180° twice: its own 20 curves that way give its rear wall to 0.003 dB. This checks the networks on real impedances, the sum and the CTA arithmetic together; how the box and fill compare with VituixCAD's own diffraction is the paragraph above.

**Box and cabinet against a full 3D solve (7 Dec 2026, `packages/engine/validation/boundary-lab/`).** Boundary Lab solves the box's air (FEM), the outside air (BEM) and the driver together. On its two example cabinets, a 20.5 L sealed box and a 247 L vented subwoofer with two 18-inch drivers, the app's impedance is within 0.2 and 0.4 dB rms and its excursion below 200 Hz within 0.04 and 0.5 dB rms. Off axis relative to on axis, the sealed box is about 0.2, 0.4 and 0.7 dB rms off at 30, 60 and 90°, and 2.0 dB straight behind (180°). The shape of the on-axis curve is within 0.2 dB rms to 100 Hz and about 1.5 dB (sealed, to 2 kHz) and 2.5 dB (vented, to 500 Hz) above it. In the bass Boundary Lab is 1.0 dB (sealed, at 1 m) and 0.5 dB (vented, at 3 m) louder: the cabinet's own near-field gain, which a small BEM written for the check gives as 1.0 and 0.6–0.7 dB and which fades with distance (0.1 dB at 10 m). The app's level is the far-field one referred to 1 m, so it leaves this out. The README there lists the cases and what a lumped model can't show (box modes, a real cone's shape).

**XSim designs (.dxo) opened as speakers (26–27 Nov 2026).** 28 of 33 public XSim files open; each way's network equals a direct solve of the circuit as drawn to 1e-14 dB (`xsim.test.ts`); the five refused hold sub-circuits, a coil across a resistor and capacitor, or a 2 × 2 driver bank. XSim 4 saves a driver's delay in seconds at 344 m/s (a 10 in delay is saved as 0.000738 s). A driver's gain in XSim goes into its response, not into the way's level, so Match levels and Build crossover match with it. Two real designs with their builds measured in REW: a 2-way in a steel sphere follows the measurement within 1.84 dB rms (1–10 kHz, small room), and a 3-way with a passive radiator within 0.83 dB rms (150 Hz–15 kHz); the same 3-way against XSim 4's own system export is within 0.18 dB on average (1.3 dB at sharp notches in the measured files, where a direct solve agrees with the app) and 0.31 % in impedance.

**Tuned starting points (23 Dec 2026, `xoTune.test.ts`, `tuneXo.test.ts`).** **Build crossover** moves the coil and capacitor values and the polarities of a textbook network for a goal, always at the levels Match levels gives. On two ideal drivers (flat, 8 Ω, in one spot) with the parts up to 30 % off, it comes back to the textbook LR2 values within 6 % and LR4 within 10 %, flat within ±0.02 dB. Its sum is the app's: on axis and in single directions within 0.001 dB of the ladder and the off-axis sum the charts use. On real drivers each goal is judged by the app's own simulation and the Directivity charts' cabinet model, not by the tuner's: LR4 at the suggested points, levels matched, against the same after the tune, dB RMS from the mean, twice the lowest way's Fs (at least 100 Hz) to 15 kHz.

| Speaker | | Textbook | Balanced | Flattest on axis | Wide sweet spot | Even off axis | Easy on the amplifier |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2-way | on axis / listening window | 1.71 / 1.43 | 1.01 / 0.78 | 0.90 / 0.76 | 0.89 / 0.74 | 0.97 / 0.80 | 1.10 / 0.92 |
| | worst of ±10° and ±20° up and down | 1.72 | 1.08 | 1.01 | 1.54 | 1.58 | 1.42 |
| 3-way | on axis / listening window | 1.06 / 0.97 | 0.91 / 0.79 | 0.72 / 0.70 | 0.72 / 0.58 | 0.84 / 0.75 | 0.85 / 0.83 |
| | worst of ±10° and ±20° up and down | 2.12 | 2.18 | 1.76 | 1.56 | 1.88 | 2.08 |
| 5-way | on axis / listening window | 1.66 / 1.54 | 1.28 / 1.02 | 0.84 / 0.79 | 0.81 / 0.64 | 0.95 / 0.89 | 1.44 / 1.09 |
| | worst of ±10° and ±20° up and down | 4.49 | 3.17 | 3.35 | 2.67 | 3.80 | 2.75 |
| Built 2-way, measured drivers | on axis / listening window | 1.61 / 1.64 | 1.20 / 1.35 | 1.17 / 1.37 | 1.27 / 1.36 | 1.27 / 1.38 | 1.25 / 1.40 |
| | worst of ±10° and ±20° up and down | 3.28 | 2.90 | 2.82 | 3.03 | 2.32 | 2.65 |
| Built 3-way, measured drivers | on axis / listening window | 2.88 / 2.95 | 2.12 / 2.21 | 2.06 / 2.20 | 2.09 / 2.19 | 2.09 / 2.21 | 2.20 / 2.28 |
| | worst of ±10° and ±20° up and down | 4.15 | 2.88 | 3.01 | 3.59 | 3.50 | 2.88 |

The first three play their box models with the makers' traced datasheet curves. No goal gives up more than about 0.5 dB RMS in any one direction checked (±10° and ±20° up and down, 30° and 60° to the side); the most is at 60° on the 5-way. On the 5-way and the built 3-way, Even off axis makes the directivity no smoother than the textbook's. The textbook it has to beat has the polarities that sum flattest at matched levels, so a second build gives the same parts as the first. The tuner doesn't take a result whose response, impedance or any guarded direction is worse than that textbook's, that plays more than 2 dB quieter by the ways' levels in their bands (on the built 3-way the mean on axis comes down up to 2.45 dB, its peaks with it), or that gives a driver clearly more than the textbook does where its cone is in reach (a woofer under the judged band, where a low-pass can ring on the box's resonance; a high-passed way under its point): then the textbook parts stay, and the card says so. A way that can't be worked out keeps its parts, so do its neighbours, and its band isn't judged. With coils heated by the drive it works from the speaker with the textbook parts in, so its figures are the app's within 0.2 dB. It is also run on every filter type, a 2.5-way, a pair of woofers, EQ and a high-pass in front, off-axis files, points far from the suggested one and limits the drivers can't reach; on 55 broken inputs (empty networks, curves of NaN, bands off the grid) without an error; and, every goal in turn, on 346 speakers of the app matrix: none came out worse than its textbook on axis and in the listening window together, under the impedance limit (or the textbook's own), or with a driver's travel past 1.7 times the textbook's (those few on mids and tweeters at a few per cent of Xmax). A tune takes about 1 s for a 2-way, 2–3.5 s for a 3-way and 5–9 s for a 5-way on one slow core; a browser needs about twice that, so a 5-way can end at the 10 s limit with the best found so far.

**Minimum phase (3 Dec 2026, `minphase.test.ts`, fixtures `crosscheck/vituixcad-minphase/`).** VituixCAD 3's Calculator (Minimum phase A, no response tails) on magnitude-only files: a 4th-order Butterworth high-pass at 35 Hz that starts at 20 Hz, inside its own roll-off, and a datasheet-style trace from 100 Hz to 20 kHz (2nd-order high-pass at 60 Hz, 2nd-order low-pass at 4 kHz). The app's `minimumPhase` (used for datasheet and measured files without phase) is within 0.35° of VituixCAD's from 20 Hz to 20 kHz on both. Both programs carry each end's slope on past the file and miss the same thing where a curve starts inside its roll-off: 5.5–5.9° at 20 Hz on the high-pass, and on the trace from 100 Hz, 43° at its first point and 20° at 200 Hz, the phase of a roll-off that isn't in the file. This check found the app's top end wrong: a roll-off that reached the file's top (20 kHz) lost phase growing with frequency, 7° at 5 kHz and 26° at 19 kHz (VituixCAD 0.5°), because the FFT's band ends at 96 kHz. The fix takes out a minimum-phase pair with the top slope before the transform, as the low end already did; it is within 0.06° of the exact phase there now. On the engine's simulated drivers (magnitude only, 5 Hz–40 kHz) the app is within 1° of the model's phase to 20 kHz for a woofer (VituixCAD 0.24°, the app before the fix 14°); on a tweeter whose top slope is still bending (−2.5 dB/octave at 40 kHz) both miss the steeper roll-off beyond: VituixCAD 9°, the app 6° at 20 kHz. Since 18 Dec 2026 the low end is worked out with its corner at 47 Hz or higher and the phase between the transform's bins is a smooth curve: the group delay of a curve from 5 Hz was a staircase several ms high below about 15 Hz. A way that joins a simulated box to a datasheet curve follows the simulation's own phase below the splice, less its delay there. Front and tapped horns keep the joined curve's minimum phase.

## Not compared with WinISD or Hornresp

These have no equivalent in either program, so they're checked by their own tests.

### L2R2 voice-coil model against measured drivers

WinISD has only a plain series Le, and that can't follow a real voice coil above a few
hundred hertz: eddy currents make the coil look less inductive and more resistive as
frequency rises. The optional L2R2 model adds a second inductor L2 with a resistor R2
across it: Ze = Re + jωLe + (jωL2 ∥ R2).

We fitted both models to the free-air impedance measurements Dayton Audio publishes for
12 of its drivers (November 2026). The T/S values were the same for both (fitted around
the resonance); only the coil differed. Below is the RMS error of the fitted impedance
against the measurement:

| Driver | 1–5 kHz, Le | 1–5 kHz, L2R2 | 5–20 kHz, Le | 5–20 kHz, L2R2 |
|---|---|---|---|---|
| DC160-8 | 38.9 % | 6.2 % | 99.3 % | 8.0 % |
| DSA215-8 | 31.6 % | 4.4 % | 93.8 % | 7.3 % |
| MX12-22 | 76.1 % | 7.9 % | 131.6 % | 8.6 % |
| ND91-4 | 11.5 % | 4.1 % | 47.5 % | 6.6 % |
| PS95-8 | 9.7 % | 2.7 % | 66.9 % | 2.9 % |
| RS150-8 | 13.4 % | 3.7 % | 70.5 % | 5.3 % |
| RS180-8 | 18.7 % | 3.8 % | 83.5 % | 5.6 % |
| RS225-8 | 27.2 % | 4.6 % | 95.1 % | 6.1 % |
| RSS315HF-4 | 84.2 % | 6.1 % | 152.3 % | 10.1 % |
| SD270A-88 | 44.7 % | 6.4 % | 100.4 % | 8.2 % |
| TCP115-8 | 22.8 % | 4.9 % | 73.0 % | 6.6 % |
| UMII12-22 | 58.3 % | 5.5 % | 115.0 % | 7.8 % |

Below 200 Hz both models are within 1.5–6.3 %, since the resonance dominates there. The
plain Le is fitted around the resonance like WinISD's, so it gets the low end right but
can be off by 2× or more in the treble. With L2R2 the impedance stays within about 10 %
up to 20 kHz, and so does the response above the resonance of a driver with a lossy coil.
Letting the L2R2 fit move Fs, Qms and Qes too lowers the error a little more, but it
pushes Qes 5–10 % above the datasheets (DC160-8: 0.38 published, 0.41 held, 0.45 free).
The app therefore keeps the T/S values from the fit around the resonance and fits only
the coil. The comparison script is `packages/db-tools/src/le-check.ts`. Dayton's measurement files
aren't kept in the repository.

### Volume calculator: car wedge (single slope)

WinISD takes a volume, not a shape, and Hornresp has no wedge, so the car wedge is checked against geometry. Its inside is a trapezoidal prism with the sloped panel taking its thickness ÷ sin θ across the horizontal; `wedge.test.ts` and `shapeCrosscheck.test.ts` (cases in `fixtures/crosscheck/shapes.json`) compare the closed form with an independent shoelace sum of the inside polygon (the worked example, 800 × 380 mm, 400/250 mm deep, 18 mm walls: 75.5986 L), check that every panel of the panel table plus the inside fills the outside exactly (butt and mitred, slope front and rear, double baffle), that equal depths give the box, the solver's round trips, the saw angles and a hand-worked motor-clearance case at 60°. FreeCAD 1.1.4 agrees to six decimals on five wedges, three with a double-thickness sloped baffle (`fixtures/crosscheck/wedge_check.py` cuts each wall out of the outside shape as a slab, so no inside formula is shared; readings in `freecad-wedge.json`). The FreeCAD wedge in the cross-checks above (one vertical face, 18 mm walls) equals the wedge shape exactly (it read 0.31 % high as a tapered shape). Other calculators usually take `(W − 2T)(H − 2T)(D_avg − 2T)`: 0.47 % high on the example, more with a double baffle or a steeper slope. The tapered (all sides) shape reads a one-slope wedge about 0.2 % high (it splits the taper between front and back); its own model is unchanged. **With a lip** (an upright strip under the slope): `wedge.test.ts` checks that a lip of 0 gives exactly the plain wedge (geometry, angles and panels), works the 400 × 500 mm, 450/300 mm deep, 150 mm lip example by hand (θ = atan(350/150) = 66.80°, inside 61.133 L against an independent shoelace sum of the five-sided inside), checks that panels plus inside fill the outside for four lip wedges (butt and mitred, slope front and rear, double baffle), that the lip–slope joint splits φ for equal walls, the lip checks, the solver for every field (the lip kept, or solved) and the motor clearance against the lip; `freecad.test.ts` and `mesh.test.ts` read lip wedges back out of the macro and the 3D mesh. **Run in FreeCAD 1.1.4 (16 Nov 2026):** the example exported five ways (slope front and rear, butt and mitred, and a double baffle) all ran; every self-check passed (worst 6.1 × 10⁻¹⁰), the inside reads 61.133 L (58.577 L with the double baffle), the lip and side panels are valid solids (sides and inside seven-faced) and the driver hole sits on the sloped baffle above the lip. Log: `packages/engine/test/fixtures/freecad-run/results-lip.txt`.

### FreeCAD macro export (Build → Cut list → Export → FreeCAD macro)

The macro is generated from the same panel table as the cut list (`packages/engine/src/freecad.ts`) and checks itself when it runs: it builds the air inside as a hidden `Cavity` solid and raises an error if FreeCAD's volume of it differs from the app's inside volume by more than 1 part in 10⁶, and likewise for the panels (before their holes are cut) plus the cavity against the outside volume. A CAD kernel thereby re-measures every design that is exported, not only the fixed cases in `vol.py`. Without FreeCAD in CI, `freecad.test.ts` reads the polygons and extrusions back out of the generated macros for every wedge (slope front and rear, butt and mitred, double baffle) and box, and checks that panels plus cavity equal the outside and the cavity the inside (within 10⁻⁸; coordinates are written to 10⁻⁶ mm), one cylinder per baffle hole starting 1 mm outside the face, and that every macro parses as Python (`ast.parse`, skipped when python3 is missing). Cylinders, spheres and tapered boxes are written as FreeCAD primitives (`makeCylinder`, `makeSphere`, a ruled loft between two rectangles) with the same check against the calculator's gross volume. A box is modelled with the wedge's joinery (the sides cover the outside), not the cut list's; the inside is the same. **Run in FreeCAD 1.1.4 (11 Nov 2026):** nine exported macros (wedge slope front and rear, butt and mitred, double baffle; a box with two driver holes; cylinder; sphere; tapered box) all ran, every self-check passed (worst 1.2 × 10⁻⁹) and every solid is valid; the holes sit on the baffle and nothing is mirrored. Log: `packages/engine/test/fixtures/freecad-run/results.txt` (made by `run_all.py` there).

### Ports as pipes (System → Settings → Simulation → Ports → Pipe)

Not in WinISD, so not part of the WinISD comparison (the default, "Air mass", is what's compared). It is how Hornresp models ports, so the Hornresp box cases use it: the ported box matches within 0.3 % in impedance and 0.02 dB in the port's own output. A port is modelled as a uniform pipe of its throat's area and its effective length (end corrections included, so it tunes the box exactly as the air-mass port), radiating at its outer end: it adds the pipe's resonances at about c / 2L, 2c / 2L, … Checks (`portflare.test.ts`): within 0.35 dB of the air-mass port below 60 Hz (the pipe's air is slightly springy, which the air-mass model leaves out), and the port's air speed peaks within 5 % of c / 2L. Not modelled: the box's own standing waves, which drive the port hardest when they coincide (the port card warns when they do), and wall losses in the port. Bandpass ports are pipes too: those to the outside like a vented box's, and a series box's rear port as a pipe joining the two chambers (`portflare.test.ts`: within 0.5 dB of air-mass ports below 60 Hz).

### High-pass filter (System → Input → High-pass)

Butterworth (orders 1–4) and Linkwitz-Riley, applied to the voltage before the amplifier. Compared with Hornresp's Active Filter Wizard on the ported box at 25 Hz (2nd- and 3rd-order Butterworth, 4th-order Linkwitz-Riley): the filtered voltage agrees within 0.0005 %, and SPL, excursion, impedance and group delay as closely as without the filter (see the Hornresp notes, case B12).

### Leaked air (System → Settings → Simulation → Box → Leaked air)

A box's leak (Ql) takes energy out; "Heard" (WinISD's way), the default, also counts the air that escapes as sound, as through a real gap, and "Lost" (Hornresp's way) leaves it out. Hornresp's QL is the second kind: with it, the bandpass cases match within 0.03 dB (4th-order port, parallel 6th-order), 0.05 dB (series 6th-order) and 0.1 dB (4th-order with a passive radiator) at the 95th percentile, where the parallel 6th-order box had differed by up to 1.3 dB. Impedance and excursion don't change. Hornresp has no QL for ordinary sealed, ported and PR boxes (their records have no leak), so there the setting is checked only against itself. Checks (`bandpass.test.ts`): only the output changes, the leak's share grows above a bandpass box's passband, nothing changes without a leak.

### Cone air load (System → Settings → Simulation → Box → Cone air load)

Sealed, ported and PR boxes. "Fixed mass" (WinISD's way), the default, keeps the air in front of the cone in Mms. "Piston" (Hornresp's way) takes that air (8ρa³/3) out of Mms and loads the cone with a baffled piston's radiation impedance instead, n × that of a piston of n·Sd for n drivers side by side. Compared with Hornresp (see the notes): two drivers in one box (B7, B11) and two identical boxes side by side (Tools → Multiple Speakers, B17: one box of twice the volume with twice the drivers) within 0.04 dB and 0.25 % in impedance (the SPL compared from radiated power, as Hornresp gives it; the app's box charts are on-axis, which is within 0.17 dB of it here). With it, a sealed box's Fc, Qtc and F3 use the piston's bass mass (√n × one cone's front air). Checks (`simulate.test.ts`): the same in the deep bass, a lighter cone up high, two drivers' resonance lower, bandpass boxes unchanged. A multi-way speaker's System charts use the same choice for each simulated way, so a way reads the same there as on its own tab: `speakerSim.test.ts` holds the two within 0.04 dB for one to four drivers with either load, apart from the way's path to the listening point (under 0.1 dB at 2 m). The box-response files for crossover tools always use the piston load (see above).

### Cone and PR velocity, acceleration and force (excursion charts → m/s · g · N)

Worked out from the excursion each radiator already has: velocity ω·x, acceleration ω²·x, force M·a with M = Mms (air load included; an isobaric pair's two cones together) for the cone and Mmp (added mass included) for each passive radiator group, as VituixCAD's peak force. Checks (`motion.test.ts`): the identities for every box kind (sealed, ported, PR, mixed PRs, bandpass with PRs in both chambers, infinite baffle, line) to 1e-12; a lossless sealed box against the closed-form mechanical circuit, x = (Bl·V/Re) / (ω·|Rms + Bl²/Re + j(ωMms − (1/Cms + 1/Cab)/ω)|), for x, v, a and F to 1e-12, with the force reaching Bl·V/Re in the mass-controlled band (within 1 %); a PR's motion against the box pressure that drives it, Sdp·P = |Rmp + j(ωMmp − 1/(ωCmp))|·v, to 1e-9 (two separately solved outputs). Compared with VituixCAD 3's Enclosure tool (driver "SBG Q45", the VituixCAD preset, read off its Excursion chart's force curves at a voltage that puts the peak near the top of the scale): a sealed 20 L box at 1.8 V peaks at 9.58 N (app 9.63 N, −0.5 %) and settles at Bl·V/Re, 9.48 N (app 9.48 N); a 40 L box with two passive radiators (Sd 200 cm², 46 g) has the cone's low bump at 9.39 N at 5 V (app 9.47 N, −0.8 %) and the radiators' peak at 9.58 N at 2.2 V (app 9.68 N, −1.1 %; VituixCAD shows the two radiators' force together, the app each one's). All within 2 %, the reading's own uncertainty about 0.5 %. The excursion itself is the one compared with Hornresp and WinISD above. How excursion is shown (Settings units, % of Xmax, Sd × excursion, peak / peak-to-peak / RMS) is a display conversion only: every limit is still checked on the one-way peak (`excursionUnits.test.ts`: factors, limits scaled with their curves, glow judged on the one-way peak).

### Box pressure (chart "Box pressure")

The peak sound pressure inside the box: the chamber pressure the network solves for, per frequency (both chambers of a bandpass box). Compared with Hornresp's Tools → Diaphragm Pressure → Rear Chamber Side (screenshots, as it can't be exported; `boxpressure-hornresp.test.ts`): the sealed box (B1) within 2 Pa of its 267 Pa in the bass, the ported box (B2) peaking at 342 Pa at 44 Hz against Hornresp's 340 Pa at about 44 Hz. Checks: in the bass a sealed box's pressure is its air spring's, ρc²·Sd·x / V.

### Air distortion (Air distortion chart; limit and box fill in System → Settings → Limits → Air distortion)

The box's air is a spring that stiffens more when squeezed than it softens when stretched (P·Vⁿ = const, n = 1.4 for an empty box, 1.3 / 1.2 / 1.1 for the fill settings). Solved as a 2nd-order perturbation: the box pressure P at f (the linear model's) gives a pressure source n(n+1)/4 · P₀ · (P/ρc²)² at 2f in series with the air spring, which drives the same circuit at 2f with the amplifier silent (its source resistance still damps the cone); HD2 is the radiated 2f over the radiated f, at the frequency of the note that makes it. Ports, passive radiators, pipes, leaks and both chambers of a bandpass box are in the circuit as for the response, so near a ported or PR box's tuning, where the cone barely moves but the box pressure peaks, it isn't the cone's excursion that counts. Neither WinISD nor Hornresp models it. Checks (`airspring.test.ts`): against a direct time-domain solution of the nonlinear equations (sealed and PR boxes, 6 and 7 frequencies, 15–100 Hz) within 1 % (3 % where the air is squeezed by more than 5 %); a sealed box against its closed form (γ+1)·(Sd·x/Vb)·kb/|kt − (2ω)²M + j2ωR| within 0.5 %; HD2 ∝ √power and ∝ n(n+1); at max SPL with the limit counted, HD2 equals the limit; a bandpass box with a transparent front chamber gives its sealed box's. Every other result is the same with or without it (it counts in Max SPL only when set to). Where the cone squeezes the air by more than 10 % of the box the chart calls it a rough estimate (the perturbation reads about 0.7 % high there, and higher harmonics grow), past 20 % outside the model. The driver's own nonlinearity (Bl, suspension) isn't included.

#### Lines and horns: along the path

In a line or horn the air's nonlinearity shows as the wave steepening as it travels (weak-shock theory, first term of Fubini's solution): for a plane wave of peak pressure p₁ over a distance L, p₂/p₁ = β·ω·p₁·L / (2ρc³) with β = (γ+1)/2 = 1.2 (Thuras, Jenkins and O'Neil 1935, eq. 12; Blackstock). With the area changing slowly (a horn), the local pressure carries it: p₂/p₁ at the exit = β·ω/(2ρc³) · ∫ p₁(x) dx along the path, the same assumption as Thuras' horn theory, which for an exponential horn gives their "effective tube length" (eq. 20). The engine takes p₁(x) from the line's own pressure profile at each frequency (`pathHd2`, `line.ts`) from where the sound sets off: the driver (an offset driver's closed stub behind it is left out), a tapped horn's rear tap, a front-loaded horn's throat; through a mass-loaded line's port too. Inside a line the pressure is a standing wave, so it's an estimate; the chart calls it rough above 25 % (σ > 0.5) and outside the model past 50 % (where a shock forms). Unstuffed sections are lossless, as in Hornresp, so in a long narrow line it reads a little high; stuffed sections use β = 1.2 too.

Checks (`airpath.test.ts`, data in `fixtures/thuras1935.json`, read off the paper's figures to about ±0.3 dB):

| Check | Cases | Result |
|---|---|---|
| Closed forms: uniform tube, exponential and conical horns; slice size | 4 | within 0.01 % (0.1 % for halved slices) |
| Thuras Figs. 3–5, 3.8 cm tube: their theory (distance 0.7–6 m, 300–3000 Hz, 100–1000 Pa), with the tube's wall loss (Kirchhoff) applied as their theory does | 15 | within 0.51 dB |
| Thuras Figs. 3–5: their measurements | 10 | 3.2 dB under on average (2.3–3.8), as the paper reports for its measurements against theory ("about 3 db lower") |
| Thuras Fig. 7, exponential horn (3.8 cm throat, 78 cm, 200 Hz cutoff, 13 cm feed tube) through the line model, 0.4–14 W at 1 and 2 kHz | 18 | mean 0.00 dB, each within 1.14 dB |
| Thuras Fig. 8, the same horn at 10 W, 500 Hz–4 kHz (shown, not gated) | 5 | −1.42, +0.16, +0.80, +0.57, −2.13 dB (their own curve bends below theory at 4 kHz) |
| Engine: HD2 ∝ √power; at max SPL with the limit counted it equals the limit; off changes nothing; an offset driver's stub is left out | — | exact |



### Passive parts (System → Passive parts)

Up to four branches between the amplifier and the drivers, in line, across, in line, across (the layout of Hornresp's passive Filter Wizard), each a resistor, coil and capacitor joined in series or in parallel. The bank sees the network as a Thévenin source per frequency (with the amplifier's resistance), and the impedance chart shows what the amplifier sees. Compared with XSim 4 (see Other programs above) and Hornresp's passive Filter Wizard (case B16: the ported box with 0.3 Ω and 2.2 mH in line, 47 µF across; SPL within 0.03 dB on average, impedance 0.3 %, excursion 0.2 %, group delay 0.06 ms, as without the filter). Checks (`passive.test.ts`): no parts changes nothing; a series resistor acts exactly like the amplifier's resistance; a series coil exactly like adding its inductance to the driver's Le; a capacitor across after it makes 12 dB/octave of 6; a Zobel (R = Re, C = Le / Re²) flattens the impedance up high and leaves the response alone; R ∥ L in line keeps the bass and cuts 6 dB up high; two parallel drivers share the network. The passband reference level (for F3) takes the network's resistance with coils as wires and capacitors left out. The passband level (what F3 is measured from, and the 0 dB of the relative response) is the plain cone's level through the network's resistive part: coils as their wire, capacitors as wires in line and gaps across. A coil across the driver shorts DC, so for a high-pass or band-pass the level is the network's own instead: the median of its gain into the coil's DC resistance over the flat part of the band within 6 dB of the top, 10 Hz to 40 kHz. Checks: a high-pass leaves the level where it was whatever the coil's resistance (within 0.1 dB), a pad ahead of it lowers the level as the pad alone does, a corner peaking 6 dB moves it under 0.6 dB, and networks with no coil across keep the resistive level exactly.

### EQ (EQ card: Peaking, Low shelf, High shelf)

Peaking and shelving bands are the standard analog (RBJ) shapes, applied to the voltage before the amplifier. Compared with Hornresp's Equaliser Filter Wizard on the ported box (case B15: a 40 Hz Q 2 −6 dB peak, a 30 Hz Q 0.71 +6 dB low shelf, a 150 Hz Q 0.71 −6 dB high shelf): the voltage reaching the speaker agrees within 0.00005 % from 10 Hz to 20 kHz (Hornresp's Ein), and SPL, excursion, impedance and group delay as closely as without EQ. Checks (`eq.test.ts`): each shape's gain at DC, at its corner and far above it.

### Impulse and step response (chart "Impulse / step")

The response at 48 kHz up to 20 kHz (from radiated power), inverse-FFT'd, peak scaled to 1, as Hornresp's impulse response; the step response is its running sum. Compared with Hornresp's WAV exports for a sealed and a ported box and an MLTL (see its notes): within 0.02 RMS of the peak. Checks (`transient.test.ts`): the FFT round trip; a sealed box's impulse starts positive at t = 0 with nothing before it and its step settles to zero; the impulse's spectrum is the simulated response.

### Frequency-dependent damping (Driver → Suspension losses)

Hornresp's FDD model: the suspension is Rms + 1/(jω(Cms − j·Ams)), with its own Rms in place of the one from Qms (Ams in mm/N in the app, m/N in Hornresp). Compared with Hornresp on a sealed box with two parameter sets (case B13, see its notes): within 0.46 % in impedance and 0.04 dB. Checks (`simulate.test.ts`): the closed form at three frequencies, off when Ams is 0, an isobaric pair doubling Rms and halving Ams.

### Semi-inductance coil model (Driver → Coil model)

Hornresp's semi-inductance model (Thorborg and Futtrup): Re + jωLeb + (jωLe ∥ Rss ∥ Ke·√(jω)), in place of Le and L2R2. Compared with Hornresp on a sealed box with three parameter sets, one with its own Re′ (see its notes): impedance within 0.3 % up to 20 kHz, the coil's effect on SPL within 0.03 dB. Re′, when set, is the coil's resistance; Bl stays from Re and Qes, as in Hornresp. Checks (`simulate.test.ts`): the closed form at three frequencies, and series isobaric coils doubling it.

### Port and PR position (Box → port or PR card → Position)

A port or passive radiators next to the cone (the default, as WinISD has them), on another wall of the cabinet, or a set distance away. For the box built in Build the distance comes from where the cut list puts the holes (#1065): on axis, how much farther than the cone they are from a listener in front (0 on the front; from a side, the top or the bottom, round the front edge; from the back, its nearest edge plus the depth); from radiated power, the shortest way over the cabinet's outside between the cone and the hole. A box that isn't built counts its wall alone (the back: the volume calculator's outside depth, when it's linked to the box; other walls: half of it). Mixed passive radiator groups each have their own distance: on axis each group's flow arrives at its own delay; from radiated power each pair of sources is summed with sinc(k·d) of their spacing, two groups taken |d1 − d2| apart (equal distances give exactly the one-distance result, checked in `prGroupDistance.test.ts`). Hornresp has one PR per box, so the per-group sum has no Hornresp case; a parallel 6th-order bandpass box takes the distance between its two openings. System → Settings → Simulation → SPL decides how the two add up, as for a line's mouth. In front of the box, the port's sound arrives d/c later at the same level (a far listener on axis). VituixCAD's Enclosure tool hears the port from its far end instead (System → Settings → Simulation → Ports → Port sound; see the VituixCAD section), which is where its 2–3 % lower group delay comes from. From radiated power, the two are point sources d apart with their powers summed, |a|² + |b|² + 2·Re(a·b*)·sinc(kd), as Hornresp's Acoustic Path Length: the level changes, the phase doesn't (matched to Hornresp 60.60 on the ported box B2 with the port 25, 50 and 100 cm away and the PR box B3 with the PR 50 cm away: 0.012–0.015 dB on average, as on lines, cases 34–36). The SPICE netlist delays the port's sound with a matched lossless line (ledger #29; cases p01–p03, within 1e-9 dB of the engine); radiated power has no linear-circuit form, so a netlist from that setting says so. Checks: a distance of 0 gives the same numbers bit for bit; impedance, excursion and port speed never change; a 4th-order or series 6th-order bandpass box (one opening to the room) is unaffected. When a distance is set, the Response chart adds the same box with its port side by side, dashed.

### Open baffle

A driver on a free-standing board with its back open to the room (a dipole), on a plain board or in an H- or U-frame. The cone is the infinite baffle's open rear (same excursion and impedance, `infinite-baffle.test.ts`); the output is in full space.

**Plain board: edge diffraction, checked against boundary elements.** The cone's front and back sit on the board's two faces and each edge re-radiates as a line of edge sources (Biot–Tolstoy–Medwin, after Svensson, Fred & Vanderkooy, JASA 106(5), 1999; a thin board is a wedge of index ½). Edge sources light the other edges along the board's faces, and those again: every order is summed until the next is negligible (about 20). The series alternates and converges slowly in the bass, so a model that stops at one or two orders is wrong there; the full sum gives the board's low-frequency path D by itself, with no fitted constant, and the cone's source terms are averaged over its face (`edgeDiffraction.ts`). The reference is a boundary-element solution of 23 thin rigid boards (`packages/engine/validation/bem`, bempp-cl, cone = a disc patch through the board, on axis at 100 m, against a free point source of the same volume velocity; checked against the exact thin-disc result within 0.3 %): square, tall and off-centre boards from 25 × 25 to 30 × 120 cm, drivers centred, off-centre and near a corner, cones of 2 to 25 cm, a height sweep of a 30 cm wide board (30 to 300 cm tall) and a driver walked from the centre of a 60 × 60 cm board towards a side edge and a corner (to 7.5 cm from them). Against it (`open-baffle-bem.test.ts`) the model is within 0.03–0.09 dB rms to 900 Hz on every board, the peak level within 0.07 dB, the phase within 2° (5° near 900 Hz on the smallest boards); an edge within 15 cm of the driver gets its nodes crowded at the driver's foot point (with even 5 cm nodes a driver 7.5 cm from an edge was 0.5 dB and 15° out at 20 Hz) and the peak frequency within the BEM's frequency step. D agrees within 1 % with an independent solve of the board's low-frequency (Laplace) problem (`rect_bass.py`). The engine port matches the Python reference (`btm.py`, same nodes) within 0.05 dB. A round board (45 cm disc) isn't modelled: treated as a 45 cm square its bass would be 0.8 dB too loud (D 31.4 against 28.5 cm). What it shows for builders: D is about 0.7 × the side of a centred square board (a 45 cm board: 31.4 cm), not the front-to-edge-to-back distance; the response peaks about 12–14 dB above a free source near c/2D and then settles 6 dB above its bass trend, as a baffle step. **Thickness.** A thick board's rear wave goes along the side face and round two square corners. Edge diffraction of the thick board itself (twelve 90° edges, `validation/bem/btm_thick.py`) matches boundary-element runs of nine thick boards (30, 45 and 60 cm squares; 18, 25 and 40 mm) within 0.04 dB rms to 900 Hz, but needs nodes T/2 apart, far too slow here. So the engine runs the thin model on a slightly bigger board: in the bass a thick board acts as a thin one grown by 1.0·T on every side, round its dipole peak as one grown by 0.55·T (its bass path grows about twice as much as its peak falls), blended at 0.4 × the peak (w = 1/(1 + (f/f_t)²)). These three constants are fitted on the 45 cm boards and checked on all nine (`open-baffle-bem.test.ts`): bass within 0.13 dB, the peak within 2.4 %, rms 0.19–0.37 dB to 900 Hz at 18–25 mm and up to 0.54 dB at 40 mm, where the peak level stays 0.4–0.7 dB high (no enlargement lowers it). A thin board was 0.6–2.1 dB short in the bass with its peak 4–11 % high. Checks (`open-baffle.test.ts`): a plain board equals the same driver on an infinite baffle, −6.02 dB, times the model's |F| within 1e-9 dB, with identical excursion, impedance and max-power limits; below the peak it is a dipole (|F| → kD, 6.02 dB/octave over the driver's own slope); the Dipole peak and First null readouts are the curve's first maximum and the minimum after it; Path D is the model's low-frequency limit. Above 1.2 kHz only the first two orders are summed (within about 0.2 dB there).

**Frames.** A frame's ducts (the inside cross-section, behind the board for a U-frame, both sides for an H-frame) are the transmission-line model with an open mouth, so a frame adds its quarter-wave resonance and loads the cone; outside, the front source (the cone on a U-frame's board, an H-frame's front mouth) and the rear mouth are heard round the frame taken as a solid block (its outline × its depth): edge diffraction summed to all orders as for the flat board, with the block's twelve 90° edges (wedge index ⅔), each mouth spread over its face (`slabDiffraction.ts`; Python reference `validation/bem/btm_thick.py`). A frame's mouth is the open end of a thin-walled pipe, not a hole in a wall, so it radiates as an unflanged pipe end (Levine & Schwinger, with the Silva et al. 2009 fit for its reflection and end correction; at low frequency half a wall-mounted mouth's resistance and an end correction of 0.61·r instead of 0.85·r). Against boundary-element runs of four frames (`open-baffle-frame-bem.test.ts`: H-frames 45 × 45 × 30, 60 × 60 × 40 and 45 × 45 × 60 cm, a U-frame 45 × 45 × 30 cm, zero-thickness walls), the mouth's flow per cone flow matches within 0.41–0.65 dB rms and 1.3 dB worst below the duct's first cross-mode, phase within 18°, its peak within 4 % (the BEM's frequency step is 2 %) and 0.8 dB; the earlier wall-mouth model put the peak 7–10 % low and 2.8–4.3 dB short (rms 1.5–2.4 dB). On axis, the whole frame (duct model and edge diffraction) against the same four runs, below the duct's first cross-mode: bass (below 100 Hz) within 0.26–0.28 dB, rms 0.46–0.76 dB (worst 2.1 dB, just above F3's on-axis null), the peak (refined between the BEM's frequency steps) 2.7–4.0 % high on the H-frames, 1.1 % low on the U-frame, and within 0.5 dB, path D 1.8–2.7 % long; the simulator itself, cone and all, within 0.48–0.50 dB rms (F1, F4). With 18 mm walls and board (`frames/frame_thick.py`, the frame as one rigid solid: the H- and U-frame above and a tall U-frame, 45 × 100 × 30 cm, cone 35 cm up): bass within 0.16–0.20 dB, rms 0.28–0.60 dB, peak level within 0.64 dB; the U-frames' peaks within 2.5 %, the H-frame's 8 % high. Thick rims are a small flange that the open-pipe mouth leaves out, and an H-frame's two mouths load each other through the air outside, which the duct model leaves out too. The earlier four-edge path rule was 1.6–2.5 dB loud in the bass with the peak about 5 dB short. The same edge model on thick boards (30, 45 and 60 cm squares, 18, 25 and 40 mm; Python, nodes T/2 apart) matches their boundary-element runs within 0.04 dB rms to 900 Hz, the peak level within 0.05 dB and D within 0.6 % (an 18 mm board's bass is about 0.8 dB more than a thin one's, its peak about 8 % lower; see Thickness above for how the app's flat board takes it in). The TS port matches the Python script within 1e-3. A source close to an edge lights only a short stretch of it, so there the first edge is integrated on sub-points (each face's sound then goes to a free point source's at DC within 1.2 %). Checks: a U-frame's cone load is the open line's (same excursion and impedance) and its bass falls 6 dB/octave faster; the duct resonance readout sits at the duct model's peak (0.2 %); an H-frame lowers the cone's resonance against a plain board. Polar response, a damped U-frame (cardioid) and floor or wall reflections aren't modelled; the response is on axis.

**Hornresp 60.70** (`open-baffle-hornresp.test.ts`; records O1–O5; frames run with the duct mouth set to Hornresp's wall-mounted one, `ductMouth: "baffled"`) models a flat baffle, a U-frame and an H-frame as a compound horn with no chambers and gives the on-axis pressure as two point sources a path apart. It needs Ang = 2π for these, so its levels are 6.02 dB above the app's free-standing ones, and its path is its own rule (0.862·√S for a flat baffle of area S; a frame adds its depth). For a flat board that rule is about 1.2 × the real path (45 × 45 cm: 38.8 cm against 31.4 cm), so Hornresp's bass is 1.5–2.6 dB louder than the board gives; with that ratio taken out, a 12″ on a 45 × 45 cm board and a 15″ on a 60 × 60 cm board match within 0.1 dB to 30 Hz (a recorded difference, not an error in either cone model). For the frames, each mouth matches Hornresp's own output within 0.05 dB to 400 Hz, but on axis the two programs differ outside the frame: Hornresp adds the mouths as two points a path apart (its rule plus the depth) with no baffle step, the app takes edge diffraction round the frame. With the paths' ratio taken out they agree within 0.06–0.22 dB to 30 Hz and differ by 0.8–2.6 dB by 100 Hz and 2.2–7.3 dB at the quarter-wave (a 12″ U-frame 45 × 45 × 30 cm, a 12″ H-frame 45 × 45 × 30 cm and a 15″ H-frame 60 × 60 × 40 cm, held to those values in the test); the boundary-element runs above side with the app. In all five the cone's impedance (0.1 % on average) and excursion (0.3 %) match. The Edge 4.x, which also uses edge sources but only the first order, puts the bass 3.3–4.8 dB above the BEM and its peak too high, for the same reason.

### Max SPL: power rating against real power, amplifier limits

The default holds Pe against V²/Re, as WinISD does (that's what the WinISD cases compare). System → Settings → "Power rating vs" → "Real power" holds it against the real power the driver takes, V·I·cos φ, as Hornresp's Maximum SPL does; "Amp max volts" and "Amp max current" add the amplifier's own limits (shown as "Amplifier" in the limit strip). Both are compared with Hornresp (see its notes): maximum SPL within 0.03 dB on average for a sealed and a ported box, an MLTL and a tapped horn, also with the amplifier at 25 V. Checks (`simulate.test.ts`): at a thermally limited point the driver takes exactly Pe; never below the V²/Re maximum; volts and amps never exceed the amplifier's limits and each sets the maximum somewhere.

"Amp max power" (W, RMS) is a third, separate ceiling: the real power the amplifier sends into the bank and the source resistance, I²·Re(Z), at each frequency. As a voltage it allows √(P·|Z|²/Re Z): the most where the impedance is high or reactive, the least at the impedance minimum. Neither WinISD nor Hornresp has it (WinISD's watts setting is the drive, not a ceiling; Hornresp's Pamp is the drive power), so the checks are internal (`ampwatts.test.ts`): wherever it sets the maximum the amplifier delivers exactly its rated watts (1e-9), and never more anywhere, in a sealed and a ported box; the voltage there equals √(P·|Z|²/Re Z) from the impedance curve (1e-9); with volts, amps and watts together each binds somewhere and the one named in the tooltip is the one at its ceiling; 0 or unset changes nothing; an EQ boost lowers the drive setting at the limit, not the maximum SPL or the amp's power there; WinISD's drive model reaches the same amplifier power and maximum SPL (0.01 dB) as the circuit model.

The maximum SPL is also kept as two ceilings: the lowest of the limits that hold a signal's average power (the driver's and the amplifier's power ratings) and the lowest of those that hold its peaks (cone and PR excursion, port speed, air distortion, the amplifier's volts and current). A signal with crest factor C (peak ÷ RMS) reaches min(average ceiling, peak ceiling − (C − 3.01 dB)) on average; a sine (3.01 dB) gives today's maximum SPL. WinISD and Hornresp only model a sine, so the checks are identities (`program.test.ts`): the lower ceiling equals the maximum SPL within 1e-12 dB and its kind is the limit named, for sealed, ported, passive radiator, bandpass, line and infinite-baffle (open and rear space) boxes; a sine's envelope equals the maximum SPL within 1e-12 dB; at 6, 9 and 12 dB the envelope stays on the average ceiling where that wins and drops by exactly C − 3.01 dB where the peaks win, never more; headroom (lowest margin over a target or a curve in a band, overall and per side) and the upper −6 dB band edge of a bandpass box against hand cases. In the app (`programSignal.test.ts`), the Max SPL chart with Program on at 3.01 dB draws the sine curve within 1e-9 dB; at 9 dB each curve is the average ceiling or the peak ceiling less 5.99 dB, whichever the program envelope picks, never above the sine maximum, with the envelope's limits in the strip; headroom is measured from each box's F3 (with room gain on, its F3 in the room); a change of signal, crest factor or target runs no new simulation.

### Hot voice coil (System → Settings → Simulation → Voice coil)

WinISD's "voice coil temperature rise" (compared in the full WinISD run: same results at +60 °C) and Hornresp's Power Compression, compared at 120 °C for a sealed box and an MLTL (see its notes: within 0.05 dB and 0.5 %). Re(T) = Re · (1 + 0.00393 (T − 20)), Bl, suspension and Le unchanged. With System → Settings → Simulation → Amplifier & cable → Watts "Into coil + cable" (WinISD's way, set by the WinISD preset) the watts go into the hot coil (a coil "Heated by the drive" keeps the cold coil's volts); with "Amp volts from cold Re" (Hornresp's way and the default, and with a drive set in volts) the volts stay and the hot coil takes less power, which the thermal limit counts. Checks (`simulate.test.ts`): factor 1.3144 at 100 °C; above the bass the output falls towards 20·log of the Re ratio (2.37 dB at 100 °C; 0.13 dB short of it at 10 × fs with Qes 0.4, where the motor's damping still counts); less loss near resonance (higher Q); impedance minimum up by the Re ratio. Relative view: referred to the hot driver (shape and F3); dB SPL view: the lost output.

### Voice-coil heating and power breakdown

One thermal node in steady state: T = T_amb + R_th · I² · Re(T), with R_th = (T_max − 20) / Pe unless given (T_max 200 °C by default: Pe is the coil power that holds T_max). Only Re changes with temperature, so one simulation gives the coil current at any temperature and drive, and every output scales with that current. System simulates each way with its coil at the temperature the drive gives it through its crossover network, EQ and level trim, on the way's own charts' noise band; a way on a datasheet's or measured curve gets the same change in level and impedance as its simulation; one way with no trim is its own tab's curve within 0.02 dB (`speakerSim.test.ts`). Not modelled: time constants (steady state is the worst case for a long note), magnet heating and Bl loss, cooling from cone motion. Checks (`thermal.test.ts`): the power into the bank equals |I|² · Re(Z) from the impedance and drive within 1e-9 for sealed, ported, passive radiator, 4th and 6th order bandpass, transmission line, tapped horn, infinite baffle and open baffle, each plain, with Rg, two drivers in parallel and in series, isobaric, a hot coil, WinISD's drive with Rg, the piston cone load and a high-pass filter; coil + other coil losses + suspensions + box + sound add up to it within 1e-9; efficiency reaches η0 = 4π² fs³ Vas / (c³ Qes) within 0.5 % in the passband; the output at 130 °C worked out from a cold run matches simulating at 130 °C within 1e-9 dB (with Rg, three drivers, passive parts, a high-pass); at Pe the coil settles at T_max (Re × 1.71, 4.65 dB down on a resistance); the heat balance holds at every equilibrium; the coil limit (Power rating vs coil temperature) is the lower of its two ceilings with that limit named, holds the coil at T_max where it binds, keeps the amplifier within its volts, amps and watts at the hot coil's impedance, equals the plain maximum SPL when the driver has no Pe, and with a program signal stays put where the coil binds and drops by exactly C − 3.01 dB where the peaks do. Against the independent circuit (mna.py, `spice-power.test.ts`, 137 SPICE cases with one coil and the port or PRs at the cone: sealed, ported, passive radiator, with Rg, hot coils, filters and WinISD's drive): the power into the driver = Re{V·I*} at its terminals within 1e-8, the coil's heat = |I|²·Re within 1e-8, and the sound = the radiation resistance ρω²/(2πc) (half space) times the net radiated flow within 0.2 % where ka < 0.1 (the difference is the baffled-piston factor; skipped where ports or PRs cancel the cone's flow, and with a vent set apart, whose separated sources radiate differently). Against Hornresp (`hornresp-power.test.ts`, the 40 box cases whose exports carry Pin and Efficiency): the input power within 0.5 % on average (2 % at the 95th percentile; the full-space ported box N2 is the widest, from the half-space air loads above), and the efficiency within 1 % (3.5 %) once it is counted as Hornresp does: each output's own power (cone, port, passive radiators), each a baffled piston of its area, added as if far apart. The app's power breakdown counts the sound the box radiates as a whole, so below a ported or PR box's tuning, where cone and port cancel, its efficiency is lower than Hornresp's by design. In the app (`thermalUi.test.ts`): a heated coil's curves equal the same box simulated at that fixed temperature within 1e-9 dB, and that temperature is where the hot run's own coil balances (within 1e-3 °C, at the cold coil's volts); no Pe and no R_th keeps it cold; links keep the coil mode, air temperature, band, R_th and max temperature, and a link from before coil modes with a hot coil opens as Fixed; with the coil limit a program signal runs the engine again and draws its curve.
