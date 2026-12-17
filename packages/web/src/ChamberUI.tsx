/** One cabinet on Build: the host's chamber rows and section, and the chamber way's own card. */
import { useContext } from "react";
import { ChecksContext, IssueLine } from "./Checks.tsx";
import { SHELF_LIMIT, type Chamber } from "./chamber.ts";
import { Button, Card, Chip, Hint, Notice, RadioCards, Readout, Section, ValueRow } from "./ui/index.ts";
import { useUnits } from "./units.ts";
import type { ChamberShape } from "./speaker.ts";

/** A chamber with the names the screens use. */
export interface ChamberView {
  c: Chamber;
  /** "Mid", "Mid-bass". */
  name: string;
  /** The way whose box holds it: "Woofer". */
  host: string;
}

const mm = (x: number) => `${Math.round(x)}`;
const insideText = (c: Chamber) => `${mm(c.inside.w)} × ${mm(c.inside.h)} × ${mm(c.inside.d)} mm`;
const shapeText = (s: ChamberShape) => (s === "shelf" ? "Shelf" : "Box inside the box");

/** Inside parts: one row per chamber in this box, opening that way. */
export function ChamberRows(props: { chambers: ChamberView[]; onOpen: (way: number) => void }) {
  const { fmt } = useUnits();
  return (
    <>
      {props.chambers.map(({ c, name }) => (
        <div key={c.way}>
          <ValueRow label={`${name} chamber`}>
            <Button variant="ghost" size="sm" onClick={() => props.onOpen(c.way)} title={`Open the ${name}`}>
              −{fmt(c.takes_l, "vol", 1)} ›
            </Button>
          </ValueRow>
          <Hint className="chamber-hint">
            The {name}'s {fmt(c.vb_l, "vol", 1)}, its driver and the chamber's {c.shape === "shelf" ? (c.dividers === 1 ? "divider" : "dividers") : "walls"}.
          </Hint>
        </div>
      ))}
    </>
  );
}

/** The host's section for one chamber: shape, where, size, and what to fix. */
export function ChamberSection(props: { v: ChamberView; onShape: (shape: ChamberShape) => void; onVb: (vb_l: number) => void; onOpenLayout?: () => void }) {
  const { fmt } = useUnits();
  const { c, name } = props.v;
  const checks = useContext(ChecksContext);
  const suggested = <Chip tone="neutral">Suggested for this {name.toLowerCase()}</Chip>;
  // What the design would pick (chamber.ts): a box when a shelf would be far bigger than the box.
  const shelfNet = c.shape === "shelf" ? c.net_l : c.otherNet_l;
  const suggestion: ChamberShape = shelfNet > SHELF_LIMIT * c.vb_l ? "box" : "shelf";
  const topCm = (c.outer.y / 10).toFixed(1);
  const bottomCm = ((c.outer.y + c.outer.h) / 10).toFixed(1);
  const shelfTooBig = c.shape === "shelf" && c.net_l > SHELF_LIMIT * c.vb_l;
  return (
    <Section icon="chamber" title={`${name} chamber`} value={`${shapeText(c.shape)} · ${fmt(c.net_l, "vol", 1)}`}>
      <RadioCards<ChamberShape>
        legend="Shape"
        value={c.shape}
        onChange={props.onShape}
        options={[
          { value: "shelf", title: "Shelf", description: "Across the whole cabinet: one or two dividers, the chamber as wide and deep as the box", aside: suggestion === "shelf" ? suggested : undefined },
          { value: "box", title: "Box inside the box", description: `Its own walls round the ${name.toLowerCase()}: small chambers for small drivers`, aside: suggestion === "box" ? suggested : undefined },
        ]}
      />
      <Readout label="Where" value={c.shape === "shelf" ? `${topCm}–${bottomCm} cm from the top, round the ${name}` : `Round the ${name}, ${(c.centre.y / 10).toFixed(1)} cm from the top`} />
      <Readout label="Inside" value={insideText(c)} />
      <Readout label="Net" value={c.shape === "shelf" && shelfTooBig ? `${fmt(c.net_l, "vol", 1)} · the ${name}'s box is ${fmt(c.vb_l, "vol", 1)}` : `${fmt(c.net_l, "vol", 1)} · the ${name}'s box`} />
      <Readout label="Takes from this box" value={`${fmt(c.takes_l, "vol", 1)} with its ${c.shape === "shelf" ? (c.dividers === 1 ? "divider" : "dividers") : "walls"}`} />
      {c.warnings.map((w, n) => (
        <IssueLine key={w} id={`chamber:${checks?.wayIds[c.way] ?? c.way}:${n}`}>
          {shelfTooBig && /can't be smaller/.test(w) && (
            <>
              <Button variant="secondary" size="sm" onClick={() => props.onShape("box")}>
                Use a box inside the box
              </Button>
              <Button variant="ghost" size="sm" onClick={() => props.onVb(c.net_l)}>
                Make the {name}'s box {fmt(c.net_l, "vol", 1)}
              </Button>
            </>
          )}
        </IssueLine>
      ))}
      <Hint>
        {c.auto ? `Picked for this ${name.toLowerCase()}: ${c.shape === "box" ? `a shelf here would be ${fmt(c.otherNet_l, "vol", 1)}` : `a box inside the box would hold ${fmt(c.otherNet_l, "vol", 1)}`}. ` : ""}
        Walls as thick as the cabinet's. Move the {name} on the front (Front baffle, or Move drivers in Views) and the chamber follows.
      </Hint>
    </Section>
  );
}

