import { useCardItems } from "./cardItems.ts";
import { useEffect, useRef, useState } from "react";
import { Sparkle } from "./Logo.tsx";
import { ActionRow, Button, Card, FieldRow, Hint, Notice, NumberField, Segmented, ScrollFade, Stack, Subheading, ValueRow } from "./ui/index.ts";
import { TravelMeter } from "./PrFinder.tsx";
import { BUMP_LIMIT, evaluateTuning, type Fix, type PrTuningResult, type TuningGoal, type TuningPoint } from "@sbg/engine";
import type { FinderContext } from "./PrFinder.tsx";
import type { PrDesign } from "./state.ts";
import { JobProgress } from "./components.tsx";
import { startSearch } from "./search.ts";

const f1 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toFixed(1));

const GOALS: { id: TuningGoal; label: string; hint: string }[] = [
  { id: "flat", label: "Flattest", hint: `Lowest F3 with no bump (at most ${BUMP_LIMIT.flat} dB above the passband)` },
  { id: "deep", label: "Deepest", hint: `Lowest F3 allowing up to ${BUMP_LIMIT.deep} dB of bump` },
  { id: "smallest", label: "Smallest box", hint: `Smallest box that reaches your F3 (up to ${BUMP_LIMIT.smallest} dB of bump)` },
];

/**
 * "Best tuning": for the PR already chosen in a design, the added mass (and, for
 * "smallest", the box) that gives the flattest response, the deepest bass, or the smallest
 * box for a target F3, with the PRs kept within their travel. See bestPrTuning.
 */
export function PrTuning(props: {
  ctx: FinderContext;
  design: PrDesign;
  /** The design's box volume as simulated (the calculator's when linked). */
  vb_l: number;
  linked: boolean;
  /** Apply as one undo step. `summary` is for the confirmation toast. */
  onApply: (patch: Partial<PrDesign>, summary: string) => void;
  /** A square ✦ button (in the Fb row) instead of the text button. */
  compact?: boolean;
  /** No button: "Find best tuning…" in the box card's ⋯ opens the window (#1345 item 37). */
  inMenu?: boolean;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [goal, setGoal] = useState<TuningGoal>("flat");
  const [targetF3, setTargetF3] = useState<number | null>(null);
  const [now, setNow] = useState<TuningPoint | null>(null);
  const [result, setResult] = useState<PrTuningResult | null>(null);
  const [error, setError] = useState("");
  /** Set on each open: the next measurement of the design seeds the "smallest" target. */
  const seed = useRef(true);
  const { ctx, design } = props;
  const mixed = design.extra.length > 0;
  const usable = ctx.driver !== null && !mixed;

  const opts = {
    vb_l: props.vb_l,
    pr: design.params,
    count: design.count,
    losses: ctx.losses,
    sim: ctx.sim,
    fMin: ctx.fMin,
  };
  const key = JSON.stringify([opts, design.addedMass_g, goal, targetF3]);

  // The design as it is now. On open, "smallest" targets the F3 it has now: the smallest box
  // that keeps the bass extension you already get.
  useEffect(() => {
    if (!isOpen || !ctx.driver || mixed) return;
    try {
      const p = evaluateTuning(ctx.driver, opts, props.vb_l, design.addedMass_g);
      setNow(p);
      if (seed.current && p.f3 !== null) {
        seed.current = false;
        setTargetF3(Math.round(p.f3 * 10) / 10);
      }
    } catch {
      setNow(null);
    }
  }, [isOpen, key]);

  // The search simulates a few hundred tunings: in the worker, with a bar meanwhile.
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    setResult(null);
    setError("");
    setSearching(false);
    if (!isOpen || !ctx.driver || mixed) return;
    if (goal === "smallest" && !(targetF3! > 0)) return;
    setSearching(true);
    const stop = startSearch(
      { kind: "prTuning", driver: ctx.driver, options: { ...opts, goal, targetF3: targetF3 ?? undefined } },
      {
        step: (s) => s.kind === "prTuning" && setResult(s.result),
        done: () => setSearching(false),
        error: (message) => {
          setSearching(false);
          setError(message);
        },
      },
    );
    return () => {
      stop();
      setSearching(false);
    };
  }, [isOpen, key]);

  const open = () => {
    seed.current = true;
    setIsOpen(true);
    if (props.linked && goal === "smallest") setGoal("flat");
    dlg.current?.showModal();
  };
  const close = () => dlg.current?.close();

  const apply = (b: TuningPoint) => {
    const mass = Math.round(b.addedMass_g);
    const patch: Partial<PrDesign> = {
      addedMass_g: mass,
      targetFb: Math.round(b.fb * 10) / 10,
      ...(goal === "smallest" ? { vb_l: b.vb_l } : {}),
    };
    const each = design.count > 1 ? " each" : "";
    props.onApply(patch, goal === "smallest" ? `a ${b.vb_l} L box with ${mass} g added${each}` : `${mass} g added${each}, tuned to ${f1(b.fb)} Hz`);
    close();
  };

  const applyFix = (f: Fix) => {
    if (Object.keys(f.patch).length === 0) {
      setGoal("deep");
      return;
    }
    if (f.patch.vb_l !== undefined && props.linked) return;
    // Change the design and keep the window open: the search reruns for the new setup.
    props.onApply(
      { ...(f.patch.count !== undefined ? { count: f.patch.count } : {}), ...(f.patch.vb_l !== undefined ? { vb_l: f.patch.vb_l } : {}) },
      f.patch.count !== undefined ? `${f.patch.count} PRs` : `a ${f.patch.vb_l} L box`,
    );
  };

  const b = result?.best ?? null;
  const prName = design.prName || "this PR";

  const why = mixed ? "Best tuning works with one kind of PR (remove the other groups)" : ctx.driver ? "Best tuning: the added mass (or box) that gives the flattest response, the deepest bass, or the smallest box" : "Enter the driver's parameters first";
  useCardItems(props.inMenu ? [{ label: "Find best tuning…", icon: <Sparkle />, onSelect: open, disabled: !usable, description: usable ? undefined : why }] : null);

  return (
    <>
      {!props.inMenu && (
      <Button
        variant={props.compact ? "secondary" : "ghost"}
        className={props.compact ? "bx-icon-btn" : undefined}
        aria-label={props.compact ? "Best tuning…" : undefined}
        onClick={open}
        disabled={!usable}
        title={why}
      >
        <Sparkle />
        {!props.compact && "Best tuning…"}
      </Button>
      )}
      <dialog
        ref={dlg}
        className="library finder pr-dialog"
        aria-label="Best tuning for this passive radiator"
        onClose={() => setIsOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="lib-inner">
          <header>
            <h2>Best tuning</h2>
            <Button variant="ghost" icon="close" label="Close" onClick={close} />
          </header>
          <Stack gap="3" className="pr-dialog-body">
            <Hint>
              {design.count} × {prName} in {props.linked ? "the calculator's" : "your"} {f1(props.vb_l)} L box.
            </Hint>
            <Stack gap="2">
              <Segmented
                label="Goal"
                value={goal}
                onChange={setGoal}
                options={GOALS.map((g) => ({
                  value: g.id,
                  label: g.label,
                  disabled: g.id === "smallest" && props.linked,
                  hint: g.id === "smallest" && props.linked ? "This design's volume comes from the volume calculator" : g.hint,
                }))}
              />
              <Hint>{GOALS.find((g) => g.id === goal)!.hint}.</Hint>
            </Stack>
            {goal === "smallest" && (
              <FieldRow
                label="Reach F3 of"
                help="The −3 dB point (F3, not the tuning Fb) the smallest box must still reach. Starts at this design's F3 now; lower it for deeper bass in a bigger box."
                hint={now?.f3 != null ? `Now ${f1(now.f3)} Hz.` : undefined}
              >
                {(id) => <NumberField id={id} value={targetF3 ?? undefined} unit="Hz" min={5} positive onChange={(v) => setTargetF3(v ?? null)} />}
              </FieldRow>
            )}

            {error && <Notice tone="warn">{error}</Notice>}
            {searching && !result && <JobProgress label="Trying tunings" done={0} total={0} />}

            {b && (
              <Card>
                <Stack gap="3">
                  <div>
                    {goal === "smallest" && <Fact label="Box" value={`${f1(b.vb_l)} L`} was={`${f1(props.vb_l)} L`} />}
                    <Fact label={design.count > 1 ? "Added mass, each" : "Added mass"} value={`${Math.round(b.addedMass_g)} g`} was={`${Math.round(design.addedMass_g)} g`} />
                    <Fact label="Fb" value={`${f1(b.fb)} Hz`} was={now ? `${f1(now.fb)} Hz` : undefined} />
                    <Fact label="F3" value={`${f1(b.f3)} Hz`} was={now ? `${f1(now.f3)} Hz` : undefined} />
                    <Fact label="Bump" value={`${b.bump_db.toFixed(1)} dB`} was={now ? `${now.bump_db.toFixed(1)} dB` : undefined} />
                  </div>
                  {Number.isFinite(b.prUse) && <TravelMeter use={b.prUse}>PRs use {Math.round(b.prUse * 100)} % of their travel at the driver's Xmax</TravelMeter>}
                  {result!.notes.map((n) => (
                    <Hint key={n}>{n}</Hint>
                  ))}
                  <ActionRow align="end">
                    <Button variant="primary" onClick={() => apply(b)}>
                      Use this tuning
                    </Button>
                  </ActionRow>
                </Stack>
              </Card>
            )}

            {result && !b && (
              <Card>
                <Stack gap="3">
                  <Notice tone="warn">No tuning works: {result.reason}.</Notice>
                  {result.fixes.length > 0 && (
                    <div>
                      <Subheading level={4}>What would</Subheading>
                      {result.fixes.map((f) => (
                        <ValueRow key={f.text} label={f.text}>
                          <Button
                            size="sm"
                            onClick={() => applyFix(f)}
                            disabled={f.patch.vb_l !== undefined && props.linked}
                            title={f.patch.vb_l !== undefined && props.linked ? "This design's volume comes from the volume calculator" : undefined}
                          >
                            {Object.keys(f.patch).length === 0 ? "Show" : "Apply"}
                          </Button>
                        </ValueRow>
                      ))}
                    </div>
                  )}
                  {result.notes.map((n) => (
                    <Hint key={n}>{n}</Hint>
                  ))}
                </Stack>
              </Card>
            )}

            <Hint>
              The added mass sets the tuning; the PR, how many and the driver stay as they are. Judged by simulation: F3 and
              bump against the passband (the 0 dB line of the relative SPL chart, without room gain), and the PRs must stay
              within their Xmax up to the drive where the driver reaches its own (above {ctx.fMin} Hz). Added mass is limited
              to 3× the PR's own moving mass.
            </Hint>
          </Stack>
        </div>
        <ScrollFade />
      </dialog>
    </>
  );
}

function Fact(props: { label: string; value: string; was?: string }) {
  return (
    <ValueRow label={props.label}>
      <b>{props.value}</b>
      {props.was !== undefined && props.was !== props.value && <span className="pr-was">now {props.was}</span>}
    </ValueRow>
  );
}
