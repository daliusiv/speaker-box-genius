# Questions and answers

Short answers to what people ask most. Something missing? [Open an issue](https://github.com/daliusiv/speaker-box-genius/issues) and ask.

## The basics

### Is it really free? What's the catch?

Yes, it's free. There are no accounts, adverts or paid tiers. It's a static site with no server, so it costs very little to run. I built it because I wanted it myself.

### Who's behind it?

One person: me, Dalius ([daliusiv](https://github.com/daliusiv) on GitHub). I design and build my own speakers (2-way and 3-way, measured with REW). All the code and data are public on GitHub.

### Will it become paid, or disappear?

The free app stays free under its licence. Because it's a static site and the code is public, it can't just vanish: anyone can run a copy. Companies that want commercial use can ask for a licence. That's the only paid route there could ever be.

### Do I need to install anything or make an account?

No. It runs in your browser on Windows, Mac, Linux, phones and tablets. Once opened, it keeps working offline.

## Accuracy

### How accurate is it? Does it match WinISD?

It's checked against WinISD 0.7.0.950 using real WinISD project files. {{faq:winisdProjects}} app-written projects were opened in WinISD and read at six frequencies each, about {{faq:winisdRunValues}} values in all. The response agrees within about 0.01 dB for sealed, ported, passive radiator and bandpass boxes. Excursion, port speed and impedance agree within reading accuracy. Every case is on the [validation page](/validation/#winisd) and runs as a test on every code change.

### And Hornresp, for lines and horns?

It's checked against Hornresp 60.70 with {{faq:hornrespLines}} line and horn records: the response is within 0.05 dB on average, and impedance and cone excursion are compared too. Ordinary boxes are checked against Hornresp as well. See [validation](/validation/#hornresp).

### And the crossover?

The passive networks are checked against XSim 4, and the boxes, an MTM and a 2-way's whole spinorama against VituixCAD 3. See [validation](/validation/).

### Why do I get a slightly different answer from WinISD or Hornresp?

Usually the settings differ: amplifier resistance, box losses, how watts are counted, or air properties. Opening a WinISD project sets the WinISD preset, which makes it simulate like WinISD. The Hornresp guide lists the settings for a like-for-like check. If it still differs, please send me both files. That's a bug I want to fix.

### My built box doesn't measure like the simulation. Is the app wrong?

Almost always, the gap comes from the inputs, not the maths. Your driver isn't the datasheet driver, the simulation leaves out baffle step, your room adds its own peaks and dips, and the net volume is smaller than you think. The [simulation vs measurement guide](/guides/simulation-vs-measurement/) goes through each cause and how to check it. Measuring your driver's T/S from a `.zma` sweep (DATS, REW, ARTA) closes most of the gap.

## What it does

### Which box types?

Sealed, ported, passive radiator, 4th- and 6th-order bandpass, infinite baffle, open baffle (flat, H and U frames), transmission lines, mass-loaded lines, tapped horns and front-loaded horns. You can put up to 8 designs side by side.

### Does it do crossovers and multi-way speakers?

Yes. Each way gets its own box simulation, and that drives the passive crossover, with off-axis response and a spinorama. Each way can use simulated, datasheet or measured data: many drivers bring their datasheet's response and impedance curves with them. XSim projects can be imported.

### Does it help me build the box?

Yes. Every way goes into one cabinet, with a front view to place the drivers, ports and passive radiators, a 3D take-apart, a cut list laid out on stock sheets and a workshop PDF.

### Can I open my WinISD, Hornresp or OpenISD files?

WinISD `.wdr` drivers and `.wpr` projects open, and any box saves back as a `.wpr`. OpenISD `.owpr` and `.owdr` files open too. Hornresp import and export work for lines, horns, infinite baffle and ordinary boxes.

### Can I use my own measurements?

Yes. Load a free-air impedance sweep (`.zma`, `.txt`, `.csv`) to get T/S parameters, with an added-mass sweep for Vas. A built box's impedance sweep gives you its real net volume and losses. Load `.frd` response files for baffle-step work and crossovers.

### What can I export?

WinISD `.wpr`/`.wdr`, simulated `.frd`/`.zma` per box or for the whole speaker, for VituixCAD or XSim, an LTspice netlist of the box, DSP filters, the crossover's parts list, the cut list, a workshop PDF, a FreeCAD macro, and share links.

## Drivers

### How many drivers are in the database? Where does the data come from?

About {{faq:drivers}} drivers from {{faq:brands}} brands, plus {{faq:prs}} passive radiators. The data comes from manufacturers who gave permission, plus driver-base (CC BY 4.0) for other brands. Every entry links to its datasheet.

### My driver isn't there.

Type or paste its T/S parameters straight from the datasheet. The app reads them out of the text and converts the units. To add it for everyone, use **Submit to database…** in the app. You don't need an account; you just add a datasheet link.

### A driver's values look wrong.

Values that look implausible are already marked "check". Use the data correction form (linked on [About](/about/)), and I'll check the entry against the datasheet.

## Privacy and sharing

### Is my design uploaded anywhere?

No. The simulation runs in your browser. A share link carries the whole design after the `#`, and browsers never send that part to a website. There are anonymous usage stats and session replays (with typed values hidden), which you can switch off in **System → Settings → Privacy → Help improve the app**. Details are on the [privacy page](/privacy/).

### Do share links expire?

No. The design lives in the link itself, so a link works as long as the site does. Nothing is stored on a server.

## Licence

### Is it open source?

Not strictly. It's *source-available*: all the code and data are public and free for non-commercial use under PolyForm Noncommercial 1.0.0. Selling it or building it into a paid product needs permission. That keeps a community tool from being taken and sold back to the community.

### Can I use it for my speaker business or a commercial design?

Designing for a commercial product counts as commercial use, so please open an issue and ask. Hobby, club, forum, teaching and non-profit use are all fine without asking.

## Help and feedback

### I found a bug, or I want a feature.

Use **Report a problem** in the app, or open an issue on GitHub. If you include a share link, I see exactly what you see.

### Can I use it from an AI assistant?

Yes, through a small MCP server that runs on your computer. See [/mcp/](/mcp/).
