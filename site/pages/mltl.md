---
title: "Mass-loaded transmission lines (MLTL): tuning a tall ported tower"
short_title: "Mass-loaded transmission lines (MLTL)"
description: Why a tall, slim ported box behaves as a mass-loaded line, and how to set its port, driver position and stuffing, with a worked 8-inch example you can open and change.
path: guides/mltl
image: chart:mltl-example/response
art: A tall tower with a driver near the top and a port near the floor, with the standing wave along its length.
order: 18
group: lines
---

# Mass-loaded transmission lines (MLTL): tuning a tall ported tower

A mass-loaded transmission line (MLTL) is a tall, straight box with the driver near the top and a port near the bottom. It looks like a ported tower, and it's tuned like one, but the air inside doesn't act like a ported box's. This guide shows what changes, and how to set the port, the driver position and the stuffing so the line helps instead of hurting.

[[Open the worked example|mltl-example]]

## A ported box that's long enough to be a line

A ported-box calculator such as WinISD treats the air in the box as one spring and the air in the port as one mass. That holds while the box is small next to the wavelengths involved. Stretch the same volume into a tall, slim column and the air inside starts to behave as a pipe: standing waves form along it, and they shape both the tuning and the response. Martin King's quarter-wave models made this visible, and he describes the MLTL as a line whose quarter-wave standing waves act as the spring for the mass of air in the port [1][5]. George Augspurger reached the same picture with an electrical model of damped pipes, and the two agree closely [3][4].

So "MLTL" isn't an exotic box. Any ported tower whose height is several times its width is one, whether you call it that or not, and a ported-box calculator will get parts of it wrong.

> Want the basics of lines first? The [transmission line guide](/guides/transmission-line/) covers the main types and compares an MLTL with a classic and an offset line.

## The worked example

The **Dayton Audio DSA215-8** 8″ woofer (Fs 35 Hz, Qts 0.33, Xmax 5.5 mm) at **25 W** behind a **28 Hz high-pass filter**, in the MLTL the app's **Compare types** makes for it: **24.2 L** as a line **86 cm** long and **16.8 × 16.8 cm** inside, the driver 22 cm from the closed end, the first two thirds stuffed at 12 kg/m³, and a **7.3 cm** port at the far end, tuned to **40 Hz**. Next to it, the same volume and port as a plain ported box, and the same line with no stuffing:

| | Ported box (simple model) | MLTL, empty | MLTL, as the app makes it |
|---|---|---|---|
| Port length | 27.2 cm | 19.1 cm | 19.1 cm |
| Tuning | 39.8 Hz | 43.3 Hz | 40.0 Hz |
| F3 | 43.3 Hz | 40.8 Hz | **44.7 Hz** |
| Ripple above F3 | 1.0 dB | **15.8 dB** | **0.6 dB** |
| Peak cone excursion | 4.9 mm | 5.2 mm | 3.8 mm |
| Peak port air speed | 10.5 m/s | 14.2 m/s | 8.9 m/s |

*Ripple is the peak-to-peak variation of the response from 1.5 × F3 to 400 Hz, as the app's **Find best line** measures it.*

Two things a ported-box calculator misses:

- **The port is shorter for the same tuning.** In the line, 19.1 cm tunes to 40 Hz; the ported-box formula asks for 27.2 cm. Built with the longer port, this tower tunes to **35.6 Hz** instead of 40.
- **The empty line rings.** Its response has a peak and a deep notch near **210 Hz**, close to where the 86 cm column is half a wavelength long (about 200 Hz). The simple model shows none of it, and in the real box you'd hear it as a coloured upper bass.

With its first two thirds stuffed, the ripple drops to 0.6 dB, smoother than the simple model's box, for an F3 of 44.7 Hz, 4 Hz higher than the empty line's. Step 3 shows how to trade some of that smoothness back for bass.

## Step 1: the port sets the tuning

As in a ported box, a wider port needs a longer tube for the same tuning, and moves less air per square centimetre. Retuned to 40 Hz each time:

| Port | Length for 40 Hz | Peak air speed | F3 | Ripple |
|---|---|---|---|---|
| 5 cm | 8.4 cm | 18.8 m/s | 44.9 Hz | 0.4 dB |
| 6 cm | 12.5 cm | 13.1 m/s | 44.9 Hz | 0.5 dB |
| 7.3 cm | 19.1 cm | 8.9 m/s | 44.7 Hz | 0.6 dB |
| 9 cm | 29.6 cm | 6.0 m/s | 44.3 Hz | 1.2 dB |
| 10 cm | 36.7 cm | 4.9 m/s | 44.0 Hz | 1.7 dB |

The 5 cm port chuffs (the usual limit is about 17 m/s; see the [port guide](/guides/port-chuffing/)). The wide ones are quiet but long, and the ripple grows. In between, 7.3 cm is quiet at 25 W and keeps the line smooth. That's the MLTL preset's choice: it starts with a port a fifth of the cone's area, and widens it only if the air speed passes 15 m/s at your power.

In the app, type the tuning you want in **Fb** and press Enter: the app finds the port length from the line model, not the ported-box formula.

## Step 2: where the driver goes

The driver's position along the line decides which standing waves it drives. Moving it along this line, with everything else the same:

| Driver from the closed end | F3 | Ripple | Peak cone excursion |
|---|---|---|---|
| 0 (at the end) | 44.8 Hz | 2.5 dB | 3.4 mm |
| 10 % (9 cm) | 44.6 Hz | 1.9 dB | 3.5 mm |
| 20 % (17 cm) | 44.6 Hz | 0.5 dB | 3.7 mm |
| 25 % (22 cm) | 44.7 Hz | 0.6 dB | 3.8 mm |
| 33 % (29 cm) | 45.0 Hz | 1.2 dB | 3.9 mm |
| 50 % (43 cm) | 46.5 Hz | 2.0 dB | 4.4 mm |

At the closed end the driver excites the line's resonances fully; a fifth to a quarter of the way along, most of the ripple is gone. Further down it comes back, and the F3 and the excursion climb. In a tower the driver usually sits near ear height with the tweeter above it, so 20–35 % from the top suits the cabinet too. **Find best line** in the line's card tries the positions and the stuffing together.

## Step 3: how much of the line to stuff

Stuffing (polyester fibre, wool) soaks up the standing waves, but it also damps the port's air, which is what makes the bass. Where it goes matters as much as how much. The same line, stuffed from the closed end and its port retuned to 40 Hz each time:

| Stuffing | Behind the driver only (22 cm): F3 | Ripple | First two thirds: F3 | Ripple | The whole line: F3 | Ripple |
|---|---|---|---|---|---|---|
| None | 39.6 Hz | 16.3 dB | 39.6 Hz | 16.3 dB | 39.6 Hz | 16.3 dB |
| 4 kg/m³ | 40.1 Hz | 5.6 dB | 41.9 Hz | 1.7 dB | 44.7 Hz | 1.6 dB |
| 8 kg/m³ | 40.2 Hz | 3.7 dB | 43.4 Hz | 1.0 dB | 49.0 Hz | 1.0 dB |
| 12 kg/m³ | 40.1 Hz | 2.8 dB | **44.7 Hz** | **0.6 dB** | 55.6 Hz | 1.3 dB |

The app's preset is the smoothest of these: the first two thirds at **12 kg/m³**. Stuffing only behind the driver keeps 4 to 5 Hz more bass, with 3 to 6 dB of ripple. Filling the whole line gains nothing over two thirds, and the F3 ends up 5 to 16 Hz above the empty line's: the port can no longer do its job, and the box turns into a leaky, heavily damped one. So start from the preset, take stuffing out from the port end if you want deeper bass, and always leave the port's end open. Why fibre slows sound and makes air act springier is in the [box stuffing guide](/guides/box-stuffing/).

## Step 4: check the excursion and the port

Below its tuning an MLTL lets go of the cone like any ported box, so check the **Cone excursion** chart at your real power with a high-pass filter in place: here 3.8 mm against the 5.5 mm Xmax at 25 W behind 28 Hz. Then check the **Port speed** chart against the chuffing line, and open **Pressure and air speed inside** in the line's card to see the standing waves along the line at any frequency.

## Checklist

1. Add a **Transmission line** design, press **Compare types**, and pick the **MLTL** (or choose it from **Preset**).
2. Type the tuning in **Fb**, and widen the port if the air speed is over the chuffing line.
3. Put the driver 20–35 % of the way along the line, or let **Find best line** choose.
4. Stuff the first two thirds for the smoothest response, or only behind the driver for deeper bass; leave the port's end open.
5. Check the excursion and the port speed at your real power, with a high-pass filter.
6. Fold it if you need to (an MLTL is usually built straight), and print the cut list from **Build → Cut list → Export**.

[[Open the worked example|mltl-example]]

## Sources

1. Martin J. King, [Quarter Wavelength Loudspeaker Design](http://www.quarter-wave.com/): models, alignment tables and test-line measurements for transmission lines, TQWTs and mass-loaded lines.
2. Bjørn Johannesen, [Pearls from Martin J. King quarter wave design](https://t-linespeakers.org/design/MJK-for-dummies/index.html), t-linespeakers.org, 2005 (reviewed by King): tuning by length and geometry, driver Qts, and mass-loading a line with a port.
3. G. L. Augspurger, "Loudspeakers on Damped Pipes", 2000. [AES E-Library](https://aes.org/publications/elibrary-page/?id=12064); expanded in his three-part "Transmission Lines Updated", *Speaker Builder*, 2000.
4. [Read Me First](https://t-linespeakers.org/readme1st.html), t-linespeakers.org: Augspurger's electrical model and King's model of quarter-wave lines in close agreement, and most projects designed with King's software being mass-loaded.
5. Martin J. King, [forum post on the Salk SongTower review](https://forums.audioholics.com/forums/goto/post?id=455258), Audioholics: an ML TL uses quarter-wave standing waves as the spring for the mass of air in the port.
