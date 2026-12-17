---
title: "Port chuffing: how big should my port be?"
description: Why ports chuff, the 17 m/s rule, and how to get a port that's quiet and still fits in the box, with a worked 12-inch subwoofer example.
path: guides/port-chuffing
image: chart:port-example/port
art: A ported box in cutaway: air rushing out of the port breaks into swirls at its mouth.
order: 4
group: ported
---

# Port chuffing: how big should my port be?

A ported box that sounds great quietly can start to huff and whistle when you turn it up. That's port chuffing: the air in the port moving too fast. Here's how fast is too fast, why the fix is usually a bigger port, and what to do when a bigger port won't fit.

[[Open the worked example|port-example]]


> **Calculator:** the [port length calculator](/calculators/port-length/) gives a port's length for your box and tuning, then its peak air speed with your driver at its rated power.

## Why ports chuff

Around the box's tuning frequency, most of the bass comes out of the port, and the air in it moves back and forth fast. Past a certain speed the flow stops being smooth: it breaks into turbulence at the port's ends, which you hear as chuffing, and the port starts to lose output (port compression).

The usual rule is to keep the **peak air speed under about 17 m/s**, about 5 % of the speed of sound. That's where the app draws its **chuffing-risk line** on the Port speed chart. Ports with well-rounded (flared) ends tolerate more. The app also gives the speed as a **Mach number** (the peak speed divided by the speed of sound, so 17 m/s is about Mach 0.05) on the port's chips, and the Port speed chart's caption shows what Mach 0.1 is in m/s.

How much port noise you accept is up to you: car SPL builds often run 25–30 m/s at full power. Set your own line in **System → Settings → Limits → Port speed & excursion → Chuffing line**; the chart, the summary, Checks and the [design assistant](/guides/design-assistant/) all use it.

## Area against length

Here's the catch. The air speed depends on the port's **area**: double the area and the air moves half as fast. But the tuning depends on the area **and** the length: for the same box and tuning, a port with twice the area has to be roughly twice as long. So a quiet port is a long port.

## The worked example

A **Dayton Audio RSS315HF-4**, a 12″ subwoofer (Xmax 14.3 mm, 400 W), in Keele's flat alignment: **83.5 L tuned to 23.8 Hz** (the textbook box; the app's QB3 preset, sized as WinISD sizes it, gives 75.6 L at 24.4 Hz). It's driven at **300 W** behind a 24 dB/oct high-pass filter at 20 Hz, which keeps the cone at {{num:subsonic-on/1/x}} mm, within its Xmax. The port options, each cut to length for 23.8 Hz:

| Port | Area | Length | Peak air speed |
|---|---|---|---|
| 7.5 cm round | 44 cm² | {{num:port-sizes/1/len:0}} cm | {{num:port-sizes/1/port}} m/s: far too fast |
| 10 cm round | 79 cm² | {{num:port-sizes/2/len:0}} cm | {{num:port-sizes/2/port}} m/s: chuffs |
| 12.5 cm round | 123 cm² | {{num:port-sizes/3/len:0}} cm | {{num:port-sizes/3/port}} m/s: borderline |
| 15 cm round | 177 cm² | {{num:port-sizes/4/len:0}} cm | {{num:port-sizes/4/port}} m/s: quiet |
| 5 × 30 cm slot | 150 cm² | {{num:port-sizes/5/len:0}} cm | {{num:port-sizes/5/port}} m/s: quiet |
| 10 cm round, flared ends (2.5 cm) | 79 cm² | {{num:port-sizes/6/len:0}} cm | {{num:port-sizes/6/port}} m/s at the flared ends |

The box is about 44 cm deep inside. The 10 cm port nearly fits, but chuffs; the quiet ones are two to three times longer than the box is deep.

![Port air speed at 300 W: the 10 cm port ({{color:port-example/1}}) is well over the 17 m/s line; the slot ({{color:port-example/2}}) and the flared port ({{color:port-example/3}}) stay under it.](chart:port-example/port)

## What to do when the right port won't fit

**Use a slot port.** A slot along one wall of the box uses that wall as one of its sides, and it can run along the wall and turn the corner (an L shape) to get the length. A 5 × 30 cm slot is as quiet as a 15 cm tube here, and much easier to fit. In the app, set the port's shape to a slot. A slot along the walls tends to tune a little lower than calculated, and its sharp edges are noisier than a flared tube's: see [round port vs slot port](/guides/round-vs-slot-port/).

**Flare the ends.** Rounding the port's ends (with a radius of a few centimetres) slows the air where the noise starts, which helps a lot: the app shows the speed at the flared ends, {{num:port-sizes/6/port}} m/s here, though the middle of the 10 cm port is still at {{num:port-sizes/2/port}} m/s. Peak port marks it "at the flares", and the Port section shows the throat speed beside it, the number WinISD gives. Checks and the Design assistant also hold the throat to twice the chuffing line: a narrow throat still roars and compresses, however big its flares. Flared ports are the best answer when you're only a little over. In the app, set the port's **Flare r** (about a quarter of the diameter is a good start). A bigger port that's too long for the box can be bent once: set **Bend** to One elbow, and Build works out the two legs (the tuning doesn't change).

The [design assistant](/guides/design-assistant/) works through the same choices for you: for each ported result it tries a plain tube, then a flared tube, then a slot along a wall, each the largest that fits straight, and keeps the first under your chuffing line.

**Use a longer cabinet.** A tall Sonotube has a long straight run inside for a long port; [shaped cabinets](/guides/shaped-cabinets/) builds this sub as a box, a tube, a sphere and a tapered box, and shows how much port each one fits.

**Bend the port.** A round port can have an elbow or two. The air speed and tuning barely change with gentle bends; keep the open end at least one port diameter away from the walls.

**Make the box bigger or tune it higher.** A bigger box needs a shorter port for the same area and tuning, and so does a higher tuning (at the cost of less deep bass). Try it in the example: change the volume, and the app recuts the port to keep the tuning.

**Accept a little less power.** The air speed rises with the drive level, so halving the power (−3 dB) cuts the peak speed by about 30 %. Sometimes the honest answer is that the box is too small for that power.

## Long ports have their own resonance

A long port is also a pipe, with its own resonance at about the speed of sound divided by twice its length: around **200 Hz** for the {{num:port-sizes/5/len:0}} cm slot. For a subwoofer crossed over at 80 Hz, that's harmless. For a ported speaker that plays higher, it can show up as a peak in the midrange. Set **System → Settings → Simulation → Ports → Pipe** to see a port's pipe resonances on the charts.

## Checklist

1. Keep the peak port speed under about 17 m/s at your real power (the red line on the Port speed chart), or the line you've set in **System → Settings → Limits → Port speed & excursion**.
2. Make the port bigger before anything else, then type the tuning back in **Fb** to recut it.
3. If it won't fit, use a slot along a wall, bend it, or flare its ends.
4. Check a long port's pipe resonance if the speaker plays above about 100 Hz.
5. If nothing fits, make the box bigger, tune it higher, or play it a little quieter.

[[Open the worked example|port-example]]

Try it: the [ported box calculator](/calculators/ported-box/) sizes a QB3, C4 or BB4 box for your driver, picks a port that fits and shows its air speed at your power.

> **Port compression:** at high air speeds a port also loses output. **System → Settings → Simulation → Ports → Port compression** estimates that loss at your power level, so you can see what a fast port costs you as well as how it sounds.
