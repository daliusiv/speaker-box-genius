/**
 * A maker's ZIP of response and impedance files (Dayton, for one, ships the FRD and ZMA zipped):
 * the on-axis response and the impedance it holds, so the user needn't unzip it first.
 */
import { unzipSync } from "fflate";

export interface ZipPick {
  frd: { name: string; text: string } | null;
  zma: { name: string; text: string } | null;
  /** Other response files left out (off-axis angles, near field…), by name. */
  others: string[];
}

const base = (p: string) => p.split("/").pop()!;

/** Most response / impedance files read from one ZIP, and most bytes they may expand to in total. */
export const ZIP_MAX_FILES = 500;
export const ZIP_MAX_BYTES = 64 * 1024 * 1024;

/**
 * The .frd / .zma / .txt files in a ZIP, each under 2 MB. A crafted ZIP (thousands of entries, or
 * sizes that lie) could otherwise expand to gigabytes and crash the tab: past ZIP_MAX_FILES files or
 * ZIP_MAX_BYTES in total it throws, like a damaged ZIP does.
 */
export function unzipCurveFiles(bytes: Uint8Array): Record<string, Uint8Array> {
  let count = 0;
  let total = 0;
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (f.name.startsWith("__MACOSX/") || !/\.(frd|zma|txt)$/i.test(f.name) || f.originalSize >= 2_000_000) return false;
      count += 1;
      total += f.originalSize;
      if (count > ZIP_MAX_FILES || total > ZIP_MAX_BYTES) throw new Error("ZIP holds too many or too large files");
      return true;
    },
  });
  // The sizes above come from the ZIP's own headers: check what really came out too.
  let real = 0;
  for (const b of Object.values(files)) real += b.byteLength;
  if (real > ZIP_MAX_BYTES) throw new Error("ZIP holds too many or too large files");
  return files;
}
/** An on-axis file's name: "0deg", "0°", "_0.frd", Dayton's "@0.frd", "on axis", "0 degree"… */
const ON_AXIS = /(^|[^0-9])0\s*(deg|°|degree)|[_\- @]0\.frd$|on[\s_-]?axis/i;

export function curvesFromZip(bytes: Uint8Array): ZipPick {
  const files = unzipCurveFiles(bytes);
  const dec = new TextDecoder();
  const names = Object.keys(files).sort((a, b) => a.localeCompare(b));
  const frds = names.filter((n) => /\.frd$/i.test(n));
  const zmas = names.filter((n) => /\.zma$/i.test(n));
  // Text files named for what they hold, when there are no .frd/.zma.
  if (!frds.length) frds.push(...names.filter((n) => /\.txt$/i.test(n) && /frd|spl|freq|response/i.test(base(n))));
  if (!zmas.length) zmas.push(...names.filter((n) => /\.txt$/i.test(n) && /zma|imp/i.test(base(n))));
  const frd = frds.find((n) => ON_AXIS.test(base(n))) ?? frds[0] ?? null;
  const zma = zmas[0] ?? null;
  const pick = (n: string | null) => (n ? { name: base(n), text: dec.decode(files[n]!) } : null);
  return { frd: pick(frd), zma: pick(zma), others: frds.filter((n) => n !== frd).map(base) };
}

/** Every response file in a ZIP (a polar set): .frd, and .txt not named for impedance; impedance files listed apart. */
export function responsesFromZip(bytes: Uint8Array): { responses: { name: string; text: string }[]; skipped: string[] } {
  const files = unzipCurveFiles(bytes);
  const dec = new TextDecoder();
  const responses: { name: string; text: string }[] = [];
  const skipped: string[] = [];
  for (const n of Object.keys(files).sort((a, b) => a.localeCompare(b))) {
    if (/\.zma$/i.test(n) || (/\.txt$/i.test(n) && /zma|imp/i.test(base(n)))) skipped.push(base(n));
    else responses.push({ name: base(n), text: dec.decode(files[n]!) });
  }
  return { responses, skipped };
}
