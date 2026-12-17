import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { markSvg } from "./mark.ts";

const ROOT = join(import.meta.dirname, "..");
const shapes = (svg: string) => (svg.match(/<(?:rect|circle)[^>]*>/g) ?? []).map((s) => s.replace("strokeWidth", "stroke-width").replace(/\s*\/>$/, ""));

test("the app's logo and the website's are the same drawing", () => {
  const tsx = readFileSync(join(ROOT, "packages/web/src/Logo.tsx"), "utf8");
  const logo = tsx.slice(tsx.indexOf("export function Logo("), tsx.indexOf("export function UseIcon("));
  assert.equal(shapes(markSvg(32)).length, 4);
  assert.deepEqual(shapes(logo), shapes(markSvg(32)));
  assert.equal(readFileSync(join(ROOT, "packages/web/public/icons/logo.svg"), "utf8"), markSvg(32), "run site/brand.ts after changing the logo");
});
