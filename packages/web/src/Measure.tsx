import { useState } from "react";
import {
  addedMassResult,
  fitImpedance,
  parseImpedance,
  type FitResult,
  type ImpedanceData,
  type TsValues,
} from "@sbg/engine";
import { Choose, Num } from "./components.tsx";
import { ActionRow, Button, Card, FileButton, Hint, Notice, Readout, Stack, Subheading } from "./ui/index.ts";

type CoilModel = "le" | "lr2";
/** L2R2 keeps fs, Qms and Qes from the fit around the resonance, so the T/S values don't depend on the coil model. */
const fit = (d: ImpedanceData, reDc: number, coil: CoilModel) =>
  fitImpedance(d, reDc > 0 ? reDc : undefined, { inductance: coil, holdTs: true });

export interface Measurement {
  name: string;
  data: ImpedanceData;
  fit: FitResult;
}

interface Props {
  measurement: Measurement | null;
  onMeasurement: (m: Measurement | null) => void;
  /** Hide the panel (and drop the measurement). */
  onClose: () => void;
  /** Current Sd, needed to turn an added-mass result into Vas. */
  sd_cm2: number | undefined;
  onUse: (ts: TsValues, coil: { le_mh: number; l2_mh: number; r2_ohm: number }) => void;
}

async function readFile(f: File): Promise<string> {
  return new TextDecoder("latin1").decode(await f.arrayBuffer());
}

/** A free-air sweep file, fitted with the default coil model; throws with the reason. */
export async function measurementOf(f: File): Promise<Measurement> {
  const data = parseImpedance(await readFile(f));
  return { name: f.name, data, fit: fit(data, 0, "lr2") };
}

const pct = (v: number) => `${(v * 100).toFixed(1)} %`;

/**
 * Load a free-air impedance sweep (DATS, REW, ARTA, … as .zma/.txt/.csv), fit the
 * T/S parameters, and optionally get Vas from a second sweep with added mass.
 */
export function MeasurePanel(props: Props) {
  const [reDc, setReDc] = useState(0);
  const [coil, setCoil] = useState<CoilModel>("lr2");
  const [msg, setMsg] = useState("");
  const [mass, setMass] = useState(20);
  const [massFit, setMassFit] = useState<FitResult | null>(null);
  const [sd, setSd] = useState<number | null>(null);
  const m = props.measurement;
  const sdUsed = sd ?? props.sd_cm2;

  const load = async (f: File) => {
    try {
      const data = parseImpedance(await readFile(f));
      props.onMeasurement({ name: f.name, data, fit: fit(data, reDc, coil) });
      setMassFit(null);
      setMsg("");
    } catch (e) {
      setMsg(`${f.name}: ${(e as Error).message}`);
    }
  };

  const refit = (re: number, c: CoilModel) => {
    setReDc(re);
    setCoil(c);
    if (m) props.onMeasurement({ ...m, fit: fit(m.data, re, c) });
  };

  const loadMass = async (f: File) => {
    try {
      // Only fs matters here, so the plain fit is enough.
      setMassFit(fitImpedance(parseImpedance(await readFile(f)), reDc > 0 ? reDc : undefined));
      setMsg("");
    } catch (e) {
      setMsg(`${f.name}: ${(e as Error).message}`);
    }
  };

  let added: ReturnType<typeof addedMassResult> | null = null;
  let addedErr = "";
  if (m && massFit) {
    try {
      added = addedMassResult(m.fit.fs, massFit.fs, mass, sdUsed);
    } catch (e) {
      addedErr = (e as Error).message;
    }
  }

  const use = () => {
    if (!m) return;
    const f = m.fit;
    const ts: TsValues = {
      fs: round(f.fs, 2),
      qms: round(f.qms, 3),
      qes: round(f.qes, 3),
      re: round(f.re, 2),
    };
    if (sdUsed !== undefined) ts.sd_cm2 = sdUsed;
    if (added) {
      ts.mms_g = round(added.mms_g, 2);
      if (added.vas_l === undefined) ts.cms_mm_per_n = round(added.cms_mm_per_n, 4);
    }
    const lr2 = f.l2_mh !== undefined && f.r2_ohm !== undefined;
    props.onUse(ts, {
      le_mh: round(f.le_mh, 3),
      l2_mh: lr2 ? round(f.l2_mh!, 3) : 0,
      r2_ohm: lr2 ? round(f.r2_ohm!, 2) : 0,
    });
  };

  return (
    <Card title="Measure from an impedance sweep">
      <Stack gap="3">
        <Hint>Load a free-air sweep from DATS, REW, ARTA, etc. (.zma, .txt or .csv: frequency, ohms and phase if you have it).</Hint>
        <>
          <Num help="DC resistance of the voice coil, measured with a meter (or the sweep's lowest value). The fit depends on it." label="Re (DC)" unit="Ω" value={reDc} min={0} onChange={(re) => refit(re, coil)} />
          <Choose<CoilModel>
            help="How the coil's inductance is modelled in the fit: Le + L2/R2 matches a real sweep better; Le only matches WinISD."
            helpOptions={false}
            label="Coil model"
            value={coil}
            options={[
              { value: "lr2", label: "Le + L2/R2", description: "Fits the whole sweep" },
              { value: "le", label: "Le only", description: "Like WinISD" },
            ]}
            onChange={(c) => refit(reDc, c)}
          />
        </>
        <Hint>
          Re (DC): optional, your meter&apos;s reading; leave at 0 to fit it. Le + L2/R2 follows the impedance rise of real voice coils up to 20 kHz; Fs, Qms and Qes come out
          the same either way.
        </Hint>
        <ActionRow>
          <FileButton accept=".zma,.txt,.csv,.dat,.frd" onFile={(f) => void load(f)}>
            {m ? "Load a different sweep" : "Load free-air sweep"}
          </FileButton>
          <Button variant="ghost" onClick={props.onClose}>
            Close
          </Button>
        </ActionRow>
        {msg && <Notice tone="warn">{msg}</Notice>}

        {m && (
          <>
            <div>
              <Readout label="Fs" value={`${m.fit.fs.toFixed(2)} Hz`} />
              <Readout label="Qms" value={m.fit.qms.toFixed(3)} />
              <Readout label="Qes" value={m.fit.qes.toFixed(3)} />
              <Readout label="Qts" value={m.fit.qts.toFixed(3)} />
              <Readout label="Re" value={`${m.fit.re.toFixed(2)} Ω`} note={reDc > 0 ? "(fixed)" : undefined} />
              <Readout label="Le" value={`${m.fit.le_mh.toFixed(3)} mH`} />
              {m.fit.l2_mh !== undefined && m.fit.r2_ohm !== undefined && (
                <>
                  <Readout label="L2" value={`${m.fit.l2_mh.toFixed(3)} mH`} />
                  <Readout label="R2" value={`${m.fit.r2_ohm.toFixed(2)} Ω`} />
                </>
              )}
              <Readout label="Fit error" value={pct(m.fit.rmsError)} tone={m.fit.rmsError > 0.05 ? "over" : undefined} />
            </div>
            <Hint>
              {m.name}: fitted {m.fit.range[0].toFixed(0)}–{m.fit.range[1].toFixed(0)} Hz using {m.fit.usedPhase ? "magnitude and phase" : "magnitude only"}. It&apos;s shown dashed on
              the impedance chart.
              {m.fit.rmsError > 0.05 && " The fit error is high: check the sweep is free-air and covers the resonance."}
            </Hint>

            <Subheading>Vas by added mass (optional)</Subheading>
            <>
              <Num help="Mass you added to the cone for the second sweep (grams). The drop in resonance gives Vas." label="Mass" unit="g" value={mass} onChange={setMass} />
              <Num help="Cone area used for Vas. Taken from the T/S values; type it if they're missing." label="Sd" unit="cm²" value={sdUsed ?? 0} min={0} onChange={(v) => setSd(v > 0 ? v : null)} />
            </>
            <ActionRow>
              <FileButton accept=".zma,.txt,.csv,.dat,.frd" onFile={(f) => void loadMass(f)}>
                {massFit ? "Load a different added-mass sweep" : "Load sweep with mass added"}
              </FileButton>
            </ActionRow>
            {massFit && added && (
              <Hint>
                Fs with mass {massFit.fs.toFixed(2)} Hz → Mms {added.mms_g.toFixed(1)} g, Cms {added.cms_mm_per_n.toFixed(3)} mm/N
                {added.vas_l !== undefined ? `, Vas ${added.vas_l.toFixed(1)} L` : ". Enter Sd to get Vas."}
              </Hint>
            )}
            {addedErr && <Notice tone="warn">{addedErr}</Notice>}

            <ActionRow align="end">
              <Button variant="primary" onClick={use}>
                Use these values
              </Button>
            </ActionRow>
            <Hint>
              Replaces the driver&apos;s Fs, Qms, Qes, Re and Le{m.fit.l2_mh !== undefined ? " (with L2 and R2)" : ""}
              {added ? ", and adds Mms from the added-mass test" : ""}. Without an added-mass sweep, the driver&apos;s Mms is kept and Vas follows from it and Sd: moving mass hardly
              changes from sample to sample or with break-in, while Vas changes with the suspension, as Fs does.
            </Hint>
          </>
        )}
      </Stack>
    </Card>
  );
}

const round = (v: number, digits: number) => Number(v.toFixed(digits));
