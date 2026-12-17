import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SENS_TITLE } from "../src/library.ts";
import { columnsForRole } from "../src/wayStyle.ts";

// The driver picker's columns (Library.tsx), by key, in order.
const COLUMNS = ["name", "size", "ohms", "fs", "qts", "ebp", "vas", "xmax", "vd", "pe"].map((key) => ({ key }));
const SENS = { key: "sens" };
const keys = (role: Parameters<typeof columnsForRole>[1]) => columnsForRole(COLUMNS, role, SENS).map((c) => c.key);

test("tweeter and super-tweeter pickers show Sens dB in place of EBP, Vas and Vd (#1128)", () => {
  for (const role of ["tweeter", "supertweeter"] as const) assert.deepEqual(keys(role), ["name", "size", "ohms", "fs", "qts", "sens", "xmax", "pe"], role);
});

test("woofer, mid and main-driver pickers keep their columns", () => {
  for (const role of ["woofer", "subwoofer", "mid", "midbass", "fullrange", "driver", undefined] as const) assert.deepEqual(keys(role), COLUMNS.map((c) => c.key), String(role));
});

test("the Sens dB column: its label, title, one decimal, sortable and wide like EBP", () => {
  assert.equal(SENS_TITLE, "Sensitivity at 2.83 V / 1 m: the datasheet's figure, else worked out from T/S");
  const src = readFileSync(new URL("../src/Library.tsx", import.meta.url), "utf8");
  assert.match(src, /key: "sens", label: "Sens dB", sort: \(r\) => r\.sens_db, cell: \(r\) => fmt\(r\.sens_db, 1\), num: true, wide: true, title: SENS_TITLE/);
  assert.match(src, /key: "ebp", label: "EBP"[^\n]*wide: true/);
});
