import { useEffect, useRef, useState } from "react";
import { imageSubtitle, linkNotes, speakerTable, type ShareTable, type SpeakerShare } from "./shareNotes.ts";
import { lineFoldOf, limitsOf, portLimitOf, type Design } from "./sim.ts";
import { shareSubtitle, shareTitle } from "./formats/csv.ts";
import { canonical, wayCount } from "./speaker.ts";
import { onlyInUse } from "./variants.ts";
import { downloadBlob } from "./formats/download.ts";
import { safeName } from "./formats/types.ts";
import { Icon, type IconName } from "./Icon.tsx";
import {
  ActionRow,
  Button,
  FieldRow,
  Hint,
  Sheet,
  Stack,
  Subheading,
  Switch,
  TextField,
} from "./ui/index.ts";
import "./share.css";
import { foldShapes } from "./foldShapes.ts";
import { cachedMechanics, foldDriverOf } from "./driverMechanics.ts";
import { JobProgress, REPO } from "./components.tsx";
import { fmtQ, fmtVb } from "./units.ts";
import { withExportWidth } from "./chartSize.ts";
import { excursionText } from "./chartProps.ts";
import { encodeStateShort, type AppState } from "./state.ts";
import { openBuildWarnings } from "./buildWarnings.ts";
import { drawQrCard } from "./qrDraw.ts";
import { DIRECTIVITY_CHARTS, SPIN } from "./DirectivityCard.tsx";
import { journeyShared } from "./journey.ts";
import { track } from "./telemetry.ts";

const SITE = "speakerboxgenius.com";

type Row = ShareTable["rows"][number];

const HEAD = [
  "Design",
  "Vb",
  "Fb / Fc",
  "F3",
  "Peak cone",
  "Peak PR",
  "Peak port",
];

/** Summary numbers shared by the forum text and the image. */
function summaryRows(state: AppState, designs: Design[]): Row[] {
  const n = (v: number | null | undefined, unit: string, digits = 1) =>
    v === null || v === undefined || !Number.isFinite(v)
      ? "–"
      : `${v.toFixed(digits)} ${unit}`;
  return designs.map(
    ({ design: d, label, color, vb_l, acting_l, result: r, compare }) => {
      const lim = limitsOf(
        r,
        compare && state.compare ? state.compare.xmax_mm : state.xmax_mm,
        state.highPass.on,
        portLimitOf(state),
      );
      const { x, xpr, vp } = lim;
      const vol =
        d.kind === "bandpass"
          ? `${fmtVb(vb_l, state.settings.units)} + ${fmtQ(d.frontVb_l, "vol", state.settings.units)}`
          : acting_l !== undefined
            ? // Stuffed: the net volume as built → the volume it acts as.
              `${fmtVb(vb_l, state.settings.units).split(" ")[0]} → ${fmtVb(acting_l, state.settings.units)}`
            : fmtVb(vb_l, state.settings.units);
      return {
        name: label,
        color,
        cells: [
          vol,
          n(r.summary.fb ?? r.summary.fc, "Hz"),
          n(r.summary.f3, "Hz"),
          lim.deep
            ? `${excursionText(x, state)} (${excursionText(lim.deep.x_mm, state)} below ${lim.deep.below_hz.toFixed(0)} Hz)`
            : excursionText(x, state),
          excursionText(xpr?.mm, state),
          vp !== null && r.summary.portVelocityAt === "ends"
            ? `${n(vp, "m/s")} at the flares`
            : n(vp, "m/s"),
        ],
        over: [
          false,
          false,
          false,
          lim.over.includes("xmax"),
          lim.over.includes("pr"),
          lim.over.includes("port"),
        ],
      };
    },
  );
}

/** The share's table: a multi-way speaker's ways (with System's results), else the boxes' summary. */
function shareTable(state: AppState, designs: Design[], speaker?: SpeakerShare | null): ShareTable {
  return speaker && wayCount(state) > 1 ? speakerTable(state, speaker) : { head: HEAD, rows: summaryRows(state, designs) };
}

/** Power & DI's key in the image's card header, as the chart's own key. */
const SPIN_KEY = [
  { name: "On axis", color: SPIN.on, dash: "solid" },
  { name: "Listening window", color: SPIN.lw, dash: "solid" },
  { name: "Early reflections", color: SPIN.er, dash: "solid" },
  { name: "Sound power", color: SPIN.sp, dash: "solid" },
  { name: "Predicted in-room", color: SPIN.pir, dash: "dashed" },
  { name: "DI", color: "var(--muted)", dash: "dotted" },
];

/** System's charts for a multi-way speaker's image, first choice first: Power & DI only once it's worked out, else Filter. */
export const SPEAKER_CHARTS = ["system-spl", "system-z", "system-x", "system-spin", "system-filter"];

/** Explains "a → b" volumes when a design is stuffed. */
const STUFFED_NOTE =
  "Vb a → b: the net volume as built → the volume its stuffing makes it act as.";
const anyStuffed = (designs: Design[]) =>
  designs.some((d) => d.acting_l !== undefined);

export function markdownPost(
  state: AppState,
  designs: Design[],
  url: string,
  speaker?: SpeakerShare | null,
): string {
  const { head, rows } = shareTable(state, designs, speaker);
  return [
    `**${shareTitle(state)}** (${shareSubtitle(state)})`,
    "",
    `| ${head.join(" | ")} |`,
    `|${head.map(() => "---").join("|")}|`,
    ...rows.map((r) => `| ${r.name} | ${r.cells.join(" | ")} |`),
    "",
    ...(head === HEAD && anyStuffed(designs) ? [`*${STUFFED_NOTE}*`, ""] : []),
    ...openBuildWarnings(state).map((w) => `*Open: ${w}*`),
    ...(openBuildWarnings(state).length ? [""] : []),
    `[Open the live simulation](${url}) in Speaker Box Genius`,
  ].join("\n");
}

export function bbcodePost(
  state: AppState,
  designs: Design[],
  url: string,
  speaker?: SpeakerShare | null,
): string {
  const table = shareTable(state, designs, speaker);
  const rows = table.rows;
  const multi = table.head !== HEAD;
  return [
    `[b]${shareTitle(state)}[/b] (${shareSubtitle(state)})`,
    "[list]",
    ...(multi ? rows.map((r) => `[*][b]${r.name}[/b]: ${r.cells[0]}, ${r.cells[1]}, crossover ${r.cells[2]}, peak cone ${r.cells[3]}`) : []),
    ...(multi ? [] : rows).map(
      (r) =>
        `[*][b]${r.name}[/b]: Vb ${r.cells[0]}, tuning ${r.cells[1]}, F3 ${r.cells[2]}, peak cone ${r.cells[3]}` +
        (r.cells[4] !== "–" ? `, peak PR ${r.cells[4]}` : "") +
        (r.cells[5] !== "–" ? `, peak port ${r.cells[5]}` : ""),
    ),
    "[/list]",
    ...(!multi && anyStuffed(designs) ? [`[i]${STUFFED_NOTE}[/i]`] : []),
    ...openBuildWarnings(state).map((w) => `[i]Open: ${w}[/i]`),
    `[url=${url}]Open the live simulation in Speaker Box Genius[/url]`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Image
// ---------------------------------------------------------------------------

const STYLE_PROPS = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-opacity",
  "stroke-linejoin",
  "stroke-linecap",
  // Labels have a halo in the card's colour drawn under the text: without paint-order the halo
  // is painted over it, and the label shows as a dark speck (F3, Xmax, chuffing line labels).
  "paint-order",
  "opacity",
  "font-size",
  "font-family",
  "font-weight",
  "text-anchor",
  "dominant-baseline",
] as const;

/** Copy an on-screen chart SVG with its CSS baked in, so it renders identically as an image. */
function standaloneSvg(
  svg: SVGSVGElement,
  width: number,
  height: number,
): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const src = [svg, ...svg.querySelectorAll("*")];
  const dst = [clone, ...clone.querySelectorAll("*")];
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    const target = dst[i] as SVGElement;
    for (const p of STYLE_PROPS) {
      const v = cs.getPropertyValue(p);
      if (v) target.style.setProperty(p, v);
    }
  });
  // React's generated ids contain characters that break url(#…) references outside the page.
  // Edit-mode handles aren't part of the picture.
  clone.querySelectorAll(".handle").forEach((el) => el.remove());
  // The picture's caption is the full title, which already says what the curves are drawn at.
  clone.querySelectorAll(".chart-detail").forEach((el) => el.remove());
  clone.querySelectorAll("[id]").forEach((el, i) => {
    const old = el.id;
    const id = `x${i}`;
    el.id = id;
    clone.querySelectorAll(`[clip-path]`).forEach((ref) => {
      if (ref.getAttribute("clip-path") === `url(#${old})`)
        ref.setAttribute("clip-path", `url(#${id})`);
    });
  });
  // Undo the on-screen size boost for narrow screens: the image is always desktop-sized.
  clone
    .querySelectorAll<SVGElement>("[data-base-fs]")
    .forEach((el) => el.style.setProperty("font-size", el.dataset.baseFs!));
  clone.querySelectorAll<SVGElement>("[data-base-sw]").forEach((el) => {
    el.style.setProperty("stroke-width", el.dataset.baseSw!);
    el.setAttribute("stroke-width", el.dataset.baseSw!);
  });
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  // The cursor (line, dots and its frequency tag) is the viewer's, not the design's.
  clone
    .querySelectorAll(
      "g.cursor, line.cursor, circle.cursor-dot, g.cursor-badge",
    )
    .forEach((el) => el.remove());
  return new XMLSerializer().serializeToString(clone);
}

function loadImage(svgText: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not render a chart"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgText);
  });
}

/** Words into lines no wider than `width` with the context's font. */
function wrapText(
  g: CanvasRenderingContext2D,
  text: string,
  width: number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export async function renderForumImage(
  state: AppState,
  designs: Design[],
  url?: string,
  speaker?: SpeakerShare | null,
): Promise<Blob> {
  const css = getComputedStyle(document.documentElement);
  const col = (name: string, fallback: string) =>
    css.getPropertyValue(name).trim() || fallback;
  const bg = col("--bg", "#f5f5f4");
  const fg = col("--fg", "#1c1917");
  const muted = col("--muted", "#78716c");
  const card = col("--card", "#ffffff");
  const border = col("--border", "#e7e5e4");
  const font =
    getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";

  // Never Build's workshop pack (drawn for paper: black curves) kept off screen.
  const onPage = (sel: string) =>
    [...document.querySelectorAll<HTMLElement>(sel)].filter(
      (f) => !f.closest(".pack-offscreen"),
    );
  const plotted = (f: HTMLElement) => !!f.querySelector("svg[role=img]");
  const multi = !!speaker && wayCount(state) > 1;
  // A multi-way speaker: System's charts for the whole speaker, in SPEAKER_CHARTS' order.
  // Otherwise the charts marked for the image (SPL, excursion, PR excursion, port speed), shown or not.
  const marked = multi
    ? SPEAKER_CHARTS.flatMap((id) =>
        onPage(`figure.chart[data-chart="${id}"]`).filter(plotted).slice(0, 1),
      )
    : onPage("figure.chart[data-forum]");
  const figures = (
    marked.length > 0 ? marked : onPage("figure.chart")
  ).slice(0, 4);
  const W = 1600;
  const pad = 32;
  const colW = (W - pad * 3) / 2;
  // Each chart keeps its own shape (on a phone, or in a narrow window, they're drawn taller,
  // nearly 4:3) at the full column width; a row is as tall as its taller chart. Fitting every
  // chart into the shortest one's height shrank the taller ones to a narrow strip.
  const chartW = colW - 16;
  // Every chart is redrawn at the picture's own width for a moment (never painted), so the
  // picture is the same from a phone, a laptop or a wide screen, then put back as it was.
  const shots = withExportWidth(chartW, () =>
    figures.map((f) => {
      // The plot (role=img), not an icon in the caption (Edit's pencil, ⓘ).
      const svg = f.querySelector<SVGSVGElement>("svg[role=img]");
      const vb = svg?.viewBox.baseVal;
      const r = vb && vb.width > 0 ? vb.height / vb.width : 260 / 640;
      const h = Math.round(
        chartW * Math.min(Number.isFinite(r) ? r : 260 / 640, 470 / 640),
      );
      const head = f.querySelector<HTMLElement>(".chart-title");
      // The header shows the chart's short name; the picture carries its full title.
      const title = (
        f.dataset.title ??
        head?.dataset.fullTitle ??
        head?.textContent ??
        ""
      ).replace(/\s*▾\s*$/, "");
      // Power & DI's key is HTML beside the plot (and not drawn on phones): the image draws its own.
      const key = f.dataset.chart === DIRECTIVITY_CHARTS.spin.id ? SPIN_KEY : [];
      return { h, title, key, svg: svg ? standaloneSvg(svg, chartW, h) : null };
    }),
  );
  // A chart with a key (Power & DI) gets a line for it under its title.
  const KEY_H = 26;
  const chartHs = shots.map((x) => x.h + (x.key.length ? KEY_H : 0));
  const rowHs = Array.from(
    { length: Math.ceil(figures.length / 2) },
    (_, r) => Math.max(chartHs[2 * r] ?? 0, chartHs[2 * r + 1] ?? 0) + 48,
  );
  const rowTop = (r: number) =>
    rowHs.slice(0, r).reduce((a, h) => a + h + pad, 0);
  const { head, rows } = shareTable(state, designs, speaker);
  // Open build warnings under the subtitle, beside the QR code: wrapped to the text's width, four lines at most.
  const qrW = 170;
  const wrapW = W - 2 * pad - (url ? qrW + 40 : 0);
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = `600 18px ${font}`;
  const open = openBuildWarnings(state)
    .flatMap((w) => wrapText(measure, `Open: ${w}`, wrapW))
    .slice(0, 4);
  const openTop = 132;
  // Summary table: each column as wide as its widest entry, a gap of 24–80 px between them.
  const widths = head.map((h, c) => {
    measure.font = `600 18px ${font}`;
    let w = measure.measureText(h).width;
    for (const r of rows) {
      measure.font = `${c === 0 ? 600 : r.over[c - 1] ? 700 : 400} 19px ${font}`;
      w = Math.max(w, measure.measureText(c === 0 ? r.name : r.cells[c - 1]!).width + (c === 0 ? 24 : 0));
    }
    return Math.ceil(w);
  });
  const used = widths.reduce((a, w) => a + w, 0);
  const gapIn = (room: number) => (room - used) / Math.max(1, head.length - 1);
  // Beside the QR code when it fits there (no blank band under the title); else under its corner,
  // so a long last column ("… at the flares") stays clear of it.
  const beside = !url || gapIn(wrapW) >= 24;
  const gap = Math.min(80, Math.max(24, gapIn(beside ? wrapW : W - 2 * pad)));
  const colX = widths.map((_, i) => pad + widths.slice(0, i).reduce((a, w) => a + w + gap, 0));
  const tableTop = Math.max(
    beside ? 140 : 248,
    open.length ? openTop + open.length * 28 + 36 : 0,
  );
  const rowH = 34;
  // The charts start under the QR code's card either way (16 + its 206 px).
  const chartsTop = Math.max(tableTop + rowH * (rows.length + 1) + 30, url ? 250 : 0);
  // Folded transmission lines and horns: a side view each, in a row under the charts.
  const folds = designs
    .filter((d) => !d.compare)
    .flatMap((d) => {
      if (d.design.kind !== "line") return [];
      try {
        return [{ d, f: lineFoldOf(d.design, state.volume.wall_mm) }];
      } catch {
        return [];
      }
    })
    .slice(0, 4);
  const foldsTop = chartsTop + rowTop(rowHs.length);
  const foldBlock = 300;
  const H = foldsTop + (folds.length > 0 ? foldBlock + pad : 0) + 50;

  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = W * scale;
  canvas.height = H * scale;
  const g = canvas.getContext("2d")!;
  g.scale(scale, scale);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Header, with a QR code to the live design in the top-right corner.
  const qr = 170;
  // Too long for a QR code: no card; the link in the post still works.
  if (url) drawQrCard(g, url, W - pad - qr, 20, qr, scale, font);
  g.fillStyle = fg;
  g.font = `700 34px ${font}`;
  const textW = W - 2 * pad - (url ? qr + 40 : 0);
  g.fillText(shareTitle(state), pad, 58, textW);
  g.fillStyle = muted;
  g.font = `400 20px ${font}`;
  g.fillText(imageSubtitle(state, designs), pad, 92, textW);

  g.font = `600 18px ${font}`;
  g.fillStyle = muted;
  head.forEach((h, i) => g.fillText(h, colX[i]!, tableTop));
  rows.forEach((r, ri) => {
    const y = tableTop + rowH * (ri + 1);
    g.fillStyle = r.color;
    g.fillRect(colX[0]!, y - 14, 14, 14);
    g.font = `600 19px ${font}`;
    g.fillText(r.name, colX[0]! + 24, y);
    r.cells.forEach((c, ci) => {
      g.fillStyle = r.over[ci] ? "#dc2626" : fg;
      g.font = `${r.over[ci] ? 700 : 400} 19px ${font}`;
      g.fillText(c, colX[ci + 1]!, y);
    });
  });

  // Open build warnings
  open.forEach((w, i) => {
    g.fillStyle = col("--warn", "#b45309");
    g.font = `600 18px ${font}`;
    g.fillText(w, pad, openTop + i * 28 + 18, textW);
  });

  // Charts
  for (let i = 0; i < figures.length; i++) {
    const shot = shots[i]!;
    if (!shot.svg) continue;
    const x = pad + (i % 2) * (colW + pad);
    const row = Math.floor(i / 2);
    const y = chartsTop + rowTop(row);
    g.fillStyle = card;
    g.strokeStyle = border;
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(x, y, colW, rowHs[row]!, 12);
    g.fill();
    g.stroke();
    g.fillStyle = fg;
    g.font = `600 18px ${font}`;
    g.fillText(shot.title, x + 16, y + 30, colW - 32);
    // The key on its own line under the title.
    g.font = `400 14px ${font}`;
    let kx = x + 16;
    for (const k of shot.key) {
      g.strokeStyle = k.color.startsWith("var(") ? col(k.color.slice(4, -1), fg) : k.color;
      g.lineWidth = 2;
      g.setLineDash(k.dash === "dashed" ? [5, 3] : k.dash === "dotted" ? [1.5, 2.5] : []);
      g.beginPath();
      g.moveTo(kx, y + 51);
      g.lineTo(kx + 18, y + 51);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = muted;
      g.fillText(k.name, kx + 24, y + 56);
      kx += 24 + g.measureText(k.name).width + 14;
    }
    const img = await loadImage(shot.svg);
    g.drawImage(img, x + 8, y + 40 + (shot.key.length ? KEY_H : 0), chartW, shot.h);
  }

  // Folded lines
  const foldW = (W - pad * (folds.length + 1)) / Math.max(folds.length, 1);
  folds.forEach(({ d, f }, i) => {
    const x = pad + i * (foldW + pad);
    const y = foldsTop;
    g.fillStyle = card;
    g.strokeStyle = border;
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(x, y, foldW, foldBlock, 12);
    g.fill();
    g.stroke();
    g.fillStyle = d.color;
    g.fillRect(x + 16, y + 18, 14, 14);
    g.fillStyle = fg;
    g.font = `600 18px ${font}`;
    g.fillText(`${d.label}: folded`, x + 38, y + 31, foldW - 54);
    g.fillStyle = muted;
    g.font = `400 16px ${font}`;
    const o = f.outside;
    g.fillText(
      `${Math.round(o.width / 10)} × ${Math.round(o.height / 10)} × ${Math.round(o.depth / 10)} cm (W × H × D), ${f.runs.length} runs`,
      x + 16,
      y + foldBlock - 16,
      foldW - 32,
    );
    // Side view, front on the left, scaled into the block.
    const boxH = foldBlock - 90;
    const k = Math.min(boxH / o.height, (foldW - 60) / o.depth);
    const ox = x + (foldW - o.depth * k) / 2;
    const oy = y + 48;
    for (const r of foldShapes(
      f,
      state.volume.wall_mm,
      foldDriverOf(state, cachedMechanics(state.driverOrigin)),
    )) {
      g.fillStyle =
        r.kind === "inner"
          ? card
          : r.kind === "driver" || r.kind === "mouth" || r.kind === "chamber"
            ? d.color
            : muted;
      g.globalAlpha =
        r.kind === "outer"
          ? 0.55
          : r.kind === "mouth"
            ? 0.6
            : r.kind === "chamber"
              ? 0.15
              : 1;
      g.fillRect(
        ox + r.x * k,
        oy + r.y * k,
        Math.max(1, r.w * k),
        Math.max(1, r.h * k),
      );
    }
    g.globalAlpha = 1;
  });

  // Footer
  g.fillStyle = muted;
  g.font = `400 18px ${font}`;
  g.fillText(
    `Live, editable simulation: ${url ? "scan the code or use " : ""}the link in the post · ${SITE}`,
    pad,
    H - 20,
  );
  g.textAlign = "right";
  g.fillText("Made with Speaker Box Genius", W - pad, H - 20);

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("PNG failed"))),
      "image/png",
    ),
  );
}

// ---------------------------------------------------------------------------
// Share window
// ---------------------------------------------------------------------------

/** The Share button in the header and its window. The window also opens from the menu and the phone's Share card (`open`). */
export function ShareButton(props: {
  state: AppState;
  designs: Design[];
  /** `all`: with the crossover variants that aren't in use too. */
  shareUrl: (all?: boolean) => string;
  notify: (msg: string) => void;
  onExport: () => void;
  open: boolean;
  /** The charts for the image are on screen (false while the screen behind is still switching to them). */
  ready?: boolean;
  /** A multi-way speaker's System results: its image and posts cover every way. */
  speaker?: SpeakerShare | null;
  /** How far the link's smoothed file copies move the sum (dB), when the speaker has measured files. */
  linkShift?: number | null;
  setOpen: (open: boolean) => void;
}) {
  const { open, setOpen } = props;
  return (
    <div className="share">
      <Button
        className="share-button"
        icon="share"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        title="Link, forum posts and image"
      >
        <span className="share-label">Share</span>
      </Button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Share design"
        className="share-window"
        footer={
          <ActionRow align="between" className="share-foot">
            <span className="share-foot-text">
              Need CSV, WinISD or LTspice files?
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setOpen(false);
                props.onExport();
              }}
            >
              Save &amp; Export
            </Button>
          </ActionRow>
        }
      >
        <ShareBody {...props} />
      </Sheet>
    </div>
  );
}

const canCopyImage = () =>
  typeof ClipboardItem !== "undefined" &&
  typeof navigator.clipboard?.write === "function";
const touchFirst = () =>
  typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;

/** Rendered only while the window is open (Sheet), so the image is made fresh each time. */
function ShareBody(props: {
  state: AppState;
  designs: Design[];
  /** `all`: with the crossover variants that aren't in use too. */
  shareUrl: (all?: boolean) => string;
  notify: (msg: string) => void;
  ready?: boolean;
  speaker?: SpeakerShare | null;
  linkShift?: number | null;
}) {
  const { state, designs } = props;
  /** The project keeps other crossovers (#587): the link has the one in use, or all of them. */
  const hasOthers = !!canonical(state).speaker.variants;
  const [all, setAll] = useState(false);
  const [link, setLink] = useState(() => props.shareUrl());
  const [png, setPng] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  const [imgError, setImgError] = useState("");
  const [done, setDone] = useState("");
  const timer = useRef(0);
  const name = safeName(shareTitle(state));

  const ready = props.ready !== false;
  useEffect(() => {
    if (!ready) return;
    if (designs.length === 0) return setImgError("Nothing to show yet.");
    let live = true;
    void (async () => {
      try {
        // Always the short link: it keeps the QR code small enough to scan from a forum post.
        const short =
          location.origin +
          location.pathname +
          "#" +
          (await encodeStateShort(all ? state : onlyInUse(state)));
        const blob = await renderForumImage(state, designs, short, props.speaker);
        if (live) setPng(blob);
      } catch (e) {
        if (live)
          setImgError(`Couldn't make the image: ${(e as Error).message}`);
      }
    })();
    return () => {
      live = false;
      clearTimeout(timer.current);
    };
    // Made once per opening (once its charts are on screen), from the design as it was then.
  }, [ready, all]);

  useEffect(() => {
    if (!png) return;
    const url = URL.createObjectURL(png);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [png]);

  /** "✓ Copied" on the button that was pressed, for 2 s. */
  const flash = (key: string) => {
    setDone(key);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDone(""), 2000);
  };

  const copy = async (key: string, text: string, what: string) => {
    track("share_used", {
      action: key === "md" ? "markdown" : key === "bb" ? "bbcode" : "link",
    });
    journeyShared();
    try {
      await navigator.clipboard.writeText(text);
      flash(key);
    } catch {
      prompt(`Copy the ${what}:`, text);
    }
  };

  const copyImage = async () => {
    track("share_used", { action: "image_copy" });
    journeyShared();
    if (!png) return;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": png }),
      ]);
      flash("img");
    } catch {
      props.notify("This browser won't copy images: download the PNG instead.");
    }
  };

  const nativeShare = async () => {
    track("share_used", { action: "native" });
    journeyShared();
    const text =
      wayCount(state) > 1
        ? `${shareTitle(state)}: speaker design in Speaker Box Genius`
        : `${state.driverName}: box simulation in Speaker Box Genius`;
    const file = png
      ? new File([png], `${name}.png`, { type: "image/png" })
      : null;
    const withFile =
      file && navigator.canShare?.({ files: [file] }) ? { files: [file] } : {};
    try {
      await navigator.share({
        title: shareTitle(state),
        text,
        url: link,
        ...withFile,
      });
    } catch {
      /* cancelled */
    }
  };

  const label = (key: string, icon: IconName, text: string) => (
    <>
      <Icon name={done === key ? "check" : icon} />
      {done === key ? "Copied" : text}
    </>
  );

  return (
    <>
      <Stack gap="6">
        {typeof navigator.share === "function" && touchFirst() && (
          <Button className="share-native" onClick={nativeShare}>
            <Icon name="share" />
            Share to an app…
          </Button>
        )}

        <Stack gap="2">
          <Subheading level={4}>Live link</Subheading>
          <div className="share-link-row">
            <TextField
              readOnly
              value={link}
              aria-label="Link to this design"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              className="share-copy-inline"
              onClick={() => copy("link", link, "link")}
            >
              {label("link", "link", "Copy link")}
            </Button>
          </div>
          <Hint>
            Opens exactly what you see: every driver value, box and setting.
          </Hint>
          {hasOthers && (
            <>
              <FieldRow label="Include the other variants">
                {(id) => (
                  <Switch
                    id={id}
                    checked={all}
                    onChange={(v) => {
                      setAll(v);
                      setLink(props.shareUrl(v));
                    }}
                  />
                )}
              </FieldRow>
              <Hint>On, the link carries the saved variants and Before tune too, and gets longer.</Hint>
            </>
          )}
          {linkNotes(state, link, props.linkShift).length > 0 && (
            <Hint>{linkNotes(state, link, props.linkShift).join(" ")}</Hint>
          )}
        </Stack>

        <Stack gap="2">
          <Subheading level={4}>Forum image</Subheading>
          <div className="share-preview">
            {preview ? (
              <img
                src={preview}
                alt="The image to post: summary table, charts and a QR code to the live design"
              />
            ) : imgError ? (
              <Hint>{imgError}</Hint>
            ) : (
              <JobProgress label={ready ? "Drawing the image" : "Working out the speaker's charts"} done={0} total={0} />
            )}
          </div>
          <ActionRow>
            <Button
              disabled={!png}
              onClick={() => {
                if (!png) return;
                track("share_used", { action: "image_download" });
                journeyShared();
                downloadBlob(png, `${name}.png`);
              }}
            >
              <Icon name="download" />
              Download PNG
            </Button>
            {canCopyImage() && (
              <Button disabled={!png} onClick={copyImage}>
                {label("img", "image", "Copy image")}
              </Button>
            )}
          </ActionRow>
        </Stack>

        <Stack gap="2">
          <Subheading level={4}>Copy forum post</Subheading>
          <ActionRow>
            <Button
              onClick={() =>
                copy("md", markdownPost(state, designs, link, props.speaker), "Reddit post")
              }
            >
              {label("md", "markdown", "Reddit")}
            </Button>
            <Button
              onClick={() =>
                copy("bb", bbcodePost(state, designs, link, props.speaker), "diyAudio post")
              }
            >
              {label("bb", "bbcode", "diyAudio")}
            </Button>
          </ActionRow>
          <Hint>
            Post the image, then paste the text under it: the text has the
            numbers and the live link.
          </Hint>
        </Stack>
      </Stack>
      {/* Phones: the main action stays in reach at the bottom of the window. */}
      <div className="share-copy-bar">
        <Button variant="primary" onClick={() => copy("link", link, "link")}>
          {label("link", "link", "Copy link")}
        </Button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Bug reports
// ---------------------------------------------------------------------------

/** Short browser and OS description, e.g. "Chrome 142 on Windows, 1400×900". */
export function browserInfo(): string {
  const ua = navigator.userAgent;
  // Order matters: Edge also says "Chrome", and Chrome also says "Safari".
  const browsers: [string, RegExp][] = [
    ["Edge", /Edg\/(\d+)/],
    ["Firefox", /Firefox\/(\d+)/],
    ["Chrome", /Chrome\/(\d+)/],
    ["Safari", /Version\/(\d+).*Safari/],
  ];
  const hit = browsers
    .map(([name, re]) => [name, re.exec(ua)?.[1]] as const)
    .find(([, v]) => v);
  const systems: [string, RegExp][] = [
    ["iOS", /iPhone|iPad/],
    ["Android", /Android/],
    ["Windows", /Windows/],
    ["macOS", /Mac OS X/],
    ["Linux", /Linux/],
  ];
  const os = systems.find(([, re]) => re.test(ua))?.[0] ?? "unknown OS";
  return `${hit ? `${hit[0]} ${hit[1]}` : "Unknown browser"} on ${os}, ${innerWidth}×${innerHeight}`;
}

/** New-issue link with the bug form's share-link and browser fields filled in. */
export function reportUrl(shareUrl: string): string {
  const q = new URLSearchParams({
    template: "bug.yml",
    browser: browserInfo(),
  });
  // GitHub refuses very long addresses; a huge design is better pasted by hand.
  if (shareUrl.length < 6000) q.set("link", shareUrl);
  return `${REPO}/issues/new?${q}`;
}
