/** How often a dragged drive slider updates the project (and so every chart): at most once per this many ms. */
export const DRIVE_COMMIT_MS = 150;

export interface Throttle<T> {
  /** A new value: passed on at once if the last one went out at least `ms` ago, else held for the next slot. */
  push(v: T): void;
  /** Pass on a held value now (the drag ended). */
  flush(): void;
  /** Drop a held value. */
  cancel(): void;
}

export interface Clock {
  now(): number;
  set(fn: () => void, ms: number): unknown;
  clear(id: unknown): void;
}

const realClock: Clock = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/** Leading and trailing throttle: the first value goes out at once, the last one always arrives. */
export function throttle<T>(send: (v: T) => void, ms: number, clock: Clock = realClock): Throttle<T> {
  let last = -Infinity;
  let held: { v: T } | null = null;
  let timer: unknown = null;
  const out = () => {
    if (timer !== null) clock.clear(timer);
    timer = null;
    if (!held) return;
    const { v } = held;
    held = null;
    last = clock.now();
    send(v);
  };
  return {
    push(v) {
      held = { v };
      const wait = last + ms - clock.now();
      if (wait <= 0) out();
      else if (timer === null) timer = clock.set(out, wait);
    },
    flush: out,
    cancel() {
      if (timer !== null) clock.clear(timer);
      timer = null;
      held = null;
    },
  };
}
