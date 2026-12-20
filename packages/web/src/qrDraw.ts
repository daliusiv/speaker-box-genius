import { encodeQr } from "@sbg/engine";

/** QR code as a standalone SVG string (black on white, 4-module quiet zone). */
export function qrSvg(text: string, sizePx = 160): string {
  const m = encodeQr(text, "M");
  const n = m.length + 8;
  let d = "";
  m.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/**
 * The share picture's QR code: a white card with the code, `size` px square at (x, y) with its quiet
 * zone, and "Scan: live design" under it. Modules snap to whole device pixels so phone cameras read
 * them reliably. Draws nothing when the link is too long for a code.
 */
export function drawQrCard(g: CanvasRenderingContext2D, url: string, x: number, y: number, size: number, scale: number, font: string) {
  let m: boolean[][];
  try {
    m = encodeQr(url, "M");
  } catch {
    return;
  }
  g.fillStyle = "#fff";
  g.beginPath();
  g.roundRect(x - 8, y - 4, size + 16, size + 36, 12);
  g.fill();
  const n = m.length + 8;
  const unit = Math.max(1, Math.floor((size * scale) / n)) / scale;
  const total = unit * n;
  const ox = x + (size - total) / 2;
  const oy = y + (size - total) / 2;
  g.fillStyle = "#000";
  m.forEach((row, r) =>
    row.forEach((dark, c) => {
      if (dark) g.fillRect(ox + (c + 4) * unit, oy + (r + 4) * unit, unit, unit);
    }),
  );
  g.fillStyle = "#090a0f";
  g.font = `600 15px ${font}`;
  g.textAlign = "center";
  g.fillText("Scan: live design", x + size / 2, y + size + 22);
  g.textAlign = "left";
}
