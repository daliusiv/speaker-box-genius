import { test } from "node:test";
import assert from "node:assert/strict";
import { keepShown, showRow } from "../src/keepShown.ts";

/**
 * keepShown (Checks' scroll helper, #1540 nit 1): shows the opened row, again whenever what's above
 * it changes size, and stops after 2 s or once the user scrolls the list. The DOM is stubbed: the
 * helper only uses closest / scrollIntoView / children / listeners, rAF, ResizeObserver and timers.
 */
type Listener = () => void;

function fakeDom(opts: { rowHeight?: number; listHeight?: number; sheet?: boolean } = {}) {
  const frames = new Map<number, () => void>();
  let nextFrame = 1;
  const observers: { cb: () => void; watched: unknown[]; on: boolean }[] = [];
  const g = globalThis as Record<string, unknown>;
  const saved = { raf: g.requestAnimationFrame, caf: g.cancelAnimationFrame, ro: g.ResizeObserver };
  g.requestAnimationFrame = (cb: () => void) => (frames.set(nextFrame, cb), nextFrame++);
  g.cancelAnimationFrame = (id: number) => void frames.delete(id);
  g.ResizeObserver = class {
    o: (typeof observers)[number];
    constructor(cb: () => void) {
      this.o = { cb, watched: [], on: true };
      observers.push(this.o);
    }
    observe(e: unknown) {
      this.o.watched.push(e);
    }
    disconnect() {
      this.o.on = false;
    }
  };
  const listeners = new Map<string, Listener>();
  const list = {
    clientHeight: opts.listHeight ?? 400,
    addEventListener: (e: string, f: Listener) => listeners.set(e, f),
    removeEventListener: (e: string, f: Listener) => listeners.get(e) === f && listeners.delete(e),
  };
  const fixCard = {};
  const body = { ...(opts.sheet ? {} : list), children: [fixCard, {}] };
  const scrolls: ScrollIntoViewOptions[] = [];
  const row = {
    offsetHeight: opts.rowHeight ?? 40,
    closest: (sel: string) => (sel === ".ui-sheet-body" ? (opts.sheet ? list : null) : sel === ".ck-body" ? body : null),
    scrollIntoView: (o: ScrollIntoViewOptions) => scrolls.push(o),
  } as unknown as HTMLElement;
  const flush = () => {
    const due = [...frames.values()];
    frames.clear();
    for (const f of due) f();
  };
  const resize = () => observers.filter((o) => o.on).forEach((o) => o.cb());
  const restore = () => {
    g.requestAnimationFrame = saved.raf;
    g.cancelAnimationFrame = saved.caf;
    g.ResizeObserver = saved.ro;
  };
  return { row, scrolls, flush, resize, listeners, observers, fixCard, restore };
}

test("showRow: a row taller than the list starts at its top, else it scrolls the least", () => {
  const short = fakeDom();
  showRow(short.row);
  assert.deepEqual(short.scrolls, [{ block: "nearest" }]);
  short.restore();
  const tall = fakeDom({ rowHeight: 600, listHeight: 400, sheet: true });
  showRow(tall.row);
  assert.deepEqual(tall.scrolls, [{ block: "start" }]);
  tall.restore();
  showRow(null); // no row: nothing to do, no throw
});

test("keepShown: shows the row on the next frame and again when what's above it resizes (#1540 nit 1)", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const d = fakeDom();
  try {
    const stop = keepShown(d.row);
    assert.equal(d.scrolls.length, 0, "not before the frame");
    d.flush();
    assert.equal(d.scrolls.length, 1);
    // It watches the children of the list (the fix card above the row), not the scrolling box.
    assert.ok(d.observers[0]!.watched.includes(d.fixCard));
    // Two resizes in one frame: one scroll.
    d.resize();
    d.resize();
    d.flush();
    assert.equal(d.scrolls.length, 2);
    stop();
  } finally {
    d.restore();
  }
});

test("keepShown: stops after 2 s", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const d = fakeDom();
  try {
    keepShown(d.row);
    d.flush();
    t.mock.timers.tick(1999);
    d.resize();
    d.flush();
    assert.equal(d.scrolls.length, 2, "still keeping it shown at 1.999 s");
    t.mock.timers.tick(1);
    d.resize();
    d.flush();
    assert.equal(d.scrolls.length, 2, "nothing after 2 s");
    assert.equal(d.listeners.size, 0, "its listeners are gone");
  } finally {
    d.restore();
  }
});

for (const e of ["wheel", "touchstart", "pointerdown", "keydown"]) {
  test(`keepShown: stops once the user scrolls the list (${e})`, (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const d = fakeDom({ sheet: e === "touchstart" });
    try {
      keepShown(d.row);
      d.listeners.get(e)!();
      d.flush();
      d.resize();
      d.flush();
      assert.equal(d.scrolls.length, 0, "the pending frame is cancelled and resizes are ignored");
      assert.equal(d.listeners.size, 0);
    } finally {
      d.restore();
    }
  });
}

test("keepShown: no row → a no-op stop", () => {
  const stop = keepShown(null);
  assert.doesNotThrow(stop);
});
