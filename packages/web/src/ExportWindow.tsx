import { useEffect, useRef, useState } from "react";
import { cabinetBuilt } from "./sections.ts";
import { Button, ChoiceRail, FieldRow, FileButton, Hint, MenuSelect, Sheet, Stack, Subheading, Switch, TextField } from "./ui/index.ts";
import "./export-window.css";
import { Icon } from "./Icon.tsx";
import { bundle, downloadFile } from "./formats/download.ts";
import { EXPORT_FORMATS, exportFormat } from "./formats/registry.ts";
import { GROUPS, safeName, type ExportFormat } from "./formats/types.ts";
import type { Design } from "./sim.ts";
import type { AppState } from "./state.ts";
import { journeyShared } from "./journey.ts";
import { track } from "./telemetry.ts";
import type { EXPORT_FORMAT_IDS } from "./telemetrySchema.ts";
import { projectName } from "./formats/project.ts";

const MEMORY = "speaker-box-genius.export";

/** The last format and its chosen settings (selects only: names start fresh). Never let storage break the window. */
function remembered(): { format?: string; opts?: Record<string, Record<string, string>> } {
  try {
    return JSON.parse(localStorage.getItem(MEMORY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

function remember(format: string, opts: Record<string, Record<string, string>>) {
  try {
    localStorage.setItem(MEMORY, JSON.stringify({ format, opts }));
  } catch {
    /* private mode: just don't remember */
  }
}

/** Replace opens where Save was on a phone: a second tap this soon after the question opened (ms) is the first one's double tap, not an answer. */
const ASK_SETTLE_MS = 500;

const isSelectKey = (f: ExportFormat, key: string) => f.options?.some((o) => o.key === key && o.kind === "select");

/**
 * Save & Export: a list of formats (EXPORT_FORMATS) on the left, the chosen one's boxes and
 * settings on the right, one button. On phones the list is a row of pills above the settings.
 */
export function ExportWindow(props: {
  open: boolean;
  /** Pre-select a format (a button elsewhere in the app opened the window for it). */
  format?: string;
  onClose: () => void;
  state: AppState;
  designs: Design[];
  shareUrl: () => string;
  notify: (m: string) => void;
  /** A format with `pick`: the file chosen with its button (the window closes; the app opens what uses it). */
  onPick?: (formatId: string, file: File) => void;
  /** A format with `app` (Build's exports): the app runs it where it lives (the window closes). */
  onApp?: (formatId: string) => void;
}) {
  const { state } = props;
  const [formatId, setFormatId] = useState("json");
  const [opts, setOpts] = useState<Record<string, Record<string, string>>>({});
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  /** The question a format asks before it runs (Save in this browser over another project's save, #1152). */
  const [ask, setAsk] = useState<{ title: string; text: string; action: string } | null>(null);
  const askedAt = useRef(0);

  const listed = EXPORT_FORMATS.filter((x) => x.shown?.(state) ?? true);
  const f = listed.find((x) => x.id === formatId) ?? exportFormat("json") ?? listed[0]!;
  const boxes = state.designs.filter((d) => d.on);
  const why = (d: AppState["designs"][number]) => (f.supports ? f.supports(d, state) : true);

  // On opening: the asked-for (or last) format, its remembered settings, every box it can write.
  useEffect(() => {
    if (!props.open) return;
    const mem = remembered();
    const id = exportFormat(props.format ?? "")?.id ?? exportFormat(mem.format ?? "")?.id ?? "json";
    setFormatId(id);
    setOpts(mem.opts ?? {});
    setError("");
  }, [props.open, props.format]);

  // Phones: the chosen format's pill scrolled into view (the row is wider than the screen).
  useEffect(() => {
    if (!props.open) return;
    requestAnimationFrame(() => document.querySelector(".ui-rail-item[aria-checked=\"true\"]")?.scrollIntoView({ block: "nearest", inline: "center" }));
  }, [formatId, props.open]);

  useEffect(() => {
    setIds(boxes.filter((d) => why(d) === true).map((d) => d.id));
    setError("");
  }, [formatId, props.open]);

  const values = { ...(f.defaults?.(state) ?? {}), ...(opts[f.id] ?? {}) };
  const setValue = (key: string, v: string) => setOpts((o) => ({ ...o, [f.id]: { ...o[f.id], [key]: v } }));
  const picked = f.scope === "designs" ? ids.filter((id) => boxes.some((d) => d.id === id && why(d) === true)) : [];
  const fileCount = f.scope === "designs" && f.id !== "csv" ? picked.length * (f.filesPerDesign ?? 1) : 1;

  const run = (asked = false) => {
    const q = asked ? null : (f.confirm?.(state, values) ?? null);
    if (q) {
      askedAt.current = performance.now();
      return setAsk(q);
    }
    setAsk(null);
    const keep: Record<string, Record<string, string>> = {};
    for (const [k, o] of Object.entries(opts)) {
      const fm = exportFormat(k);
      if (fm) keep[k] = Object.fromEntries(Object.entries(o).filter(([key]) => isSelectKey(fm, key)));
    }
    remember(f.id, keep);
    if (f.app) {
      track("export_done", { format: f.id as (typeof EXPORT_FORMAT_IDS)[number], cabinet: cabinetBuilt(state) });
      journeyShared();
      props.onClose();
      return props.onApp?.(f.id);
    }
    const r = f.run({ state, designs: props.designs, shareUrl: props.shareUrl() }, picked, values);
    if (typeof r === "string") return setError(r);
    track("export_done", { format: f.id as (typeof EXPORT_FORMAT_IDS)[number], cabinet: cabinetBuilt(state) });
    journeyShared();
    if ("message" in r) {
      props.notify(r.message);
      return props.onClose();
    }
    const file = bundle(r.files, safeName(projectName(state)));
    downloadFile(file);
    props.notify(r.notes?.length ? `Saved ${file.name}. Not in it: ${r.notes.join("; ")}.` : `Saved ${file.name}.`);
    props.onClose();
  };

  const groups = Object.keys(GROUPS) as ExportFormat["group"][];
  const label = f.action ?? (fileCount > 1 ? `Download ${fileCount} files (.zip)` : "Download");

  return (
    <>
      <Sheet
        open={props.open}
        onClose={props.onClose}
        title="Save & Export"
        className="export-window"
        footer={
          f.pick ? (
            <FileButton variant="primary" accept={f.pick.accept} onFile={(file) => props.onPick?.(f.id, file)}>
              <Icon name="open" />
              {label}
            </FileButton>
          ) : (
            <Button variant="primary" className="export-go" onClick={() => run()} disabled={f.scope === "designs" && picked.length === 0}>
              <Icon name={f.action ? "save" : "download"} />
              {label}
            </Button>
          )
        }
      >
        <div className="export-grid">
          <ChoiceRail
            label="Format"
            value={f.id}
            groups={groups
              .filter((g) => listed.some((x) => x.group === g))
              .map((g) => ({ label: GROUPS[g], options: listed.filter((x) => x.group === g).map((x) => ({ value: x.id, label: x.label, icon: x.icon, detail: x.ext })) }))}
            onChange={setFormatId}
          />

          <Stack gap="4" className="format-pane">
            <div>
              <Subheading>
                {f.label} <span className="format-ext">{f.ext}</span>
              </Subheading>
              {f.help && <Hint>{f.help}</Hint>}
              {f.detail && <Hint>{f.detail(state)}</Hint>}
            </div>

            {f.scope === "designs" && (
              <div>
                <Subheading level={4}>Boxes</Subheading>
                {boxes.length === 0 && <Hint>No boxes are on.</Hint>}
                {boxes.map((d) => {
                  const ok = why(d);
                  return (
                    <FieldRow key={d.id} label={d.name} hint={ok === true ? undefined : ok}>
                      {(id) => (
                        <Switch
                          id={id}
                          disabled={ok !== true}
                          checked={ok === true && ids.includes(d.id)}
                          onChange={(on) => setIds((l) => (on ? [...l, d.id] : l.filter((x) => x !== d.id)))}
                        />
                      )}
                    </FieldRow>
                  );
                })}
              </div>
            )}

            {(f.optionsFor?.(state) ?? f.options)?.map((o) => (
              <FieldRow key={o.key} label={o.label} hint={o.help ? (o.kind === "select" ? o.help(values[o.key] ?? "") : o.help()) : undefined}>
                {(id) =>
                  o.kind === "select" ? (
                    <MenuSelect id={id} label={o.label} helpOptions={false} value={values[o.key] ?? ""} options={o.choices.map((c) => ({ value: c.value, label: c.text, short: c.short, description: c.line }))} onChange={(v) => setValue(o.key, v)} />
                  ) : (
                    <TextField
                      id={id}
                      autoFocus
                      value={values[o.key] ?? ""}
                      onChange={(e) => setValue(o.key, e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        // Or the same key press also clicks the question's focused Close.
                        e.preventDefault();
                        run();
                      }}
                    />
                  )
                }
              </FieldRow>
            ))}

            {error && (
              <p className="export-error" role="alert">
                {error}
              </p>
            )}
          </Stack>
        </div>
      </Sheet>
      <Sheet
        open={!!ask}
        onClose={() => setAsk(null)}
        title={ask?.title ?? ""}
        bottom
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsk(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => performance.now() - askedAt.current >= ASK_SETTLE_MS && run(true)}>
              {ask?.action}
            </Button>
          </>
        }
      >
        <p>{ask?.text}</p>
      </Sheet>
    </>
  );
}
