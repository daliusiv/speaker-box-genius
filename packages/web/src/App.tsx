import { boxForMultiWay } from "./cabinetLimits.ts";
import { NO_BOX_ROLES } from "./wayStyle.ts";
import { setPrMount, setWayVolume } from "./prMounting.ts";
import { compareWith, compareMessage } from "./compareDriver.ts";
import { tapGuard } from "./tapGuard.ts";
import { DriveSlider } from "./DriveSlider.tsx";
import { POWER_STEP, powerAt, powerKeyStep } from "./driveStep.ts";
import { Suspense, useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  impedanceMagnitude,
  parseOwdr,
  parseOwpr,
  parseWdr,
  parseWpr,
  resampleMagnitude,
  type HighPassType,
  type SimulationResult,
  TS_PARAMS,
  type Assumed,
  type SimDelta,
} from "@sbg/engine";
import { Icon } from "./Icon.tsx";
import { ChartEmphasis, ChartTitleMenu, CrosshairProvider, LogChart, shortName, type ChartHandle, type Series } from "./LogChart.tsx";
import { TimeChart } from "./TimeChart.tsx";
import { addFilterAt, applyFit, changeFilterType, combineLanes, draggableEq, eqOnlyDb, eqQ, excursionLane, fitToLimits, moveEq, moveHighPass, retune, tunable, worstLimit, type AddType, type Fit, type SealedRef } from "./chartEdit.ts";
import { useUndoable } from "./useUndoable.ts";
import { addSpeakerFile, addWay, allWays, usedFiles, wayHasBox, type WaySource, belowCm, canonical, changedWays, MAX_WAYS, ROLE_NAME, roleOfType, setRole, setBelow, setSolve, setCrossover, setListening, setWayDesign, setWaysXo, setWayXo, speakerDesign, viewOf, wayCount, wayName, WAY_ROLES, type WayRole } from "./speaker.ts";
import { newWayFields } from "./newWayFields.ts";
import { addWayStep } from "./addWayStep.ts";
import { refitPort, portContext } from "./portContext.ts";
import { checkIssuesOf, checkWaysOf, frontChecksOf } from "./checksAll.ts";
import { AddWaySheet, WayBadge, type NewWay } from "./AddWaySheet.tsx";
import { boxInSpeakerText, InSpeakerRows } from "./InSpeakerCard.tsx";
import { BUILD, SpeakerBar, SYSTEM, WaySwitcher, wayBoxText } from "./SpeakerBar.tsx";
import { BoardCutList, IbCard, IbFront, IbSide, ObCard, ObFront, ObSide, TlCard, TlFront, TlSide } from "./BuildOther.tsx";
import { boardOf, buildKind, builtSizeText, ibCutOf, obCutOf } from "./buildKind.ts";
import { type MountApi, FrontPlaces, BandpassFront, bandpassOfProject, BuildFront, BuildSplit, MoveDrivers, MovingNote, SideDrivers, SideSection, sideCaption } from "./SpeakerBuild.tsx";
import { driversKey, framesOnOpen, noFrames, withFrames } from "./driverFrames.ts";
import { mechanicsNow, useMechanics } from "./driverMechanics.ts";
import { estimatedLe } from "./leEstimate.ts";
import { zobel } from "./crossoverPreset.ts";
import type { LoadedFile } from "./WaySourceSheet.tsx";
import { DirectivityCard } from "./DirectivityCard.tsx";
import { useFields } from "./directivityRun.ts";
import { cabinetDepthCm, directivityFrom, fieldJob } from "./speakerDirectivity.ts";
import { baffleShelf, setBaffleShelf } from "./baffleShelf.ts";
import { InputCard, ListeningCard, SYSTEM_TABS, type SystemTab } from "./SystemCards.tsx";
import { PartsTab } from "./PartsTab.tsx";
import { snapOf } from "./startingPoint.ts";
import { applied, BEFORE, keepBefore, KEPT_LINE, onlyInUse, otherVariants } from "./variants.ts";
import { defaultSpliceHz, parseCurve, snapPart, type Curve } from "@sbg/engine";
import { SYSTEM_VOLTS, simulateSpeaker, wayExcursions } from "./speakerSim.ts";
import { sumShift } from "./shareNotes.ts";
import { unpackCurve } from "./curveCodec.ts";
import { setContext, track, trackOnce } from "./telemetry.ts";
import { bestVentedPort, litresText, roundVb_l, sizeBandpassDesign } from "./presets.ts";
import { forOtherDriver, noteBoxes, noteSized, type SizedWith } from "./sizedWith.ts";
import { isExamplePr, SIZE_GOALS, sizeAllForGoal, TO_A_TUNING, type SizeGoal } from "./sizeGoals.ts";
import { loadCandidates, type FinderContext } from "./PrFinder.tsx";
import { sizeForNewDriver } from "./quickStart.ts";
import { initialPanel, PANELS, PanelTabs, rememberPanel, TabRow, type PanelId } from "./PanelTabs.tsx";
import {
  buildQty,
  DEFAULT_STATE,
  decodeStateAny,
  hasProjectLink,
  encodeState,
  encodeStateShort,
  MAX_DESIGNS,
  newId,
  swapCompare,
  type AppState,
  type BandpassDesign,
  type DesignKind,
  type DesignState,
  type EqItem,
  type Settings,
  MAX_MEASURED,
  CONVERTED,
} from "./state.ts";
import { newDesignFor } from "./newLine.ts";
import { applyOwpr, withOpenisdDriver } from "./owprImport.ts";
import { applyWpr } from "./wprImport.ts";
import { addWayRowsFor, flagText, frameOfPhysical, loadCurves, loadDriver, loadIndex, type DbIndex, type LoadedDriver } from "./library.ts";
import { changedText, modification, otherDriver, resetDriver, sourceFor, type LoadedDrivers } from "./driverOrigin.ts";
import { Choose, DriveValue, Num, REPO, useNarrow } from "./components.tsx";
import { EditSlider } from "./EditSlider.tsx";
import { Preview3D } from "./Preview3D.tsx";
import { ProgramControl } from "./ProgramControl.tsx";
import { fmtCrest, signalLabel, simStateOf } from "./programSignal.ts";
import { DriverBrowser } from "./Library.tsx";
import { PwaStatus, usePwa } from "./Pwa.tsx";
import { GettingStarted, LinkNote, useWelcome } from "./Welcome.tsx";
import { TsEditor } from "./TsEditor.tsx";
import { DriverCard } from "./DriverCard.tsx";
import { Button, Card as KitCard, Chip, Dot, Hint, IconCount, OkMark, Qty, SrOnly, Stack, Stats, SPLIT_AT, useWiderThan, FilePicker, FoldRow, Menu, MenuSelect, Notice, Segmented, TextButton, ValueRow, type FilePickerHandle, type MenuItem, HelpText, HelpSheet } from "./ui/index.ts";
import { plotHeight, viewHeight } from "./chartSize.ts";
import { CHART_GROUPS, defaultSlots, parseSlots, pickSlot, resolveSlots, SLOT_COUNT, slotPlace, systemLoadingSlots, type ChartKey, type SystemChartKey } from "./chartSlots.ts";

/** What Size all does: its button's tooltip and help. */
const SIZE_ALL_HELP =
  "Sizes every box for this driver, for a goal. Balanced: sealed Qtc 0.707 (for a Qts near 0.707, where that box runs away, twice Vas and a higher Qtc); ported and PR the flat vented preset (QB3); both sized like WinISD unless Settings says textbook; ported with the simplest port that fits and stays quiet at the driver's rating; bandpass the lowest flat band in its volume. Compact and Deep are the subwoofer calculator's other picks (bandpass boxes are left as they are); To a tuning sizes each ported and PR box for a flat response at the Fb you type. Undo takes it back.";
import { SpeakersRow, VolumePanel } from "./VolumePanel.tsx";
import { type ChamberView } from "./ChamberUI.tsx";
import { chambersOf, type Chamber } from "./chamber.ts";
import { NotifyContext, tooSoon } from "./notify.ts";
import { accept, badgeOf, isDriveIssue, lowerDrive, unaccept, withAccepted, type CheckAction, type CheckedIssue, type Issue, type IssueAction } from "./checks.ts";
import { journeyOf, overFor } from "./journey.ts";
import { JourneyLine, useJourneyHidden } from "./JourneyLine.tsx";
import { ChecksBadge, ChecksContext, ChecksPanel, IssueLine, IssueMark, useBoxIssueId, type ChecksFrom } from "./Checks.tsx";
import { useFixRuns, useOtherWays, withHighPass } from "./checksRun.ts";
import { boxF3Of, forgetWishedParts, matchedSnapshot, passageIssuesOf, subscribeMatched, systemIssues } from "./checksSystem.ts";
import { checksSimFrom, keptSimFor, useSpeakerChecks, type KeptSpeakerSim } from "./speakerChecks.ts";
import { at283V, fillCurves, pendingCurves, userFileIds, usesDbCurves, wantsDbCurves, withDbCurves, type CurvesNote } from "./dbCurves.ts";
import { cleanScaleOf, fixCardOf, hpLossDb, otherOverCount, pickFixInput, planFix, type FixCardAction, type FixInput } from "./checksFix.ts";
import { WaysCard } from "./WaysCard.tsx";
import { cabinetPlan, mainSpaceOff } from "./sections.ts";
import { cabinetStep, fitFrontForWays, removeWayAt, setBuiltAs, changeExtraMode, resizeCabinet, setChamber, setSpeakerVb, type ExtraSpace, type LastResize } from "./cabinet.ts";
import { holePlacesOf, withVent } from "./ventPlace.ts";
import { BuildBack, HolePlaces } from "./VentViews.tsx";
import { asBuilt, buildFindingsOf, defaultBuildWhat, shownInBuild } from "./buildCut.ts";
import { buildTabOf } from "./layoutWarnings.ts";
import { DriveSheet } from "./DriveSheet.tsx";
import {
  OB_FRAME,
  airOf,
  endCorrectionOf,
  amplifierLoad,
  baffleDbFor,
  lowDrive,
  ratedPowerOf,
  subOnly,
  ampScaleOf,
  ratedScaleOf,
  alignmentDriver,
  colorOf,
  dvcFactors,
  prGroupLabels,
  prXmaxes,
  dimensionsFor,
  coilLabel,
  driveLabel,
  driveMathText,
  systemVoltsOf,
  driverInputOf,
  simOptionsOf,
  roomGainOf,
  lowEdge,
  minus3Points,
  compareShort,
  solveDriver,
  runDesigns,
  vbOf,
  switchDrive,
  builtVbOf,
  shownVbOf,
  backDepthOf,
  limitsOf,
  subsonicCandidates,
  checkFromHz,
  portLimitOf,
  presetPreview,
  airLimitOf,
  AIR_COMPRESSION_CAUTION,
  driveAt,
  deepSplitOf,
  DEEP_ALLOW,
  DEEP_FLOOR_HZ,
  type Limits,
  LIMIT_CHART,
  LIMIT_NAME,
  type Design,
  type LimitKind,
  onlyOpenBaffles,
} from "./sim.ts";
import { useDesigns } from "./designRunner.ts";
import { useTransients } from "./transientRunner.ts";
import { PowerChart, POWER_VIEWS, type PowerView } from "./PowerChart.tsx";
import { eta0Of, hasAirDistortion, hasBoxAir, linkCabinet, linkedDesign, linkVolume } from "./sim.ts";
import { candidateInput, similarBoxes, similarJob, targetInput } from "./similarApp.ts";
import { startSearch } from "./search.ts";
import { RoomGainSection } from "./RoomGain.tsx";
import { dipoleEq } from "./dipoleEq.ts";
import { BaffleFrdSheet, loadFrd } from "./BaffleFrd.tsx";
import type { FrdFile } from "./baffleFrd.ts";
import { HighPassSection } from "./HighPass.tsx";
import { AirChart } from "./AirChart.tsx";
import { AddBoxMenu, DesignCard } from "./Designs.tsx";
import { useFolded } from "./fold.ts";
import { KeepClosedOnError, lazyChunk, loadChunk } from "./lazyChunk.ts";
import { ViewFallback } from "./ViewFallback.tsx";
import type { BuildExportId } from "./BuildSheet.tsx";

// Views that aren't on the first screen load after it, so a first visit on a slow phone or tablet starts
// sooner (the startup script was ~1.45 MB). App prefetches them once it has drawn (prefetchViews).
/** System's issues by group (checksSystem.ts) and the chart their Show goes to. */
const SYSTEM_CHART_OF: Partial<Record<string, SystemChartKey>> = { impedance: "impedance", response: "response" };
const loadSystemView = () => import("./SystemView.tsx");
const loadBuild = () => Promise.all([import("./BuildSheet.tsx"), import("./WorkshopPack.tsx")]);
const loadSettings = () => import("./SettingsPanel.tsx");
const SystemCharts = lazyChunk(() => loadSystemView().then((m) => ({ default: m.SystemCharts })), "SystemCharts");
/**
 * System's chart cards while its charts' code loads (#1128): each shown slot's frame with the driver
 * picker's loading bar, in place of a blank page under the drive bar.
 */
/** A chart card's left + right inset, and its height past the plot (title row, axis labels, insets), at 1280 px. */
const CARD_INSET_X = 32;
const CHART_CARD_EXTRA = 63;
function SystemChartsLoading(props: { perRow: 1 | 2 }) {
  const slots = (() => {
    try {
      return systemLoadingSlots(localStorage.getItem("sbg.systemSlots"));
    } catch {
      return systemLoadingSlots(null);
    }
  })();
  // As tall as the charts they stand in for (#490): 84 px cards let the column collapse and jump back.
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = grid.current;
    const cell = el?.querySelector(".system-cell");
    if (!el || !cell) return;
    el.style.setProperty("--system-loading-h", `${plotHeight(cell.getBoundingClientRect().width - CARD_INSET_X, viewHeight()) + CHART_CARD_EXTRA}px`);
  }, []);
  return (
    <div className="system-charts system-loading">
      <div ref={grid} className={`system-grid${props.perRow === 2 ? " two" : ""}`}>
        {slots.map(({ key, slot }) => (
          <div key={key} className="system-cell" style={{ "--slot": slot } as CSSProperties}>
            <KitCard flush>
              <progress className="lib-loading" aria-label="Working out the speaker" />
              <Hint className="directivity-note">Working out the speaker (a few seconds)…</Hint>
            </KitCard>
          </div>
        ))}
      </div>
    </div>
  );
}
const SystemPanel = lazyChunk(() => loadSystemView().then((m) => ({ default: m.SystemPanel })), "SystemPanel");
const BuildSheet = lazyChunk(() => import("./BuildSheet.tsx").then((m) => ({ default: m.BuildSheet })), "BuildSheet");
const WorkshopPack = lazyChunk(() => import("./WorkshopPack.tsx").then((m) => ({ default: m.WorkshopPack })), "WorkshopPack");
const SettingsPanel = lazyChunk(() => loadSettings().then((m) => ({ default: m.SettingsPanel })), "SettingsPanel");
// The export window (every file format) and the way-source window open on a tap; they load in the background.
const ExportWindow = lazyChunk(() => import("./ExportWindow.tsx").then((m) => ({ default: m.ExportWindow })), "ExportWindow");
// The submit form (and the database's record checks it runs) loads when it opens (#1043: startup bundle).
const SubmitDialog = lazyChunk(() => import("./SubmitDialog.tsx").then((m) => ({ default: m.SubmitDialog })), "SubmitDialog");
const WaySourceSheet = lazyChunk(() => import("./WaySourceSheet.tsx").then((m) => ({ default: m.WaySourceSheet })), "WaySourceSheet");

/** Fetch the on-demand views while the app is idle, so opening them later (or offline) has no wait. */
function prefetchViews() {
  const run = () => void Promise.all([loadSystemView(), loadBuild(), loadSettings()]).catch(() => {});
  if ("requestIdleCallback" in window) requestIdleCallback(run, { timeout: 5000 });
  else setTimeout(run, 2000);
}
import { usePanelFit, useSpeakerBarHeight } from "./panelFit.ts";
import { addMeasured, MeasuredCard, measuredSeries } from "./Measured.tsx";
import { reportUrl, ShareButton } from "./Share.tsx";
import { AppFooter } from "./AppFooter.tsx";
import { DspExportPanel } from "./DspExport.tsx";
import { EqSection, TYPE_LABEL as EQ_TYPE_LABEL } from "./Eq.tsx";
import { measurementOf, MeasurePanel, type Measurement } from "./Measure.tsx";
import { fmtQ, fmtVb, UnitsContext } from "./units.ts";
import { AppMenu } from "./AppMenu.tsx";
import { OpenWindow } from "./OpenWindow.tsx";
import { XsimImportSheet, type XsimPending } from "./XsimImportSheet.tsx";
import { ago, importKind, type ImportUse } from "./formats/imports.ts";
import { clearPrefs } from "./prefs.ts";
import { canKeepDrafts, draftName, draftOnHide, lastOpenAt, newDraft, putDraft, seeDraft, tabId, takeDraftId, type Draft, type RecentItem } from "./drafts.ts";
import { followSavedAs, forgetSavedAs, markSavedAs, openSavedState, projectSteps, readProjectFile, SAVE_BLOCKED } from "./formats/project.ts";
import { fileId, getFiles, knownFiles, putFiles } from "./fileStore.ts";
import { tidyFileStore } from "./fileTidy.ts";
import { useKeptMemo, useKeptWhile } from "./useKeptMemo.ts";
import { driverExtras, type ImportReport } from "./importReport.ts";
import { ImportNotice } from "./ImportNotice.tsx";
import { assistantRole, openResults, withDriver } from "./assistant.ts";
import type { SharedResults } from "./assistant.ts";
import { ASSISTANT_HASH, SHARED_LINK, SHARED_RESULTS, START_IN_ASSISTANT, untouched } from "./start.ts";
import { DesignAssistant } from "./DesignAssistant.tsx";
import { Logo, Sparkle } from "./Logo.tsx";
import { SUBMIT_ENDPOINT, submitDriverUrl, TURNSTILE_SITE_KEY } from "./submit.ts";
import { dbLookup, prSubmitFields, sendSubmission, submitFields } from "./submitForm.ts";
import { applyHornresp } from "./hornrespBox.ts";
import { SubmitPrContext, type SubmitStatus } from "./submitContext.ts";
import type { SubmissionFields } from "../../db-tools/src/submission.ts";
import { fromDatabase, nameAfterTsEdit, nameKind } from "./driverName.ts";
import { measuredTs } from "./measuredTs.ts";
import { EQ_HANDLE, GUIDE, GUIDE_DIM, LIMIT } from "./palette.ts";
import { designProgram, headroomCell, sideLimitText } from "./chartProps.ts";
import { delayChart, excursionChart, impedanceChart, maxSplChart, MAX_MODES, MAX_MODE_INFO, type MaxMode, portChart, prChart, pressureChart, relRefOf, responseChart, splWindow, valueAt, zaChart, type ChartInput, excursionOfText, excursionText, XVIEWS, XVIEW_ORDER, xviewUnit, type XView } from "./chartProps.ts";

const LIMIT_RED = LIMIT.xmax;

/** What the excursion charts' other views mean (their ⓘ). None for excursion itself. */
function motionInfo(view: XView, what: "cone" | "pr", excursion: AppState["settings"]["excursion"]): ReactNode {
  if (view === "x") return undefined;
  const mass = what === "cone" ? "Mms, air load included" : "Mmp, with any added mass";
  const one = what === "cone" ? "per driver" : "per passive radiator";
  const kind = excursion === "pp" ? "peak-to-peak" : excursion === "rms" ? "RMS" : "peak";
  return (
    <>
      <p>
        {view === "pct"
          ? `Excursion as a share of Xmax (one way peak against one way peak, whatever Settings shows excursion as): 100 % is Xmax, so drivers and PRs with different Xmax read on one scale.`
          : view === "vol"
            ? `The air it moves (${kind}, ${one}): Sd × excursion. Compare a cone with its PRs: together they must move the air the port would.`
            : view === "v"
              ? `How fast it moves (${kind}, ${one}): 2πf × excursion.`
              : view === "a"
                ? `Its acceleration (${kind}, ${one}) in g (9.81 m/s²): (2πf)² × excursion.`
                : `Moving mass × acceleration (${kind}, ${one}; ${mass}), the force it pushes into the box, as VituixCAD's peak force. How several add up on the cabinet depends on which way they face.`}
      </p>
      <p>Red still marks excursion past Xmax: the dashed line or curve is Xmax in this unit, so a curve crossing it reaches Xmax. Past Xmax the model is linear and a real driver moves less than shown.</p>
    </>
  );
}
/** Runs `fn` each time `open` turns true by the user's hand (not for how the app started). */
function useOpened(open: boolean, fn: () => void) {
  const was = useRef(open);
  useEffect(() => {
    if (open && !was.current) fn();
    was.current = open;
  }, [open]);
}

const NO_EXCURSIONS: ReturnType<typeof wayExcursions> = [];

export type ChartId = "excursion" | "pr" | "port" | "maxspl" | "power" | "impedance" | "za" | "delay" | "transient" | "pressure" | "air";

/** The picker's two-part label: the model bold, then brand · nominal Ω · size from the database row. */
function chosenOf(
  s: AppState,
  source: { name: string; id?: string } | null,
  db: DbIndex | null | undefined,
): { model: string; meta?: string } {
  const row = source && fromDatabase(s.driverName, source) && source.id ? db?.drivers.find((r) => r.id === source.id) : undefined;
  if (!row) return { model: s.driverName.trim() || "Unnamed driver", meta: `${s.nominal_ohms} Ω` };
  const ohms = row.coil_ohms ? `${row.coil_ohms}+${row.coil_ohms} Ω` : `${row.ohms} Ω`;
  return { model: row.model, meta: [row.brand, ohms, row.size_in ? `${row.size_in}″` : null].filter(Boolean).join(" · ") };
}

/** Said when the address carries a project that can't be read: as the app opens, or pasted into an open tab. */
const BAD_LINK = "This link couldn't be opened. It may be damaged or from a newer version.";

const asOpening = (s: AppState, n: number): AppState => ({ ...s, volume: { ...s.volume, openedAs: n } });

export function App(props: { initial: AppState | null; resumed?: Draft | null; /** The address carried a project that couldn't be read. */ badLink?: boolean }) {
  // The project as stored (way 0 on top, other ways in `speaker`) with undo; screens see the selected way's view.
  const { state: stored, setState: setStored, undo: undoStored, redo: redoStored, canUndo, canRedo, stepped } = useUndoable<AppState>(() => (props.initial ? asOpening(boxForMultiWay(props.initial), 0) : DEFAULT_STATE), cabinetStep);
  useEffect(prefetchViews, []);
  /** The selected way (speaker.ts): navigation, so outside undo and links. 0 for one-way projects. */
  // /crossover/#… (and ?view=system) opens a multi-way speaker on its System view.
  const [selNow, setSel] = useState(() => (typeof location !== "undefined" && new URLSearchParams(location.search).get("view") === "system" && props.initial?.speaker ? SYSTEM : 0));
  // The Speaker bar shows a switch at once; the screens follow on a deferred copy, so the tap paints
  // before a way's charts or System's sums are worked out (#739: switches took 0.5–1.3 s on phones).
  const selShown = useDeferredValue(selNow);
  // A way an undo took away while it showed (Add a way, then Undo): the first way, until the effect below resets the pick.
  const sel = selShown >= wayCount(stored) ? 0 : selShown;
  /** The way whose screens show: the selected one, or the woofer behind the System view. */
  const wayIdx = Math.max(sel, 0);
  const state = useMemo(() => viewOf(stored, wayIdx), [stored, wayIdx]);
  /** Every change goes through the view: an updater gets the selected way's view, and what comes back is stored canonical. */
  const setState = useCallback(
    (v: AppState | ((s: AppState) => AppState), opts?: { step?: boolean; start?: boolean; hold?: boolean }) =>
      setStored((s) => canonical(typeof v === "function" ? v(viewOf(s, wayIdx)) : v), opts),
    [setStored, wayIdx],
  );
  /** A discrete action (load, import, delete…): its own undo step, never merged with typing around it. */
  const setStep = (v: AppState | ((s: AppState) => AppState)) => setState(v, { step: true });
  /**
   * A whole project opened (link, file, saved): back to its first way. It goes into its own draft
   * (`draft`: carry on in that one), so the project it replaces stays in Recent as it was.
   */
  const openProject = (s: AppState, opts?: { draft?: string; keepOpen?: boolean }) => {
    setSel(0);
    forgetWishedParts();
    projectOpened.current = true;
    openedCount.current++;
    if (opts?.draft) takeDraftId(opts.draft);
    else newDraft();
    draftWait.current = true;
    setSizedFor(null);
    setSizeReport(null);
    setSysPhase(false);
    setSysNulls(false);
    setSysZPhase(false);
    setComparedWith(null);
    // keepOpen: the start sheet's first way joins this step (`hold`), so one undo goes back to the project in use, not the example.
    const opened = asOpening(boxForMultiWay(canonical(s)), openedCount.current);
    openings.current.set(openedCount.current, { saved: opened });
    setStored(opened, opts?.keepOpen ? { start: true } : { step: true });
  };
  /** Add a way just changed the project: the cabinet toast (below) also names a front that grew for it (#1132). */
  const wayAdded = useRef(false);
  /** Add a way's own toast says what it changed (built as a box, #1493; its box at the least it can be built at, #1311): the cabinet toast stays quiet. */
  const boxedByAdd = useRef(false);
  /** A project was just opened: the cabinet toast (below) starts over from it, as on mount (#1121). */
  const projectOpened = useRef(false);
  /** Projects opened so far: Checks works the speaker out for a new one before showing a count (#1301 item 5). */
  const openedCount = useRef(0);
  /** Each project opened (`volume.openedAs`): as it was saved, and as opening it first left it (#1975). Kept, as undo can go back to a step from before its drivers' frames were read. */
  const openings = useRef(new Map<number, { saved: AppState; first?: AppState; /** None of its drivers has a frame in the database. */ none?: true }>());
  if (props.initial && !openings.current.has(0)) openings.current.set(0, { saved: asOpening(boxForMultiWay(props.initial), 0) });
  /** The launcher just swapped in the example to start from: the start sheet's change joins that step. */
  const freshStart = useRef(false);
  /** The first way from the start sheet: one undo step with the launcher's fresh start, if there was one. */
  const setStartStep = (v: AppState) => {
    if (freshStart.current && untouched(latest.current)) setState(v, { hold: true });
    else setStep(v);
    freshStart.current = false;
  };
  /** The next address is the project as it was opened: not a change to keep yet. */
  const draftWait = useRef(true);
  // A short message with an Undo button after changes that replace or remove work.
  // `changed`: the action the toast reports changed the project (#1301 item 3: Undo shows only then);
  // worked out after the change lands, from the project as it was when the toast was asked for (`before`).
  const [toast, setToast] = useState<{ text: string; id: number; action?: { label: string; run: () => void; plain?: boolean }; noUndo?: boolean; before?: AppState; changed?: boolean } | null>(() =>
    props.badLink ? { text: BAD_LINK, id: Date.now() } : null,
  );
  /** A toast; `changed`: set by callers that report a change already made (an effect after it), else worked out. */
  const notify = (text: string, action?: { label: string; run: () => void; plain?: boolean }, opts?: { changed?: boolean }) =>
    setToast({ text, id: Date.now(), action, ...(opts?.changed !== undefined ? { changed: opts.changed } : { before: storedRef.current }) });
  // Undo/redo of a change in another way shows that way (and says so).
  const storedRef = useRef(stored);
  storedRef.current = stored;
  const undoFrom = useRef<AppState | null>(null);
  const undo = useCallback(() => {
    undoFrom.current = storedRef.current;
    undoStored();
  }, [undoStored]);
  const redo = useCallback(() => {
    undoFrom.current = storedRef.current;
    redoStored();
  }, [redoStored]);
  useEffect(() => {
    const n = wayCount(stored);
    if (selNow >= n) setSel(0);
    const before = undoFrom.current;
    undoFrom.current = null;
    // Undo or redo of an import: its report goes with it (#1254).
    if (before && before !== stored && otherDriver(viewOf(before, wayIdx), viewOf(stored, wayIdx))) setImportReport(null);
    if (!before || n < 2 || before === stored) return;
    const ways = changedWays(before, stored);
    if (sel >= 0 && ways.length === 1 && ways[0] !== sel && ways[0]! < n) {
      setSel(ways[0]!);
      const role = stored.speaker.ways[ways[0]!]!.role;
      setToast({ text: `Undo changed the ${ROLE_NAME[role].toLowerCase()}: showing it.`, id: Date.now(), changed: true });
    }
  }, [stored]);
  // Undo or redo past the opening of a project: what shows isn't the save the tab's project was (#1152).
  const steps = useRef<ReturnType<typeof projectSteps> | null>(null);
  useEffect(() => {
    if ((steps.current ??= projectSteps())(stored, tabId())) forgetSavedAs();
  }, [stored]);
  // Measurement files no draft or saved project has used for a month leave the file store (#1326).
  useEffect(() => {
    const t = setTimeout(() => void tidyFileStore().catch(() => 0), 20_000);
    return () => clearTimeout(t);
  }, []);
  // A multi-way speaker's files: their original text from this browser's file store; any it hasn't
  // got (a link from someone else, or storage the browser cleared) run on the link's packed copies.
  // Database curves are left out: their packed copy is the original (#1118).
  const fileKey = userFileIds(canonical(stored).speaker.files).sort().join(",");
  const [packedOnly, setPackedOnly] = useState<string[]>([]);
  useEffect(() => {
    const ids = fileKey ? fileKey.split(",") : [];
    let live = true;
    void getFiles(ids).then((have) => live && setPackedOnly(ids.filter((id) => !have.has(id))));
    return () => {
      live = false;
    };
  }, [fileKey]);
  // System: every way and the sum (only while it's open).
  const systemOpen = sel === SYSTEM;
  // Build: the whole speaker's cabinet (the woofer's box, whose front is the baffle).
  const buildOpen = sel === BUILD;
  // One way (#1251): Build shows the cabinet built for the box in the speaker; opening it stores
  // nothing, and an edit made in Build starts from what it shows, so that is when the link is stored.
  const inBuild = (s: AppState) => (buildOpen ? shownInBuild(s) : s);
  const bStored = useMemo(() => (buildOpen ? shownInBuild(stored) : stored), [buildOpen, stored]);
  const bState = useMemo(() => viewOf(bStored, wayIdx), [bStored, wayIdx]);
  /** An edit made in Build: an updater gets the project as Build shows it. */
  const setBuilt: typeof setStored = (v, opts) => setStored(typeof v === "function" ? (s) => v(inBuild(s)) : v, opts);
  // One cabinet (#1052): an edit made outside Build that changes the worked-out side says so (D9);
  // an old project joined to the one cabinet says so once (D3). Undo takes either back.
  const cabinetSeen = useRef<{ s: AppState; side: number | null; joined: boolean }>({ s: stored, side: null, joined: !!canonical(stored).speaker.cabinet?.solve });
  useEffect(() => {
    const prev = cabinetSeen.current;
    if (prev.s === stored) return;
    const plan = cabinetPlan(stored);
    const side = plan ? (plan.solved === "height" ? stored.volume.height_cm : plan.solved === "depth" ? stored.volume.depth_cm : null) : null;
    const joined = !!canonical(stored).speaker.cabinet?.solve;
    cabinetSeen.current = { s: stored, side, joined };
    // Another project opened (Recent, Open, a link, New, the demo): not an edit, nothing to say (#1121).
    const opened = projectOpened.current;
    projectOpened.current = false;
    const added = wayAdded.current;
    wayAdded.current = false;
    const boxedNow = boxedByAdd.current;
    boxedByAdd.current = false;
    // `stepped`, not `undoFrom`: the effect above has cleared that by now (#1666).
    if (!plan || stepped || opened || boxedNow) return;
    if (!prev.joined && joined && wayCount(stored) > 1 && wayCount(prev.s) > 1) {
      notify(`Every way is now built in the one cabinet, each box at its own volume: depth ${stored.volume.depth_cm} cm.`, { label: "Undo", run: undo }, { changed: true });
      return;
    }
    // The front Add a way grew (#1132): its height and width, before the worked-out side.
    const was = prev.s.volume;
    const grown = added ? (["height", "width"] as const).filter((k) => k !== plan.solved && Math.abs(stored.volume[`${k}_cm`] - was[`${k}_cm`]) >= 0.1) : [];
    // A project's second way: the one-way box had no worked-out side, so the depth it had.
    const from = prev.side ?? (grown.length > 0 && plan.solved === "depth" ? was.depth_cm : null);
    const sideMoved = from !== null && side !== null && Math.abs(from - side) >= 0.1;
    if (!buildOpen && (sideMoved || grown.length > 0)) {
      const parts = [...grown.map((k) => `${k} ${was[`${k}_cm`]} → ${stored.volume[`${k}_cm`]} cm`), ...(sideMoved ? [`${plan.solved} ${from} → ${side} cm`] : [])];
      const text = `Cabinet ${parts.join(", ")}.`;
      // A main space left bigger than its box (Checks: cabinet_spare): Show opens that row; Undo stays (#1120).
      const main = plan.spaces[0];
      if (main && mainSpaceOff(main) === "spare") notifyIssue(text, `cabinet_spare:${canonical(stored).speaker.ways[main.way]?.id ?? String(main.way)}`, { changed: true });
      else notify(text, { label: "Undo", run: undo }, { changed: true });
    }
  }, [stored]);
  useEffect(() => {
    const raw = props.initial;
    if (raw && wayCount(raw) > 1 && !canonical(raw).speaker.cabinet?.solve && cabinetPlan(stored)) notify(`Every way is now built in the one cabinet, each box at its own volume: depth ${stored.volume.depth_cm} cm.`);
  }, []);
  const [extraMode, setExtraMode] = useState<ExtraSpace>("below");
  // The note on the last cabinet resize, shown only while the project is still what it made (undo or any other edit retires it).
  const [buildNote, setBuildNote] = useState<{ text: string; for: AppState } | null>(null);
  /** The last cabinet resize (state before it, its size patch, the state it made): a new "When the size changes" choice redoes it. */
  const lastResize = useRef<LastResize | null>(null);
  const packRef = useRef<HTMLDivElement>(null);
  const [buildPick, setPick] = useState(() => Math.max(0, wayCount(stored) - 1));
  // Build › Ways: the way row open (one at a time); picking a driver in the views opens its row.
  const [openWay, setOpenWay] = useState<number | null>(null);
  const setBuildPick = (i: number) => {
    setPick(i);
    if (i < wayCount(storedRef.current)) setOpenWay(i);
  };
  const [buildScreen, setBuildScreen] = useState<"views" | "cut">("views");
  // A way's response data (its FRD/ZMA, or a traced curve): the new files and the way's source in one undo step.
  const applySource = (i: number, source: WaySource, added: LoadedFile[]) => {
    let next = storedRef.current;
    for (const a of added) {
      const r = addSpeakerFile(next, a.id, a);
      if (typeof r === "string") return notify(r);
      next = r;
    }
    setStored(setWayXo(next, i, { source }), { step: true });
    track("tool_opened", { tool: "way_source" });
  };
  // The response-data sheet opened from a way's In the speaker card.
  const [sourceReq, setSourceReq] = useState<{ way: number; trace: boolean } | null>(null);
  // Checks' "Cross at …" on a crossover gap: System crosses that way at the gap's edge (#1345 item 4).
  const [crossAtReq, setCrossAtReq] = useState<{ way: string; n: number } | null>(null);
  const [systemShow, setSystemShow] = useState<{ chart: SystemChartKey; n: number } | null>(null);
  // A multi-way speaker's ways have no Build of their own: the whole speaker's is on the Speaker bar.
  // A multi-way speaker's way: Driver, and Boxes when it has a box. Signal and Settings are on System &
  // crossover, the cabinet on the speaker's Build.
  // Every way (one or more): Driver, and Boxes when it has a box. Signal, Build and Settings are on System and Build.
  const wayBoxed = sel >= 0 ? wayHasBox(viewOf(stored, Math.max(sel, 0))) : true;
  const wayPanels = PANELS.filter((p) => p.id === "driver" || (p.id === "boxes" && wayBoxed));
  const [silent, setSilent] = useState<Set<string>>(() => new Set());
  const [systemTab, setSystemTab] = useState<SystemTab>("ways");
  // One cabinet: the chambers in this way's box, or the box this way is built in.
  const chambers = useMemo(() => chambersOf(stored), [stored]);
  const chamberView = (c: Chamber): ChamberView => ({ c, name: wayName(stored, c.way), host: wayName(stored, c.host) });
  const hostedChambers = chambers.filter((c) => c.host === wayIdx).map(chamberView);
  const [anglesOn, setAnglesOn] = useState(false);
  const [targetsOn, setTargetsOn] = useState(false);
  /** The crossover variant drawn dashed on Response and Impedance, by its name (#587); null: none. */
  const [comparedWith, setComparedWith] = useState<string | null>(null);
  // System's Phase, Reverse nulls and impedance Phase switches: kept while System is closed, off for a new or opened project (#1122).
  const [sysPhase, setSysPhase] = useState(false);
  const [sysNulls, setSysNulls] = useState(false);
  const [sysZPhase, setSysZPhase] = useState(false);
  const curveCache = useRef(new Map<string, Curve>());
  const fileCurve = useCallback(
    (id: string): Curve | null => {
      const f = canonical(storedRef.current).speaker.files?.[id];
      if (!f) return null;
      const text = knownFiles([id])[id];
      // A database curve not fetched yet (a link just opened): nothing to draw until it arrives.
      if (!text && !f.packed) return null;
      const key = `${id}:${text ? "full" : "packed"}`;
      const hit = curveCache.current.get(key);
      if (hit) return hit;
      let c: Curve | null = null;
      try {
        c = text ? parseCurve(text, f.kind === "frd" ? "spl" : "impedance", 10, { phase: true }) : unpackCurve(f.packed).curve;
      } catch {
        c = unpackCurve(f.packed).curve;
      }
      curveCache.current.set(key, c);
      return c;
    },
    [],
  );
  // The sums run on a deferred copy, so typing and dragging stay smooth on slow phones (the charts catch up).
  const simStored = useDeferredValue(stored);
  /** Reverse-null check: this way's polarity flipped in the System sums only (not saved). */
  const [nullWay, setNullWay] = useState<string | null>(null);
  const checkState = useKeptMemo(() => {
    const c = canonical(simStored);
    const i = c.speaker.ways.findIndex((w) => w.id === nullWay) ?? -1;
    return i >= 0 ? setWayXo(c, i, { invert: !c.speaker.ways[i]!.invert }) : simStored;
  }, [simStored, nullWay]);
  const angleList = anglesOn ? [15, -15, 30, -30] : [];
  // The deferred copy can still be the project before an open or import: wait for it to have ways.
  const simReady = systemOpen;
  // Checks' worker sums the speaker on the other tabs (#1182): System's first open shows that result
  // when it is this project's, instead of running every way on the page (#1304). That result is one
  // object shared by Checks and System: read it, never mutate it.
  const checksKept = useRef<KeptSpeakerSim | null>(null);
  const systemSim = useKeptWhile(simReady, () => keptSimFor(checksKept.current, checkState, silent, fileCurve, angleList)?.result ?? simulateSpeaker(checkState, { file: fileCurve, silent, angles: angleList }), [checkState, silent, fileCurve, packedOnly, anglesOn]);
  // The speaker's result can lag the project by a render (checkState is deferred): one drawn for a way
  // just removed would index a way that's gone, so System waits for the result that matches.
  const system = systemSim && systemSim.ways.length === canonical(stored).speaker.ways.length ? systemSim : null;
  // The variant compared with (#587): one more simulation of the speaker, on the same deferred project, only while System shows it.
  const comparedVariant = useMemo(() => (comparedWith ? otherVariants(checkState).find((v) => v.name === comparedWith) : undefined), [checkState, comparedWith]);
  const comparedSim = useKeptWhile(simReady && systemOpen && !!comparedVariant, () => simulateSpeaker(applied(checkState, comparedVariant!), { file: fileCurve, silent, angles: [] }), [checkState, comparedVariant, silent, fileCurve, packedOnly]);
  // Save & Export's Build items (#1128): run in Build's cut list, a hidden one when Build isn't open.
  const [buildExport, setBuildExport] = useState<{ what: BuildExportId; n: number } | null>(null);
  // Build's workshop pack: the speaker's sum for its crossover and response pages (every way heard, on axis).
  const packSim = useKeptWhile(sel === BUILD || buildExport?.what === "workshop-pack", () => simulateSpeaker(checkState, { file: fileCurve, silent: new Set<string>(), angles: [] }), [checkState, fileCurve, packedOnly]);
  const overlayId = typeof canonical(simStored).speaker.crossover.systemOverlay === "string" ? (canonical(simStored).speaker.crossover.systemOverlay as string) : null;
  const overlay = useMemo(() => (systemOpen && overlayId ? fileCurve(overlayId) : null), [systemOpen, overlayId, fileCurve, packedOnly]);
  // Kept while System is closed, so reopening it with the project unchanged doesn't run every way again (#1360).
  const excursion = useKeptWhile(simReady, () => (checksKept.current?.s === simStored ? checksKept.current.sim.excursion : wayExcursions(simStored)), [simStored]) ?? NO_EXCURSIONS;
  // System's findings for Checks on every tab (#1182): from System's own sim while it's open (and
  // not flipping a way for a reverse null), else from the same sim run in a worker.
  const checksFrom = checksSimFrom(simStored, systemOpen && nullWay === null && !!system);
  const checksFromSystem = checksFrom === "system" && system ? { result: system, excursion } : null;
  // The opened project's count once the sims have caught up with it (simStored is deferred).
  const checksOpened = useRef(0);
  if (simStored === stored) checksOpened.current = openedCount.current;
  const checksSim = useSpeakerChecks(checksFrom === "worker", simStored, silent, fileCurve, checksOpened.current, undefined, checksKept);
  const matchedV = useSyncExternalStore(subscribeMatched, matchedSnapshot);
  // Directivity: the drivers' fields on the cabinet come from a worker (seconds); the sums are quick.
  const dirJob = useMemo(() => (system ? fieldJob(checkState, system) : null), [system, checkState]);
  const dirFields = useFields(dirJob);
  const directivity = useMemo(() => (system && dirFields.fields && dirFields.job ? directivityFrom(system, dirFields.job, dirFields.fields, { s: checkState, file: fileCurve }) : null), [system, dirFields.fields, dirFields.job, checkState, fileCurve, packedOnly]);
  useEffect(() => {
    if (systemOpen) track("tool_opened", { tool: "crossover" });
  }, [systemOpen]);
  // The funnel's later steps: the parts list and the layout opened.
  useEffect(() => {
    if (systemOpen && systemTab === "parts") track("tool_opened", { tool: "crossover_parts" });
  }, [systemOpen, systemTab]);
  // Handlers that run later (a toast's button) read the state as it is then.
  const latest = useRef(state);
  const panelRef = useRef<HTMLDivElement>(null);
  usePanelFit(panelRef);
  // Under 768 px (where the bottom bar shows): no Speaker bar; the view switcher is the bottom bar's first slot.
  const phoneBar = useNarrow();
  useSpeakerBarHeight(phoneBar);
  latest.current = state;
  // Resize every box for the current driver with its card's preset (sealed Qtc 0.707, ported/PR QB3).
  // Tagged with the way and the boxes it describes: shown only while they're still those boxes (another
  // project, an undo or another way never shows a summary made for something else).
  const [sizeReport, setSizeReport] = useState<{ changed: string[]; skipped: string[]; way: number; boxes: string } | null>(null);
  const boxesKey = (designs: AppState["designs"]) => JSON.stringify(designs);
  /** A driver was loaded over boxes sized for another one (its name; this way): shown on Boxes until they're sized or edited. A view, not saved. */
  const [sizedFor, setSizedFor] = useState<{ way: number; from: string } | null>(null);
  // The driver each 6th order box was sized for: with another one it is always sized again (#1991).
  const sizedWith = useRef<SizedWith>(new Map());
  useEffect(() => noteBoxes(sizedWith.current, state), [state]);
  /** One bandpass design re-sized for the driver within its present volume (undoable). */
  const sizeOneBandpass = (d: BandpassDesign) => {
    const r = sizeBandpassDesign(latest.current, d, forOtherDriver(sizedWith.current, latest.current, d));
    if (typeof r === "string") return notify(`Couldn't size “${d.name}”: ${r}.`);
    noteSized(sizedWith.current, latest.current, r.design);
    setStep((s) => ({ ...s, designs: s.designs.map((x) => (x.id === d.id ? r.design : x)) }));
    notify(`Sized “${d.name}”: ${r.text}.`);
  };
  /** Size every box for the driver, for a goal (Balanced: the presets, as the driver-load toast does). */
  const sizeBoxes = async (goal: SizeGoal = "balanced") => {
    // A PR box still holding the example PR gets a real one from the database (#774): load them first.
    const needPrs = latest.current.designs.some((d) => d.kind === "pr" && isExamplePr(d));
    const prs = needPrs && db ? await loadCandidates(db).catch(() => null) : null;
    const r = sizeAllForGoal(latest.current, goal, prs);
    if (r.changed.length > 0) setStep(r.state);
    setSizeReport({ changed: [...r.changed, ...r.notes], skipped: r.skipped, way: wayIdx, boxes: boxesKey((r.changed.length > 0 ? r.state : latest.current).designs) });
    setSizedFor(null);
    const what = typeof goal === "object" ? ` tuned to ${goal.fb} Hz` : goal === "balanced" ? " for this driver" : ` (${SIZE_GOALS.find((g) => g.key === goal)!.label})`;
    notify(r.changed.length > 0 ? `Sized ${r.changed.length} box${r.changed.length > 1 ? "es" : ""}${what}.` : "No box could take this size with this driver.");
    track("size_all", { goal: typeof goal === "object" ? "tuning" : goal });
  };
  // Still the driver it was loaded over (an undo brings the old one back), on the way it was loaded on.
  const staleSizing =
    sizedFor && sizedFor.way === (state.speaker?.viewWay ?? 0) && state.driverName !== sizedFor.from && state.designs.some((d) => d.on) ? sizedFor.from || "the previous driver" : null;
  // Size all › To a tuning…: the tuning being typed (null: the row is closed).
  const [tuneAll, setTuneAll] = useState<number | null>(null);
  /**
   * Open the volume calculator for a design. Linking starts from dimensions that give the
   * design's current volume (same proportions), so the simulation doesn't jump.
   */
  const openDimensions = (d: DesignState) => {
    if (state.volume.link !== d.id) {
      const dims = dimensionsFor(state, d, d.vb_l, "keep");
      setStep((s) => ({ ...s, volume: { ...(dims ?? s.volume), link: d.id } }));
      notify(
        dims
          ? `“${d.name}” now takes its volume from the calculator, sized for its ${d.vb_l} L.`
          : `“${d.name}” now takes its volume from the calculator.`,
      );
    }
    choosePanel("build");
    setPhoneView("panel");
    window.scrollTo({ top: 0 });
  };

  /** After a new driver arrives: offer to size the boxes for it. */
  const offerSizing = (name: string) => {
    // The boxes keep the previous driver's sizes until they're sized or edited: the Boxes panel says so (#777).
    const cur = latest.current;
    if (cur.designs.some((d) => d.on)) setSizedFor({ way: cur.speaker?.viewWay ?? 0, from: cur.driverName });
    notify(`Loaded “${name}”.`, { label: "Size boxes for it", run: () => void sizeBoxes() });
  };
  // Did the action change the project? Known once its change has landed (the same render as the toast).
  useEffect(() => {
    if (!toast || toast.changed !== undefined) return;
    const changed = toast.before !== undefined && storedRef.current !== toast.before;
    setToast((t) => (t && t.id === toast.id ? { ...t, changed } : t));
  }, [toast]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  // Ctrl/⌘+Z undoes, Ctrl/⌘+Shift+Z or Ctrl+Y redoes. The paste box keeps the browser's own text undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k !== "z" && k !== "y") return;
      if (e.target instanceof HTMLTextAreaElement) return;
      e.preventDefault();
      // Let a number box being edited commit its text first, so undo takes back the whole edit.
      (document.activeElement as HTMLElement | null)?.blur?.();
      if (k === "y" || e.shiftKey) redo();
      else undo();
      setToast(null);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [undo, redo]);
  // The short link for the current state, once compressed (compression is asynchronous).
  const link = useRef<{ state: AppState; hash: string } | null>(null);
  /** The same for the crossover in use alone, while others are kept. */
  const leanLink = useRef<{ state: AppState; hash: string } | null>(null);
  const [db, setDb] = useState<DbIndex | null>(null);
  // The website form (Submit to database…): what it opened with, and where sending got to.
  const [submit, setSubmit] = useState<{ init: SubmissionFields; github: string } | null>(null);
  const [submitStatus, setSubmitStatus] = useState<SubmitStatus>({ kind: "edit" });
  const openSubmit = (init: SubmissionFields, github: string) => {
    setSubmitStatus({ kind: "edit" });
    setSubmit({ init, github });
  };
  const [assistant, setAssistant] = useState(START_IN_ASSISTANT);
  /** A shared list of assistant results: undefined while the link is still being read. */
  const [shared, setShared] = useState<SharedResults | null | undefined>(SHARED_LINK ? undefined : null);
  useEffect(() => {
    if (SHARED_LINK) void SHARED_RESULTS.then(setShared);
  }, []);
  /**
   * The assistant starts projects: in this tab while it's still the untouched example, else in
   * a new tab with a fresh project (so the one in use stays as it is).
   */
  /** How the launcher came up, for usage stats: by itself on a first visit, from New project, or from the header logo. */
  const launchedBy = useRef<"first_visit" | "new" | "logo">(location.hash === ASSISTANT_HASH ? "new" : "first_visit");
  const openLauncher = (from: "new" | "logo") => {
    launchedBy.current = from;
    // The project in use is kept in Recent, so the launcher opens here; where nothing can be
    // kept (storage blocked or full), a new tab, so the project in use stays as it is. The draft
    // itself is the test: a full store still takes a rewrite of what it holds (#1318). A project
    // still as it was opened (link, file, Recent) gets no draft here: only the storage test, as before.
    const cur = latest.current;
    const asOpened = draftWait.current || (link.current?.state === cur && link.current.hash === draftBase.current);
    if (asOpened ? untouched(cur) || canKeepDrafts() : keepInUse(inUse())) setAssistant(true);
    else launcherInNewTab();
  };
  /** Keeps the project in use as this tab's draft before the launcher replaces it; false when it couldn't be written. The result is the autosave's too (#1319 reads draftKept). */
  const keepInUse = (d: { id: string; hash: string; name: string } | null): boolean => {
    if (!d) return true;
    const ok = canKeepDrafts(d);
    draftKept.current = ok;
    return ok;
  };
  const launcherInNewTab = () => window.open(`${location.pathname}${ASSISTANT_HASH}`, "_blank", "noopener");
  /** The project in use as this tab's draft (the short link when it has one, else the long form at once); null when there's nothing to keep. */
  const inUse = (): { id: string; hash: string; name: string } | null => {
    const cur = latest.current;
    if (untouched(cur)) return null;
    clearTimeout(draftTimer.current);
    pendingDraft.current = null;
    return { id: tabId(), hash: link.current?.state === cur ? link.current.hash : encodeState(cur), name: draftName(cur) };
  };
  const launchAssistant = () => openLauncher("new");

  /**
   * A launcher tile picked over a project in use: keep that project in Recent (as it is now),
   * then start from the example, as a new tab used to.
   */
  const freshFromLauncher = () => {
    const d = inUse();
    // The untouched example, maybe saved under a name: what starts from it is a new project (#1152).
    if (!d) return forgetSavedAs();
    // Not written (storage full or blocked): the project in use stays here, the launcher opens in a new tab.
    if (!keepInUse(d)) {
      setAssistant(false);
      launcherInNewTab();
      return;
    }
    const name = d.name;
    openProject(DEFAULT_STATE, { keepOpen: true });
    freshStart.current = true;
    notify(`“${name}” is in Recent if you need it.`);
  };
  /** The launcher's Recent row: a draft carries on in place; a named save opens as itself. */
  const openRecent = async (r: RecentItem) => {
    const s = r.kind === "draft" ? await decodeStateAny(r.draft.hash).catch(() => null) : openSavedState(r.saved);
    const name = r.kind === "draft" ? r.draft.name : r.saved.name;
    if (!s) return notify(`“${name}” couldn't be read.`);
    setAssistant(false);
    if ((r.kind !== "draft" || r.draft.id !== tabId()) && !keepInUse(inUse())) {
      // The project in use couldn't be kept (storage full or blocked): it stays here, the pick opens in a new tab.
      window.open(`${location.pathname}#${r.kind === "draft" ? r.draft.hash : encodeState(s)}`, "_blank", "noopener");
      return;
    }
    openProject(s, { draft: r.kind === "draft" ? r.draft.id : undefined });
    // Opened from a save: saving it again under its name is no replacement (#1152).
    if (r.kind === "saved") markSavedAs(r.saved.name);
    notify(`Opened “${name}”.`);
  };
  // The plain address opened the last project kept here (main.tsx): say so, with a way out.
  useEffect(() => {
    const r = props.resumed;
    // Opened in place of a damaged link: its toast stays (#1301 item 4).
    if (r && !props.badLink) notify(`Opened your last project, “${r.name}” (${ago(lastOpenAt(r))}).`, { label: "New project", run: launchAssistant });
  }, []);
  /**
   * Database drivers in this project (main and comparison), fetched by their stored id: their
   * published values, specs link and name. A reload or an opened link fetches them again.
   */
  const [dbDrivers, setDbDrivers] = useState<LoadedDrivers>({});
  const rememberDriver = (d: LoadedDriver) => {
    if (d.id) setDbDrivers((m) => ({ ...m, [d.id!]: d }));
  };
  const ways = wayCount(stored);
  const canAddWay = ways < MAX_WAYS && WAY_ROLES.some((r) => typeof addWay(stored, r) !== "string");
  const [addingWay, setAddingWay] = useState<WayRole | null>(null);
  /** Start with a driver (the launcher): the Add a way sheet for the speaker's first way. */
  const [starting, setStarting] = useState(false);
  // Files-only tweeters (the maker's FRD/ZMA, no complete T/S) are offered for new ways only.
  const addRows = useMemo(() => (db ? (role: WayRole) => addWayRowsFor(db, role, starting) : undefined), [db, starting]);
  // Traced datasheet curves (#1085): which drivers have them, by database id.
  const curvesNotes = useMemo(() => {
    const m = new Map<string, { note: CurvesNote; model: string; ohms: number }>();
    for (const r of [...(db?.drivers ?? []), ...(db?.filesOnly ?? [])]) if (r.curves) m.set(r.id, { note: r.curves, model: r.model, ohms: r.ohms });
    return m;
  }, [db]);
  const curvesOf = useCallback((id: string) => curvesNotes.get(id)?.note, [curvesNotes]);
  /** Way i with its driver's traced curves (fetched), as one change; `step` (the user asked) makes it its own undo step. */
  const curvesTried = useRef(new Set<string>());
  const giveCurves = (i: number, driverId: string, step: boolean) => {
    const c = curvesNotes.get(driverId);
    if (!c) return;
    loadCurves(driverId, c.note.hash).then(
      (file) => {
        // Two quick changes can both ask: only the first gives them (a later "Use the new curves" always does).
        const takes = (s: AppState) => viewOf(canonical(s), i).driverOrigin === driverId && (step || wantsDbCurves(s, i, driverId, c.note));
        if (!takes(storedRef.current)) return;
        // From the state as it is when this runs: several ways' curves can arrive before the next
        // render, and each must add to the one before (#1716).
        // Given by the app (not asked for): part of the step that made the way want them, so undo
        // takes both back and never stops on the state that asks for them again.
        setStored((s) => (takes(s) ? withDbCurves(s, i, driverId, c.model, c.note.hash, at283V(file, c.ohms)) : s), step ? { step: true } : { amend: true });
        track("import_done", { kind: "database-curves", use: "way-source" });
      },
      // Offline or not deployed yet: the way stays simulated, as before.
      () => undefined,
    );
  };
  // From two ways up (the crossover), a way whose driver has traced curves gets them once: never over
  // files of the user's own, and not again after the user swapped them out (source.db remembers).
  useEffect(() => {
    if (!curvesNotes.size) return;
    const c = canonical(stored);
    if (c.speaker.ways.length < 2) return;
    c.speaker.ways.forEach((_, i) => {
      const id = viewOf(c, i).driverOrigin;
      if (id && wantsDbCurves(c, i, id, curvesNotes.get(id)?.note)) giveCurves(i, id, false);
    });
  }, [stored, curvesNotes]);
  // A link names database curves by reference: fetch them once it's open, and once the index is in
  // (its nominal impedance puts a 1 W / 1 m trace at 2.83 V, #1315).
  useEffect(() => {
    if (!db) return;
    for (const [id, hash] of pendingCurves(stored)) {
      // One ask, and no second after a failed one: offline, the link's ways stay without those curves rather than asking again on every change.
      if (curvesTried.current.has(`${id}#${hash}`)) continue;
      curvesTried.current.add(`${id}#${hash}`);
      loadCurves(id, hash).then(
        // Not a change of the person's: no undo step (else the link note closed on open).
        // Into the state as it is then: several drivers' curves can arrive before the next render (#1716).
        (file) => {
          // Loaded: another project opened later in this tab may name them too.
          curvesTried.current.delete(`${id}#${hash}`);
          setStored((s) => fillCurves(s, id, hash, at283V(file, curvesNotes.get(id)?.ohms)), { amend: true });
        },
        () => undefined,
      );
    }
  }, [db, stored]);
  const openAddWay = (role: WayRole) => {
    // (The first way is counted by the launcher's start_choice, not as adding a way.)
    track("tool_opened", { tool: "add_way" });
    setStarting(false);
    setAddingWay(role);
  };
  /** A database driver's type, for naming its way. */
  const typeOf = (id: string | undefined) => (id ? db?.drivers.find((r) => r.id === id)?.type : undefined);
  // A link or file from before v2 opened as one way (a woofer): once the database is in, its way is
  // named by the driver's type (a full-range driver becomes Full-range). Drivers of your own stay Woofer.
  const namedFrom = useRef<AppState | null>(null);
  useEffect(() => {
    if (!db || !CONVERTED.has(stored) || namedFrom.current === stored || !stored.driverOrigin) return;
    namedFrom.current = stored;
    const role = roleOfType(typeOf(stored.driverOrigin));
    if (role === stored.speaker.ways[0]!.role) return;
    const n = setRole(stored, 0, role);
    if (typeof n !== "string") setStored(n, { amend: true });
  }, [db, stored]);
  /** The speaker's first way from the start sheet: the driver, its boxes, what it does. */
  const startFrom = async (w: NewWay) => {
    let d: LoadedDriver;
    try {
      d = await loadDriver(w.id);
    } catch {
      notify("Couldn't load that driver.");
      return;
    }
    track("driver_set", { source: "database", slot: "main" });
    rememberDriver(d);
    const base = latest.current;
    let next: AppState;
    let sized: { changed: string[]; skipped: string[] } | null = null;
    if (w.box === "compare") {
      // Today's starting boxes: sealed, ported and PR, each sized for the driver (with a PR to suit).
      const cands = db ? await loadCandidates(db).catch(() => null) : null;
      const r = sizeForNewDriver({ ...withDriver(base, d), drivers: w.drivers }, cands);
      next = r.state;
      sized = { changed: r.changed, skipped: r.skipped };
    } else {
      next = { ...base, ...newWayFields(base, d, w.box, w.drivers) };
    }
    const named = setRole(next, 0, w.role);
    const startState = typeof named === "string" ? next : named;
    setStartStep(startState);
    setSizeReport(sized && { ...sized, way: 0, boxes: boxesKey(viewOf(canonical(startState), 0).designs) });
    const missing = driverExtras(d, { le: false }).assumed;
    if (missing.length > 0) report(`Loaded “${d.name}”. Its database entry doesn't have every value.`, missing);
    else notify(`Started with the ${d.name}.`);
    setStarting(false);
    setAddingWay(null);
    choosePanel(w.box === "compare" ? "boxes" : "driver");
    setPhoneView("charts");
    window.scrollTo({ top: 0 });
  };
  /** The start sheet's "Type the T/S instead": the role set, then the Driver tab's T/S editor. */
  const startTyping = (role: WayRole) => {
    const named = setRole(latest.current, 0, role);
    if (typeof named !== "string") setStartStep(named);
    setStarting(false);
    setAddingWay(null);
    choosePanel("driver");
    setPhoneView("panel");
    setTsOpen(true);
    window.scrollTo({ top: 0 });
  };
  /** The new way: its driver from the database, its box (sized), its driver count; selected once added. */
  const addWayFrom = async (w: NewWay) => {
    let d: LoadedDriver;
    try {
      d = await loadDriver(w.id);
    } catch {
      notify("Couldn't load that driver.");
      return;
    }
    rememberDriver(d);
    // Its sizes first (#1301 item 1): the one cabinet makes its box deep enough for the driver.
    await mechanicsNow(w.id);
    // A second woofer copies the main one; a front too small grows in the same step, so one undo takes both back (#1132).
    const r = addWayStep(storedRef.current, w, d);
    if (typeof r === "string") {
      notify(r);
      return;
    }
    // One cabinet (#1052): every boxed way gets its space in it; the cabinet step sizes it.
    wayAdded.current = true;
    // Its box at the least its space in the cabinet can be (#1311): a step of its own, so Undo keeps the way.
    const name = ROLE_NAME[w.role].toLowerCase();
    const leastText = r.least ? `The ${name}'s box is ${litresText(r.least.least_l)}, not ${litresText(r.least.vb_l)}: the least it can be built at in the cabinet.` : "";
    boxedByAdd.current = r.boxed || r.least !== null;
    if (!r.boxed || !r.least) setStored(r.state, { step: true });
    if (r.least) setStored(r.least.state, { step: true });
    setSel(r.index);
    setAddingWay(null);
    if (r.boxed) notify(`Built as a box: multi-way speakers are built as boxes.${r.least ? ` ${leastText}` : ""}`, { label: "Undo", run: undo }, { changed: true });
    else if (r.least) notify(`Added the ${name}: ${d.name}. ${leastText}`, { label: "Undo", run: undo }, { changed: true });
    else notify(`Added the ${name}: ${d.name}. Pick a way ${phoneBar ? "below" : "above"} to switch.`);
  };
  const removeWayAtIndex = (i: number) => {
    if (!canonical(storedRef.current).speaker.ways[i]) return;
    const name = wayName(storedRef.current, i).toLowerCase();
    const next = removeWayAt(storedRef.current, i);
    setStored(next, { step: true });
    // Removed from System: stay on System while there's still a crossover to see; else the first way.
    setSel((cur) => (cur === SYSTEM && wayCount(next) > 1 ? SYSTEM : 0));
    notify(`Removed the ${name}.`, { label: "Undo", run: undo });
  };
  useEffect(() => {
    for (const id of [state.driverOrigin, state.compare?.driverOrigin]) {
      if (!id || id in dbDrivers) continue;
      setDbDrivers((m) => (id in m ? m : { ...m, [id]: null }));
      // Offline, or no longer in the database: the driver just reads as your own.
      loadDriver(id).then(rememberDriver, () => undefined);
    }
  }, [state.driverOrigin, state.compare?.driverOrigin]);
  /** The main driver's database origin (credit line, published values); it counts while its name is unchanged or "(edited)". */
  const driverSource = sourceFor(state.driverOrigin, dbDrivers);
  const mainChange = modification(state, dbDrivers);
  // The comparison driver keeps a borrowed Xmax / Pe (it has no fields for them).
  const compareChange = state.compare ? modification(state.compare, dbDrivers, true) : null;
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const report = (text: string, assumed: Assumed[] = [], error = false) => setImportReport({ text, assumed, ...(error ? { error } : {}) });
  const [measurement, setMeasurement] = useState<Measurement | null>(null);
  const wdrInput = useRef<FilePickerHandle>(null);
  const [pasting, setPasting] = useState(false);
  const [measureOpen, setMeasureOpen] = useState(false);
  // Driver card: Edit T/S and which setting rows are open (for the session).
  const [tsOpen, setTsOpen] = useState<boolean | null>(null);
  // Starts "Find similar drivers" (the Driver card's ⋯ item; the search lives in its DriverBrowser).
  const similarStart = useRef<(() => void) | null>(null);
  const [openSections, setOpenSections] = useState<ReadonlySet<string>>(() => new Set());
  /** Save & Export window: null closed, "" the last format, else the format to show. */
  const [exportFor, setExportFor] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  // Share: how far a link's smoothed file copies move the sum (only while Share is open with measured files).
  const packedCurve = useCallback((id: string): Curve | null => {
    const f = canonical(storedRef.current).speaker.files?.[id];
    return f?.packed ? unpackCurve(f.packed).curve : null;
  }, []);
  const linkShift = useKeptWhile(
    simReady && shareOpen && wayCount(checkState) > 1 && Object.keys(usedFiles(canonical(checkState).speaker)).length > 0,
    () => {
      const full = simulateSpeaker(checkState, { file: fileCurve, silent: new Set<string>(), angles: [] });
      return sumShift(full.f, full.sum, simulateSpeaker(checkState, { file: packedCurve, silent: new Set<string>(), angles: [] }).sum);
    },
    [checkState, fileCurve, packedCurve, packedOnly],
  );
  // A one-way speaker's forum image is its boxes' charts (#777): opened on System or Build, Share
  // shows the way's charts behind the window while it's open and puts the screen back after.
  // A multi-way speaker's is the whole speaker: opened on a way or Build, Share shows System behind it.
  const shareFrom = useRef<number | null>(null);
  useEffect(() => {
    // selNow: the tab just tapped, even if the screens haven't caught up with it yet.
    const target = wayCount(stored) < 2 ? (selNow < 0 ? 0 : null) : selNow !== SYSTEM ? SYSTEM : null;
    if (shareOpen && target !== null) {
      shareFrom.current = selNow;
      setSel(target);
    } else if (!shareOpen && shareFrom.current !== null) {
      setSel(shareFrom.current);
      shareFrom.current = null;
    }
    // Only on opening and closing the window.
  }, [shareOpen]);
  // A multi-way image waits for Power & DI (seconds, in a worker), up to 20 s; then it uses Filter.
  const [shareWaited, setShareWaited] = useState(false);
  useEffect(() => {
    setShareWaited(false);
    if (!shareOpen) return;
    const t = setTimeout(() => setShareWaited(true), 20_000);
    return () => clearTimeout(t);
  }, [shareOpen]);
  const [buildView, setBuildView] = useState<"front" | "side" | "back" | "3d">("front");
  // A wide Views card's left drawing: the front, or the back as seen from behind (#1065).
  const [buildFace, setBuildFace] = useState<"front" | "back">("front");
  // Only a box has a front and side drawn: other shapes (sphere, cylinder, wedge…) show the 3D view alone.
  // What Build builds (#874): the calculator's box, or the woofer's folded line.
  const built = buildKind(stored);
  const boxFront = state.volume.shape === "box" || built.kind !== "box";
  const shownView = boxFront ? buildView : "3d";
  /** Build › Views › Front: dragging the drivers is locked until Move drivers is on (phones scroll over the drawing; no moves by accident). Locks again on leaving the front. */
  const [moveDrivers, setMoveDrivers] = useState(false);
  /** Build › Views: Front | Side side by side once the card's body is this wide (D1). */
  const [viewsRef, viewsWide] = useWiderThan<HTMLDivElement>(SPLIT_AT.even);
  /** The cut list's layout warnings (fit, room, divider…): shown in Views, their issue ids. */
  const [viewWarnings, setViewWarnings] = useState<{ issues: string[]; notes: string[] }>({ issues: [], notes: [] });
  useEffect(() => {
    if (!buildOpen || shownView !== "front") setMoveDrivers(false);
  }, [buildOpen, shownView]);
  /** Open / Import window, and a measurement file waiting for "use as…". */
  const [openWin, setOpenWin] = useState(false);
  /** A file Open / Import couldn't read: shown in the window (a toast would be behind it). */
  const [openError, setOpenError] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  /** An XSim design read from a file, shown before it replaces the project. */
  const [xsim, setXsim] = useState<XsimPending | null>(null);
  const [dropping, setDropping] = useState(false);
  // SPL chart scale: relative to each design's passband (default) or absolute dB SPL. A view
  // preference of this browser, not part of the design.
  const [splMode, setSplMode] = useState<"relative" | "absolute">(() => {
    try {
      return localStorage.getItem("sbg.spl") === "absolute" ? "absolute" : "relative";
    } catch {
      return "relative";
    }
  });
  // Watts counted WinISD's way (System → Settings → Watts): said beside the Max SPL chart and the amplifier fields.
  const winisdWatts = state.settings.driveModel === "winisd" && state.drive === "watts";
  // Excursion charts (cone and PR): excursion, or the velocity, acceleration or force that goes with it. One choice for both, kept per browser.
  const [xView, setXView] = useState<XView>(() => {
    try {
      const v = localStorage.getItem("sbg.xview");
      return (XVIEW_ORDER as readonly string[]).includes(v ?? "") ? (v as XView) : "x";
    } catch {
      return "x";
    }
  });
  const chooseXView = (v: XView) => {
    setXView(v);
    track("chart_option", { chart: "excursion", option: v });
    try {
      localStorage.setItem("sbg.xview", v);
    } catch {
      // not remembered
    }
  };
  // Max SPL chart: the SPL itself, or the amplifier voltage, current or power it takes to get there.
  const [maxMode, setMaxMode] = useState<MaxMode>(() => {
    try {
      const v = localStorage.getItem("sbg.max");
      return MAX_MODES.find((m) => m === v) ?? "spl";
    } catch {
      return "spl";
    }
  });
  // Impedance chart: magnitude or phase.
  const [zMode, setZMode] = useState<"ohms" | "phase">(() => {
    try {
      return localStorage.getItem("sbg.z") === "phase" ? "phase" : "ohms";
    } catch {
      return "ohms";
    }
  });
  const chooseZMode = (m: "ohms" | "phase") => {
    setZMode(m);
    try {
      localStorage.setItem("sbg.z", m);
    } catch {
      // not remembered
    }
  };
  // Air distortion chart: % or dB below the fundamental, at the drive set or at max SPL.
  const [airView, setAirView] = useState<{ unit: "pct" | "dbc"; at: "now" | "max" }>(() => {
    try {
      const v = localStorage.getItem("sbg.air") ?? "";
      return { unit: v.includes("dbc") ? "dbc" : "pct", at: v.includes("max") ? "max" : "now" };
    } catch {
      return { unit: "pct", at: "now" };
    }
  });
  const [powerView, setPowerView] = useState<PowerView>(() => {
    try {
      const v = localStorage.getItem("sbg.power") as PowerView | null;
      return v && POWER_VIEWS.includes(v) ? v : "eff";
    } catch {
      return "eff";
    }
  });
  const choosePowerView = (v: PowerView) => {
    setPowerView(v);
    try {
      localStorage.setItem("sbg.power", v);
    } catch {
      // not remembered
    }
  };
  const [powerPick, setPowerPick] = useState<string | null>(null);
  const chooseAirView = (v: Partial<typeof airView>) => {
    const next = { ...airView, ...v };
    setAirView(next);
    try {
      localStorage.setItem("sbg.air", `${next.unit} ${next.at}`);
    } catch {
      // not remembered
    }
  };
  const chooseMaxMode = (m: MaxMode) => {
    setMaxMode(m);
    track("chart_option", { chart: "maxspl", option: m });
    try {
      localStorage.setItem("sbg.max", m);
    } catch {
      // not remembered
    }
  };
  // Transmission lines: show the cone and the mouth on their own as well as the sum.
  const [showParts, setShowParts] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sbg.parts") === "on";
    } catch {
      return false;
    }
  });
  const toggleParts = () => {
    setShowParts(!showParts);
    try {
      localStorage.setItem("sbg.parts", showParts ? "off" : "on");
    } catch {
      // not remembered
    }
  };
  // Edit mode on the response chart: drag a box's tuning or an EQ point (relative view only).
  const [editing, setEditingRaw] = useState(false);
  // What the boxes and EQ were when the editor opened (Cancel puts them back), and the picked handle.
  const [editFrom, setEditFrom] = useState<{ designs: AppState["designs"]; eq: AppState["eq"]; highPass: AppState["highPass"] } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  // Where the user tapped on the plot: the frequency a new filter goes at.
  const [editAt, setEditAt] = useState<number | null>(null);
  // Opening the editor picks its first handle (a box's tuning, else the high-pass or an EQ point)
  // once the handles are there, so its sliders show without a tap (#1548).
  const pickFirst = useRef(false);
  const openEditor = () => {
    setEditFrom({ designs: latest.current.designs, eq: latest.current.eq, highPass: latest.current.highPass });
    setPicked(null);
    pickFirst.current = true;
    setEditingRaw(true);
  };
  // Editing works on the relative view: the scale it was on comes back when the editor closes.
  const modeBeforeEdit = useRef<"relative" | "absolute" | null>(null);
  const closeEditor = () => {
    if (modeBeforeEdit.current) setSplMode(modeBeforeEdit.current);
    modeBeforeEdit.current = null;
    setEditingRaw(false);
    setEditFrom(null);
    setPicked(null);
    setEditAt(null);
  };
  const chooseSplMode = (m: "relative" | "absolute") => {
    if (m === "absolute") closeEditor();
    setSplMode(m);
    try {
      localStorage.setItem("sbg.spl", m);
    } catch {
      // not remembered
    }
  };
  // Phones show one chart under the response at a time (excursion is one of them).
  const narrow = useNarrow();
  // Phones (< 768 px): the drive bar is one row, the value opens a sheet with W / V and the quick choices.
  const phone = useNarrow("(max-width: 767px)");
  const [driveSheet, setDriveSheet] = useState(false);
  /** System's charts at the 2.83 V reference instead of the drive (#791): a view, never saved. */
  const [refView, setRefView] = useState(false);
  const [transientView, setTransientView] = useState<"impulse" | "step">("impulse");
  const [chartPick, setChartPick] = useState<ChartId>(() => {
    const first: ChartId = window.matchMedia?.("(max-width: 767.98px)").matches ? "excursion" : "maxspl";
    try {
      return (localStorage.getItem("sbg.chart") as ChartId | null) ?? first;
    } catch {
      return first;
    }
  });
  const chooseChart = (c: ChartId) => {
    setChartPick(c);
    track("chart_viewed", { chart: c });
    try {
      localStorage.setItem("sbg.chart", c);
    } catch {
      // not remembered
    }
  };
  // Desktop: each chart slot shows the chart picked in its title's menu (two rows of two on a
  // wide screen; one per row shows the first three). The old single pick seeds the third slot.
  const [slots, setSlots] = useState<ChartKey[]>(() => {
    try {
      return parseSlots(localStorage.getItem("sbg.chartSlots")) ?? defaultSlots(localStorage.getItem("sbg.chart"));
    } catch {
      return defaultSlots();
    }
  });
  // A measured response or impedance, picked from a chart's menu.
  const measuredInput = useRef<FilePickerHandle>(null);
  const measuredUse = useRef<"overlay-response" | "overlay-impedance">("overlay-response");
  // What the slots show this render (for jumps to a chart from the summary and notes).
  const shownRef = useRef<ChartKey[]>([]);
  const saveSlots = (next: ChartKey[]) => {
    setSlots(next);
    try {
      localStorage.setItem("sbg.chartSlots", JSON.stringify(next));
    } catch {
      // not remembered
    }
  };
  // Two charts a row only fit when the charts column is at least 1280 px (a window about 1700 px wide).
  const twoFit = useNarrow("(min-width: 1700px)");
  const [perRowPick, setPerRowPick] = useState<1 | 2>(() => {
    try {
      return localStorage.getItem("sbg.chartsPerRow") === "1" ? 1 : 2;
    } catch {
      return 2;
    }
  });
  const choosePerRow = (n: 1 | 2) => {
    setPerRowPick(n);
    track("setting_changed", { key: "charts_per_row" });
    try {
      localStorage.setItem("sbg.chartsPerRow", String(n));
    } catch {
      // not remembered
    }
  };
  const perRow: 1 | 2 = twoFit ? perRowPick : 1;
  // One choice for the way's charts and System's: the switch shows over both.
  const perRowSwitch = twoFit && !narrow && (
    <div className="charts-per-row">
      <span className="muted">Charts per row</span>
      <Segmented
        label="Charts per row"
        value={perRow === 1 ? "1" : "2"}
        options={[
          { value: "1", label: "", icon: "rows1", title: "One chart per row" },
          { value: "2", label: "", icon: "rows2", title: "Two charts per row" },
        ]}
        onChange={(v) => choosePerRow(v === "1" ? 1 : 2)}
      />
    </div>
  );
  // Which group of controls the left column shows.
  const [panelRaw, setPanel] = useState<PanelId>(initialPanel);
  // A multi-way speaker's ways have no Build: the speaker's Build is on the Speaker bar.
  const panel: PanelId = wayPanels.some((p) => p.id === panelRaw) ? panelRaw : wayBoxed ? "boxes" : "driver";
  const choosePanel = (p: PanelId) => {
    if (p !== panel) track("tab_viewed", { tab: p });
    setPanel(p);
    rememberPanel(p);
  };
  // The side panel is one scroller for every view (way panels, System's tabs, Build): a new view
  // starts at its top, not at the last one's offset (#904). Jumps to a row (revealBox, Checks'
  // "Show…") scroll after this, in a later frame.
  useLayoutEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [sel, panel, systemTab]);
  // onWay's step for a way that is switching: the screens follow on a deferred render (#739), so it
  // waits for the way's own screens to commit, not a fixed two frames. Earlier it could find the old
  // way's card (boxes of different ways may share an id) and the new way's scroll reset undid the
  // jump (#1359).
  const afterWay = useRef<{ k: number; then: () => void } | null>(null);
  useEffect(() => {
    const p = afterWay.current;
    if (!p) return;
    // The user went elsewhere before way k showed: drop the step, so it doesn't fire on a later visit.
    if (p.k !== selNow) afterWay.current = null;
    if (p.k !== sel) return;
    afterWay.current = null;
    requestAnimationFrame(() => requestAnimationFrame(p.then));
  }, [sel, selNow]);
  // Build's "Built for": the lowest way's box, then every other way that has two or more boxes of
  // its own, a mid's chamber included (#913). Text here: the box is picked on the way's Boxes tab
  // (or System's way card); the link opens that tab.
  const builtForRows = (
    <>
      {allWays(stored).map((view, i) => {
        const x = canonical(stored).speaker.ways[i]!;
        if (i > 0 && (x.sharesBoxWith || !wayHasBox(view) || view.designs.filter((d) => d.on).length < 2)) return null;
        const label = i === 0 ? "Built for" : `${wayName(stored, i)}: built for`;
        return (
          <ValueRow key={x.id} label={label}>
            <Button
              variant="ghost"
              size="sm"
              title={`Pick the box on the ${wayName(stored, i).toLowerCase()}'s Boxes tab`}
              onClick={() => {
                setSel(i);
                showOnPhone("panel", "boxes");
              }}
            >
              {boxInSpeakerText(stored, i)} ›
            </Button>
          </ValueRow>
        );
      })}
    </>
  );
  // What crash reports say is open: box types, how many ways, tab, chart and where the driver came from (never the design).
  const boxTypes = [...new Set(state.designs.map((d) => d.kind))].sort().join();
  const driverFrom = fromDatabase(state.driverName, driverSource) ? "database" : "custom";
  useEffect(() => {
    setContext({ box_types: boxTypes ? (boxTypes.split(",") as DesignKind[]) : [], design_count: state.designs.length, ways, driver_source: driverFrom, panel, chart: chartPick });
  }, [boxTypes, state.designs.length, ways, driverFrom, panel, chartPick]);
  // Phones show one screen at a time: the charts, or one panel of controls (bottom tab bar).
  const [phoneView, setPhoneView] = useState<"charts" | "panel">("charts");
  const showOnPhone = (v: "charts" | "panel", p?: PanelId) => {
    if (p) choosePanel(p);
    setPhoneView(v);
    window.scrollTo({ top: 0 });
  };
  // Settings as a place of its own on phones: System's Settings tab with its panel showing.
  const settingsOpen = selNow === SYSTEM && systemTab === "settings" && phoneView === "panel";
  const openSettings = () => {
    setSel(SYSTEM);
    setSystemTab("settings");
    setPhoneView("panel");
    window.scrollTo({ top: 0 });
  };
  /** System means System's own screen, not Settings again (the tab it remembers from the last visit; #1472). */
  const leaveSystemSettings = () => {
    if (systemTab === "settings") {
      setSystemTab("ways");
      setPhoneView("charts");
    }
  };
  /** Switching to view i: between two ways the page keeps its scroll position (the same chart, the other way); every other switch starts at the top. */
  const startAtTop = (i: number) => {
    if (i < 0 || selNow < 0) window.scrollTo({ top: 0 });
  };
  /** The bottom bar's switcher: a way, System or Build. */
  const pickView = (i: number) => {
    if (i === selNow && !settingsOpen) return; // the open view: nothing to do
    if (i === SYSTEM) leaveSystemSettings();
    startAtTop(i);
    setSel(i);
  };
  /**
   * Shows the chart for a limit (cone, PR or port), scrolls to it and flashes it, with the
   * boxes in `ids` picked out; no limit means the response chart.
   */
  const jumpTo = (kind: LimitKind | null, ids: string[]) => showChart(kind ? LIMIT_CHART[kind] : "response", ids);
  /** Bring a chart into view (switching to it, and to the charts on phones), flashing it with these designs emphasised. */
  const showChart = (chart: ChartId | "response", ids: string[]) => {
    if (narrow) {
      if (chart !== "response") chooseChart(chart);
    } else if (!shownRef.current.includes(chart)) {
      // Not on screen: it takes the third slot (the first two hold response and excursion by default).
      saveSlots(pickSlot(slots, shownRef.current, 2, chart));
      track("chart_viewed", { chart });
    }
    setPhoneView("charts");
    setFocusIds(ids.length ? ids : null);
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`figure[data-chart="${chart}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("flash");
      void el.offsetWidth; // restart the animation
      el.classList.add("flash");
    }, 60);
  };
  /** Bring the .zma panel (at the top of the Driver tab) into view after it opens, clear of the sticky box strip. */
  const showMeasurePanel = () =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => document.getElementById("measure-panel")?.scrollIntoView({ behavior: "smooth", block: "start" })),
    );
  const welcome = useWelcome(canUndo);
  const folds = useFolded();
  const pwa = usePwa();

  // The driver database's index (offline too: the service worker keeps a copy). Asked again whenever
  // the connection comes back while it's missing, so a dropped connection as the app opened doesn't
  // leave the library empty for the whole visit.
  const hasDb = db !== null;
  useEffect(() => {
    if (hasDb) return;
    let live = true;
    loadIndex().then(
      (ix) => live && setDb(ix),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [hasDb, pwa.online]);

  // Keep the URL in sync so the address bar is always a shareable (short) link, and keep the
  // project in this tab's draft (drafts.ts) a moment after each change.
  const draftBase = useRef<string | null>(null);
  const pendingDraft = useRef<{ hash: string; name: string } | null>(null);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Whether the last draft write went in (false: storage full or blocked); #1319 tells the user. */
  const draftKept = useRef(true);
  /** The autosave's failure was said in this visit: once is enough (#1319). */
  const draftFailSaid = useRef(false);
  const flushDraft = useCallback(() => {
    clearTimeout(draftTimer.current);
    const p = pendingDraft.current;
    pendingDraft.current = null;
    if (p) draftKept.current = putDraft({ id: tabId(), ...p });
    if (!draftKept.current && !draftFailSaid.current) {
      draftFailSaid.current = true;
      setToast({ text: SAVE_BLOCKED, id: Date.now(), changed: false });
    }
    return draftKept.current;
  }, []);
  useEffect(() => {
    let live = true;
    const id = setTimeout(() => {
      if (canonical(state).speaker.variants) void encodeStateShort(onlyInUse(state)).then((hash) => void (live && (leanLink.current = { state, hash })));
      encodeStateShort(state).then((hash) => {
        if (!live) return;
        link.current = { state, hash };
        history.replaceState(null, "", "#" + hash);
        followSavedAs(hash);
        if (draftWait.current) {
          draftWait.current = false;
          draftBase.current = hash;
          return;
        }
        // The untouched example, or a project back as it was opened, has nothing to keep.
        if (hash === draftBase.current || untouched(state)) return;
        pendingDraft.current = { hash, name: draftName(state) };
        clearTimeout(draftTimer.current);
        draftTimer.current = setTimeout(flushDraft, 1000);
      });
    }, 150);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [state, flushDraft]);
  // Leaving or hiding the page keeps the last change at once, an edit too new to have its short link included.
  useEffect(() => {
    // …and when it was last open, for the resume toast's age (T-087).
    const keep = () => {
      const cur = latest.current;
      pendingDraft.current = draftOnHide({ state: cur, linked: link.current, pending: pendingDraft.current, waiting: draftWait.current, untouched: untouched(cur) });
      flushDraft();
      seeDraft(tabId());
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") keep();
    };
    addEventListener("pagehide", keep);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      removeEventListener("pagehide", keep);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [flushDraft]);

  useEffect(() => {
    const onHash = (e: HashChangeEvent) => {
      // Our own replaceState doesn't fire hashchange; this is a pasted or edited link. Its hash is
      // read from the event: by the time it runs, our own write of the project's link may have
      // replaced the address, which would open the project in use as "the link" (#1316).
      const hash = new URL(e.newURL).hash;
      decodeStateAny(hash).then(
        (s) => {
          if (s) {
            openProject(s);
            notify("Opened the design from the link.");
          } else if (hasProjectLink(hash)) notify(BAD_LINK); // the project in the tab stays as it is
        },
        () => notify(BAD_LINK),
      );
    };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  const solved = useMemo(() => solveDriver(state), [state.ts, state.settings.air]);
  // What the amplifier sees, for its volts and amps hint (System → Settings → Amplifier): one way, its bank;
  // more, the speaker's lowest nominal impedance (its lowest Re for the resistive floor).
  const speakerLoad = useMemo(() => {
    if (ways === 1) return amplifierLoad(state, solved);
    const loads = allWays(stored).map((v) => amplifierLoad(v, solveDriver(v))).filter((l): l is { re: number; nominal: number } => l !== null);
    return loads.length ? { re: Math.min(...loads.map((l) => l.re)), nominal: Math.min(...loads.map((l) => l.nominal)) } : null;
  }, [ways, state, solved, stored]);
  // A change to the program signal alone needs no new simulation (Max SPL on a program comes from the stored ceilings).
  const simRef = useRef<AppState | null>(null);
  const simState = simStateOf(simRef.current, state);
  simRef.current = simState;
  // In a worker: the charts keep the last run until the new one lands (designRunner.ts).
  const designs = useDesigns(simState, solved);
  const freq = designs[0]?.result.freq ?? new Float64Array();

  const set = <K extends keyof AppState>(k: K, v: AppState[K]) => setState((s) => ({ ...s, [k]: v }));
  /** The Driver card's edits: more drivers in a way grow a front too small for them, as Add a way does, with its toast (#1974). */
  const setOnDriver: typeof set = (k, v) => {
    if (k !== "drivers" || !(Number(v) > state.drivers)) return set(k, v);
    wayAdded.current = true;
    setState((s) => viewOf(fitFrontForWays(canonical({ ...s, [k]: v })), wayIdx));
  };
  /**
   * System › Settings › General ⋯ › Reset settings: the project's settings back to default (kept in
   * the address and this tab's draft at once), the browser's remembered choices cleared (prefs.ts),
   * then a reload so every view starts from its default.
   */
  const resetSettings = () => {
    const next: AppState = { ...latest.current, settings: DEFAULT_STATE.settings };
    track("setting_changed", { key: "reset" });
    void encodeStateShort(next).then((hash) => {
      // What the page keeps as it unloads (the hide handler above) is this project, not the one before the reset.
      latest.current = next;
      link.current = { state: next, hash };
      clearTimeout(draftTimer.current);
      pendingDraft.current = null;
      history.replaceState(null, "", "#" + hash);
      followSavedAs(hash);
      if (!untouched(next)) putDraft({ id: tabId(), hash, name: draftName(next) });
      clearPrefs();
      location.reload();
    });
  };
  // The drive slider follows a finger only once it drags: a tap on its track while scrolling a phone changed nothing (#830).
  const driveGuard = useRef(tapGuard()).current;
  const guardProps = {
    onPointerDown: (e: ReactPointerEvent) => driveGuard.down(e.pointerType, e.clientX),
    onPointerMove: (e: ReactPointerEvent) => driveGuard.move(e.clientX),
    onPointerUp: () => driveGuard.up(),
    onPointerCancel: () => driveGuard.up(),
  };
  // The Driver curve window (a way's Baffle FRD… in System, Save & Export, Open / Import): its curve stays for the session, never in links.
  const [frdOpen, setFrdOpen] = useState(false);
  const [frdFile, setFrdFile] = useState<FrdFile | null>(null);
  const [frdError, setFrdError] = useState<string | null>(null);
  const openFrdWith = async (f: File) => {
    const r = await loadFrd(f);
    if (r.file) setFrdFile(r.file);
    setFrdError(r.error);
    setFrdOpen(true);
  };

  // Comparison driver: its curves faint (and dashed) behind the main ones.
  const fadedLabels = useMemo(() => designs.filter((d) => d.compare).map((d) => d.label), [designs]);
  // After a jump to a limit, the boxes over it stand out for a few seconds (the rest fade).
  const [focusIds, setFocusIds] = useState<string[] | null>(null);
  useEffect(() => {
    if (!focusIds) return;
    const t = setTimeout(() => setFocusIds(null), 3500);
    return () => clearTimeout(t);
  }, [focusIds]);
  const emphasis = useMemo(
    () => (focusIds ? designs.filter((d) => d.compare || !focusIds.includes(d.design.id)).map((d) => d.label) : fadedLabels),
    [focusIds, designs, fadedLabels],
  );
  const mainDesigns = useMemo(() => designs.filter((d) => !d.compare), [designs]);
  // Anonymous usage stats (telemetry.ts): which tools get opened, and which limits people run into.
  useOpened(assistant, () => track("tool_opened", { tool: "assistant" }));
  useOpened(measureOpen, () => track("tool_opened", { tool: "measure" }));
  useOpened(frdOpen, () => track("tool_opened", { tool: "baffle_frd" }));
  useOpened(openWin, () => track("tool_opened", { tool: "open_window" }));
  useOpened(exportFor !== null, () => track("tool_opened", { tool: "export_window" }));
  useOpened(submit !== null, () => submit && track("submit_opened", { kind: submit.init.kind }));
  useEffect(() => {
    for (const d of mainDesigns) {
      const l = limitsOf(d.result, state.xmax_mm, state.highPass.on, portLimitOf(state), airLimitOf(state));
      for (const k of l.over) trackOnce(`warn:${d.design.id}:${k}`, "warning_shown", { warning: k, box_type: d.design.kind });
      if (l.deep) trackOnce(`warn:${d.design.id}:deep`, "warning_shown", { warning: "xmax_deep", box_type: d.design.kind });
      if (l.below) trackOnce(`warn:${d.design.id}:below`, "warning_shown", { warning: "xmax_below", box_type: d.design.kind });
    }
  }, [mainDesigns, state]);
  // Checks (#798): every issue in the project, this way's from the charts' run, the others' from their own.
  const otherWays = useOtherWays(stored, wayIdx);
  // Drivers' frames that touch or run past the front's edge (#836), from their database sizes or estimates.
  const wayMech = useMechanics(allWays(stored).map((w) => w.driverOrigin));
  // Each driver's frame as its datasheet gives it, for the places nobody typed (#1975): kept in the open project,
  // not saved. Not an edit: no undo step, and nothing to say about a cabinet that follows.
  useEffect(() => {
    const o = openings.current.get(stored.volume.openedAs ?? -1);
    if (o && noFrames(stored) && driversKey(stored) === driversKey(o.saved)) {
      if (o.none) return;
      const opened = { saved: o.saved, first: (o.first ??= stored) };
      // Every driver's sizes first: whether the cabinet keeps its size can't be told from some of them.
      const ids = allWays(canonical(stored)).flatMap((w) => (w.driverOrigin ? [w.driverOrigin] : []));
      void Promise.all(ids.map(async (id) => [id, await mechanicsNow(id)] as const)).then((read) => {
        const sizes = new Map(read);
        if (read.every(([, m]) => m && !frameOfPhysical(m.physical))) o.none = true;
        const fill = (s: AppState) => (s.volume.openedAs === stored.volume.openedAs && noFrames(s) ? framesOnOpen(s, opened, sizes, cabinetStep) : s);
        if (fill(storedRef.current) === storedRef.current) return;
        projectOpened.current = true;
        setStored(fill, { amend: true });
      });
      return;
    }
    if (withFrames(stored, wayMech) === stored) return;
    projectOpened.current = true;
    setStored((s) => withFrames(s, wayMech), { amend: true });
  }, [stored, wayMech]);
  // A bandpass box's front (#840): the driver is on the divider inside, so Build's front shows its openings.
  const bandpassFront = useMemo(() => bandpassOfProject(bStored, wayMech), [bStored, wayMech]);
  // Driver cutouts off the front (#874), frames that clash (#836) and the room behind each motor (#837).
  const front = useMemo(() => frontChecksOf(stored, built.kind, wayMech), [stored, built.kind, wayMech]);
  const { offFront, frameClashes, motorRoom } = front;
  // Build's findings (#900): the cut list and the 3D view's notes, worked out from the project, so the
  // Checks count is the same on every screen (not only while Build, or its 3D view, is on the page).
  // Build builds way 0's cabinet; App keeps what it builds (the box or a line) so both read one cut list.
  const buildState = useMemo(() => viewOf(simStored, 0), [simStored]);
  const [buildWhatPicked, setBuildWhat] = useState<string | null>(null);
  const buildWhat = buildWhatPicked ?? defaultBuildWhat(buildState);
  const buildSd = useMemo(() => {
    const r = solveDriver(buildState);
    return r.missing.length ? undefined : r.values.sd_cm2;
  }, [buildState]);
  // A Build export asked for on another way's screens: the woofer's boxes, as Build has them.
  const exportDesigns = useMemo(() => (buildExport && !buildOpen && wayIdx !== 0 ? runDesigns(buildState, solveDriver(buildState)) : null), [buildExport, buildOpen, wayIdx, buildState]);
  const buildFindings = useMemo(() => {
    if (built.kind === "ib" || built.kind === "ob") return [];
    return buildFindingsOf(asBuilt(buildState), buildWhat, wayMech, buildSd);
  }, [buildState, buildWhat, wayMech, buildSd, built.kind]);
  // Findings only a mounted screen works out (pasted values, System's sums), by source.
  const [reported, setReported] = useState<Record<string, Issue[]>>({});
  const reportIssues = useCallback((source: string, issues: Issue[]) => setReported((r) => (issues.length === 0 && !r[source] ? r : { ...r, [source]: issues })), []);
  // Each way's boxes as Checks sees them: which one counts (the box picked for the speaker, or
  // none while they're compared), and whether the way is silent (no crossover yet: it would be
  // checked full range, so Checks asks for the crossover instead).
  const checkWays = useMemo(() => {
    const runs = [...(solved.missing.length ? [] : [{ k: wayIdx, view: state, designs: mainDesigns }]), ...otherWays.map((r) => ({ k: r.wayIdx, view: r.view, designs: r.designs }))];
    return checkWaysOf(stored, runs);
  }, [stored, wayIdx, state, mainDesigns, otherWays, solved]);
  const systemFindings = useMemo(() => {
    const sim = checksFromSystem ?? checksSim;
    if (!sim) return [];
    const project = canonical(simStored);
    // The cabinet's passages tuned inside a way's band (#1191): Build · Cabinet rows, with the bands from the sum.
    return [...systemIssues({ project, result: sim.result, excursion: sim.excursion, level: { ref: refView, driveText: driveLabel(state) } }), ...passageIssuesOf(project, sim.result, (k) => boxF3Of(checkWays, project, k))];
    // matchedV: the levels matched or their finding dismissed (no project change).
  }, [checksFromSystem, checksSim, simStored, refView, state, matchedV, checkWays]);
  const checkIssues = useMemo(
    () => checkIssuesOf({ stored, ways: checkWays, front, buildFindings, curvesOf, systemFindings, reported: Object.values(reported).flat() }),
    [checkWays, stored, front, reported, buildFindings, curvesOf, systemFindings],
  );
  // The fix card (#845): one plan for what the drive causes, on the boxes that count.
  const fixBase = useMemo(() => {
    const boxes = checkWays
      .filter((w) => !w.silent)
      .flatMap((w) =>
        w.designs
          .filter((d) => w.scope.mode === "comparing" || d.design.id === w.scope.id)
          .map((d) => {
            const key = `${w.id}:${d.design.id}`;
            // Accepted limits don't hold the drive down.
            const ignore = new Set<string>(checkIssues.filter((i) => i.state === "accepted" && (i.id === `${i.kind}:${key}` || i.id === `xmax_below:${w.id}`)).map((i) => i.kind));
            return { w, d, key, ignore, now: limitsOf(d.result, w.view.xmax_mm, w.view.highPass.on, portLimitOf(w.view), airLimitOf(w.view)) };
          }),
      );
    const over = boxes.some((b) => cleanScaleOf(b.now, b.w.view.xmax_mm, b.ignore) < 1);
    // The high-passes to try (#914): the subsonic ones when there's none, the higher ones when it's on but low.
    const cands = boxes.length && over ? subsonicCandidates(boxes.map((b) => b.d.result)) : [];
    const hps = !state.highPass.on ? cands : cands.filter((c) => state.highPass.freq < c - 0.5);
    const asks = checkWays.map((w) => ({ wayIdx: w.k, wayId: w.id, ids: boxes.filter((b) => b.w === w).map((b) => b.d.design.id) })).filter((a) => a.ids.length > 0);
    return { boxes, hps, asks, comparing: checkWays.some((w) => !w.silent && w.scope.mode === "comparing" && w.designs.length > 1) };
  }, [checkWays, checkIssues, state.highPass]);
  const fixRuns = useFixRuns(stored, fixBase.asks, fixBase.hps);
  const fixCard = useMemo(() => {
    const { boxes, hps } = fixBase;
    if (!boxes.length) return null;
    const inputOf = (hp_hz: number | null): FixInput => ({
      hp_hz,
      ready: fixRuns.ready,
      boxes: boxes.map((b) => {
        const run = hp_hz === null ? undefined : fixRuns.runs.get(`${hp_hz}|${b.key}`);
        const amp = ampScaleOf(b.w.view, b.d.result, b.d.design.id);
        const hpAmp = run && ampScaleOf(withHighPass(b.w.view, hp_hz!), run, b.d.design.id);
        return {
          key: b.key,
          name: shortName(b.d.label),
          color: b.d.color,
          xmax_mm: b.w.view.xmax_mm,
          now: b.now,
          hp: run ? limitsOf(run, b.w.view.xmax_mm, true, portLimitOf(b.w.view), airLimitOf(b.w.view)) : null,
          hpLoss_db: run ? hpLossDb(b.d.result.freq, b.d.result.spl, run.spl, b.d.result.summary.f3) : 0,
          ignore: b.ignore,
          ...(amp !== undefined ? { amp } : {}),
          ...(hpAmp !== undefined ? { hpAmp } : {}),
        };
      }),
    });
    // The candidate that gives up least (a higher filter may keep the whole drive).
    const input = pickFixInput(hps.map(inputOf)) ?? inputOf(null);
    const hp_hz = input.hp_hz;
    const plan = planFix(input);
    const open = checkIssues.filter((i) => i.state !== "accepted" && !i.alt && i.tone === "over" && isDriveIssue(i));
    const worstIssue = plan?.worst ? open.filter((i) => i.group.id === plan.worst!.key).sort((a, b) => (b.value?.now ?? 0) - (a.value?.now ?? 0))[0] : undefined;
    const design = worstIssue?.actions.find((a) => a.id === "pr_box" || a.id === "show_box");
    const lowest = boxes[0]!;
    const card = fixCardOf({
      input,
      comparing: fixBase.comparing,
      drive: (scale) => (scale < 1 ? driveAt(lowerDrive(state, scale), 1) : driveAt(state, scale)),
      driveNow: driveAt(state, 1),
      hpOn: state.highPass.on,
      f3: [lowest.d.result.summary.f3, hp_hz === null ? undefined : fixRuns.runs.get(`${hp_hz}|${lowest.key}`)?.summary.f3],
      overCount: new Set(open.map((i) => i.mergeKey ?? i.id)).size,
      otherOver: otherOverCount(checkIssues),
      ...(worstIssue ? { worst: { title: worstIssue.title, where: worstIssue.where, fix: design?.label ?? "Show the box" } } : {}),
      ways: checkWays.filter((w) => !w.silent).length,
      passive: stored.speaker.ways.length > 1,
      ...(ratedScaleOf(state) !== undefined ? { ratedScale: ratedScaleOf(state) } : {}),
    });
    return card && { card, worstIssue };
  }, [fixBase, fixRuns, checkIssues, checkWays, state, stored.speaker.ways.length]);
  const [checks, setChecks] = useState<{ open: boolean; focus: string | null; back?: CheckAction }>({ open: false, focus: null });
  const openChecks = useCallback((id: string | null, from: ChecksFrom, back?: CheckAction) => {
    track("checks_opened", { from });
    setChecks(back ? { open: true, focus: id, back } : { open: true, focus: id });
  }, []);
  const checksApi = useMemo(
    () => ({ issues: checkIssues, wayId: stored.speaker.ways[wayIdx]?.id ?? "0", wayIds: stored.speaker.ways.map((w) => w.id), open: openChecks, report: reportIssues }),
    [checkIssues, stored, wayIdx, openChecks, reportIssues],
  );
  /** A short message that leaves a problem behind: its toast's Show opens Checks on it. */
  const notifyIssue = (text: string, id: string, opts?: { changed?: boolean }) => notify(text, { label: "Show", run: () => openChecks(id, "toast") }, opts);
  void notifyIssue;
  /** The way an issue is about (its id's second part), or the one on screen. */
  const wayOfIssue = (i: CheckedIssue) => {
    const k = stored.speaker.ways.findIndex((w) => w.id === i.id.split(":")[1]);
    return k >= 0 ? k : wayIdx;
  };
  // The next-step line (#915): on the lowest way's view, from the project and this visit.
  const journeyHidden = useJourneyHidden();
  const [buildSeen, setBuildSeen] = useState(false);
  useEffect(() => {
    if (buildOpen) setBuildSeen(true);
  }, [buildOpen]);
  const journey =
    sel === 0 && !starting
      ? journeyOf({
          boxes: designs.filter((d) => !d.compare).length,
          lowDriveRated: lowDrive(state)?.rated ?? null,
          over: overFor(checkIssues.filter(isDriveIssue), designs.filter((d) => !d.compare).map((d) => d.design.id), stored.speaker.ways[0]?.inSpeaker ?? null),
          picked: stored.speaker.ways[0]?.inSpeaker != null,
          buildSeen,
          hidden: journeyHidden,
        })
      : null;
  const journeyGo = () => {
    if (!journey) return;
    track("journey_step", { step: String(journey.step) as "2" | "3" | "4" | "5" | "6" });
    if (journey.step === 2) useRatedPower();
    else if (journey.step === 3) openChecks(null, "journey");
    else if (journey.step === 6) setShareOpen(true);
    // Choosing the box: on the woofer's Boxes tab, where its boxes are compared (each card puts its box in the speaker).
    else if (journey.step === 4) showOnPhone("panel", "boxes");
    else setSel(BUILD);
  };
  const journeyLine = journey ? <JourneyLine next={journey} onGo={journeyGo} /> : null;
  /** Do `then` on way k's screens (switching to them first, after they've drawn). */
  const onWay = (k: number, then: () => void) => {
    if (sel === k) return then();
    afterWay.current = { k, then };
    setSel(k);
  };
  /** A box's card on the Boxes panel, scrolled to and flashed. */
  const revealBox = (id: string | undefined) => {
    if (narrow) showOnPhone("panel", "boxes");
    else choosePanel("boxes");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = id ? document.querySelector<HTMLElement>(`[data-design="${CSS.escape(id)}"]`) : null;
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        el.classList.remove("flash");
        void el.offsetWidth;
        el.classList.add("flash");
      }),
    );
  };
  const onFixAction = (a: FixCardAction) => {
    const worst = fixCard?.worstIssue;
    track("check_action", { kind: worst?.kind ?? "xmax", action: a.id });
    if (a.id === "fix_design") {
      if (worst) onCheckAction(worst, worst.actions.find((x) => x.id === "pr_box" || x.id === "show_box") ?? { id: "show_box", label: "" }, false);
      return;
    }
    const o = a.option;
    if (!o) return;
    // The high-pass and the drive together: one step back undoes both.
    const apply = (s: AppState) => {
      const hp = o.steps.includes("highpass") && o.hp_hz !== null ? { ...s, highPass: { on: true, type: "butterworth" as const, order: 4, freq: o.hp_hz } } : s;
      return o.steps.includes("drive") && o.scale < 1 ? lowerDrive(hp, o.scale) : hp;
    };
    const said = [o.steps.includes("highpass") && o.hp_hz !== null ? `High-pass at ${o.hp_hz} Hz` : "", o.steps.includes("drive") && o.scale < 1 ? `${o.steps.length > 1 ? "drive" : "Drive"} ${driveAt(lowerDrive(state, o.scale), 1)}` : ""].filter(Boolean).join(", ");
    setStep(apply);
    // The toast's own Undo button takes it back.
    notify(said);
  };
  const onCheckAction = (i: CheckedIssue, a: IssueAction, count = true) => {
    if (count) track("check_action", { kind: i.kind, action: a.id });
    if (a.id === "use_box") {
      const k = wayOfIssue(i);
      const id = i.designIds?.[0];
      if (id) setStored(setWayXo(storedRef.current, k, { inSpeaker: id }), { step: true });
      return;
    }
    // The one cabinet's fixes (#1052).
    if (a.id === "use_vb" && a.data) {
      const k = wayOfIssue(i);
      setStored(setSpeakerVb(storedRef.current, k, a.data), { step: true });
      return;
    }
    if (a.id === "solve_depth") {
      setStored(setSolve(storedRef.current, "depth"), { step: true });
      return;
    }
    if (a.id === "set_height" && a.data) {
      setStored((s) => ({ ...s, volume: { ...s.volume, height_cm: a.data! } }), { step: true });
      return;
    }
    if (a.id === "move_way" && a.data) {
      setStored(setWayXo(storedRef.current, wayOfIssue(i), { y_cm: a.data }), { step: true });
      return;
    }
    if (a.id === "make_section") {
      setStored(setBuiltAs(storedRef.current, wayOfIssue(i), "section"), { step: true });
      return;
    }
    if (a.id === "highpass" && a.data) {
      setStep((s) => ({ ...s, highPass: { on: true, type: "butterworth", order: 4, freq: a.data! } }));
      return;
    }
    if (a.id === "fit_port") {
      const k = wayOfIssue(i);
      const d = (k === wayIdx ? mainDesigns : (otherWays.find((r) => r.wayIdx === k)?.designs ?? [])).find((x) => x.design.id === i.designIds?.[0]);
      const fields = d && refitPort(k === wayIdx ? state : (otherWays.find((r) => r.wayIdx === k)?.view ?? state), d);
      // Way k's box through the stored project: a step queued on onWay would carry the view of the way open now (#1380).
      if (d && fields) {
        setStored((s) => setWayDesign(s, k, d.design.id, fields), { step: true });
        onWay(k, () => {});
      }
      return;
    }
    if (a.id === "drive" && a.data) {
      setStep((s) => lowerDrive(s, a.data!));
      return;
    }
    if (a.id === "invert" && a.data !== undefined) {
      const w = canonical(storedRef.current).speaker.ways[a.data];
      if (w) setStored(setWayXo(storedRef.current, a.data, { invert: !w.invert }), { step: true });
      return;
    }
    if (a.id === "rated_drive" && a.data) {
      setStep((s) => ({ ...s, drive: "watts", power: a.data! }));
      return;
    }
    // Showing something elsewhere: the phone's sheet gets out of the way.
    if (narrow) setChecks((c) => ({ ...c, open: false }));
    const k = wayOfIssue(i);
    if (a.id === "chart") onWay(k, () => jumpTo(i.chart ?? null, i.designIds ?? []));
    if (a.id === "show_maxspl") onWay(k, () => showChart("maxspl", i.designIds ?? []));
    if (a.id === "pr_box" || a.id === "show_box") onWay(k, () => revealBox(i.designIds?.[0]));
    if (a.id === "show_driver")
      onWay(k, () => {
        if (narrow) showOnPhone("panel", "driver");
        else choosePanel("driver");
      });
    // On a phone, System means its own screen, as the switcher's pick does.
    const toSystem = () => {
      if (narrow) leaveSystemSettings();
      setSel(SYSTEM);
    };
    if (a.id === "show_system") {
      toSystem();
      // An issue about one of System's charts (its group): that chart, scrolled to.
      const chart = i.group.kind === "crossover" ? SYSTEM_CHART_OF[i.group.id] : undefined;
      if (chart) {
        if (narrow) setPhoneView("charts");
        setSystemShow((r) => ({ chart, n: (r?.n ?? 0) + 1 }));
      }
    }
    if (a.id === "cross_at") {
      toSystem();
      setCrossAtReq((r) => ({ way: i.id.split(":")[1] ?? "", n: (r?.n ?? 0) + 1 }));
    }
    if (a.id === "way_files" || a.id === "way_trace") setSourceReq({ way: k, trace: a.id === "way_trace" });
    if (a.id === "use_curves") {
      const id = viewOf(canonical(storedRef.current), k).driverOrigin;
      if (id) giveCurves(k, id, true);
    }
    if (a.id === "show_build") {
      setSel(BUILD);
      // A phone opens the tab that shows the problem (D17): Views for layout warnings and the 3D view's, Cut list for the cut list's own, Cabinet for a field.
      if (narrow) {
        const tab = buildTabOf(i);
        if (tab === "cabinet") setPhoneView("panel");
        else {
          setBuildScreen(tab);
          setPhoneView("charts");
        }
      }
    }
  };
  const onCheckAccept = (i: CheckedIssue) => {
    track("check_accepted", { kind: i.kind, undo: "no" });
    setStep((s) => withAccepted(s, accept(s.speaker.accepted, i)));
  };
  const onCheckUnaccept = (i: CheckedIssue) => {
    track("check_accepted", { kind: i.kind, undo: "yes" });
    setStep((s) => withAccepted(s, unaccept(s.speaker.accepted, i.id)));
  };
  const series = (pick: (r: SimulationResult) => Float64Array | null): Series[] =>
    designs.map((d) => ({ label: d.label, color: d.color, dash: d.dash, y: pick(d.result) }));

  const useRatedPower = () => setStep((s) => ({ ...s, drive: "watts", power: ratedPowerOf(s) }));

  // The short link once it's ready for this exact state; until then (150 ms after an edit) the long form, which is always correct.
  // With other variants kept, a link has the crossover in use only (`lean`), unless Share is told to include them (#587).
  const shareUrl = (all = false) => {
    const ready = !all && canonical(state).speaker.variants ? leanLink.current : link.current;
    return location.origin + location.pathname + "#" + (ready?.state === state ? ready.hash : encodeState(all ? state : onlyInUse(state)));
  };

  const importWdr = async (file: File) => {
    try {
      // WinISD saves in the Windows code page; latin1 keeps most names intact.
      const text = new TextDecoder("latin1").decode(await file.arrayBuffer());
      if (/^\[Box\]/im.test(text)) return importWpr(file.name, text);
      if (/^\s*\{/.test(text)) return importOpenisd(file.name, new TextDecoder("utf-8").decode(await file.arrayBuffer()));
      const d = parseWdr(text);
      const x = driverExtras(d);
      offerSizing([d.brand, d.model].filter(Boolean).join(" ") || file.name);
      setStep((s) => ({
        ...s,
        driverName: [d.brand, d.model].filter(Boolean).join(" ") || file.name.replace(/\.wdr$/i, ""),
        driverBrand: d.brand,
        driverOrigin: undefined,
        nominal_ohms: x.nominal_ohms,
        ts: d.ts,
        le_mh: x.le_mh,
        l2_mh: 0,
        r2_ohm: 0,
        semi: undefined,
        fdd: undefined,
        xmax_mm: x.xmax_mm,
        pe_w: x.pe_w,
        rth_k_w: 0,
        tmax_C: 200,
        dvc:
          (d.voiceCoils ?? 1) > 1
            ? { on: true, entered: d.raw.vccon === "2" ? "series" : "parallel", wired: d.raw.vccon === "2" ? "series" : "parallel" }
            : { ...s.dvc, on: false },
        volume: {
          ...s.volume,
          ...(d.displacement_l !== undefined ? { driverDisp_l: Math.round(d.displacement_l * 100) / 100 } : {}),
          driverCutout_mm: 0,
          driverDepth_mm: 0,
        },
      }));
      report(`Imported ${file.name}.`, x.assumed);
      track("import_done", { kind: "winisd" });
      track("driver_set", { source: "import", slot: "main" });
    } catch (e) {
      track("import_failed", { kind: "winisd", reason: "unreadable" });
      report(`Couldn't read ${file.name}: ${(e as Error).message}`, [], true);
    }
  };

  /** An OpenISD project (.owpr) or driver (.owdr): both are JSON. */
  const importOpenisd = (fileName: string, text: string) => {
    try {
      const raw = JSON.parse(text);
      if (raw && typeof raw === "object" && "specs" in raw) {
        const d = parseOwdr(text);
        const name = [d.brand, d.model].filter(Boolean).join(" ") || fileName.replace(/\.owdr$/i, "");
        offerSizing(name);
        setStep((s) => withOpenisdDriver(s, d, name));
        report(`Imported OpenISD driver ${fileName}.`, driverExtras(d).assumed);
        track("import_done", { kind: "winisd" });
        track("driver_set", { source: "import", slot: "main" });
        return;
      }
      const p = parseOwpr(text);
      // The notes don't depend on the rest of the state, so take them from the current one.
      const { notes, assumed } = applyOwpr(state, p, fileName);
      notify(`Imported ${fileName}.`);
      setStep((s) => applyOwpr(s, p, fileName).state);
      report(`Imported OpenISD project ${fileName} with its drive, amplifier resistance and box losses. ${notes.join(" ")}`.trim(), assumed);
      track("import_done", { kind: "winisd" });
    } catch (e) {
      track("import_failed", { kind: "winisd", reason: "unreadable" });
      report(`Couldn't read ${fileName}: ${(e as Error).message}`, [], true);
    }
  };

  /** A WinISD project: driver, settings that affect the result, and the box as a new design (wprImport.ts). */
  const importWpr = (fileName: string, text: string) => {
    try {
      const p = parseWpr(text);
      // The message doesn't depend on the rest of the state, so take it from the current one.
      const { message, assumed } = applyWpr(state, p, fileName);
      notify(`Imported ${fileName}.`);
      setStep((s) => applyWpr(s, p, fileName).state);
      report(message, assumed);
      track("import_done", { kind: "winisd" });
    } catch (e) {
      track("import_failed", { kind: "winisd", reason: "unreadable" });
      report(`Couldn't read ${fileName}: ${(e as Error).message}`, [], true);
    }
  };

  /** Any file from the Open window or dropped on the page: open it, or ask how to use a measurement. */
  const importFile = async (f: File) => {
    const head = new TextDecoder("latin1").decode(await f.slice(0, 4096).arrayBuffer());
    const kind = importKind(f.name, head);
    if (kind === null) {
      track("import_failed", { reason: "unknown_type" });
      const message = `${f.name}: not a file Speaker Box Genius reads.`;
      // In Open / Import the window would hide a toast: say it there, under Choose a file.
      return openWin ? setOpenError(message) : notify(message);
    }
    setOpenError(null);
    if (kind === "measurement") {
      setPendingFile(f);
      setOpenWin(true);
      return;
    }
    setOpenWin(false);
    setPendingFile(null);
    if (kind === "project") {
      const opened = readProjectFile(await f.text());
      if (!opened) {
        track("import_failed", { kind: "project", reason: "not_project" });
        return notify(`${f.name} isn't a Speaker Box Genius project file.`);
      }
      track("import_done", { kind: "project" });
      // A multi-way project's original files go to this browser's file store first, so it opens at full resolution.
      if (Object.keys(opened.files).length) await putFiles(opened.files);
      openProject(opened.state);
      if (opened.dropped > 0) {
        const n = opened.dropped;
        report(`Opened “${opened.state.driverName}”. ${n} box${n > 1 ? "es" : ""} of a type this version doesn't know ${n > 1 ? "weren't" : "wasn't"} opened.`);
        return notify(`Opened “${opened.state.driverName}” without ${n} box${n > 1 ? "es" : ""}.`, { label: "Details", run: () => showOnPhone("panel", "driver") });
      }
      return notify(`Opened “${opened.state.driverName}”.`);
    }
    if (kind === "xsim") {
      let mod: typeof import("./formats/xsim.ts") | null = null;
      try {
        // Loaded when an XSim file is opened, not with the app (#1043: startup bundle).
        mod = await loadChunk(() => import("./formats/xsim.ts"));
        const { parseDxo, xsimWays } = mod;
        const dxo = parseDxo(new TextDecoder("latin1").decode(await f.arrayBuffer()));
        const result = xsimWays(dxo);
        if ("reason" in result) track("import_failed", { kind: "xsim", reason: result.reason.replace("-", "_") as "subckt" });
        setXsim({ fileName: f.name, dxo, result });
      } catch (e) {
        track("import_failed", { kind: "xsim", reason: "unreadable" });
        notify(`${f.name}: ${mod && e instanceof mod.DxoError ? e.message : "couldn't be read as an XSim design."}`);
      }
      return;
    }
    if (kind === "hornresp") {
      const r = applyHornresp(state, await f.text(), f.name);
      if (typeof r === "string") {
        track("import_failed", { kind: "hornresp", reason: "unreadable" });
        return notify(`${f.name}: ${r}`);
      }
      track("import_done", { kind: "hornresp" });
      setStep(() => r.state);
      showOnPhone("panel", "boxes");
      report(r.message, r.assumed);
      const n = r.assumed.length;
      return notify(
        n > 0 ? `Opened ${f.name}: ${n} value${n > 1 ? "s" : ""} assumed.` : r.message,
        n > 0 ? { label: "See what was assumed", run: () => showOnPhone("panel", "driver") } : undefined,
      );
    }
    // WinISD / OpenISD: the result (and any notes) shows on the driver card.
    showOnPhone("panel", "driver");
    await importWdr(f);
  };

  const applyImport = async (f: File, use: ImportUse) => {
    setPendingFile(null);
    setOpenWin(false);
    try {
      track("import_done", { kind: "measurement", use });
      if (use === "driver-on-baffle") {
        await openFrdWith(f);
        return;
      }
      if (use === "measure-driver") {
        setMeasurement(await measurementOf(f));
        setMeasureOpen(true);
        showOnPhone("panel", "driver");
        showMeasurePanel();
        return;
      }
      const r = await addMeasured(f, use === "overlay-response" ? "spl" : "impedance", state.measured, mainDesigns);
      setStep((s) => ({ ...s, measured: r.list }));
      notify(r.message);
    } catch (e) {
      track("import_failed", { kind: "measurement", use, reason: "unreadable" });
      notify(`${f.name}: ${(e as Error).message}.`);
    }
  };

  // Ctrl/⌘+S: Save & Export, at "Save in this browser" (Enter saves). Ctrl/⌘+O: Open / Import.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        setExportFor("browser");
      } else if (k === "o") {
        e.preventDefault();
        setOpenWin(true);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  // Drop a file anywhere on the page to open it.
  const importRef = useRef(importFile);
  importRef.current = importFile;

  // The installed app (desktop Chrome/Edge) opens .sbgenius files double-clicked in the file manager.
  useEffect(() => {
    const queue = (window as { launchQueue?: LaunchQueue }).launchQueue;
    queue?.setConsumer(async (params) => {
      const handle = params.files?.[0];
      if (handle) void importRef.current(await handle.getFile());
    });
  }, []);
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDropping(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDropping(false);
    };
    const drop = (e: DragEvent) => {
      setDropping(false);
      if (!hasFiles(e)) return;
      e.preventDefault();
      const f = e.dataTransfer?.files[0];
      if (f) void importRef.current(f);
    };
    addEventListener("dragover", over);
    addEventListener("dragleave", leave);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragover", over);
      removeEventListener("dragleave", leave);
      removeEventListener("drop", drop);
    };
  }, []);

  const hp = state.highPass;

  const updateDesign = (d: DesignState) => {
    const next = { ...state, designs: state.designs.map((x) => (x.id === d.id ? d : x)) };
    setState((s) => ({ ...s, designs: s.designs.map((x) => (x.id === d.id ? d : x)) }));
    // The Size all summary describes the boxes as it sized them: a hand edit makes it stale.
    setSizeReport(null);
    setSizedFor(null);
    // Hiding the box in the speaker puts the first box still showing there (and showing it
    // again takes it back): say so, since System, Build and the exports follow it.
    if (state.designs.find((x) => x.id === d.id)?.on === d.on) return;
    const inSpeaker = canonical(stored).speaker.ways[wayIdx]?.inSpeaker;
    const before = speakerDesign(state, inSpeaker);
    const after = speakerDesign(next, inSpeaker);
    if (!before || !after || before.id === after.id) return;
    notify(
      // The toast's own Undo button takes the change back.
      d.on ? `${after.name} is showing again, so the speaker uses it again.` : `${before.name} is hidden, so the speaker now uses ${after.name}.`,
    );
  };
  // A box just added from the menu: scrolled to (and flashed) once it's on the page.
  const scrollToNew = useRef<string | null>(null);
  const addDesign = (kind: DesignState["kind"]) => {
    if (state.designs.length >= MAX_DESIGNS) return;
    const d = newDesignFor(state, kind);
    track("design_added", { box_type: kind });
    scrollToNew.current = d.id;
    setStep((s) => (s.designs.length >= MAX_DESIGNS ? s : { ...s, designs: [...s.designs, d] }));
  };
  useEffect(() => {
    const id = scrollToNew.current;
    if (!id) return;
    scrollToNew.current = null;
    const el = document.querySelector<HTMLElement>(`[data-design="${CSS.escape(id)}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.remove("flash");
    void el.offsetWidth;
    el.classList.add("flash");
  }, [state.designs]);
  const duplicateDesign = (d: DesignState) =>
    setStep((s) => {
      if (s.designs.length >= MAX_DESIGNS) return s;
      const copy = { ...structuredClone(d), id: newId(s.designs), name: `${d.name} (copy)` };
      const i = s.designs.findIndex((x) => x.id === d.id);
      return { ...s, designs: [...s.designs.slice(0, i + 1), copy, ...s.designs.slice(i + 1)] };
    });
  const deleteDesign = (d: DesignState) => {
    setStep((s) => ({
      ...s,
      eq: s.eq.map((e) => (e.target === d.id ? { ...e, target: "all", on: false } : e)),
      designs: s.designs.filter((x) => x.id !== d.id),
      volume: s.volume.link === d.id ? { ...s.volume, link: "none" } : s.volume,
    }));
    notify(`Deleted “${d.name}”.`);
  };

  // Every design with passive radiators (PR boxes, and bandpass chambers that use them).
  const prDesigns = designs.filter((d) => d.result.prGroups);

  const zaDesigns = mainDesigns.filter((d) => d.result.acousticImpedance);

  // The charts under the tab row: one at a time, the choice remembered; unavailable ones are left out.
  const hasPr = prDesigns.length > 0;
  const hasPort = designs.some((d) => d.result.portVelocity || d.result.rearPortVelocity);
  const hasBoxPressure = designs.some((d) => !!d.result.boxPressurePa && hasBoxAir(d));
  const hasAir = designs.some(hasAirDistortion);
  const hasPower = designs.some((d) => d.result.power);
  // A dot on the charts where a box is over its limit at this drive (as in the summary).
  const overCharts = new Set(
    designs.filter((d) => !d.compare).flatMap((d) => limitsOf(d.result, state.xmax_mm, state.highPass.on, portLimitOf(state), airLimitOf(state)).over.map((k) => LIMIT_CHART[k])),
  );
  const chartTabs: { id: ChartId; label: string; alert?: string }[] = [
    ...(narrow ? [{ id: "excursion" as const, label: "Excursion", alert: overCharts.has("excursion") ? "A box is past Xmax" : undefined }] : []),
    ...(hasPr ? [{ id: "pr" as const, label: "PR excursion", alert: overCharts.has("pr") ? "A passive radiator is past its Xmax" : undefined }] : []),
    ...(hasPort ? [{ id: "port" as const, label: "Port speed", alert: overCharts.has("port") ? "A port is over the chuffing line" : undefined }] : []),
    { id: "maxspl", label: "Max SPL" },
    ...(hasPower ? [{ id: "power" as const, label: "Power" }] : []),
    { id: "impedance", label: "Impedance" },
    ...(hasBoxPressure ? [{ id: "pressure" as const, label: "Box pressure" }] : []),
    ...(hasAir ? [{ id: "air" as const, label: "Air distortion", alert: overCharts.has("air") ? "A design's air distortion is over the limit" : undefined }] : []),
    ...(zaDesigns.length > 0 ? [{ id: "za" as const, label: "Line load (Za)" }] : []),
    { id: "delay", label: "Group delay" },
    { id: "transient", label: "Impulse / step" },
  ];
  const chartTab: ChartId = chartTabs.some((t) => t.id === chartPick) ? chartPick : chartTabs[0]!.id;
  // Desktop slots: what this project has to show, and what each slot shows.
  const availableCharts = new Set<ChartKey>(["response", "excursion", "maxspl", "impedance", "delay", "transient"]);
  if (hasPr) availableCharts.add("pr");
  if (hasPort) availableCharts.add("port");
  if (hasBoxPressure) availableCharts.add("pressure");
  if (hasAir) availableCharts.add("air");
  if (hasPower) availableCharts.add("power");
  if (zaDesigns.length > 0) availableCharts.add("za");
  const shown = resolveSlots(slots, availableCharts).slice(0, perRow === 2 ? SLOT_COUNT : 3);
  shownRef.current = shown;
  /** Whether a chart (with its notes) is on screen: phones by tab, desktops by slot. */
  const onScreen = (k: ChartKey) => (narrow ? k === "response" || k === chartTab : shown.includes(k));
  /** A desktop chart's place in the grid (its slot); phones keep the page order. */
  // Desktop: each chart in its slot (styles.css: .chart-cell order).
  const cellStyle = (k: ChartKey) => (narrow ? undefined : ({ "--slot": shown.indexOf(k) } as CSSProperties));
  const chooseSlot = (i: number, k: ChartKey) => {
    saveSlots(pickSlot(slots, shown, i, k));
    track("chart_viewed", { chart: k });
  };
  /** Desktop chart titles: a menu of every chart this project has; picking one shown elsewhere swaps the two. */
  const titleMenu = (chartId: string, name: string) => {
    const i = shown.indexOf(chartId as ChartKey);
    if (i < 0) return <span className="chart-title">{name}</span>;
    const items: MenuItem[] = CHART_GROUPS.flatMap((g) => {
      const charts = g.charts.filter((c) => availableCharts.has(c.key));
      if (charts.length === 0) return [];
      return [
        { kind: "heading" as const, label: g.heading },
        ...charts.map((c) => {
          const j = shown.indexOf(c.key);
          return {
            label: c.name,
            detail: c.unit || undefined,
            checked: j === i,
            description: j >= 0 && j !== i ? `Shown ${slotPlace(j, perRow)}: picking it swaps` : undefined,
            onSelect: () => chooseSlot(i, c.key),
          };
        }),
      ];
    });
    // The charts a measurement is drawn on offer to add one (up to the limit).
    const overlay = chartId === "response" ? "overlay-response" : chartId === "impedance" ? "overlay-impedance" : null;
    if (overlay && state.measured.length < MAX_MEASURED) {
      items.push(
        { kind: "separator" },
        {
          label: overlay === "overlay-response" ? "Add a measured response (.frd)…" : "Add a measured impedance (.zma)…",
          description: "Your finished box, over the simulation",
          onSelect: () => {
            measuredUse.current = overlay;
            measuredInput.current?.open(overlay === "overlay-response" ? ".frd,.txt,.csv" : ".zma,.txt,.csv,.dat");
          },
        },
      );
    }
    // The menu's own name for the chart, whatever view it's on (SPL, velocity, amp volts): the view
    // shows in its switch and the note in the plot's corner, so the title matches its menu item.
    const label = CHART_GROUPS.flatMap((g) => g.charts).find((c) => c.key === chartId)?.name ?? name;
    return <Menu label={label} ariaLabel={`Chart: ${label}`} variant="ghost" className="chart-pick" items={items} />;
  };
  // Impulse and step: worked out only while that chart is showing (a few thousand frequencies per
  // box); open baffles in a worker, as they take seconds (transientRunner.ts).
  const { curves: transients, pending: transientsPending } = useTransients(onScreen("transient"), state, solved, designs);

  // Edit mode's handles: each ported or PR box's tuning (on its curve), and each EQ point.
  const units = state.settings.units;
  const chartHandles: ChartHandle[] = !editing
    ? []
    : [
        ...mainDesigns
          .filter((d) => tunable(d.design) && d.result.summary.fb !== undefined)
          .map((d): ChartHandle => {
            const fb = d.result.summary.fb!;
            const x = d.design;
            return {
              id: `fb-${x.id}`,
              f: fb,
              y: valueAt(d.result.freq, d.result.spl, fb) - relRefOf(d.result),
              color: d.color,
              shape: "diamond",
              axes: "x",
              label: `${x.name}: tuning`,
              text:
                `Fb ${fb.toFixed(1)} Hz · ` +
                (x.kind === "vented" ? `port ${fmtQ(x.length_cm, "len", units)}` : x.kind === "pr" ? `${x.addedMass_g} g added` : ""),
              onDrag: (f, _y, start) => {
                if (start) track("tuning_set", { via: "chart", box_type: x.kind });
                setState((s) => retune(s, x.id, f), start ? { start: true } : { hold: true });
              },
            };
          }),
        ...state.eq.filter(draggableEq).map(
          (e, i): ChartHandle => ({
            id: `eq-${e.id}`,
            f: e.freq,
            y: e.gain_db,
            // White, so an EQ point never looks like one of the boxes' curves.
            color: EQ_HANDLE,
            shape: "dot",
            axes: "xy",
            label: `EQ ${i + 1} (${e.type === "peak" ? "peaking" : e.type === "highshelf" ? "high shelf" : "low shelf"})`,
            text: `${e.freq} Hz · ${e.gain_db > 0 ? "+" : ""}${e.gain_db} dB · Q ${e.q}`,
            onDrag: (f, g, start) => setState((s) => moveEq(s, e.id, f, g), start ? { start: true } : { hold: true }),
            onWheel: (up) => setState((s) => eqQ(s, e.id, up)),
            onRemove: () => removeEq(e.id),
          }),
        ),
        ...(state.highPass.on
          ? [
              {
                id: "hp",
                f: state.highPass.freq,
                y: state.highPass.type === "linkwitz-riley" ? -6 : -3,
                color: EQ_HANDLE,
                shape: "triangle",
                axes: "x",
                label: "High-pass",
                text: `${state.highPass.freq} Hz · ${state.highPass.order * 6} dB/oct`,
                onDrag: (f: number, _y: number, start?: boolean) => setState((s) => moveHighPass(s, f), start ? { start: true } : { hold: true }),
                onRemove: () => {
                  setStep((s) => ({ ...s, highPass: { ...s.highPass, on: false } }));
                  setPicked(null);
                },
              } as ChartHandle,
            ]
          : []),
      ];
  // Picked on open: the first tunable box, else the high-pass, else the first EQ point.
  const firstHandle = (chartHandles.find((h) => h.id.startsWith("fb-")) ?? chartHandles.find((h) => h.id === "hp") ?? chartHandles[0])?.id ?? null;
  useEffect(() => {
    if (!editing || !pickFirst.current) return;
    pickFirst.current = false;
    setPicked(firstHandle);
  }, [editing, firstHandle]);
  // Cancel / Done in view once the editor opens (a short window had them below the fold, #1256 T-028):
  // the page scrolls only as far as it needs to, after the picked handle's panel has shown.
  useEffect(() => {
    if (!editing) return;
    const id = setTimeout(() => {
      const acts = [...document.querySelectorAll<HTMLElement>("figure.chart.editing .edit-actions")].find((a) => a.offsetParent !== null);
      if (acts && acts.getBoundingClientRect().bottom > innerHeight) acts.scrollIntoView({ block: "nearest" });
    }, 50);
    return () => clearTimeout(id);
  }, [editing]);
  // The ported and PR boxes the editor can tune: a chip each, and the panel of the picked one.
  const tunedBoxes = !editing ? [] : mainDesigns.filter((d) => tunable(d.design) && d.result.summary.fb !== undefined);
  const pickedBox = tunedBoxes.find((d) => `fb-${d.design.id}` === picked);
  // A slider drag: its first change starts an undo step and the rest join it (as a drag on the chart).
  const slideTuning = (id: string, kind: DesignState["kind"], fb: number, start: boolean) => {
    if (start) track("tuning_set", { via: "slider", box_type: kind });
    setState((s) => retune(s, id, fb), start ? { start: true } : { hold: true });
  };
  const slideEq = (id: string, patch: { f?: number; g?: number }, start: boolean) => {
    if (start) track("eq_set", { via: "slider", kind: "eq" });
    setState(
      (s) => {
        const e = s.eq.find((x) => x.id === id);
        return e && draggableEq(e) ? moveEq(s, id, patch.f ?? e.freq, patch.g ?? e.gain_db) : s;
      },
      start ? { start: true } : { hold: true },
    );
  };
  const slideHighPass = (f: number, start: boolean) => {
    if (start) track("eq_set", { via: "slider", kind: "hp" });
    setState((s) => moveHighPass(s, f), start ? { start: true } : { hold: true });
  };
  const hzText = (f: number) => `${f < 100 ? f.toFixed(1) : Math.round(f)} Hz`;
  // Adds a filter at the tapped frequency (40 Hz without a tap) as one undo step.
  // A sealed main design a Linkwitz Transform can correct.
  const sealedRef = useMemo(() => {
    const sd = mainDesigns.find((d) => (d.design.kind === "sealed" || d.design.kind === "ib") && d.result.summary.fc !== undefined && d.result.summary.qtc !== undefined);
    return sd ? { id: sd.design.id, fc: sd.result.summary.fc!, qtc: sd.result.summary.qtc! } : null;
  }, [mainDesigns]);
  // The sealed box a filter with this target can become a Linkwitz Transform for: its own box when
  // sealed, or for "all" the only sealed box (with two, which one would be a guess).
  const sealedOf = (target: string | null): SealedRef | null => {
    const ds = mainDesigns.filter(
      (d) => (target === null || target === "all" || d.design.id === target) && (d.design.kind === "sealed" || d.design.kind === "ib") && d.result.summary.fc !== undefined && d.result.summary.qtc !== undefined,
    );
    const sd = ds.length === 1 ? ds[0]! : null;
    return sd ? { id: sd.design.id, fc: sd.result.summary.fc!, qtc: sd.result.summary.qtc! } : null;
  };
  const addAt = (type: AddType) => {
    const { state: next, picked: pk } = addFilterAt(latest.current, type, editAt ?? 40, sealedRef);
    if (next !== latest.current) setStep(() => next);
    setPicked(pk);
    setEditAt(null);
  };
  const atLabel = editAt === null ? "" : `${editAt < 100 ? editAt.toFixed(1) : Math.round(editAt)} Hz`;
  const removeEq = (id: string) => {
    setStep((s) => ({ ...s, eq: s.eq.filter((x) => x.id !== id) }));
    setPicked(null);
  };
  // Cancel: the boxes and EQ as they were when the editor opened (one undo step), then close.
  const editChanged = editFrom !== null && (editFrom.designs !== state.designs || editFrom.eq !== state.eq || editFrom.highPass !== state.highPass);
  const cancelEdit = () => {
    if (editFrom && editChanged) {
      const from = editFrom;
      setStep((s) => ({ ...s, designs: from.designs, eq: from.eq, highPass: from.highPass }));
      notify("Chart edits cancelled.");
    }
    closeEditor();
  };
  // Any picked EQ item (chips can pick Linkwitz and items that are off, which have no chart handle).
  const pickedItem = picked?.startsWith("eq-") ? state.eq.find((e) => `eq-${e.id}` === picked) : undefined;
  // "+ Add" opens the filter types inline; it closes on any pick, add, Done or Cancel.
  // A field edit on an EQ item: typing a number in quick keystrokes merges into one undo step.
  const patchEq = (id: string, patch: Record<string, number>) =>
    setState((s) => ({ ...s, eq: s.eq.map((x) => (x.id === id ? ({ ...x, ...patch } as EqItem) : x)) }));
  // The EQ and high-pass as they were when a filter was picked: the cross puts them back, even
  // after a type change (which can touch both). Retyping keeps the snapshot it started from.
  const pickSnap = useRef<{ eq: AppState["eq"]; highPass: AppState["highPass"] } | null>(null);
  const retyped = useRef(false);
  useEffect(() => {
    if (retyped.current) {
      retyped.current = false;
      return;
    }
    pickSnap.current = picked ? { eq: latest.current.eq, highPass: latest.current.highPass } : null;
  }, [picked]);
  // Tick: keep the filter exactly as it is and close the panel.
  const keepPicked = () => setPicked(null);
  // "Cut to …": apply the offered fix (one step); the panel stays open.
  const fixPicked = () => {
    if (!pickedItem || !pickedFix) return;
    const id = pickedItem.id;
    const fit = pickedFix.fit;
    setStep((s) => applyFit(s, id, fit));
  };
  // Cross: back to how the EQ and high-pass were when picked, in one step, and close.
  const revertPicked = () => {
    const snap = pickSnap.current;
    if (snap) setStep((s) => ({ ...s, eq: snap.eq, highPass: snap.highPass }));
    setPicked(null);
  };
  const deletePicked = () => {
    if (pickedItem) removeEq(pickedItem.id);
    else {
      setStep((s) => ({ ...s, highPass: { ...s.highPass, on: false } }));
      setPicked(null);
    }
  };
  // The type menu: change the picked filter in place, as one step.
  const changeType = (to: AddType) => {
    if (!picked) return;
    const { state: next, picked: pk } = changeFilterType(latest.current, picked, to, sealedOf(pickedTarget));
    if (next === latest.current) return;
    setStep(() => next);
    if (pk !== picked) retyped.current = true;
    setPicked(pk);
  };
  const pickChip = (id: string) => {
    setPicked(id);
    setEditAt(null);
  };

  // Passive radiator finder and the other box tools: the main driver and drive as the charts use them.
  const finderCtx = useMemo<FinderContext>(
    () => ({
      driver: solved.missing.length > 0 ? null : driverInputOf(state, solved),
      sim: simOptionsOf(state, true),
      losses: { ql: state.settings.losses.ql, qa: state.settings.losses.qa },
      fMin: checkFromHz(state.highPass.on),
      align: alignmentDriver(solved, state),
      drivers: state.drivers,
    }),
    [state, solved],
  );
  // The impedance chart's extra curves: measured impedance, and the free-air measurement and its fit.
  const impedanceExtra: Series[] = [
    ...measuredSeries(state.measured, "impedance", freq, mainDesigns),
    ...(measurement
      ? [
          { label: "Measured (free air)", color: GUIDE_DIM, dash: "6 4", y: resampleMagnitude(measurement.data, freq) },
          { label: "Fit (free air)", color: GUIDE, dash: "2 3", y: freq.map((f) => impedanceMagnitude(measurement.fit, f)) },
        ]
      : []),
  ];
  // What the charts draw (shared with the guide pages).
  const chartInput: ChartInput = {
    state,
    designs,
    showParts,
    sd_cm2: finderCtx.driver?.sd_cm2,
    measured: (relative) => measuredSeries(state.measured, "spl", freq, mainDesigns, relative),
  };

  // Edit mode: new filters and the cursor go to one box, the picked EQ item's, else the first.
  const pickedTarget = pickedItem?.target ?? null;
  const editTarget = (pickedTarget && mainDesigns.some((d) => d.design.id === pickedTarget) ? pickedTarget : mainDesigns[0]?.design.id) ?? "";
  // The EQ on its own (dashed), so its gain shares the relative axis with the curves.
  const eqOnly = useMemo(
    () => (editing && (state.highPass.on || state.eq.some((e) => e.on)) ? eqOnlyDb(state.eq, state.highPass, freq, editTarget) : null),
    [editing, state.eq, state.highPass, freq, editTarget],
  );
  // Limit lane: where the boxes being edited are near or past a limit (all boxes when the pick targets "all").
  const limitLane = useMemo(() => {
    if (!editing) return null;
    const ds = !picked || pickedTarget === "all" || pickedTarget === null ? mainDesigns : mainDesigns.filter((d) => d.design.id === editTarget);
    return combineLanes(ds.map((d) => excursionLane(d.result, state.xmax_mm, state.highPass.on, portLimitOf(state), 0.8, airLimitOf(state))));
  }, [editing, picked, pickedTarget, mainDesigns, editTarget, state]);
  // The lane's label: the first box past a limit (and how many more), else near, else fine.
  const limitsText = useMemo(() => {
    if (!editing || !limitLane) return "";
    const ds = !picked || pickedTarget === "all" || pickedTarget === null ? mainDesigns : mainDesigns.filter((d) => d.design.id === editTarget);
    const over = ds
      .map((d) => ({ d, w: worstLimit(d.result, state.xmax_mm, state.highPass.on, portLimitOf(state), airLimitOf(state)) }))
      .filter((x): x is { d: Design; w: NonNullable<typeof x.w> } => x.w !== null && x.w.ratio > 1);
    if (over.length > 0) {
      const { d, w } = over[0]!;
      return `${d.label}: ${LIMIT_NAME[w.kind]} ${Math.round(w.ratio * 100)} % at ${w.f < 100 ? w.f.toFixed(1) : Math.round(w.f)} Hz${over.length > 1 ? ` · ${over.length - 1} more` : ""}`;
    }
    return limitLane.includes("near") ? "Near a limit (80 %+)" : "Within limits";
  }, [editing, limitLane, picked, pickedTarget, mainDesigns, editTarget, state]);
  // Fix for the picked filter: the most restrictive fit over the boxes it applies to, and the
  // worst limit it is past now (the reason shown beside the button).
  const pickedFix = useMemo(() => {
    const it = pickedItem;
    if (!editing || !it || !it.on || (it.type !== "peak" && it.type !== "lowshelf" && it.type !== "highshelf" && it.type !== "linkwitz")) return null;
    const ds = it.target === "all" ? mainDesigns : mainDesigns.filter((d) => d.design.id === it.target);
    const fits = ds.map((d) => fitToLimits(d.result, it, state.xmax_mm, state.highPass.on, portLimitOf(state), airLimitOf(state))).filter((f): f is Fit => f !== null);
    if (fits.length === 0) return null;
    const fit = fits.reduce((a, b) => ("gain_db" in a && "gain_db" in b ? (b.gain_db < a.gain_db ? b : a) : "fp" in a && "fp" in b ? (b.fp > a.fp ? b : a) : a));
    const worst = ds
      .map((d) => worstLimit(d.result, state.xmax_mm, state.highPass.on, portLimitOf(state), airLimitOf(state)))
      .reduce<ReturnType<typeof worstLimit>>((w, x) => (x && (!w || x.ratio > w.ratio) ? x : w), null);
    return { fit, worst };
  }, [editing, pickedItem, mainDesigns, state]);
  // A multi-way speaker's way: above its splice (ka ≈ 1, or the one set in its source) the box model is a perfect piston,
  // with no beaming or breakup, so that stretch is shaded as approximate.
  const wayPartCount = canonical(stored).speaker.ways[wayIdx]?.network.length ?? 0;
  const wayCrossed = canonical(stored).speaker.ways[wayIdx]?.network.some((p) => !p.off) ?? false;
  const approxAbove = (() => {
    const c = canonical(stored);
    if (wayCount(c) < 2) return null;
    const x = c.speaker.ways[wayIdx];
    const sd = state.ts.sd_cm2;
    const hz = x?.source.splice_hz ?? (sd ? defaultSpliceHz(sd) : null);
    return hz && hz < 20000 ? hz : null;
  })();
  const responseProps = useMemo(() => {
    const drawn = responseChart(chartInput, splMode);
    const rc0 = splMode === "absolute" ? { ...drawn, ...splWindow(drawn.series, wayCrossed) } : drawn;
    const rc = approxAbove === null ? rc0 : { ...rc0, spans: [...(rc0.spans ?? []), { from: approxAbove, to: 20000, label: wayHasBox(state) ? "Box model only" : "Model only", title: `${wayHasBox(state) ? "Box model only" : "Model only"}: approximate, no beaming or breakup`, color: "var(--muted)" }] };
    if (!editing) return rc;
    const target = mainDesigns.find((d) => d.design.id === editTarget);
    // With several boxes, the ones not being edited fade back (a box's own parts stay full).
    const fadeOthers = mainDesigns.length > 1 && target;
    const series: Series[] = rc.series.map((x) =>
      fadeOthers && x.label !== target.label && !x.label.startsWith(`${target.label} · `) ? { ...x, fade: true } : x,
    );
    if (eqOnly) series.push({ label: "EQ", color: EQ_HANDLE, dash: "6 4", y: eqOnly, noRank: true });
    const markers = editAt !== null ? [...(rc.markers ?? []), { f: editAt, label: atLabel, color: "var(--accent)" }] : rc.markers;
    return {
      ...rc,
      series,
      markers,
      ribbons: [{ label: "Limits", color: "var(--muted)", kinds: limitLane ?? [], showLabel: true }],
      ribbonKinds: { near: { label: "Near a limit", color: LIMIT.deepBass }, over: { label: "Past a limit", color: LIMIT_RED } },
      ribbonReserve: 1,
    };
  }, [chartInput, splMode, editing, mainDesigns, editTarget, eqOnly, editAt, atLabel, limitLane, approxAbove, wayCrossed]);

  // System → Settings → Voice coil → Heated by the drive: where each box's coil settled, under the response.
  const heatedNote = (() => {
    if (state.settings.coilMode !== "heated") return undefined;
    const hot = mainDesigns.filter((d) => d.coil);
    if (hot.length === 0)
      return <p className="hint">Coil heated by the drive: needs the driver&rsquo;s Pe or thermal resistance (Driver → Large signal), so the coil is cold for now.</p>;
    const one = (d: (typeof hot)[number]) => (d.coil!.runaway ? "can't settle" : `${Math.round(d.coil!.tempC)} °C, ${d.coil!.compressionDb.toFixed(1).replace("-", "−")} dB`);
    return (
      <p className="hint">
        Coil heated by the drive (pink noise {state.settings.heatBand[0]}–{state.settings.heatBand[1]} Hz at {driveLabel(state)}):{" "}
        {hot.length === 1 ? one(hot[0]!) : hot.map((d) => `${d.label} ${one(d)}`).join(" · ")}. Every chart shows the hot driver.
      </p>
    );
  })();

  const signalOn = (state.highPass.on ? 1 : 0) + state.eq.filter((e) => e.on).length + (state.roomGain.mode !== "off" ? 1 : 0);
  const tabBadges: Partial<Record<PanelId, string>> = {
    boxes: String(state.designs.length),
    ...(signalOn > 0 ? { signal: String(signalOn) } : {}),
  };

  /* The drive for every chart. Desktop: sticky right above the charts, so it stays in reach while
     scrolling. Phones: in the flow between the response chart and the other charts, so it takes no
     screen height while reading them. */
  // System asks first what its charts show (#791): your drive, or the 2.83 V datasheets use. At
  // 2.83 V the drive's controls are hidden (they'd look live but change no chart); only the line
  // saying the Xmax warnings still use the drive stays, with a way back.
  const refOn = systemOpen && refView;
  const chartsAt = systemOpen && (
    <div className="charts-at">
      <span aria-hidden="true">Charts at</span>
      <Segmented
        label="Charts at"
        value={refView ? "ref" : "drive"}
        options={[
          { value: "drive", label: "Your drive" },
          { value: "ref", label: "2.83 V" },
        ]}
        onChange={(v) => setRefView(v === "ref")}
      />
    </div>
  );
  const driveBar = (
    <div
      className="power drive-bar"
      data-ph-capture-attribute-ui_area="power_bar"
      {...(refOn ? { "data-ref": "on" } : {})}
      data-help-title={refOn ? "Charts at 2.83 V" : state.drive === "volts" ? "Voltage" : "Power"}
      data-help="The drive for every chart: amplifier power in watts (turned into volts with Re), or a voltage. Excursion, port speed and the limits all follow it."
      title={refOn ? undefined : "The drive for every chart: amplifier power in watts (turned into volts with Re), or a voltage. Excursion, port speed and the limits all follow it."}
    >
      {!phone && chartsAt}
      {refOn ? (
        phone ? (
          <>
            <span className="drive-ref-note">Charts at 2.83 V · Xmax warnings at {driveLabel(state)}</span>
            <Button size="sm" className="drive-chip" aria-haspopup="dialog" aria-label={`Charts at 2.83 V (your drive ${driveLabel(state)}): change`} onClick={() => setDriveSheet(true)}>
              2.83 V
            </Button>
          </>
        ) : (
          <>
            <span className="drive-ref-note">
              Same level as datasheets, XSim and VituixCAD. Xmax warnings use your drive: <b>{driveLabel(state)}</b>
            </span>
            <Button size="sm" variant="ghost" onClick={() => setRefView(false)}>
              Change
            </Button>
          </>
        )
      ) : (
        <>
          <span id="drive-label" title={ways > 1 ? "One amplifier drives the whole speaker: the same for every way" : undefined}>
            {state.drive === "volts" ? "Voltage" : "Power"}
          </span>
          {state.drive === "volts" ? (
            <DriveSlider
              aria-labelledby="drive-label"
              aria-valuetext={driveLabel(state)}
              min={-1}
              max={2}
              step={0.005}
              value={Math.log10(state.volts)}
              {...guardProps}
              allows={driveGuard.allows}
              onCommit={(x) => set("volts", Number((10 ** x).toPrecision(3)))}
            />
          ) : (
            <DriveSlider
              aria-labelledby="drive-label"
              aria-valuetext={driveLabel(state)}
              min={0}
              max={4}
              step={POWER_STEP}
              value={Math.log10(state.power)}
              {...guardProps}
              allows={driveGuard.allows}
              keyStep={powerKeyStep}
              onCommit={(x) => set("power", powerAt(x))}
            />
          )}
          {phone ? (
            <Button size="sm" className="drive-chip" aria-haspopup="dialog" aria-label={`${driveLabel(state)}: change the drive`} onClick={() => setDriveSheet(true)}>
              {driveLabel(state)}
            </Button>
          ) : (
            <>
              {(() => {
                // The unit is the switch: click W for V and back; its tooltip carries the sum (#1345 items 10, 13).
                const to = state.drive === "volts" ? "watts" : "volts";
                const unitAction = {
                  label: `Switch to ${to === "volts" ? "volts" : "watts"}`,
                  title: `Click to switch to ${to === "volts" ? "volts" : "watts"}. ${driveMathText(state)}`,
                  onClick: () => setStep((s) => ({ ...s, ...switchDrive(s, to) })),
                };
                return state.drive === "volts" ? (
                  <DriveValue value={state.volts} unit="V" min={0.1} max={100} unitAction={unitAction} onChange={(volts) => set("volts", Number(volts.toPrecision(3)))} />
                ) : (
                  <DriveValue value={state.power} unit="W" min={1} max={10000} unitAction={unitAction} onChange={(power) => set("power", Math.round(power * 10) / 10)} />
                );
              })()}
              {/* Shortcuts, not a switch: they set the drive and don't stay lit (the value shows it). */}
              <div className="drive-quick" role="group" aria-label="Set the drive to">
                <Chip title="Set 1 W, as WinISD and Hornresp start. 1 W equals 2.83 V only into 8 Ω." onClick={() => setStep((s) => ({ ...s, drive: "watts", power: 1 }))}>
                  1 W
                </Chip>
                {/* A way's own driver rating isn't the speaker's: System → Parts shows the speaker's limit. */}
                {ways < 2 && ratedPowerOf(state) > 0 && (
                  <Chip
                    title={`Set the power rating (Pe${state.drivers > 1 ? ` × ${state.drivers} drivers` : ""}): see where it runs out of excursion or the port chuffs`}
                    onClick={() => setStep((s) => ({ ...s, drive: "watts", power: ratedPowerOf(s) }))}
                  >
                    Rated {ratedPowerOf(state)} W
                  </Chip>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );

  const driveSheetEl = (
    <DriveSheet
      open={driveSheet}
      onClose={() => setDriveSheet(false)}
      drive={state.drive}
      power={state.power}
      volts={state.volts}
      rated={ways < 2 ? ratedPowerOf(state) : 0}
      onUnit={(to) => setStep((s) => ({ ...s, ...switchDrive(s, to) }))}
      onValue={(drive, v) => setStep((s) => (drive === "volts" ? { ...s, volts: v } : { ...s, power: v }))}
      onQuick={(watts) => setStep((s) => ({ ...s, drive: "watts", power: watts }))}
      math={driveMathText(state)}
      {...(systemOpen ? { reference: { on: refView, onChange: setRefView, driveText: driveLabel(state) } } : {})}
    />
  );
  // System's level (#791): the drive as one amplifier voltage, or the 2.83 V reference.
  const sysVolts = systemOpen ? systemVoltsOf(stored) : SYSTEM_VOLTS;
  const sysLevel = {
    ref: refView,
    db: refView ? 0 : 20 * Math.log10(sysVolts / SYSTEM_VOLTS),
    text: refView ? "2.83 V reference" : driveLabel(state),
    xScale: refView ? SYSTEM_VOLTS / sysVolts : 1,
    driveText: driveLabel(state),
  };

  // Build's mounting fields (#998, #999): each way's own volume, each PR group's, and Boxes › Position.
  const mountApi: MountApi = {
    onWayVolume: (i, patch) => setBuilt(setWayVolume(inBuild(storedRef.current), i, patch), { step: true }),
    onPrMount: (k, patch, way = 0) => setBuilt((s) => (way ? setWayVolume(s, way, setPrMount(viewOf(s, way).volume, k, patch)) : { ...s, volume: setPrMount(s.volume, k, patch) }), { step: true }),
    onVent: (patch, way = 0, gesture) => {
      setBuilt((s0) => {
        const c = canonical(s0);
        const view = viewOf(c, way);
        const d = way ? speakerDesign(view, c.speaker.ways[way]?.inSpeaker) : linkedDesign(c);
        if (!d) return s0;
        const next = withVent(d, patch.g, patch.vent, patch.clearTyped);
        return canonical({ ...view, designs: view.designs.map((x) => (x.id === d.id ? next : x)) });
      }, gesture ? { [gesture]: true } : { step: true });
    },
    onPosition: (patch, way = 0) => {
      if (way) {
        setBuilt((s0) => {
          const c = canonical(s0);
          const view = viewOf(c, way);
          const d = speakerDesign(view, c.speaker.ways[way]?.inSpeaker);
          if (d?.kind !== "pr") return s0;
          const next = { ...d, ...patch };
          return canonical({ ...view, designs: view.designs.map((x) => (x.id === d.id ? next : x)) });
        }, { step: true });
        return;
      }
      const d = linkedDesign(canonical(inBuild(storedRef.current)));
      if (d?.kind === "pr") updateDesign({ ...d, ...patch });
    },
  };
  // Build › Views: the front and the side section as drawings (shown side by side once the card is wide, else one at a time).
  const canMove = !bandpassFront && (built.kind === "box" || built.kind === "ob" || built.kind === "ib");
  // A Box-shaped cabinet whose box has a port or PRs: they're placed and dragged in Views too (#1065).
  const ventDesign = linkedDesign(canonical(bStored));
  const boxHere = built.kind === "box" && bState.volume.shape === "box" && !bandpassFront;
  const moveHoles = boxHere && (ventDesign?.kind === "vented" || ventDesign?.kind === "pr");
  // The Back face too when only a higher way has a port or PRs (#1793); those aren't dragged.
  const hasHoles = moveHoles || (boxHere && holePlacesOf(bStored).some((h) => h.way !== 0));
  // Back goes once nothing is cut in a wall any more (the last port or PR removed): the front is shown, and marked (#1874).
  const view = shownView === "back" && !hasHoles ? "front" : shownView;
  const frontView: ReactNode = bandpassFront ? (
    <>
      <BandpassFront bp={bandpassFront} />
      <p className="hint">The driver is inside, on the divider (see Side). Dashed: the divider behind the front.</p>
    </>
  ) : built.kind === "line" ? (
    <>
      <TlFront project={bStored} line={built.line} pick={buildPick} onPick={setBuildPick} />
      <p className="hint">The folded line's front: the woofer where the line puts it{ways > 1 ? ", the other ways where Layout puts them" : ""}.</p>
    </>
  ) : built.kind === "ob" ? (
    <>
      <ObFront
        project={bStored}
        ob={built.ob}
        pick={buildPick}
        editing={moveDrivers}
        onPick={setBuildPick}
        onMove={(i, at, gesture) =>
          i === 0
            ? setState((v) => ({ ...v, designs: v.designs.map((d) => (d.id === built.ob.id && d.kind === "ob" ? { ...d, x_cm: at.x_cm, y_cm: Math.round((d.h_cm - at.y_cm) * 2) / 2 } : d)) }), { [gesture]: true })
            : setBuilt(setWayXo(inBuild(storedRef.current), i, at), { [gesture]: true })
        }
      />
      <p className="hint">{moveDrivers ? "Drag a driver to move it: the open baffle's own position follows (the simulation uses it)." : "Tap a driver to pick it. Turn on Move drivers to drag one."}</p>
    </>
  ) : built.kind === "ib" ? (
    <>
      <IbFront project={bStored} pick={buildPick} editing={moveDrivers} onPick={setBuildPick} onMove={(i, at, gesture) => setBuilt(setWayXo(inBuild(storedRef.current), i, at), { [gesture]: true })} />
      <p className="hint">The mounting board in the wall (hatched). {moveDrivers ? "Drag a driver to move it." : "Turn on Move drivers to drag one."}</p>
    </>
  ) : (
    <>
      <BuildFront project={bStored} pick={buildPick} editing={moveDrivers} onPick={setBuildPick} onWay={(i, patch, gesture) => setBuilt((s) => setWayXo(s, i, patch), gesture ? { [gesture]: true } : { step: true })} onVent={mountApi.onVent} />
      {bState.volume.shape === "box" ? <FrontPlaces project={bStored} holes={hasHoles || holePlacesOf(bStored).length ? <HolePlaces project={bStored} /> : undefined} /> : <p className="hint">{moveDrivers ? "Drag a driver to move it." : "Tap a driver to pick it."} Dashed: chambers and the divider behind the front.</p>}
    </>
  );
  // The back panel as seen from behind (#1065): a box's port or PRs on it, dragged there.
  const backView: ReactNode = (
    <>
      <BuildBack project={bStored} editing={moveDrivers} onVent={mountApi.onVent} />
      <FrontPlaces project={bStored} holes={<HolePlaces project={bStored} />} />
    </>
  );
  const sideView: ReactNode =
    built.kind === "line" ? (
      <>
        <TlSide project={bStored} line={built.line} />
        <p className="hint">Front on the left. The line runs from its closed end, past the driver, to the {built.line.end === "port" ? "port" : "mouth"}. Dashed: the driver.</p>
      </>
    ) : built.kind === "ob" ? (
      <>
        <ObSide project={bStored} ob={built.ob} />
        <p className="hint">Front on the left. {built.ob.frame === "h" ? "The board sits mid-way in the frame, open front and back." : built.ob.frame === "u" ? "The board at the front, the frame open at the back." : "A flat board, open behind."} Dashed: estimated driver sizes.</p>
      </>
    ) : built.kind === "ib" ? (
      <>
        <IbSide project={bStored} ib={built.ib} />
        <p className="hint">Front on the left. The board fills a hole in the wall, sealed all round. Dashed: estimated driver sizes.</p>
      </>
    ) : (
      <>
        <SideSection project={bStored} editing={moveDrivers} onVent={mountApi.onVent} />
        {bState.volume.shape !== "box" && <p className="hint">{sideCaption(bStored)}</p>}
        <SideDrivers project={bStored} />
      </>
    );

  return (
    <NotifyContext.Provider value={notify}>
    <ChecksContext.Provider value={checksApi}>
    <UnitsContext.Provider value={state.settings.units}>
    <SubmitPrContext.Provider value={SUBMIT_ENDPOINT ? (name, params) => openSubmit(prSubmitFields(name, params, dbLookup(db).brands), `${REPO}/issues/new?template=new-passive-radiator.yml`) : null}>
    <div className={`layout phone-${phoneView}`} data-switching={selNow !== sel || undefined}>
      <header className="top" data-ph-capture-attribute-ui_area="header">
        {/* The logo and name open the launcher, as a brand does on most sites (people tapped them). */}
        <div
          className="title"
          data-ph-capture-attribute-ui_part="logo"
          onClick={(e) => {
            if (!(e.target as Element).closest(".offline-badge")) openLauncher("logo");
          }}
        >
          <Logo />
          <div>
            <h1>
              {/* A link, as a brand is; the click (on the whole title) opens the launcher instead. */}
              <a className="brand" href="./" title="Start a new project" onClick={(e) => e.preventDefault()}>
                Speaker Box Genius
              </a>
            </h1>
            <PwaStatus pwa={pwa} />
          </div>
        </div>
        <div className="top-actions">
          <div className="undo-redo" role="group" aria-label="History">
            <Button variant="ghost" icon="undo" label="Undo" title="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo} />
            <Button variant="ghost" icon="redo" label="Redo" title="Redo (Ctrl+Shift+Z)" onClick={redo} disabled={!canRedo} />
          </div>
          {/* Always one tap away: start a new project (the launcher; a new tab once this one is in use).
              Here in the page as it is drawn (styles.css orders it after Undo / Redo), so Tab meets it there (T-006). */}
          <Button className="new-btn" icon="plus" onClick={launchAssistant} title="Start a new project" aria-label="New project">
            <span className="new-label">New</span>
          </Button>
          <ShareButton
            state={state}
            designs={designs}
            shareUrl={shareUrl}
            notify={(m) => notify(m)}
            onExport={() => setExportFor("")}
            open={shareOpen}
            ready={ways > 1 ? sel === SYSTEM && system !== null && (!dirFields.busy || shareWaited) : sel >= 0}
            speaker={ways > 1 && system ? { result: system, excursion, xScale: sysLevel.xScale } : null}
            linkShift={linkShift}
            setOpen={setShareOpen}
          />
          <AppMenu
            install={pwa.install}
            showTips={welcome.showTips}
            onAssistant={launchAssistant}
            reportUrl={() => reportUrl(shareUrl())}
            onExport={() => setExportFor("")}
            onImport={() => setOpenWin(true)}
            onShare={() => setShareOpen(true)}
            online={pwa.online}
          />
          <OpenWindow
            open={openWin}
            onClose={() => {
              setOpenWin(false);
              setPendingFile(null);
              setOpenError(null);
            }}
            onOpen={(s, name, draft) => {
              setOpenWin(false);
              openProject(s, { draft });
              notify(`Opened “${name}”.`);
            }}
            onFile={(f) => void importFile(f)}
            pending={pendingFile}
            onUse={(f, u) => void applyImport(f, u)}
            error={openError}
            setError={setOpenError}
            baffle={!onlyOpenBaffles(state)}
          />
          <XsimImportSheet
            pending={xsim}
            onClose={() => setXsim(null)}
            onChooseAnother={() => {
              setXsim(null);
              setOpenWin(true);
            }}
            onOpen={(s, texts) => {
              const name = xsim?.fileName ?? "the XSim design";
              setXsim(null);
              track("import_done", { kind: "xsim" });
              // An XSim design is compared at 2.83 V, as XSim draws it (#791).
              setRefView(true);
              void putFiles(texts).then(() => {
                openProject(s);
                // The crossover is what came in: show the whole speaker.
                setSel(SYSTEM);
                notify(`Opened ${name} from XSim.`);
              });
            }}
          />
          {dropping && (
            <div className="drop-overlay" aria-hidden="true">
              Drop to open
            </div>
          )}
          <KeepClosedOnError>
          <Suspense fallback={null}>
          <ExportWindow
            open={exportFor !== null}
            format={exportFor || undefined}
            onClose={() => setExportFor(null)}
            state={state}
            designs={designs}
            shareUrl={shareUrl}
            notify={(m) => notify(m)}
            onPick={(_, f) => {
              setExportFor(null);
              void openFrdWith(f);
            }}
            onApp={(id) => setBuildExport((b) => ({ what: id as BuildExportId, n: (b?.n ?? 0) + 1 }))}
          />
          </Suspense>
          </KeepClosedOnError>
          {buildExport && !buildOpen && (
            // Build isn't open: its cut list (and workshop pack) mounted hidden, to run the export there.
            <div hidden>
              <KeepClosedOnError onError={() => setBuildExport(null)}>
              <Suspense fallback={null}>
                <BuildSheet state={wayIdx === 0 ? state : buildState} designs={wayIdx === 0 ? designs : (exportDesigns ?? [])} driverName={(wayIdx === 0 ? state : buildState).driverName} driverSd_cm2={buildSd} onChange={() => {}} pack={() => packRef.current?.querySelector<HTMLElement>(".workshop-pack") ?? null} what={buildWhat} run={buildExport} onRan={() => setBuildExport(null)} />
                <div className="pack-offscreen" ref={packRef} aria-hidden="true">
                  <WorkshopPack project={stored} result={packSim} />
                </div>
              </Suspense>
              </KeepClosedOnError>
            </div>
          )}
          <BaffleFrdSheet
            open={frdOpen}
            onClose={() => setFrdOpen(false)}
            state={state}
            sd_cm2={finderCtx.driver?.sd_cm2}
            onBaffle={({ x_cm, y_cm, ...patch }) => {
              // The driver's place is the way's place on the front (Build → Front); the rest is the speaker's baffle.
              if (x_cm !== undefined || y_cm !== undefined) setStored(setWayXo(storedRef.current, wayIdx, { ...(x_cm !== undefined ? { x_cm } : {}), ...(y_cm !== undefined ? { y_cm } : {}) }));
              if (Object.keys(patch).length) setState((s) => ({ ...s, baffle: { ...s.baffle, ...patch } }));
            }}
            file={frdFile}
            setFile={setFrdFile}
            error={frdError}
            setError={setFrdError}
          />
        </div>
      </header>

      {!phoneBar && (
        <SpeakerBar
          project={stored}
          sel={selNow}
          onSelect={(i) => {
            if (i !== selNow) startAtTop(i);
            setSel(i);
          }}
          onAdd={() => openAddWay("tweeter")}
          canAdd={canAddWay}
          system
          extra={<ChecksBadge />}
        />
      )}
      {sourceReq && canonical(stored).speaker.ways[sourceReq.way] && (
        <KeepClosedOnError onError={() => setSourceReq(null)}>
        <Suspense fallback={null}>
        <WaySourceSheet
          open
          onClose={() => setSourceReq(null)}
          trace={sourceReq.trace}
          way={canonical(stored).speaker.ways[sourceReq.way]!}
          name={wayName(stored, sourceReq.way)}
          view={viewOf(stored, sourceReq.way)}
          files={canonical(stored).speaker.files ?? {}}
          onUse={(source, added) => {
            applySource(sourceReq.way, source, added);
            setSourceReq(null);
          }}
          onUseCurves={(() => {
            const id = viewOf(stored, sourceReq.way).driverOrigin;
            const k = sourceReq.way;
            return id && curvesNotes.has(id) && !usesDbCurves(stored, canonical(stored).speaker.ways[k]!.source) ? () => giveCurves(k, id, true) : undefined;
          })()}
        />
        </Suspense>
        </KeepClosedOnError>
      )}
      <AddWaySheet
        open={addingWay !== null}
        first={starting}
        onTypeTs={startTyping}
        onClose={() => {
          setAddingWay(null);
          setStarting(false);
        }}
        role={addingWay ?? "tweeter"}
        project={stored}
        firstName={stored.driverName.trim() || wayName(stored, 0).toLowerCase()}
        rows={addRows}
        onAdd={starting ? startFrom : addWayFrom}
      />
      {/* On a phone with a panel open the charts' <main> is hidden: the panel is the page's main landmark then (#1624). */}
      <div className="panel" ref={panelRef} role={narrow && phoneView === "panel" ? "main" : "complementary"}>
        {!narrow && journeyLine}
        {packedOnly.length > 0 && (
          <Notice tone="warn">
            {packedOnly.length === 1 ? "One file in this speaker is" : `${packedOnly.length} files in this speaker are`} the link's packed {packedOnly.length === 1 ? "copy" : "copies"} (smoothed to 1/96 octave): this browser hasn't got the original{packedOnly.length === 1 ? "" : "s"}. Load {packedOnly.length === 1 ? "it" : "them"} again, or open the project file, for full resolution.
          </Notice>
        )}
        {system && <TabRow tabs={SYSTEM_TABS} selected={systemTab} onSelect={setSystemTab} ariaLabel="System" className="system-tabs desktop-tabs" />}
        {buildOpen ? (
          <div className="tab-panel" role="region" aria-label="Build" id="panel-build" data-ph-capture-attribute-ui_area="panel_build">
            <>
              <div className="bd-list">
                {built.kind !== "box" && (
                  <>
                    <KitCard title="Box">
                      {builtForRows}
                      {/* A pair (#1151): as the box card's row; the board cut lists below count for both. */}
                      <SpeakersRow speakers={{ value: buildQty(stored), onChange: (n) => setStored((s) => ({ ...s, build: { speakers: n } }), { step: true }) }} />
                    </KitCard>
                    {built.kind === "line" && <TlCard project={bStored} line={built.line} onLine={updateDesign} mount={mountApi} />}
                    {built.kind === "ob" && <ObCard ob={built.ob} onOb={updateDesign} project={bStored} mount={mountApi} />}
                    {built.kind === "ib" && (
                      <IbCard
                        project={bStored}
                        onBaffle={(patch) => setBuilt((s) => ({ ...s, baffle: { ...s.baffle, ...patch } }), { step: true })}
                        onWall={(mm) => set("volume", { ...state.volume, wall_mm: mm })}
                        mount={mountApi}
                      />
                    )}
                  </>
                )}
                {built.kind === "box" && (
                  <WaysCard
                    project={bStored}
                    open={openWay}
                    onOpen={setOpenWay}
                    places={bState.volume.shape === "box"}
                    api={{
                      onWay: (i, patch) => setBuilt(setWayXo(inBuild(storedRef.current), i, patch), { step: true }),
                      onVb: (i, vb) => setBuilt(setSpeakerVb(inBuild(storedRef.current), i, vb), { step: true }),
                      onBuiltAs: (i, as) => setBuilt(setBuiltAs(inBuild(storedRef.current), i, as), { step: true }),
                      onOpenBox: (i) => {
                        setSel(i);
                        choosePanel("boxes");
                      },
                      mount: mountApi,
                    }}
                  />
                )}
                {built.kind === "box" && <VolumePanel
                  key={`build:${bState.volume.link}`}
                  state={bState}
                  onChange={(v) => set("volume", v)}
                  edge={bState.volume.shape === "box" ? { on: canonical(bStored).baffle.on, onChange: (on) => setStored((s) => ({ ...s, baffle: { ...s.baffle, on } }), { step: true }) } : undefined}
                  speakers={{ value: buildQty(stored), onChange: (n) => setStored((s) => ({ ...s, build: { speakers: n } }), { step: true }) }}
                  chambers={cabinetPlan(bStored) ? undefined : hostedChambers}
                  onChamberShape={(way, shape) => {
                    const r = setChamber(inBuild(storedRef.current), way, 0, shape);
                    if (typeof r === "string") notify(r);
                    else setBuilt(r, { step: true });
                  }}
                  onChamberVb={(way, vb) => setBuilt(setSpeakerVb(inBuild(storedRef.current), way, vb), { step: true })}
                  onOpenWay={(way) => setSel(way)}
                  speaker={{
                    boxField: builtForRows,
                    way: wayName(bStored, 0).toLowerCase(),
                    one: ways < 2,
                    onSize: (patch) => {
                      const before = inBuild(storedRef.current);
                      // One cabinet for every way: the size as typed, the worked-out side follows (cabinetStep).
                      if (cabinetPlan(before)) {
                        setBuilt({ ...before, volume: { ...before.volume, ...patch } }, { step: true });
                        return;
                      }
                      const r = resizeCabinet(before, patch, extraMode);
                      lastResize.current = { before, patch, after: r.state };
                      setBuilt(r.state, { step: true });
                      setBuildNote(r.note ? { text: r.note, for: r.state } : null);
                    },
                    mode: extraMode,
                    onMode: (m) => {
                      setExtraMode(m);
                      const r = changeExtraMode(inBuild(storedRef.current), lastResize.current, m);
                      lastResize.current = r.last;
                      setBuilt(r.state, { step: true });
                      setBuildNote(r.note ? { text: r.note, for: r.state } : null);
                    },
                    note: buildNote && buildNote.for === stored ? buildNote.text : null,
                    below_cm: belowCm(bStored),
                    onBelow: (cm) => setBuilt(setBelow(inBuild(storedRef.current), cm), { step: true }),
                    plan: cabinetPlan(bStored),
                    onSolve: (x) => {
                      track("build_option", { option: `solve_${x}` });
                      setBuilt(setSolve(inBuild(storedRef.current), x), { step: true });
                    },
                  }}
                />}
              </div>
            </>
          </div>
        ) : system && systemTab === "settings" ? (
          <div className="system-panel" id="panel-settings" data-ph-capture-attribute-ui_area="panel_settings">
            <ViewFallback>
            <Suspense fallback={null}>
              <SettingsPanel
                note={ways > 1 ? "One set of settings for the whole speaker. Lines that differ per way (like the hot coil) are listed per way." : undefined}
                state={state}
                onChange={(v) => set("settings", v)}
                onReset={resetSettings}
                winisdWatts={winisdWatts}
                ampLoad={speakerLoad}
                heated={ways === 1 ? (designs.find((d) => !d.compare && d.coil)?.coil ?? null) : null}
                hasThermal={allWays(stored).some((v) => v.pe_w > 0 || v.rth_k_w > 0)}
                perWay={allWays(stored).map((v, k) => ({
                  name: wayName(stored, k),
                  badge: <WayBadge role={canonical(stored).speaker.ways[k]!.role} />,
                  re: v.ts.re !== undefined && v.ts.re !== null ? v.ts.re * dvcFactors(v).re : undefined,
                }))}
              />
            </Suspense>
            </ViewFallback>
          </div>
        ) : system && systemTab === "parts" ? (
          <PartsTab
            project={stored}
            result={system}
            onWay={(i, patch) => setStored(setWayXo(storedRef.current, i, patch), { step: true })}
            onWays={(patches) => setStored(setWaysXo(storedRef.current, patches), { step: true })}
            onAmp={(w) => setStored(setCrossover(storedRef.current, { ampW: w }), { step: true })}
            onSnap={(snap) => {
              track("setting_changed", { key: "snap_values", series: snap ?? "off" });
              setStored(setCrossover(storedRef.current, { snap }), { step: true });
            }}
          />
        ) : system ? (
          <div className="system-panel" id="panel-system">
          <>
          <InputCard>
            <HighPassSection value={hp} onChange={(v) => set("highPass", v)} />
            {/* A subwoofer-only speaker: the receiver's or plate amplifier's low-pass (#1111). */}
            {subOnly(stored) && (
              <HighPassSection
                low
                value={state.lowPass}
                onChange={(v) => {
                  if (v.on && !state.lowPass.on) track("setting_changed", { key: "low_pass" });
                  set("lowPass", v);
                }}
              />
            )}
            <EqSection
              state={state}
              designs={designs}
              onChange={(eq) => set("eq", eq)}
              onClear={() => {
                setStep((s) => ({ ...s, eq: [] }));
                notify("EQ cleared.");
              }}
            />
            {/* The high-pass and EQ above as DSP filters: the lowest way's box in the speaker (EQ aimed at it, and at every design). */}
            <DspExportPanel section state={state} notify={notify} designId={speakerDesign(state, canonical(stored).speaker.ways[0]?.inSpeaker)?.id ?? ""} />
          </InputCard>
          </>
          {/* Listening waits for Crossover's code: arriving above it, Crossover pushed it off the screen (#490). */}
          <Suspense fallback={null}>
          <ViewFallback>
          <SystemPanel
            project={stored}
            result={system}
            onWay={(i, patch) => setStored(setWayXo(storedRef.current, i, patch), { step: true })}
            onWays={(patches, toast, keep, crossover) => {
              const was = storedRef.current;
              const next = setWaysXo(crossover ? setCrossover(was, crossover) : was, patches);
              const kept = keep ? keepBefore(was, next) : next;
              setStored(kept, { step: true });
              // Kept: Response and Impedance compare with it (#587).
              if (kept !== next) setComparedWith(BEFORE);
              if (toast) notify(kept === next ? toast : `${toast} ${KEPT_LINE}`, { label: "Undo", run: undo });
            }}
            onVariants={(change, toast) => {
              setStored(change(storedRef.current), { step: true });
              if (toast) notify(toast, { label: "Undo", run: undo });
            }}
            onCrossover={(patch, ways) => setStored(ways ? setWaysXo(setCrossover(storedRef.current, patch), ways) : setCrossover(storedRef.current, patch), { step: true })}
            silent={silent}
            onSilent={setSilent}
            onSource={applySource}
            onBaffleFrd={(i) => {
              setSel(i);
              setFrdOpen(true);
            }}
            onOpenWay={(i) => {
              setSel(i);
              showOnPhone("panel", "boxes");
            }}
            onRemoveWay={removeWayAtIndex}
            shelf={baffleShelf(state.eq)}
            crossAt={crossAtReq}
            onCrossAtDone={() => setCrossAtReq(null)}
            file={fileCurve}
            current={() => storedRef.current}
            simulate={(s) => simulateSpeaker(s, { file: fileCurve, silent: new Set<string>(), angles: [] })}
          />
          </ViewFallback>
          <ListeningCard
            project={stored}
            result={system}
            onListening={(patch) => setStored(setListening(storedRef.current, patch), { step: true })}
            onBaffle={(patch) => setStored((s) => ({ ...s, baffle: { ...s.baffle, ...patch } }), { step: true })}
            angles={anglesOn}
            onAngles={setAnglesOn}
            nullWay={nullWay}
            onNullWay={setNullWay}
            roomGain={<RoomGainSection value={state.roomGain} room={roomGainOf(state)} onChange={(r) => set("roomGain", r)} />}
            shelf={baffleShelf(state.eq)}
            onShelf={(freq, gain_db) => {
              setStep((st) => ({ ...st, eq: setBaffleShelf(st.eq, freq, gain_db) }));
              notify(gain_db ? `Baffle step: +${gain_db} dB low shelf at ${freq} Hz (Input → EQ).` : "Baffle step: compensation off.");
            }}
            overlayName={overlayId ? (canonical(stored).speaker.files?.[overlayId]?.name ?? null) : null}
            onOverlay={async (f) => {
              if (!f) return setStored(setCrossover(storedRef.current, { systemOverlay: undefined }), { step: true });
              const text = await f.text();
              let curve: Curve;
              try {
                curve = parseCurve(text, "spl", 10, { phase: true });
              } catch (e) {
                return notify(`${f.name}: ${(e as Error).message}.`);
              }
              const id = await fileId(text);
              await putFiles({ [id]: text });
              const r = addSpeakerFile(storedRef.current, id, { name: f.name, kind: "frd", curve });
              if (typeof r === "string") return notify(r);
              setStored(setCrossover(r, { systemOverlay: id }), { step: true });
            }}
          />
          </Suspense>
          </div>
        ) : (
        <>
        {/* A way with one panel (a tweeter with no box): its name as the title, no one-tab row. */}
        {wayPanels.length === 1 && sel >= 0 ? (
          <h2 className="panel-title" id="tab-driver">
            {wayName(stored, sel)} · Driver
          </h2>
        ) : (
          <PanelTabs value={panel} onChange={choosePanel} badges={tabBadges} items={wayPanels} className="desktop-tabs" />
        )}
        {narrow && solved.missing.length === 0 && <StatusStrip designs={designs} state={state} onJump={jumpTo} onPower={() => showOnPhone("charts")} />}
        {panel === "driver" && (
          <div className="tab-panel" role="tabpanel" id="panel-driver" aria-labelledby="tab-driver" data-ph-capture-attribute-ui_area="panel_driver">
            {/* Measuring from a .zma: at the top of the tab, so opening it always lands in the same place
                (at the end of the tab, the page often couldn't scroll far enough to reach it). */}
            {(measureOpen || measurement) && (
              <div id="measure-panel">
              <MeasurePanel
                measurement={measurement}
                onMeasurement={setMeasurement}
                onClose={() => {
                  setMeasureOpen(false);
                  setMeasurement(null);
                }}
                sd_cm2={solved.values.sd_cm2}
                onUse={(ts, coil) => {
                  track("driver_set", { source: "measured", slot: "main" });
                  setStep((s) => {
                    // Keep the driver's moving mass (or, without a cone area, its Vas) unless the measurement gives it.
                    return {
                      ...s,
                      driverName: s.driverName.endsWith("(measured)") ? s.driverName : `${s.driverName} (measured)`,
                      ts: measuredTs(s.ts, solveDriver(s).values.mms_g, ts),
                      ...coil,
                      semi: undefined,
                      fdd: undefined,
                    };
                  });
                }}
              />
              </div>
            )}
            {(() => {
              const fromDb = fromDatabase(state.driverName, driverSource);
              // "Find similar drivers": the main driver as it is now (edits included) against the
              // database (similarApp.ts); the same-box check runs in the search worker.
              const dbRow = fromDb && driverSource!.id ? db?.drivers.find((r) => r.id === driverSource!.id) : undefined;
              const likeTarget = db ? targetInput(state, dbRow) : null;
              const similarSource = likeTarget
                ? {
                    name: chosenOf(state, driverSource, db).model,
                    fullName: state.driverName.trim() || "this driver",
                    target: likeTarget,
                    boxes: similarBoxes(state),
                    check: (ids: string[], box: ReturnType<typeof similarBoxes>[number], onDelta: (id: string, delta: SimDelta | null) => void) => {
                      let stop: (() => void) | null = null;
                      let stopped = false;
                      const s = latest.current;
                      Promise.all(ids.map((id) => loadDriver(id).then((d) => ({ id, driver: candidateInput(s, d, db?.drivers.find((r) => r.id === id)) }), () => null))).then((loaded) => {
                        const candidates = loaded.filter((x) => x !== null);
                        for (const id of ids) if (!candidates.some((c) => c.id === id)) onDelta(id, null);
                        if (stopped) return;
                        stop = startSearch({ kind: "similar", ...similarJob(s, box.box, candidates) }, { step: (st) => st.kind === "similar" && onDelta(st.id, st.delta), done: () => {}, error: () => {} });
                      });
                      return () => {
                        stopped = true;
                        stop?.();
                      };
                    },
                  }
                : undefined;
              // A database driver whose values look implausible (db-tools plausibility checks).
              const flag = fromDb && driverSource!.id ? flagText(db?.drivers.find((r) => r.id === driverSource!.id)) : undefined;
              const attention = pasting
                ? "Pasting from a datasheet."
                : solved.missing.length > 0
                  ? `Still needed to simulate: ${solved.missing.map((p) => TS_PARAMS[p].label).join(", ")}.`
                  : solved.conflicts.length > 0 && !fromDb
                    ? "Some T/S values disagree."
                    : undefined;
              const load = amplifierLoad(state, solved);
              let low: { z: number; f: number; name?: string } | undefined;
              if (load)
                for (const d of mainDesigns) {
                  const z = d.result.impedanceOhm;
                  for (let i = 0; i < z.length; i++) if (z[i]! > 0 && (!low || z[i]! < low.z)) low = { z: z[i]!, f: d.result.freq[i]!, name: mainDesigns.length > 1 ? d.design.name : undefined };
                }
              const openMeasure = () => {
                setTsOpen(false);
                setMeasureOpen(true);
                showMeasurePanel();
              };
              return (
                <>
                  <DriverCard
                    state={state}
                    set={setOnDriver}
                    phone={phone}
                    inSpeaker={
                      sel >= 0 && (
                        <InSpeakerRows
                          project={stored}
                          way={wayIdx}
                          onRole={(r) => {
                            const n = setRole(storedRef.current, wayIdx, r);
                            if (typeof n === "string") notify(n);
                            else setStored(n, { step: true });
                          }}
                          // Nothing changed: no Undo on its toast (T-066).
                          onRoleRefused={(why) => setToast({ text: why, id: Date.now(), noUndo: true })}
                          onResponse={() => setSourceReq({ way: wayIdx, trace: false })}
                          onAddBox={
                            wayBoxed
                              ? undefined
                              : () => {
                                  addDesign("sealed");
                                  showOnPhone("panel", "boxes");
                                }
                          }
                        />
                      )
                    }
                    menu={similarSource && db?.drivers.length ? [{ label: "Find similar drivers", icon: <Icon name="search" />, onSelect: () => similarStart.current?.() }] : undefined}
                    specs={fromDb && driverSource!.url ? { url: driverSource!.url, title: driverSource!.via === "driver-base" ? "Datasheet: the manufacturer's specs (values via driver-base, CC BY 4.0)" : "Datasheet: the manufacturer's specs" } : undefined}
                    picker={
                  <DriverBrowser
                    rows={db?.drivers}
                    current={state.driverName.trim() || "Unnamed driver"}
                    chosen={chosenOf(state, driverSource, db)}
                    similar={similarSource}
                    similarStart={similarStart}
                    role={sel >= 0 ? canonical(stored).speaker.ways[wayIdx]?.role : undefined}
                    currentId={driverSource?.id}
                    onPick={(id, from) => {
                      // A new project starts from the start sheet (sized boxes); picked here, sizing is only offered: the boxes may be yours.
                      track("driver_set", { source: from === "similar" ? "similar" : "database", slot: "main" });
                      return loadDriver(id).then(
                        (d) => {
                          rememberDriver(d);
                          // An entry without Xmax or Pe leaves them unset (never the previous driver's): say so under the card.
                          const missing = driverExtras(d, { le: false }).assumed;
                          if (missing.length > 0) report(`Loaded “${d.name}”. Its database entry doesn't have every value.`, missing);
                          offerSizing(d.name);
                          setStep((s) => withDriver(s, d));
                        },
                        () => notify("Couldn't load that driver."),
                      );
                    }}
                  />
                    }
                    notes={flag ? <Notice tone="warn">{flag}</Notice> : undefined}
                    modified={
                      mainChange && mainChange.changed.length > 0
                        ? {
                            text: changedText(mainChange.changed),
                            onReset: () => {
                              setStep((s) => resetDriver(s, mainChange.driver));
                              notify(`Reset “${mainChange.driver.name}” to the database's values.`);
                            },
                          }
                        : null
                    }
                    name={{ kind: driverSource ? nameKind(state.driverName, driverSource.name) : "own", onChange: (v) => set("driverName", v) }}
                    ts={{
                      editor: (
              <TsEditor
                entered={state.ts}
                solved={solved}
                air={airOf(state)}
                published={fromDb ? driverSource!.ts : undefined}
                onChange={(ts) => {
                  // A database driver's first hand edit renames it "… (edited)", in the same undo step.
                  const name = nameAfterTsEdit(state.driverName, driverSource, ts);
                  if (name === state.driverName) set("ts", ts);
                  else setStep((s) => ({ ...s, ts, driverName: name }));
                }}
                pasting={pasting}
                onPastingChange={setPasting}
                onPaste={(ts, x) => {
                  track("driver_set", { source: "paste", slot: "main" });
                  offerSizing("Pasted driver");
                  // A new driver: what the datasheet didn't have is unset or defaulted (never the previous driver's), and listed.
                  const extras = driverExtras(x, { leEstimate: estimatedLe(ts.sd_cm2, ts.re) });
                  if (extras.assumed.length > 0) report("Pasted driver values.", extras.assumed);
                  setStep((s) => ({
                    ...s,
                    driverName: "Pasted driver",
                    driverBrand: "",
                    driverOrigin: undefined,
                    volume: { ...s.volume, driverCutout_mm: 0, driverDepth_mm: 0 },
                    ts,
                    nominal_ohms: extras.nominal_ohms,
                    le_mh: extras.le_mh,
                    l2_mh: 0,
                    r2_ohm: 0,
                    semi: undefined,
                    fdd: undefined,
                    xmax_mm: extras.xmax_mm,
                    pe_w: extras.pe_w,
                    rth_k_w: 0,
                    tmax_C: 200,
                  }));
                }}
              />
                      ),
                      // Open by itself on wider screens only when something needs a look (a value missing, a conflict, pasting); your choice wins (#1345 item 17).
                      open: tsOpen ?? (!phone && !!attention),
                      onOpenChange: (o) => {
                        setTsOpen(o);
                        if (!o) setPasting(false);
                      },
                      attention,
                      fill: [
                        {
                          label: pasting ? "Cancel paste" : "Paste from datasheet…",
                          onSelect: () => {
                            setPasting(!pasting);
                            setTsOpen(true);
                          },
                        },
                        { label: "Measure from an impedance sweep (.zma)…", icon: <Sparkle />, onSelect: openMeasure },
                        { label: "WinISD or OpenISD file…", onSelect: () => wdrInput.current?.open() },
                      ],
                      submitUrl: submitDriverUrl(state),
                      onSubmit: SUBMIT_ENDPOINT ? () => openSubmit(submitFields(state), submitDriverUrl(state)) : undefined,
                      onClear: () => {
                        setStep((s) => ({ ...s, ts: {} }));
                        notify("Cleared the T/S values.");
                      },
                    }}
                    sections={{
                      open: openSections,
                      onToggle: (key, o) =>
                        setOpenSections((cur) => {
                          const next = new Set(cur);
                          if (o) next.add(key);
                          else next.delete(key);
                          return next;
                        }),
                    }}
                    compare={{
                      picker: (
                  <DriverBrowser
                    rows={db?.drivers}
                    button="Pick a driver to compare…"
                    noCount
                    current={state.compare?.driverName}
                    title="Compare with another driver"
                    onPick={(id) =>
                      loadDriver(id).then(
                        (d) => {
                          track("driver_set", { source: "database", slot: "compare" });
                          rememberDriver(d);
                          const { compare, borrowed } = compareWith(latest.current, d);
                          // A new comparison driver keeps the count the last one was given.
                          setStep((s) => ({ ...s, compare: { ...compare, ...(s.compare?.drivers !== undefined ? { drivers: s.compare.drivers, wiring: s.compare.wiring } : {}) } }));
                          notify(compareMessage(d.name, borrowed, flagText(db?.drivers.find((r) => r.id === id))));
                        },
                        () => notify("Couldn't load that driver."),
                      )
                    }
                  />
                      ),
                      onSwap: () => {
                        setStep((s) => swapCompare(s));
                        notify(`${state.compare!.driverName} is now the main driver; ${state.driverName} is the comparison.`);
                      },
                      onStop: () => setStep((s) => ({ ...s, compare: null })),
                      modified:
                        compareChange && compareChange.changed.length > 0
                          ? {
                              text: changedText(compareChange.changed),
                              onReset: () => {
                                setStep((s) => (s.compare ? { ...s, compare: resetDriver(s.compare, compareChange.driver, true) } : s));
                                notify(`Reset “${compareChange.driver.name}” to the database's values.`);
                              },
                            }
                          : null,
                    }}
                    amp={load ? { ...load, low } : null}
                    dvcNote={
                      state.dvc.on && solved.missing.length === 0
                        ? `As wired: Re ${(solved.values.re! * dvcFactors(state).re).toFixed(2)} Ω, Qes ${(solved.values.qes! * dvcFactors(state).qes).toFixed(3)}. Wiring only changes the impedance (and how much the cable resistance matters); the response at a given power stays the same.`
                        : undefined
                    }
                  />
                  <FilePicker openRef={wdrInput} accept=".wdr,.wpr,.owpr,.owdr,.txt,.json" onFile={importWdr} />
                  {importReport && <ImportNotice report={importReport} onClose={() => setImportReport(null)} />}
                </>
              );
            })()}

          </div>
        )}
        {panel === "boxes" && (
          <div className="tab-panel" role="tabpanel" id="panel-boxes" aria-labelledby="tab-boxes" data-ph-capture-attribute-ui_area="panel_boxes">
            {(() => {
              // + Box, Size all, and one button that folds or opens every box.
              const shown = state.designs.filter((d) => d.on).map((d) => d.id);
              const allFolded = shown.length > 0 && shown.every((id) => folds.isFolded(id));
              return (
                <div className="bx-top">
                  <AddBoxMenu designs={state.designs} max={MAX_DESIGNS} onAdd={addDesign} />
                  <span className="bx-size" data-help-title="Size all" data-help={SIZE_ALL_HELP}>
                    <Menu
                      label="Size all"
                      lead={<Sparkle />}
                      variant="ghost"
                      pinned
                      disabled={solved.missing.length > 0}
                      items={[
                        ...SIZE_GOALS.map((g) => ({ label: g.label, description: g.description, onSelect: () => void sizeBoxes(g.key) })),
                        {
                          label: "To a tuning…",
                          description: TO_A_TUNING,
                          onSelect: () => {
                            const fbs = state.designs.filter((d) => d.on && (d.kind === "vented" || d.kind === "pr")).map((d) => ("targetFb" in d && typeof d.targetFb === "number" ? d.targetFb : 0)).filter((f) => f > 0);
                            setTuneAll(fbs.length ? Math.round(Math.min(...fbs)) : 22);
                          },
                        },
                      ]}
                    />
                  </span>
                  {state.designs.length > 1 && (
                    <Button
                      variant="ghost"
                      className="bx-foldall"
                      icon={allFolded ? "openAll" : "foldAll"}
                      label={allFolded ? "Open all boxes" : "Fold all boxes"}
                      title={allFolded ? "Open all" : "Fold all"}
                      onClick={() => folds.foldAll(shown, !allFolded)}
                    />
                  )}
                </div>
              );
            })()}
            {/* At the limit, + Box greys out: say why in a line, not only in its tooltip (#1253 item 7). */}
            {state.designs.length >= MAX_DESIGNS && <Hint>{MAX_DESIGNS} boxes is the most</Hint>}
            {tuneAll !== null && (
              <div className="bx-tune-all">
                <Num label="Tune every ported and PR box to" unit="Hz" value={tuneAll} min={5} commit="done" onChange={setTuneAll} />
                <span className="bx-tune-all-actions">
                  <Button
                    size="sm"
                    onClick={() => {
                      void sizeBoxes({ fb: tuneAll });
                      setTuneAll(null);
                    }}
                  >
                    Size to {tuneAll} Hz
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setTuneAll(null)}>
                    Cancel
                  </Button>
                </span>
              </div>
            )}
            {staleSizing && (
              <div className="ui-notice bx-report bx-stale" data-tone="warn" role="status">
                <span>
                  Boxes are still sized for {staleSizing}.
                </span>
                <Button size="sm" disabled={solved.missing.length > 0} onClick={() => void sizeBoxes()}>
                  Size all
                </Button>
              </div>
            )}
            {sizeReport && sizeReport.way === wayIdx && sizeReport.boxes === boxesKey(state.designs) && (
              <div className="size-report ui-notice bx-report" data-tone="info">
                {sizeReport.changed.length > 0 && (
                  <ul>
                    {sizeReport.changed.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                )}
                {sizeReport.skipped.length > 0 && (
                  <ul className="muted">
                    {sizeReport.skipped.map((c) => (
                      <li key={c}>Left as is: {c}</li>
                    ))}
                  </ul>
                )}
                <Button variant="ghost" size="sm" onClick={() => setSizeReport(null)}>
                  Hide
                </Button>
              </div>
            )}
            <div className="bx-list">
            {state.designs.map((d) => (
              <DesignCard
                key={d.id}
                speaker={
                  sel !== SYSTEM && !canonical(stored).speaker.ways[sel]?.sharesBoxWith && state.designs.filter((x) => x.on).length > 1
                    ? {
                        inSpeaker: speakerDesign(state, canonical(stored).speaker.ways[sel]?.inSpeaker)?.id === d.id,
                        onUse: () => {
                          setStored(setWayXo(storedRef.current, sel, { inSpeaker: d.id }), { step: true });
                          track("box_in_speaker", { from: "way" });
                        },
                      }
                    : undefined
                }
                folded={folds.isFolded(d.id)}
                onFold={(on) => folds.fold(d.id, on)}
                glance={(() => {
                  const r = designs.find((x) => x.design.id === d.id)?.result;
                  if (!r) return undefined;
                  return {
                    vb_l: shownVbOf(state, d),
                    fb: r.summary.fb,
                    fc: r.summary.fc,
                    qtc: r.summary.qtc,
                    f3: r.summary.f3,
                    over: limitsOf(r, state.xmax_mm, state.highPass.on, portLimitOf(state), airLimitOf(state)).over.length,
                    ob: r.summary.ob,
                  };
                })()}
                design={d}
                color={colorOf(state, d.id)}
                vb_l={vbOf(state, d)}
                built_l={builtVbOf(state, d)}
                linked={state.volume.link === d.id}
                backDepth_cm={backDepthOf(d, state.volume)}
                preview={(x) => presetPreview(state, solved, x)}
                onSizeBandpass={d.kind === "bandpass" ? () => sizeOneBandpass(d) : undefined}
                pickPort={d.kind === "vented" ? (x, vb, fb) => bestVentedPort(state, x, vb, fb) : undefined}
                lineFb={d.kind === "line" ? (designs.find((x) => x.design.id === d.id)?.result.summary.fb ?? null) : undefined}
                onDipoleEq={
                  d.kind === "ob"
                    ? () => {
                        const r = dipoleEq(state, solved, d.id);
                        if (!r) return notify("Dipole EQ needs the driver's T/S values and a board the driver fits on.");
                        setStep((s) => ({ ...s, eq: r.eq }));
                        notify(r.note);
                      }
                    : undefined
                }
                driverDisp_l={state.volume.driverDisp_l * state.drivers * (state.isobaric ? 2 : 1)}
                driverCutout_mm={state.volume.driverCutout_mm}
                wall_mm={state.volume.wall_mm}
                canDelete={state.designs.length > 1}
                db={db}
                air={airOf(state)}
                ec={endCorrectionOf(state)}
                align={finderCtx.align}
                drivers={state.drivers}
                portCtx={{ ...portContext(state, designs, d.id, wayIdx === 0 ? canonical(stored).speaker.ways[0]?.inSpeaker : undefined), openBuild: () => setSel(BUILD) }}
                losses={state.settings.losses}
                onDimensions={() => openDimensions(d)}
                finder={finderCtx}
                onFound={(d, patch, summary, physical) => {
                  // One undo step: the design, and the PR's displacement and cutout for the volume calculator and build sheet.
                  setStep((s) => ({
                    ...s,
                    designs: s.designs.map((x) => (x.id === d.id ? ({ ...x, ...patch } as DesignState) : x)),
                    volume: physical ? setPrMount({ ...s.volume, ...(physical.displacement_l !== undefined ? { prDisp_l: physical.displacement_l } : {}) }, 0, { cutout_mm: physical.cutout_mm ?? 0 }) : s.volume,
                  }));
                  notify(`“${d.name}” now uses ${summary}.`);
                }}
                onUnlink={() => {
                  const vb = roundVb_l(builtVbOf(state, d));
                  setStep((s) => ({
                    ...s,
                    designs: s.designs.map((x) => (x.id === d.id ? { ...x, vb_l: vb } : x)),
                    volume: { ...s.volume, link: "none" },
                  }));
                }}
                fit={{
                  state,
                  onMeasured: (measured) => setStep((s) => ({ ...s, measured })),
                  onShowImpedance: () => showChart("impedance", [d.id]),
                  onUndo: undo,
                  published: fromDatabase(state.driverName, driverSource) ? driverSource!.ts : undefined,
                }}
                onChange={updateDesign}
                onDuplicate={() => duplicateDesign(d)}
                onDelete={() => deleteDesign(d)}
                onImportDriver={(x) => {
                  // A Hornresp record's driver: never the previous driver's Xmax, Pe or Znom (listed under the driver card).
                  const extras = driverExtras({ le_mh: x.le_mh, xmax_mm: x.xmax_mm, pe_w: x.pe_w }, { le: false });
                  if (extras.assumed.length > 0) report(`Driver taken from the Hornresp record (${x.name}).`, extras.assumed);
                  setStep((s) => ({
                    ...s,
                    driverName: x.name,
                    driverBrand: "",
                    driverOrigin: undefined,
                    ts: x.ts,
                    le_mh: x.le_mh,
                    l2_mh: 0,
                    r2_ohm: 0,
                    semi: x.semi,
                    fdd: x.fdd,
                    xmax_mm: extras.xmax_mm,
                    pe_w: extras.pe_w,
                    rth_k_w: 0,
                    tmax_C: 200,
                    nominal_ohms: extras.nominal_ohms,
                    ...(x.drivers ? { drivers: x.drivers.count, wiring: x.drivers.wiring } : {}),
                    dvc: { ...s.dvc, on: false },
                  }));
                }}
                onPrPhysical={(x) =>
                  setState((s) => ({
                    ...s,
                    volume: setPrMount({ ...s.volume, ...(x.displacement_l !== undefined ? { prDisp_l: x.displacement_l } : {}) }, 0, { cutout_mm: x.cutout_mm ?? 0 }),
                  }))
                }
              />
            ))}
            </div>
          </div>
        )}
        </>
        )}
      </div>

      <main className="charts">
        {buildOpen ? (
          <div className="build-main">
            {(!narrow || buildScreen === "views") && (
              <div className="build-views">
                {/* Front | Side side by side at one scale once the card is wide enough (2D | 3D); narrower, one view at a time. */}
                <KitCard
                  title="Views"
                  help={[
                    { label: "Front", text: "Tap a driver to pick it (its row opens under Ways); turn on Move drivers to drag one. Dashed: each way's box and the dividers behind the front; passive radiators on the back are dashed too." },
                    { label: "Side section", text: "Front on the left. Each way's box at its own depth, the dividers at their heights, the port in its own space; the gap line is the room behind a driver to its own back wall." },
                    { label: "3D", text: "Drag to turn it. Ctrl or Cmd + wheel, or a pinch, zooms; a plain wheel scrolls the page." },
                  ]}
                  actions={
                    !boxFront ? undefined : viewsWide ? (
                      <Segmented
                        variant="pill"
                        label="View"
                        value={buildView === "3d" ? "3d" : "2d"}
                        options={[
                          { value: "2d", label: "2D" },
                          { value: "3d", label: "3D" },
                        ]}
                        onChange={(x) => setBuildView(x === "3d" ? "3d" : "front")}
                      />
                    ) : (
                      <Segmented
                        variant="pill"
                        label="View"
                        value={view}
                        options={[
                          { value: "front", label: "Front" },
                          { value: "side", label: "Side" },
                          ...(hasHoles ? [{ value: "back" as const, label: "Back" }] : []),
                          { value: "3d", label: "3D" },
                        ]}
                        onChange={setBuildView}
                      />
                    )
                  }
                >
                  <div ref={viewsRef} className="build-views-body">
                    {shownView !== "3d" && viewsWide ? (
                      <BuildSplit
                        face={
                          hasHoles ? (
                            <Segmented
                              label="Face"
                              value={buildFace}
                              options={[
                                { value: "front", label: "Front" },
                                { value: "back", label: "Back" },
                              ]}
                              onChange={setBuildFace}
                            />
                          ) : undefined
                        }
                        front={hasHoles && buildFace === "back" ? backView : frontView}
                        side={sideView}
                        move={canMove ? <MoveDrivers on={moveDrivers} onChange={setMoveDrivers} holes={moveHoles} /> : null}
                      />
                    ) : view === "front" ? (
                      <>
                        {canMove && <MoveDrivers on={moveDrivers} onChange={setMoveDrivers} holes={moveHoles} />}
                        {frontView}
                      </>
                    ) : view === "back" ? (
                      <>
                        {moveHoles && <MoveDrivers on={moveDrivers} onChange={setMoveDrivers} holes />}
                        {backView}
                      </>
                    ) : view === "side" ? (
                      sideView
                    ) : (
                      <Preview3D state={bState} />
                    )}
                    {moveDrivers && <MovingNote onDone={() => setMoveDrivers(false)} holes={moveHoles} />}
                    {viewWarnings.notes.length > 0 && (
                      <Notice tone="info">{viewWarnings.notes.join(" ")}</Notice>
                    )}
                    {viewWarnings.issues.map((id) => (
                      <IssueLine key={id} id={id} />
                    ))}
                  </div>
                </KitCard>
              </div>
            )}
            {/* The cut list stays mounted on a phone's Views tab (hidden): its layout warnings show in Views. */}
            <ViewFallback>
            <Suspense fallback={null}>
            {(
              <div className="build-cut" hidden={narrow && buildScreen !== "cut"}>
                {built.kind === "ib" ? <BoardCutList title={`Infinite baffle: a mounting board ${boardOf(bStored).width_cm} × ${boardOf(bStored).height_cm} cm, ${bState.volume.wall_mm} mm thick, set into the wall and sealed all round.`} cut={ibCutOf(bStored)} speakers={buildQty(stored)} /> : built.kind === "ob" ? <BoardCutList title={`Open baffle: ${(builtSizeText(bStored) ?? "").replace(/^Board/, "a flat board")}, ${Math.round(built.ob.t_cm * 10)} mm thick.`} cut={obCutOf(bStored)} speakers={buildQty(stored)} /> : <BuildSheet state={bState} designs={designs} driverName={bState.driverName} driverSd_cm2={buildSd} onChange={(v) => set("volume", v)} pack={() => packRef.current?.querySelector<HTMLElement>(".workshop-pack") ?? null} onLayout={setViewWarnings} phone={narrow} what={buildWhat} onWhat={setBuildWhat} run={buildExport ?? undefined} onRan={() => setBuildExport(null)} />}
              </div>
            )}
            <div className="pack-offscreen" ref={packRef} aria-hidden="true">
              <WorkshopPack project={bStored} result={packSim} />
            </div>
            </Suspense>
            </ViewFallback>
          </div>
        ) : system ? (
          <>
          {/* Phones: the drive bar sits under System's first chart (#1345 item 22). */}
          {!phone && driveBar}
          {phone && driveSheetEl}
          {perRowSwitch}
          <ViewFallback>
          <Suspense fallback={<SystemChartsLoading perRow={narrow ? 1 : perRow} />}>
          <SystemCharts
            perRow={narrow ? 1 : perRow}
            show={systemShow}
            phone={phone ? { drive: driveBar, tabsClass: "chart-tabs" } : undefined}
            project={stored}
            result={system}
            canZobel={(i) => {
              const v = viewOf(stored, i);
              return zobel(v.ts.re ?? 0, v.le_mh) !== null && !canonical(stored).speaker.ways[i]!.network.some((p) => p.pos === "shunt" && p.kind === "RC");
            }}
            onShowOffset={(i) => {
              // The way's card on System's side panel, at its Acoustic offset (#1133).
              if (narrow) showOnPhone("panel");
              const name = wayName(storedRef.current, i);
              requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                  const card = document.querySelector<HTMLElement>(`#panel-system section.xo-way[aria-label="${CSS.escape(name)}"]`);
                  const label = [...(card?.querySelectorAll<HTMLLabelElement>("label.ui-field-label") ?? [])].find((l) => l.textContent?.startsWith("Acoustic offset"));
                  const input = label?.htmlFor ? document.getElementById(label.htmlFor) : null;
                  if (!input) return;
                  // It sits in the way's Alignment fold (#1345 item 7): open it first.
                  for (let d = input.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
                  input.scrollIntoView({ behavior: "smooth", block: "center" });
                  input.focus({ preventScroll: true });
                }),
              );
            }}
            onPart={(i, k, field) => {
              // A part on the Schematic chart: its field on the way's card, selected, the row flashed (#1273).
              track("schematic_jump", {});
              // From Parts or Settings the way cards aren't drawn: open the Ways tab first.
              setSystemTab("ways");
              if (narrow) showOnPhone("panel");
              const name = wayName(storedRef.current, i);
              // Wait (30 frames at most) for the tab's way cards to be drawn.
              let tries = 0;
              const go = () => {
                const row = document.querySelector<HTMLElement>(`#panel-system section.xo-way[aria-label="${CSS.escape(name)}"] .xo-part[data-part="${k}"]`);
                const inputs = [...(row?.querySelectorAll<HTMLInputElement>("input") ?? [])];
                const input = (field && inputs.find((n) => n.getAttribute("aria-label")?.endsWith(` ${field}`))) || inputs[0];
                if (!row || !input) {
                  if (++tries < 30) requestAnimationFrame(go);
                  return;
                }
                // The parts sit in the way's Crossover fold (#1345 item 23), which may be folded: open it.
                for (let d = row.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
                // Scroll only the side panel that holds the card: scrollIntoView would also nudge the
                // page (and the charts) a few pixels on every click. No scrolling panel (phone): the page.
                let box = row.parentElement;
                while (box && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
                if (box) {
                  const r = input.getBoundingClientRect();
                  const b = box.getBoundingClientRect();
                  box.scrollTo({ top: box.scrollTop + r.top - b.top - (b.height - r.height) / 2, behavior: "smooth" });
                } else input.scrollIntoView({ behavior: "smooth", block: "center" });
                input.focus({ preventScroll: true });
                input.select();
                row.removeAttribute("data-flash");
                void row.offsetWidth;
                row.setAttribute("data-flash", "");
                setTimeout(() => row.removeAttribute("data-flash"), 1600);
              };
              requestAnimationFrame(() => requestAnimationFrame(go));
            }}
            onZobel={(i) => {
              const v = viewOf(storedRef.current, i);
              const made = zobel(v.ts.re ?? 0, v.le_mh);
              const series = snapOf(storedRef.current);
              const z = made && series ? snapPart(made, series) : made;
              const x = canonical(storedRef.current).speaker.ways[i]!;
              if (!z) return;
              setStored(setWayXo(storedRef.current, i, { network: [...x.network, z] }), { step: true });
              notify(`Added a Zobel across the ${wayName(storedRef.current, i).toLowerCase()}: R ${z.R} Ω, C ${z.C} µF.`);
            }}
            silent={silent}
            excursion={excursion}
            targets={targetsOn}
            compared={comparedWith}
            comparedResult={comparedSim}
            onCompare={setComparedWith}
            onTargets={setTargetsOn}
            phase={sysPhase}
            onPhase={setSysPhase}
            nulls={sysNulls}
            onNulls={setSysNulls}
            zPhase={sysZPhase}
            onZPhase={setSysZPhase}
            level={sysLevel}
            overlay={overlay ? { name: canonical(stored).speaker.files?.[overlayId!]?.name ?? "Measured", curve: overlay } : null}
            nullCheck={nullWay !== null}
            directivity={(view, hidden) => <DirectivityCard view={view} hidden={hidden} result={directivity} busy={dirFields.busy} depth_cm={cabinetDepthCm(stored)} baffle={system.baffle} board={buildKind(stored).kind === "ob" ? builtSizeText(stored) : null} levelDb={sysLevel.db} levelText={sysLevel.text} />}
          />
          </Suspense>
          </ViewFallback>
          </>
        ) : (
        <>
        {!phone && driveBar}
        {phone && driveSheetEl}
        {welcome.linkNote && !props.badLink && <LinkNote onDismiss={welcome.dismissLinkNote} onTips={welcome.showTips} />}
        {welcome.tips && <GettingStarted onDismiss={welcome.dismissTips} onAssistant={launchAssistant} drivers={db?.drivers.length} />}
        <Summary
          designs={designs}
          state={state}
          missing={solved.missing.length > 0}
          empty={
            solved.missing.length > 0
              ? {
                  needed: solved.missing.map((p) => TS_PARAMS[p].label),
                  onType: () => showOnPhone("panel", "driver"),
                  ...(sel >= 0 && canonical(stored).speaker.ways[wayIdx]?.source.kind === "sim" ? { onFiles: () => setSourceReq({ way: wayIdx, trace: false }), onTrace: () => setSourceReq({ way: wayIdx, trace: true }) } : {}),
                }
              : undefined
          }
          narrow={narrow}
          inSpeaker={sel >= 0 && wayBoxed ? wayBoxText(stored, wayIdx) : undefined}
          noBox={sel >= 0 && !wayBoxed}
          onJump={jumpTo}
          onMaxSpl={(ids) => showChart("maxspl", ids)}
        />
        {narrow && journeyLine}

        {designs.length > 0 && (
          <ChartEmphasis.Provider value={emphasis}>
          <CrosshairProvider>
          <ChartTitleMenu.Provider value={narrow ? null : titleMenu}>
            {perRowSwitch}
            <FilePicker openRef={measuredInput} onFile={(f) => void applyImport(f, measuredUse.current)} />
            <div className={`chart-grid${perRow === 2 && !narrow ? " two" : ""}`}>
            <div className="chart-cell" hidden={!onScreen("response")} style={cellStyle("response")} data-ph-capture-attribute-ui_area="chart_response">
            <LogChart
              forum
              {...responseProps}
              noPeak
              pointLabels={false}
              hidden={!onScreen("response")}
              handles={chartHandles}
              onSelect={(id) => {
                if (id !== null) {
                  setEditAt(null);
                }
                setPicked(id);
              }}
              onPlotTap={editing ? (f) => setEditAt(f) : undefined}
              selected={picked}
              zone={editing}
              after={
                editing ? (
                  <>
                    <p className="edit-limits" role="status">
                      {limitsText}
                    </p>
                    <div className="edit-bar">
                      <div className="edit-chips" role="group" aria-label="Filters">
                        {tunedBoxes.map((d) => (
                          <Chip key={`fb-${d.design.id}`} pressed={picked === `fb-${d.design.id}`} onClick={() => pickChip(`fb-${d.design.id}`)}>
                            <Dot color={d.color} />
                            {`Fb ${d.result.summary.fb!.toFixed(1)} Hz`}
                          </Chip>
                        ))}
                        {[
                          ...(state.highPass.on ? [{ key: "hp", id: "hp", text: `High-pass ${state.highPass.freq} Hz`, target: "all", off: false }] : []),
                          ...state.eq.map((e) => ({
                            key: e.id,
                            id: `eq-${e.id}`,
                            text: `${EQ_TYPE_LABEL[e.type]} ${e.type === "linkwitz" ? e.fp : e.freq} Hz`,
                            target: e.target,
                            off: !e.on,
                          })),
                        ].map((c) => (
                          <Chip key={c.key} pressed={picked === c.id} onClick={() => pickChip(c.id)} title={c.off ? "Off: it changes nothing until it's on again" : undefined}>
                            <Dot color={mainDesigns.find((d) => d.design.id === c.target)?.color ?? "var(--muted)"} />
                            {c.off ? `${c.text} · off` : c.text}
                          </Chip>
                        ))}
                        <Menu
                          label={editAt !== null ? `Add at ${atLabel}` : "Add"}
                          icon="plus"
                          caret={false}
                          // The chips row scrolls sideways and would clip the list (#1554): pinned to the window.
                          pinned="always"
                          items={[
                            { kind: "heading", label: editAt !== null ? `Add at ${atLabel}` : "Add at 40 Hz (tap the chart to choose)" },
                            ...(
                              [
                                ["peak", "Parametric EQ", "Boost or cut around a frequency"],
                                ["lowshelf", "Low shelf", "Raise or lower everything below"],
                                ["highshelf", "High shelf", "Raise or lower everything above"],
                                ["highpass", state.highPass.on ? "Move the high-pass here" : "High-pass", "Protect the cone below the cut-off"],
                                ...(mainDesigns.some((d) => (d.design.kind === "sealed" || d.design.kind === "ib") && d.result.summary.fc !== undefined && d.result.summary.qtc !== undefined)
                                  ? [["linkwitz", "Linkwitz Transform", "Retune a sealed box or infinite baffle"]]
                                  : []),
                              ] as [AddType, string, string][]
                            ).map(([type, title, text]) => ({ label: title, description: text, onSelect: () => addAt(type) })),
                          ]}
                        />
                      </div>
                      <span className="edit-actions">
                        <Button size="sm" onClick={cancelEdit} disabled={!editChanged} title="Put the boxes and EQ back as they were when you opened the editor">
                          Cancel
                        </Button>
                        <Button size="sm" variant="primary" onClick={closeEditor}>
                          Done
                        </Button>
                      </span>
                      {(pickedBox || pickedItem || (picked === "hp" && state.highPass.on)) && (
                        <div className="edit-point" role="group" aria-label={pickedBox ? "Tuning" : "Filter settings"}>
                          <div className="edit-point-head">
                            <span className="hd-left">
                              {pickedBox ? (
                                <>
                                  <Dot color={pickedBox.color} />
                                  <strong>{pickedBox.design.name}: tuning</strong>
                                </>
                              ) : (
                              <>
                              <Button variant="ghost" icon="trash" label="Delete this filter" aria-label="Delete filter" onClick={deletePicked} />
                              <MenuSelect<AddType>
                                label="Filter type"
                                helpOptions={false}
                                align="start"
                                value={pickedItem ? (pickedItem.type as AddType) : "highpass"}
                                // A 6 dB/oct shelf (from the dipole EQ) is none of the types to pick: the box shows its name on the EQ card.
                                placeholder={pickedItem?.type === "lowshelf1" ? "Low shelf 6 dB/oct" : undefined}
                                options={[
                                  { value: "peak", label: "Parametric EQ", description: "Boost or cut around a frequency" },
                                  { value: "lowshelf", label: "Low shelf", description: "Raise or lower everything below" },
                                  { value: "highshelf", label: "High shelf", description: "Raise or lower everything above" },
                                  pickedItem && state.highPass.on
                                    ? { value: "highpass", label: "High-pass", disabled: true, description: "Already on" }
                                    : { value: "highpass", label: "High-pass", description: "Protect the cone below the cut-off" },
                                  pickedItem?.type !== "linkwitz" && !sealedOf(pickedTarget)
                                    ? { value: "linkwitz", label: "Linkwitz Transform", disabled: true, description: "Needs a sealed box or infinite baffle" }
                                    : { value: "linkwitz", label: "Linkwitz Transform", description: "Retune a sealed box or infinite baffle" },
                                ]}
                                onChange={changeType}
                              />
                              </>
                              )}
                            </span>
                            {!pickedBox && (
                            <span className="hd-right">
                              <Button variant="ghost" icon="check" label="Keep changes" onClick={keepPicked} />
                              <Button variant="ghost" icon="close" label="Cancel changes" onClick={revertPicked} />
                            </span>
                            )}
                          </div>
                          <div className="edit-fields">
                            {pickedBox ? (
                              <Num
                                label="Fb"
                                unit="Hz"
                                commit="done"
                                value={Math.round(pickedBox.result.summary.fb! * 10) / 10}
                                onChange={(fb) => setStep((s) => retune(s, pickedBox.design.id, fb))}
                                lead={
                                  <EditSlider
                                    label="Fb"
                                    log
                                    min={10}
                                    max={200}
                                    value={pickedBox.result.summary.fb!}
                                    text={hzText(pickedBox.result.summary.fb!)}
                                    onChange={(fb, start) => slideTuning(pickedBox.design.id, pickedBox.design.kind, fb, start)}
                                  />
                                }
                              />
                            ) : pickedItem && pickedItem.type === "linkwitz" ? (
                              <>
                                <Num help="Linkwitz Transform: the resonance you want instead. Lower extends the bass (and needs more excursion and power)." label="fp" unit="Hz" value={pickedItem.fp} onChange={(fp) => patchEq(pickedItem.id, { fp: Math.round(Math.min(pickedItem.f0, Math.max(5, fp)) * 10) / 10 })} />
                                <Num help="Linkwitz Transform: the Q you want. 0.707 is flat (Butterworth); 0.5 is tighter, more gradual." label="Qp" value={pickedItem.qp} onChange={(qp) => patchEq(pickedItem.id, { qp })} />
                              </>
                            ) : pickedItem ? (
                              <>
                                <Num
                                  help="Centre (or corner) frequency of this EQ band."
                                  label="Freq"
                                  unit="Hz"
                                  value={pickedItem.freq}
                                  onChange={(freq) => patchEq(pickedItem.id, { freq: Math.min(500, Math.max(10, freq)) })}
                                  lead={draggableEq(pickedItem) && <EditSlider label="Freq" log min={10} max={500} value={pickedItem.freq} text={hzText(pickedItem.freq)} onChange={(f, start) => slideEq(pickedItem.id, { f }, start)} />}
                                />
                                <Num
                                  help="Boost (+) or cut (−) in dB. Every +6 dB needs four times the power and doubles the excursion."
                                  label="Gain"
                                  unit="dB"
                                  value={pickedItem.gain_db}
                                  min={-24}
                                  onChange={(gain_db) => patchEq(pickedItem.id, { gain_db: Math.min(24, gain_db) })}
                                  lead={draggableEq(pickedItem) && <EditSlider label="Gain" min={-24} max={24} value={pickedItem.gain_db} text={`${pickedItem.gain_db} dB`} onChange={(g, start) => slideEq(pickedItem.id, { g }, start)} />}
                                />
                                {pickedItem.type !== "lowshelf1" && <Num help="Width of the band: higher Q is narrower. About 0.7 for broad shaping, 2–5 to fix a peak." label="Q" value={pickedItem.q} onChange={(q) => patchEq(pickedItem.id, { q })} />}
                              </>
                            ) : (
                              <>
                                <Num
                                  help="Corner frequency of the high-pass (subsonic) filter. A few Hz below a ported box's tuning keeps the cone from flapping below it."
                                  label="Freq"
                                  unit="Hz"
                                  value={hp.freq}
                                  onChange={(freq) => setState((s) => moveHighPass(s, freq))}
                                  lead={<EditSlider label="Freq" log min={5} max={200} value={hp.freq} text={hzText(hp.freq)} onChange={slideHighPass} />}
                                />
                                <Choose<number>
                                  help="How steeply the filter cuts below its frequency: 12 dB/oct is gentle, 24 dB/oct protects a ported box much better."
                                  helpOptions={false}
                                  label="Slope"
                                  value={hp.order}
                                  options={(hp.type === "butterworth" ? [1, 2, 3, 4] : [2, 4]).map((o) => ({ value: o, label: `${o * 6} dB/oct` }))}
                                  onChange={(order) => setStep((s) => ({ ...s, highPass: { ...s.highPass, order } }))}
                                />
                              </>
                            )}
                          </div>
                          {!pickedBox && <p className="hint edit-hint">Drag its handle on the chart to move it. Delete removes it.</p>}
                          {pickedItem && pickedFix && (
                            <div className="edit-fit" role="alert">
                              <span>
                                {pickedFix.worst && pickedFix.worst.ratio > 1
                                  ? `Over ${pickedFix.worst.kind === "xmax" || pickedFix.worst.kind === "pr" ? LIMIT_NAME[pickedFix.worst.kind] : LIMIT_NAME[pickedFix.worst.kind].toLowerCase()} (${Math.round(pickedFix.worst.ratio * 100)} %) at ${pickedFix.worst.f < 100 ? pickedFix.worst.f.toFixed(1) : Math.round(pickedFix.worst.f)} Hz with this ${pickedItem.type === "linkwitz" ? "filter" : pickedItem.gain_db > 0 ? "boost" : "setting"}.`
                                  : "Past a limit with this filter."}
                              </span>
                              <Button size="sm" className="edit-fix" onClick={fixPicked}>
                                {"gain_db" in pickedFix.fit ? `Cut to ${pickedFix.fit.gain_db > 0 ? "+" : ""}${pickedFix.fit.gain_db.toFixed(1)} dB` : `Raise fp to ${pickedFix.fit.fp.toFixed(1)} Hz`}
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                ) : wayPartCount > 0 ? (
                  // The way's charts run through its crossover parts (System): say so, with the way there.
                  <p className="hint chart-parts-hint">
                    Through this way's {wayPartCount === 1 ? "crossover part" : `${wayPartCount} crossover parts`}.{" "}
                    <Button variant="ghost" size="sm" onClick={() => setSel(SYSTEM)}>
                      System ›
                    </Button>
                  </p>
                ) : undefined
              }
              actions={
                <>
                {designs.some((d) => d.result.parts) && (
                  <Chip pressed={showParts} onClick={toggleParts} title="Transmission lines: the cone (dashed) and the mouth (dotted) on their own, as well as the sum">
                    Cone + mouth
                  </Chip>
                )}
                {/* A tweeter's chart has nothing to drag: EQ points stop at 500 Hz, below its band (#1128). */}
                {!(sel >= 0 && NO_BOX_ROLES.includes(canonical(stored).speaker.ways[wayIdx]?.role ?? "woofer")) && (
                <Chip
                  className="chart-edit"
                  pressed={editing}
                  onClick={() => {
                    if (editing) return closeEditor();
                    // Not chooseSplMode: the remembered scale stays as it was, and Done puts it back.
                    modeBeforeEdit.current = splMode;
                    setSplMode("relative");
                    openEditor();
                  }}
                  title="Drag on the chart: a box's tuning, or an EQ point"
                >
                  <Icon name="pencil" size={14} />
                  Edit
                </Chip>
                )}
                {/* Editing works on the relative view, so the scale switch steps aside until Done. */}
                {!editing && (
                  <Segmented
                    variant="pill"
                    label="SPL scale"
                    value={splMode}
                    options={[
                      { value: "relative", label: "Relative", hint: "Each design's passband at 0 dB, with −3 and −6 dB lines" },
                      { value: "absolute", label: "dB SPL", hint: "Sound pressure level in dB SPL" },
                    ]}
                    onChange={chooseSplMode}
                  />
                )}
                </>
              }
              foot={heatedNote}
            />
            </div>
            {phone && driveBar}
            {narrow && (
              <TabRow<ChartId>
                tabs={chartTabs}
                selected={chartTab}
                onSelect={chooseChart}
                ariaLabel="Charts"
                className="chart-tabs"
              />
            )}
            <div className="chart-cell" hidden={!onScreen("excursion")} style={cellStyle("excursion")} data-ph-capture-attribute-ui_area="chart_excursion">
            <LogChart
              forum
              {...excursionChart(chartInput, xView)}
              hidden={!onScreen("excursion")}
              info={motionInfo(xView, "cone", state.settings.excursion)}
              foot={<LowDriveNote state={state} chart="excursion" hidden={false} onRated={useRatedPower} />}
              actions={
                // One "mm ▾" picker in the Program picker's look; each unit with its line (#1345 item 15).
                <MenuSelect
                  look="header"
                  label="Show"
                  align="end"
                  helpOptions={false}
                  repick
                  value={xView}
                  display={xviewUnit(xView, state.settings.units)}
                  options={XVIEW_ORDER.map((k) => ({ value: k, label: xviewUnit(k, state.settings.units), description: XVIEWS[k].hint }))}
                  onChange={chooseXView}
                />
              }
            />
            </div>
            {hasPr && (
              <div className="chart-cell" hidden={!onScreen("pr")} style={cellStyle("pr")} data-ph-capture-attribute-ui_area="chart_pr">
                <LogChart forum {...prChart(chartInput, xView)} hidden={!onScreen("pr")} info={motionInfo(xView, "pr", state.settings.excursion)} />
              </div>
            )}
            {hasPort && (
              <div className="chart-cell" hidden={!onScreen("port")} style={cellStyle("port")} data-ph-capture-attribute-ui_area="chart_port">
                <LogChart
                  forum
                  {...portChart(chartInput)}
                  hidden={!onScreen("port")}
                  foot={<LowDriveNote state={state} chart="port" hidden={false} onRated={useRatedPower} />}
                />
              </div>
            )}
            {hasBoxPressure && (
              <div className="chart-cell" hidden={!onScreen("pressure")} style={cellStyle("pressure")} data-ph-capture-attribute-ui_area="chart_pressure">
                <LogChart forum {...pressureChart(chartInput)} noPeak hidden={!onScreen("pressure")} />
              </div>
            )}
            {hasAir && (
              <div className="chart-cell" hidden={!onScreen("air")} style={cellStyle("air")} data-ph-capture-attribute-ui_area="chart_air">
              <AirChart
                designs={designs}
                freq={freq}
                hidden={!onScreen("air")}
                limit_pct={airLimitOf(state)}
                highPassOn={state.highPass.on}
                view={airView}
                onView={chooseAirView}
              />
              </div>
            )}
            <div className="chart-cell" hidden={!onScreen("maxspl")} style={cellStyle("maxspl")} data-ph-capture-attribute-ui_area="chart_maxspl">
            <LogChart
              {...maxSplChart(chartInput, maxMode)}
              // The amp views keep it: the most volts, amps or watts needed is what sizes the amplifier.
              noPeak={maxMode === "spl"}
              hidden={!onScreen("maxspl")}
              foot={
                state.settings.signal.program ? (
                  <p className="hint">
                {signalLabel(state.settings.signal)}
                {state.settings.signal.target_dB !== null ? `, target ${fmtCrest(state.settings.signal.target_dB)} dB` : ""}: each curve is the loudest that box plays on
                this signal (average SPL); turn Program off for the sine curve. Headroom: plain = 3 dB or more spare, amber = under 3 dB, red = short.
                  </p>
                ) : undefined
              }
              info={
                winisdWatts ? (
                  <p>
                    Watts as WinISD counts them (System → Settings → Watts): into the coil and the amp + cable together, with a Fixed hot coil's Re. The amplifier volts, amps and watts are real.
                  </p>
                ) : undefined
              }
              actions={
                <>
                  {/* One "SPL ▾" picker in the Program picker's look (#1345 item 16). */}
                  <MenuSelect
                    look="header"
                    label="Show"
                    align="end"
                    helpOptions={false}
                    repick
                    value={maxMode}
                    display={MAX_MODE_INFO[maxMode].label}
                    options={MAX_MODES.map((m) => ({ value: m, label: MAX_MODE_INFO[m].label, description: MAX_MODE_INFO[m].hint }))}
                    onChange={chooseMaxMode}
                  />
                  <ProgramControl signal={state.settings.signal} narrow={narrow} onChange={(signal) => setState((st) => ({ ...st, settings: { ...st.settings, signal } }))} />
                </>
              }
            />
            </div>
            {hasPower && (
              <div className="chart-cell" hidden={!onScreen("power")} style={cellStyle("power")} data-ph-capture-attribute-ui_area="chart_power">
                <PowerChart
                  designs={designs}
                  hidden={!onScreen("power")}
                  view={powerView}
                  onView={choosePowerView}
                  pick={powerPick}
                  onPick={setPowerPick}
                  eta0={eta0Of(solved.values, airOf(state).c)}
                  heatBand={state.settings.heatBand}
                  narrow={narrow}
                />
              </div>
            )}
            <div className="chart-cell" hidden={!onScreen("impedance")} style={cellStyle("impedance")} data-ph-capture-attribute-ui_area="chart_impedance">
            <LogChart
              hidden={!onScreen("impedance")}
              {...impedanceChart(chartInput, zMode, impedanceExtra)}
              noPeak
              actions={
                <Segmented
                  variant="pill"
                  label="Show"
                  value={zMode}
                  options={[
                    { value: "ohms", label: "Ω", hint: "How many ohms the amplifier sees at each frequency" },
                    {
                      value: "phase",
                      label: "Phase",
                      hint: "The phase angle between voltage and current: positive is inductive, negative capacitive. Near ±45° the amplifier's output stage works hardest for the power it delivers.",
                    },
                  ]}
                  onChange={chooseZMode}
                />
              }
            />
            </div>
            {zaDesigns.length > 0 && (
              <div className="chart-cell" hidden={!onScreen("za")} style={cellStyle("za")} data-ph-capture-attribute-ui_area="chart_za">
              <LogChart
                {...zaChart(chartInput)}
                noPeak
                hidden={!onScreen("za")}
                foot={
              <p className="hint">
                Solid: resistance, dashed: reactance. The air load the line puts on the cone, as Hornresp&rsquo;s Za chart shows it: taken at the driver (at the
                horn&rsquo;s throat for a front-loaded horn, without its chambers), divided by ρc/S there. Peaks are the
                line&rsquo;s resonances; resistance near 1 over a wide band means the horn is loading the cone well, and
                stuffing shows as the ripples shrinking towards 1.
              </p>
                }
              />
              </div>
            )}
            {onScreen("transient") && (
              <div className="chart-cell" style={cellStyle("transient")} data-ph-capture-attribute-ui_area="chart_transient">
                <TimeChart
                  title={transientView === "impulse" ? "Impulse response" : "Step response"}
                  curves={transients}
                  view={transientView}
                  from_ms={-5}
                  to_ms={transientView === "impulse" ? 60 : 120}
                  actions={
                    <Segmented<"impulse" | "step">
                      variant="pill"
                      label="Impulse or step response"
                      value={transientView}
                      options={[
                        { value: "impulse", label: "Impulse" },
                        { value: "step", label: "Step" },
                      ]}
                      onChange={setTransientView}
                    />
                  }
                  foot={
                <>
                <p className="hint">
                  What each box puts out for a click (impulse) and for the voltage switched on and held (step), at 1 m, with
                  EQ and the high-pass filter, as Hornresp shows it (the response up to 20&nbsp;kHz, from radiated power).
                  The box alone: no baffle step or room gain. A positive start means the cone moves out. A sealed box&rsquo;s
                  step falls back quickly; a ported box&rsquo;s or a line&rsquo;s rings on as the port or line keeps sounding.
                </p>
                {transientsPending && <p className="hint" role="status">Working out the open baffle&hellip;</p>}
                </>
                  }
                />
              </div>
            )}
            <div className="chart-cell" hidden={!onScreen("delay")} style={cellStyle("delay")} data-ph-capture-attribute-ui_area="chart_delay">
              <LogChart {...delayChart(chartInput)} hidden={!onScreen("delay")} />
            </div>
            </div>
          </ChartTitleMenu.Provider>
          </CrosshairProvider>
          </ChartEmphasis.Provider>
        )}
        {/* Only once there's a measurement: adding one is in the Response and Impedance chart menus (and Open). */}
        {mainDesigns.length > 0 && state.measured.length > 0 && <MeasuredCard measured={state.measured} designs={mainDesigns} onChange={(measured) => setStep((s) => ({ ...s, measured }))} />}

        </>
        )}
        <AppFooter tipsOpen={welcome.tips} onShowTips={welcome.showTips} reportUrl={() => reportUrl(shareUrl())} />
      </main>
      <DesignAssistant
        open={assistant}
        onClose={() => setAssistant(false)}
        onLaunchChoice={(choice) => {
          track("start_choice", { choice, from: launchedBy.current });
          if (choice === "driver" || choice === "speaker" || choice === "assistant" || choice === "demo") freshFromLauncher();
        }}
        onRecent={(r) => void openRecent(r)}
        onAllRecent={() => {
          setAssistant(false);
          setOpenWin(true);
        }}
        onFile={(f) => {
          setAssistant(false);
          void importFile(f);
        }}
        onHaveDriver={() => {
          // Start with a driver: what it does, then the driver (or its T/S typed in), then its boxes.
          setAssistant(false);
          setStarting(true);
          setAddingWay("woofer");
        }}
        onDemo={() => {
          setAssistant(false);
          // The example's boxes: the Boxes panel on wide screens, the charts on phones.
          choosePanel("boxes");
          setPhoneView("charts");
        }}
        db={db}
        base={state}
        onPortLimit={(portLimit_ms) => set("settings", { ...state.settings, portLimit_ms })}
        shared={shared}
        onOpen={(d, rs, goal, clicked) => {
          const opened = openResults(state, d, rs, goal, clicked);
          const named = setRole(opened, 0, assistantRole(goal.use, typeOf(d.id)));
          const next = typeof named === "string" ? opened : named;
          // A new project: its own draft, so the one it replaces stays in Recent.
          newDraft();
          setStep(() => next);
          // The new boxes: their volumes and tuning first (the charts on phones).
          choosePanel("boxes");
          setPhoneView("charts");
          rememberDriver(d);
          setAssistant(false);
          const boxes = rs
            .map((r) =>
              r.box === "line"
                ? `${r.vb_l} L ${r.line?.label ?? "line"}`
                : r.box === "bandpass"
                  ? `${r.vb_l} L ${r.bandpass?.order === "4" ? "4th" : "6th"}-order bandpass box`
                  : r.box === "pr"
                  ? `${r.vb_l} L box with ${r.pr && r.pr.count > 1 ? `${r.pr.count} × ` : "a "}${r.pr?.name ?? "passive radiator"}`
                  : `${r.vb_l} L ${r.box === "sealed" ? "sealed" : "ported"} box`,
            )
            .join(" and ");
          const started = `Started with the ${d.name} in a ${boxes}, at ${goal.power_w} W${goal.use === "car" ? " with cabin gain" : ""}.`;
          // A box it opened that the assistant graded over a limit (#1115): say so, and Show opens Checks on it.
          const k = rs.slice(0, next.designs.length).findIndex((r) => r.over.length > 0);
          if (k >= 0) {
            const r = rs[k]!;
            const kind = r.box === "sealed" ? "sealed" : r.box === "vented" ? "ported" : r.box === "pr" ? "passive radiator" : r.box === "bandpass" ? "bandpass" : "line";
            const issue = `${r.over[0]}:${next.speaker.ways[0]?.id ?? "w1"}:${next.designs[k]!.id}`;
            notify(`${started} The ${kind} box is over a limit at ${goal.power_w} W.`, { label: "Show", plain: true, run: () => openChecks(issue, "toast") });
          } else notify(started);
          showChart("response", []);
        }}
      />
      <nav className="phone-nav" aria-label="Screens" data-bottom-bar>
        <div className="phone-bar">
        {phoneBar && <WaySwitcher project={stored} sel={selNow} onSelect={pickView} onAdd={() => openAddWay("tweeter")} canAdd={canAddWay} settings={{ open: settingsOpen, onSelect: openSettings }} />}
        {buildOpen ? (
          <PanelTabs<"cabinet" | "cut" | "none">
            value={phoneView === "panel" ? "cabinet" : buildScreen === "cut" ? "cut" : "none"}
            items={[
              { id: "cabinet", label: "Cabinet", icon: "box", controls: "panel-build" },
              { id: "cut", label: "Cut list", icon: "sheet", controls: null },
            ]}
            onChange={(t) => {
              if (t === "cut") {
                setBuildScreen("cut");
                setPhoneView("charts");
              } else setPhoneView("panel");
              window.scrollTo({ top: 0 });
            }}
            lead={{
              id: "views",
              label: "Views",
              selected: phoneView === "charts" && buildScreen === "views",
              onSelect: () => {
                setBuildScreen("views");
                setPhoneView("charts");
                window.scrollTo({ top: 0 });
              },
            }}
            className="phone-tabs"
            idPrefix="ptab-"
          />
        ) : system ? (
          <PanelTabs
            value={systemTab}
            items={[
              { id: "ways", label: "Ways", icon: "passive", controls: "panel-system" },
              { id: "parts", label: "Parts", icon: "table", controls: null },
            ]}
            onChange={(t) => {
              setSystemTab(t);
              setPhoneView("panel");
              window.scrollTo({ top: 0 });
            }}
            lead={{
              id: "charts",
              label: "Charts",
              selected: phoneView === "charts",
              onSelect: () => {
                setPhoneView("charts");
                window.scrollTo({ top: 0 });
              },
            }}
            className="phone-tabs"
            idPrefix="ptab-"
          />
        ) : (
        <PanelTabs
          value={panel}
          onChange={(p) => showOnPhone("panel", p)}
          badges={tabBadges}
          items={wayPanels}
          lead={{ id: "charts", label: "Charts", selected: phoneView === "charts", onSelect: () => showOnPhone("charts") }}
          className="phone-tabs"
          idPrefix="ptab-"
        />
        )}
        </div>
      </nav>
      {submit && (
        <KeepClosedOnError onError={() => setSubmit(null)}>
          <Suspense fallback={null}>
            <SubmitDialog
              open
              onClose={() => setSubmit(null)}
              initial={submit.init}
              {...dbLookup(db)}
              githubUrl={submit.github}
              onFix={() => {
                setSubmit(null);
                if (submit.init.kind === "driver") {
                  choosePanel("driver");
                  setPhoneView("panel");
                  setTsOpen(true);
                }
              }}
              status={submitStatus}
              siteKey={TURNSTILE_SITE_KEY}
              onSubmit={(fields, credit, token) => {
                track("submit_sent", { kind: submit.init.kind });
                setSubmitStatus({ kind: "sending" });
                sendSubmission(SUBMIT_ENDPOINT, fields, credit, token).then((r) =>
                  setSubmitStatus(r.ok ? { kind: "done", prUrl: r.prUrl, prNumber: r.prNumber, dryRun: r.dryRun } : { kind: "failed", message: r.message }),
                );
              }}
            />
          </Suspense>
        </KeepClosedOnError>
      )}
      <ChecksPanel
        open={checks.open}
        focus={checks.focus}
        back={checks.back}
        narrow={narrow}
        drive={driveAt(state, 1)}
        fix={fixCard?.card}
        onFix={onFixAction}
        onClose={() => setChecks({ open: false, focus: null })}
        onAction={onCheckAction}
        onAccept={onCheckAccept}
        onUnaccept={onCheckUnaccept}
      />
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          <span>{toast.text}</span>
          <div className="toast-actions">
            {toast.action && !(toast.action.label === "Undo" && !toast.changed) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (tooSoon(toast.id)) return;
                  const run = toast.action!.run;
                  setToast(null);
                  run();
                }}
              >
                {!toast.action.plain && <Sparkle />}
                {toast.action.label}
              </Button>
            )}
            {canUndo && toast.changed && !toast.noUndo && toast.action?.label !== "Undo" && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (tooSoon(toast.id)) return;
                  undo();
                  setToast(null);
                }}
              >
                Undo
              </Button>
            )}
            <Button variant="ghost" size="sm" className="toast-close" icon="close" label="Dismiss" onClick={() => setToast(null)} />
          </div>
        </div>
      )}
    </div>
    </SubmitPrContext.Provider>
    </UnitsContext.Provider>
    </ChecksContext.Provider>
    </NotifyContext.Provider>
  );
}


/** A deep-bass note, in words: where, and the drive that keeps it within Xmax. */
function deepText(deep: NonNullable<Limits["deep"]>, state: AppState): string {
  return `Past Xmax only below ${deep.below_hz.toFixed(0)} Hz (0.7 × the tuning), within it up to ${driveAt(state, deep.scale)}: fine for most music, which has little energy that low. A subsonic filter removes it.`;
}

/** A below-the-floor cone peak, in words (a tooltip). */
function belowTitle(b: NonNullable<Limits["below"]>): string {
  return `Below ${b.floor_hz.toFixed(0)} Hz, with nothing to stop it: the cone reaches ${b.mm.toFixed(1)} mm at ${b.at_hz.toFixed(0)} Hz. A subsonic high-pass stops it.`;
}


/** A PR box whose F3 sits well above its tuning (the added mass makes it sag), as a hint; null otherwise. */
function prSagText(d: Design): string | null {
  const { f3, fb } = d.result.summary;
  if (d.design.kind !== "pr" || d.compare || typeof f3 !== "number" || typeof fb !== "number" || !(f3 > 1.4 * fb)) return null;
  return `${shortName(d.label)}: F3 ${f3.toFixed(1)} Hz is well above its ${fb.toFixed(1)} Hz tuning: this much added mass makes the PRs sag. More or bigger PRs, or a bigger box, keep it flatter.`;
}

/**
 * Phones, on the control screens: one line per box with its F3 and whether it's over a limit,
 * kept at the top while you scroll, so changing a box shows its effect without going to the
 * charts. Tapping a box goes to the chart for its limit (or the response).
 */
function StatusStrip({
  designs,
  state,
  onJump,
  onPower,
}: {
  designs: Design[];
  state: AppState;
  onJump: (kind: LimitKind | null, ids: string[]) => void;
  onPower: () => void;
}) {
  const mains = designs.filter((d) => !d.compare);
  if (mains.length === 0) return null;
  const drive = state.drive === "volts" ? `${Number(state.volts.toPrecision(3))} V` : `${Number(state.power.toPrecision(3))} W`;
  return (
    <div className="status-strip" role="group" aria-label="Boxes at a glance">
      {/* The drive the limits are checked at: set on the charts, so it's shown (not edited) here. */}
      <Chip className="strip-box strip-power" onClick={onPower} title="The power the limits are checked at. Change it on the charts." label={`Power ${drive}: change it on the charts`}>
        <span aria-hidden="true">⚡</span>
        {drive}
      </Chip>
      {mains.map((d) => {
        const l = limitsOf(d.result, state.xmax_mm, state.highPass.on, portLimitOf(state), airLimitOf(state));
        const f3 = d.result.summary.f3;
        const first = l.over[0] ?? null;
        const jump = first ?? (l.deep || l.below ? "xmax" : null);
        return (
          <Chip
            key={d.design.id}
            className="strip-box"
            tone={first ? "over" : "neutral"}
            onClick={() => onJump(jump, [d.design.id])}
            title={first ? `Show the ${LIMIT_NAME[first]} chart` : l.deep ? deepText(l.deep, state) : l.below ? belowTitle(l.below) : "Show the response"}
          >
            <Dot color={d.color} />
            <span className="strip-name">{shortName(d.label)}</span>
            <span className="strip-f3">{f3 === null ? "–" : `F3 ${f3.toFixed(0)}`}</span>
            <span className={first ? "over" : l.deep ? "deep" : l.below ? (l.below.red ? "over" : "deep") : "ok"}>
              {first ? `⚠ ${LIMIT_NAME[first]}${l.over.length > 1 ? ` +${l.over.length - 1}` : ""}` : l.deep ? `Xmax <${l.deep.below_hz.toFixed(0)} Hz` : l.below ? `⚠ < ${l.below.floor_hz.toFixed(0)} Hz` : "OK"}
            </span>
          </Chip>
        );
      })}
    </div>
  );
}

/** A summary value: plain, or (over its limit) a link to the chart that shows it. */
function OverValue({ over, text, onJump }: { over: boolean; text: string; onJump: () => void }) {
  if (!over) return <>{text}</>;
  return (
    <TextButton tone="over" onClick={onJump} title="Show it on its chart">
      {text}
    </TextButton>
  );
}

function Summary({
  designs,
  state,
  missing,
  empty,
  narrow,
  inSpeaker,
  noBox,
  onJump,
  onMaxSpl,
}: {
  designs: Design[];
  state: AppState;
  missing: boolean;
  /** What's missing, and the ways round it: the maker's files or a traced curve (a speaker's way), or typing them. */
  empty?: { needed: string[]; onType: () => void; onFiles?: () => void; onTrace?: () => void };
  narrow?: boolean;
  /** The box this way puts in the speaker (a speaker's way with a box), after the driver's name. */
  inSpeaker?: string;
  /** A speaker's way with no box (a driver on the front): the folded line says so, as the Speaker bar does (#1183). */
  noBox?: boolean;
  onJump?: (kind: LimitKind | null, ids: string[]) => void;
  /** Show the Max SPL chart with these designs picked out (a headroom cell). */
  onMaxSpl?: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const checks = useContext(ChecksContext);
  const boxIssue = useBoxIssueId();
  const belowId = `xmax_below:${checks?.wayId ?? ""}`;
  const [folded, setFolded] = useState(true);
  const [peaksHelp, setPeaksHelp] = useState(false);
  const fmt = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? "–" : v.toFixed(digits));
  if (missing && empty?.onFiles)
    return (
      <div className="summary empty-ts">
        <p>
          <b>No simulation yet:</b> {empty.needed.join(", ")} still needed. Use the maker's files instead, or trace them from the datasheet.
        </p>
        <span className="xo-actions">
          <Button variant="primary" onClick={empty.onFiles}>
            Load FRD/ZMA…
          </Button>
          <Button onClick={empty.onTrace}>Trace from the datasheet…</Button>
          <Button variant="ghost" onClick={empty.onType}>
            Type {empty.needed[0]}
          </Button>
        </span>
      </div>
    );
  if (missing) return <p className="warn summary">Enter the driver's parameters to see the simulation.</p>;
  if (designs.length === 0) return <p className="muted summary">Turn on at least one enclosure.</p>;
  // Each box, then the comparison driver in that box.
  designs = designs.filter((d) => !d.compare).flatMap((d) => [d, ...designs.filter((c) => c.compare && c.design.id === d.design.id)]);
  // Without a high-pass filter, a tuned box's deep bass is graded, not failed (limitsOf).
  const fMin = checkFromHz(state.highPass.on);
  const hasAir = designs.some(hasAirDistortion);
  if (narrow) {
    // Phones: folded to one line by default, so the charts start near the top of the screen.
    // Open: name, volume, F3 and what (if anything) is over its limit; the rest one tap away.
    const mains = designs.filter((d) => !d.compare);
    const f3s = mains.map((d) => d.result.summary.f3).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    return (
      <>
      <div className={`summary${folded ? " folded" : ""}`}>
        {/* Which driver, so the charts never lose their context: its own line, cut short only if very long. */}
        {state.driverName.trim() && (
          <div className="summary-driver">
            <Icon name="driver" size={16} tone="muted" />
            <span className="summary-driver-name">{state.driverName.trim()}</span>
            {inSpeaker && <span className="summary-in-speaker"> · {inSpeaker}</span>}
          </div>
        )}
        <div className="summary-line">
          <FoldRow className="summary-fold" open={!folded} onToggle={() => setFolded(!folded)}>
            <span className="summary-dots" aria-hidden="true">
              {mains.map((d) => (
                <Dot key={d.design.id} color={d.color} />
              ))}
            </span>
            <span className="summary-count">
              {noBox ? "No box" : <IconCount n={mains.length} icon="box" label={`${mains.length} ${mains.length === 1 ? "box" : "boxes"}`} />}
              {f3s.length > 0 && ` · F3 ${fmt(Math.min(...f3s), 0)}${f3s.length > 1 ? `–${fmt(Math.max(...f3s), 0)}` : ""} Hz`}
            </span>
          </FoldRow>
          {checks && !badgeOf(checks.issues).count && (
            <Button variant="ghost" size="sm" className="summary-ok" aria-label="Checks: all OK" title="Checks: all OK" onClick={() => checks.open(null, "badge")}>
              <OkMark solid />
            </Button>
          )}
          <ChecksBadge compact className="summary-checks" />
        </div>
        {!folded && (
        <>
        <table className="ui-table summary-table">
          <thead>
            <tr>
              <th>
                <SrOnly>Box</SrOnly>
              </th>
              <th>Vb</th>
              <th>F3</th>
              <th>Limits</th>
            </tr>
          </thead>
          <tbody>
            {designs.map(({ design: d, label, compare, color, vb_l, acting_l, f3Room, result: r }) => {
              const xmax = compare && state.compare ? state.compare.xmax_mm : state.xmax_mm;
              const lim = limitsOf(r, xmax, state.highPass.on, portLimitOf(state), airLimitOf(state));
              const { x, xpr, vp, deep, hd2 } = lim;
              const over = lim.over.map((k) => LIMIT_NAME[k]);
              const f3Cell = (
                <SumQty value={r.summary.f3 === null || r.summary.f3 === undefined ? null : `${fmt(r.summary.f3)}${r.summary.f3High !== undefined ? `–${fmt(r.summary.f3High)}` : ""}`} unit="Hz" />
              );
              if (compare) {
                // The compare driver in the same box: one dimmed line under the box's own row; its marks aren't buttons.
                return (
                  <tr key={`${d.id}-vs`} data-dim="">
                    <th scope="row">
                      <span className="summary-name">
                        <Dot color={color} hollow />
                        <span title={label}>vs {state.compare ? compareShort(state.compare.driverName, state.compare.driverBrand) : ""}</span>
                      </span>
                    </th>
                    <td />
                    <td className="summary-f3">{f3Cell}</td>
                    <td>
                      {over.length ? (
                        <span title={over[0]} role="img" aria-label={over[0]}>
                          <Icon name="alert" tone="over" />
                        </span>
                      ) : deep ? (
                        <span title={deepText(deep, state)} role="img" aria-label={deepText(deep, state)}>
                          <Icon name="alert" tone="warn" />
                        </span>
                      ) : (
                        <OkMark label="OK" />
                      )}
                    </td>
                  </tr>
                );
              }
              const isOpen = open === d.id;
              const volume = (q: number) => fmtQ(q, "vol", state.settings.units);
              const split = (t: string) => [t.slice(0, t.lastIndexOf(" ")), t.slice(t.lastIndexOf(" ") + 1)] as const;
              const qv = (v: number | null | undefined, unit: string, digits = 1) => (v === null || v === undefined ? <SumQty value={null} /> : <SumQty value={fmt(v, digits)} unit={unit} />);
              const stats: { label: string; value: ReactNode }[] = [
                ...(acting_l !== undefined ? [{ label: "Built", value: <SumQty value={split(volume(vb_l))[0]} unit={split(volume(vb_l))[1]} /> }] : []),
                ...(d.kind === "bandpass"
                  ? [{ label: "Fb", value: <SumQty value={`${fmt(r.summary.fbRear ?? r.summary.fc)} / ${fmt(r.summary.fb)}`} unit="Hz" /> }]
                  : r.summary.fb !== undefined
                    ? [{ label: "Fb", value: qv(r.summary.fb, "Hz") }]
                    : [{ label: "Fc", value: qv(r.summary.fc, "Hz") }]),
                ...(r.summary.qtc !== undefined && r.summary.qtc !== null ? [{ label: "Qtc", value: <SumQty value={fmt(r.summary.qtc, 2)} /> }] : []),
                { label: "F6", value: qv(r.summary.f6, "Hz") },
                { label: "F10", value: qv(r.summary.f10, state.settings.f3From === "peak" ? "Hz (from peak)" : "Hz") },
                { label: "Cone", value: qv(x, "mm") },
                ...(xpr ? [{ label: "PR", value: qv(xpr.mm, "mm") }] : []),
                ...(vp !== null ? [{ label: "Port", value: qv(vp, "m/s") }] : []),
                ...(hd2 !== null ? [{ label: "Air HD2", value: qv(hd2, "%") }] : []),
              ];
              const notes = [
                over.length ? `over: ${over.join(", ")} (within up to ${driveAt(state, lim.safeScale)})` : "",
                deep ? deepText(deep, state) : "",
                lim.below ? belowTitle(lim.below) : "",
              ].filter(Boolean);
              return [
                <tr key={d.id} className="summary-row" data-open={isOpen ? "" : undefined} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : d.id)}>
                  <th scope="row">
                    <span className="summary-name">
                      <Dot color={color} />
                      <span>{shortName(d.name)}</span>
                    </span>
                  </th>
                  <td>
                    {d.kind === "ib" && d.rear === "open" ? (
                      <SumQty value="" unit="Open" />
                    ) : d.kind === "ob" ? (
                      <SumQty value="" unit={OB_FRAME[d.frame]} />
                    ) : acting_l !== undefined ? (
                      <span title={`Built ${volume(vb_l)}; its stuffing makes it act as ${volume(acting_l)}`}>
                        <Qty value={split(volume(acting_l))[0]} unit={split(volume(acting_l))[1]} tone="accent" />
                      </span>
                    ) : (
                      <SumQty value={split(volume(vb_l))[0]} unit={split(volume(vb_l))[1]} />
                    )}
                  </td>
                  <td className="summary-f3">
                    {f3Cell}
                    {f3Room !== undefined && <RoomF3 f3={f3Room} car={state.roomGain.mode === "car"} peak={state.settings.f3From === "peak"} />}
                  </td>
                  <td>
                    {over.length ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        icon="alert"
                        tone="over"
                        label={over[0]!}
                        onClick={(e) => {
                          e.stopPropagation();
                          const k = lim.over[0];
                          if (k) onJump?.(k, [d.id]);
                        }}
                      />
                    ) : deep ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        icon="alert"
                        tone="warn"
                        label={`Xmax <${deep.below_hz.toFixed(0)} Hz`}
                        title={deepText(deep, state)}
                        onClick={(e) => {
                          e.stopPropagation();
                          onJump?.("xmax", [d.id]);
                        }}
                      />
                    ) : (
                      <OkMark label="OK" />
                    )}
                  </td>
                </tr>,
                isOpen && (
                  <tr key={`${d.id}-more`} className="summary-details">
                    <td colSpan={4}>
                      <Stack gap="2">
                        <Stats items={stats} />
                        {notes.length > 0 && <Hint>{notes.join(" · ")}</Hint>}
                      </Stack>
                    </td>
                  </tr>
                ),
              ];
            })}
          </tbody>
        </table>
        <p className="hint">
          Tap a row for its details. Peaks above {fMin} Hz{state.highPass.on ? "" : " (or a box's F3, if lower)"}{state.highPass.on ? "" : "; a ported or PR box's deep bass (below 0.7 × its tuning) is graded, not failed"}.
          {state.settings.f3From === "peak" ? " F3 measured from each box's bass peak (System → Settings → F3 from)." : ""}
        </p>
        </>
        )}
      </div>
      </>
    );
  }
  const signal = state.settings.signal;
  const headroomCol = (d: Design, side: "peak" | "avg") => {
    const h = designProgram(d, signal)[side];
    if (!h) return <td>–</td>;
    const cell = headroomCell(h)!;
    return (
      <td data-tone={cell.tone}>
        <TextButton tone="inherit" title={`${cell.at} · ${sideLimitText(h.kind, side)}: show Max SPL`} onClick={() => onMaxSpl?.([d.design.id])}>
          {cell.main}
        </TextButton>
      </td>
    );
  };
  return (
    <div className="summary">
      <div className="summary-scroll">
      <table className="ui-table" data-density="tight">
        <thead>
          {signal.program && (
            <tr className="headroom-groups">
              <th colSpan={hasAir ? 9 : 8} />
              <th colSpan={2} className="headroom-group">
                Headroom vs {signal.target_dB !== null ? `${fmtCrest(signal.target_dB)} dB` : "drive"}
              </th>
            </tr>
          )}
          <tr>
            <th>
              <SrOnly>Box</SrOnly>
            </th>
            <th>Vb</th>
            <th>F3</th>
            <th>Fb / Fc</th>
            <th>Qtc</th>
            <th>Peak cone</th>
            <th>Peak PR</th>
            <th>Peak port</th>
            {hasAir && <th title="Peak 2nd harmonic from the air (HD2: in the box, or along a line), above the same floor as the other peaks">Air HD2</th>}
            {signal.program && (
              <>
                <th title="Xmax, port speed, air, amp volts and current: limited on the signal's peaks">On peaks</th>
                <th title="Driver power (Pe), amp watts: limited on the signal's average">On average</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {designs.map((dz) => {
            const { design: d, label, compare, color, vb_l, acting_l, f3Room, result: r } = dz;
            const xmax = compare && state.compare ? state.compare.xmax_mm : state.xmax_mm;
            const lim = limitsOf(r, xmax, state.highPass.on, portLimitOf(state), airLimitOf(state));
            const { x, xpr, vp, deep, hd2 } = lim;
            const xOver = lim.over.includes("xmax");
            return (
              <tr key={compare ? `${d.id}-vs` : d.id} className={compare ? "summary-vs" : undefined}>
                <th>
                  <Dot color={color} hollow={compare} />
                  <span title={label}>{shortName(label)}</span>
                </th>
                <td>
                  {/* A bandpass: front, then rear, in the Boxes card's order (#1256 T-040); on two lines where the table is short of room, as a band is (#1970). */}
                  {d.kind === "bandpass" && (
                    <>
                      {fmtQ(d.frontVb_l, "vol", state.settings.units)} + <wbr />
                    </>
                  )}
                  {(d.kind === "ib" && d.rear === "open" ? "Open" : d.kind === "ob" ? OB_FRAME[d.frame] : volCell(vb_l, acting_l, state.settings.units))}
                </td>
                <td className="summary-f3">
                  {fmt(r.summary.f3)}
                  {r.summary.f3High !== undefined && (
                    <>
                      –<wbr />
                      {fmt(r.summary.f3High)}
                    </>
                  )}{" "}
                  Hz
                  {f3Room !== undefined && <RoomF3 f3={f3Room} car={state.roomGain.mode === "car"} peak={state.settings.f3From === "peak"} />}
                </td>
                <td>
                  {d.kind === "bandpass"
                    ? `${fmt(r.summary.fb)} / ${fmt(r.summary.fbRear ?? r.summary.fc)}`
                    : fmt(r.summary.fb ?? r.summary.fc)}{" "}
                  Hz
                </td>
                <td>{fmt(r.summary.qtc, 2)}</td>
                <td className={xOver ? "over" : ""}>
                  {!compare && <IssueMark id={boxIssue("xmax", d.id)} />}
                  <OverValue over={xOver} text={excursionText(x, state)} onJump={() => onJump?.("xmax", [d.id])} />
                  {deep && (
                    <span className="deep-note" title={deepText(deep, state)}>
                      {" "}
                      {!compare && <IssueMark id={boxIssue("xmax_deep", d.id)} />}
                      · {excursionText(deep.x_mm, state)} &lt;{deep.below_hz.toFixed(0)} Hz
                    </span>
                  )}
                  {lim.below && (
                    <span className="below-line">
                      {!compare && <IssueMark id={belowId} />}
                      <TextButton tone={lim.below.red ? "over" : "warn"} className="below-link" onClick={() => onJump?.("xmax", [d.id])} title={belowTitle(lim.below)}>
                        {excursionText(lim.below.mm, state)} below {lim.below.floor_hz.toFixed(0)} Hz
                      </TextButton>
                    </span>
                  )}
                </td>
                <td
                  className={xpr?.over ? "over" : ""}
                  title={(r.prGroups?.length ?? 0) > 1 ? "The PR group closest to (or furthest past) its own Xmax: its peak travel / its Xmax" : xpr?.xmax ? "Peak travel / the passive radiator's Xmax" : undefined}
                >
                  {xpr?.over && !compare && <IssueMark id={boxIssue("pr", d.id)} />}
                  {/* The PR's travel beside its own Xmax (#903): 23 mm means nothing without the 30. */}
                  {xpr === null ? "–" : <OverValue over={xpr.over} text={excursionOfText(xpr.mm, xpr.xmax, state)} onJump={() => onJump?.("pr", [d.id])} />}
                </td>
                <td className={vp !== null && vp > portLimitOf(state) ? "over" : ""}>
                  {vp !== null && vp > portLimitOf(state) && !compare && <IssueMark id={boxIssue("port", d.id)} />}
                  {vp === null ? "–" : <OverValue over={vp > portLimitOf(state)} text={`${fmt(vp)} m/s`} onJump={() => onJump?.("port", [d.id])} />}
                  {vp !== null && r.summary.portVelocityAt === "ends" && <span className="deep-note"> at the flares</span>}
                </td>
                {hasAir && (
                  <td className={lim.over.includes("air") ? "over" : ""}>
                    {lim.over.includes("air") && !compare && <IssueMark id={boxIssue("air", d.id)} />}
                    {hd2 === null ? "–" : <OverValue over={lim.over.includes("air")} text={`${fmt(hd2)} %`} onJump={() => onJump?.("air", [d.id])} />}
                  </td>
                )}
                {signal.program && headroomCol(dz, "peak")}
                {signal.program && headroomCol(dz, "avg")}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <p className="hint swipe-hint">Swipe the table sideways for peak excursion, port speed and air distortion.</p>
      {designs.map((d) => prSagText(d)).filter((t): t is string => t !== null).map((t) => (
        <p key={t} className="hint pr-sag">
          {t}
        </p>
      ))}
      {/* The summary's explanation, word for word, behind one link line (#1345 item 14). */}
      <p className="hint">
        <TextButton onClick={() => setPeaksHelp(true)}>How the peaks are worked out</TextButton>
      </p>
      <HelpSheet
        open={peaksHelp}
        onClose={() => setPeaksHelp(false)}
        title="Summary"
        entries={[
          {
            label: "How the peaks are worked out",
            text:
              (state.highPass.on
                ? `Peaks are taken above ${fMin} Hz. `
                : `Peaks are taken above ${fMin} Hz for every box (or above its F3, if that's lower), where music has its energy; below it, a line under the value shows what nothing stops yet. A ported or PR box's deep bass (below 0.7 × its tuning) may also reach 2 × Xmax, shown in amber, before it counts as over. Turn on the high-pass filter to model a subsonic filter and check down to 10 Hz. `) +
              "Red means over the limit: click it to see the chart." +
              (state.settings.f3From === "peak" ? " F3 from bass peak." : ""),
          },
        ]}
      />
    </div>
  );
}

/** A phone summary value: the number and its unit (kit Qty); "–" alone when there is none. */
function SumQty({ value, unit }: { value: string | null; unit?: string }) {
  return value === null ? <Qty value="–" /> : <Qty value={value} unit={unit} />;
}

/** The F3 with room or cabin gain, under the box's own F3 in the summary. */
function RoomF3({ f3, car, peak }: { f3: number | null; car: boolean; peak: boolean }) {
  const where = car ? "in the car" : "in the room";
  return (
    <span className="room-f3" title={`F3 with the ${car ? "cabin" : "room"} gain (System), marked by the response chart's F3 dots. The F3 before it is the box's own, ${peak ? "from its bass peak (as VituixCAD gives it)" : "from the passband (as WinISD gives it)"}.`}>
      {f3 === null ? ` · flat to 10 Hz ${where}` : ` · ${f3 < 100 ? f3.toFixed(1) : f3.toFixed(0)} Hz ${where}`}
    </span>
  );
}



/** A design's volume for the summary tables: "40.0 L", or "40.0 → 48.0 L" when stuffing makes it act bigger. */
function volCell(built: number, acting: number | undefined, units: "metric" | "imperial") {
  if (acting === undefined) return fmtVb(built, units);
  return (
    <span title={`Built ${fmtVb(built, units)}; its stuffing makes it act as ${fmtVb(acting, units)}`}>
      {fmtVb(built, units).split(" ")[0]} → {fmtVb(acting, units)}
    </span>
  );
}

/**
 * Under the excursion and port-speed charts at about 1 W (WinISD's and Hornresp's starting
 * point): those charts sit far below their red lines there, which can read as "this box is fine".
 */
function LowDriveNote(p: { state: AppState; chart: "excursion" | "port"; hidden: boolean; onRated: () => void }) {
  const low = lowDrive(p.state);
  if (!low || p.hidden) return null;
  const at = p.state.drive === "watts" ? `${Number(p.state.power.toPrecision(3))} W` : `${p.state.volts} V (about ${Number(low.watts.toPrecision(2))} W)`;
  const what = p.chart === "excursion" ? "the cone barely moves, so no box comes near Xmax" : "the port air is slow, so no port comes near the chuffing line";
  return (
    <p className="hint low-drive" role="note">
      At {at}, {what}.{" "}
      {low.rated > 0 ? (
        <TextButton onClick={p.onRated}>Show at the rated {low.rated} W</TextButton>
      ) : (
        "Raise the power above the charts to see the limits."
      )}
    </p>
  );
}

/** File Handling API (installed app); not in TypeScript's DOM types yet. */
interface LaunchQueue {
  setConsumer(consumer: (params: { files?: readonly FileSystemFileHandle[] }) => void): void;
}
