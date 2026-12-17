import { useRef } from "react";

/**
 * useMemo that survives an interrupted render. A deferred render (useDeferredValue) that an urgent
 * update interrupts throws its useMemo results away and recomputes them when it restarts; for the
 * System view's sums that meant a drag or typing never let the simulation finish. This keeps the
 * last result in a ref, which every attempt shares, and reuses it while the inputs are the same.
 */
export function useKeptMemo<T>(fn: () => T, deps: readonly unknown[]): T {
  const kept = useRef<{ deps: readonly unknown[]; value: T } | null>(null);
  const k = kept.current;
  if (k && k.deps.length === deps.length && k.deps.every((d, i) => Object.is(d, deps[i]))) return k.value;
  const value = fn();
  kept.current = { deps, value };
  return value;
}

/**
 * useKeptMemo for a result only needed while `on` (System's sums while System is open, Build's
 * workshop-pack sum while Build is). Off, it returns null but keeps the last result, so going back
 * to the tab with the project unchanged reuses it instead of running the whole speaker again: that
 * re-run was most of the time a System or Build tab switch took.
 */
export function useKeptWhile<T>(on: boolean, fn: () => T, deps: readonly unknown[]): T | null {
  const kept = useRef<{ deps: readonly unknown[]; value: T } | null>(null);
  if (!on) return null;
  const k = kept.current;
  if (k && k.deps.length === deps.length && k.deps.every((d, i) => Object.is(d, deps[i]))) return k.value;
  const value = fn();
  kept.current = { deps, value };
  return value;
}
