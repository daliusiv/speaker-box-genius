/** Where a slider's thumb stands, in percent of its track (0 to 100). */
export function sliderFill(min: number, max: number, value: number): number {
  return max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
}
