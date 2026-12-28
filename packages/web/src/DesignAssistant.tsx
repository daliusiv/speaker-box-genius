import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Choose, JobProgress, Num } from "./components.tsx";
import "./assistant.css";
import {
  CURVE_FREQS,
  PRIORITIES,
  USES,
  BANDPASS_USES,
  LINE_USES,
  evaluateDriver,
  firstPassGoal,
  encodeShared,
  encodeSharedShort,
  goalFor,
  spaceGross_l,
  type SharedResults,
  type SpaceGoal,
  bandpassShortlist,
  cyclesText,
  lineShortlist,
  prShortlist,
  type PrCandidateWithParams,
  prefilter,
  rankResults,
  searchKeyOf,
  shortlistAllOrders,
  type AssistantBox,
  type AssistantGoal,
  type AssistantPort,
  type AssistantPriority,
  type AssistantResult,
  type AssistantUse,
  type IndexRow,
  prCautionNote,
} from "./assistant.ts";
import { loadDriver, type DbIndex, type LoadedDriver } from "./library.ts";
import { startSearch } from "./search.ts";
import { loadCandidates as loadPrCandidates } from "./PrFinder.tsx";
import type { AppState } from "./state.ts";
import { useUnits } from "./units.ts";
import { KIND_COLORS, portLimitOf } from "./sim.ts";
import { Logo, UseIcon } from "./Logo.tsx";
import { readDrafts, recentItems, recentName, type RecentItem } from "./drafts.ts";
import { readSaved } from "./formats/project.ts";
import { ago, IMPORT_ACCEPT } from "./formats/imports.ts";
import { ActionRow, Button, Chip, ChipGroup, Disclosure, FileButton, Hint, Notice, ScrollFade, Segmented, Subheading, Tile, TileGrid, useWholePixels, ValueRow } from "./ui/index.ts";
import { Icon } from "./Icon.tsx";
import { ASSISTANT_USE } from "./start.ts";

const KEY = "sbg.assistant";
/** The wizard's steps and the step number each shows (2, once "Priority", is now the results' sort bar). */
const STEPS = [
  ["Goal", 0],
  ["Limits", 1],
  ["Results", 3],
] as const;
const SIZES = [4, 5, 5.25, 6.5, 8, 10, 12, 15, 18, 21];
const BOX_LABEL: Record<AssistantBox, string> = { sealed: "Sealed", vented: "Ported", pr: "PR", line: "Line", bandpass: "Bandpass" };
/** Uses in a word or two, for the results' summary line. */
const SHORT_USE: Record<AssistantUse, string> = { car: "Car sub", home: "Home sub", hifi: "Bookshelf", tower: "Tower", other: "Custom" };
/** Whether a box type is offered for a use. */
const offered = (b: AssistantBox, use: AssistantGoal["use"]) => (b === "line" ? LINE_USES.includes(use) : b === "bandpass" ? BANDPASS_USES.includes(use) : true);
const PAGE = 20;

function readGoal(): AssistantGoal | null {
  try {
    const g = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return g && g.use in USES ? { ...goalFor(g.use), ...g } : null;
  } catch {
    return null;
  }
}

function saveGoal(g: AssistantGoal) {
  try {
    localStorage.setItem(KEY, JSON.stringify(g));
  } catch {
    // not remembered
  }
}

const LIMIT_TEXT: Record<AssistantResult["limitedBy"], string> = {
  power: "your amplifier's power",
  thermal: "the driver's power rating",
  xmax: "cone travel (Xmax)",
  port: "port air speed",
  "pr-xmax": "PR travel",
  amp: "your amplifier's voltage or current",
  air: "air distortion",
  none: "—",
};

/** "2 drivers in series, coils in parallel: 4 Ω." or just "4 Ω." */
function wiringText(r: AssistantResult, drivers: number): string {
  const parts = [drivers > 1 ? `2 drivers in ${r.wiring}` : "", r.dvcWired ? `coils in ${r.dvcWired}` : ""].filter(Boolean);
  const text = parts.length ? `${parts.join(", ")}: ${r.load_ohm} Ω. ` : `${r.load_ohm} Ω load. `;
  return text[0]!.toUpperCase() + text.slice(1);
}

/** A small sketch of the relative response, 10–300 Hz, with the −3 dB line. */
function Sketch({ curve, color }: { curve: number[]; color: string }) {
  const W = 120;
  const H = 40;
  const lo = -24;
  const hi = 6;
  const y = (v: number) => (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * H;
  const x = (i: number) => (i / (CURVE_FREQS.length - 1)) * W;
  const d = curve.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  return (
    <svg className="assist-sketch" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <line x1="0" x2={W} y1={y(-3)} y2={y(-3)} className="assist-sketch-ref" />
      <path d={d} style={{ "--kind": color } as CSSProperties} />
    </svg>
  );
}

/**
 * The design assistant: what it's for → the limits → what matters most → a ranked list of
 * drivers and boxes from the database. Every step can jump straight to the results (with the
 * defaults for the rest); on the results, the chips at the top go back to a step, and the
 * priority can be switched there directly. Results come in as they're worked out, in short
 * slices between paints, with a Stop.
 */
/** A bandpass box in words: its chambers, ports and band. */
function bandpassText(b: NonNullable<AssistantResult["bandpass"]>, fmt: (v: number, q: "len") => string, vol: (l: number) => string): string {
  const front = `a ${vol(b.front_l)} front chamber tuned to ${b.frontFb} Hz with ${portText(b.frontPort, fmt)}`;
  const rear = b.order === "4" ? `A ${vol(b.rear_l)} sealed rear chamber, ${front}` : `A ${vol(b.rear_l)} rear chamber tuned to ${b.rearFb} Hz with ${b.rearPort ? portText(b.rearPort, fmt) : "a port"}, ${front}`;
  const gain = Math.abs(b.gain_db) >= 0.5 ? `, ${b.gain_db > 0 ? "+" : "−"}${Math.abs(b.gain_db).toFixed(1)} dB on a plain cone` : "";
  return `${rear}. Band up to ${b.f3High.toFixed(0)} Hz${gain}; the sound leaves through the port${b.order === "4" ? "" : "s"}.`;
}

/** A space in words: "45 × 40 × 40 cm". */
function spaceText(sp: SpaceGoal, fmt: (v: number, q: "len") => string): string {
  const [w, h, d] = [sp.width_cm, sp.height_cm, sp.depth_cm].map((x) => fmt(x, "len"));
  const unit = w!.replace(/^[\d.,]+\s*/, "");
  const n = (x: string) => x.replace(/\s*[^\d.,]+$/, "").replace(/[.,]0$/, "");
  return `${n(w!)} × ${n(h!)} × ${n(d!)} ${unit}`;
}

/** A suggested port in words: "a 7.5 cm port 14 cm long", "a 6 cm flared port …", "a 27 × 3 cm slot …". */
function portText(p: AssistantPort, fmt: (v: number, q: "len") => string): string {
  const long = `${fmt(p.length_cm, "len")} long`;
  if (p.kind === "slot") return `a ${fmt(p.slotWidth_cm, "len")} × ${fmt(p.slotHeight_cm, "len")} slot along a wall, ${long}`;
  const n = p.count > 1 ? `${p.count} × ` : "a ";
  return p.kind === "flared"
    ? `${n}${fmt(p.diameter_cm, "len")} flared port (${fmt(p.flare_cm, "len")} round-overs at both ends), ${long}${p.bend === 1 ? ", bent once" : ""}`
    : `${n}${fmt(p.diameter_cm, "len")} port ${long}`;
}

/** "1,900+": the driver count as the launcher's first tile says it. */
const countOf = (n: number) => `${(Math.floor(n / 100) * 100).toLocaleString("en")}+`;
const driverTileText = (count: string) => `Pick what it does (woofer, subwoofer, full-range, tweeter…), then search ${count} drivers or type its T/S. Add a tweeter or a mid any time for a 2- or 3-way.`;

export function DesignAssistant(props: {
  open: boolean;
  onClose: () => void;
  db: DbIndex | null;
  base: AppState;
  /** Starting a project from one result, or the same driver's sealed and ported results. */
  /** `clicked`: the card the Open button was on; with two boxes, its box goes in the speaker (#1107). */
  onOpen: (d: LoadedDriver, rs: AssistantResult[], goal: AssistantGoal, clicked: AssistantResult) => void;
  /** The chuffing line is the app's own setting (System → Settings → Ports): changed here, it changes there. */
  onPortLimit: (ms: number) => void;
  /** A shared list of results to show (from a "#assistant=…" link), the first time the dialog opens; undefined while the link is still being read. */
  shared?: SharedResults | null;
  /** The launcher's "Start with a driver": close, and open the start sheet (what it does, the driver, its boxes). */
  onHaveDriver: () => void;
  /** The launcher's "Explore live demo project" (and closing the launcher): close, keeping the example. */
  onDemo: () => void;
  /** Which launcher tile was picked, or that the launcher was closed (usage stats). */
  onLaunchChoice?: (choice: "driver" | "speaker" | "assistant" | "demo" | "closed" | "recent" | "open_file") => void;
  /** The launcher's Recent row: open one of the projects kept in this browser. */
  onRecent?: (r: RecentItem) => void;
  /** Recent → All…: the full list (Open / Import). */
  onAllRecent?: () => void;
  /** Recent → Open a file…: a project or other file picked from the device. */
  onFile?: (f: File) => void;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  // `#assistant:<use>` (the landing page's tiles): that use's goal, straight to Limits, no launcher.
  const [goal, setGoalRaw] = useState<AssistantGoal>(() => (ASSISTANT_USE ? goalFor(ASSISTANT_USE) : (readGoal() ?? goalFor("car"))));
  const [step, setStep] = useState(ASSISTANT_USE ? 1 : 0);
  /** The launcher ("Start a new project"), shown before the wizard each time the dialog opens. */
  const [launch, setLaunch] = useState(!ASSISTANT_USE);
  /** The launcher's Recent row: projects kept in this browser, read each time it opens. */
  const [recent, setRecent] = useState<RecentItem[]>([]);
  const sharedUsed = useRef(false);
  const useLinkUsed = useRef(false);
  /** The box type a shared link showed, applied once its results are in. */
  const sharedOnly = useRef<AssistantBox | "all">("all");
  const [shareMsg, setShareMsg] = useState("");
  /** What the shared link changed or can't promise, shown over its results. */
  const [sharedNote, setSharedNote] = useState<{ pl?: number; db?: string } | null>(null);
  // The database loads after the link is read: compared as it renders.
  const dbChanged = !!(sharedNote?.db && props.db?.generated && sharedNote.db !== props.db.generated);
  const shareResults = async () => {
    const x = { goal, portLimit_ms: portLimitOf(props.base), only, ...(props.db?.generated ? { db: props.db.generated } : {}) };
    const url = `${location.origin}${location.pathname}#assistant=${await encodeSharedShort(x).catch(() => encodeShared(x))}`;
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: "Speaker Box Genius: design assistant results", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareMsg("Link copied ✓");
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      prompt("Copy the link:", url);
    }
    setTimeout(() => setShareMsg(""), 2500);
  };
  const setGoal = (patch: Partial<AssistantGoal>) =>
    setGoalRaw((g) => {
      const next = { ...g, ...patch };
      saveGoal(next);
      return next;
    });
  const { fmt, unit } = useUnits();

  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (props.open && !d.open) {
      d.showModal();
      // A new project starts at the launcher, then "Goal", with the last limits remembered (a shared link: below).
      // The first opening from an `#assistant:<use>` link goes straight to Limits for that use.
      const useLink = ASSISTANT_USE !== null && !useLinkUsed.current;
      useLinkUsed.current = true;
      setStep(useLink ? 1 : 0);
      setLaunch(!useLink);
      setRecent(recentItems(readDrafts(), readSaved()));
    }
    if (!props.open && d.open) d.close();
  }, [props.open]);
  // Start a new project is centred, as the kit's windows are: on whole pixels too (#1847).
  useWholePixels(dlg, props.open && launch);
  useEffect(() => {
    const sh = props.shared;
    if (!props.open || !sh || sharedUsed.current) return;
    // A shared link: its goal (and chuffing line), straight to its results.
    sharedUsed.current = true;
    setGoalRaw(sh.goal);
    saveGoal(sh.goal);
    sharedOnly.current = sh.only ?? "all";
    const pl = sh.portLimit_ms && sh.portLimit_ms !== portLimitOf(props.base) ? sh.portLimit_ms : undefined;
    if (pl) props.onPortLimit(pl);
    setSharedNote({ ...(pl ? { pl } : {}), ...(sh.db ? { db: sh.db } : {}) });
    setLaunch(false);
    setStep(3);
  }, [props.open, props.shared]);

  // ---- results: load the candidates' records, then evaluate them in slices ----
  /** The designs found (unranked); the list shows them ranked by the sort picked, so a sort that only orders them doesn't search again (#1108). */
  const [found, setResults] = useState<AssistantResult[] | null>(null);
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [stopped, setStopped] = useState(false);
  const [error, setError] = useState("");
  const [shown, setShown] = useState(PAGE);
  /** Show one kind of box (e.g. only the lines), or all. */
  const [only, setOnly] = useState<AssistantBox | "all">("all");
  const loadedRef = useRef(new Map<string, LoadedDriver>());
  const stopRef = useRef<(() => void) | null>(null);
  /** Second pass: show the designs found so far now (re-ranks the list). */
  const mergeRef = useRef<(() => void) | null>(null);
  const [pending, setPending] = useState(0);
  const settingsKey = JSON.stringify([props.base.settings]);
  // What decides which designs exist: a sort that only orders them is left out (#1108).
  const goalKey = searchKeyOf(goal);
  const results = useMemo(() => (found ? rankResults(found, goal) : null), [found, goal]);

  useEffect(() => {
    if (!props.open || step !== 3 || !props.db) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setResults(null);
    setError("");
    setStopped(false);
    setShown(PAGE);
    setOnly(sharedOnly.current);
    sharedOnly.current = "all";
    setPending(0);
    const cands = prefilter(props.db.drivers, goal);
    const out: AssistantResult[] = [];
    // Lines and bandpass boxes found in the second pass: held back (the list doesn't jump
    // under your finger) until it ends, or until you ask to see them.
    const extra: AssistantResult[] = [];
    // Ported boxes nobody asked for: worked out to pick the drivers for PR boxes, never listed (#1704).
    const unlisted: AssistantResult[] = [];
    let stopWorker: (() => void) | null = null;
    const finish = (wasStopped = false) => {
      live = false;
      clearTimeout(timer);
      stopWorker?.();
      stopWorker = null;
      stopRef.current = null;
      mergeRef.current = null;
      out.push(...extra.splice(0));
      setPending(0);
      setProgress(null);
      setStopped(wasStopped);
      setResults([...out]);
    };
    (async () => {
      // Every brand file the candidates need (cached after the first time, and offline).
      const need = cands.filter((r) => !loadedRef.current.has(r.id));
      let done = 0;
      let shownAt = 0;
      const tellLoaded = () => {
        // A progress update per driver would re-render hundreds of times: a few per second is plenty.
        if (!live || performance.now() - shownAt < 150) return;
        shownAt = performance.now();
        setProgress({ label: "Loading the drivers", done, total: need.length });
      };
      setProgress({ label: "Loading the drivers", done: 0, total: need.length });
      await Promise.all(
        need.map((r) =>
          loadDriver(r.id).then(
            (d) => {
              loadedRef.current.set(r.id, d);
              done++;
              tellLoaded();
            },
            () => {
              done++;
            },
          ),
        ),
      );
      if (!live) return;
      let i = 0;
      let rankedAt = performance.now();
      const slice = () => {
        if (!live) return;
        const t0 = performance.now();
        try {
          while (performance.now() - t0 < 30 && i < cands.length) {
            const row = cands[i++]!;
            const d = loadedRef.current.get(row.id);
            if (d) for (const r of evaluateDriver(props.base, row, d, firstPass)) (goal.boxes.includes(r.box) ? out : unlisted).push(r);
          }
        } catch (e) {
          live = false;
          setProgress(null);
          setError((e as Error).message);
          return;
        }
        if (i >= cands.length) return wantLines || wantBandpass || wantPr ? void startLines() : finish();
        setProgress({ label: "Trying each driver", done: i, total: cands.length });
        // Show the best so far while the rest are worked out (about twice a second).
        if (performance.now() - rankedAt > 500) {
          rankedAt = performance.now();
          setResults([...out]);
        }
        timer = setTimeout(slice, 0);
      };
      // Transmission lines and bandpass boxes, after the boxes: the best few drivers (each a
      // slower search), the list re-ranked as they come in.
      const wantLines = goal.boxes.includes("line") && LINE_USES.includes(goal.use);
      const wantBandpass = goal.boxes.includes("bandpass") && BANDPASS_USES.includes(goal.use);
      const wantPr = goal.boxes.includes("pr") && !!props.db && props.db.passiveRadiators.length > 0;
      const firstPass = wantPr ? firstPassGoal(goal) : goal;
      const startLines = async () => {
        setResults([...out]);
        // The database's passive radiators (one brand file each, cached), for the PR boxes.
        let prs: PrCandidateWithParams[] = [];
        if (wantPr) {
          setProgress({ label: "Loading the passive radiators", done: 0, total: 1 });
          prs = await loadPrCandidates(props.db!).catch(() => []);
          if (!live) return;
        }
        // Shortlists under every order-only sort, so switching the sort never loses a design (#1108).
        const picked: { row: IndexRow; stage: "lines" | "bandpass" | "pr" }[] = [
          ...(prs.length ? shortlistAllOrders([...out, ...unlisted], goal, (ranked) => prShortlist(ranked, cands)).map((row) => ({ row, stage: "pr" as const })) : []),
          ...(wantBandpass ? shortlistAllOrders(out, goal, (ranked) => bandpassShortlist(ranked, cands)).map((row) => ({ row, stage: "bandpass" as const })) : []),
          ...(wantLines ? shortlistAllOrders(out, goal, (ranked) => lineShortlist(ranked, cands)).map((row) => ({ row, stage: "lines" as const })) : []),
        ];
        const tasks = picked.flatMap((t) => {
          const driver = loadedRef.current.get(t.row.id);
          return driver ? [{ ...t, driver }] : [];
        });
        const kinds = [prs.length ? "passive radiators" : "", wantBandpass ? "bandpass boxes" : "", wantLines ? "transmission lines" : ""].filter(Boolean);
        const label = kinds.length === 1 ? kinds[0]![0]!.toUpperCase() + kinds[0]!.slice(1) : "More box types";
        const report = (done: number) => {
          if (!live) return;
          setProgress({ label, done, total: tasks.length });
          setPending(extra.length);
        };
        mergeRef.current = () => {
          out.push(...extra.splice(0));
          setPending(0);
          setResults([...out]);
        };
        report(0);
        // In a worker when the browser can (no jank); else here, in slices between paints.
        stopWorker = startSearch(
          { kind: "assistant", base: props.base, goal, tasks, prs },
          {
            step: (st) => st.kind === "assistant" && extra.push(...st.results),
            progress: report,
            done: () => finish(),
            // Keep what came in.
            error: () => finish(),
          },
        );
      };
      stopRef.current = () => finish(true);
      setProgress({ label: "Trying each driver", done: 0, total: cands.length });
      timer = setTimeout(slice, 0);
    })().catch(() => live && setError("Couldn't load the driver database."));
    return () => {
      live = false;
      clearTimeout(timer);
      stopWorker?.();
      stopRef.current = null;
      mergeRef.current = null;
    };
  }, [props.open, step, props.db, goalKey, settingsKey]);

  const brands = useMemo(() => [...new Set((props.db?.drivers ?? []).map((d) => d.brand))].sort(), [props.db]);
  // Closing the launcher keeps the example project, as "Explore live demo project" does.
  const close = () => {
    if (!launch) return props.onClose();
    props.onLaunchChoice?.("closed");
    props.onDemo();
  };
  const toggleBox = (b: AssistantBox) => setGoal({ boxes: goal.boxes.includes(b) ? goal.boxes.filter((x) => x !== b) : [...goal.boxes, b] });

  // Goal: back to the launcher (a goal tile moves on by itself). Limits: back, and on to the results.
  const nav = launch ? null : step === 0 ? (
    <ActionRow align="end" className="assist-nav">
      <Button onClick={() => setLaunch(true)}>
        <Icon name="chevronLeft" /> Back
      </Button>
    </ActionRow>
  ) : step === 1 ? (
    <ActionRow align="end" className="assist-nav">
      <Button onClick={() => setStep(0)}>
        <Icon name="chevronLeft" /> Back
      </Button>
      <Button variant="primary" onClick={() => setStep(3)} disabled={goal.boxes.length === 0}>
        Show matching drivers
      </Button>
    </ActionRow>
  ) : null;
  const driverCount = props.db?.drivers.length ?? 0;

  const kinds = (["sealed", "vented", "pr", "bandpass", "line"] as const).filter((k) => (results ?? []).some((r) => r.box === k));
  const listed = (results ?? []).filter((r) => only === "all" || r.box === only);
  const vol = (l: number) => fmt(l, "vol", unit("vol").unit === "L" ? (l < 10 ? 1 : 0) : 2);
  const chips: { label: string; step: number }[] = [
    { label: SHORT_USE[goal.use], step: 0 },
    { label: goal.space ? `Fits ${spaceText(goal.space, fmt)}` : `≤ ${vol(goal.maxVolume_l)}`, step: 1 },
    { label: `${goal.power_w} W${goal.minLoad_ohm ? ` (≥ ${goal.minLoad_ohm} Ω)` : ""}`, step: 1 },
    { label: `${goal.drivers} × ${goal.sizeMin_in}–${goal.sizeMax_in}″`, step: 1 },
    { label: goal.boxes.filter((b) => offered(b, goal.use)).map((b) => BOX_LABEL[b]).join(" + ") || "No box types", step: 1 },
    ...(goal.brands.length ? [{ label: goal.brands.length === 1 ? goal.brands[0]! : `${goal.brands.length} brands`, step: 1 }] : []),
  ];

  return (
    <dialog
      ref={dlg}
      className={`library assistant${launch ? " lib-framed" : ""}`}
      data-ph-capture-attribute-ui_area="assistant"
      aria-label={launch ? "Start a new project" : "Design assistant"}
      // The native close event also follows our own closing (props.open false): only Escape counts here.
      onClose={() => {
        if (props.open) close();
      }}
      onClick={(e) => {
        // The backdrop, and in the launcher also its empty space: on a phone the launcher fills the
        // screen, so there's no backdrop to tap and taps below the tiles did nothing (#635).
        const empty = launch && e.target instanceof Element && e.target.matches(".lib-inner, .assist-body, .assist-launch, .assist-recent, .assist-recent-end");
        if (e.target === e.currentTarget || empty) close();
      }}
    >
      {/* Focus lands on the dialog itself, not its close button (which then looked selected). */}
      <div className="lib-inner" tabIndex={-1} autoFocus>
        <header className={launch ? "ui-sheet-head" : undefined}>
          {/* The first screen many people see: the app's name and logo, as in its header. */}
          <div className="assist-brand">
            <Logo className="logo" />
            <div>
              <b>Speaker Box Genius</b>
              <h2>{launch ? "Start a new project" : "Design assistant"}</h2>
            </div>
          </div>
          <span className="ui-sheet-actions">
            <Button variant="ghost" icon="close" label="Close" onClick={close} />
          </span>
        </header>
        {!launch && (
          <ol className="assist-steps" aria-label="Steps">
            {STEPS.map(([s, n], i) => (
              <li key={s}>
                <Button variant="ghost" size="sm" aria-current={n === step ? "step" : undefined} onClick={() => setStep(n)}>
                  {i + 1}. {s}
                </Button>
              </li>
            ))}
          </ol>
        )}

        <div className="assist-body">
          {launch && (
            <TileGrid className="assist-launch">
              <Tile
                icon={<UseIcon use="driver" />}
                title="Start with a driver"
                onClick={() => {
                  props.onLaunchChoice?.("driver");
                  props.onHaveDriver();
                }}
              >
                {/* The count arrives with the driver index and can make the text a line longer: the
                    hidden copy with a four-digit count keeps that room from the start, so the
                    centred window doesn't move while it loads (#1848). */}
                <span className="assist-room">
                  <span>{driverTileText(driverCount > 100 ? countOf(driverCount) : "the")}</span>
                  <span aria-hidden="true">{driverTileText(countOf(Math.max(driverCount, 9999)))}</span>
                </span>
              </Tile>
              <Tile
                icon={<UseIcon use="search" />}
                title="Find the best driver for my box or space"
                onClick={() => {
                  props.onLaunchChoice?.("assistant");
                  setLaunch(false);
                }}
              >
                Set your box size, amp power and goal: the assistant simulates every driver to find the matches.
              </Tile>
              <Tile
                icon={<UseIcon use="demo" />}
                title="Explore the live demo project"
                quiet
                onClick={() => {
                  props.onLaunchChoice?.("demo");
                  props.onDemo();
                }}
              >
                Compare sealed, ported and passive radiator boxes for a woofer that&apos;s already loaded.
              </Tile>
            </TileGrid>
          )}
          {launch && (props.onRecent || props.onFile) && (
            <div className="assist-recent" role="group" aria-label="Recent projects">
              {recent.length > 0 && <Subheading level={4}>Recent</Subheading>}
              {props.onRecent &&
                recent.slice(0, 3).map((r) => (
                  <Button
                    key={r.kind === "draft" ? `d:${r.draft.id}` : `s:${r.saved.name}`}
                    variant="ghost"
                    className="assist-recent-item"
                    onClick={() => {
                      props.onLaunchChoice?.("recent");
                      props.onRecent!(r);
                    }}
                  >
                    <span className="assist-recent-name">{recentName(r)}</span>
                    <span className="assist-recent-ago">
                      {/* As Open / Import says it: an autosave and a save of the same project tell apart (T-093). */}
                      {r.kind === "draft" ? "autosaved" : "saved"} · {ago(r.kind === "draft" ? r.draft.savedAt : r.saved.savedAt)}
                    </span>
                  </Button>
                ))}
              <ActionRow className="assist-recent-end">
                {props.onAllRecent && recent.length > 0 && (
                  <Button variant="ghost" onClick={props.onAllRecent}>
                    All…
                  </Button>
                )}
                {props.onFile && (
                  <FileButton
                    variant="ghost"
                    accept={IMPORT_ACCEPT}
                    onFile={(f) => {
                      props.onLaunchChoice?.("open_file");
                      props.onFile!(f);
                    }}
                  >
                    Open a file…
                  </FileButton>
                )}
              </ActionRow>
            </div>
          )}
          {!launch && step === 0 && (
            <>
              <Hint>
                What are you building? The assistant tries every suitable driver in the database and starts your project with the one you pick. This
                sets sensible starting limits; you can change any of them next.
              </Hint>
              <TileGrid>
                {(Object.keys(USES) as AssistantUse[]).map((u) => (
                  <Tile
                    key={u}
                    icon={<UseIcon use={u} />}
                    title={USES[u].label}
                    pressed={goal.use === u}
                    onClick={() => {
                      setGoalRaw(() => {
                        const g = { ...goalFor(u, goal.priority), brands: goal.brands, ...(goal.space ? { space: goal.space } : {}) };
                        saveGoal(g);
                        return g;
                      });
                      setStep(1);
                    }}
                  >
                    {USES[u].hint}
                  </Tile>
                ))}
              </TileGrid>
            </>
          )}

          {!launch && step === 1 && (
            <>
              <Hint>Your limits: the largest box (its net inside volume, all the drivers together), or the space it has to fit.</Hint>
              <Segmented
                label="Box size"
                value={goal.space ? "space" : "volume"}
                options={[
                  { value: "volume", label: "Volume" },
                  { value: "space", label: "My space" },
                ]}
                onChange={(v) => setGoal({ space: v === "space" ? (goal.space ?? { width_cm: 45, height_cm: 40, depth_cm: 40, wall_mm: props.base.volume.wall_mm }) : undefined })}
              />
              {goal.space && (
                <>
                  <>
                    {(["width_cm", "height_cm", "depth_cm"] as const).map((k) => (
                      <Num
                        key={k}
                        label={k === "width_cm" ? "Width" : k === "height_cm" ? "Height" : "Depth"}
                        q="len"
                        value={goal.space![k]}
                        min={5}
                        help="The box's outside size: the space it has to fit (a car boot, a shelf, a corner)."
                        onChange={(v) => setGoal({ space: { ...goal.space!, [k]: v } })}
                      />
                    ))}
                    <Num label="Walls" unit="mm" value={goal.space.wall_mm} min={3} help="Panel thickness." onChange={(wall_mm) => setGoal({ space: { ...goal.space!, wall_mm } })} />
                  </>
                  <Hint>
                    About {vol(spaceGross_l(props.base, goal.space))} inside after the walls and bracing. Each result takes off its own driver, ports and passive radiators, as the
                    volume calculator does, and opens with the calculator set to this space.
                  </Hint>
                </>
              )}
              <>
                {!goal.space && (
                  <Num label="Max box" q="vol" value={goal.maxVolume_l} min={1} help="The largest box that fits (net inside volume, all drivers)." onChange={(maxVolume_l) => setGoal({ maxVolume_l })} />
                )}
                <Num label="Amp power" unit="W" value={goal.power_w} min={1} help="What your amplifier gives into the load below." onChange={(power_w) => setGoal({ power_w })} />
                <Choose<number>
                  label="Amp min load"
                  value={goal.minLoad_ohm}
                  help="The lowest impedance your amplifier is stable into: drivers (and dual voice coils) are wired to stay at or above it."
                  helpOptions={false}
                  options={[1, 2, 4, 8].map((o) => ({ value: o, label: `${o} Ω` }))}
                  onChange={(minLoad_ohm) => setGoal({ minLoad_ohm })}
                />
                <Choose<number>
                  label="Drivers"
                  value={goal.drivers}
                  help="How many drivers share the box."
                  helpOptions={false}
                  options={[
                    { value: 1, label: "1" },
                    { value: 2, label: "2" },
                  ]}
                  onChange={(drivers) => setGoal({ drivers: drivers === 2 ? 2 : 1 })}
                />
                <Choose<number>
                  label="Size from"
                  value={goal.sizeMin_in}
                  help="Smallest driver size to try (nominal, inches)."
                  helpOptions={false}
                  options={SIZES.map((s) => ({ value: s, label: `${s}″` }))}
                  onChange={(sizeMin_in) => setGoal({ sizeMin_in, sizeMax_in: Math.max(sizeMin_in, goal.sizeMax_in) })}
                />
                <Choose<number>
                  label="Size to"
                  value={goal.sizeMax_in}
                  help="Largest driver size to try (nominal, inches)."
                  helpOptions={false}
                  options={SIZES.map((s) => ({ value: s, label: `${s}″` }))}
                  onChange={(sizeMax_in) => setGoal({ sizeMax_in, sizeMin_in: Math.min(sizeMax_in, goal.sizeMin_in) })}
                />
              </>
              <ChipGroup label="Box types">
                <Chip pressed={goal.boxes.includes("sealed")} onClick={() => toggleBox("sealed")}>
                  Sealed
                </Chip>
                <Chip pressed={goal.boxes.includes("vented")} onClick={() => toggleBox("vented")}>
                  Ported
                </Chip>
                <Chip
                  pressed={goal.boxes.includes("pr")}
                  onClick={() => toggleBox("pr")}
                  title="The ported box's size and tuning with the database's passive radiators instead of a port: no port noise, and a small box can tune low. The app's PR finder picks them for the best few drivers after the boxes."
                >
                  Passive radiator
                </Chip>
                {LINE_USES.includes(goal.use) && (
                  <Chip
                    pressed={goal.boxes.includes("line")}
                    onClick={() => toggleBox("line")}
                    title="Mass-loaded (MLTL) and classic transmission lines, folded into a tall cabinet. Worked out for the best few drivers after the boxes, so they take a few seconds more."
                  >
                    Transmission line
                  </Chip>
                )}
                {BANDPASS_USES.includes(goal.use) && (
                  <Chip
                    pressed={goal.boxes.includes("bandpass")}
                    onClick={() => toggleBox("bandpass")}
                    title="4th order (sealed rear, ported front) and 6th order (both chambers ported): more output in a band, but all of it leaves through the ports. Worked out for the best few drivers after the boxes."
                  >
                    Bandpass (4th / 6th order)
                  </Chip>
                )}
              </ChipGroup>
              {goal.boxes.length === 0 && <Notice tone="warn">Choose at least one box type.</Notice>}
              {/* Rarely changed: folded away, with what's set shown on the summary line. */}
              <Disclosure
                title="Advanced & brand filters"
                value={`${goal.boxes.some((b) => b !== "sealed") ? `${portLimitOf(props.base)} m/s · ` : ""}${goal.brands.length ? (goal.brands.length === 1 ? goal.brands[0] : `${goal.brands.length} brands`) : "All brands"}`}
              >
                {goal.boxes.some((b) => b !== "sealed") && (
                  <>
                    <Num
                      label="Chuffing line"
                      unit="m/s"
                      value={portLimitOf(props.base)}
                      min={5}
                      help="Port air speed above this counts as chuffing. 17 m/s keeps a hi-fi port quiet; car SPL builds often accept 25–30. The same setting as System → Settings → Ports."
                      onChange={(v) => props.onPortLimit(v > 0 ? v : 17)}
                    />
                  </>
                )}
                <ChipGroup label="Brands">
                  {brands.map((b) => (
                    <Chip key={b} pressed={goal.brands.includes(b)} onClick={() => setGoal({ brands: goal.brands.includes(b) ? goal.brands.filter((x) => x !== b) : [...goal.brands, b] })}>
                      {b}
                    </Chip>
                  ))}
                </ChipGroup>
                {goal.brands.length > 0 && (
                  <ActionRow>
                    <Button variant="ghost" size="sm" onClick={() => setGoal({ brands: [] })}>
                      All brands
                    </Button>
                  </ActionRow>
                )}
              </Disclosure>
            </>
          )}

          {!launch && step === 3 && (
            <>
              {/* What these results are for, on one line, and a way back to change it. */}
              <ValueRow label={chips.map((c) => c.label).join(" · ")}>
                <Button variant="ghost" size="sm" onClick={() => setStep(1)}>
                  Edit limits
                </Button>
              </ValueRow>
              <Segmented
                label="Sort by"
                value={goal.priority}
                options={(Object.keys(PRIORITIES) as AssistantPriority[]).map((p) => ({ value: p, label: PRIORITIES[p].label, hint: PRIORITIES[p].hint }))}
                onChange={(priority) => setGoal({ priority })}
              />
              {/* Sorting by output or by size needs its frequency: asked for here, where it's used. */}
              {(goal.priority === "loud" || goal.priority === "small") && (
                <>
                  {goal.priority === "loud" ? (
                    <Num label="Loudest at" unit="Hz" value={goal.loudAt_hz} min={10} help="The frequency output is compared at: what “Loudest” ranks on, and the dB each result shows." onChange={(loudAt_hz) => setGoal({ loudAt_hz })} />
                  ) : (
                    <Num label="Target F3" unit="Hz" value={goal.targetF3_hz} min={10} help="“Smallest”: each box is shrunk until its F3 just reaches this." onChange={(targetF3_hz) => setGoal({ targetF3_hz })} />
                  )}
                </>
              )}
              {sharedNote && (sharedNote.pl || dbChanged) && (
                <p className="ui-hint" role="note">
                  {sharedNote.pl ? `This list uses the link's ${sharedNote.pl} m/s chuffing line (now yours too: System → Settings → Ports). ` : ""}
                  {dbChanged ? "The driver database has been updated since this was shared, so the list may differ a little." : ""}
                </p>
              )}
              {/* The box-type filter, and the list's share link on the same row. */}
              <div className="assist-filter-row">
                {kinds.length > 1 && (
                  <Segmented
                    label="Show"
                    value={only}
                    options={(["all", ...kinds] as const).map((k) => ({ value: k, label: k === "all" ? "All" : k === "line" ? "Lines" : BOX_LABEL[k] }))}
                    onChange={(k) => {
                      setOnly(k);
                      setShown(PAGE);
                    }}
                  />
                )}
                <Button size="sm" onClick={() => void shareResults()} disabled={!results?.length} title="A link that opens this list (worked out again from the same limits)">
                  <Icon name="link" />
                  {shareMsg || "Share list"}
                </Button>
              </div>
              {progress && (
                <JobProgress {...progress} stopText onStop={stopRef.current ? () => stopRef.current?.() : undefined}>
                  {pending > 0 && (
                    <Button variant="ghost" size="sm" className="assist-pending" onClick={() => mergeRef.current?.()}>
                      {pending} new {pending === 1 ? "design" : "designs"}: show {pending === 1 ? "it" : "them"} now
                    </Button>
                  )}
                </JobProgress>
              )}
              {error && <Notice tone="warn">{error}</Notice>}
              {stopped && <Hint>Stopped: the best of the drivers tried so far.</Hint>}
              {results && !progress && results.length === 0 && (
                <Notice tone="warn">
                  Nothing in the database fits these limits{goal.priority === "small" ? ` and reaches ${goal.targetF3_hz} Hz` : ""}. Try a bigger box, another driver size
                  {goal.priority === "small" ? ", a higher target F3" : ""}
                  {goal.brands.length ? ", more brands" : ""} or a lower minimum load.
                </Notice>
              )}
              <div className="assist-results">
                {listed.slice(0, shown).map((r, i, all) => (
                  <Fragment key={r.key}>
                    {/* Where "within its limits" ends (#1115): the ranking puts every design within its limits first. */}
                    {r.over.length > 0 && all.findIndex((x) => x.over.length > 0) === i && <Subheading>Over a limit at {goal.power_w} W</Subheading>}
                    <div className="assist-card">
                      <div className="assist-card-head">
                        <b>{r.name}</b>
                        <Chip>
                          <i className="kind-dot" style={{ "--kind": KIND_COLORS[r.box][0] } as CSSProperties} aria-hidden="true" />
                          {r.box === "line" && r.line
                            ? r.line.label
                            : r.bandpass
                              ? `Bandpass ${r.bandpass.order === "4" ? "4th" : "6th"} order`
                              : r.pr
                                ? `Passive radiator${r.pr.count > 1 ? ` ×${r.pr.count}` : ""}`
                                : BOX_LABEL[r.box]}
                        </Chip>
                        {r.badges?.map((b) => (
                          <Chip key={b} tone="accent">
                            {b}
                          </Chip>
                        ))}
                      </div>
                      <div className="assist-card-body">
                        <div className="assist-nums">
                          <span>
                            <b>{r.f3.toFixed(0)} Hz</b> F3
                          </span>
                          <span>
                            <b>{r.loud_db.toFixed(0)} dB</b> at {goal.loudAt_hz} Hz
                          </span>
                          <span>
                            <b>{vol(r.vb_l)}</b> box
                          </span>
                        </div>
                        <Sketch curve={r.curve} color={KIND_COLORS[r.box][0]!} />
                      </div>
                      <p className="assist-facts">
                        {r.bandpass && (
                          <>
                            <span className="assist-spec">{bandpassText(r.bandpass, fmt, vol)}</span>{" "}
                          </>
                        )}
                        {r.pr && (
                          <>
                            <span className="assist-spec">
                              Tuned to {r.fb} Hz with {r.pr.count > 1 ? `${r.pr.count} × ` : "a "}
                              {r.pr.name}, {r.pr.addedMass_g} g added to {r.pr.count > 1 ? "each" : "it"}
                            </span>
                            {`; ${r.pr.count > 1 ? "they use" : "it uses"} ${Math.round(r.pr.prUse * 100)} % of ${r.pr.count > 1 ? "their" : "its"} travel when the driver reaches its Xmax${prCautionNote(r.pr.prUse, props.base.settings.prCaution_pct)}. `}
                          </>
                        )}
                        {r.box === "line" && r.line
                          ? `A line ${fmt(r.line.length_cm, "len")} long, tuned to ${r.fb} Hz${r.line.design.end === "port" ? `, with a ${fmt(r.line.design.portDiameter_cm, "len")} port at the end` : ", open at the end"}, ${
                              r.line.fold.runs === 1 ? "standing straight up (no folds) in a cabinet" : `folded in ${r.line.fold.runs} runs into a cabinet`
                            } ${fmt(r.line.fold.height_cm, "len")} tall, ${fmt(r.line.fold.width_cm, "len")} wide and ${fmt(r.line.fold.depth_cm, "len")} deep (outside)${
                              r.line.fold.bentPort ? "; the port is longer than the cabinet is tall, so bend it" : ""
                            }. `
                          : ""}
                        {r.box === "vented" && r.port && (
                          <>
                            <span className="assist-spec">
                              Tuned to {r.fb} Hz, {portText(r.port, fmt)}
                            </span>
                            {". "}
                          </>
                        )}
                        {wiringText(r, goal.drivers)}
                        Output at {goal.loudAt_hz} Hz is set by {LIMIT_TEXT[r.limitedBy]}.
                        {r.peak_db > 1.5 ? (r.bandpass ? ` ${r.peak_db.toFixed(1)} dB of ripple across the band.` : ` A ${r.peak_db.toFixed(1)} dB hump above F3.`) : ""}
                      </p>
                      {r.over.length > 0 ? (
                        <p className="assist-over">
                          ⚠ At {goal.power_w} W it goes past {r.over.map((o) => (o === "xmax" ? "the cone's Xmax" : o === "port" ? "the port's chuffing limit" : "the PR's Xmax")).join(" and ")}
                          {r.safe_w !== undefined ? `; it's within its limits up to about ${r.safe_w} W` : ""}.
                        </p>
                      ) : r.deep ? (
                        <p className="assist-deep">
                          Deep bass: below {r.deep.below_hz} Hz the cone goes past Xmax at {goal.power_w} W (within it up to {r.deep.safe_w} W). Fine for most music, which has little
                          energy that low; an amp with a subsonic filter removes it.
                        </p>
                      ) : (
                        <p className="assist-safe">
                          {r.subsonic
                            ? `✓ Within its limits at ${goal.power_w} W from ${r.subsonic.below_hz} Hz up. Below that the ${r.box === "pr" ? "cone or PRs go" : "cone goes"} past Xmax (within it up to ${r.subsonic.safe_w} W): use a subsonic filter if your music or films go that low.`
                            : `✓ Within its limits at ${goal.power_w} W, down to 10 Hz.`}
                        </p>
                      )}
                      {r.space && (
                        <p className="assist-note">
                          {r.space.fills
                            ? `Fills your space: ${vol(r.vb_l)} net, after the driver${r.port ? " and port" : r.pr ? " and passive radiators" : r.bandpass ? ", the divider and ports" : ""}.`
                            : `Uses ${vol(r.vb_l)} of the ${vol(r.space.holds_l)} your space holds for it.`}
                          {r.space.portUsesSpace ? " Its port is longer than a cube-shaped box would take: it runs along your space's longest side." : ""}
                        </p>
                      )}
                      {r.gd && (
                        <p className="assist-note">
                          Slow bass: group delay reaches {r.gd.ms} ms at {r.gd.hz} Hz, {cyclesText(r.gd.cycles)} cycles of the note (above about one, the bass starts to sound late
                          or boomy).
                        </p>
                      )}
                      {r.notes.map((n) => (
                        <p key={n} className="assist-note">
                          {n}
                        </p>
                      ))}
                      <ActionRow align="end">
                        {(() => {
                          // Sealed ↔ ported, or a line with the same driver's ported box.
                          // Sealed ↔ ported; a line or a bandpass box with the same driver's ported box.
                          const sibling = results!.find(
                            (x) =>
                              x.driverId === r.driverId &&
                              x.box !== r.box &&
                              (r.box === "line" || r.box === "bandpass" || r.box === "pr" ? x.box === "vented" : x.box === "sealed" || x.box === "vented"),
                          );
                          const open = (rs: AssistantResult[]) => {
                            const d = loadedRef.current.get(r.driverId);
                            if (d) props.onOpen(d, rs, goal, r);
                          };
                          return (
                            <>
                              {sibling && (
                                <Button size="sm" variant="ghost" title="Start with this driver in both boxes, to compare them" onClick={() => open(r.box === "sealed" ? [r, sibling] : [sibling, r])}>
                                  {r.box === "line" || r.box === "bandpass" || r.box === "pr" ? "Open with ported too" : "Open with sealed + ported"}
                                </Button>
                              )}
                              <Button size="sm" title="Start your project with this driver and box" onClick={() => open([r])}>
                                Open
                              </Button>
                            </>
                          );
                        })()}
                      </ActionRow>
                    </div>
                  </Fragment>
                ))}
                {listed.length > shown && (
                  <ActionRow className="assist-more">
                    <Button variant="ghost" size="sm" onClick={() => setShown(shown + PAGE)}>
                      Show {Math.min(PAGE, listed.length - shown)} more (of {listed.length})
                    </Button>
                  </ActionRow>
                )}
              </div>
              <Hint>
                Each driver in the database that fits your limits, in the box the app's presets would give it (sealed Qtc 0.707, ported QB3, as WinISD sizes them unless Settings says textbook), no
                bigger than {goal.space ? "your space holds for it (after its driver, ports and passive radiators)" : "your maximum"}, with ports judged against your {portLimitOf(props.base)} m/s chuffing line{goal.boxes.includes("line") && LINE_USES.includes(goal.use) ? "; transmission lines (MLTL and classic TL from the app's line presets, narrowed to fit) for the best few drivers" : ""}, simulated at {goal.power_w} W{goal.use === "car" ? ` with ${props.base.roomGain.mode === "car" && props.base.roomGain.length_cm > 0 ? `your ${props.base.roomGain.length_cm} cm cabin's gain from System` : props.base.roomGain.mode === "curve" && props.base.roomGain.curve ? "your cabin gain curve from System" : "a typical 2.5 m car cabin's gain"} (output includes it; F3 is the box's own, before cabin gain, as in the summary table)` : ""}. Opening a result starts the project
                with its driver and box. Database values are the manufacturers' published figures: check the datasheet before you buy.
              </Hint>
            </>
          )}
        </div>
        <ScrollFade />
        {nav}
      </div>
    </dialog>
  );
}
