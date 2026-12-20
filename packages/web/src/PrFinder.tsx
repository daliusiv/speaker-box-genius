import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Sparkle } from "./Logo.tsx";
import { ActionRow, Button, Chip, Disclosure, FieldRow, Hint, Notice, MenuSelect, NumberField, ScrollFade, Segmented, Stack, Switch } from "./ui/index.ts";
import "./pr-finder.css";
import { JobProgress } from "./components.tsx";
import {
  largestPrFor,
  rankPrResults,
  type AlignmentDriver,
  type DriverInput,
  type Losses,
  type PrCandidate,
  type PrFinderResult,
  type SimilarTier,
  type SimulationOptions,
} from "@sbg/engine";
import { cachedLoad, DRIVER_AS_PR, loadDriverAsPassiveRadiator, loadPassiveRadiator, type DbIndex } from "./library.ts";
import { roundVb_l, ventedAlignmentFor } from "./presets.ts";
import { useUnits } from "./units.ts";
import { startSearch } from "./search.ts";
import type { PrDesign, PrParams } from "./state.ts";
import { isFinderResultInUse, orderFinderResults, prInUse } from "./similarPr.ts";

/** What the finder needs from the app: the driver and how the boxes are driven. */
export interface FinderContext {
  driver: DriverInput | null;
  sim: SimulationOptions;
  losses: Losses;
  /** Peaks are judged above this frequency (lower with a subsonic filter). */
  fMin: number;
  align: AlignmentDriver | null;
  drivers: number;
}

type Loaded = PrCandidate & { params: PrParams; displacement_l?: number; cutout_mm?: number };

// Every PR in the database, loaded once (the brand files are cached anyway).
let candidatesPromise: Promise<Loaded[]> | null = null;
/** Every passive radiator in the database, as the PR finder takes them (loaded once). */
export function loadCandidates(db: DbIndex): Promise<Loaded[]> {
  candidatesPromise ??= Promise.all(
    db.passiveRadiators.map((r) =>
      loadPassiveRadiator(r.id).then((x) => ({
        id: r.id,
        name: x.name,
        pr: x.params,
        params: x.params,
        displacement_l: x.displacement_l,
        cutout_mm: x.cutout_mm,
        // The frame is a little wider than the cutout.
        od_cm: x.cutout_mm !== undefined ? x.cutout_mm / 10 + 2.5 : undefined,
      })),
    ),
  );
  return candidatesPromise;
}

// Drivers that could stand in as PRs, loaded on request (one by one: failures are skipped, and
// forgotten, so a driver whose download failed is tried again on the next search).
const driverCache = new Map<string, Promise<Loaded>>();
function loadDriverCandidates(rows: DbIndex["drivers"], onProgress?: (done: number) => void): Promise<Loaded[]> {
  let done = 0;
  const tick = <T,>(p: Promise<T>) =>
    p.then((x) => {
      onProgress?.(++done);
      return x;
    });
  return Promise.all(
    rows.map((r) =>
      tick(
        cachedLoad(driverCache, r.id, () =>
          loadDriverAsPassiveRadiator(r.id).then(
            (x): Loaded => ({
              id: DRIVER_AS_PR + r.id,
              name: x.name,
              pr: x.params,
              params: x.params,
              displacement_l: x.displacement_l,
              cutout_mm: x.cutout_mm,
              od_cm: x.cutout_mm !== undefined ? x.cutout_mm / 10 + 2.5 : undefined,
              counts: [1, 2],
              // Rank a driver below an equally good real PR: heavier, dearer, and its magnet takes room.
              penalty: 0.5,
            }),
          ),
        ).catch(() => null),
      ),
    ),
  ).then((xs) => xs.filter((x): x is Loaded => x !== null));
}

const TIER_CHIP: Partial<Record<SimilarTier, { label: string; tone: "accent" | "neutral" }>> = {
  close: { label: "Close", tone: "accent" },
  usable: { label: "Usable", tone: "neutral" },
};

const f1 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toFixed(1));

/**
 * "Find a PR": every passive radiator in the database, in groups of 1, 2 and 4, tuned with
 * added mass to the target and judged by simulation (see findPassiveRadiators).
 */
export function PrFinder(props: {
  ctx: FinderContext;
  design: PrDesign;
  /** The design's box volume as simulated (the calculator's when linked). */
  vb_l: number;
  /** The box's tuning now ("your box" targets it); the design's last typed Fb when absent. */
  fb?: number;
  linked: boolean;
  db: DbIndex | null;
  onUse: (patch: Partial<PrDesign>, summary: string, physical?: { displacement_l?: number; cutout_mm?: number }) => void;
  /** A square ✦ button (beside the PR picker) instead of the text button. */
  compact?: boolean;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [cands, setCands] = useState<Loaded[] | null>(null);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"box" | "align">("box");
  // Only work while the window is open (it simulates every candidate).
  const [isOpen, setIsOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [orderBy, setOrderBy] = useState<"closest" | "best">("closest");
  const [withDrivers, setWithDrivers] = useState(false);
  const [driverCands, setDriverCands] = useState<Loaded[] | null>(null);
  // Progress: loading the drivers' files, then simulating every candidate (both can be stopped).
  const [loading, setLoading] = useState<{ done: number; total: number } | null>(null);
  const [simming, setSimming] = useState<{ done: number; total: number } | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const [rerun, setRerun] = useState(0);
  const { ctx } = props;
  const { fmt } = useUnits();

  const alignment = ctx.align ? ventedAlignmentFor(ctx.align, ctx.drivers) : null;
  const useAlign = mode === "align" && alignment !== null && !props.linked;
  // Your box: the tuning to search at, the box's own unless one is typed (searched again a moment after typing stops).
  const boxFb = props.fb !== undefined && props.fb > 0 ? Math.round(props.fb * 10) / 10 : props.design.targetFb;
  const [fbTyped, setFbTyped] = useState<number | undefined>(undefined);
  const [fbAt, setFbAt] = useState<number | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setFbAt(fbTyped !== undefined && fbTyped >= 5 && fbTyped <= 200 ? Math.round(fbTyped * 10) / 10 : null), 600);
    return () => clearTimeout(t);
  }, [fbTyped]);
  const target = useAlign
    ? { vb_l: alignment.vb_l, fb: alignment.fb, label: `${fmt(alignment.vb_l, "vol")} tuned to ${alignment.fb.toFixed(1)} Hz (${alignment.name})` }
    : (() => {
        const fb = fbAt ?? boxFb;
        return { vb_l: props.vb_l, fb, label: `your ${fmt(props.vb_l, "vol")} box at ${fb} Hz` };
      })();

  // Drivers worth trying as PRs here: enough cone area to keep up, and a frame that fits the box.
  const driverRows = (props.db?.drivers ?? []).filter((d) => {
    if (d.sd_cm2 === undefined || !(d.xmax_mm! > 0) || !ctx.driver) return false;
    const od = 1.3 * 2 * Math.sqrt(d.sd_cm2 / Math.PI);
    return d.sd_cm2 >= 0.5 * ctx.driver.sd_cm2 && od <= largestPrFor(target.vb_l);
  });
  const driverKey = withDrivers ? driverRows.map((d) => d.id).join() : "";

  useEffect(() => {
    if (!isOpen || !withDrivers || !props.db) return;
    let live = true;
    setDriverCands(null);
    const total = driverRows.length;
    setLoading({ done: 0, total });
    loadDriverCandidates(driverRows, (done) => live && setLoading({ done, total })).then(
      (x) => {
        if (!live) return;
        setLoading(null);
        setDriverCands(x);
      },
      () => {
        if (!live) return;
        setLoading(null);
        setError("Couldn't load the drivers.");
      },
    );
    return () => {
      live = false;
      setLoading(null);
    };
  }, [isOpen, driverKey]);

  // Simulating every candidate takes a while (seconds with drivers as PRs), so it runs in a
  // worker (search.ts; in slices between paints where there is none): the progress bar moves,
  // the window stays usable, and it can be stopped (keeping the results so far).
  const [found, setFound] = useState<{ results: PrFinderResult[] | null; error: string; stopped?: { done: number; total: number } }>({
    results: null,
    error: "",
  });
  useEffect(() => {
    // Closed with nothing to clear: no state set, so typing elsewhere doesn't render this again (#1815).
    if (!isOpen && !found.results && !found.error && !simming) return;
    setFound({ results: null, error: "" });
    setSimming(null);
    if (!isOpen || !cands || !ctx.driver || (withDrivers && !driverCands)) return;
    const all = withDrivers ? [...cands, ...driverCands!] : cands;
    const out: PrFinderResult[] = [];
    let done = 0;
    const finish = (stopped?: { done: number; total: number }) => {
      stopRef.current = null;
      setSimming(null);
      setFound({ results: rankPrResults(out), error: "", stopped });
    };
    const stopSearch = startSearch(
      { kind: "pr", driver: ctx.driver, candidates: all, options: { vb_l: target.vb_l, targetFb: target.fb, losses: ctx.losses, sim: ctx.sim, fMin: ctx.fMin } },
      {
        step: (s) => {
          if (s.kind !== "pr") return;
          out.push(...s.results);
          done++;
        },
        progress: (n, total) => setSimming({ done: n, total }),
        done: () => finish(),
        error: (message) => {
          stopRef.current = null;
          setSimming(null);
          setFound({ results: null, error: message });
        },
      },
    );
    stopRef.current = () => {
      stopSearch();
      finish({ done, total: all.length });
    };
    setSimming({ done: 0, total: all.length });
    return () => {
      stopSearch();
      stopRef.current = null;
    };
  }, [isOpen, cands, driverCands, withDrivers, ctx.driver, ctx.sim, ctx.losses, ctx.fMin, target.vb_l, target.fb, rerun]);
  const stop = () => {
    if (loading) {
      // Still fetching the drivers: stop by leaving them out.
      setWithDrivers(false);
      return;
    }
    stopRef.current?.();
  };
  const progress = loading
    ? { label: "Loading drivers", ...loading }
    : simming
      ? { label: withDrivers ? "Trying PRs and drivers" : "Trying every PR", ...simming }
      : null;
  const results = found.results;
  const shownError = error || found.error;

  const open = () => {
    setError("");
    setMore(false);
    setIsOpen(true);
    dlg.current?.showModal();
    if (!cands && props.db) loadCandidates(props.db).then(setCands, () => setError("Couldn't load the passive radiators."));
  };
  const close = () => dlg.current?.close();

  const use = (r: PrFinderResult) => {
    const c = [...cands!, ...(driverCands ?? [])].find((x) => x.id === r.id)!;
    const patch: Partial<PrDesign> = {
      prName: c.name,
      prId: c.id,
      params: c.params,
      count: r.count,
      addedMass_g: Math.round(r.addedMass_g),
      targetFb: Math.round(target.fb * 10) / 10,
      extra: [],
      ...(useAlign ? { vb_l: roundVb_l(target.vb_l) } : {}),
    };
    props.onUse(patch, `${r.count} × ${c.name}, ${Math.round(r.addedMass_g)} g added`, { displacement_l: c.displacement_l, cutout_mm: c.cutout_mm });
    close();
  };

  // With a PR already in the design, the list can be ordered by how alike each is to it.
  const inUse = prInUse(props.design, props.db);
  const ref = inUse ? { count: props.design.count, ...props.design.params } : null;
  const order = ref ? orderBy : "best";
  const loaded = [...(cands ?? []), ...(driverCands ?? [])];
  const ok = orderFinderResults(results?.filter((r) => r.ok) ?? [], ref, inUse, (id) => loaded.find((x) => x.id === id)?.params, order);
  const bad = results?.filter((r) => !r.ok) ?? [];
  const shown = more ? ok : ok.slice(0, 5);
  const isUsed = (r: PrFinderResult) => isFinderResultInUse(r, props.design, inUse, useAlign ? roundVb_l(target.vb_l) : undefined);

  return (
    <>
      <Button
        variant={props.compact ? "secondary" : "ghost"}
        className={props.compact ? "bx-icon-btn" : undefined}
        aria-label={props.compact ? "Find a PR for this driver…" : undefined}
        onClick={open}
        disabled={!ctx.driver || !props.db}
        title={ctx.driver ? "Find a PR for this driver: try every passive radiator in the database for this driver and box" : "Enter the driver's parameters and Xmax first"}
      >
        <Sparkle />
        {!props.compact && "Find a PR for this driver…"}
      </Button>
      <dialog
        ref={dlg}
        className="library finder pr-dialog"
        aria-label="Find a passive radiator"
        onClose={() => setIsOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="lib-inner">
          <header>
            <h2>Find a passive radiator</h2>
            <Button variant="ghost" icon="close" label="Close" onClick={close} />
          </header>
          <Stack gap="3" className="pr-dialog-body">
            <div>
              <Segmented
                label="Box to fit"
                value={useAlign ? "align" : "box"}
                onChange={setMode}
                options={[
                  { value: "box", label: "Your box" },
                  {
                    value: "align",
                    label: "Flat alignment",
                    disabled: !alignment || props.linked,
                    hint: props.linked
                      ? "This design's volume comes from the volume calculator"
                      : alignment
                        ? `${alignment.name}: ${alignment.vb_l.toFixed(1)} L at ${alignment.fb.toFixed(1)} Hz`
                        : "No flat vented alignment for this driver (Qts above 0.6)",
                  },
                ]}
              />
              {!useAlign && (
                <FieldRow label="Tuning" help="The Fb to find PRs for. Use sets the box to it.">
                  {(id) => <NumberField id={id} value={fbTyped ?? boxFb} unit="Hz" positive min={5} max={200} aria-label="Tuning to find PRs for" onChange={setFbTyped} />}
                </FieldRow>
              )}
              {inUse && (
                <FieldRow label="Order">
                  {(id) => (
                    <MenuSelect
                      id={id}
                      label="Order"
                      helpOptions={false}
                      value={orderBy}
                      onChange={setOrderBy}
                      options={[
                        { value: "closest", label: `Closest to ${inUse.label}`, short: "Closest" },
                        { value: "best", label: "Best match" },
                      ]}
                    />
                  )}
                </FieldRow>
              )}
              <FieldRow label="Include drivers as PRs" help="An unpowered woofer works as a passive radiator (terminals left unconnected).">
                {(id) => <Switch id={id} aria-label="Include drivers as PRs (unpowered woofers)" checked={withDrivers} onChange={setWithDrivers} />}
              </FieldRow>
            </div>
            <Hint>
              1, 2 or 4 of each PR in the database ({props.db?.passiveRadiators.length ?? 0}){withDrivers ? `, and 1 or 2 of ${driverRows.length} drivers used as PRs,` : ""}{" "}
              tuned with added mass to {target.label}.{!useAlign && " Type another tuning to search again; Use sets the box to it."}
              {order === "closest" && inUse
                ? ` Ordered by how close each is to the ${inUse.label} you use (Sd, Xmax, Mms, Vas); all of them work in this box.`
                : ""}
            </Hint>
            {shownError && <Notice tone="warn">{shownError}</Notice>}
            <Stack gap="2" className="pr-results">
              {!results && !progress && !shownError && <JobProgress label="Loading the passive radiators" done={0} total={0} />}
              {progress && !shownError && <JobProgress {...progress} onStop={stop} />}
              {found.stopped && (
                <div>
                  <Hint>Stopped after {found.stopped.done} of {found.stopped.total}: the best of those tried so far.</Hint>
                  <ActionRow>
                    <Button variant="ghost" size="sm" onClick={() => setRerun((n) => n + 1)}>
                      <Sparkle />
                      Try them all
                    </Button>
                  </ActionRow>
                </div>
              )}
              {results && ok.length === 0 && (
                <Notice tone="warn">
                  None of the passive radiators in the database keeps up in this box. See why below; a bigger box, a lower
                  tuning or a smaller driver excursion usually helps.
                </Notice>
              )}
              {shown.map((r, i) => (
                <div key={`${r.id}-${r.count}`} className="pr-result">
                  <div className="pr-result-text">
                    <span className="pr-result-title">
                      <b>
                        {r.count} × {r.name}
                      </b>
                      {isUsed(r) ? <Chip tone="accent">In use</Chip> : i === 0 && order === "best" && <Chip tone="accent">Best match</Chip>}
                      {!isUsed(r) && r.tier && TIER_CHIP[r.tier] && <Chip tone={TIER_CHIP[r.tier]!.tone}>{TIER_CHIP[r.tier]!.label}</Chip>}
                    </span>
                    <span className="pr-result-facts">
                      {Math.round(r.addedMass_g)} g added{r.count > 1 ? " each" : ""} · F3 {f1(r.f3)} Hz · Fb {f1(r.fb)} Hz
                      {r.massRatio > 1.5 ? " · heavy added mass" : ""}
                    </span>
                    <TravelMeter use={r.prUse}>uses {Math.round(r.prUse * 100)} % of its travel at the driver's Xmax</TravelMeter>
                  </div>
                  <Button size="sm" onClick={() => use(r)} disabled={isUsed(r)}>
                    Use
                  </Button>
                </div>
              ))}
              {ok.length > 5 && !more && (
                <ActionRow>
                  <Button variant="ghost" size="sm" onClick={() => setMore(true)}>
                    Show {ok.length - 5} more that work
                  </Button>
                </ActionRow>
              )}
              {bad.length > 0 && (
                <Disclosure title="Why not the others" value={bad.length}>
                  <ul className="pr-why">
                    {bad.slice(0, 40).map((r) => (
                      <li key={`${r.id}-${r.count}`}>
                        <b>
                          {r.count} × {r.name}
                        </b>
                        : {r.reason}
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              )}
            </Stack>
            <Hint>
              Judged by simulation at the drive where the driver reaches its Xmax above {ctx.fMin} Hz: a PR that runs out of
              travel first becomes the limit. Frame sizes are estimates; added mass over 1.5× a PR's own moving mass is
              flagged, over 3× ruled out (the database has no maximum for these PRs).
            </Hint>
          </Stack>
        </div>
        <ScrollFade />
      </dialog>
    </>
  );
}

/** How much of a PR's travel a design uses at the driver's Xmax: a short bar and the words. */
export function TravelMeter(props: { use: number; children: ReactNode }) {
  return (
    <span className="pr-travel" title="PR travel used when the driver reaches its own Xmax">
      <span className="pr-travel-bar" aria-hidden="true" style={{ "--use": Math.min(1, Math.max(0, props.use)) } as CSSProperties} />
      {props.children}
    </span>
  );
}
