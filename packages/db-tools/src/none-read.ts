/**
 * For the website importers: a run that read no drivers at all is a site that changed, not a
 * brand with no drivers, so the run fails (the report is still written). `read` counts every
 * product whose values were read and passed the checks, unchanged ones too.
 */
export function failIfNoneRead(brand: string, read: number): void {
  if (read > 0) return;
  console.error(`::error::${brand}: no drivers found on the pages read (has the site's layout changed?). Nothing was imported.`);
  process.exitCode = 1;
}
