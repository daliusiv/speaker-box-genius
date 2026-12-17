/**
 * Validate the driver and passive radiator database.
 *
 *   pnpm validate:db                  # the real database
 *   pnpm validate:db docs/examples    # any folder with drivers/ and passive-radiators/
 */
import { resolve } from "node:path";
import { loadDatabase, REPO_ROOT } from "./load.ts";

/** Above this a tweeter's Le (mH) is almost certainly a semi-inductance or a measurement at the wrong frequency. */
const TWEETER_LE_MAX_MH = 0.3;

const arg = process.argv[2];
const base = arg ? resolve(process.cwd(), arg) : REPO_ROOT;
const db = loadDatabase(base);

for (const w of db.warnings) console.warn(`⚠️  ${w}`);
for (const e of db.errors) console.error(`❌ ${e}`);

// Tweeter checks (warnings, not errors): a dome's coil inductance is a few hundredths of a mH,
// and a tweeter with no Vas, Cms or Mms only plays its files (the app can't simulate it).
for (const t of db.drivers.filter((e) => e.data.type === "tweeter")) {
  const ts = t.data.ts as unknown as Record<string, number | undefined>;
  if ((ts.le_mh ?? 0) > TWEETER_LE_MAX_MH) console.warn(`⚠️  ${t.file}: Le ${ts.le_mh} mH is very high for a tweeter: check it (an impedance fit gives the coil's L2/R2 model).`);
  if (!(ts.vas_l || ts.cms_mm_per_n || ts.mms_g)) console.warn(`⚠️  ${t.file}: no Vas, Cms or Mms: it plays its files only.`);
}

const flagged = [...db.drivers, ...db.passiveRadiators].filter((e) => e.flags.length > 0);
for (const e of flagged) for (const f of e.flags) console.warn(`🔎 ${e.file}: ${f.message}`);

console.log(
  `\n${db.drivers.length} drivers, ${db.passiveRadiators.length} passive radiators, ${db.brands.size} brands` +
    ` — ${db.errors.length} errors, ${db.warnings.length} warnings, ${flagged.length} to check (pnpm db:review)`,
);

if (db.errors.length > 0) process.exit(1);
