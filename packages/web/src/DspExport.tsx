import { useState } from "react";
import { Choose } from "./components.tsx";
import { Button, Card, Section } from "./ui/index.ts";
import { DSP_FORMATS, DSP_RATES, dspContents, dspFileFor, eqElsewhere, type DspFormat } from "./dspExport.ts";
import type { AppState } from "./state.ts";

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Download the high-pass, low-pass and EQ as biquads for a DSP or PC equaliser. `designId`: System's Input
 * card (the box in the speaker's filters, no picker), drawn as a section of that card.
 */
export function DspExportPanel(props: { state: AppState; notify: (msg: string) => void; designId?: string; section?: boolean }) {
  const { state } = props;
  const [format, setFormat] = useState<DspFormat>("apo");
  const [fs, setFs] = useState(48000);
  const designs = state.designs.filter((d) => d.on);
  const [pick, setPick] = useState("");
  const designId = props.designId ?? (designs.some((d) => d.id === pick) ? pick : (designs[0]?.id ?? ""));
  const holds = dspContents(state, designId);
  const elsewhere = eqElsewhere(state, designId);
  if (designs.length === 0) return null;

  const download = () => {
    const out = dspFileFor(state, designId, format, fs);
    if (typeof out === "string") return props.notify(out);
    const url = URL.createObjectURL(new Blob([out.text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = out.name;
    a.click();
    URL.revokeObjectURL(url);
    props.notify(`Saved ${out.name}.`);
  };

  const body = (
      <>
        {props.designId === undefined && designs.length > 1 && (
          <Choose<string> help="EQ can be aimed at one design, so the filters are exported per design."
            helpOptions={false}
            label="Design"
            value={designId}
            options={designs.map((d) => ({ value: d.id, label: d.name }))}
            onChange={setPick}
          />
        )}
        <Choose<DspFormat> help={DSP_FORMATS.find((f) => f.value === format)!.help} helpOptions={false} label="Format" value={format} options={DSP_FORMATS.map((f) => ({ value: f.value, label: f.text, short: f.short, description: f.line }))} onChange={setFormat} />
        <Choose<number> help="The coefficients only fit the sample rate they were made for: use your DSP's."
          helpOptions={false}
          label="Sample rate"
          value={fs}
          options={DSP_RATES.map((r) => ({ value: r, label: `${r / 1000} kHz` }))}
          onChange={setFs}
        />
      <p className="hint">
        {holds
          ? `${capital(holds)} as biquads. ${format === "apo" || format === "camilla" ? "A gain cut in front keeps any boost from clipping. " : ""}Not in it: ${elsewhere ? "the EQ for another box, " : ""}the passive crossover (that's parts, not DSP), and room gain and baffle step (the room and cabinet do those).`
          : elsewhere
            ? "The EQ above is for another box, not the one in the speaker."
            : "Turn on the high-pass or add EQ above to export it."}
      </p>
      <div className="sg-actions">
        <Button variant={props.section ? "secondary" : "primary"} icon="download" disabled={!holds} onClick={download}>
          Download
        </Button>
      </div>
      </>
  );
  if (props.section)
    return (
      <Section icon="download" title="DSP export" value={holds ? DSP_FORMATS.find((f) => f.value === format)!.text : "Nothing to export"}>
        {body}
      </Section>
    );
  return (
    <Card title="Export to DSP" flush>
      <div className="sg-body">{body}</div>
    </Card>
  );
}
