/**
 * The usage event for Build crossover (`crossover_built`): sent once per build, when it's clear whether the
 * parts were kept: at the next build, on a share or an export, or as the page is left.
 */
import { setBuilt, takeBuilt, type Built } from "./builtCrossover.ts";
import { onLeft, onTracked, track } from "./telemetry.ts";

const settle = () => {
  const e = takeBuilt();
  if (e) track("crossover_built", e);
};

export function noteBuilt(b: Built): void {
  settle();
  setBuilt(b);
}

onTracked(["share_used", "export_done"], settle);
onLeft(settle);
