/**
 * CSV cells for files opened in Excel, Sheets or LibreOffice (#1217). A text cell starting with
 * `=`, `+`, `-`, `@`, a tab or a carriage return would be read as a formula, so it gets a leading
 * `'`; plain numbers stay as they are. Cells with a comma, quote or line break are quoted.
 */
export function csvCell(s: string, always = false): string {
  const t = /^[\t\r]/.test(s) || (/^[=+\-@]/.test(s) && !Number.isFinite(Number(s))) ? `'${s}` : s;
  return always || /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
