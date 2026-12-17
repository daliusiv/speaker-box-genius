import { Choose, Num } from "./components.tsx";
import type { AppState } from "./state.ts";
import { Section, helpEntries, HelpText } from "./ui/index.ts";

/** What each field of this row does: the fields' help and the row's ⓘ sheet (fields that only show after a choice too). */
const HELP: Record<string, string> = {
  "Filter": "A high-pass (subsonic) filter in front of the amplifier, on every design: it protects ported and PR boxes from over-excursion below tuning. Butterworth is maximally flat; Linkwitz-Riley is the usual crossover shape (−6 dB at the corner).",
  "Slope": "How steeply the filter cuts below its frequency: 12 dB/oct is gentle, 24 dB/oct protects a ported box much better.",
  "Freq": "Corner frequency of the high-pass (subsonic) filter, 5–500 Hz. A few Hz below a ported box's tuning keeps the cone from flapping below it.",
};

type HighPass = AppState["highPass"];

/** The corner's range: a subsonic filter, up to the bottom of a small satellite's band (more would cut the whole speaker). */
export const HP_MIN_HZ = 5;
export const HP_MAX_HZ = 500;
type HighPassType = HighPass["type"];

const TYPE: Record<HighPassType, string> = { butterworth: "Butterworth", "linkwitz-riley": "Linkwitz-Riley" };

/** What each field of the Low-pass row does (#1111). */
const LP_HELP: Record<string, string> = {
  "Filter": "A low-pass in front of the amplifier: the crossover in your receiver or the subwoofer's plate amplifier, so the charts and the DSP export show what the subwoofer is fed. Linkwitz-Riley 24 dB/oct is the usual receiver crossover (−6 dB at the corner).",
  "Slope": "How steeply the filter cuts above its frequency.",
  "Freq": "Corner frequency of the low-pass: where the receiver hands over to the main speakers, usually 80 Hz.",
};

/**
 * The high-pass (subsonic) filter in front of the amplifier, on every design; `low`: a subwoofer-only
 * speaker's input low-pass instead (#1111), the same fields.
 */
export function HighPassSection(props: { value: HighPass; onChange: (hp: HighPass) => void; low?: boolean }) {
  const hp = props.value;
  const help = props.low ? LP_HELP : HELP;
  return (
    <Section help={helpEntries(help)} icon={props.low ? "lowPass" : "highPass"} title={props.low ? "Low-pass" : "High-pass"} value={hp.on ? `${TYPE[hp.type]} ${hp.order * 6} dB/oct · ${hp.freq} Hz` : "Off"}>
      <Choose<HighPassType | "off">
        help={help["Filter"]}
        helpOptions={false}
        label="Filter"
        value={hp.on ? hp.type : "off"}
        options={[
          { value: "off", label: "Off" },
          { value: "butterworth", label: "Butterworth", description: "Maximally flat" },
          { value: "linkwitz-riley", label: "Linkwitz-Riley", short: "LR", description: "The usual crossover shape (−6 dB at the corner)" },
        ]}
        onChange={(type) =>
          props.onChange(type === "off" ? { ...hp, on: false } : { ...hp, on: true, type, order: type === "linkwitz-riley" && hp.order % 2 ? hp.order + 1 : hp.order })
        }
      />
      {hp.on && (
        <>
          <Choose<number>
            help={help["Slope"]}
            helpOptions={false}
            label="Slope"
            value={hp.order}
            options={(hp.type === "butterworth" ? [1, 2, 3, 4] : [2, 4]).map((o) => ({ value: o, label: `${o * 6} dB/oct` }))}
            onChange={(order) => props.onChange({ ...hp, order })}
          />
          <Num help={help["Freq"]} label="Freq" unit="Hz" min={HP_MIN_HZ} max={HP_MAX_HZ} value={hp.freq} onChange={(freq) => props.onChange({ ...hp, freq })} />
        </>
      )}
      {!hp.on && !props.low && <HelpText text="A subsonic filter protects ported and PR boxes from over-excursion below tuning." />}
    </Section>
  );
}
