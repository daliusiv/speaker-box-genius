import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { DriverBrowser } from "./Library.tsx";
import { Button, Chip, FieldRow, RadioCards, Sheet, Stepper } from "./ui/index.ts";
import type { DbIndex } from "./library.ts";
import { wayCount, addWay, CHAMBER_ROLES, ROLE_NAME, wayName, type WayRole } from "./speaker.ts";
import type { AppState } from "./state.ts";
import { defaultWayBox, startingPick } from "./newWayFields.ts";
import { NO_BOX_ROLES, ROLE_TYPES, roleFit, WAY_COLOR, WAY_LETTER } from "./wayStyle.ts";

type Row = DbIndex["drivers"][number];

export type { NewWay } from "./addWayStep.ts";
import type { NewWay } from "./addWayStep.ts";

/** The roles offered, in the order a builder thinks of them, with what each does. */
const OFFERED: { role: WayRole; label: string; what: string }[] = [
  { role: "mid", label: "Midrange", what: "Voices and instruments, between the woofer and the tweeter" },
  { role: "tweeter", label: "Tweeter", what: "The top octaves, above about 2–3 kHz" },
  { role: "midbass", label: "Mid-bass", what: "Between a subwoofer-sized woofer and the midrange" },
  { role: "woofer", label: "Second woofer", what: "A 2.5-way: a second woofer that stops lower" },
  { role: "subwoofer", label: "Subwoofer", what: "The deepest bass, below everything else" },
  { role: "supertweeter", label: "Super-tweeter", what: "Above the tweeter, for the last octave" },
];

/** The first way: every job a driver can start a speaker with. */
const FIRST: { role: WayRole; label: string; what: string }[] = [
  { role: "subwoofer", label: "Subwoofer", what: "The deepest bass, usually in a box of its own" },
  { role: "woofer", label: "Woofer", what: "Bass, and in a 2-way the midrange too" },
  { role: "midbass", label: "Mid-bass", what: "Upper bass and lower mids" },
  { role: "fullrange", label: "Full-range", what: "One driver for (nearly) everything" },
  { role: "mid", label: "Midrange", what: "Voices and instruments" },
  { role: "tweeter", label: "Tweeter", what: "The top octaves, above about 2–3 kHz" },
  { role: "driver", label: "Not sure", what: "Any driver: named “Driver”; you can set what it does later" },
];

/** The first way's starting boxes. */
const firstBox = (role: WayRole): NewWay["box"] => (NO_BOX_ROLES.includes(role) ? "none" : "compare");


/**
 * Add a way: what it does, its driver from the database, its box, and how many drivers it has.
 * `first`: Start with a driver (the launcher): the speaker's first way, every role, boxes to compare.
 */
export function AddWaySheet(props: {
  open: boolean;
  /** The speaker's first way (a new project from the launcher). */
  first?: boolean;
  /** First way: type the driver's T/S instead of picking one (with the role chosen). */
  onTypeTs?: (role: WayRole) => void;
  onClose: () => void;
  /** The role to start with (the button that opened it). */
  role: WayRole;
  /** The project (canonical), to see which roles can still be added. */
  project: AppState;
  /** The first way's name, for "stays as it is". */
  firstName: string;
  /** The drivers a way of this role can pick from (addWayRowsFor: files-only tweeters for tweeter ways only). */
  rows: ((role: WayRole) => Row[]) | undefined;
  onAdd: (w: NewWay) => Promise<void>;
}) {
  const offered = props.first ? FIRST : OFFERED;
  const allowed = (r: WayRole) => !!props.first || typeof addWay(props.project, r) !== "string";
  const boxFor = (r: WayRole): NewWay["box"] => (props.first ? firstBox(r) : defaultWayBox(r, props.project.volume.shape));
  // A second woofer starts on the main woofer's driver: added as a copy of it and its box (#1253).
  const pickFor = (r: WayRole) => (props.first ? null : startingPick(props.project, r));
  // (Roles that can't be added are left out: one tweeter, one mid…)
  const [role, setRole] = useState<WayRole>(props.role);
  const [picked, setPicked] = useState<string | null>(null);
  const [box, setBox] = useState<NewWay["box"]>(boxFor(props.role));
  const [count, setCount] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  // The role's filter (a mid 3–5″ under 150 Hz, a tweeter ≤ 1.25″) until "Show all".
  const [all, setAll] = useState(false);
  // Two steps: what it does (1), then its driver, box and count (2). The choices above stay across both.
  const [step, setStep] = useState<1 | 2>(1);
  // When Next / Back last changed the step: a double tap mustn't press the button that appears in the same place.
  const changedAt = useRef(0);
  const guarded = () => Date.now() - changedAt.current < 400;
  const go = (to: 1 | 2) => {
    changedAt.current = Date.now();
    setStep(to);
  };
  const bodyRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  // The step focus last moved for: a step change moves focus, opening the sheet doesn't.
  const shown = useRef<1 | 2>(1);
  const wasOpen = useRef(false);
  useEffect(() => {
    // Opening starts on step 1 with focus where the sheet puts it; a reset while open (its type or
    // first-run changed) is a step change, so focus moves as Next / Back move it.
    if (!(props.open && wasOpen.current)) shown.current = 1;
    wasOpen.current = props.open;
    if (!props.open) {
      setStep(1);
      return;
    }
    setStep(1);
    const r = allowed(props.role) && offered.some((o) => o.role === props.role) ? props.role : (offered.find((o) => allowed(o.role))?.role ?? props.role);
    setRole(r);
    setPicked(pickFor(r));
    setBox(boxFor(r));
    setCount(1);
    setBusy(false);
    setAll(false);
  }, [props.open, props.role, props.first]);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    const body = bodyRef.current;
    body?.parentElement?.scrollTo({ top: 0 });
    const target = body?.querySelector<HTMLElement>(step === 2 ? ".add-way-driver .ui-field-button:not(:disabled)" : "input[type=radio]:checked");
    if (target) target.focus();
    else if (step === 2) backRef.current?.focus();
  }, [step]);

  const types = ROLE_TYPES[role];
  // The same driver database window as the Driver tab, holding only the drivers this way can use.
  const ofType = useMemo(() => (props.rows ? props.rows(role).filter((r) => types.includes(r.type)) : undefined), [props.rows, role, types]);
  const filtered = useMemo(() => ofType?.filter((r) => roleFit(role, r)?.ok ?? true), [ofType, role]);
  const hidden = (ofType?.length ?? 0) - (filtered?.length ?? 0);
  const matching = all ? ofType : filtered;
  const fit = useMemo(
    () =>
      roleFit(role, {}) === null
        ? undefined
        : {
            title:
              role === "mid"
                ? "How well it suits a midrange (0–100): low Fs, some Xmax, full T/S"
                : role === "subwoofer"
                  ? "How well it suits a subwoofer (0–100): low Fs, big Vd, full T/S"
                  : role === "woofer"
                    ? "How well it suits a woofer (0–100): low Fs, some Xmax, full T/S"
                    : "How well it suits a tweeter (0–100): low Fs, full T/S",
            score: (r: Row) => roleFit(role, r)?.score,
          },
    [role],
  );
  const pickedRow = picked ? ofType?.find((r) => r.id === picked) : undefined;
  const name = role === "driver" ? "Driver" : props.first ? ROLE_NAME[role] : (OFFERED.find((o) => o.role === role)?.label ?? ROLE_NAME[role]);
  const title = props.first ? "Start with a driver" : step === 2 ? `Add a ${name.toLowerCase()}` : "Add a way";

  const add = () => {
    if (!picked || guarded()) return;
    setBusy(true);
    props.onAdd({ role, id: picked, box, drivers: count }).finally(() => setBusy(false));
  };

  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={title}
      // The title changes with the step ("Add a way", then "Add a tweeter"): read out (#1435).
      announceTitle
      className="add-way"
      footer={
        step === 1 ? (
          <>
            <p className="hint">{props.first ? "Add more ways later with Add a way. You can change all of it." : "Each way has its own driver, boxes and charts. You can change all of it later."}</p>
            <span className="add-way-actions" key="step1">
              <Button
                onClick={() => {
                  if (!guarded()) props.onClose();
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" onClick={() => go(2)}>
                Next
              </Button>
            </span>
          </>
        ) : (
          <span className="add-way-actions" key="step2">
            <Button
              ref={backRef}
              onClick={() => {
                if (!busy) go(1);
              }}
            >
              Back
            </Button>
            <Button variant="primary" disabled={!picked || busy} onClick={add}>
              {props.first ? "Start" : `Add ${name.toLowerCase()}`}
            </Button>
          </span>
        )
      }
    >
      <div ref={bodyRef}>
        {step === 1 ? (
          <Fragment key="step1">
            <p className="add-way-sub">{props.first ? "What does it do in the speaker? You can add more ways (a tweeter, a mid…) any time." : wayCount(props.project) > 1 ? "Your other ways stay as they are." : `Your ${props.firstName} stays as it is.`}</p>

            <RadioCards
              legend="What it does"
              variant="card"
              value={role}
              options={offered.filter((o) => allowed(o.role)).map((o) => ({ value: o.role, title: o.label, description: o.what, aside: <WayBadge role={o.role} /> }))}
              onChange={(r) => {
                setRole(r);
                setPicked(pickFor(r));
                setBox(boxFor(r));
              }}
            />
          </Fragment>
        ) : (
          <Fragment key="step2">
            <div className="add-way-driver">
              <span className="add-way-label">Driver</span>
              <DriverBrowser
                rows={matching}
                button={role === "driver" ? "Choose a driver" : `Choose a ${(offered.find((x) => x.role === role)?.label ?? name).toLowerCase()}`}
                title={role === "driver" ? "Drivers" : `${name} drivers`}
                current={pickedRow ? `${pickedRow.brand} ${pickedRow.model}` : undefined}
                chosen={pickedRow ? { model: pickedRow.model, meta: [pickedRow.brand, pickedRow.coil_ohms ? `${pickedRow.coil_ohms}+${pickedRow.coil_ohms} Ω` : `${pickedRow.ohms} Ω`, pickedRow.size_in ? `${pickedRow.size_in}″` : null].filter(Boolean).join(" · ") } : undefined}
                onPick={setPicked}
                fit={fit}
                columnsRole={role}
                empty={
                  !all && hidden > 0 ? (
                    <>
                      Nothing among the suited {name.toLowerCase()}s.{" "}
                      <Button variant="ghost" size="sm" onClick={() => setAll(true)}>
                        Show all (+{hidden})
                      </Button>
                    </>
                  ) : undefined
                }
              />
              <p className="hint">
                {matching === undefined
                  ? "Loading the driver database…"
                  : matching.length === 0
                    ? types.includes("tweeter")
                      ? "No tweeters in the database yet."
                      : "No drivers of this kind in the database yet."
                    : roleFit(role, {}) !== null && !all
                      ? role === "mid"
                        ? `Midranges 3–5¼″ with Fs under 150 Hz, best fit first.`
                        : role === "subwoofer"
                          ? `Subwoofers 8″ and up with Fs under 50 Hz, best fit first.`
                          : role === "woofer"
                            ? `Woofers 5″ and up, best fit first.`
                            : `Tweeters up to 1.25″, best fit first.`
                      : role === "driver"
                        ? "Every driver: search, filter and sort as on the Driver tab."
                        : `${types.includes("tweeter") ? "Tweeters" : (([a, b]) => `${a![0]!.toUpperCase()}${a!.slice(1)} and ${b}`)(types.slice(0, 2).map((t) => (props.first && t === "midbass" ? "mid-bass" : t))) + " drivers"}: search, filter and sort as on the Driver tab.`}{" "}
                {hidden > 0 && (
                  <Chip pressed={all} onClick={() => setAll((a) => !a)}>
                    {all ? "Suited only" : `Show all (+${hidden})`}
                  </Chip>
                )}
              </p>
              {props.first && props.onTypeTs && (
                <Button size="sm" className="add-way-type" icon="pencil" onClick={() => props.onTypeTs!(role)}>
                  Type the T/S instead
                </Button>
              )}
            </div>

            <RadioCards
              legend={props.first ? "Boxes" : "Box for this way"}
              variant="card"
              value={box}
              options={[
                ...(props.first ? [{ value: "compare" as const, title: "Sealed, ported and PR to compare", description: "Each sized for this driver; choose the one in the speaker later" }] : []),
                props.project.volume.shape === "box" && !props.first
                  ? { value: "sealed" as const, title: "In the cabinet", description: "A sealed box of its own inside the one cabinet, sized for its volume", aside: NO_BOX_ROLES.includes(role) ? undefined : <Chip>Usual</Chip> }
                  : { value: "sealed" as const, title: props.first ? "One sealed box" : "Its own sealed box", description: props.first ? "Sized for the driver" : "A separate box, sized for the driver" },
                { value: "none" as const, title: "No box", description: "Its back is closed already (tweeters, most dome mids)" },
              ]}
              onChange={setBox}
            />

            <FieldRow label="Drivers in this way" hint="2 = an MTM pair (or two side by side)">
              {(id) => <Stepper id={id} value={count} min={1} max={2} label="Drivers in this way" onChange={(v) => setCount(v === 2 ? 2 : 1)} />}
            </FieldRow>
          </Fragment>
        )}
      </div>
    </Sheet>
  );
}

export function WayBadge(props: { role: WayRole }) {
  return (
    <span className="way-badge" style={{ "--way-color": WAY_COLOR[props.role] } as CSSProperties} aria-hidden="true">
      {WAY_LETTER[props.role]}
    </span>
  );
}
