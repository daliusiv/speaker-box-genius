---
title: "How to design a battery Bluetooth speaker with passive radiators"
short_title: "Design a battery speaker with passive radiators"
description: What your battery and amp board really deliver, which passive radiator to buy, how much mass to add and how much bass boost fits, with a 1 litre, 2.5-inch worked example.
path: guides/battery-bluetooth-speaker
image: chart:battery-example/response
art: A small portable speaker with a carrying handle, a small driver and a larger passive radiator on its front, and two battery cells inside its base.
order: 43
group: ported
---

# How to design a battery Bluetooth speaker with passive radiators

The amp board says 2 × 50 W. The battery says otherwise: on two lithium cells that same chip gives a 4 Ω driver about 7 W before it clips, and less as the pack drains. Design for the number on the board and you'll buy the wrong radiator, tune it too low and wonder where the bass went. So let's start at the battery and work outwards, with a 2.5″ driver in one litre.

[[Compare four 1 L boxes|battery-example]]

[[Full pack|battery-full]] [[Nearly empty|battery-empty]] [[Three cells|battery-3s]]

## The short answer

- **Your volume limit is the battery's voltage.** Two cells give about {{fig:battery-volts/full}} V of clean output when full and {{fig:battery-volts/empty}} V near empty. That's {{fig:battery-volts/sag}} dB quieter at the end of the day.
- **A small box with a radiator beats the same box without one.** In 1 L, F3 goes from {{num:battery-example/1/f3:0}} Hz sealed to {{num:battery-example/4/f3:0}} Hz.
- **Buy the bigger radiator.** One 3.5″ gets to {{num:battery-example/4/f3:0}} Hz where one 2.5″, tuned the same, stops at {{num:battery-example/2/f3:0}} Hz.
- **Go easy on the added mass.** Here 4 g is right. Bolting on both of the supplied disks (14.6 g) costs {{diff:battery-mass-4/1/battery-mass-15/1/max@80}} dB at 80 Hz.
- **A 24 dB/oct high-pass just below the tuning isn't optional.** Without it the cone goes to {{num:battery-nofilter/1/x}} mm. It has 3.5 mm.
- **At full volume there's no room for bass boost.** Turn down 6 dB and up to {{fig:battery-volts/full80h:0}} dB fits at 80 Hz, or {{fig:battery-volts/empty80h}} dB when the pack is nearly flat.

## The parts on the bench

- **Driver:** Dayton Audio **ND65-4**, a 2.5″ full-range. Re 3.5 Ω, Fs 89.5 Hz, Xmax 3.5 mm, 15 W [1].
- **Radiator:** Dayton Audio **ND90-PR**, 3.5″, with 9 mm of travel each way [2]. We'll also try its little brother, the 2.5″ **ND65-PR**, which has 5 mm [3].
- **Box:** 1 L net, tuned to {{num:battery-full/1/fb:0}} Hz, with a 60 Hz, 24 dB/oct high-pass.
- **Amp:** a board with TI's **TPA3116D2 / TPA3118D2**, the chip on a great many cheap boards [4].
- **Battery:** two 18650 lithium-ion cells in series ("2S").

This is one channel. For stereo, build two boxes, or one box with a wall down the middle.

## What your battery and amp board can really deliver

An amplifier can't swing its output further than its supply. So the battery's voltage sets the loudest clean note, whatever the board says.

A lithium-ion cell charges to 4.2 V, averages about 3.6 V and is cut off at 2.5 V [5]. We'll call 3.2 V "near empty"; your protection board may stop sooner or later than that. So two cells run from **8.4 V down to 6.4 V**.

Now the chip. The headline 50 W is into 4 Ω from a **21 V** supply, at **10 % distortion**. Another row of the same table is closer to our world: 25 W from 14.4 V, also at 10 % [4]. TI says to divide by 1.25 for the unclipped power, which leaves 20 W, or 8.9 V RMS. That's 0.62 of the supply voltage.

> **Rule of thumb: clean volts RMS ≈ 0.6 × battery volts.** It holds for a class-D chip that drives both ends of the speaker (a "bridged" output), as nearly all these boards do.

![Clean output of a TPA3116D2-type chip against battery voltage. Two cells give {{fig:battery-volts/empty}} to {{fig:battery-volts/full}} V, three cells {{fig:battery-volts/threeEmpty}} to {{fig:battery-volts/three}} V. The dashed lines are what our speaker takes: the cone reaches Xmax at {{fig:battery-volts/cone}} V, the coil its 15 W rating at {{fig:battery-volts/coil}} V.](figure:battery-volts)

Look at where the slanted line crosses the lower dashed one. A full two-cell pack lands almost exactly on the voltage that uses up the cone. That's a well-matched speaker: the amp and the driver run out together.

| Pack | Volts | Clean output | Into 4 Ω |
|---|---|---|---|
| Two cells, full | 8.4 V | {{fig:battery-volts/full}} V | 6.8 W |
| Two cells, near empty | 6.4 V | {{fig:battery-volts/empty}} V | 4.0 W |
| Three cells, full | 12.6 V | {{fig:battery-volts/three}} V | 15.2 W |

> **Common trap: running this chip from one cell.** Its supply range starts at 4.5 V [4], and one cell never gets above 4.2 V. A single-cell build needs a boost converter or a different chip.

These are ceilings. Thin wires, a protection board and tired cells all drop some voltage on loud bass notes, just when you need it.

## So does a third cell make it louder?

In the mids, yes. In the bass, only in one narrow spot. Here's the loudest this speaker can play on each pack:

![Maximum SPL of the same 1 L box on three packs: two cells near empty ({{color:battery-empty+battery-full+battery-3s/1}}), two cells full ({{color:battery-empty+battery-full+battery-3s/2}}) and three cells full ({{color:battery-empty+battery-full+battery-3s/3}}). They are spread out from 120 Hz up and merge at 60 Hz and below, where the cone is the limit.](chart:battery-empty+battery-full+battery-3s/maxspl)

Follow the three curves from right to left. At 200 Hz they're spread out: {{num:battery-empty/1/max@200}}, {{num:battery-full/1/max@200}} and {{num:battery-3s/1/max@200}} dB. By 60 Hz they're one line at {{num:battery-full/1/max@60}} dB. Down there the cone has run out of travel, and no battery fixes that.

There's one exception: a hump right at the tuning, where the radiator does the work and the cone has travel to spare. The third cell adds {{diff:battery-3s/1/battery-full/1/max@70}} dB at 70 Hz. By 100 Hz it's down to {{diff:battery-3s/1/battery-full/1/max@100}} dB. Higher up still, the driver's 15 W rating becomes the limit before the battery does. The extra cell isn't useless: it holds the speaker at full volume to the end of the charge, because three nearly empty cells still give {{fig:battery-volts/threeEmpty}} V. But if you want more bass, spend the money on a bigger driver.

## Pick the box size: how much does another litre buy?

Less than you'd hope, once you're past the first one. All three of these are tuned to the same 69 Hz with the same radiator:

![Response of 0.5 L ({{color:battery-size/1}}), 1 L ({{color:battery-size/2}}) and 2 L ({{color:battery-size/3}}), all tuned to 69 Hz. Half a litre sags below 100 Hz; 1 L and 2 L nearly overlap.](chart:battery-size/response)

| Net volume | Added mass for 69 Hz | F3 | Cone travel at {{fig:battery-volts/full}} V |
|---|---|---|---|
| 0.5 L | 11.3 g | {{num:battery-size/1/f3}} Hz | {{num:battery-size/1/x}} mm |
| 1 L | 4 g | {{num:battery-size/2/f3}} Hz | {{num:battery-size/2/x}} mm |
| 2 L | 0.4 g | {{num:battery-size/3/f3}} Hz | {{num:battery-size/3/x}} mm |

Going from 0.5 to 1 L lowers F3 by {{diff:battery-size/1/battery-size/2/f3:0}} Hz. Going from 1 to 2 L does nothing for F3, and it lets the cone move further: {{num:battery-size/3/x}} mm, past its Xmax. The air in a small box is a spring that holds the cone back. Double the box and you've loosened the spring.

Remember this is **net** volume. The driver, radiator, battery and boards all come out of it.

> **Common trap: a radiator that doesn't fit.** The ND90-PR's frame is 103 mm across and it's 61 mm deep; the driver is 48 mm deep. Back to back they need 109 mm before they even clear each other. Put them side by side, or on walls at right angles.

## Pick the passive radiator: look past the travel

The radiator has to move enough air to carry the bass around the tuning. The usual rule compares **displacement**, cone area × travel. Small's 1974 paper asks for at least twice the driver's [6], and the shops repeat it [7]. Our driver displaces 5.5 cm³:

| Radiator | Displacement | × the driver's | F3 | Travel used at full volume |
|---|---|---|---|---|
| None (sealed) | | | {{num:battery-example/1/f3}} Hz | |
| One ND65-PR + 2.2 g | 7.8 cm³ | 1.4 | {{num:battery-example/2/f3}} Hz | {{num:battery-example/2/prx}} of 5 mm |
| Two ND65-PR + 4.1 g each | 15.6 cm³ | 2.9 | {{num:battery-example/3/f3}} Hz | {{num:battery-example/3/prx}} of 5 mm |
| One ND90-PR + 4 g | 28.1 cm³ | 5.1 | {{num:battery-example/4/f3}} Hz | {{num:battery-example/4/prx}} of 9 mm |

All three radiator boxes are tuned to within 0.5 Hz of each other. Look at the last column first: the single ND65-PR breaks the 2× rule, and it still doesn't run out of travel.

![Response of four 1 L boxes: sealed ({{color:battery-example/1}}), one ND65-PR ({{color:battery-example/2}}), two ND65-PR ({{color:battery-example/3}}) and one ND90-PR ({{color:battery-example/4}}). F3 steps down from {{num:battery-example/1/f3:0}} to {{num:battery-example/2/f3:0}}, {{num:battery-example/3/f3:0}} and {{num:battery-example/4/f3:0}} Hz.](chart:battery-example/response)

Now look at the response. Same tuning, yet the small radiator gives up {{diff:battery-example/2/4/f3:0}} Hz of bass. What it lacks isn't travel. It's **Qms**, the measure of how freely its suspension swings: 2.69 against the bigger one's 6.15. A sluggish suspension soaks up the energy that should come out as bass. Give the ND65-PR the bigger one's Qms in the simulation, change nothing else, and its F3 drops from {{num:battery-example/2/f3}} to {{num:battery-pr-qms/1/f3}} Hz.

Small's paper has that one too, in the sentence before the famous rule: a compliant suspension with low losses [6].

> **Rule of thumb: check three numbers on a radiator's datasheet.** Displacement of about twice the driver's, Qms the higher the better, and enough travel at *your* voltage, which only a simulation tells you.

Now the other half of the job, what the radiator does for the driver:

![Cone travel at {{fig:battery-volts/full}} V in the same four boxes, against the 3.5 mm Xmax. The sealed box ({{color:battery-example/1}}) peaks at {{num:battery-example/1/x}} mm. Every radiator box dips near 70 Hz, where the radiator does the work.](chart:battery-example/excursion)

See the dip near 70 Hz? The radiator is making the sound there and the driver is nearly resting, at under 2 mm in the ND90-PR box. The sealed box gets no such break: it's past Xmax at a volume the ND90-PR box handles.

## Tune it with mass, but stop early

Mass on the radiator lowers the tuning, the way a longer port does. The ND90-PR comes with two 7.3 g disks [8], and it's tempting to bolt on both. Here's what happens, each with a high-pass set to suit its own tuning:

![Response with no added mass ({{fig:battery-mass/c0}}), 4 g ({{fig:battery-mass/c1}}), one 7.3 g disk ({{fig:battery-mass/c2}}) and two disks ({{fig:battery-mass/c3}}). More mass moves the knee lower and deepens the sag above it: with two disks the curve crosses −3 dB at {{num:battery-mass-15/1/f3}} Hz.](figure:battery-mass)

| Added mass | Tuning | F3 | Loudest at 60 Hz | at 80 Hz | at 200 Hz |
|---|---|---|---|---|---|
| None | {{num:battery-mass-0/1/fb}} Hz | {{num:battery-mass-0/1/f3}} Hz | {{num:battery-mass-0/1/max@60}} dB | {{num:battery-mass-0/1/max@80}} dB | {{num:battery-mass-0/1/max@200}} dB |
| 4 g (ours) | {{num:battery-mass-4/1/fb}} Hz | {{num:battery-mass-4/1/f3}} Hz | {{num:battery-mass-4/1/max@60}} dB | {{num:battery-mass-4/1/max@80}} dB | {{num:battery-mass-4/1/max@200}} dB |
| 7.3 g (one disk) | {{num:battery-mass-7/1/fb}} Hz | {{num:battery-mass-7/1/f3}} Hz | {{num:battery-mass-7/1/max@60}} dB | {{num:battery-mass-7/1/max@80}} dB | {{num:battery-mass-7/1/max@200}} dB |
| 14.6 g (both) | {{num:battery-mass-15/1/fb}} Hz | {{num:battery-mass-15/1/f3}} Hz | {{num:battery-mass-15/1/max@60}} dB | {{num:battery-mass-15/1/max@80}} dB | {{num:battery-mass-15/1/max@200}} dB |

Three shapes to recognise:

- **No mass:** a small bump near 100 Hz, then a cliff. Punchy, and short on depth.
- **4 g:** flat down to the knee. This is the one we built.
- **Both disks:** a long downhill slope with a shelf at the end. The tuning is nearly 20 Hz lower and F3 is *worse*, because the response has sagged 3 dB long before it reaches the shelf.

One disk is the interesting case. It nearly doubles the added mass and moves F3 by less than 1 Hz. You gain {{diff:battery-mass-7/1/battery-mass-4/1/max@60}} dB at 60 Hz and pay {{diff:battery-mass-4/1/battery-mass-7/1/max@80}} dB at 80 Hz. That's a fair trade if your DSP can lift the sag at low volume, and a poor one if you like it loud.

> **Common trap: adding mass without moving the high-pass.** Leave the filter at 60 Hz with both disks on and it takes {{diff:battery-mass-15/1/battery-mass-15-hp60/1/spl@50}} dB off at 50 Hz, which is the bass you added the mass for. Set it to roughly 0.85 × the tuning each time.

If you can't measure, start with washers: weigh them on a kitchen scale, 4 g first.

## Bass boost: how much fits before something hits the stops

Most Bluetooth boards with a DSP offer a bass boost. Think of it as spending. Every 6 dB doubles the voltage the amp must swing and doubles the cone's travel at that frequency.

![Cone travel with no boost ({{color:battery-full+battery-eq+battery-eq-down/1}}), with +6 dB at 75 Hz at the same volume ({{color:battery-full+battery-eq+battery-eq-down/2}}) and with the boost but turned down 6 dB ({{color:battery-full+battery-eq+battery-eq-down/3}}), against the 3.5 mm Xmax.](chart:battery-full+battery-eq+battery-eq-down/excursion)

The middle case is what a "bass boost" button does at full volume. The cone wants {{num:battery-eq/1/x}} mm. The chip is asked for {{num:battery-eq/1/vout@75:1}} V at 75 Hz, and it has {{fig:battery-volts/full}}. In practice it clips first, and you hear a rasp instead of a kick drum.

Turn the volume down 6 dB and the same boost fits: {{num:battery-eq-down/1/x}} mm. So the useful question is how far below maximum you listen:

| Volume | Room at 80 Hz, full pack | Room at 80 Hz, near empty | Room at 60 Hz, either |
|---|---|---|---|
| Full | {{fig:battery-volts/full80}} dB | none: {{fig:battery-volts/over80}} dB over | {{fig:battery-volts/full60}} dB |
| 6 dB down | {{fig:battery-volts/full80h}} dB | {{fig:battery-volts/empty80h}} dB | {{fig:battery-volts/full60h}} dB |
| 12 dB down | {{fig:battery-volts/full80q}} dB | {{fig:battery-volts/empty80q}} dB | {{fig:battery-volts/full60q}} dB |

At 80 Hz the battery is the limit, so the room shrinks as it drains. At 60 Hz the cone is the limit, so the battery makes no difference. A good DSP does this for you with a boost that fades as you turn it up. If yours can only do a fixed one, set it for the volume you really use, and test it on a nearly flat pack.

> **Rule of thumb: boost in dB comes straight off your maximum volume in dB.** Below the tuning (69 Hz here) the radiator no longer helps, so the room in the 60 Hz column is only the travel the cone has left.

**The high-pass** is the other half. Below the tuning, air shuttles between driver and radiator, the box stops holding the cone, and the two cancel each other. At {{fig:battery-volts/full}} V with no filter the cone reaches {{num:battery-nofilter/1/x}} mm at {{num:battery-nofilter/1/xf}} Hz, for sound you can barely hear. The 60 Hz filter brings that to {{num:battery-full/1/x}} mm and moves F3 from {{num:battery-nofilter/1/f3}} to {{num:battery-full/1/f3}} Hz.

## What it will sound like in the park

Every dB figure so far is at 1 m in **half space**, as if the speaker were set in a big wall. A small box in the open radiates bass in all directions, and the same speaker plays {{diff:battery-full/1/battery-open/1/spl@80}} dB quieter at 80 Hz there. Stand it on the ground and most of that comes back, for free. No battery upgrade does as much.

## The forum claims, checked

| Claim | Verdict |
|---|---|
| "The radiator needs at least 2× the driver's displacement" [6][7] | **Good advice, for more than one reason.** At 1.4× the ND65-PR used {{num:battery-example/2/prx}} of its 5 mm, so travel wasn't the problem. It still lost {{diff:battery-example/2/4/f3:0}} Hz of F3, mostly to its low Qms. *Proof: the radiator table and the response chart of the four 1 L boxes.* |
| "You can add up to 2× the cone's own mass" [9] | **Maybe safe, but not a target.** Two disks are 1.8× the ND90-PR's 8.1 g. That took {{diff:battery-mass-4/1/battery-mass-15/1/max@80}} dB off the maximum at 80 Hz and raised F3 by {{diff:battery-mass-15/1/battery-mass-4/1/f3:0}} Hz. *Proof: the added-mass chart and the table under it.* |
| Common belief: all that mass will make the radiator sag | **Not this one.** Lying flat with both disks on, its suspension gives 0.24 mm, under 3 % of its travel. A big, soft radiator with a lot of mass is another matter. *Proof: the weight on it times its compliance; no chart shows this one.* |
| Common belief: a bigger battery makes it louder | **More cells in parallel: no.** They last longer and sag less. **In series: yes, mostly above the bass.** A third cell adds {{diff:battery-3s/1/battery-full/1/max@200}} dB at 200 Hz, but only {{diff:battery-3s/1/battery-full/1/max@100}} dB at 100 Hz. *Proof: the maximum SPL chart of the three packs.* |
| Common belief: a 50 W board gives 50 W | **Only at 21 V and 10 % distortion** [4]. On two full cells it's about 7 W clean. *Proof: the clean output chart and the table under it.* |

## Doing it in the app

1. **Driver:** pick yours from the database, or type its T/S parameters.
2. **Drive:** press the **W** beside the drive to switch it to **V**, and type 0.62 × your pack's full voltage.
3. **System → Settings → Limits → Amplifier → Max volts:** the same number. The **Max SPL** chart now shows where the battery is the limit.
4. **Boxes → + Box → Passive radiators:** type the net volume in **Vb**.
5. **Passive radiator → Find a PR for this driver** (the ✦ beside the radiator): it tries every radiator in the database and tunes each one to your target.
6. **Passive radiator → Added mass**, or type a tuning in **Fb** and the mass is set for you.
7. **System → Ways → Input → High-pass:** 24 dB/oct at about 0.85 × the tuning.
8. **System → Ways → Input → EQ → + Filter:** your bass boost. Watch **Cone excursion**, and switch **Max SPL** to **Volts** to see what each frequency can take.
9. Change the drive and **Max volts** to 0.62 × the near-empty voltage and look again.

The app doesn't model the battery itself: voltage sag, runtime and the DSP's limiter are yours to work out. The simulation is small-signal, and little drivers vary, so expect a real box to land within a few hertz.

[[Compare four 1 L boxes|battery-example]]

New to radiators? [How to design a passive radiator box](/guides/passive-radiator-box/) covers the basics with an 8″ woofer. For why amplifiers run out of volts or amps, see [matching an amplifier](/guides/amp-matching/).

## Sources

1. Dayton Audio, [ND65-4 2-1/2″ full-range driver](https://www.daytonaudio.com/product/63/nd65-4-2-1-2-aluminum-cone-full-range-driver-4-ohm). Data used with Dayton Audio's permission. The published Vas (0.53 L) doesn't agree with the other parameters; the database uses 0.4 L, worked out from the suspension's compliance.
2. Dayton Audio, [ND90-PR 3-1/2″ passive radiator](https://www.daytonaudio.com/product/1553/nd90-pr-3-1-2-aluminum-cone-passive-radiator).
3. Dayton Audio, [ND65-PR 2-1/2″ passive radiator](https://www.daytonaudio.com/product/1552/nd65-pr-2-1-2-aluminum-cone-passive-radiator).
4. Texas Instruments, [TPA3116D2, TPA3118D2, TPA3130D2 datasheet](https://www.ti.com/lit/pdf/slos708) (SLOS708G): 4.5–26 V supply; 25 W at 14.4 V and 50 W at 21 V into 4 Ω at 10 % THD+N; power at 10 % THD is 1.25 × the unclipped power (section 7.3.4). The 50 W is the TPA3116D2's, with a heatsink.
5. Samsung SDI, [INR18650-30Q specification](https://e2e.ti.com/cfs-file/__key/communityserver-discussions-components-files/196/samsung_5F00_30q_5F00_data_5F00_sheet.pdf): 3.6 V nominal, 4.20 V charge, 2.5 V discharge cut-off.
6. R. H. Small, [Passive-Radiator Loudspeaker Systems, Part 1: Analysis](https://aes2.org/publications/elibrary-page/?id=2739), *J. Audio Eng. Soc.* 22 (8), 592–601, October 1974.
7. Parts Express, [What is a passive radiator?](https://www.parts-express.com/what-is-a-passive-radiator): twice the displacement as a starting point, "just a guideline".
8. Solen, [Dayton Audio ND90-PR](https://solen.ca/products/speakers/home-speakers/passive-radiators/dayton-audio-nd90-pr-3-1-2-aluminum-cone-passive-radiator/): supplied with two 7.3 g disks and a wing nut.
9. diyAudio, [Adding 300 g on 8″ passive radiators](https://www.diyaudio.com/community/threads/adding-300g-on-8-passive-radiators.403516): 2× the radiator's own moving mass given as the standard maximum.
