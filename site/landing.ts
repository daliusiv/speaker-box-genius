/**
 * The landing page at / (the app is at /app/): what Speaker Box Genius is, for a first visit and
 * for search engines. Every number on it is worked out when the site is built: validation counts
 * from docs/validation, driver counts from the database, the example cards from the app's engine
 * (site/examples.ts, site/liveNumbers.ts). Copy rules: Project doc plan-positioning (honesty rules).
 *
 * The inline redirect (site/landingRedirect.ts) is first in <head>: old links to the app at / (a
 * design or the assistant in the address) and the installed app go on to /app/ before anything is
 * drawn. Everyone else, returning visitors included, sees this page.
 */
import { readFileSync } from "node:fs";
import { abs } from "../packages/engine/src/complex.ts";
import { crossoverPoints } from "../packages/web/src/startingPoint.ts";
import { simulateSpeaker } from "../packages/web/src/speakerSim.ts";
import { parse as parseChangelog } from "../scripts/changelog.ts";
import { APP_LD, escapeHtml as esc, ORG, SITE } from "./siteMeta.ts";
import { brandPath, loadDb, sizePath } from "./drivers.ts";
import { EXAMPLES } from "./examples.ts";
import { guideCharts } from "./guideCharts.ts";
import { fillLive } from "./liveNumbers.ts";

const REPO = "https://github.com/daliusiv/speaker-box-genius";
const ROOT = new URL("..", import.meta.url);

/** The page's head: title (whole, no " · Speaker Box Genius" suffix), description (120–160 characters). */
export const LANDING = {
  title: "Speaker Box Genius — Free speaker box & crossover design software",
  description: "Free speaker box and subwoofer design software in your browser: every box type, the crossover and the cut list, checked against WinISD and Hornresp.",
  path: "/",
};

/** The positioning tagline (Project doc plan-positioning, decision 3), the hero's lede. */
export const TAGLINE = "Box, crossover and build, validated against WinISD, Hornresp, XSim and VituixCAD. Free, in your browser.";

/** Pictures made by site/landingShots.ts (pnpm shots:landing), served from /landing/. Sizes are the files' own. */
export const SHOTS = {
  poster: { w: 1280, h: 760, alt: "The app's System view: a 2-way speaker's response, with the woofer, the tweeter and their sum" },
  box: { w: 1280, h: 760, alt: "Three boxes for one woofer compared: the summary table and the response chart" },
  crossover: { w: 1280, h: 760, alt: "A 2-way passive crossover: the woofer's and tweeter's networks and the summed response" },
  build: { w: 1280, h: 760, alt: "The Build view: the cabinet's size and where each driver sits on the front" },
  phone: { w: 390, h: 844, alt: "The app on a phone: three subwoofer boxes compared" },
};

/** The example cards, in order. `n`: the example's design whose numbers the card shows (1-based). */
const CARDS = [
  { ex: "sealed-calc", n: 2, kind: "Sealed", title: "12″ sealed sub", guide: ["/guides/sealed-qtc/", "Sealed box design"] },
  { ex: "subwoofer-example", n: 1, kind: "Ported", title: "12″ ported sub", guide: ["/guides/port-tuning/", "Ported box tuning"] },
  { ex: "pr-example", n: 2, kind: "Passive radiator", title: "8″ sub with a passive radiator", guide: ["/guides/passive-radiator-box/", "Passive radiator box design"] },
  { ex: "tl-example", n: 2, kind: "Transmission line", title: "8″ offset transmission line", guide: ["/guides/transmission-line/", "Transmission line design"] },
  { ex: "two-way", n: 1, kind: "2-way", title: "6.5″ bookshelf, passive crossover", guide: ["/guides/box-to-crossover/", "Two-way crossover design"], multi: true },
  { ex: "three-way", n: 1, kind: "3-way", title: "3-way floor-stander, mid chamber", guide: ["/guides/shaped-cabinets/", "Cabinets and chambers"], multi: true },
] as const;

/** Guides on the "Learn as you go" strip. */
const LEARN = [
  ["/guides/sealed-vs-ported/", "Sealed, ported or passive radiator?"],
  ["/guides/thiele-small-parameters/", "Thiele/Small parameters explained"],
  ["/guides/port-chuffing/", "How big should my port be?"],
  ["/guides/box-to-crossover/", "From box to crossover"],
  ["/guides/baffle-step/", "Baffle step, explained"],
  ["/guides/car-subwoofer/", "Car subwoofer box design"],
] as const;

/** Questions (also the FAQPage data). Accuracy per the honesty rules: within published tolerances, never "as accurate as". */
export const FAQ: [string, string][] = [
  ["Is it really free?", "Yes: no account, no adverts and no paid tier. The source is available on GitHub and free for non-commercial use."],
  ["Does it work on a Mac or a phone?", "It runs in any modern browser on Windows, Mac, Linux, Android and iPhone, and can be installed to work offline."],
  ["How is it different from WinISD?", "It does WinISD's job with the same numbers, and adds passive radiators done properly, horns and lines, the crossover and the build. A design is a link you can share."],
  ["How accurate is it?", "It matches WinISD and Hornresp within published tolerances, and every engine is also checked against a circuit simulator and XSim. Every case and every difference is on the validation page."],
  ["Where does the driver data come from?", "Makers' data with permission, plus the openly licensed driver-base, each entry checked for parameters that agree with each other."],
  ["What happens to my designs?", "They stay in your browser and in your links. Nothing is stored on a server; usage counts are anonymous and can be turned off."],
];

interface Card {
  kind: string;
  title: string;
  driver: string;
  facts: [string, string][];
  ok: boolean;
  chip: string;
  curve: string;
  href: string;
  guide: readonly [string, string];
}

export interface LandingData {
  validation: { winisdValues: number; winisdCases: number; winisdProjects: number; winisdRunValues: number; hornresp: number; hornrespLines: number; spice: number };
  drivers: number;
  prs: number;
  brands: { name: string; slug: string; count: number }[];
  sample: { name: string; type: string; ts: [string, string][]; href: string };
  cards: Card[];
  release: { version: string; date: string } | null;
  paHref: string;
}

/** A small response curve (log frequency, dB), drawn from points already in dB; 0 dB and −3 dB lines. */
export function spark(f: number[], db: number[], f0: number, f1: number, color: string, label: string): string {
  const W = 280;
  const H = 84;
  const lo = -24;
  const hi = 6;
  const y = (v: number) => H - ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * H;
  const pts: string[] = [];
  f.forEach((hz, i) => {
    if (hz < f0 || hz > f1 || !Number.isFinite(db[i]!)) return;
    pts.push(`${((Math.log(hz / f0) / Math.log(f1 / f0)) * W).toFixed(1)},${y(db[i]!).toFixed(1)}`);
  });
  return `<svg class="lp-spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}"><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="g"/><line x1="0" x2="${W}" y1="${y(-3)}" y2="${y(-3)}" class="g d"/><polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="2"/></svg>`;
}

const COLORS = ["#60a5fa", "#fb923c", "#a78bfa", "#34d399", "#60a5fa", "#f472b6"];
const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString("en-GB");
const hz = (x: number) => (x >= 1000 ? `${n1(x / 1000)} kHz` : `${Math.round(x)} Hz`);

/** A multi-way example's summed response (dB, 0 at its 300 Hz–3 kHz average) and crossover points. */
function speakerCurve(ex: string): { f: number[]; db: number[]; points: number[] } {
  const s = EXAMPLES[ex]!();
  const r = simulateSpeaker(s, { file: () => null });
  if (!r.sum) throw new Error(`landing: ${ex} has no summed response`);
  const raw = r.sum.map((c) => 20 * Math.log10(abs(c)));
  const band = raw.filter((_, i) => r.f[i]! >= 300 && r.f[i]! <= 3000);
  const ref = band.reduce((a, b) => a + b, 0) / band.length;
  return { f: r.f, db: raw.map((v) => v - ref), points: crossoverPoints(s, r) };
}

/** Everything the page shows, from the repository and the engine. */
export async function landingData(links: Record<string, string>): Promise<LandingData> {
  const results = JSON.parse(readFileSync(new URL("docs/validation/results.json", ROOT), "utf8"));
  const spice = JSON.parse(readFileSync(new URL("docs/validation/spice.json", ROOT), "utf8"));
  const winisdValues = results.winisd.cases.reduce((n: number, c: { checks: unknown[] }) => n + c.checks.length, 0) + results.winisdRun.compared;
  const db = loadDb();
  const counts = new Map<string, number>();
  for (const d of db.drivers) {
    const slug = d.id.split("/")[0]!;
    counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }
  const brands = [...counts.entries()].map(([slug, count]) => ({ slug, count, name: db.brands.get(slug)?.name ?? slug })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const sampleRec = db.drivers.find((d) => d.id === "dayton-audio/rss315hf-4")!.data;
  const t = sampleRec.ts;
  const sample = {
    name: `${sampleRec.brand} ${sampleRec.model}`,
    type: `${sampleRec.size_in}″ ${sampleRec.type}`,
    ts: [["Fs", `${n1(t.fs!)} Hz`], ["Qts", t.qts!.toFixed(2)], ["Vas", `${n1(t.vas_l!)} L`], ["Xmax", `${n1(t.xmax_mm!)} mm`], ["Re", `${n1(t.re!)} Ω`], ["Sd", `${n1(t.sd_cm2!)} cm²`], ["Pe", `${t.pe_w} W`], ["Mms", `${n1(t.mms_g!)} g`]] as [string, string][],
    href: "/drivers/dayton-audio/rss315hf-4/",
  };

  const body = CARDS.filter((c) => !("multi" in c)).map((c) => `![x](chart:${c.ex}:${c.n}/response)`).join("\n");
  const charts = await guideCharts(body, "landing");
  const cards: Card[] = [];
  CARDS.forEach((c, i) => {
    const s = EXAMPLES[c.ex]!();
    const href = links[c.ex];
    if (!href) throw new Error(`landing: no link for example ${c.ex}`);
    if ("multi" in c) {
      const sp = speakerCurve(c.ex);
      const [vb, f3] = fillLive(`{{num:${c.ex}/1/vb}}|{{num:${c.ex}/1/f3}}`, "landing").split("|");
      const others = s.speaker!.others.map((o) => o.driverName);
      const ways = s.speaker!.ways.length;
      cards.push({
        kind: c.kind,
        title: c.title,
        driver: [s.driverName, ...others].join(" + "),
        facts: [
          ["Woofer box", `Sealed ${vb} L`],
          ["F3", `${f3} Hz`],
          [ways > 2 ? "Crossovers" : "Crossover", sp.points.map(hz).join(", ")],
          ways > 2 ? ["Mid chamber", `Sealed ${n1(s.speaker!.others[0]!.designs[0]!.vb_l)} L`] : ["Ways", "Woofer + tweeter"],
        ],
        ok: true,
        chip: ways > 2 ? "Mid chamber in one cabinet, cut list ready" : "Cut list and 3D ready",
        curve: spark(sp.f, sp.db, 20, 20000, COLORS[i]!, `${c.title}: summed response, 20 Hz to 20 kHz`),
        href,
        guide: c.guide,
      });
      return;
    }
    const [vb, f3, x, xin, max40] = fillLive(`{{num:${c.ex}/${c.n}/vb}}|{{num:${c.ex}/${c.n}/f3}}|{{num:${c.ex}/${c.n}/x}}|{{num:${c.ex}/${c.n}/xin}}|{{num:${c.ex}/${c.n}/max@40}}`, "landing").split("|");
    // xin: the margin to Xmax (mm, negative when over), so Xmax = peak + margin.
    const margin = parseFloat(xin!.replace("−", "-"));
    const xmax = n1(parseFloat(x!) + margin);
    const over = margin < 0;
    const d = charts.chartData(`chart:${c.ex}:${c.n}/response`)[0]!.series[0]!;
    const f1 = c.kind === "Transmission line" ? 400 : 200;
    cards.push({
      kind: c.kind,
      title: c.title,
      driver: `${s.driverName} · ${s.power} W`,
      facts: [["Net volume", `${vb} L`], ["F3", `${f3} Hz`], ["Max SPL at 40 Hz", `${max40} dB`], ["Peak cone", `${x} mm`]],
      ok: !over,
      chip: over ? `Over Xmax (${xmax} mm) at ${s.power} W: add a high-pass` : `Inside Xmax (${xmax} mm) at ${s.power} W`,
      curve: spark(d.x!, d.y!, 10, f1, COLORS[i]!, `${c.title}: response, 10 to ${f1} Hz`),
      href,
      guide: c.guide,
    });
  });

  const released = parseChangelog(readFileSync(new URL("CHANGELOG.md", ROOT), "utf8")).sections.map((x) => /^(\d+\.\d+\.\d+) \((\d{4}-\d{2}-\d{2})\)$/.exec(x.heading)).find(Boolean);
  return {
    validation: { winisdValues, winisdCases: results.winisd.cases.length, winisdProjects: results.winisdRun.cases.length, winisdRunValues: results.winisdRun.compared, hornrespLines: results.hornresp.cases.length, hornresp: results.hornresp.cases.length + results.hornresp.boxes.cases.length, spice: spice.compared },
    drivers: db.drivers.length,
    prs: db.passiveRadiators.length,
    brands,
    sample,
    cards,
    release: released ? { version: released[1]!, date: released[2]! } : null,
    paHref: sizePath(18),
  };
}

const fmt = (n: number) => n.toLocaleString("en-GB");
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The page's <main> content. Links that count clicks carry data-count (GoatCounter events "landing-<key>"). */
export function landingContent(d: LandingData): string {
  const v = d.validation;
  const card = (c: Card) => `<article class="lp-ex">
<p class="lp-kind">${esc(c.kind)}</p>
<h3>${esc(c.title)}</h3>
<p class="lp-driver">${esc(c.driver)}</p>
${c.curve}
<dl>${c.facts.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${esc(x)}</dd></div>`).join("")}</dl>
<p class="lp-chip${c.ok ? "" : " over"}">${c.ok ? "✓" : "⚠"} ${esc(c.chip)}</p>
<a class="button secondary" href="${esc(c.href)}" data-count="example">Open the ${esc(c.title.replace(/,.*$/, ""))}</a>
<a class="lp-guide" href="${c.guide[0]}">${esc(c.guide[1])} ›</a>
</article>`;
  const tile = (big: string, label: string, sub: string) => `<div class="lp-tile"><p class="lp-big${/\d/.test(big) ? "" : " lp-word"}">${big}</p><p class="lp-tl">${label}</p><p class="lp-tsub">${sub}</p></div>`;
  const top = d.brands.slice(0, 12);
  return `<section class="lp-hero">
<div>
<p class="lp-eyebrow">Loudspeaker design studio</p>
<h1>Speaker box and crossover design, free in your browser</h1>
<p class="lp-lede">${esc(TAGLINE)}</p>
<p class="lp-ctas"><a class="button" href="/app/" data-count="hero-open">Open the app</a><a class="button secondary" href="#journey">See how it works</a></p>
<ul class="lp-trust"><li>Free, no account</li><li>Windows, Mac, Linux and phone</li><li>Works offline</li><li>Every engine checked, numbers published</li></ul>
</div>
<figure class="lp-video"><video autoplay muted loop playsinline preload="none" poster="/landing/poster.jpg" width="${SHOTS.poster.w}" height="${SHOTS.poster.h}" aria-label="A speaker designed in the app: the box, the crossover, the 3D cabinet and a share link"><source src="/landing/hero.webm" type="video/webm"><source src="/landing/hero.mp4" type="video/mp4"><img src="/landing/poster.jpg" alt="${esc(SHOTS.poster.alt)}" width="${SHOTS.poster.w}" height="${SHOTS.poster.h}"></video></figure>
</section>

<section id="for" class="lp-band">
<h2>What are you building?</h2>
<div class="lp-paths">
<a href="/app/#assistant:car" data-count="path-car"><strong>Car subwoofer</strong><span>A boot or under-seat box, with the car's cabin gain.</span></a>
<a href="/app/#assistant:home" data-count="path-home"><strong>Home subwoofer</strong><span>Deep bass for music and films: sealed, ported or with a passive radiator.</span></a>
<a href="/guides/box-to-crossover/" data-count="path-hifi"><strong>Hi-fi speakers</strong><span>A 2-way worked through; the 3-way example is below.</span></a>
<a href="${d.paHref}" data-count="path-pa"><strong>PA and pro</strong><span>15″ and 18″ pro woofers, horns and bandpass boxes, at real power.</span></a>
<a href="/guides/thiele-small-parameters/" data-count="path-first"><strong>My first build</strong><span>Start with what the numbers mean, then pick a driver.</span></a>
</div>
</section>

<section id="journey" class="lp-band">
<h2>One speaker, start to finish</h2>
<p class="lp-sub">The jobs of four programs in one project. Each way's box runs through its crossover, and the cabinet is built for the box you simulated.</p>
<div class="lp-steps">
<article><p class="lp-n">1</p><h3>Box</h3><img src="/landing/box.jpg" alt="${esc(SHOTS.box.alt)}" width="${SHOTS.box.w}" height="${SHOTS.box.h}" loading="lazy"><p>An online speaker box simulator for sealed, ported, passive radiator, bandpass, transmission line, horn, infinite and open baffle. See response, cone travel, port air speed and heat at your amplifier's power, with the limits drawn on every chart.</p><a href="/guides/sealed-vs-ported/">Choosing a box ›</a></article>
<article><p class="lp-n">2</p><h3>Crossover</h3><img src="/landing/crossover.jpg" alt="${esc(SHOTS.crossover.alt)}" width="${SHOTS.crossover.w}" height="${SHOTS.crossover.h}" loading="lazy"><p>Add a tweeter or a mid. Start from a suggested passive crossover, then tune the coils, capacitors and resistors with off-axis curves and the CTA-2034 spinorama, worked out as VituixCAD does. Simulated, datasheet or measured data for each way.</p><a href="/guides/box-to-crossover/">From box to crossover ›</a></article>
<article><p class="lp-n">3</p><h3>Build</h3><img src="/landing/build.jpg" alt="${esc(SHOTS.build.alt)}" width="${SHOTS.build.w}" height="${SHOTS.build.h}" loading="lazy"><p>One cabinet for every way, with a front view to place the drivers, a 3D take-apart, a cut list with the sheet layout, and a workshop PDF.</p><a href="/guides/shaped-cabinets/">Cabinets ›</a></article>
</div>
</section>

<section id="examples" class="lp-band">
<h2>Start from a working speaker box design</h2>
<p class="lp-sub">Each one opens in the app, ready to change. The numbers are worked out by the app's engine when this page is built.</p>
<div class="lp-examples">${d.cards.map(card).join("\n")}</div>
</section>

<section id="switch" class="lp-band lp-two">
<div>
<h2>Coming from WinISD, Hornresp, XSim or VituixCAD?</h2>
<p class="lp-sub">Bring your work with you. Open a project file and keep going with the same numbers, now with the crossover and the build in the same place.</p>
<p class="lp-row"><a class="button secondary" href="/winisd-alternative/">For WinISD users</a><a class="button secondary" href="/hornresp-alternative/">For Hornresp users</a></p>
</div>
<ul class="lp-files">
<li><strong>WinISD</strong><span>.wpr projects and .wdr drivers, OpenISD files too</span></li>
<li><strong>Hornresp</strong><span>Exported records: boxes, lines and horns</span></li>
<li><strong>XSim</strong><span>.dxo crossover projects</span></li>
<li><strong>VituixCAD</strong><span>The same off-axis and spinorama jobs, with the box simulation built in</span></li>
<li><strong>REW and datasheets</strong><span>.frd and .zma, or T/S fitted from an impedance sweep</span></li>
</ul>
</section>

<section id="validation" class="lp-band">
<h2>Checked against the tools you already trust</h2>
<p class="lp-sub">Every comparison is an automated test that runs on every change, and the validation page is rebuilt from the results.</p>
<div class="lp-tiles">
${tile(fmt(v.winisdValues), "WinISD values", `${v.winisdCases} hand-made cases and a full run of ${v.winisdProjects} projects`)}
${tile(fmt(v.hornresp), "Hornresp cases", "boxes, lines, horns and bandpass")}
${tile(fmt(v.spice), "circuit cases", "an independent SPICE model of each box")}
${tile("XSim + VituixCAD", "crossover and off-axis", "passive networks against XSim 4; boxes, an MTM and the CTA-2034 set against VituixCAD 3")}
</div>
<p class="lp-status">✓ All within tolerance. These compare simulators with simulators, not with built cabinets, and the models are linear.</p>
<p><a class="button secondary" href="/validation/">See every case and difference</a></p>
</section>

<section class="lp-band">
<h2>More than a subwoofer box calculator</h2>
<p class="lp-sub">A full speaker enclosure simulator: every box type, at your amplifier's power, with the limits that matter when you build it.</p>
<div class="lp-tools">
<article><h3>Limits that warn you</h3><p>Cone travel, port air speed, voice-coil heat and the amplifier's volts and amps, at your power. Checks says what's wrong and offers a fix.</p></article>
<article><h3>A crossover you can build</h3><p>A parts list with ratings for your amplifier, rounded to standard values, with Zobels and baffle step compensation.</p></article>
<article><h3>Off-axis and spinorama</h3><p>Horizontal and vertical polar maps and the CTA-2034 set, from simulated, datasheet or measured off-axis data.</p></article>
<article><h3>Your files in and out</h3><p>WinISD and Hornresp projects, .frd and .zma from REW, T/S from an impedance sweep, FreeCAD and PDF out.</p></article>
<article><h3>Share a link</h3><p>The whole design lives in the address. Post the link on a forum and others open your exact speaker.</p></article>
<article><h3>Workshop ready</h3><p>A cut list with the sheet layout, a 3D take-apart and a workshop PDF to take to the saw.</p></article>
</div>
</section>

<section id="phone" class="lp-band lp-two">
<div>
<h2>On your phone, in the workshop</h2>
<p class="lp-sub">The whole app works on a phone, not a cut-down version. Install it from the browser and it works offline: check a port length at the saw or a box size in the car park.</p>
<ul class="lp-trust lp-col"><li>Same designs, same links on every device</li><li>Install from the browser, no app store</li><li>Works offline after one visit</li></ul>
</div>
<figure class="lp-phone"><img src="/landing/phone.jpg" alt="${esc(SHOTS.phone.alt)}" width="${SHOTS.phone.w}" height="${SHOTS.phone.h}" loading="lazy"></figure>
</section>

<section id="drivers" class="lp-band lp-two">
<div>
<h2>${fmt(d.drivers)} drivers, ready to simulate</h2>
<p class="lp-sub">Makers' data with permission, plus the openly licensed driver-base: ${d.brands.length} brands and ${fmt(d.prs)} passive radiators, each checked for parameters that agree with each other.</p>
<p class="lp-brands">${top.map((b) => `<a href="${brandPath(b.slug)}">${esc(b.name)}</a>`).join("")}<a class="more" href="/drivers/">and ${d.brands.length - top.length} more</a></p>
<p>Not listed? Type or paste the T/S from a datasheet, open a WinISD file, or measure them from an impedance sweep.</p>
<p><a class="button secondary" href="/drivers/">Browse the drivers</a></p>
</div>
<div class="lp-ts">
<p class="lp-kind">${esc(d.sample.type)}</p>
<h3>${esc(d.sample.name)}</h3>
<dl>${d.sample.ts.map(([k, x]) => `<div><dt>${k}</dt><dd>${esc(x)}</dd></div>`).join("")}</dl>
<a href="${d.sample.href}">Suggested boxes for the ${esc(d.sample.name)} ›</a>
</div>
</section>

<section id="ai" class="lp-band lp-two">
<div>
<h2>Ask your AI assistant, get a real simulation</h2>
<p class="lp-sub">Language models can't do the acoustics on their own. The Speaker Box Genius MCP server gives Claude and other assistants the app's own engine and driver database, running on your computer, and they answer with a share link you can open.</p>
<p><a class="button secondary" href="/mcp/">Set up the MCP server</a></p>
</div>
<div class="lp-mcp">
<p class="lp-kind">Add it to your assistant</p>
<pre><code>npx -y speaker-box-genius mcp</code></pre>
<p class="lp-tsub">Nothing about your designs leaves your computer: it only downloads the public driver database.</p>
</div>
</section>

<section id="learn" class="lp-band">
<h2>Learn as you go</h2>
<p class="lp-sub">Guides with charts drawn by the app, each with an example to open.</p>
<div class="lp-learn">${LEARN.map(([href, label]) => `<a href="${href}">${label}</a>`).join("")}</div>
<p><a href="/guides/">All guides ›</a> · <a href="/calculators/">Quick calculators ›</a></p>
</section>

<section id="start" class="lp-band">
<h2>Start a project</h2>
<div class="lp-start">
<a href="/app/#assistant" data-count="start-driver"><strong>Start with a driver</strong><span>Search ${fmt(d.drivers)} drivers or type its T/S.</span></a>
<a href="/app/#assistant" data-count="start-assistant"><strong>Find a driver for my box</strong><span>Set a size, power and goal; the assistant tries every driver.</span></a>
<a href="#examples"><strong>Open an example</strong><span>Six working designs, from a sealed sub to a 3-way.</span></a>
<a href="/app/" data-count="start-open"><strong>Open the app</strong><span>The live demo, or your last project.</span></a>
</div>
</section>

<section id="faq" class="lp-band lp-faq">
<h2>Questions</h2>
${FAQ.map(([q, a], i) => `<details${i === 0 ? " open" : ""}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("\n")}
<p><a href="/faq/">More questions ›</a></p>
</section>

<section class="lp-band lp-closing">
<h2>Your next speaker starts here</h2>
<p class="lp-sub">Free, no account, nothing to install.</p>
<p class="lp-ctas"><a class="button" href="/app/" data-count="closing-open">Open the app</a><a class="button secondary" href="#examples">Browse examples</a></p>
</section>`;
}

/** The footer's "Follow updates" line. */
export function followLine(d: LandingData): string {
  const rel = d.release ? ` · v${d.release.version}, ${day(d.release.date)}` : "";
  return `<p class="lp-follow">Follow updates: <a href="/changelog/">Changelog</a> · <a href="/changelog/feed.xml">Feed</a> · <a href="${REPO}/releases">GitHub releases</a>${rel}</p>`;
}

/** schema.org for /: the site, the app (free, in a browser) and the questions. No Article. */
export function landingLd(): unknown {
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": `${SITE}/#website`, name: "Speaker Box Genius", alternateName: "speakerboxgenius.com", url: `${SITE}/`, publisher: { "@id": ORG["@id"] } },
      ORG,
      {
        ...APP_LD,
        "@type": "SoftwareApplication",
        description: "Speaker box, crossover and build design in the browser: sealed, ported, passive radiator, bandpass, transmission line and horn boxes, multi-way passive crossovers with off-axis and spinorama, cut lists and 3D.",
        browserRequirements: "Requires JavaScript",
        isPartOf: { "@id": `${SITE}/#website` },
      },
      { "@type": "FAQPage", mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    ],
  };
}

/**
 * The page's script (after the content): the header's "Open the app" appears once the hero's
 * buttons scroll away, and clicks on data-count links are counted (GoatCounter, when it's loaded).
 */
export const LANDING_SCRIPT = `<script>(function(){var c=document.querySelector(".top .button"),h=document.querySelector(".lp-hero .lp-ctas");if(c&&h&&"IntersectionObserver" in window){new IntersectionObserver(function(e){c.classList.toggle("shown",!e[0].isIntersecting)}).observe(h)}document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[data-count]");if(!a)return;try{window.goatcounter&&window.goatcounter.count&&window.goatcounter.count({path:"landing-"+a.getAttribute("data-count"),title:location.pathname,event:true})}catch(x){}})})();</script>`;

/** The page's own styles, on top of the site's (site/build.ts STYLE). */
export const LANDING_STYLE = `
main{max-width:none;padding:0}
.top{position:sticky;top:0;z-index:5;max-width:none;padding-inline:max(1.25rem,calc((100% - 72rem) / 2 + 1.25rem));background:rgb(17 20 26 / .92);backdrop-filter:blur(8px)}
.top>.nav>.button{display:none}.top>.nav>.button.shown{display:inline-block}
@media (max-width:520px){.top:not(:has(.button.shown)) .brand span{display:inline}}
@media (max-width:940px){.nav>a:not(.button){display:none}.nav-menu{display:block}}
main section{max-width:72rem;margin:0 auto;padding:3.2rem 1.25rem}
.lp-band{border-top:1px solid var(--border)}
main h1{font-size:clamp(2rem,4.2vw,3.1rem);line-height:1.12;margin:.3rem 0 1rem;letter-spacing:-.02em}
main h2{font-size:clamp(1.45rem,2.6vw,2rem);line-height:1.2;margin:0 0 .5rem;letter-spacing:-.01em}
main h3{margin:.2rem 0 .4rem;font-size:1.1rem}
.lp-sub{color:var(--muted);max-width:44rem;margin:0 0 1.6rem}
.lp-eyebrow,.lp-kind{color:var(--accent);font-weight:700;font-size:.8rem;letter-spacing:.08em;text-transform:uppercase;margin:0}
.lp-hero{display:grid;grid-template-columns:1fr 1.15fr;gap:2.5rem;align-items:center;padding-top:2.5rem}
.lp-lede{font-size:1.2rem;color:var(--fg);margin:0 0 1.4rem}
.lp-ctas,.lp-row{display:flex;gap:.7rem;flex-wrap:wrap;margin:0 0 1.2rem}
.lp-trust{list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:.4rem 1.1rem;color:var(--muted);font-size:.92rem}
.lp-trust li::before{content:"✓ ";color:var(--accent)}
.lp-col{flex-direction:column}
.lp-video{margin:0}
.lp-video video,.lp-video img{width:100%;height:auto;border-radius:.8rem;border:1px solid var(--border);display:block;background:var(--card)}
.lp-paths{display:grid;grid-template-columns:repeat(5,1fr);gap:1rem}
.lp-steps,.lp-tools{display:grid;grid-template-columns:repeat(3,1fr);gap:1.1rem}
.lp-steps article,.lp-tools article,.lp-ex,.lp-tile,.lp-ts,.lp-mcp,.lp-files li{background:var(--card);border:1px solid var(--border);border-radius:.8rem;padding:1.1rem}
.lp-steps article p:not(.lp-n),.lp-tools p{color:var(--muted);font-size:.95rem;margin:0 0 .8rem}
.lp-steps article{display:flex;flex-direction:column}.lp-steps article>a{margin-top:auto}
.lp-steps img{width:100%;height:auto;border-radius:.5rem;border:1px solid var(--border);margin:.2rem 0 .9rem;display:block}
.lp-n{display:inline-grid;place-items:center;width:1.8rem;height:1.8rem;border-radius:50%;background:rgb(85 185 198 / .15);color:var(--accent);font-weight:700;margin:0}
.lp-examples{display:grid;grid-template-columns:repeat(3,1fr);gap:1.1rem}
main .button:not(.lp-ctas .button){white-space:normal}
.lp-ex{display:flex;flex-direction:column;min-width:0}
.lp-ex h3{margin:.25rem 0 0}
.lp-driver{color:var(--muted);font-size:.88rem;margin:0 0 .6rem}
.lp-spark{width:100%;height:84px;display:block;margin:.2rem 0 .7rem}
.lp-spark .g{stroke:var(--border);stroke-width:1}.lp-spark .d{stroke-dasharray:3 3}
main dl{display:grid;grid-template-columns:1fr 1fr;gap:.45rem .8rem;margin:0 0 .7rem}
main dl div{display:flex;flex-direction:column}
main dt{color:var(--muted);font-size:.78rem}
main dd{margin:0;font-weight:700;font-variant-numeric:tabular-nums}
.lp-chip{align-self:flex-start;font-size:.82rem;font-weight:600;padding:.2rem .6rem;border-radius:1rem;background:rgb(52 211 153 / .12);color:#6ee7b7;margin:0 0 .9rem}
.lp-chip.over{background:rgb(248 113 113 / .14);color:#fca5a5}
.lp-ex .button{margin-top:auto;align-self:stretch}
.lp-guide{font-size:.88rem;margin:.6rem 0 0;align-self:flex-start}
.lp-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:1.1rem;margin-bottom:1rem}
.lp-big{font-size:2.1rem;font-weight:800;margin:0;color:var(--fg);font-variant-numeric:tabular-nums;line-height:1.15}
.lp-tl{margin:0;font-weight:700}.lp-tsub{margin:.2rem 0 0;color:var(--muted);font-size:.88rem}
.lp-word{font-size:1.5rem;line-height:1.25;padding-top:.3rem}
.lp-status{color:#6ee7b7}
.lp-two{display:grid;grid-template-columns:1.2fr 1fr;gap:2rem;align-items:start}
.lp-two>*{min-width:0}
.lp-files{list-style:none;margin:0;padding:0;display:grid;gap:.6rem}
.lp-files li{display:flex;flex-direction:column;padding:.8rem 1rem}
.lp-files span{color:var(--muted);font-size:.9rem}
.lp-brands{display:flex;flex-wrap:wrap;gap:.45rem;margin:0 0 1rem}
.lp-brands a{border:1px solid var(--border);border-radius:1rem;padding:.2rem .7rem;font-size:.88rem;text-decoration:none;color:var(--fg)}
.lp-brands .more{color:var(--muted);border-style:dashed}
.lp-ts dl{grid-template-columns:repeat(4,1fr)}
.lp-mcp pre{overflow-x:auto;background:var(--bg);border:1px solid var(--border);border-radius:.5rem;padding:.6rem .8rem;margin:.6rem 0}
.lp-phone{margin:0;justify-self:center}.lp-phone img{width:260px;height:auto;border-radius:1.6rem;border:6px solid #2a3140;display:block}
.lp-paths a,.lp-learn a,.lp-start a{display:flex;flex-direction:column;gap:.3rem;background:var(--card);border:1px solid var(--border);border-radius:.8rem;padding:1rem;text-decoration:none;color:var(--fg)}
.lp-paths span,.lp-start span{color:var(--muted);font-size:.9rem}
.lp-learn{display:grid;grid-template-columns:repeat(3,1fr);gap:.8rem;margin-bottom:1rem}
.lp-learn a{font-weight:600}
.lp-start{display:grid;grid-template-columns:repeat(4,1fr);gap:1.1rem}
.lp-start a:first-child{border-color:var(--accent)}
.lp-faq{max-width:48rem}
.lp-faq details{border-bottom:1px solid var(--border);padding:.8rem 0}
.lp-faq summary{font-weight:700;cursor:pointer}
.lp-faq details p{color:var(--muted);margin:.5rem 0 0}
.lp-closing{text-align:center}.lp-closing .lp-sub{margin:0 auto 1.4rem}.lp-closing .lp-ctas{justify-content:center}
footer{max-width:72rem}
.lp-follow{color:var(--muted)}
@media (max-width:900px){.lp-hero,.lp-two{grid-template-columns:1fr}.lp-steps,.lp-tools,.lp-examples{grid-template-columns:1fr 1fr}.lp-tiles,.lp-start,.lp-paths,.lp-learn{grid-template-columns:1fr 1fr}}
@media (max-width:640px){
main section{padding:2.2rem 1rem}
.lp-hero{gap:1.4rem;padding-top:1.4rem}
.lp-ctas .button{flex:1;text-align:center}
.lp-steps,.lp-tools,.lp-paths,.lp-learn,.lp-start{grid-template-columns:1fr}
.lp-examples{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;gap:.8rem;margin:0 -1rem;padding:0 1rem .4rem}
.lp-examples .lp-ex{flex:0 0 82%;scroll-snap-align:start}
.lp-tiles{gap:.7rem}.lp-big{font-size:1.6rem}
.lp-ts dl{grid-template-columns:repeat(2,1fr)}
}
@media (max-width:340px){.lp-tile{min-width:0;overflow-wrap:break-word}}
@media (prefers-reduced-motion:reduce){.lp-video video{display:none}.lp-video::after{content:"";display:block;aspect-ratio:${SHOTS.poster.w}/${SHOTS.poster.h};border-radius:.8rem;border:1px solid var(--border);background:url(/landing/poster.jpg) center/cover}}
`;
