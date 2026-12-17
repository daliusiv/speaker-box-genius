import { useEffect, useState } from "react";
import { WayBadge } from "./AddWaySheet.tsx";
import { Icon } from "./Icon.tsx";
import type { Dxo, XsimRefusal, XsimResult } from "./formats/xsim.ts";
import { num as n, partText, refusalText, xsimSpeaker, type XsimSpeaker } from "./formats/xsimSpeaker.ts";
import type { AppState } from "./state.ts";
import { unzipCurveFiles } from "./zipCurves.ts";
import { Button, FieldRow, FileButton, Hint, Notice, Sheet } from "./ui/index.ts";

/** An XSim design read from a file, waiting for "Open as a new speaker". */
export interface XsimPending {
  fileName: string;
  dxo: Dxo;
  result: XsimResult | XsimRefusal;
}

/** Text files from what the user picked: files as they are, ZIPs opened (response and impedance files only). */
async function textsOf(files: File[]): Promise<{ name: string; text: string }[]> {
  const out: { name: string; text: string }[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      const all = unzipCurveFiles(new Uint8Array(await f.arrayBuffer()));
      const dec = new TextDecoder();
      for (const [name, bytes] of Object.entries(all)) out.push({ name: name.split("/").pop()!, text: dec.decode(bytes) });
    } else if (f.size < 2_000_000) out.push({ name: f.name, text: await f.text() });
  }
  return out;
}

const FILE_STATE = { inside: "✓", loaded: "✓", missing: "⚠", unreadable: "⚠" } as const;

/**
 * Open / Import → an XSim design: each way it found (parts, files, polarity, level, delay),
 * files it only names (load them, matched by name), notes, then "Open as a new speaker".
 * A circuit that doesn't fit says why, naming the parts.
 */
export function XsimImportSheet(props: { pending: XsimPending | null; onClose: () => void; onOpen: (s: AppState, texts: Record<string, string>) => void; onChooseAnother: () => void }) {
  const p = props.pending;
  const [picked, setPicked] = useState<{ name: string; text: string }[]>([]);
  const [built, setBuilt] = useState<XsimSpeaker | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setPicked([]), [p]);
  useEffect(() => {
    setBuilt(null);
    setError(null);
    if (!p || "reason" in p.result) return;
    let live = true;
    xsimSpeaker(p.dxo, p.result, picked).then(
      (b) => live && setBuilt(b),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [p, picked]);

  if (!p) return null;
  const refusal = "reason" in p.result ? p.result : null;
  const found = "reason" in p.result ? null : p.result;
  const parts = found ? found.ways.reduce((s, w) => s + w.network.length, 0) : p.dxo.parts.length;
  const missing = built?.missing ?? [];
  const sub = found ? `${found.ways.length} ways · ${parts} parts · amplifier ${n(p.dxo.vrms)} V` : `${p.dxo.drivers.length} driver${p.dxo.drivers.length === 1 ? "" : "s"} · ${parts} part${parts === 1 ? "" : "s"}`;

  return (
    <Sheet
      open
      onClose={props.onClose}
      title={`${p.fileName} · XSim`}
      className="way-source xsim-import"
      footer={
        refusal ? (
          <>
            <Hint>Nothing was changed.</Hint>
            <span className="add-way-actions">
              <Button onClick={props.onClose}>Close</Button>
              <Button variant="primary" onClick={props.onChooseAnother}>
                Choose another file
              </Button>
            </span>
          </>
        ) : (
          <>
            <Hint>{missing.length ? `${missing.length} file${missing.length > 1 ? "s" : ""} still missing: ${missing.join(", ")}.` : "Everything the design needs is in the file."}</Hint>
            <span className="add-way-actions">
              <Button onClick={props.onClose}>Cancel</Button>
              <Button variant="primary" disabled={!built} onClick={() => built && props.onOpen(built.state, built.texts)}>
                Open as a new speaker
              </Button>
            </span>
          </>
        )
      }
    >
      <p className="add-way-sub">{sub}</p>
      {refusal ? (
        <>
          <Notice tone="warn">
            <b>This crossover can't be opened as it is.</b> {refusalText(refusal)}
          </Notice>
          <Hint className="xsim-also">Also not supported: XSim sub-circuits, parts shared by two ways, and part shapes beyond one part in line or across, a Zobel, a trap or a notch per step.</Hint>
        </>
      ) : (
        <>
          <Hint className="xsim-intro">{missing.length ? "This design names files it doesn't contain. Load them and they're matched by name." : "Read from the XSim design. It opens as a new speaker; Undo brings this one back."}</Hint>
          <div className="way-source-files xsim-ways">
            {(built?.ways ?? []).map((w, i) => (
              <div className="way-source-file xsim-way" key={i}>
                <WayBadge role={w.role} />
                <span className="xsim-way-text">
                  <b>{w.name}</b>
                  <small>
                    {[
                      w.frd.name || "no response file",
                      w.drivers > 1 ? `${w.drivers} in ${w.wiring}` : null,
                      w.invert ? "polarity inverted" : "polarity normal",
                      w.levelDb ? `level ${w.levelDb > 0 ? "+" : "−"}${Math.abs(w.levelDb).toFixed(1)} dB` : null,
                      Math.abs(w.delayMm) >= 0.5 ? `delay ${(w.delayMm / 10).toFixed(1)} cm` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                  <small className="xsim-parts" title={w.network.length ? w.network.map(partText).join(" · ") : undefined}>
                    {w.network.length ? w.network.map(partText).join(" · ") : "No parts: straight from the amplifier"}
                  </small>
                </span>
                <span className="xsim-files">
                  {(["frd", "zma"] as const).map((k) => {
                    const f = w[k];
                    const bad = f.state === "missing" || f.state === "unreadable";
                    return (
                      <span key={k} className={bad ? "xsim-file-missing" : "xsim-file-ok"}>
                        {FILE_STATE[f.state]} {bad ? f.name || k.toUpperCase() : k.toUpperCase()}
                      </span>
                    );
                  })}
                </span>
              </div>
            ))}
          </div>
          {missing.length > 0 && (
            <>
              <FieldRow label="Missing files">
                {() => (
                  <FileButton accept=".frd,.zma,.txt,.zip" multiple onFiles={(fs) => void textsOf(fs).then((t) => setPicked((x) => [...x, ...t]))}>
                    <Icon name="upload" />
                    Load files…
                  </FileButton>
                )}
              </FieldRow>
              <Hint className="xsim-also">Several files or a .zip. Without them {missing.length > 1 ? "those ways open" : "that way opens"} with {missing.length > 1 ? "their" : "its"} parts only.</Hint>
            </>
          )}
          {built?.ways.some((w) => w.hilbert) && <Notice>XSim worked out {built.ways.filter((w) => w.hilbert).length > 1 ? "some drivers'" : `the ${built.ways.find((w) => w.hilbert)!.role}'s`} phase from the magnitude (Hilbert). Here it uses minimum phase too.</Notice>}
          {(built?.notes.length ?? 0) > 0 && (
            <ul className="ui-hint xsim-notes">
              {built!.notes.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          )}
          {error && <Notice tone="warn">{error}</Notice>}
        </>
      )}
    </Sheet>
  );
}
