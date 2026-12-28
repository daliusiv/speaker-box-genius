---
title: How to design a passive radiator box
description: Box size, tuning, added mass and excursion, step by step, with a worked example you can open and change in your browser.
path: guides/passive-radiator-box
image: chart:pr-example/response
art: A box in cutaway with a driver and a passive radiator on its front, both moving, joined by the spring of the air inside.
order: 2
group: ported
---

# How to design a passive radiator box

A passive radiator gives you the bass extension of a ported box without the port: no chuffing, no long tube to fit inside a small box. Here's how to size one, step by step, with a real driver.

[[Open the worked example|pr-example]]

## What a passive radiator does

A passive radiator (PR) is a speaker cone without a magnet or voice coil. Inside a sealed box, the air pushed by the woofer moves the PR, and the PR's mass bouncing on the springiness of the air in the box forms a resonance, just as the air in a port does. Tune that resonance (Fb) low and the box gives extra bass around it, like a ported box.

**Why use one instead of a port?**

- **No port noise.** A small port at high power makes air rush and "chuff". A PR has no moving air jet.
- **Small boxes.** A port tuned low in a small box can be longer than the box is deep. A PR only needs space on one face.
- **No midrange leaking out** of a port opening, and no port resonances.

**What it costs:**

- **A notch below the tuning.** At the PR's own resonance the woofer and PR cancel, so the response falls faster below Fb than a ported box's (and the excursion rises sharply below the notch, so use a high-pass filter).
- **More cone area to move.** The PR has to move a lot of air: as a rule it needs **about twice the woofer's displacement** (Sd × Xmax).
- **Price and size.** A good PR costs about as much as the woofer, and is often bigger.

## The worked example

The rest of this guide uses a **Dayton Audio DSA215-8**, an 8″ woofer (Fs 35 Hz, Qts 0.33, Vas 37.4 L, Xmax 5.5 mm), at **35 W** with a **30 Hz high-pass filter**. All the numbers below come from Speaker Box Genius; open the example to see the charts and change anything.

## Step 1: choose the box size and tuning

Start as if you were designing a ported box. A flat alignment is a good first try: for this driver, **QB3** gives **18.0 L tuned to 41.7 Hz** (the box WinISD's wizard gives too).

In the app, choose **QB3** from the passive radiator design's **Preset** list: it sets the box volume, the target tuning and the added mass for your driver and PR in one go. You can go bigger for deeper bass or smaller to save space; the charts show what you trade.

## Step 2: pick a passive radiator that can keep up

> **No driver yet?** The [design assistant](/guides/design-assistant/) tries the database's drivers in passive radiator boxes, with the same finder, and ranks them against sealed and ported boxes.

The PR has to move more air than the woofer, because near Fb most of the sound comes from the PR. Compare displacements, Sd × Xmax:

| | Sd | Xmax | Displacement |
|---|---|---|---|
| DSA215-8 woofer | 211 cm² | 5.5 mm | 116 cm³ |
| DS215-PR (one) | 211 cm² | 11 mm | 232 cm³ |

One DS215-PR has twice the woofer's displacement, which is about right. If a PR falls short, use two of them, or a bigger one if it fits on a face of the box.

Rather than checking every PR by hand, press the ✦ button beside the PR picker (**Find a PR for this driver**) in the passive radiator design. It tries every PR in the database (and, if you tick the box, woofers used as PRs) in groups of 1, 2 or 4, tunes each one to your target, and ranks them by bass extension and spare travel. For this box, three of the top results:

| PRs | Added mass | F3 | Travel used when the woofer reaches its Xmax |
|---|---|---|---|
| 1 × Dayton DSA270-PR (10″) | 79 g | 50.7 Hz | 47 % |
| 1 × Dayton DS215-PR (8″) | 4 g | 52.5 Hz | 74 % |
| 2 × SB Acoustics SB20PFC-00 (8″) | 48 g each | 50.4 Hz | 39 % |

The bigger the PR (or the more of them), the more travel it has to spare and the deeper the box goes, but the dearer it gets and the more room it takes on the box. The rest of this guide uses the single DS215-PR: the cheapest and smallest option that still keeps up.

Once the design has a PR from the database, the finder can also order the list by how alike each is to the one you use (**Order → Closest to …**: total cone area, travel, moving mass and Vas), with the one in use first, so you can see which others would do the same job if yours is out of stock. Driver pages list the next three PRs that work in their suggested PR box under it, each a link that opens the app with that PR in place.

## Step 3: tune it with added mass

> **Calculator:** the [passive radiator calculator](/calculators/passive-radiator/) gives the added mass for any box, tuning and PR from the database, then checks whether the PRs keep up with your driver.

A PR's tuning depends on its moving mass and the box volume. Out of the box, one DS215-PR in 18 L tunes to about 42.8 Hz. **Adding mass** to the cone lowers the tuning: just **4 g** brings it down to the 41.7 Hz target (in a smaller box, or for a lower tuning, it takes a lot more). Most PRs come with a threaded bolt for adding washers.

Keep the added mass reasonable. Past about **1.5 times the PR's own moving mass**, the cone can sag and rock, and the finder flags it; past three times, it's ruled out. If the tuning needs more mass than that, use a PR with a heavier cone, or two PRs (two PRs in the same box need more mass each, because the box air is shared).

The app does the sums: type the target in **Fb** and press Enter (the added mass is set for it), or use **Find best tuning…** in the box card's ⋯ menu for the added mass that gives the flattest response, the deepest bass or the smallest box.

![The worked example: the PR box ({{color:pr-example/2}}) next to a ported box of the same size ({{color:pr-example/1}}), both behind the 30 Hz high-pass filter. The PR box rolls off a little higher.](chart:pr-example/response)

## Step 4: check the excursion at your real power

This is where PR designs fail. Look at **both** excursion charts at the power you'll actually use:

- **Cone excursion** against the woofer's Xmax (5.5 mm).
- **PR excursion** against the PR's Xmax (11 mm).

At 35 W with the 30 Hz high-pass filter, the woofer peaks at **{{num:pr-example/2/x}} mm** and the PR at **{{num:pr-example/2/prx}} mm**. Both are within their limits.

The PR chart also shades a band from **75 % of the PR's Xmax** up to it (8.25 mm here). A PR's suspension stiffens as it nears its limit, so its travel stops growing in step with the woofer's and its distortion rises; staying under the band leaves that headroom. 75 % is a rule of thumb, not a datasheet figure: change it, or turn it off, with **PR caution** in **System → Settings → Limits → Port speed & excursion**. This design's 7.9 mm is 72 %, under the band.

![PR excursion at 35 W with the 30 Hz high-pass filter: {{num:pr-example/2/prx}} mm at most, against an Xmax of 11 mm (the red line).](chart:pr-example/pr)

Without the high-pass filter, the same 35 W pushes the woofer to 12 mm (more than twice its Xmax) down at 15 Hz, where the PR no longer holds it back. A PR box almost always needs a high-pass filter (a "subsonic" filter) just below the tuning.

The **Max SPL** chart puts it together: the loudest the box can play at each frequency, and whether the woofer, the PR or the amplifier's power is the limit there. Switch it to **Volts** or **Amps** to see what the amplifier must deliver to get there.

The cone excursion chart's unit menu (**mm**, **%**, **cm³**, **m/s**, **g**, **N**; both excursion charts follow it) shows the same motion as a share of each one's Xmax (**%**, so the woofer and the PR read on one scale), as the air each moves (**cm³**, Sd × excursion), or as velocity, acceleration or **force**: moving mass × acceleration, the push each cone or PR puts into the box (with the PR's added mass). **System → Settings → Limits → Port speed & excursion → Excursion** shows it as the peak one way (the default, as datasheets give Xmax), peak-to-peak or RMS. The PR's force peaks near the tuning, where it moves most: mount PRs on a stiff panel, or two facing opposite ways so their pushes cancel. The red marking and the dashed Xmax curve still show excursion, so the limits read the same in every unit.

## Step 5: compare it with a port

It's worth putting a ported box of the same size next to the PR box, because the result often surprises people: **the port goes a little deeper** (F3 {{num:pr-example/1/f3}} Hz against the PR box's {{num:pr-example/2/f3}} Hz). The catch is the port itself:

| Port diameter (plain tube) | Length for 41.7 Hz | Peak air speed at 35 W |
|---|---|---|
| 5 cm | 15 cm | 21.5 m/s: chuffs (over 17 m/s) |
| 6 cm | 23 cm | 14.9 m/s |
| 7 cm | 32 cm | 11.0 m/s |

An 18 L box is only about 26 cm deep. The 7 cm port doesn't fit without bending it round; the 6 cm port just squeezes in, leaving 3 cm behind its inner end where a port diameter is the usual advice; and the 5 cm port that fits easily chuffs. That's where the passive radiator earns its place: in a small box, at real power, it does the port's job without the noise. In the example, the ported box uses the 5 cm port; try 6 or 7 cm and watch the port speed fall and its length grow.

## Where to put the PRs

Beside the driver is the usual place, and the simplest to build. Big PRs often don't fit there: a 15" driver and two 15" PRs need a front over a metre tall. Build then puts them on the back, or, when the back is too small as well, one on each side. Two PRs facing each other on the sides also cancel each other's push on the box, so it moves less. To choose for yourself, open Build › Ways › Woofer and set each group's **Wall** (front, back, one side, both sides, the top or the bottom) and, if you like, its centre, or drag it in the Front, Back or Side view with Move drivers and ports on. A box you're only comparing picks **Beside driver**, **On the back** or **Both sides** under **Position**. The cut list says where each cutout goes. The simulation hears them from where Build cuts them: from the back, the sound goes round the cabinet to reach you, and the Ways row says how much farther that is.

Building something small that runs on batteries? [How to design a battery Bluetooth speaker with passive radiators](/guides/battery-bluetooth-speaker/) does the same steps with a 2.5″ driver in 1 L.

## Checklist

1. Start from a flat alignment (QB3) for your driver's box size and tuning.
2. Pick PRs with about twice the woofer's displacement (Sd × Xmax), that fit on the front, the back or the sides.
3. Tune with added mass, keeping it under about 1.5 times the PR's moving mass.
4. Check the cone and PR excursion at your real power, with a high-pass filter.
5. Compare with a ported box of the same size before you buy the PRs.

[[Open the worked example|pr-example]]

> All the numbers on this page are simulations, small-signal, in half space. Real drivers vary from their datasheets by 10–20 %, so measure your driver if you can: the app can fit its T/S parameters from an impedance sweep.
