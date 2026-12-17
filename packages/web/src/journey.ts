/**
 * The next-step line on the way view (#915): what a design needs next, worked out from the project
 * and a few facts of this visit. Nothing here is stored in the project or the link.
 *
 * The steps: 1 compare boxes · 2 see it at your power · 3 protect the driver · 4 choose the box to
 * build · 5 build the cabinet · 6 share. Step 1 is done as soon as the way has a box, so the line
 * starts at 2.
 */
export type JourneyStep = 2 | 3 | 4 | 5 | 6;

export interface JourneyFacts {
  /** Boxes on for the lowest way. */
  boxes: number;
  /** The driver's rated power while the drive is still near 1 W (sim.ts lowDrive); null once it was raised. */
  lowDriveRated: number | null;
  /** Open over-limit issues in Checks for the box being built (accepted ones don't count). */
  over: number;
  /** The box in the speaker was picked by hand. */
  picked: boolean;
  /** Build was opened in this visit. */
  buildSeen: boolean;
  /** "Hide the steps" was pressed, or a project in this browser was shared or exported. */
  hidden: boolean;
}

export interface JourneyNext {
  step: JourneyStep;
  text: string;
}

export const JOURNEY_STEPS = 6;

/** The step to show, or null when there is nothing to say (no box yet, hidden, or done). */
export function journeyOf(f: JourneyFacts): JourneyNext | null {
  if (f.hidden || f.boxes < 1) return null;
  if (f.lowDriveRated !== null && f.lowDriveRated > 0) return { step: 2, text: `See it at your power: set the drive to the rated ${f.lowDriveRated} W` };
  if (f.over > 0) return { step: 3, text: "Protect the driver: open the fix in Checks" };
  if (f.boxes > 1 && !f.picked) return { step: 4, text: "Choose the box to build" };
  if (!f.buildSeen) return { step: 5, text: "Build the cabinet" };
  return { step: 6, text: "Share or export" };
}

/** What step 3 needs of a Checks issue. */
export interface JourneyIssue {
  tone: string;
  state: string;
  alt?: boolean;
  designIds?: string[];
}

/**
 * Open over-limit issues that stand between the design and a box that is safe at this drive:
 * the picked box's own; while the boxes are still compared, none as soon as one box is clean
 * (the fix card's "clean at 250 W"). An issue that names no box counts for every box.
 */
export function overFor(issues: readonly JourneyIssue[], boxIds: readonly string[], picked: string | null): number {
  const open = issues.filter((i) => i.tone === "over" && !i.alt && i.state !== "accepted");
  const of = (id: string) => open.filter((i) => !i.designIds || i.designIds.includes(id)).length;
  if (picked !== null && boxIds.includes(picked)) return of(picked);
  if (boxIds.length === 0) return open.length;
  return Math.min(...boxIds.map(of));
}

// ---- This browser's two notes: hidden by hand, and "a project here reached Share" ----

const HIDDEN = "sbg.journey-hidden";
const SHARED = "sbg.journey-shared";

const store = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

const listeners = new Set<() => void>();
// Kept in memory too, so the line goes away at once where storage is blocked.
let off = false;

export function journeyHidden(): boolean {
  if (off) return true;
  try {
    const s = store();
    return s !== null && (s.getItem(HIDDEN) !== null || s.getItem(SHARED) !== null);
  } catch {
    return false;
  }
}

const note = (key: string) => {
  off = true;
  try {
    store()?.setItem(key, "1");
  } catch {
    // Private mode or storage blocked: hidden for this visit only.
  }
  for (const l of listeners) l();
};

/** "Hide the steps": for good, in this browser. */
export const hideJourney = () => note(HIDDEN);
/** A share option or an export was used: the steps have done their job in this browser. */
export const journeyShared = () => note(SHARED);

export function onJourneyChange(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** Tests only: forget the in-memory note. */
export const resetJourney = () => {
  off = false;
};
