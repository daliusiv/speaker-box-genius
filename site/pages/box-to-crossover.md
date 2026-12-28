---
title: "From box to crossover: designing a two-way passive crossover"
description: How to go from a simulated woofer box to a two-way speaker with a passive crossover, using the driver's datasheet curves where the box model stops, a textbook starting point, a reverse-null check of the drivers' offsets, and a parts list with ratings, with a worked SB Acoustics two-way.
path: guides/box-to-crossover
image: chart:two-way/spl
art: A two-way speaker's front with a woofer and a tweeter, beside a coil and a capacitor over two crossing response slopes.
order: 31
group: measuring
---

# From box to crossover: designing a two-way passive crossover

You've simulated a woofer in its box and it looks right. The next question is the one box simulators stop at: what goes with it, and what network joins the two? This guide takes a woofer's box to a two-way speaker in the same app: each way's response (simulated where the box model is good, the maker's curve where it isn't), a textbook starting point at a sensible crossover frequency, a check of how the drivers line up in time, and a parts list with the ratings to buy. The worked example is an SB Acoustics SB17NAC35-8 woofer in its sealed box with an SB26ADC-C000-4 tweeter.

[[Open the two-way|two-way]]

## The short answer

- **Start from the box you already have.** **Add a way… → Tweeter** on the Speaker bar (on a phone: the switcher in the bottom bar) keeps the woofer's box and adds the tweeter as a second way; **System** shows both ways and their sum at the listening point.
- **A box model is only good to about ka = 1.** Above that (about 850 Hz for a 6.5″ cone) a real cone beams and then breaks up, which no T/S model knows. So each way also uses the maker's response curve: many drivers in the database bring theirs, traced from the datasheet, and you can load the maker's files (.frd, .zma) or your own. The app joins it to the simulation at the splice point.
- **Start with a textbook network, then tune it.** **Build crossover** with the goal on **Textbook only** puts a 4th-order Linkwitz-Riley crossover (or another filter type) at the suggested frequency, here {{fig:two-way-sum/xo}} Hz, sized to each driver's impedance there. **Match levels** brings the tweeter down to the woofer's level. The sum is within {{fig:two-way-sum/spread}} dB from 300 Hz to 10 kHz on the box models alone. With any other goal, **Build crossover** also tunes the parts, polarity and levels for it.
- **Check the offsets with a reverse null.** The drivers' acoustic centres are estimated. Flip the tweeter's polarity on the real speaker and in the app: the measured dip at the crossover should match the simulated one. Move the offset until it does.
- **Buy parts for the power you'll play.** **System → Parts** lists every part with what it goes through at your amplifier's power with music, and a rating to buy. A tweeter with no capacitor in line gets a warning.

## What the app simulates for each way

Each way's response at the listening point is made of four things, and it helps to know which of them is exact.

1. **The driver in its box**, from its T/S parameters, exactly as in the single-driver view: the same model that matches WinISD and Hornresp. It's right where the cone moves as one piece, up to about ka = 1 (the cone's circumference equals the wavelength) [5]. A tweeter's box model is a rough guide at best.
2. **The maker's curve above the splice.** With a curve from the datasheet or a measured .frd (the way's **Response** field on its card; a maker's .zip of files works too), the app uses the box model below the splice and the file above it, levelled and phase-joined at the splice. A file measured on a test baffle is taken back to half space first, so the speaker's own baffle isn't counted twice. Without a file, the chart greys out the range above the box model's limit ("no data").
3. **The speaker's baffle.** Each driver gets the diffraction of its own position on the front panel (as in the [baffle step guide](/guides/baffle-step/)), set in **Build → Ways** (**From left**, **From top**).
4. **The network, level, polarity and offset.** The crossover is solved as a circuit with the driver's impedance as its load, so a coil's DC resistance and the driver's rising impedance shape the slope as they do in the real speaker.

The sum is at one listening point, plus faint ±15° and ±30° curves (**Vertical angles**). Its level is your drive, from the **Power** bar above System's charts (the same one as on each way's tab: one amplifier, one voltage for every driver, the woofer's √(P·Re) when you drive in watts). **Charts at** at the front of that bar picks what System's charts show: **Your drive**, or **2.83 V**, as datasheets, XSim and VituixCAD draw them. 2.83 V doesn't change your drive: the drive's controls step aside (**Change** brings them back), and the Xmax warnings still use the drive and name it. Hover the **W** beside the power for the numbers (a click switches it to volts): what your watts are in volts and what 1 W is for your driver (2.83 V only into 8 Ω). How the whole speaker radiates in every direction, with each driver's own beaming and the cabinet, is in System's directivity charts: see [Off-axis and spinorama](#off-axis-and-spinorama).

System shows six charts, as VituixCAD does: Speaker response, Group delay, Power & DI, Filter, Directivity horizontal and Impedance, two a row on a wide screen (**Charts per row**). Each chart's title is a menu: pick another chart for that place (Cone excursion, Directivity vertical and Off-axis curves are there too); picking one already shown swaps the two. The choice is kept in this browser.

The **Filter** chart shows what each driver gets from the amplifier: the way's input filters, network, level and polarity, without the driver's own response (0 dB is the amplifier's input, on a fixed −40 to +10 dB scale). It shows the network's own slope, padding and notch depth; **Targets** draws each way's textbook slope at 0 dB beside it, and **Phase** adds each way's phase, dashed.

## Picking the crossover frequency

The suggestion comes from each way's usable range: the woofer's up to its splice (about ka = 1) or to the end of its loaded curve, the tweeter's from 2.5 times its Fs, where its excursion and distortion are low enough [4]. The crossover goes where the two ranges meet. In the example the woofer has no curve loaded, so its range stops below the tweeter's and the suggestion sits at the tweeter's lower limit: load the woofer's datasheet curve to see how it really behaves there. Type your own frequency to override it.

> **Rule of thumb:** a tweeter crossed lower than about twice its Fs, or with a 1st or 2nd order slope near its Fs, runs out of excursion long before its rated power. The **Excursion** chart shows each way through its network, in % of Xmax.

## The starting point

The presets are the textbook alignments: Butterworth (1st to 4th order), Linkwitz-Riley (2nd and 4th) and Bessel (2nd to 4th), with each Bessel scaled to be 3 dB down at the crossover point [1][2]. The values are sized to each driver's simulated (or loaded) impedance at the crossover frequency, not to its nominal impedance, and 2nd-order presets flip the tweeter's polarity as the textbook asks.

![The two-way through its LR4 starting point: woofer ({{fig:two-way-sum/woofer}}), tweeter ({{fig:two-way-sum/tweeter}}) and the speaker's sum (white), as built and with the tweeter's polarity flipped. The flipped sum dips {{fig:two-way-sum/notchDb}} dB at {{fig:two-way-sum/notchHz}} Hz.](figure:two-way-sum)

A textbook network on real drivers is a starting point, not a design: the drivers' own roll-offs, their impedance and the baffle all add to the filter's slope. Change parts on the **Ways** tab and watch the sum; **Targets** draws the ideal slopes to aim for, and a dip near the crossover (more than 10 dB under the louder way, or 6 dB under the sum either side) gets a notice pointing at polarity or offsets. Building with another filter type keeps the levels you set and sets each way's polarity: the preset's, or the other one where that sums flatter through the crossover. In a three-way the mid gets the high-pass and low-pass as one band-pass network, sized together so its shape is the textbook one, with an L-pad for the level the coils and capacitors add. Two sections sized on their own would load each other and peak near the upper point. The **Baffle step** switch puts its coil on the way whose band holds the step that **Listening** shows.

## Tuning for a goal

With a **Goal** other than **Textbook only**, **Build crossover** makes the textbook network and then changes the coils' and capacitors' values, each way's polarity and the levels until the speaker meets the goal better. It runs in your browser for up to 10 seconds, usually much less; **Stop** keeps the best found so far.

- **Balanced**: even on the listening axis and across the seats, with an easy load.
- **Flattest on axis**: the flattest response at the listening point.
- **Wide sweet spot**: the listening window, the average of nine directions within 10° up and down and 30° to the sides.
- **Even off axis**: a directivity that changes smoothly with frequency.
- **Easy on the amplifier**: no hard spots in the impedance and its phase.

What it keeps to: which parts there are stays the filter type's own, on values you can buy (E24 for capacitors unless **Snap values** has another series, the usual coil sizes), between about half and twice the textbook's. Zobels and a baffle step part stay as they were made. A crossover point you typed holds, a suggested one may move by 15 %; where the drivers' own roll-offs already make the ways cross elsewhere, it goes no further than that. The impedance stays above **Lowest impedance** (3.2 Ω unless you type another) where the drivers allow it: a tune that ends under it goes on as **Tune parts** does (below), which may change the Zobels and the baffle step part too, and the line says so when the limit still isn't met. No goal may make the response, or any one direction in the listening window, clearly worse: if nothing better turns up, the textbook parts stay and the card says so. The levels are the ones **Match levels** gives, with an L-pad unless you switch **L-pad** off: then a cut is a trim, which isn't in the parts.

The line under the button says what changed: "±" is half the distance from the highest to the lowest point, from twice the lowest way's Fs (at least 100 Hz) to 15 kHz, or over the band you typed under **Target**; with a tilt it's measured from the tilted line. One **Undo** takes the whole build back. A setting changed after a tune waits for the next **Build crossover**.

### The parts you already have

**Tune parts** starts from the parts that are there: ones you changed, an imported XSim crossover, or a kit's. It tunes every coil, capacitor and resistor for the **Goal**, a trap's or a Zobel's too, and sets the levels and polarity with them. No value goes under half or over twice what it is now, or outside 0.1–220 µF, 0.05–15 mH and 0.1–100 Ω. It keeps the points where the ways really cross, and changes nothing unless the result is better than what you had. The lock beside a part leaves it as it is, for one you've already bought. An L-pad's resistors have no lock: they follow the levels.

### A target of your own

**Target**, last in the **Crossover** card, is what both buttons aim for. **Tilt** is a slope in dB an octave: blank is flat, −1 falls gently towards the treble. **Judged from** and **Judged to** set the band that counts, at least an octave of it. **Targets** on the Response chart draws the line. The parts only bend the response so far, so a steep tilt may be met in part. **Match levels** puts the ways level again, which takes a tilt out.

To try another crossover without losing the one you have, pick **Save as new variant** in the card's ⋯ menu: the parts are kept under a name (Variant 1, 2, up to four of them) and what you change next goes to the new one. **Variant**, at the top of the card, switches between them. A build or a tune that replaces your parts keeps the old ones too, as **Before tune**. On **Response** and **Impedance**, **Compare** draws one of the others dashed over the crossover in use.

What it can't know: off axis it takes each driver as a flat piston, unless the way has off-axis files, and it trusts the estimated acoustic offsets. So check the offsets (next section) before you tune, and look at the directivity charts and each way's excursion after.

## Checking the offsets with a reverse null

The ways sum correctly only if the app knows where each driver's sound starts: its acoustic centre, usually behind the baffle for a cone and nearly on it for a dome. The app estimates it from the driver's size (**Acoustic offset (estimated)** on each way's card in **System → Ways**), and an error of 10 mm moves the phase at the crossover by about 10° per kHz.

The reverse null measures it [3]:

1. Measure the finished speaker on the listening axis with the tweeter's polarity reversed, and save the response as .frd.
2. In **System → Ways → Listening → Check with a reverse null**, load that file and switch on **Flip the tweeter**. The flip is only in the charts; nothing is saved.
3. Move the tweeter's **Acoustic offset** until the simulated dip sits at the same frequency and depth as the measured one. Then switch the flip off.

A deep, narrow null means the ways are in step at the crossover. A shallow dip like the example's {{fig:two-way-sum/notchDb}} dB means they're not quite: on the box models alone, with estimated offsets, the woofer's sound arrives later than the tweeter's.

## Off-axis and spinorama

A speaker that measures flat on axis can still sound wrong if it narrows suddenly off axis: most of what reaches you in a room comes from the sides, the floor and the ceiling. Four of **System**'s charts show that, from the same per-way sources as the on-axis sum.

- **Power & DI** is the CTA-2034 set (the spinorama) [7]: on axis, listening window, early reflections, sound power and predicted in-room response, with the early-reflections and sound-power directivity index on the right scale. A good speaker's curves run roughly parallel, with a smoothly rising DI. The rear-wall bounce in early reflections averages the whole rear half (±90° to 180°), as VituixCAD does; some published spinoramas use only 180° and ±90°, so their early reflections can differ slightly.
- **Directivity horizontal** and **Directivity vertical** are polar maps: level relative to on axis from −180° to +180°, in 3 dB bands down to −30 dB, with the −6 dB beamwidth at 1, 3 and 10 kHz under the map.
- **Off-axis curves** draws the horizontal curves at 0, 10, 20, 30, 40, 60 and 90°.

Each way's off-axis behaviour comes from the **Response** field on its card → **Off-axis data**:

1. **Simulated:** a piston the size of the cone on this cabinet, with the front edges, the sides and the back included (as VituixCAD's Diffraction tool does). The cabinet's size is its outside width, height and depth on the speaker's **Build**.
2. **Maker's angles:** the maker's off-axis files (for example 0°, 30° and 60°, often in the same .zip as the on-axis curve). Angles between two of them are interpolated in sound pressure; angles outside them come from a piston fitted to the files.
3. **Polar set:** your own measurements every 10°, horizontal and vertical, as several files or a .zip. Plane and angle are read from each name (VituixCAD's `hor 10` / `ver 10`, or a name ending in the angle, as REW and ARTA exports do), and a review lists every file before anything loads. **Missing angles** mirrors the other side for a symmetric driver; **Measured on** says whether the set already includes this speaker's cabinet.

Below the splice the simulated box is used at every angle. Working out every direction takes a few seconds, and only while one of these charts is shown.

How close it is: the cabinet's sound against a boundary-element model of three closed boxes, all round both planes, is within 0.43 dB to 1.2 kHz, and within 1.3 dB above that, behind the box where the level is 8–16 dB down. VituixCAD's Diffraction tool, which has no box depth, is 1–1.7 dB from the same model on one of the boxes, where the app is within 0.24 dB. A maker's angles give the same curves as VituixCAD's polar export of the same files to 0.002 dB. A 2-way with full polar sets (phase included) matches VituixCAD in all 70 directions within 0.15 dB, and its spinorama within 0.02 dB: sound power uses the CTA-2034 weights, as VituixCAD does. One difference is left: VituixCAD hears each driver at its own angle to the listener, where the app uses one direction for all of them, which can move a 2-way's sum about 0.5 dB between 2 and 5 kHz at 2 m.

## Parts and ratings

**System → Ways** draws every way's network as a schematic, first among the charts: click a part to go to its value on the way's card, and the part you're editing is lit up in the drawing. **System → Parts** lists every way's parts, under each way's name, with:

- **Snap values**: Off, or E12, E24 or E48, the values parts are sold in. With a series picked, a value you type and the values **Build crossover**, **Tune parts** and **Match levels** write land on it (coils on the usual coil sizes); a typed one says where it went, with Undo. What was there already stays until you press **Snap all**. An imported crossover keeps its own values.
- **What each part goes through** with your amplifier at its rated power into 8 Ω, playing music (pink noise, as IEC 60268-1 uses for loudspeaker power [6]): a resistor's average power, a capacitor's peak voltage and a coil's peak current, each at its worst frequency.
- **A rating to buy**: twice a resistor's music power, half as much again as a capacitor's peak voltage, and for an iron-core coil its peak current (air-core coils don't saturate). Type the rating of the part you bought and it turns red if it's too small.

> **Common trap:** a tweeter's series capacitor is its only protection from bass. A tweeter wired without one, or with the capacitor shorted while you test, can burn its voice coil in seconds at a level the woofer plays easily.

## Bring an XSim design

An XSim design opens as a speaker here, so you can add the boxes and the build to a crossover you've already made. **Open / Import** takes the `.dxo` file and shows a review before anything changes:

- Each way: its driver's file, bank (drivers in parallel or series), polarity, level and delay, the parts of its network, and whether its .frd and .zma are in the design.
- Files the design names but doesn't contain are listed by name: **Load files…** takes several files or a .zip and matches them by name. A way still without data opens with its parts only.
- **Open as a new speaker** opens it on **System**, with **Charts at 2.83 V**, as XSim draws it; Undo brings your previous design back.

Each way's network is read as a ladder of parts from the amplifier to the driver, with parts across to ground. A design with sub-circuits, a part shared by two ways, a network that isn't a ladder, more than 12 parts in a way or more than 5 ways, or a single driver can't be opened; the review names the part that doesn't fit and nothing is changed. With XSim's Hilbert option on, the app works out the phase from each file and XSim's delay becomes the driver's acoustic offset (at XSim's 344 m/s); with it off, the delay goes into the file's phase.

Imported ways have no driver, only their files: the design is what was measured. Checked on 28 public XSim designs (each network equals a direct solve of the drawn circuit) and on a real 3-way, where the app's sum is within 0.18 dB on average of XSim's own export, and its impedance within 0.31 %.

## One cabinet

Every way with a box is built in the one cabinet, each in a space sized for its own box's Vb. Type the cabinet's width and height on the speaker's **Build → Box**; the depth is worked out so every box gets its volume (or work out the height, or nothing, under **Worked out**). Adding a way to a front too small for its drivers makes the front taller (and wider, if a driver needs it) at once; a front that already carries them stays as you typed it.

- **Three kinds of space.** One way gets the cabinet's **main space**: everything the others leave, so it runs behind and beside their boxes. Every other way gets a **box inside** round its driver, as deep as its volume needs; a box that needs the whole depth becomes a **section** across the cabinet, closed by dividers. The app tries each way as the main space and keeps the one that wastes no air and needs the least depth; each way's **Built as** (under **Build → Ways**) can set it by hand.
- **Which box.** A way with several boxes on the charts puts one in the speaker: pick it on its box card (the one in use says **In the speaker**) or on the way's **Box** row in System. The charts, the crossover and the cabinet follow it.
- **Volumes.** Each way is simulated in its box's Vb. A box too small to build behind its driver is built at the least size it can be, and Checks offers to use that volume so the charts match.
- **Ports and passive radiators** open from their own way's space only: on the front below its driver, else on the back where its space reaches it. A ported subwoofer and a ported woofer can share one cabinet, each with its own port and tuning.
- **One build.** **Build → Ways** has a row per way, top of the front first: where its driver sits and how it's mounted, its passive radiators, and its box. The cut list has every box's and section's panels, the 3D view shows them through see-through walls (**Show the inside**), and the FreeCAD model and PDF follow. Room no box needs (the depth held up by a deep driver or a long port) is closed off below the lowest space.
- **A pair.** **Speakers** on **Build → Box** (1 or 2) counts the cut list, the sheet layout, the assembly list and System's parts list for every speaker you build; sizes, volumes and Checks stay per speaker.
- **Tweeters** with no box of their own sit on the woofer's front too. A dome's cutout isn't worked out from its size: type it from the datasheet.

## Sharing the design

The live link carries every way, its network (the variant in use; a switch in **Share** adds the others) and its loaded files (packed to about 1/96 octave, so a three-way link stays a few thousand characters). **Share** says whether the link fits a Discord message (2,000 characters) or a forum post. When the packing moves the sum by more than 0.5 dB, **Share** says by how much; the project file (**Save & Export → Project file**) keeps the originals. **Save & Export → Crossover tools → Speaker response** writes the system's response and impedance, and each way's response before the crossover, as .frd and .zma for VituixCAD or XSim.

## What it doesn't do (yet)

- **Adding or removing parts**: a tune changes the values of the parts there are. Its target is a straight line, flat or tilted, not a curve you draw.
- **A 2.5-way** (a second woofer rolled off lower): each woofer acts in its share of the box, but their coupling above the ".5" woofer's low-pass isn't modelled.

## Doing it in the app

- Add a way: **Add a way…** on the Speaker bar (on a phone: the switcher in the bottom bar).
- Each way's curve: **System → Ways → <way> → Response** (Simulated, Datasheet or Measured; **Measured on**, **Splice**, **Phase**).
- Crossover: **System → Ways → Crossover → Goal**, **Filter type**, **Crossover point**, **Lowest impedance**, **Build crossover**, **Tune parts**, **Match levels**, **L-pad**, **Target**.
- Positions: **Build → Views** (turn on **Move drivers** and drag) or **Build → Ways** (**From left**, **From top**). Offsets: **System → Ways** → each way's **Acoustic offset**, **Polarity**; **Listening → Listening point → Distance**, **Height on the baffle**, **Vertical angles**.
- Reverse null: **System → Ways → Listening → Check with a reverse null**.
- Off-axis: **System**'s Power & DI, Directivity horizontal and vertical, and Off-axis curves (each chart's title picks it); each way's **Response → Off-axis data**; the cabinet's depth on the speaker's **Build**.
- One cabinet: **Add a way → In the cabinet**; the speaker's **Build → Ways → Built as** and **Build → Box → Worked out**.
- XSim design: **Open / Import** → a `.dxo` file → **Open as a new speaker**.
- Parts: **System → Parts → Snap values**, **Your amplifier**, **Export .csv**.
- Files out: **Save & Export → Crossover tools → Speaker response**.

## Sources

1. S. H. Linkwitz, "Active Crossover Networks for Noncoincident Drivers", Journal of the Audio Engineering Society, vol. 24, no. 1, 1976: the Linkwitz-Riley alignment and why the ways must be in phase at the crossover.
2. S. Linkwitz, [Crossovers](https://www.linkwitzlab.com/crossovers.htm), Linkwitz Lab: Butterworth, Linkwitz-Riley and Bessel slopes compared, and the effect of driver offsets on the summed response.
3. J. D'Appolito, *Testing Loudspeakers*, Audio Amateur Press, 1998: measuring a crossover's acoustic summing, including reversed-polarity measurements.
4. V. Dickason, *The Loudspeaker Design Cookbook*, 7th edition, Audio Amateur Press, 2006: passive crossover design, tweeter crossover limits and component choice.
5. W. Marshall Leach Jr., *Introduction to Electroacoustics and Audio Amplifier Design*, Kendall/Hunt: the piston's radiation and where ka = 1 falls.
6. IEC 60268-1, *Sound system equipment — Part 1: General*: the pink-noise programme simulation signal used for loudspeaker power ratings.
7. ANSI/CTA-2034-A, *Standard Method of Measurement for In-Home Loudspeakers*, Consumer Technology Association, 2015: the spinorama curves (listening window, early reflections, sound power, predicted in-room) and the directivity indices.
