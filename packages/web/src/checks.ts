/**
 * Checks: every problem a project has right now (over a limit, worth checking, missing data),
 * in one list. Each source turns its own findings into issues here; the panel, the badge, the
 * markers beside values and Accept all read this list (plan: Checks, #798).
 *
 * An issue's id is stable across renders and edits ("<kind>:<way id>:<design id>"), so an
 * acceptance saved in the project finds it again. An accepted issue with a value re-opens when
 * it gets more than REOPEN_FACTOR worse than the value it was accepted at.
 */
import { checkFromHz, DEEP_ALLOW, deepSplitOf, driveAt, FLARED_THROAT, LIMIT_NAME, limitsOf, subsonicHz, type LimitKind, type Limits } from "./sim.ts";
import { MAX_ACCEPTED, type Accepted } from "./speaker.ts";
import type { AppState } from "./state.ts";

export { acceptedFrom, MAX_ACCEPTED, type Accepted } from "./speaker.ts";
import type { SimulationResult } from "@sbg/engine";
import type { CHECK_ACTIONS, CheckKind } from "./telemetrySchema.ts";

export type CheckAction = (typeof CHECK_ACTIONS)[number];

export type IssueTone = "over" | "warn" | "missing";

/** What an issue is about: a box, a way, the build, the crossover, driver data or the whole system. */
export interface IssueGroup {
  kind: "box" | "way" | "build" | "crossover" | "data" | "system";
  id: string;
  label: string;
  /** A box's chart colour (the group's dot). */
  color?: string;
}

/** An issue's number, for showing and for re-opening an acceptance. */
export interface IssueValue {
  now: number;
  /** Which way is worse. */
  worse: "up" | "down";
  /** The value as shown in a row ("17 mm · 142 %"). */
  text: string;
  /** Any value of this issue in the same words as the acceptance ("110 %"). */
  show: (v: number) => string;
}

/** A button on an issue; the screen that shows it binds `id` to what it does. */
export interface IssueAction {
  id: CheckAction;
  label: string;
  /** The action's number (the high-pass frequency, the drive scale). */
  data?: number;
}

export interface Issue {
  id: string;
  /** The kind, for usage stats (`warning_shown`, `check_*`): "xmax", "port", "xmax_below"… */
  kind: CheckKind;
  tone: IssueTone;
  group: IssueGroup;
  title: string;
  detail: string;
  value?: IssueValue;
  actions: IssueAction[];
  /** A limit kind whose chart shows it, for "Show on chart". */
  chart?: LimitKind;
  /** The designs it's about (chart focus). */
  designIds?: string[];
  /** Where it is worst, for the row's second line ("at 24 Hz"). */
  where?: string;
  /** A box that isn't the one in the speaker: listed under "Other boxes", not counted. */
  alt?: boolean;
  /** No box picked yet: the same kind on each box of a way shows (and counts) as one row. */
  mergeKey?: string;
}

export type CheckState = "open" | "accepted" | "reopened";
export interface CheckedIssue extends Issue {
  state: CheckState;
  /** The value it was accepted at (accepted and re-opened issues). */
  acceptedAt?: number;
}

/** More than 10 % worse than accepted re-opens an issue. */
export const REOPEN_FACTOR = 1.1;
/** Whether `now` is more than 10 % worse than `at`. */
export function reopens(now: number, at: number, worse: "up" | "down"): boolean {
  if (!Number.isFinite(now) || !Number.isFinite(at)) return false;
  return worse === "up" ? now > at * REOPEN_FACTOR : now < at / REOPEN_FACTOR;
}

/** Each issue with its state against the project's acceptances. */
export function applyAccepted(issues: readonly Issue[], accepted: readonly Accepted[] | undefined): CheckedIssue[] {
  const byId = new Map((accepted ?? []).map((a) => [a.id, a.at]));
  return issues.map((i) => {
    const at = byId.get(i.id);
    if (at === undefined) return { ...i, state: "open" };
    const state: CheckState = i.value && reopens(i.value.now, at, i.value.worse) ? "reopened" : "accepted";
    return { ...i, state, acceptedAt: at };
  });
}

/** The acceptances with this issue accepted at its value now (replacing an older acceptance of it). */
export function accept(list: readonly Accepted[] | undefined, issue: Issue): Accepted[] {
  const rest = (list ?? []).filter((a) => a.id !== issue.id);
  return [...rest, { id: issue.id, at: issue.value?.now ?? 0 }].slice(-MAX_ACCEPTED);
}

/** The acceptances without this issue. */
export function unaccept(list: readonly Accepted[] | undefined, id: string): Accepted[] {
  return (list ?? []).filter((a) => a.id !== id);
}

/** Open (and re-opened) issues count; accepted ones don't. */
export const isOpen = (i: CheckedIssue) => i.state !== "accepted";

/** An issue's fixes as its open row lists them: without `back`, the one that only leads back to where Checks was opened from (System's "Show the response" when opened from its Response chart). */
export const shownActions = (i: Pick<Issue, "actions">, back?: CheckAction): IssueAction[] => i.actions.filter((a) => a.id !== back);

/** The badge: open issues and the worst tone among them (null when none). */
export function badgeOf(issues: readonly CheckedIssue[]): { count: number; tone: IssueTone | null } {
  const seen = new Set<string>();
  const open = issues.filter((i) => {
    if (!isOpen(i) || i.alt) return false;
    const key = i.mergeKey ?? i.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const tone = open.some((i) => i.tone === "over") ? "over" : open.some((i) => i.tone === "warn") ? "warn" : open.length ? "missing" : null;
  return { count: open.length, tone };
}

// ---------------------------------------------------------------------------
// What counts, and in what order (plan: Smarter Checks, #845)
// ---------------------------------------------------------------------------

/** Which of a way's boxes counts: the one picked for the speaker, or none yet (they're being compared). */
export type Scope = { mode: "picked"; id: string } | { mode: "comparing" };

/** A way's scope from its boxes that are on and the box picked for the speaker. */
export function scopeOf(onIds: readonly string[], inSpeaker: string | null | undefined): Scope {
  if (inSpeaker && onIds.includes(inSpeaker)) return { mode: "picked", id: inSpeaker };
  if (onIds.length === 1) return { mode: "picked", id: onIds[0]! };
  return { mode: "comparing" };
}

/**
 * Box issues marked by their way's scope: with a box picked the other boxes' issues are `alt`
 * (listed apart, not counted); with none picked each kind merges across the way's boxes.
 * Ids stay as they are, so acceptances and markers still find each box's issue.
 */
export function scopeIssues<T extends Issue>(issues: readonly T[], scopes: ReadonlyMap<string, Scope>): T[] {
  return issues.map((i) => {
    if (i.group.kind !== "box") return i;
    const [wayId, designId] = i.group.id.split(":");
    const scope = wayId !== undefined ? scopes.get(wayId) : undefined;
    if (!scope) return i;
    if (scope.mode === "picked") return designId === scope.id ? i : { ...i, alt: true };
    // A line's fold warnings are different problems: only the same one on several lines is one row.
    return { ...i, mergeKey: i.kind === "line_fold" ? `${i.kind}:${wayId}:${i.title}` : `${i.kind}:${wayId}` };
  });
}

/** The panel's sections, worst first. */
export const SECTIONS = ["cant", "drive", "build", "check", "missing"] as const;
export type Section = (typeof SECTIONS)[number];
/** Issues that come from how hard the speaker is driven: less drive, or a high-pass, clears them. */
export const DRIVE_KINDS: readonly CheckKind[] = ["xmax", "pr", "port", "air", "xmax_deep", "xmax_below"];
export const isDriveIssue = (i: Pick<Issue, "kind">) => DRIVE_KINDS.includes(i.kind);

export function sectionOf(i: Pick<Issue, "kind" | "tone">): Section {
  if (i.tone === "missing") return "missing";
  if (i.tone === "warn") return "check";
  if (i.kind === "port_fit") return "cant";
  return isDriveIssue(i) ? "drive" : "build";
}

/** Counted issues by section (empty sections left out), the furthest over its limit first. */
export function sectionIssues<T extends Issue>(issues: readonly T[]): { section: Section; issues: T[] }[] {
  const far = (i: Issue) => (i.value && i.value.worse === "up" ? i.value.now : 0);
  return SECTIONS.map((section) => ({
    section,
    issues: issues.filter((i) => !i.alt && sectionOf(i) === section).sort((a, b) => far(b) - far(a)),
  })).filter((s) => s.issues.length > 0);
}

// ---------------------------------------------------------------------------
// Limits (cone, PR, port, air) for one way's boxes
// ---------------------------------------------------------------------------

/** One box of a way, as the limits see it. */
export interface LimitBox {
  id: string;
  /** "Sealed", "Ported", "PR"… */
  name: string;
  color: string;
  result: SimulationResult;
  /** What brings the port under the line (`chuffingFix`), said after "Port air too fast" (#1345 Q1). */
  portFix?: string;
}

export interface LimitInput {
  way: { id: string; label: string };
  boxes: readonly LimitBox[];
  state: Pick<AppState, "xmax_mm" | "highPass" | "drive" | "power" | "volts">;
  portLimit: number;
  airLimit: number;
  /** The box that counts (the one in the speaker), when one is picked: the way's input check is about it alone. */
  counted?: string | null;
  /** One way with a known rating: the drive in watts and the driver bank's rated power (#1109). */
  rated?: { watts: number; rated: number } | null;
}

/** Where a curve peaks at or above `lo` (Hz), or null. */
function peakHz(y: ArrayLike<number> | null | undefined, freq: ArrayLike<number>, lo: number): number | null {
  if (!y) return null;
  let m = -Infinity, at: number | null = null;
  for (let i = 0; i < freq.length; i++) if (freq[i]! >= lo && y[i]! > m) [m, at] = [y[i]!, freq[i]!];
  return at;
}

const pct = (v: number) => `${Math.round(v)} %`;
const mm = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)} mm`;
const hz = (v: number) => `${v < 100 ? v.toFixed(0) : Math.round(v)} Hz`;

const peakOf = (y: ArrayLike<number> | null | undefined, freq: ArrayLike<number>, lo: number) => {
  let m = 0;
  if (y) for (let i = 0; i < freq.length; i++) if (freq[i]! >= lo && y[i]! > m) m = y[i]!;
  return m;
};

/**
 * A box's limits as issues: over Xmax, PR Xmax, port speed, air distortion; deep-bass Xmax (amber).
 * None offers its own lower drive: the amplifier is the speaker's, so the fix card plans one (checksFix.ts).
 */
export function boxLimitIssues(input: LimitInput, box: LimitBox, l: Limits = limitsOf(box.result, input.state.xmax_mm, input.state.highPass.on, input.portLimit, input.airLimit)): Issue[] {
  const { way, state } = input;
  const group: IssueGroup = { kind: "box", id: `${way.id}:${box.id}`, label: `${way.label} · ${box.name}`, color: box.color };
  const base = (kind: CheckKind) => `${kind}:${way.id}:${box.id}`;
  const out: Issue[] = [];
  const chart = (k: LimitKind): IssueAction => ({ id: "chart", label: `Show on the ${LIMIT_NAME[k]} chart` });
  const ratioValue = (ratio: number, text: string): IssueValue => ({ now: ratio * 100, worse: "up", text: `${text} · ${pct(ratio * 100)}`, show: pct });
  // Where each peak is, over the range limitsOf took it from.
  const r = box.result;
  const fMin = checkFromHz(state.highPass.on, r.summary.f3);
  const lo = deepSplitOf(r, state.highPass.on) ?? fMin;
  const at = (hzAt: number | null) => (hzAt === null ? {} : { where: `at ${hz(hzAt)}` });
  const atText = (hzAt: number | null) => (hzAt === null ? "" : ` at ${hz(hzAt)}`);
  const xHz = peakHz(r.excursionMm, r.freq, lo);
  const prHz = r.prGroups?.length ? peakHz(r.prGroups.reduce((a, g) => (peakOf(g.excursionMm, r.freq, lo) > peakOf(a.excursionMm, r.freq, lo) ? g : a)).excursionMm, r.freq, lo) : null;
  const vpHz = peakHz(peakOf(r.rearPortVelocity, r.freq, fMin) > peakOf(r.portVelocity, r.freq, fMin) ? r.rearPortVelocity : r.portVelocity, r.freq, fMin);
  const hdHz = peakHz(r.airHd2, r.freq, fMin);
  if (l.over.includes("xmax") && state.xmax_mm > 0) {
    const x = Math.max(l.x ?? 0, 0);
    // Over in the deep-bass zone only (past DEEP_ALLOW × Xmax there): the peak above it may be within.
    const ratio = Math.max(x / state.xmax_mm, 1.0001);
    out.push({
      id: base("xmax"),
      kind: "xmax",
      tone: "over",
      group,
      title: "Cone past Xmax",
      detail: `At ${driveAt(state, 1)} the cone moves ${mm(x)}${atText(xHz)} (Xmax ${mm(state.xmax_mm)}). Past Xmax it distorts, and far past it the driver can be damaged.`,
      value: ratioValue(ratio, mm(x)),
      actions: [chart("xmax")],
      chart: "xmax",
      designIds: [box.id],
      ...at(xHz),
    });
  }
  if (l.over.includes("pr") && l.xpr?.xmax) {
    const ratio = l.xpr.mm / l.xpr.xmax;
    out.push({
      id: base("pr"),
      kind: "pr",
      tone: "over",
      group,
      title: "PR past its Xmax",
      detail: `The passive radiator moves ${mm(l.xpr.mm)}${atText(prHz)} (its Xmax ${mm(l.xpr.xmax)}). A bigger PR, or more of them, moves less for the same air.`,
      value: ratioValue(Math.max(ratio, 1.0001), mm(l.xpr.mm)),
      actions: [{ id: "pr_box", label: "Show the PR box" }, chart("pr")],
      chart: "pr",
      designIds: [box.id],
      ...at(prHz),
    });
  }
  if (l.over.includes("port") && l.vp !== null) {
    // A flared port can be over at its narrow throat (#1110): then the row says so and counts that.
    const throat = l.vpThroat;
    const ratio = l.ratios.port;
    out.push({
      id: base("port"),
      kind: "port",
      tone: "over",
      group,
      title: "Port air too fast",
      detail:
        (throat !== null
          ? `The air in the port's throat reaches ${throat.toFixed(1)} m/s${atText(vpHz)} (limit ${FLARED_THROAT * input.portLimit} m/s, twice the ${input.portLimit} m/s line). At the flares it reaches ${l.vp.toFixed(1)} m/s. Faster air chuffs and compresses. A bigger port (and a longer one, for the same tuning) slows it.`
          : `The air in the port reaches ${l.vp.toFixed(1)} m/s${atText(vpHz)} (limit ${input.portLimit} m/s). Faster air chuffs and compresses. A bigger port (and a longer one, for the same tuning) slows it.`) +
        (box.portFix ? ` ${box.portFix}` : ""),
      value: ratioValue(ratio, `${(throat ?? l.vp).toFixed(1)} m/s`),
      actions: [chart("port")],
      chart: "port",
      designIds: [box.id],
      ...(throat !== null ? { where: vpHz === null ? "at the throat" : `at the throat, ${hz(vpHz)}` } : at(vpHz)),
    });
  }
  if (l.over.includes("air") && l.hd2 !== null && Number.isFinite(input.airLimit)) {
    const ratio = l.hd2 / input.airLimit;
    out.push({
      id: base("air"),
      kind: "air",
      tone: "over",
      group,
      title: "Air distortion over its limit",
      detail: `The air in the box distorts ${l.hd2.toFixed(1)} % (HD2; limit ${input.airLimit} %). A bigger box, or less drive, lowers it.`,
      value: ratioValue(ratio, `${l.hd2.toFixed(1)} %`),
      actions: [chart("air")],
      chart: "air",
      designIds: [box.id],
      ...at(hdHz),
    });
  }
  if (l.deep && state.xmax_mm > 0) {
    const ratio = l.deep.x_mm / state.xmax_mm;
    out.push({
      id: base("xmax_deep"),
      kind: "xmax_deep",
      tone: "warn",
      group,
      title: `Past Xmax below ${hz(l.deep.below_hz)}`,
      detail: `Only in the deep bass (below 0.7 × the tuning) the cone passes Xmax, staying within it up to ${driveAt(state, l.deep.scale)}. Fine for most music, which has little energy that low; a subsonic filter removes it.`,
      value: ratioValue(Math.max(ratio, 1.0001), mm(l.deep.x_mm)),
      actions: [chart("xmax")],
      chart: "xmax",
      designIds: [box.id],
    });
  }
  return out;
}

/**
 * No high-pass, and a box's cone passes Xmax below the floor its peaks are taken from: one
 * issue for the way (the input filter is the speaker's), with the subsonic filter that stops it.
 */
export function belowIssue(input: LimitInput, limits: ReadonlyMap<string, Limits>): Issue | null {
  const hit = input.boxes.map((b) => ({ b, below: limits.get(b.id)?.below ?? null })).filter((x) => x.below !== null) as { b: LimitBox; below: NonNullable<Limits["below"]> }[];
  if (hit.length === 0 || !(input.state.xmax_mm > 0)) return null;
  const f = subsonicHz(hit.map((x) => x.b.result));
  const floor = Math.min(...hit.map((x) => x.below.floor_hz));
  const worst = Math.max(...hit.map((x) => x.below.mm / input.state.xmax_mm));
  const list = hit.map((x) => `${x.b.name} ${mm(x.below.mm)} at ${hz(x.below.at_hz)}`).join(", ");
  return {
    id: `xmax_below:${input.way.id}`,
    kind: "xmax_below",
    tone: hit.some((x) => x.below.mm > DEEP_ALLOW * input.state.xmax_mm) ? "over" : "warn",
    group: { kind: "system", id: "input", label: "System · Input" },
    title: `Nothing protects the cone below ${hz(floor)}`,
    detail: `At ${driveAt(input.state, 1)} with no high-pass the cone reaches ${list} (Xmax ${mm(input.state.xmax_mm)}). A subsonic high-pass stops it.`,
    value: { now: worst * 100, worse: "up", text: hit.length === 1 ? mm(hit[0]!.below.mm) : `${hit.length} boxes`, show: pct },
    actions: [{ id: "highpass", label: `Add a 24 dB/oct high-pass at ${f} Hz`, data: f }],
    chart: "xmax",
    designIds: hit.map((x) => x.b.id),
    where: hit.length === 1 ? `at ${hz(hit[0]!.below.at_hz)}` : `worst ${mm(Math.max(...hit.map((x) => x.below.mm)))}`,
  };
}

/**
 * One way driven above its driver's rated power (#1109): amber, never red. The rating (Pe) is what
 * the coil takes continuously; music peaks may pass it, so it never blocks "Nothing over a limit".
 * None without `input.rated` (no Pe, or a multi-way speaker: System › Parts has those) or at or below the rating.
 */
export function ratedIssue(input: LimitInput): Issue | null {
  if (!input.rated) return null;
  const { rated, watts } = input.rated;
  if (!(rated > 0) || !(watts > rated * 1.0005)) return null;
  const box = typeof input.counted === "string" ? input.boxes.find((b) => b.id === input.counted) : undefined;
  const group: IssueGroup = box ? { kind: "box", id: `${input.way.id}:${box.id}`, label: `${input.way.label} · ${box.name}`, color: box.color } : { kind: "system", id: "input", label: "System · Input" };
  const w = (v: number) => `${v >= 10 ? Math.round(v) : Number(v.toPrecision(2))} W`;
  return {
    id: `rated:${input.way.id}`,
    kind: "rated",
    tone: "warn",
    group,
    title: "Drive is above the driver's rated power",
    detail: `The rating is what the voice coil takes continuously. Music peaks may pass it; a sine wave or heavily compressed bass at ${w(watts)} overheats the coil.`,
    value: { now: (watts / rated) * 100, worse: "up", text: `${w(watts)} · rated ${w(rated)}`, show: pct },
    actions: [
      { id: "rated_drive", label: `Set the drive to ${w(rated)} (rated)`, data: rated },
      { id: "show_maxspl", label: "Show on Max SPL" },
    ],
    designIds: box ? [box.id] : input.boxes.map((b) => b.id),
  };
}

/** Every limit issue of one way's boxes. */
export function limitIssues(input: LimitInput): Issue[] {
  const limits = new Map(input.boxes.map((b) => [b.id, limitsOf(b.result, input.state.xmax_mm, input.state.highPass.on, input.portLimit, input.airLimit)]));
  const out = input.boxes.flatMap((b) => boxLimitIssues(input, b, limits.get(b.id)));
  // With a box picked for the speaker, the input check is about that box.
  const below = belowIssue(typeof input.counted === "string" ? { ...input, boxes: input.boxes.filter((b) => b.id === input.counted) } : input, limits);
  const rated = input.boxes.length ? ratedIssue(input) : null;
  return [...out, ...(below ? [below] : []), ...(rated ? [rated] : [])];
}

/** The project with these acceptances (none: the key goes). */
export function withAccepted(s: AppState, accepted: readonly Accepted[]): AppState {
  const { accepted: _old, ...sp } = s.speaker;
  return { ...s, speaker: accepted.length ? { ...sp, accepted: [...accepted] } : sp };
}

/** The drive lowered to `scale` (amplitude) of today's, rounded down to two figures so it stays within. */
export function lowerDrive(s: AppState, scale: number): AppState {
  const down = (v: number) => {
    if (!(v > 0)) return v;
    const p = 10 ** (Math.floor(Math.log10(v)) - 1);
    return Math.max(p, Math.floor(v / p + 1e-9) * p);
  };
  return s.drive === "volts" ? { ...s, volts: down(s.volts * scale) } : { ...s, power: down(s.power * scale * scale) };
}

/**
 * A row's title from a finding's text: up to its first ":" or full stop (not a decimal point). Longer
 * than a title takes, it ends at a whole phrase, without what stands in brackets (#2008): the details
 * have the rest.
 */
export function titleOf(text: string, max = 80): string {
  const first = text.split(/:|\.(?!\d)/)[0]!.trim();
  if (first.length <= max) return first;
  const phrase = first.replace(/\s*\([^()]*\)/g, "").split(/[,;]/)[0]!.trim();
  return phrase.length <= max ? phrase : `${phrase.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/** Warnings a mounted screen worked out (the cut list, the 3D view): issues while it's open. */
export function reportedIssues(source: "cut_list" | "box_3d", texts: readonly string[], label: string): Issue[] {
  const group: IssueGroup = { kind: "build", id: source, label };
  return texts.map((t) => ({
    id: `${source}:${hash(t)}`,
    kind: source,
    tone: "warn" as const,
    group,
    title: titleOf(t),
    detail: t,
    actions: [{ id: "show_build" as const, label: "Show in Build" }],
  }));
}

/** A short stable id for a message. */
function hash(t: string): string {
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
