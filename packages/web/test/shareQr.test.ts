import { test } from "node:test";
import assert from "node:assert/strict";
import { drawQrCard } from "../src/qrDraw.ts";

/** A canvas context that only counts what is drawn on it. */
function counting() {
  const drawn: string[] = [];
  const g = new Proxy({} as Record<string, unknown>, {
    get: (o, k) => (k in o ? o[k as string] : (...a: unknown[]) => void (/^fill/.test(String(k)) && drawn.push(k === "fillText" ? String(a[0]) : String(k)))),
  });
  return { g: g as unknown as CanvasRenderingContext2D, drawn };
}

test("the share picture's QR code: a card, its modules and the line under it", () => {
  const { g, drawn } = counting();
  drawQrCard(g, "https://speakerboxgenius.com/app/#z=abc", 900, 20, 170, 2, "Inter");
  assert.equal(drawn[0], "fill");
  assert.ok(drawn.filter((d) => d === "fillRect").length > 200);
  assert.equal(drawn.at(-1), "Scan: live design");
});

test("#1652: a link too long for a QR code draws nothing, not an empty white card", () => {
  const { g, drawn } = counting();
  drawQrCard(g, `https://speakerboxgenius.com/app/#z=${"A".repeat(3400)}`, 900, 20, 170, 2, "Inter");
  assert.deepEqual(drawn, []);
});
