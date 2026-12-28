import { JobProgress, useNarrow } from "./components.tsx";
import { barWidths, type LineBars, type LineCompare } from "./lineopt.ts";
import { Button, Chip, ColumnTitle, Hint, Meter, Notice, Qty, RowCard, Sheet, Stack, StatBoxes } from "./ui/index.ts";

/** Each value of a row as a number and its unit ("–" alone when there is none). */
function valuesOf(r: LineCompare): { key: keyof LineBars; label: string; value: string | null; unit: string }[] {
  return [
    { key: "f3", label: "F3", value: r.f3 !== null ? r.f3.toFixed(0) : null, unit: "Hz" },
    { key: "size", label: "Size", value: r.design ? String(Math.round(r.volume_l)) : null, unit: "L" },
    { key: "ripple", label: "Ripple", value: r.ripple !== null ? r.ripple.toFixed(0) : null, unit: "dB" },
    { key: "cone", label: "Cone", value: r.excursion_mm !== null ? r.excursion_mm.toFixed(1) : null, unit: "mm" },
  ];
}

function Tags(props: { tags: string[] }) {
  return (
    <>
      {props.tags.map((t) => (
        <Chip key={t} tone={t.startsWith("Over") || t.startsWith("Noisy") ? "over" : "accent"}>
          {t}
        </Chip>
      ))}
    </>
  );
}

/**
 * Compare types' results in their own window: every preset made for this driver, tuned and
 * simulated, with Apply on each row. A table on wider screens, a card per type on a phone.
 */
export function CompareTypesWindow(props: {
  open: boolean;
  rows: LineCompare[];
  done: boolean;
  /** What the search is doing now (the progress line). */
  progressLabel: string;
  tried?: number;
  total?: number;
  portLimit: number;
  onStop: () => void;
  onApply: (r: LineCompare) => void;
  onClose: () => void;
}) {
  const narrow = useNarrow();
  const bars = props.done ? barWidths(props.rows) : {};
  const apply = (r: LineCompare) =>
    r.design ? (
      <Button size="sm" variant="secondary" aria-label={`Apply ${r.label}`} onClick={() => props.onApply(r)}>
        Apply
      </Button>
    ) : null;
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Compare types" subtitle="Select a simulation preset as a starting point" size="wide" className="compare-types">
      <Stack gap="3">
        {!props.done && <JobProgress label={props.progressLabel} done={props.tried ?? 0} total={props.total ?? 0} onStop={props.onStop} />}
        {props.rows.length > 0 &&
          (narrow ? (
            <Stack gap="3">
              {props.rows.map((r) => (
                <RowCard key={r.id} title={r.label} chips={r.tags.length > 0 ? <Tags tags={r.tags} /> : undefined} action={apply(r)}>
                  <StatBoxes items={valuesOf(r).map((v) => ({ label: v.label, value: v.value === null ? "–" : `${v.value} ${v.unit}` }))} />
                  {r.error && <Hint>{r.error}</Hint>}
                </RowCard>
              ))}
            </Stack>
          ) : (
            <table className="ui-table" data-head="caps">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>
                    <ColumnTitle icon="highPass">F3</ColumnTitle>
                  </th>
                  <th>
                    <ColumnTitle icon="box">Cabinet size</ColumnTitle>
                  </th>
                  <th>
                    <ColumnTitle icon="signal">Ripple</ColumnTitle>
                  </th>
                  <th>
                    <ColumnTitle icon="coil" title="Peak cone excursion at this power, as in the summary table">
                      Cone excursion
                    </ColumnTitle>
                  </th>
                  <th aria-label="Apply" data-fit />
                </tr>
              </thead>
              <tbody>
                {props.rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="compare-types-name">
                        <span>{r.label}</span>
                        <Tags tags={r.tags} />
                      </span>
                      {r.error && <Hint>{r.error}</Hint>}
                    </td>
                    {valuesOf(r).map((v) => {
                      const bar = bars[r.id]?.[v.key];
                      return (
                        <td key={v.key}>
                          {v.value === null ? (
                            "–"
                          ) : (
                            <div className="ui-table-stack">
                              <Qty value={v.value} unit={v.unit} strong />
                              {bar !== undefined && <Meter value={bar} />}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td data-fit>{apply(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        {props.done && props.rows.length > 0 && (
          <Notice>
            Starting points from the presets, each tuned by simulation; ripple is the peak-to-peak wobble above F3. "Best line" can then smooth the one you pick. Over Xmax: use less power or a high-pass; noisy mouth: air over {props.portLimit} m/s.
          </Notice>
        )}
      </Stack>
    </Sheet>
  );
}
