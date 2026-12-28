import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./load.ts";

/**
 * An importer's report: `<slug>-import-report.md` in the repo root (the pull request's text), and the
 * workflow run's summary. The tests set `REPORT_DIR`, so they never touch a real run's report.
 */
export function writeReport(slug: string, report: string): void {
  writeFileSync(join(process.env.REPORT_DIR ?? REPO_ROOT, `${slug}-import-report.md`), report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
}
