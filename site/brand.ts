/**
 * Redraws the app icons and the site's share image (packages/web/public) from SVG, in the
 * theme's colours, with headless Chrome (site/og.ts). Run it after changing the colours:
 *
 *   node --experimental-strip-types site/brand.ts
 *
 * The curves in the share image are a real simulation: the Dayton Audio DSA215-8 in its
 * suggested sealed, ported and passive radiator boxes (as on its driver page).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { designDriver, loadDb, prCandidate } from "./drivers.ts";
import { markSvg } from "./mark.ts";
import { findChrome, Rasterizer } from "./og.ts";

const PUBLIC = join(import.meta.dirname, "..", "packages", "web", "public");
export const BRAND = {
  canvas: "#11141a",
  card: "#1a1e26",
  border: "#282d37",
  fg: "#e6e9ef",
  muted: "#8b93a3",
  accent: "#4ed7e9",
  draw: "#fb923c",
};
/** The app canvas (packages/web/src/styles.css --bg) and the manifest's background_color. */
const APP_BG = "#10141b";
const FONT = "Inter, 'Segoe UI', Roboto, 'DejaVu Sans', Arial, sans-serif";

const stops = (from: string, to: string) => `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>`;
const SHADES = `<defs>
<linearGradient id="logo-card" x1="0" y1="0" x2="0" y2="1">${stops("#2c3447", "#1b202c")}</linearGradient>
<linearGradient id="logo-cabinet" x1="0" y1="0" x2="0.5" y2="1">${stops("#4c546c", "#2b3043")}</linearGradient>
<linearGradient id="logo-edge" x1="0" y1="0" x2="0" y2="1">${stops("#7c86a3", "#3a4056")}</linearGradient>
<linearGradient id="logo-ring" x1="0" y1="0" x2="0" y2="1">${stops("#ff8d33", "#f0640a")}</linearGradient>
<linearGradient id="logo-cone" x1="0" y1="0" x2="0" y2="1">${stops("#11141c", "#353c50")}</linearGradient>
<radialGradient id="logo-dome" cx="0.38" cy="0.3" r="0.8">${stops("#f1f4f9", "#99a2b6")}</radialGradient>
<radialGradient id="logo-shadow"><stop offset="0.55" stop-color="#05070a" stop-opacity="0.65"/><stop offset="1" stop-color="#05070a" stop-opacity="0"/></radialGradient>
</defs>`;

/**
 * The app icon: the same speaker with soft shading, on a card, for large sizes.
 * `inset` shrinks the drawing for maskable icons (whose edges get cropped to any shape);
 * `rounded` gives the card rounded corners (off for iOS, which rounds it itself).
 * `card` replaces the card's shading with one colour: the maskable icon uses the app background
 * (the manifest's background_color), since Android's start screen shows it unmasked on that colour.
 */
export function logoSvg(size: number, o: { rounded?: boolean; inset?: number; card?: string } = {}): string {
  const k = (1 - (o.inset ?? 0)) * (size / 512);
  const off = (size - 512 * k) / 2;
  const r = o.rounded === false ? 0 : 112 * (size / 512);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
${SHADES}
<rect width="${size}" height="${size}" rx="${r}" fill="${o.card ?? "url(#logo-card)"}"/>
<g transform="translate(${off} ${off}) scale(${k}) translate(256 256) scale(0.94) translate(-256 -254)">
<ellipse cx="256" cy="440" rx="158" ry="36" fill="url(#logo-shadow)"/>
<rect x="117.5" y="55.5" width="277" height="397" rx="40" fill="url(#logo-cabinet)" stroke="url(#logo-edge)" stroke-width="3"/>
<circle cx="256" cy="141" r="51" fill="#1a1e28"/>
<circle cx="256" cy="141" r="37" fill="url(#logo-dome)"/>
<circle cx="256" cy="317" r="112" fill="#151922"/>
<circle cx="256" cy="317" r="92" fill="none" stroke="url(#logo-ring)" stroke-width="32"/>
<circle cx="256" cy="317" r="69" fill="url(#logo-cone)"/>
<circle cx="256" cy="317" r="35" fill="url(#logo-dome)"/>
</g>
</svg>`;
}

/** The site's own share image: the logo, the name, what it does, and a response chart. */
export function siteCardSvg(curves: { color: string; label: string; points: [number, number][] }[]): string {
  const W = 1200;
  const H = 630;
  const cx = 640, cy = 200, cw = 470, ch = 230;
  const fMin = 10, fMax = 500, dbMin = -30, dbMax = 5;
  const x = (f: number) => cx + (Math.log(f / fMin) / Math.log(fMax / fMin)) * cw;
  const y = (db: number) => cy + ((dbMax - db) / (dbMax - dbMin)) * ch;
  const grid = [
    ...[10, 30, 100, 300, 500].map((f) => `<line x1="${x(f).toFixed(1)}" x2="${x(f).toFixed(1)}" y1="${cy}" y2="${cy + ch}"/>`),
    ...[0, -10, -20, -30].map((d) => `<line x1="${cx}" x2="${cx + cw}" y1="${y(d).toFixed(1)}" y2="${y(d).toFixed(1)}"/>`),
  ].join("");
  const ticks = [
    [10, "10"],
    [30, "30"],
    [100, "100"],
    [500, "500 Hz"],
  ]
    .map(([f, t]) => `<text x="${x(f as number).toFixed(1)}" y="${cy + ch + 30}" text-anchor="middle" class="ax">${t}</text>`)
    .join("");
  const paths = curves
    .map((c) => {
      let d = "";
      let pen = false;
      for (const [f, v] of c.points) {
        if (f < fMin || f > fMax || !(v >= dbMin)) {
          pen = false;
          continue;
        }
        d += `${pen ? "L" : "M"}${x(f).toFixed(1)} ${y(Math.min(v, dbMax)).toFixed(1)}`;
        pen = true;
      }
      return `<path d="${d}" fill="none" stroke="${c.color}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`;
    })
    .join("");
  const legend = curves
    .map((c, i) => `<g transform="translate(${cx + [0, 135, 275][i]!} ${cy + ch + 70})"><rect y="-4" width="34" height="6" rx="3" fill="${c.color}"/><text x="46" y="4" class="leg">${c.label}</text></g>`)
    .join("");
  const icon = logoSvg(132).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>text{font-family:${FONT};fill:${BRAND.fg}}.ax{fill:${BRAND.muted};font-size:20px}.leg{font-size:22px;fill:${BRAND.fg}}</style>
<rect width="100%" height="100%" fill="${BRAND.canvas}"/>
<g transform="translate(64 100)">${icon}</g>
<text x="64" y="328" font-size="72" font-weight="800">Speaker Box</text>
<text x="64" y="408" font-size="72" font-weight="800">Genius</text>
<text x="64" y="468" font-size="30" fill="${BRAND.muted}" style="fill:${BRAND.muted}">Sealed, ported and passive radiator</text>
<text x="64" y="508" font-size="30" style="fill:${BRAND.muted}">boxes, simulated in your browser.</text>
<text x="64" y="552" font-size="30" font-weight="700" style="fill:${BRAND.accent}">Share a live design with a link.</text>
<rect x="${cx - 36}" y="${cy - 84}" width="${cw + 72}" height="${ch + 196}" rx="24" fill="${BRAND.card}" stroke="${BRAND.border}" stroke-width="2"/>
<text x="${cx}" y="${cy - 38}" font-size="26" font-weight="700">Relative response</text>
<g stroke="${BRAND.border}" stroke-width="2">${grid}</g>
${ticks}
${paths}
${legend}
</svg>`;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const chrome = findChrome();
  if (!chrome) throw new Error("No Chrome found (set CHROME_PATH)");
  const db = loadDb();
  const page = designDriver(db.drivers.find((e) => e.id === "dayton-audio/dsa215-8")!, db.passiveRadiators.map(prCandidate))!;
  const names: Record<string, string> = { sealed: "Sealed", vented: "Ported", pr: "Passive radiator" };
  const curves = page.designs.map((d) => ({
    color: d.color,
    label: names[d.design.kind] ?? d.design.kind,
    points: Array.from(d.result.freq, (f, i) => [f, d.result.spl[i]! - d.result.summary.referenceSpl] as [number, number]),
  }));
  const r = await Rasterizer.start(chrome);
  try {
    const png = (svg: string, size: number) => r.image(svg, { width: size, height: size, format: "png" });
    writeFileSync(join(PUBLIC, "icons", "icon-512.png"), await png(logoSvg(512), 512));
    writeFileSync(join(PUBLIC, "icons", "icon-192.png"), await png(logoSvg(192), 192));
    writeFileSync(join(PUBLIC, "icons", "favicon-32.png"), await png(markSvg(32), 32));
    // The website header shows this one, sharp on any screen.
    writeFileSync(join(PUBLIC, "icons", "logo.svg"), markSvg(32));
    // iOS rounds the corners itself; maskable icons get cropped to the platform's shape.
    writeFileSync(join(PUBLIC, "icons", "apple-touch-icon.png"), await png(logoSvg(180, { rounded: false }), 180));
    writeFileSync(join(PUBLIC, "icons", "icon-maskable-512.png"), await png(logoSvg(512, { rounded: false, inset: 0.25, card: APP_BG }), 512));
    writeFileSync(join(PUBLIC, "og-image.png"), await r.image(siteCardSvg(curves), { width: 1200, height: 630, format: "png" }));
    console.log("Wrote the icons and og-image.png");
  } finally {
    await r.close();
  }
}
