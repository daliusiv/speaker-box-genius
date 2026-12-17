/** System's level helpers (#791). */

/** Where a way's excursion (% of Xmax, at the drive) last passes Xmax going down in frequency, up to 2 kHz: the highest such frequency, or null. */
export function xmaxBelowHz(f: ArrayLike<number>, pct: ArrayLike<number>): number | null {
  let hz: number | null = null;
  for (let k = 0; k < f.length; k++) if (pct[k]! > 100 && f[k]! <= 2000) hz = f[k]!;
  return hz;
}
