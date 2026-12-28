import type { Series } from "@sbg/engine";
import { useMemo, type ReactNode } from "react";
import { IssueLine } from "./Checks.tsx";
import { downloadMacro } from "./freecadExport.ts";
import { AMP_LOAD_OHM, AMP_POWERS, ampWOf, coilCore, driverShares, keepUnits, speakerLimit, partsCsv, partsList, partValue, roundPart, stressText, valueFor, type ListedPart } from "./partsList.ts";
import { allWays, type WayRole, type WayXo } from "./speaker.ts";
import type { SpeakerResult } from "./speakerSim.ts";
import { snapOf } from "./startingPoint.ts";
import { ratedPowerOf } from "./sim.ts";
import { buildQty, type AppState } from "./state.ts";
import { Button, Card, FieldRow, Hint, Notice, type MenuOption, MenuSelect, NumberField, Section, useFoldMemory, HelpText } from "./ui/index.ts";
import { WayBadge } from "./AddWaySheet.tsx";
import { track } from "./telemetry.ts";
import { WAY_COLOR } from "./wayStyle.ts";
import { Schematic } from "./xoSchematic.tsx";

const fmtW = (w: number) => (w >= 100 ? String(Math.round(w / 5) * 5) : w >= 10 ? w.toFixed(0) : w.toFixed(1));

type XoPatch = Partial<Omit<WayXo, "id" | "role">>;

const SNAPS: MenuOption<"off" | Series>[] = [
  { value: "off", label: "Off" },
  { value: "E12", label: "E12" },
  { value: "E24", label: "E24" },
  { value: "E48", label: "E48" },
];

/**
 * System → Parts: the parts list to buy from, every way's parts under the way's name (lowest first, as
 * the way cards), with what each part goes through at a chosen amplifier power and a rating to buy.
 * A typed rating that's too small turns red. The networks are drawn on Ways' Schematic chart (#1273).
 */
export function PartsTab(props: {
  project: AppState;
  result: SpeakerResult;
  onWays: (patches: XoPatch[]) => void;
  onWay: (i: number, patch: XoPatch) => void;
  onAmp: (w: number) => void;
  /** Snap values: the series, or undefined for Off. */
  onSnap: (series: Series | undefined) => void;
}) {
  const { project, result } = props;
  const xo = project.speaker.ways;
  const snap = snapOf(project);
  const rounding = snap ?? "exact";
  const ampW = ampWOf(project);
  const list = useMemo(() => partsList(result, xo.map((x) => x.network), ampW, rounding), [result, xo, ampW, rounding]);
  const names = result.ways.map((w) => w.name);
  // The rows marked "(exact …)": what Snap all would change in the list.
  const off = list.filter((r) => r.rounded).length;
  const anyUnder = list.some((x) => x.under);
  // What one amplifier sends each way's drivers (music power), and the speaker's limit from it.
  const shares = useMemo(() => driverShares(result, xo.map((x) => x.network)), [result, xo]);
  const rated = allWays(project).map(ratedPowerOf);
  const reaching = shares.flatMap((k, w) => (k ? [{ name: names[w]!, watts: k * ampW, rated: rated[w] ?? 0 }] : []));
  const limit = speakerLimit(shares, rated);
  const setRating = (x: ListedPart, v: number | undefined) => {
    const network = xo[x.way]!.network.map((p, k) => {
      if (k !== x.index) return p;
      const { rating: _, ...rest } = p;
      return v ? { ...rest, rating: v } : rest;
    });
    props.onWay(x.way, { network });
  };
  return (
    <div className="system-panel">
      <Card
        title="Parts list"
        actions={
          <Button
            variant="ghost"
            icon="download"
            onClick={() => downloadMacro({ text: partsCsv(list, names, ampW, rounding, buildQty(project)), fileName: "crossover-parts.csv" })}
          >
            Export .csv
          </Button>
        }
      >
        <FieldRow label="Snap values" help="E12, E24 and E48 are the values parts are sold in. With a series picked, a typed value and the values Build crossover and Tune parts write land on it.">
          {(id) => <MenuSelect<"off" | Series> id={id} label="Snap values" helpOptions={false} value={snap ?? "off"} options={SNAPS} onChange={(v) => props.onSnap(v === "off" ? undefined : v)} />}
        </FieldRow>
        {snap && off > 0 && (
          <>
            <Hint>{off === 1 ? `1 value isn't on ${snap} yet.` : `${off} values aren't on ${snap} yet.`}</Hint>
            <div className="xo-actions">
              <Button onClick={() => props.onWays(xo.map((x) => ({ network: x.network.map((p) => roundPart(p, snap)) })))}>Snap all to {snap}</Button>
            </div>
          </>
        )}
        <FieldRow label="Your amplifier (for part ratings)" help={`The amplifier you'll use: its rated power into ${AMP_LOAD_OHM} Ω, playing music (pink noise, as IEC 60268-1). Only the part ratings use it; the power at the top of the page drives the charts. Peaks assume a full-power sine at the worst frequency.`}>
          {(id) => <MenuSelect<number> id={id} label="Your amplifier (for part ratings)" helpOptions={false} value={ampW} options={AMP_POWERS.map((w) => ({ value: w, label: `${w} W` }))} onChange={props.onAmp} />}
        </FieldRow>
        {reaching.length > 0 && (
          <p className="hint parts-reaching">
            {keepUnits(
              `One amplifier for the whole speaker. At ${ampW} W the drivers get: ${reaching.map((r) => `${r.name.toLowerCase()} ${fmtW(r.watts)} W${r.rated ? ` of ${r.rated}` : ""}`).join(", ")}.` +
                (limit ? ` The speaker's rated power: about ${fmtW(limit.watts)} W (the ${names[limit.way]!.toLowerCase()} reaches its rating first).` : ""),
            )}
          </p>
        )}
        {xo.map((x, i) => {
          const shown = list.filter((r) => r.way === i);
          return (
            <PartsWay key={x.id} role={x.role} name={names[i]!} count={shown.length}>
              {shown.length === 0 ? (
                <p className="hint">No parts on this way: the driver is wired straight to the amplifier.</p>
              ) : (
                <ul className="parts-list" aria-label={`${names[i]} parts`}>
                  {shown.map((r) => (
                    <li key={r.index} className={r.part.off ? "parts-row off" : "parts-row"}>
                      <span className="parts-ref">
                        <svg viewBox="0 0 10 10" aria-hidden="true">
                          <rect width="10" height="10" rx="2" fill={WAY_COLOR[x.role]} />
                        </svg>
                        {r.ref}
                      </span>
                      <span className="parts-value">
                        {keepUnits(valueFor(r.value, buildQty(project)))}
                        {r.rounded && <small> (exact {keepUnits(partValue(x.network[r.index]!).replace(/ \(.*\)/, ""))})</small>}
                        <small className="parts-stress">
                          {keepUnits(`${stressText(r)} · ${r.unit !== "A" ? `buy ${r.suggested} ${r.unit}` : coilCore(r.part, x.role) === "iron" ? `iron core ${r.suggested} A` : "air core"}`)}
                        </small>
                      </span>
                      <span className={r.under ? "parts-rating under" : "parts-rating"}>
                        <NumberField value={x.network[r.index]!.rating} unit={r.unit} placeholder={String(r.suggested)} positive aria-label={`${names[i]} ${r.ref}: your part's rating`} onChange={(v) => setRating(r, v)} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </PartsWay>
          );
        })}
        {/* The finding is Checks' (checksSystem.ts, #1182): counted on every tab. */}
        {anyUnder && <IssueLine id="parts_rating" />}
        <HelpText text="Type the rating of the part you bought to check it. Air-core coils have no current limit, only their DCR's heat." />
      </Card>
    </div>
  );
}

/** One way's parts: a fold row with the way's badge, its name and, folded, its part count; open by default, remembered per browser (#1345 item 58). */
function PartsWay(props: { role: WayRole; name: string; count: number; children: ReactNode }) {
  const fold = useFoldMemory(`parts.${props.role}`, true);
  const onToggle = (o: boolean) => {
    if (o && !fold.open) track("section_opened", { id: "parts_way" });
    fold.onToggle(o);
  };
  return (
    <Section lead={<WayBadge role={props.role} />} title={props.name} value={props.count ? `${props.count} part${props.count > 1 ? "s" : ""}` : "No parts"} open={fold.open} onToggle={onToggle}>
      <div className="parts-way">{props.children}</div>
    </Section>
  );
}

/**
 * The workshop pack's crossover pages: every way's schematic and its parts list, with the value to buy
 * and what each part goes through at the parts amplifier's power.
 */
export function PackCrossover(props: { project: AppState; result: SpeakerResult }) {
  const { project, result } = props;
  const xo = project.speaker.ways;
  const ampW = ampWOf(project);
  const list = partsList(result, xo.map((x) => x.network), ampW, "exact");
  const names = result.ways.map((w) => w.name);
  return (
    <div className="pack-crossover">
      <p className="hint">Part ratings at {ampW} W (your amplifier, playing music). Values as designed.</p>
      {xo.map((x, i) => {
        const rows = list.filter((p) => p.way === i);
        return (
          <section key={x.id} className="pack-way">
            <h3>{names[i]}</h3>
            <Schematic parts={x.network} role={x.role} name={names[i]!} drivers={allWays(project)[i]?.drivers ?? 1} />
            {rows.length === 0 ? (
              <p className="hint">No parts: the driver is wired straight to the amplifier.</p>
            ) : (
              <table className="cut-table pack-bom">
                <thead>
                  <tr>
                    <th>Part</th>
                    <th>Value</th>
                    <th>Goes through</th>
                    <th>Buy</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.index}>
                      <td>{p.ref}</td>
                      <td>{valueFor(p.value, buildQty(project))}</td>
                      <td>{stressText(p)}</td>
                      <td>{p.unit !== "A" ? `${p.suggested} ${p.unit}` : coilCore(p.part, x.role) === "iron" ? `iron core, ${p.suggested} A` : "air core"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        );
      })}
    </div>
  );
}
