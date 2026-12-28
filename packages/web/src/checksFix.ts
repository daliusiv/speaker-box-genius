/**
 * Checks' fix planner (plan: Smarter Checks, #845): the issues that come from how hard the
 * speaker is driven share one amplifier and one input filter, so they get one fix. For the boxes
 * that count it finds the drive every limit holds at ("clean up to"), tries a subsonic high-pass
 * (each box simulated again with it) and picks what clears every red drive issue for the fewest
 * dB. A cheap fix is offered as one tap; a dear one means the box, not the drive, is the limit.
 *
 * Every limit grows with the drive's amplitude, so a lower drive needs no new simulation.
 */
import { isDriveIssue, isOpen, type CheckedIssue } from "./checks.ts";
import { DEEP_ALLOW, type LimitKind, type Limits } from "./sim.ts";

/** A fix that costs more than this (dB) isn't offered as one tap: the box is the limit. */
export const CHEAP_DB = 3;

/** One box that counts, against its limits now and with the candidate high-pass. */
export interface FixBox {
  /** `<way id>:<design id>`, as in its issues' ids. */
  key: string;
  name: string;
  color?: string;
  xmax_mm: number;
  now: Limits;
  /** With the candidate high-pass (null: not simulated yet, or there is no candidate). */
  hp: Limits | null;
  /** What the high-pass takes off this box's output at its F3 (dB, ≥ 0). */
  hpLoss_db: number;
  /** The drive scale the amplifier runs out at with this box (its limits in Settings, after the filters and EQ). Absent: no limit set. */
  amp?: number;
  /** The same with the candidate high-pass, which also cuts a boost below it. */
  hpAmp?: number;
  /** Limit kinds the user accepted on this box: they don't hold the drive down. */
  ignore?: ReadonlySet<string>;
}

export interface FixInput {
  boxes: readonly FixBox[];
  /** The high-pass to try (Hz): the subsonic filter when it's off, a higher one when it's on but low. Null: none to try. */
  hp_hz: number | null;
  /** Whether the candidate runs are in (false: only the drive is known yet). */
  ready: boolean;
}

export type FixStep = "highpass" | "drive";
export interface FixOption {
  steps: FixStep[];
  /** The drive's amplitude scale (≤ 1; 1 = unchanged). */
  scale: number;
  hp_hz: number | null;
  /** What it gives up (dB): the drive lowered, plus the high-pass's loss at F3. */
  cost_db: number;
  /** The amplifier's limit sets the scale, not the box. */
  amp?: true;
}

export interface FixPlan {
  /** fix: one tap; limit: the box is the limit; clear: nothing over. */
  kind: "fix" | "limit" | "clear";
  /** The cheapest option that clears every red drive issue (null when nothing is over). */
  best: FixOption | null;
  /** Lowering the drive alone, when that isn't the best option. */
  driveOnly: FixOption | null;
  /** With nothing over: how far the drive can go (amplitude scale ≥ 1; Infinity when no limit is known). */
  cleanScale: number;
  /** The box that holds the drive down most. */
  worst: FixBox | null;
  ready: boolean;
}

const KINDS: readonly LimitKind[] = ["xmax", "pr", "port", "air"];

/**
 * The drive scale (amplitude) a box's limits all hold at: > 1 with headroom, < 1 when over,
 * Infinity when it has no limit to reach. The cone's travel below the checked range (no
 * high-pass) counts at its allowance, as the deep-bass zone does.
 */
export function cleanScaleOf(l: Limits, xmax_mm: number, ignore: ReadonlySet<string> = new Set()): number {
  let worst = 0;
  for (const k of KINDS) if (!ignore.has(k)) worst = Math.max(worst, l.ratios[k]);
  if (l.below && xmax_mm > 0 && !ignore.has("xmax_below")) worst = Math.max(worst, l.below.mm / (DEEP_ALLOW * xmax_mm));
  return worst > 0 ? 1 / worst : Infinity;
}

const db = (scale: number) => -20 * Math.log10(scale);
const capped = (scale: number) => Math.min(1, scale);

/** The amplifier's limit comes before this scale (a hair's tolerance: a drive set right at the limit isn't past it). */
const pastAmp = (scale: number, amp: number | undefined): amp is number => amp !== undefined && scale > amp * 1.0005;
/** The lowest of the boxes' amplifier limits (undefined with none). */
const lowestAmp = (amps: readonly (number | undefined)[]): number | undefined => {
  const set = amps.filter((a) => a !== undefined);
  return set.length ? Math.min(...set) : undefined;
};
/** A scale held to what the amplifier can give, and whether that is what sets it. */
const held = (scale: number, amp: number | undefined): { scale: number; amp?: true } => (pastAmp(scale, amp) ? { scale: amp, amp: true } : { scale });

/** The plan for the boxes that count (null with none). */
export function planFix(input: FixInput): FixPlan | null {
  const { boxes } = input;
  if (!boxes.length) return null;
  const nowOf = (b: FixBox) => cleanScaleOf(b.now, b.xmax_mm, b.ignore);
  const worst = boxes.reduce((a, b) => (nowOf(b) < nowOf(a) ? b : a));
  const now = nowOf(worst);
  if (now >= 1) return { kind: "clear", best: null, driveOnly: null, cleanScale: now, worst: null, ready: true };
  // Each option is held to the amplifier before they are compared.
  const low = held(now, lowestAmp(boxes.map((b) => b.amp)));
  const drive: FixOption = { steps: ["drive"], ...low, hp_hz: null, cost_db: db(low.scale) };
  let best = drive;
  const tried = input.hp_hz !== null && input.ready && boxes.every((b) => b.hp !== null);
  if (tried) {
    const { scale, ...by } = held(capped(Math.min(...boxes.map((b) => cleanScaleOf(b.hp!, b.xmax_mm, b.ignore)))), lowestAmp(boxes.map((b) => b.hpAmp)));
    const loss = Math.max(0, ...boxes.map((b) => b.hpLoss_db));
    const hp: FixOption = { steps: scale < 1 ? ["highpass", "drive"] : ["highpass"], scale, ...by, hp_hz: input.hp_hz, cost_db: db(scale) + loss };
    // The high-pass has to earn its place: clearly cheaper than lowering the drive alone.
    if (hp.cost_db < drive.cost_db - 0.1) best = hp;
  }
  return {
    kind: best.cost_db <= CHEAP_DB ? "fix" : "limit",
    best,
    driveOnly: best === drive ? null : drive,
    cleanScale: now,
    worst,
    ready: input.hp_hz === null || tried,
  };
}

/**
 * Of the candidate high-passes (one FixInput each, same boxes), the one whose fix gives up least
 * (#914). Within 0.1 dB the one that keeps more of the drive wins, then the lower filter. While
 * the runs are still coming, or when no high-pass beats lowering the drive, the first (lowest).
 */
export function pickFixInput(inputs: readonly FixInput[]): FixInput | null {
  if (!inputs.length) return null;
  let pick: { input: FixInput; best: FixOption } | null = null;
  for (const input of inputs) {
    const best = input.ready ? planFix(input)?.best : null;
    if (!best || !best.steps.includes("highpass")) continue;
    if (!pick || best.cost_db < pick.best.cost_db - 0.1 || (Math.abs(best.cost_db - pick.best.cost_db) <= 0.1 && best.scale > pick.best.scale + 1e-9)) pick = { input, best };
  }
  return pick?.input ?? inputs[0]!;
}

/** Boxes being compared: the drive each is clean up to, now and with the candidate high-pass. */
export function compareClean(input: FixInput): { box: FixBox; now: number; hp: number | null }[] {
  return input.boxes.map((box) => ({
    box,
    now: cleanScaleOf(box.now, box.xmax_mm, box.ignore),
    hp: input.hp_hz !== null && box.hp ? cleanScaleOf(box.hp, box.xmax_mm, box.ignore) : null,
  }));
}

/** What a high-pass takes off a box's output at `f3` (dB, ≥ 0): the two runs' SPL there. */
export function hpLossDb(freq: ArrayLike<number>, before: ArrayLike<number>, after: ArrayLike<number>, f3: number | null | undefined): number {
  if (!f3 || !(f3 > 0) || freq.length === 0) return 0;
  let i = 0;
  for (let k = 1; k < freq.length; k++) if (Math.abs(freq[k]! - f3) < Math.abs(freq[i]! - f3)) i = k;
  const d = before[i]! - after[i]!;
  return Number.isFinite(d) ? Math.max(0, d) : 0;
}

// ---------------------------------------------------------------------------
// The card: the plan in words
// ---------------------------------------------------------------------------

/** A button on the fix card; the screen binds `id` to what it does. */
export interface FixCardAction {
  id: "fix_first" | "fix_drive" | "fix_design";
  label: string;
  /** The option to apply (fix_first, fix_drive). */
  option?: FixOption;
  primary?: boolean;
}

export interface FixCard {
  kind: "fix" | "limit" | "compare" | "clear";
  /** The card's small heading. */
  label: string;
  head: string;
  lines: string[];
  /** A quieter last line. */
  note?: string;
  /** Boxes being compared: the drive each is clean up to. */
  rows?: { key: string; name: string; color?: string; now: string; hp: string | null }[];
  /** The compare table's second column ("with a 25 Hz high-pass"). */
  hpHead?: string;
  actions: FixCardAction[];
  /** The high-pass runs are still to come: what's shown may change. */
  busy: boolean;
}

export interface FixCardContext {
  input: FixInput;
  /** Some way's boxes are still being compared (none picked for the speaker). */
  comparing: boolean;
  /** The drive at an amplitude scale, in the user's unit, as applying it would set it. */
  drive: (scale: number) => string;
  driveNow: string;
  /** A high-pass is already on (the candidate raises it). */
  hpOn: boolean;
  /** The lowest box's F3 now and with the candidate high-pass (Hz). */
  f3?: [number | null | undefined, number | null | undefined];
  /** Red drive issues open now. */
  overCount: number;
  /** The issue that holds the drive down most, and its design fix if it has one. */
  worst?: { title: string; where?: string; fix?: string };
  ways: number;
  /** A multi-way speaker (a passive crossover): a high-pass can only go before its amplifier. */
  passive?: boolean;
  /** One way with a known rating: the drive scale (amplitude) at the driver's rated power (#1109). "Clean up to" never passes it silently. */
  ratedScale?: number;
  /** Red rows open in Checks that aren't about the drive (a port that can't fit…): the card then grades the drive only (#1128). */
  otherOver?: number;
}

/** Red rows open in Checks that aren't about the drive: counted, not accepted, tone over, not a drive limit (#1128). */
export const otherOverCount = (issues: readonly CheckedIssue[]) => new Set(issues.filter((i) => isOpen(i) && !i.alt && i.tone === "over" && !isDriveIssue(i)).map((i) => i.mergeKey ?? i.id)).size;

const dB = (v: number) => `${v.toFixed(1)} dB`;
const hpWords = (hz: number, on: boolean) => (on ? `Raise the high-pass to ${hz} Hz` : `Add a ${hz} Hz high-pass`);

/** An option in words: "Add a 25 Hz high-pass and drive at 200 W", "Lower the drive to 120 W". */
export function optionText(o: FixOption, c: Pick<FixCardContext, "drive" | "hpOn">): string {
  const hp = o.steps.includes("highpass") && o.hp_hz !== null ? hpWords(o.hp_hz, c.hpOn) : null;
  const drive = o.steps.includes("drive") ? c.drive(o.scale) : null;
  if (hp && drive) return `${hp} and drive at ${drive}`;
  return hp ?? `Lower the drive to ${drive}`;
}

/** The card for a plan (null: nothing to say, no box simulated). */
export function fixCardOf(c: FixCardContext): FixCard | null {
  const { input } = c;
  const plan = planFix(input);
  if (!plan) return null;
  const amp = lowestAmp(input.boxes.map((b) => b.amp));
  const ampHolds = plan.best?.amp === true;
  const tried = input.hp_hz !== null && input.ready;
  if (c.comparing) {
    const rows = compareClean(input);
    if (rows.every((r) => r.now >= 1)) return clearCard(Math.min(...rows.map((r) => r.now)), c, amp);
    const text = (scale: number, amp?: number) =>
      pastAmp(scale, amp) && !pastRated(amp, c) ? `${c.drive(amp)} (amplifier)` : pastRated(scale, c) ? `${c.drive(c.ratedScale!)} (rated)` : Number.isFinite(scale) ? c.drive(scale) : "any";
    // With an amplifier limit set the filter must also raise a figure in the table, which stops at the amplifier or the rated power (#1927).
    const shown = (scale: number, amp: number | undefined) => Math.min(scale, amp ?? Infinity, c.ratedScale || Infinity);
    const raises = (r: (typeof rows)[number]) => (r.box.amp === undefined && r.box.hpAmp === undefined) || shown(r.hp!, r.box.hpAmp) > shown(r.now, r.box.amp) * 1.0005;
    const helps = tried && rows.some((r) => r.now < 1 && r.hp !== null && r.hp > r.now * 1.05 && raises(r));
    const clean = rows.filter((r) => r.now >= 1 && !pastAmp(1, r.box.amp)).map((r) => r.box.name);
    return {
      kind: "compare",
      label: "Clean up to",
      head: clean.length ? `Clean at ${c.driveNow}: ${clean.join(", ")}` : `No box is clean at ${c.driveNow} yet`,
      lines: [],
      rows: rows.map((r) => ({ key: r.box.key, name: r.box.name, color: r.box.color, now: text(r.now, r.box.amp), hp: tried && r.hp !== null ? text(r.hp, r.box.hpAmp) : null })),
      ...(tried ? { hpHead: `with a ${input.hp_hz} Hz high-pass` } : {}),
      note: "Pick a box for the speaker and only it is counted.",
      actions: helps ? [{ id: "fix_first", label: c.hpOn ? `Raise the high-pass to ${input.hp_hz} Hz` : `Add the ${input.hp_hz} Hz high-pass`, option: { steps: ["highpass"], scale: 1, hp_hz: input.hp_hz, cost_db: 0 } }] : [],
      busy: input.hp_hz !== null && !input.ready,
    };
  }
  if (plan.kind === "clear" || !plan.best) return clearCard(plan.cleanScale, c, amp);
  const best = plan.best;
  const withHp = best.steps.includes("highpass");
  if (plan.kind === "fix") {
    const [a, b] = (c.f3 ?? []).map((v) => (typeof v === "number" && v > 0 ? Math.round(v) : null));
    const f3 = withHp && a !== null && a !== undefined && b !== null && b !== undefined ? (a === b ? ` F3 stays ${a} Hz.` : ` F3 ${a} → ${b} Hz.`) : "";
    return {
      kind: "fix",
      label: "Fix first",
      head: optionText(best, c),
      lines: [
        `Costs ${dB(best.cost_db)}.${f3}`,
        // A passive crossover can't hold a subsonic filter: say where it goes (#1081).
        ...(withHp && !c.hpOn && c.passive ? ["It goes before the amplifier (DSP, or the amp's subsonic filter): the passive crossover can't hold it."] : []),
      ],
      ...(c.overCount > 0 ? { note: `Clears ${c.overCount === 1 ? "the one" : `all ${c.overCount}`} over at ${c.driveNow}` } : {}),
      actions: [
        { id: "fix_first", label: "Apply", option: best, primary: true },
        ...(plan.driveOnly ? [{ id: "fix_drive" as const, label: `Only lower to ${c.drive(plan.driveOnly.scale)} · −${dB(plan.driveOnly.cost_db)}`, option: plan.driveOnly }] : []),
      ],
      busy: !plan.ready,
    };
  }
  // Only when the box itself rules the filter out, not the amplifier.
  const boxAlone = planFix({ ...input, boxes: input.boxes.map(({ amp: _amp, hpAmp: _hpAmp, ...b }) => b) });
  const noHelp = tried && !withHp && !ampHolds && !boxAlone?.best?.steps.includes("highpass") ? " A high-pass doesn't help: the limit is inside the band." : "";
  return {
    kind: "limit",
    label: ampHolds ? "The amplifier is the limit" : "The box is the limit",
    head: `${c.ways > 1 ? "The speaker" : "This box"} is clean up to ${c.drive(best.scale)}${withHp && best.hp_hz !== null ? ` with a ${best.hp_hz} Hz high-pass` : ""}`,
    lines: [`That is ${dB(best.cost_db)} below ${c.driveNow}.${noHelp}`],
    ...(ampHolds ? { note: "What holds it down: the amplifier's limit in Settings, after the filters and EQ." } : c.worst ? { note: `What holds it down: ${c.worst.title}${plan.worst ? ` (${plan.worst.name}${c.worst.where ? `, ${c.worst.where}` : ""})` : ""}.` } : {}),
    actions: [
      ...(c.worst?.fix ? [{ id: "fix_design" as const, label: c.worst.fix }] : []),
      { id: "fix_drive", label: withHp ? `${hpWords(best.hp_hz!, c.hpOn)}, drive at ${c.drive(best.scale)}` : `Set the drive to ${c.drive(best.scale)}`, option: best },
    ],
    busy: !plan.ready,
  };
}

/** The figure would pass the driver's rated power (#1109): say the rating instead, and the mechanical room after it. */
const pastRated = (scale: number, c: FixCardContext) => c.ratedScale !== undefined && c.ratedScale > 0 && scale > c.ratedScale * 1.0005;

function clearCard(scale: number, c: FixCardContext, amp?: number): FixCard {
  // Past 20 dB of headroom the figure says nothing useful.
  const room = Number.isFinite(scale) && scale > 1.02 && scale < 10;
  const ampFirst = pastAmp(scale, amp) && !pastRated(amp, c);
  const rated = ampFirst
    ? [`Clean up to ${c.drive(amp)}, the amplifier's limit.${Number.isFinite(scale) && scale < 10 ? ` The cone, port and PRs have room to ${c.drive(scale)}.` : ""}`]
    : pastRated(scale, c)
    ? [`Clean up to ${c.drive(c.ratedScale!)}, the driver's rated power.${Number.isFinite(scale) && scale < 10 ? ` The cone, port and PRs have room to ${c.drive(scale)}.` : ""}`]
    : null;
  // Another red row is open (#1128): the card speaks for the drive only.
  const other = (c.otherOver ?? 0) > 0;
  return {
    kind: "clear",
    label: other || (ampFirst && pastAmp(1, amp)) ? "Drive" : "All clear",
    head: ampFirst && pastAmp(1, amp) ? "Past the amplifier's limit" : other ? "No drive limit is passed" : "Nothing over a limit",
    lines: rated ?? (room ? [`Clean up to ${c.drive(scale)} (${dB(20 * Math.log10(scale))} above the ${c.driveNow} drive).`] : []),
    actions: [],
    busy: false,
  };
}
