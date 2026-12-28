# Speaker Box Genius

**Box, crossover and build, validated against WinISD, Hornresp, XSim and VituixCAD. Free, in your browser.**

**Try it: https://speakerboxgenius.com**

![An 8-inch woofer in sealed, ported and passive radiator boxes goes from 1 W to 50 W and the ported and PR cones pass Xmax; Checks adds a 22 Hz high-pass that brings them back; a tweeter joins with an LR4 crossover and its parts; Build takes the cabinet apart in 3D; Share gives a link and a forum image](docs/img/hero.gif)

Speaker Box Genius is a loudspeaker design studio: the jobs of a box simulator, a crossover tool and a cabinet planner in one project. Everything runs in your browser. There's nothing to install, no account and no server, it keeps working offline, and it works on phones as well as computers.

## Design the box

Pick a driver from the database (or type, paste or measure its T/S parameters) and try it in sealed, ported, passive radiator, 4th- and 6th-order bandpass, infinite baffle, open baffle, transmission line, mass-loaded line, tapped horn and front-loaded horn boxes, up to 8 side by side. Presets size each box the way WinISD's wizard does, and the **design assistant** tries every suitable driver in the database for what you're building and ranks the results.

Every chart is drawn at your amplifier's power: response, cone and PR excursion against Xmax, port air speed, maximum SPL and what limits it, impedance, group delay, voice-coil heat and the box air's distortion. A value past its limit turns red.

![Cone excursion of the same woofer in a sealed, a ported and a passive radiator box at 50 W: below 20 Hz all three cones pass the dashed Xmax line, the ported and PR ones furthest, and the summary table above marks each over-limit peak in red](docs/img/excursion.png)

**Checks** lists every problem in the project, worst first, each with what's wrong, why, and up to two fixes. Everything the drive causes gets one fix on top: the high-pass that makes the speaker clean, simulated first and applied in one tap.

![The Checks panel at 50 W: only the sealed box is clean, a table of the power each box is clean up to now and with a 22 Hz high-pass, the button that adds it, and the problems below: nothing protects the cone below 20 Hz, cone past Xmax](docs/img/checks.png)

Lines and horns are built from tapered sections, with stuffing and the driver anywhere along the line. Open baffles can be a flat board, an H-frame or a U-frame, with the board's size and the driver's place on it.

![Three transmission lines for one driver compared: a classic line, an offset-driver line and a mass-loaded line, with the line's drawing on the left and their responses on the chart](docs/img/transmission-line.png)

![An open baffle: the frame choice (flat board, H-frame or U-frame), a drawing of the board and the driver on it, and the dipole's rising response with its peak and roll-off](docs/img/open-baffle.png)

## Add the crossover

Add a tweeter, a midrange or a subwoofer. Each way keeps its own box simulation, and that box drives the passive crossover: the woofer's excursion, port speed and impedance follow through its network. Pick a goal (balanced, flattest on axis, a wide sweet spot, even off axis or easy on the amplifier) and the app builds a Butterworth, Linkwitz-Riley or Bessel crossover and tunes its parts, polarity and levels for it, or tunes the parts you already have around the ones you lock. Save variants and compare them. Refine it with off-axis curves, polar maps and the CTA-2034 spinorama. Each way can use its simulated response, the response traced from its datasheet, or your own `.frd`/`.zma` measurements, joined at a splice point. The parts list snaps to E12, E24 or E48 values and rates each part for your amplifier.

![The System view of a 2-way: the crossover controls, both ways' networks drawn as a schematic, and the summed response of the woofer and tweeter](docs/img/crossover.png)

## Build it

Every way goes into one cabinet, with a midrange as its own chamber inside the woofer's box when you want one. Place the drivers, ports and passive radiators on the front, back, sides, top or bottom, and the simulation follows. The cabinet comes with a side section, a 3D view you can take apart, a cut list laid out on stock sheets (metric or imperial), a workshop PDF and a FreeCAD macro.

![Build for a 2-way: the woofer's driver and port settings with the port on the back wall, the cabinet's size, and the back view of the cabinet beside its side section](docs/img/build.png)

## Share and bring your files

A design is a link: the whole project lives in the address, so a link opens exactly what you see. **Share** also makes a forum image with the charts and a QR code, and ready-to-paste Reddit and diyAudio posts.

Open WinISD `.wpr`/`.wdr`, OpenISD, Hornresp and XSim `.dxo` files, and REW, DATS or ARTA measurements. Export WinISD projects, `.frd`/`.zma` for VituixCAD or XSim, an LTspice netlist, DSP filters for Equalizer APO, CamillaDSP or miniDSP, the crossover's parts list and the build's workshop pack. From an AI assistant, a local MCP server (`npx -y speaker-box-genius mcp`) lets Claude, Cursor, VS Code and other MCP apps search drivers, size boxes and simulate with this engine ([how to add it](https://speakerboxgenius.com/mcp/)).

## Accuracy

Every engine is checked against the program people already trust for that job, and every comparison runs as an automated test on each change:

- **WinISD 0.7.0.950**: sealed, ported, passive radiator and bandpass boxes within about 0.01 dB (95th percentile), from hand-made cases plus 51 projects written by the app, opened in WinISD and read at six frequencies (about 1,000 values: response, excursion, port speed, impedance, phase and group delay).
- **Hornresp 60.70**: transmission lines, tapped horns and front horns within 0.05 dB on average, with impedance, excursion and the line load compared too; ordinary boxes as well.
- **XSim 4**: passive networks and their summed response, plus real XSim designs.
- **VituixCAD 3**: boxes, an MTM and the CTA-2034 set from the same polar data.
- **SPICE**: an independent circuit model of each box (444 cases).
- **Boundary-element models**: baffle diffraction, closed boxes all round, and open baffles.

Every case and every difference is on the [validation page](https://speakerboxgenius.com/validation/). These compare simulators with simulators, not with built cabinets. The model is small-signal and lumped (one-dimensional for lines); port compression and voice-coil heating are optional estimates, and Bl and Cms non-linearity aren't modelled.

## The driver database

The database lives in this repo, in [`drivers/`](drivers) and [`passive-radiators/`](passive-radiators): about 2,350 drivers and 63 passive radiators. Sources and credits are in [`docs/data-sources.md`](docs/data-sources.md). Every driver with enough parameters also gets a page on the site with suggested sealed, ported and passive radiator boxes: [speakerboxgenius.com/drivers](https://speakerboxgenius.com/drivers/). The page also shows how the driver compares with others of its size and type, its dimensions, the boxes to scale, its useful range and how deep it goes at each box size. It isn't affiliated with or endorsed by any manufacturer. Spotted a mistake? [Ask for a correction or removal](../../issues/new?template=data-correction.yml).

## Contributing

There are two ways to help:

1. **Add drivers and passive radiators.** No coding and no GitHub account needed: enter the datasheet values in [the app](https://speakerboxgenius.com/app/), then **Edit T/S → ⋯ → Submit to database…** and paste the datasheet link (a passive radiator you typed has the same button under its **PR parameters**). With GitHub you can also use the [new driver form](../../issues/new?template=new-driver.yml). See [`drivers/README.md`](drivers/README.md).
2. **Work on the code.** See [`CONTRIBUTING.md`](CONTRIBUTING.md). Code and docs contributions need a one-time [Contributor License Agreement](CLA.md), signed with a comment on your first pull request; adding drivers doesn't.

## Development

Requires Node.js 22.22.2+ (Stylelint 18 needs it) and pnpm 10. The repo's packages: `packages/engine` (the simulation, plain TypeScript), `packages/web` (the React app), `packages/schema` (data formats), `packages/db-tools` (database checks, bundling and imports), `packages/headless` (the app's numbers without a browser), `packages/mcp` (the MCP server for AI assistants) and `packages/submit-worker` (the service behind **Submit to database…**), plus `site/` (the guides, calculators, validation page and driver pages).

```bash
pnpm install
pnpm validate:db   # check every driver / PR file
pnpm db:review     # list values that look implausible, with datasheet links
pnpm test          # engine, database and app tests
pnpm test:affected # only the tests your changes reach
pnpm typecheck     # every package, the site and the scripts
pnpm dev           # run the web app locally (the UI kit is at /ui/)
pnpm lint          # tokens up to date, Stylelint on the UI kit
pnpm test:ui       # screenshots of /ui/ at 390 and 1280 px (Playwright, Chromium)
pnpm shots:readme  # retake the pictures in docs/img (also shots:landing, shots:guides)
pnpm build         # production build (what GitHub Pages serves)
```

`pnpm build` also builds the content pages (`site/`): the guides, the validation page and a page per driver. Each guide, calculator and reference page is also written as a Markdown twin (`site/aiDocs.ts`), with `llms.txt` and `llms-full.txt`. Each driver page gets a share card drawn with headless Chrome, found at `CHROME_PATH` or the usual install paths; set `SBG_CARDS=0` to skip them (the tests do). Cards are kept in `.cache/cards` (or `SBG_CARD_CACHE`) and only redrawn when a driver's card changes. Each driver's box-size sweep (`site/boxSweep.ts`) is kept in `.cache/sitemap/box-sweep.json` (or `SBG_SWEEP_CACHE`) and only worked out again when the driver or the engine changes.

Merging to `main` builds and deploys to GitHub Pages automatically.

## Licence

Speaker Box Genius is **free and source-available for non-commercial use**. It is not "open source" in the OSI sense, because it doesn't allow commercial resale. The [About page](https://speakerboxgenius.com/about/) explains the licence and the contributor agreement in plain words.

- **Code**: [PolyForm Noncommercial 1.0.0](LICENSE). Use it, change it and share it for personal, hobby, educational or non-profit purposes. Selling it or using it in a paid product needs permission.
- **Driver database and docs**: [CC BY-NC-SA 4.0](LICENSE-DATA), except a few brands that allowed use here but not under Creative Commons (listed in LICENSE-DATA).

The aim is simple: it was built by the community, so it stays free for the community.

[![Speaker Box Genius MCP server](https://mcprush.com/badge/speaker-box-genius-mcp/card.svg)](https://mcprush.com/to/speaker-box-genius-mcp?ref=badge)
