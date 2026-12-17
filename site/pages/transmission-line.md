---
title: How to design a transmission line speaker
description: Line types, length and tuning, stuffing and folding, with a worked example that compares a classic TL, an offset TL and a mass-loaded line in your browser.
path: guides/transmission-line
image: chart:tl-example/response
art: A box in cutaway with a folded line inside, and the path the air takes from the driver to the mouth.
order: 3
group: lines
---

# How to design a transmission line speaker

A transmission line puts the back of the woofer at one end of a long, folded duct and lets the bass come out of the other. Done well, it gives deep, controlled bass from a modest driver. Here's how to choose a line type, set its length and stuffing, and check it before you cut any wood.

[[Open the worked example|tl-example]]

## How a transmission line works

The sound from the back of the cone travels down the line and comes out of the mouth. Near the line's quarter-wave resonance, that sound arrives back in step with the front of the cone and adds to it, so the bass is reinforced, and the air in the line loads the cone, so it moves less there. Higher up, the line's other resonances would add peaks and dips, so the line is partly filled with stuffing (wool, polyester fibre) to soak them up.

So a line is a balance between three things: **its length** (which sets the tuning), **its shape** (how its area changes along the way), and **its stuffing** (which smooths the response but costs some bass).

> **Looking for a driver for a line?** Choose **Tower / floor-stander** in the [design assistant](/guides/design-assistant/): it tries mass-loaded and classic lines for the best drivers, narrowed to your volume, and opens the one you pick as a line design.

## The main types

| Type | What it is | Good for |
|---|---|---|
| Classic TL | Driver near the closed end, the line narrowing towards the mouth, lightly stuffed for about two thirds | Compact lines |
| TQWT (Voigt pipe) | A narrow closed end opening out to a wide mouth, driver about a quarter along, lightly stuffed | Full-range drivers in tall, slim cabinets |
| Offset TL | A straight line with the driver some way along it instead of at the closed end, lightly stuffed for about two thirds | Deep bass with fewer ripples than a plain straight line |
| MLTL | A straight line with a port at the mouth, tuned like a ported box, well stuffed for about two thirds | The smallest, smoothest line |
| Tapped horn | The front of the driver feeds the line further along (an expanding horn) | Big, efficient subwoofers |
| Front horn | The driver at the throat of a horn | Efficiency in a narrow band |

The app has a starting point for each of these but the tapped horn: add a **Transmission line** design on the Boxes tab and choose one from **Preset**, or press **Compare types** to see them all for your driver. The tapped horn's preset gave poor, very large designs, so it's off while it's reworked; set one up by hand (**Type**: tapped horn) or import it from Hornresp.

## The worked example

The example uses a **Dayton Audio DSA215-8**, an 8″ woofer (Fs 35 Hz, Qts 0.33, Xmax 5.5 mm), at **25 W** behind a **28 Hz high-pass filter**. It's the same driver Speaker Box Genius was checked against Hornresp with. **Compare types** made and tuned each line; three of them:

| | Classic TL | Offset TL | MLTL |
|---|---|---|---|
| Line length | {{num:tl-example/1/linelen}} cm | {{num:tl-example/2/linelen}} cm | {{num:tl-example/3/linelen}} cm |
| Volume | {{num:tl-example/1/vol}} L | {{num:tl-example/2/vol}} L | {{num:tl-example/3/vol}} L |
| Tuning | {{num:tl-example/1/fb}} Hz | {{num:tl-example/2/fb}} Hz | {{num:tl-example/3/fb}} Hz |
| F3 | {{num:tl-example/1/f3}} Hz | {{num:tl-example/2/f3}} Hz | {{num:tl-example/3/f3}} Hz |
| Ripple above F3 | {{num:tl-example/1/ripple}} dB | {{num:tl-example/2/ripple}} dB | {{num:tl-example/3/ripple}} dB |
| Peak cone excursion | {{num:tl-example/1/x}} mm | {{num:tl-example/2/x}} mm | {{num:tl-example/3/x}} mm |

![The three lines: the offset TL ({{color:tl-example/2}}) goes deepest, the MLTL ({{color:tl-example/3}}) is the smoothest, and the classic TL ({{color:tl-example/1}}) sits between them in size, with the MLTL's bass but more ripple.](chart:tl-example/response)

The offset TL goes deepest but is the biggest box. The MLTL is the smallest, not much over half the classic TL's volume, and by far the smoothest: its port does the low-frequency work, so the line can be stuffed well to keep it quiet. Its F3 is within 1 Hz of the classic TL's. The [MLTL guide](/guides/mltl/) takes this one further: its port, driver position and stuffing, and why a ported-box calculator gets a tall tower wrong. The two open lines are stuffed lightly, because stuffing costs them bass (step 2).

## Step 1: length sets the tuning

A line resonates first where it's a quarter of a wavelength long. For this driver's Fs of 35 Hz, that's about **245 cm**. Real lines are shorter than that: a narrowing line and stuffing both lower the tuning, so the classic TL above tunes to {{num:tl-example/1/fb}} Hz in **{{num:tl-example/1/linelen}} cm**.

There's no need to work this out by hand. Type the tuning you want in **Fb** and press Enter (an MLTL sizes its port instead): the app scales the line, the driver position and the stuffed section until the simulation tunes where you asked.

## Step 2: stuffing smooths the response

The stuffing's job is to damp the line's higher resonances without killing the fundamental. For the offset TL in the example, with its first two thirds stuffed:

| Stuffing | F3 (no filter) | Ripple above F3 |
|---|---|---|
| None | {{num:tl-stuff-0/1/f3line}} Hz | {{num:tl-stuff-0/1/ripple}} dB |
| 2 kg/m³ | {{num:tl-stuff-2/1/f3line}} Hz | {{num:tl-stuff-2/1/ripple}} dB |
| 4 kg/m³ (the preset) | {{num:tl-example/2/f3line}} Hz | {{num:tl-example/2/ripple}} dB |
| 8 kg/m³ | {{num:tl-stuff-8/1/f3line}} Hz | {{num:tl-stuff-8/1/ripple}} dB |

An empty line is a mess of peaks and dips. A little stuffing does most of the work; more keeps smoothing it, but costs bass. In the app, stuffing is set per section, in kg/m³ (light polyester fibre is around 4–8 kg/m³). Why fibre slows sound and makes air act springier is explained in the [box stuffing guide](/guides/box-stuffing/). **Find best line** searches the driver position and the stuffing for the smoothest response or the deepest bass, then retunes the length.

## Step 3: look inside the line

Two views help you understand what a line is doing:

- **Cone + mouth** (the button on the response chart) splits the response into the sound from the front of the cone and from the mouth. You'll see the mouth take over around the tuning, and where the two cancel.
- **Pressure and air speed inside**, in the design's card: how the pressure and the moving air are spread along the line at any frequency you pick. Stuffing absorbs where the air moves. At the fundamental, the air barely moves near the closed end, so stuffing there damps the higher resonances while costing little bass. That's why lines are usually stuffed from the closed end and left open towards the mouth.

The **Line load (Za)** chart shows the line's acoustic impedance as Hornresp does, for checking against it.

## Step 4: check the excursion and the mouth

Below its tuning a line stops holding the cone back, much like a ported box, so check the cone excursion at your real power with a high-pass filter in place. In the example, all three lines stay under the 5.5 mm Xmax at 25 W behind the 28 Hz filter.

For a mass-loaded line, the port has the same air-speed limit as any port (about 17 m/s before it chuffs). The MLTL preset sizes its port for your power: here, {{num:tl-example/3/portd}} cm across.

## Step 5: fold it and build it

A 2 m line has to be folded to fit in a cabinet. Under **Fold it into a box**, set the line's inside width and the number of folds, and the app draws the side view: the runs, the dividers, the driver and the mouth. The **Build** tab turns it into a cut list, panel by panel. Remember that the panels and dividers take up room: the volume and the length are measured along the inside of the line.

## Checklist

1. Press **Compare types** to see which line type suits your driver and space.
2. Type the tuning in **Fb** (an MLTL sizes its port instead).
3. Stuff the line until the ripple is under control; use **Find best line** to fine-tune.
4. Check the cone excursion (and an MLTL's port speed) at your real power, with a high-pass filter.
5. Fold it, check the side view, and print the cut list (**Build → Cut list → Export**).

[[Open the worked example|tl-example]]

> The line model is one-dimensional, like Hornresp's and Akabak's, and it's checked against Hornresp for straight, tapered and offset lines, TQWTs, MLTLs, tapped horns and front horns, with three different drivers: SPL within about 0.05 dB, impedance 0.2 %, cone excursion 0.3 %, and the port's air speed. See [A free online Hornresp alternative](/hornresp-alternative/) for the comparison.
