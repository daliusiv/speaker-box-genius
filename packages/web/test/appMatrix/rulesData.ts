/**
 * The app matrix's data rule (#1576, plan G: rule 42). Every importer that writes over a file it
 * wrote before passes it through `keepExisting` (db-tools dayton.ts; import-wdr, driverbase and
 * issue-to-driver skip a file that's there). So a re-import is modelled per record: the importer
 * reads the same page again and gives everything the page holds, and none of what comes from
 * elsewhere. `keepExisting` must then give the file back byte for byte: traced curves, data-files
 * links, reviewers' notes, contributed sizes and sources, a verified status, descriptive notes and
 * the maker-sheet corrections (corrections.ts, the #1254 T-018 / #1099 fixes), in the file's key order.
 */
import { readdirSync, readFileSync } from "node:fs";
import { keepExisting, DESCRIPTIVE_NOTE } from "../../../db-tools/src/dayton.ts";
import { FIT_NOTE } from "../../../db-tools/src/fits.ts";
import { CORRECTIONS } from "../../../db-tools/src/corrections.ts";
import type { Driver, PassiveRadiator } from "../../../schema/src/index.ts";

export const DATA_RULES = ["reimport"] as const;
export type DataRule = (typeof DATA_RULES)[number];

type Rec = Driver | PassiveRadiator;

/** What one re-import leaves out of the importer's output, by name (a record is re-imported once per way that applies). */
interface Drop {
  name: string;
  applies: (old: Rec) => boolean;
  /** Takes out of `fresh` (a copy of the file) what the importer doesn't give. */
  take: (fresh: Rec, old: Rec) => void;
}

const isExtra = (x: Rec["sources"][number]) => x.kind !== "datasheet" || /issue #\d+/i.test(x.note ?? "");

/** What `keepExisting` adds back, each left out on its own and all of them at once (drawings, reviews and the data-files link are separate runs). The traced curves and contributed sources are left out of every one. */
const DROPS: Drop[] = [
  { name: "traced curves", applies: (o) => "traced" in o && !!o.traced, take: () => {} },
  { name: "data-files link", applies: (o) => "files" in o && !!o.files?.length, take: (f) => delete (f as Driver).files },
  { name: "reviewer's note", applies: (o) => !!o.plausibility_note, take: (f) => delete f.plausibility_note },
  { name: "verified status", applies: (o) => o.status === "verified", take: (f) => (f.status = "community") },
  {
    name: "descriptive note",
    applies: (o) => DESCRIPTIVE_NOTE.test(o.notes ?? ""),
    take: (f) => {
      const rest = f.notes!.replace(DESCRIPTIVE_NOTE, "").trim();
      if (rest) f.notes = rest;
      else delete f.notes;
    },
  },
  {
    // Sizes read off a drawing or sent with a form come after the page's own (drawings.ts adds them at the end).
    name: "sizes from elsewhere",
    applies: (o) => Object.keys(o.physical ?? {}).length > 0,
    take: (f) => {
      const p = f.physical as Record<string, unknown>;
      const keys = Object.keys(p);
      for (const k of keys.slice(Math.floor(keys.length / 2))) delete p[k];
    },
  },
  {
    // A fit to the maker's data files (fits.ts): the page gives its own Le and none of the fitted values.
    name: "fitted values",
    applies: (o) => "ts" in o && FIT_NOTE.test(o.notes ?? ""),
    take: (f) => {
      const ts = (f as Driver).ts as unknown as Record<string, number>;
      if (ts.le_mh !== undefined) ts.le_mh *= 2;
      for (const k of ["l2_mh", "r2_ohm", "mms_g", "bl"]) delete ts[k];
      f.notes = `${f.notes!.replace(FIT_NOTE, "").trim()} No Mms, Cms or Vas on the product page: listed as files only (the maker's FRD/ZMA), not simulated.`.trim();
    },
  },
  {
    // A value the maker's page states wrong (corrections.ts): the page gives the wrong one again.
    name: "maker's page wrong again",
    applies: (o) => "ts" in o && !!CORRECTIONS[`${o.brand}/${o.model}`],
    take: (f) => {
      const ts = (f as Driver).ts as unknown as Record<string, number>;
      for (const k of Object.keys(CORRECTIONS[`${f.brand}/${f.model}`]!.ts)) ts[k] = (ts[k] ?? 1) * 10;
    },
  },
];

const text = (r: Rec) => JSON.stringify(r, null, 2) + "\n";

/** The first line where two files differ, for the report. */
function firstDiff(a: string, b: string): string {
  const x = a.split("\n");
  const y = b.split("\n");
  const i = x.findIndex((l, k) => l !== y[k]);
  return `line ${i + 1}: was ${JSON.stringify(x[i]?.trim())}, now ${JSON.stringify(y[i]?.trim())}`;
}

/** Rule 42 for one record file: every re-import that applies to it gives the file back as it is. */
export function reimport(file: string, raw: string): string[] {
  const old = JSON.parse(raw) as Rec;
  // A file the database tools didn't write (hand-formatted) isn't the re-import's to keep.
  if (text(old) !== raw) return [];
  const out: string[] = [];
  const all: Drop = { name: "all of them", applies: () => true, take: (f, o) => DROPS.filter((d) => d.applies(o)).forEach((d) => d.take(f, o)) };
  const drops = DROPS.filter((d) => d.applies(old));
  for (const d of drops.length > 1 ? [...drops, all] : drops) {
    const fresh = JSON.parse(raw) as Rec;
    // Traced curves come from their own workflow, measurements and submissions from people: never from an importer.
    delete (fresh as Driver).traced;
    fresh.sources = fresh.sources.filter((x) => !isExtra(x));
    d.take(fresh, old);
    keepExisting(fresh, JSON.parse(raw));
    const now = text(fresh);
    if (now !== raw) out.push(`${file}, ${d.name}: ${firstDiff(raw, now)}`);
  }
  return out;
}

/** Rule 42 over every driver and passive radiator in the database. Returns [record id, what broke] per broken record, and the count checked. */
export function reimportAll(): { broken: [string, string][]; checked: number } {
  const broken: [string, string][] = [];
  let checked = 0;
  for (const tree of ["drivers", "passive-radiators"]) {
    const root = new URL(`../../../../${tree}/`, import.meta.url);
    for (const brand of readdirSync(root, { withFileTypes: true })) {
      if (!brand.isDirectory()) continue;
      for (const f of readdirSync(new URL(`${brand.name}/`, root))) {
        if (!f.endsWith(".json") || f.startsWith("_")) continue;
        checked++;
        const id = `${tree}/${brand.name}/${f.replace(/\.json$/, "")}`;
        for (const b of reimport(id, readFileSync(new URL(`${brand.name}/${f}`, root), "utf8"))) broken.push([id, b]);
      }
    }
  }
  return { broken, checked };
}
