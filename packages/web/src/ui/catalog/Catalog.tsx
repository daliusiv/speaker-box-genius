import { Icon } from "../../Icon.tsx";
import { useRef, useState, type ReactNode } from "react";
import tokens from "../tokens.json";
import { NumberBox } from "../NumberBox.tsx";
import { MenuBase } from "../Menu.tsx";
import { Logo } from "../../Logo.tsx";
import { WAY_COLOR } from "../../wayStyle.ts";
import { ActionRow, Button, ColumnTitle, FileButton, Frame, IconCount, Meter, OkMark, Qty, RowCard, StatBoxes, Stats, ButtonLink, InlineFields, InlineSep, Split, Card, CardHead, cardMenu, Chip, ChoiceRail, ChipGroup, collectHelpGroups, CompactField, Dot, FieldButton, FoldRow, TextButton, IssueBadge, IssueLineView, IssueMarker, IssueRowButton, FieldRow, Hint, Brand, LinkGroup, LinkRow, ListRow, Menu, SrOnly, MenuSelect, MiniResponse, Notice, NoticeFold, NumberField, Popover, RadioCards, Readout, ScrollFade, Section, Segmented, useOneOpen, useFoldMemory, Sheet, HelpSheet, type HelpGroup, Slider, Stack, Stepper, Subheading, Switch, TextField, Tile, TileGrid, ToggleGroup, Tooltip, ValueRow } from "../index.ts";

/**
 * /ui/: every component in every state, on the app's own stylesheets. It is the reference for
 * reviews and mockups, and Playwright screenshots it at 390 and 1280 px (e2e/ui.spec.ts).
 */
export function Catalog() {
  return (
    <main className="cat">
      <header className="cat-head">
        <h1>UI kit</h1>
        <p>Speaker Box Genius components and tokens. Use these, not raw elements; values come from tokens only.</p>
        <nav className="cat-nav" aria-label="Sections">
          {SECTIONS.map((s) => (
            <a key={s} href={`#${slug(s)}`}>
              {s}
            </a>
          ))}
        </nav>
      </header>
      <Tokens />
      <Buttons />
      <Fields />
      <Choices />
      <Sections />
      <Overlays />
      <Feedback />
      <Layout />
      <Recipe />
      <Additions />
      <DropdownOptions />
      <Results />
    </main>
  );
}

const SECTIONS = ["Tokens", "Buttons", "Fields", "Choices", "Sections", "Overlays", "Feedback", "Layout", "Panel recipe", "Markers, menus and help", "Dropdown options", "Results and tables"];
const slug = (s: string) => s.toLowerCase().replace(/,/g, "").replace(/\s+/g, "-");

function Block(props: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="cat-block" id={slug(props.title)} aria-labelledby={`${slug(props.title)}-h`}>
      <h2 id={`${slug(props.title)}-h`}>{props.title}</h2>
      {props.note && <p className="cat-note">{props.note}</p>}
      <div className="cat-grid">{props.children}</div>
    </section>
  );
}

function Specimen(props: { name: string; children: ReactNode }) {
  return (
    <div className="cat-specimen">
      <h3>{props.name}</h3>
      <div className="cat-specimen-body">{props.children}</div>
    </div>
  );
}

function Tokens() {
  return (
    <Block title="Tokens" note="Edit src/ui/tokens.json, then run pnpm tokens.">
      <Specimen name="Space (4 px grid)">
        {Object.entries(tokens.space).map(([k, v]) => (
          <div className="cat-token" key={k}>
            <span className="cat-bar" style={{ width: v }} />
            <code>--space-{k}</code>
            <span data-numeric>{v} px</span>
          </div>
        ))}
      </Specimen>
      <Specimen name="Type">
        {Object.entries(tokens.text).map(([k, v]) => (
          <div className="cat-token" key={k} style={{ fontSize: `var(--text-${k})` }}>
            <span>Fs 30.0 Hz</span>
            <code>--text-{k}</code>
            <span data-numeric>{typeof v === "number" ? `${v} px` : `${v.default} px · touch ${v.touch} px`}</span>
          </div>
        ))}
      </Specimen>
      <Specimen name="Radius">
        <div className="cat-row">
          {Object.entries(tokens.radius).map(([k, v]) => (
            <span className="cat-radius" key={k} style={{ borderRadius: v }}>
              <code>{k}</code>
            </span>
          ))}
        </div>
      </Specimen>
      <Specimen name="Colour">
        <div className="cat-swatches">
          {Object.entries(tokens.color).map(([k, v]) => (
            <span className="cat-swatch" key={k}>
              <span style={{ background: v }} />
              <code>--{k}</code>
            </span>
          ))}
        </div>
      </Specimen>
    </Block>
  );
}

function Buttons() {
  const [locked, setLocked] = useState(true);
  return (
    <Block title="Buttons" note="One primary per screen. Secondary by default; ghost for quiet actions in a row; icon-only needs a label.">
      <Specimen name="Variants">
        <div className="cat-row">
          <Button variant="primary" icon="share">
            Share
          </Button>
          <Button>Fill from…</Button>
          <Button variant="ghost" icon="external">
            Specs
          </Button>
          <Button variant="danger" icon="trash">
            Delete
          </Button>
        </div>
      </Specimen>
      <Specimen name="Sizes, icon-only, disabled">
        <div className="cat-row">
          <Button size="sm">Small</Button>
          <Button icon="plus">Add a box</Button>
          <Button variant="ghost" icon="trash" label="Clear all T/S values" />
          <Button variant="ghost" size="sm" icon="close" label="Close" />
          <Button disabled>Disabled</Button>
        </div>
      </Specimen>
      <Specimen name="Stays on (a part's lock)">
        <div className="cat-row">
          <Button variant="ghost" icon={locked ? "lock" : "unlock"} label="Lock C1" toggled={locked} onClick={() => setLocked(!locked)} />
          <Button variant="ghost" icon="unlock" label="Lock L1" toggled={false} />
        </div>
      </Specimen>
      <Specimen name="Text buttons (in a sentence or a cell)">
        <p className="cat-row">
          At 1 W the cone barely moves. <TextButton onClick={() => {}}>Show at the rated 250 W</TextButton>
        </p>
        <div className="cat-row">
          <TextButton tone="over" onClick={() => {}}>
            ⚠ Xmax ›
          </TextButton>
          <TextButton tone="warn" onClick={() => {}}>
            Xmax &lt;25 Hz ›
          </TextButton>
          <TextButton tone="inherit" onClick={() => {}}>
            +3.1 dB
          </TextButton>
        </div>
      </Specimen>
    </Block>
  );
}

function Fields() {
  const [fs, setFs] = useState<number | undefined>(30);
  const [xmax, setXmax] = useState<number | undefined>(12);
  const [drivers, setDrivers] = useState(1);
  return (
    <Block title="Fields" note="Label left, control right, one right edge. Units sit inside the box; numbers are right-aligned tabular figures.">
      <Specimen name="Number field states">
        <FieldRow label="Fs">{(id) => <NumberField id={id} value={fs} unit="Hz" state="typed" onChange={setFs} />}</FieldRow>
        <FieldRow label="Qts">{(id) => <NumberField id={id} value={undefined} placeholder="0.371" state="calculated" onChange={() => {}} />}</FieldRow>
        <FieldRow label="Xmax" hint="One-way linear excursion from the datasheet.">
          {(id) => <NumberField id={id} value={xmax} unit="mm" onChange={setXmax} />}
        </FieldRow>
        <FieldRow label="Vb">{(id) => <NumberField id={id} value={-4} unit="L" min={0} onChange={() => {}} />}</FieldRow>
      </Specimen>
      <Specimen name="Field button (opens a picker)">
        <FieldButton icon="search" value="Browse 2,163 drivers" count="2,163" onClick={() => {}} />
        <FieldButton value="RSS265HF-4" detail={'Dayton Audio · 10" · 4 Ω'} onClick={() => {}} />
        <FieldButton value="Dayton Audio RSS390HF-4 10-inch Reference HF Subwoofer, 4 ohm, very long name" onClick={() => {}} />
        <FieldButton value="Loading RSS390HF-4…" busy onClick={() => {}} />
      </Specimen>
      <Specimen name="Compact fields (a grid of values: T/S)">
        <div className="cat-compact">
          <CompactField label="Fs" value="25.6" unit="Hz" state="typed" onChange={() => {}} onClear={() => {}} />
          <CompactField label="Qts" value="" placeholder="0.371" state="calculated" onChange={() => {}} />
          <CompactField label="Vas" value="1.9 ft³" unit="L" state="typed" problem onChange={() => {}} />
          <CompactField label="Re" value="" placeholder="–" unit="Ω" state="calculated" onChange={() => {}} />
        </div>
      </Specimen>
      <Specimen name="Text field">
        <TextField type="search" icon="search" placeholder="Search 1,613 drivers" aria-label="Search" />
        <TextField defaultValue="Dayton Audio DSA215-8" aria-label="Name" />
      </Specimen>
      <Specimen name="Slider">
        <FieldRow label="Power">{(id) => <Slider id={id} min={0} max={4} step={0.01} defaultValue={2} aria-valuetext="100 W" />}</FieldRow>
      </Specimen>
      <Specimen name="Stepper, select, readout">
        <FieldRow label="Number of drivers">{(id) => <Stepper id={id} label="Number of drivers" value={drivers} onChange={setDrivers} />}</FieldRow>
        <FieldRow label="Port shape">
          {(id) => (
            <MenuSelect
              id={id}
              label="Port shape"
              value="round"
              options={[
                { value: "round", label: "Round tube" },
                { value: "slot", label: "Slot" },
              ]}
              onChange={() => {}}
            />
          )}
        </FieldRow>
        <Readout label="Amp load (min)" value="3.45 Ω @ 195 Hz" />
        <Readout label="Port speed" value="21.4 m/s" tone="over" />
        <Readout label="Qtc" value="0.57" note="(Qts 0.37, +53 %)" />
      </Specimen>
    </Block>
  );
}

function Choices() {
  const [loading, setLoading] = useState<"standard" | "isobaric">("standard");
  const [coil, setCoil] = useState<"le" | "semi">("le");
  const [cap, setCap] = useState(false);
  const [hp, setHp] = useState(true);
  const [use, setUse] = useState<"home" | "car">("home");
  const [format, setFormat] = useState<"project" | "csv" | "wpr" | "frd">("project");
  const [scale, setScale] = useState<"relative" | "absolute">("relative");
  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState({ phase: true, nulls: false, targets: false });
  const [compared, setCompared] = useState<"none" | "before" | "v1">("before");
  const flip = (k: keyof typeof shown) => () => setShown({ ...shown, [k]: !shown[k] });
  return (
    <Block title="Choices" note="Segmented for 2–4 short options; radio cards (a quiet list; boxed cards for big choices) when each option needs a line; switches apply at once; tiles for a few big ways in, each one tap; a choice rail for one of many grouped options.">
      <Specimen name="Segmented and switch">
        <FieldRow label="Loading">
          {(id) => (
            <Segmented
              id={id}
              label="Loading"
              value={loading}
              options={[
                { value: "standard", label: "Normal" },
                { value: "isobaric", label: "Isobaric" },
              ]}
              onChange={setLoading}
            />
          )}
        </FieldRow>
        <FieldRow label="Series capacitor">{(id) => <Switch id={id} checked={cap} onChange={setCap} />}</FieldRow>
        <FieldRow label="High-pass filter">{(id) => <Switch id={id} checked={hp} onChange={setHp} />}</FieldRow>
      </Specimen>
      <Specimen name="In a chart header: an on/off is a chip, a one-of choice a pill">
        <div className="cat-row">
          <Chip pressed={editing} onClick={() => setEditing(!editing)}>
            Edit
          </Chip>
          <Segmented
            variant="pill"
            label="SPL scale"
            value={scale}
            options={[
              { value: "relative", label: "Relative" },
              { value: "absolute", label: "dB SPL" },
            ]}
            onChange={setScale}
          />
        </div>
      </Specimen>
      <Specimen name="In a chart header: several on/offs joined, in the pill's look">
        <ToggleGroup
          label="Chart options"
          items={[
            { key: "phase", label: "Phase", pressed: shown.phase, onToggle: flip("phase") },
            { key: "nulls", label: "Reverse nulls", pressed: shown.nulls, onToggle: flip("nulls") },
            { key: "targets", label: "Targets", pressed: shown.targets, onToggle: flip("targets") },
          ]}
        />
      </Specimen>
      <Specimen name="The same with a list as its last segment">
        <ToggleGroup
          label="Chart options with a list"
          items={[
            { key: "phase", label: "Phase", pressed: shown.phase, onToggle: flip("phase") },
            { key: "targets", label: "Targets", pressed: shown.targets, onToggle: flip("targets") },
          ]}
          menuOn={compared !== "none"}
          menu={
            <MenuSelect<"none" | "before" | "v1">
              look="header"
              label="Compare"
              helpOptions={false}
              value={compared}
              options={[
                { value: "none", label: "None", short: "Compare" },
                { value: "before", label: "Before tune", description: "LR4 at 2.2 kHz · 9 parts" },
                { value: "v1", label: "Variant 1", description: "LR2 at 2.2 kHz · 6 parts" },
              ]}
              onChange={setCompared}
            />
          }
        />
      </Specimen>
      <Specimen name="Radio cards">
        <RadioCards
          legend="Coil model"
          value={coil}
          options={[
            { value: "le", title: "Le (+ L2/R2)", description: "Datasheet values", aside: <Chip>Default</Chip> },
            { value: "semi", title: "Semi-inductance", description: "Fitted, like Hornresp" },
          ]}
          onChange={setCoil}
        />
      </Specimen>
      <Specimen name="Choice rail">
        <ChoiceRail
          label="Format"
          value={format}
          onChange={setFormat}
          groups={[
            { label: "Project", options: [{ value: "project", label: "Project file", icon: "file", detail: ".sbgenius" }] },
            {
              label: "Simulators",
              options: [
                { value: "csv", label: "Spreadsheet", icon: "table", detail: ".csv" },
                { value: "wpr", label: "WinISD project", icon: "chart", detail: ".wpr" },
              ],
            },
            { label: "Crossover tools", options: [{ value: "frd", label: "Driver on baffle", icon: "speaker", detail: ".frd" }] },
          ]}
        />
      </Specimen>
      <Specimen name="Tiles">
        <TileGrid>
          <Tile icon={<Icon name="speaker" size={28} />} title="Home speaker" pressed={use === "home"} onClick={() => setUse("home")}>
            A bookshelf or floor-standing box
          </Tile>
          <Tile icon={<Icon name="box" size={28} />} title="Car subwoofer" pressed={use === "car"} onClick={() => setUse("car")}>
            In the boot, with cabin gain
          </Tile>
          <Tile icon={<Icon name="eye" size={28} />} title="Explore a demo" quiet onClick={() => {}}>
            A lesser choice, set apart
          </Tile>
        </TileGrid>
      </Specimen>
      <Specimen name="Radio cards, card variant">
        <RadioCards
          legend="Coil model"
          variant="card"
          value={coil}
          options={[
            { value: "le", title: "Le (+ L2/R2)", description: "Datasheet values", aside: <Chip>Default</Chip> },
            { value: "semi", title: "Semi-inductance", description: "Fitted, like Hornresp" },
          ]}
          onChange={setCoil}
        />
      </Specimen>
    </Block>
  );
}

function Sections() {
  const [fold, setFold] = useState(true);
  const [shown, setShown] = useState(true);
  const [boxOpen, setBoxOpen] = useState(true);
  const [inSpeaker, setInSpeaker] = useState(false);
  const ways = useOneOpen<string>("w");
  return (
    <Block title="Sections" note="One collapsible row each; the value says what's inside while closed.">
      <Specimen name="One open at a time (useOneOpen), a lead in place of the icon, a Checks mark, subheadings with a divider and an action">
        <div className="cat-flush">
          <Section lead={<span className="way-badge" style={{ ["--way-color" as string]: WAY_COLOR.tweeter }}>T</span>} title="Tweeter" value="No box" {...ways.row("t")}>
            <Subheading>Driver</Subheading>
            <FieldRow label="From top">{(id) => <NumberField id={id} value={8} unit="cm" onChange={() => {}} />}</FieldRow>
          </Section>
          <Section lead={<span className="way-badge" style={{ ["--way-color" as string]: "#5aa2ec" }}>W</span>} title="Woofer" value="Box inside · 15 L" {...ways.row("w")}>
            <Subheading>Driver</Subheading>
            <FieldRow label="From top">{(id) => <NumberField id={id} value={52.4} unit="cm" onChange={() => {}} />}</FieldRow>
            <Subheading divider action={<Button variant="ghost" size="sm" icon="external" label="Open the woofer's box" />}>
              Box
            </Subheading>
            <FieldRow label="Vb">{(id) => <NumberField id={id} value={15} unit="L" onChange={() => {}} />}</FieldRow>
          </Section>
          <Section
            lead={<span className="way-badge" style={{ ["--way-color" as string]: "#62c593" }}>MB</span>}
            title="Mid-bass"
            value="Least 2.3 L of 0.8 L"
            mark={<IssueMarker tone="warn" label="The mid-bass's 0.8 L can't be built behind its driver: show in Checks" onClick={() => {}} />}
            {...ways.row("mb")}
          >
            <Hint>Opening this row closes the others.</Hint>
          </Section>
        </div>
      </Specimen>
      <Specimen name="Closed and open">
        <div className="cat-flush">
          <Section icon="signal" title="Large signal" value="Xmax 12 mm · Pe 250 W">
            <FieldRow label="Xmax">{(id) => <NumberField id={id} value={12} unit="mm" onChange={() => {}} />}</FieldRow>
          </Section>
          <Section icon="circuit" title="Wiring" value="Normal · single coil · 4 Ω" open>
            <FieldRow label="Znom">{(id) => <NumberField id={id} value={4} unit="Ω" onChange={() => {}} />}</FieldRow>
            <Readout label="Amp load (min)" value="3.45 Ω @ 195 Hz" />
          </Section>
        </div>
      </Specimen>
      <Specimen name="Fold row">
        <FoldRow open={fold} onToggle={() => setFold(!fold)}>
          <Dot color="var(--accent)" />
          <span>3 boxes · F3 28–58 Hz</span>
        </FoldRow>
        {fold && <Hint>What it folds sits under it.</Hint>}
      </Specimen>
      <Specimen name="Card head (a band like a section row: lead, title, actions, chevron)">
        <section className="ui-card">
          <CardHead
            lead={<Dot color="var(--accent)" size="md" on={shown} onToggle={() => setShown(!shown)} label="Show Ported on the charts" title={shown ? "Showing on the charts: click to hide" : "Hidden from the charts: click to show"} />}
            title="Ported"
            sub={boxOpen ? undefined : "60 L · Fb 30 Hz · F3 28 Hz"}
            actions={
              <>
                {inSpeaker ? (
                  <Chip tone="accent">In the speaker</Chip>
                ) : (
                  <Button variant="ghost" icon="toSpeaker" label="Use this box in the speaker" title="Use this box in the speaker" onClick={() => setInSpeaker(true)} />
                )}
                <Menu label="More for Ported" icon="more" iconOnly align="end" items={[{ label: "Duplicate", onSelect: () => {} }]} />
              </>
            }
            fold={{ open: boxOpen, onToggle: () => setBoxOpen(!boxOpen), label: boxOpen ? "Fold Ported" : "Open Ported" }}
          />
          {boxOpen && (
            <div className="ui-card-body">
              <Readout label="Vb" value="60.0 L" />
            </div>
          )}
          {boxOpen && (
            <Section icon="stuffing" title="Stuffing" value="None">
              <Hint>Lines up with the head: same icon and chevron columns.</Hint>
            </Section>
          )}
        </section>
      </Specimen>
    </Block>
  );
}

function Overlays() {
  const [sheet, setSheet] = useState(false);
  const [bottom, setBottom] = useState(false);
  const [pop, setPop] = useState(false);
  return (
    <Block title="Overlays" note="Menus for 2+ secondary actions; sheets are full screen on phones; tooltips hold short notes.">
      <Specimen name="Menu (open)">
        <div className="cat-menu-room">
          <Menu
            label="Fill from"
            defaultOpen
            items={[
              { label: "Paste from datasheet…", onSelect: () => {} },
              { label: "Measure from an impedance sweep (.zma)…", onSelect: () => {} },
              { kind: "separator" },
              { label: "WinISD or OpenISD file…", onSelect: () => {} },
            ]}
          />
        </div>
      </Specimen>
      <Specimen name="Choice menu (open): a unit switch on phones">
        <div className="cat-menu-room">
          <Menu
            label="N"
            ariaLabel="Show: Force"
            variant="ghost"
            defaultOpen
            items={[
              { label: "Excursion", detail: "mm", checked: false, onSelect: () => {} },
              { label: "Velocity", detail: "m/s", checked: false, onSelect: () => {} },
              { label: "Acceleration", detail: "g", checked: false, onSelect: () => {} },
              { label: "Force", detail: "N", checked: true, onSelect: () => {} },
            ]}
          />
        </div>
      </Specimen>
      <Specimen name="Icon menu, tooltip, sheet">
        <div className="cat-row">
          <Menu label="Driver tools" icon="wrench" iconOnly items={[{ label: "Export WinISD .wdr…", onSelect: () => {} }]} />
          <Tooltip label="Peak values">Peaks are taken above 20 Hz for every box.</Tooltip>
          <Button onClick={() => setSheet(true)}>Open sheet</Button>
        </div>
        <Sheet open={sheet} onClose={() => setSheet(false)} title="T/S parameters" footer={<Button variant="primary" onClick={() => setSheet(false)}>Done</Button>}>
          <FieldRow label="Fs">{(id) => <NumberField id={id} value={30} unit="Hz" state="typed" onChange={() => {}} />}</FieldRow>
        </Sheet>
      </Specimen>
      <Specimen name="ScrollFade: a window's content fades at the bottom while there is more below">
        <div className="cat-scroll">
          <div className="cat-scroll-body" tabIndex={0} role="group" aria-label="Scrolling content">
            {[25, 30, 35, 40, 45, 50].map((fs) => (
              <Readout key={fs} label="Fs" value={`${fs} Hz`} />
            ))}
          </div>
          <ScrollFade />
        </div>
      </Specimen>
      <Specimen name="Popover: live settings under their button; on phones a bottom sheet">
        <div className="cat-menu-room cat-row">
          <Popover
            open={pop}
            onClose={() => setPop(false)}
            label="Program signal"
            align="start"
            trigger={(id) => (
              <Button variant="ghost" icon="wave" aria-expanded={pop} aria-controls={pop ? id : undefined} onClick={() => setPop((v) => !v)}>
                Program: Pink noise 6 dB ▾
              </Button>
            )}
          >
            <FieldRow label="Crest factor">{(id) => <NumberField id={id} value={6} unit="dB" onChange={() => {}} />}</FieldRow>
            <FieldRow label="Target SPL">{(id) => <NumberField id={id} value={105} unit="dB" onChange={() => {}} />}</FieldRow>
          </Popover>
          <Button onClick={() => setBottom(true)}>Open bottom sheet</Button>
        </div>
        <Sheet bottom open={bottom} onClose={() => setBottom(false)} title="Program signal" footer={<Button variant="primary" onClick={() => setBottom(false)}>Done</Button>}>
          <FieldRow label="Crest factor">{(id) => <NumberField id={id} value={6} unit="dB" onChange={() => {}} />}</FieldRow>
        </Sheet>
      </Specimen>
    </Block>
  );
}

function Feedback() {
  const [on, setOn] = useState(true);
  const [rowOpen, setRowOpen] = useState(false);
  return (
    <Block title="Feedback" note="Colour is never the only cue: tones carry an icon or words.">
      <Specimen name="Chips">
        <div className="cat-row">
          <Chip>EBP 75 · Qts 0.37</Chip>
          <Chip tone="accent">Selected</Chip>
          <Chip tone="warn">Near Xmax</Chip>
          <Chip tone="over">Over Xmax</Chip>
          <Chip pressed={on} onClick={() => setOn(!on)}>
            1 W
          </Chip>
        </div>
      </Specimen>
      <Specimen name="Notices">
        <Notice>Values you type are never overwritten.</Notice>
        <Notice tone="warn">Still needed to simulate: Sd.</Notice>
        <Notice tone="over">Port speed 21.4 m/s is over the 17 m/s limit.</Notice>
        <NoticeFold more="The port is also a pipe open at both ends; it resonates at about 531 Hz." actions={<Button size="sm" variant="ghost">Change Length →</Button>}>
          Pipe resonance 531 Hz
        </NoticeFold>
      </Specimen>
      <Specimen name="Issues (Checks)">
        <div className="cat-row">
          <IssueMarker tone="over" label="Over: show in Checks" onClick={() => {}} />
          <IssueMarker tone="warn" label="Worth a look: show in Checks" onClick={() => {}} />
          <IssueMarker tone="missing" label="Missing data: show in Checks" onClick={() => {}} />
          <IssueMarker tone="accepted" label="Accepted: show in Checks" onClick={() => {}} />
          <IssueBadge tone="over" count={3} label="Checks: 3 open" onClick={() => {}} />
        </div>
        <IssueLineView tone="warn" marker={<IssueMarker tone="warn" label="Near Xmax: show in Checks" onClick={() => {}} />} text="Near Xmax · 92 %" onOpen={() => {}} />
        <div className="ck-row" data-tone="over">
          <IssueRowButton
            tone="over"
            title="Port air too fast"
            where={
              <span className="s">
                <Dot color="var(--accent)" />
                <span>Woofer · Ported · at 28 Hz</span>
              </span>
            }
            value="49.0 m/s · 288 %"
            open={rowOpen}
            onToggle={() => setRowOpen(!rowOpen)}
          />
        </div>
      </Specimen>
    </Block>
  );
}

function Layout() {
  const [preset, setPreset] = useState("qw");
  return (
    <Block title="Layout" note="Screens are assembled from these, not styled: a screen's own CSS only places things.">
      <Specimen name="Value rows, a field and its action">
        <Stack gap="2">
          <ValueRow label="Length">182 cm</ValueRow>
          <ValueRow label="Volume">54.1 L</ValueRow>
          <ValueRow label="Driver">
            <ButtonLink href="#layout">Dayton Audio RSS265HF-4</ButtonLink>
          </ValueRow>
          <ValueRow label="Response">
            <Chip>Simulated</Chip>
            <Button variant="ghost" size="sm">
              Change…
            </Button>
          </ValueRow>
          <FieldRow label="Tune to">{(id) => <NumberField id={id} value={38} unit="Hz" onChange={() => {}} />}</FieldRow>
          <ActionRow align="end">
            <Button size="sm">Set line length</Button>
          </ActionRow>
          <ValueRow label="Port speed" tone="over">
            21.4 m/s
          </ValueRow>
        </Stack>
      </Specimen>
      <Specimen name="Chip group, subheading, hint, links">
        <Stack>
          <ChipGroup label="Presets">
            {[
              ["qw", "Quarter wave"],
              ["tqwt", "Tapered TQWT"],
              ["ml", "Mass-loaded"],
              ["voigt", "Voigt pipe"],
            ].map(([k, name]) => (
              <Chip key={k} pressed={preset === k} onClick={() => setPreset(k!)}>
                {name}
              </Chip>
            ))}
          </ChipGroup>
          <Stack gap="2">
            <Subheading>Which type suits this driver?</Subheading>
            <Hint>Compares the four line types at this driver's Qts and the box's size.</Hint>
            <ActionRow>
              <Button size="sm">Compare types</Button>
            </ActionRow>
          </Stack>
          <LinkRow>
            <Button variant="ghost" size="sm" icon="box">
              Show in Build
            </Button>
            <Button variant="ghost" size="sm" icon="charts">
              Open its charts
            </Button>
          </LinkRow>
        </Stack>
      </Specimen>
      <Specimen name="Screen-reader text">
        <Hint>
          Before this line: <SrOnly>text only screen readers read</SrOnly>nothing to see.
        </Hint>
      </Specimen>
      <Specimen name="Brand and link groups">
        <Stack>
          <Brand mark={<Logo />}>Speaker Box Genius</Brand>
          <Hint>One description line under the name.</Hint>
          <Hint size="xs">Small print: a licence line.</Hint>
          <LinkGroup title="Learn">
            <li>
              <a href="#layout">Guides</a>
            </li>
            <li>
              <a href="#layout">Calculators</a>
            </li>
            <li>
              <TextButton onClick={() => {}}>Getting started tips</TextButton>
            </li>
          </LinkGroup>
        </Stack>
      </Specimen>
      <Specimen name="Split and inline fields">
        <Stack>
          <Split kind="even">
            <div className="cat-split-pane">Front</div>
            <div className="cat-split-pane">Side section</div>
          </Split>
          <Hint>Side by side once the split itself is 760 px wide (`aside`: a 480 px second column from 1100 px); one under the other below that.</Hint>
          <InlineFields aria-label="Sheet">
            <FieldRow label="Sheet">{() => <MenuSelect label="Sheet" align="start" value={0} display="8 × 4 ft" helpOptions={false} onChange={() => {}} options={[{ value: 0, label: "8 × 4 ft (2440 × 1220 mm)" }, { value: -1, label: "Custom" }]} />}</FieldRow>
            <FieldRow label="W">{(id) => <NumberField id={id} value={2440} unit="mm" onChange={() => {}} />}</FieldRow>
            <InlineSep>×</InlineSep>
            <FieldRow label="H">{(id) => <NumberField id={id} value={1220} unit="mm" onChange={() => {}} />}</FieldRow>
            <FieldRow label="Kerf">{(id) => <NumberField id={id} value={3} unit="mm" onChange={() => {}} />}</FieldRow>
          </InlineFields>
          <Hint>Inline fields: one row from 360 px; ordinary field rows below that (phones).</Hint>
        </Stack>
      </Specimen>
      <Specimen name="List rows and an action row">
        <Stack gap="1">
          <ListRow
            current
            lead={<span className="cat-dot" aria-hidden="true" />}
            title="Ported 54 L, 2 × 3 in flared port tuned to 32 Hz"
            sub="In the speaker"
            trailing={
              <>
                <Button variant="ghost" size="sm" icon="eye" label="Hide" />
                <Button variant="ghost" size="sm" icon="more" label="More: Ported 54 L" />
              </>
            }
          />
          <ListRow
            lead={<span className="cat-dot" aria-hidden="true" />}
            title="Sealed 30 L"
            trailing={
              <>
                <Button variant="ghost" size="sm" icon="eye" label="Hide" />
                <Button variant="ghost" size="sm" icon="more" label="More: Sealed 30 L" />
              </>
            }
          />
          <ActionRow align="between">
            <Button size="sm" icon="plus">
              Box
            </Button>
            <Button size="sm">Size all</Button>
          </ActionRow>
        </Stack>
      </Specimen>
    </Block>
  );
}

function Recipe() {
  const [drivers, setDrivers] = useState(1);
  return (
    <Block title="Panel recipe" note="A card with a title row, rows on the field grid, then sections. The driver card follows this.">
      <div className="cat-recipe">
        <Card
          title="Driver"
          flush
          actions={
            <>
              <Button variant="ghost" icon="external">
                Specs
              </Button>
              <Button variant="ghost" icon="sliders">
                Edit T/S
              </Button>
            </>
          }
        >
          <div className="cat-pad">
            <FieldRow label="Number of drivers">{(id) => <Stepper id={id} label="Number of drivers" value={drivers} onChange={setDrivers} />}</FieldRow>
          </div>
          <Section icon="signal" title="Large signal" value="Xmax 12 mm · Pe 250 W">
            <FieldRow label="Xmax">{(id) => <NumberField id={id} value={12} unit="mm" onChange={() => {}} />}</FieldRow>
          </Section>
          <Section icon="sliders" title="Coil & suspension" value="Le 1.2 mH · from Qms">
            <FieldRow label="Le">{(id) => <NumberField id={id} value={1.2} unit="mH" onChange={() => {}} />}</FieldRow>
          </Section>
          <Section icon="charts" title="Compare" value="Off">
            <Notice>Pick a second driver to compare.</Notice>
          </Section>
        </Card>
      </div>
    </Block>
  );
}

/** Parts for rows that line up: a problem as a marker before the label, help in one place, choices in menus. */
function Additions() {
  const mark = (label: string) => <IssueMarker tone="warn" label={`${label}: show in Checks`} onClick={() => {}} />;
  const card = useRef<HTMLElement>(null);
  const [coil, setCoil] = useState<"cold" | "fixed" | "heated">("cold");
  const [rate, setRate] = useState(0);
  const remembered = useFoldMemory("ui.catalogue", true);
  const [volts, setVolts] = useState(false);
  const [unit, setUnit] = useState("mm");
  const units = [
    { label: "mm", description: "Excursion" },
    { label: "%", description: "Excursion as a share of Xmax" },
    { label: "cm³", description: "Air moved: Sd × excursion" },
    { label: "m/s", description: "Velocity (peak, m/s)" },
    { label: "g", description: "Acceleration (g = 9.81 m/s²)" },
    { label: "N", description: "Force on the cone" },
  ];
  const [help, setHelp] = useState<HelpGroup[] | null>(null);
  return (
    <Block title="Markers, menus and help" note="A row is a label and one control; a problem is a marker before the label, its text and fixes in Checks.">
      <Specimen name="Marker before a field's label (FieldRow mark)">
        <FieldRow label="Port Ø" mark={mark("Port air too fast")}>
          {(id) => <NumberField id={id} value={7.6} unit="cm" onChange={() => {}} />}
        </FieldRow>
      </Specimen>
      <Specimen name="Marker before a row's title (Section markBefore)">
        <div className="cat-flush">
          <Section icon="port" title="Port" value="Ø 7.6 cm · 21.4 cm" markBefore={mark("Port air too fast")}>
            <FieldRow label="Length">{(id) => <NumberField id={id} value={21.4} unit="cm" onChange={() => {}} />}</FieldRow>
          </Section>
        </div>
      </Specimen>
      <Specimen name="Rows without their own ⓘ; one Help for the card, a heading per row (Section helpButton, collectHelpGroups)">
        <section className="ui-card" ref={card}>
          <div className="ui-card-body">
            <FieldRow label="Level" help="Gain of this way, after the crossover.">
              {(id) => <NumberField id={id} value={0} unit="dB" onChange={() => {}} />}
            </FieldRow>
          </div>
          <Section icon="highPass" title="High-pass" value="Off" helpButton={false} help={[{ label: "Slope", text: "How steeply the filter cuts below its frequency." }]}>
            <FieldRow label="Freq" help="Corner frequency of the high-pass filter.">
              {(id) => <NumberField id={id} value={20} unit="Hz" onChange={() => {}} />}
            </FieldRow>
          </Section>
          <Section icon="spl" title="EQ" value="None" helpButton={false}>
            <p className="ui-hint" data-help="EQ sits before the amplifier: boosts raise excursion and power.">
              No EQ.
            </p>
          </Section>
        </section>
        <Button onClick={() => setHelp(collectHelpGroups(card.current))}>Help</Button>
        <HelpSheet open={help !== null} onClose={() => setHelp(null)} title="Input" entries={[]} groups={help ?? []} />
      </Specimen>
      <Specimen name="Choices as a dropdown: names, tags and lines in the menu, a short name in the box (MenuSelect)">
        <FieldRow label="Coil temperature">
          {(id) => (
            <MenuSelect
              id={id}
              label="Coil temperature"
              value={coil}
              onChange={setCoil}
              help="Voice-coil temperature: a hot coil has a higher Re."
              options={[
                { value: "cold", label: "Cold (datasheet)", short: "Cold", tag: "WinISD", description: "The datasheet's 20 °C values" },
                { value: "fixed", label: "Fixed", description: "A temperature you set" },
                { value: "heated", label: "Heated by the drive", description: "Where the coil settles playing pink noise" },
              ]}
            />
          )}
        </FieldRow>
        <div className="cat-menu-room">
          <MenuBase
            field
            label="Coil model"
            value="Le (+ L2/R2)"
            defaultOpen
            items={[
              { label: "Le (+ L2/R2)", detail: "Default", description: "The usual datasheet way", checked: true, onSelect: () => {} },
              { label: "Semi-inductance", detail: "Hornresp", description: "Follows a real coil's impedance more closely", checked: false, onSelect: () => {} },
            ]}
          />
        </div>
      </Specimen>
      <Specimen name="A long list of choices: a search field above ten, number values, a choice that can't be picked now, a placeholder until one is (MenuSelect)">
        <FieldRow label="Size">
          {(id) => (
            <MenuSelect<number>
              id={id}
              label="Size"
              value={rate}
              onChange={setRate}
              placeholder="Size?"
              helpOptions={false}
              options={[4, 5, 5.25, 6.5, 8, 10, 12, 15, 18, 21, 24].map((n) => ({ value: n, label: `${n}″`, ...(n === 24 ? { disabled: true, description: "No drivers this size" } : {}) }))}
            />
          )}
        </FieldRow>
      </Specimen>
      <Specimen name="A fold that remembers it was left open or closed, per browser (useFoldMemory)">
        <div className="cat-flush">
          <Section icon="circuit" title="Crossover" value="2 parts" {...remembered}>
            <Hint>Fold it and reload: it stays folded in this browser. Not saved in the project or its link.</Hint>
          </Section>
        </div>
      </Specimen>
      <Specimen name="A unit that switches: click W for V and back (NumberBox unitAction)">
        <FieldRow label="Drive">
          {(id) => (
            <NumberBox
              id={id}
              value={volts ? "1.84" : "1"}
              readOnly
              unit={volts ? "V" : "W"}
              unitAction={{
                label: volts ? "Show the drive in watts" : "Show the drive in volts",
                title: `Click to switch to ${volts ? "watts" : "volts"}. 1 W = 1.84 V into 3.4 Ω`,
                onClick: () => setVolts(!volts),
              }}
            />
          )}
        </FieldRow>
      </Specimen>
      <Specimen name={'A chart header\'s picker: one pill with a caret (MenuSelect look="header")'}>
        <div className="cat-menu-room cat-menu-room-tall">
          <MenuSelect
            look="header"
            label="Show"
            align="start"
            helpOptions={false}
            value={unit}
            onChange={setUnit}
            options={units.map((u) => ({ value: u.label, label: u.label, description: u.description }))}
          />
        </div>
      </Specimen>
      <Specimen name="A card's ⋯ menu: its items, Help, then Remove last under a separator (Card menu, about)">
        <Card
          title="Woofer"
          about="One way of the speaker: its driver, box and crossover."
          menu={{ items: [{ label: "Round to E12", onSelect: () => {} }], remove: [{ label: "Remove the way", danger: true, onSelect: () => {} }] }}
        >
          <FieldRow label="Level" help="Gain of this way, after the crossover.">
            {(id) => <NumberField id={id} value={0} unit="dB" onChange={() => {}} />}
          </FieldRow>
        </Card>
      </Specimen>
      <Specimen name="The same order, open (cardMenu)">
        <div className="cat-menu-room cat-menu-room-tall">
          <Menu
            label="More for Ported"
            icon="more"
            iconOnly
            defaultOpen
            items={cardMenu({
              items: [{ label: "Duplicate", onSelect: () => {} }, { label: "Find best tuning…", onSelect: () => {} }],
              help: { label: "Help", onSelect: () => {} },
              remove: [{ label: "Delete", danger: true, onSelect: () => {} }],
            })}
          />
        </div>
      </Specimen>
    </Block>
  );
}

/** A made-up response curve for the catalogue's dropdown pictures: a high-pass of the given corner and Q. */
function curve(f3: number, q: number) {
  const freq = Array.from({ length: 24 }, (_, i) => 10 * Math.pow(20, i / 23));
  const db = freq.map((f) => {
    const x = (f / f3) ** 2;
    return 10 * Math.log10((x * x) / ((1 - x) ** 2 + x / (q * q)));
  });
  return { freq, db };
}

const SHAPES = [
  { value: "qb3", label: "QB3", detail: "38 L · 34 Hz · F3 36 Hz", description: "Flattest, smallest box", ...curve(36, 0.6) },
  { value: "sbb4", label: "SBB4", detail: "52 L · 30 Hz · F3 32 Hz", description: "A little deeper, a bigger box", ...curve(32, 0.7) },
  { value: "bb4", label: "BB4", detail: "Can't be reached", description: "Needs a lower Qts", freq: [], db: [] },
];

function DropdownOptions() {
  const [shape, setShape] = useState("qb3");
  const [align, setAlign] = useState("c2");
  const [role, setRole] = useState("mid");
  const [unit, setUnit] = useState("mm");
  const lazy = useRef<HTMLDivElement>(null);
  const refused = useRef<HTMLDivElement>(null);
  const picks = useRef<HTMLDivElement>(null);
  const repicks = useRef<HTMLDivElement>(null);
  const count = (el: HTMLElement | null, key: string) => {
    if (el) el.dataset[key] = String(Number(el.dataset[key] ?? 0) + 1);
  };
  return (
    <Block title="Dropdown options" note="Every picker is a MenuSelect: a picture, numbers and a line per choice, a divider, choices that can't be picked, rows that do something, a foot line; in a row or a chart header.">
      <Specimen name="A picture and numbers per choice, a foot line under the choices (icon, detail, footer)">
        <FieldRow label="Box shape">
          {(id) => (
            <MenuSelect
              id={id}
              label="Box shape"
              value={shape}
              onChange={setShape}
              helpOptions={false}
              footer="Change Vb by hand and it reads Custom."
              options={SHAPES.map((o) => ({ value: o.value, label: o.label, detail: o.detail, description: o.description, icon: o.freq.length ? <MiniResponse freq={o.freq} db={o.db} /> : <span className="ui-mini-response" /> }))}
            />
          )}
        </FieldRow>
      </Specimen>
      <Specimen name="Choices worked out only while the list is open (options as a function, display)">
        <div ref={lazy} data-calls="0">
          <FieldRow label="Alignment">
            {(id) => (
              <MenuSelect
                id={id}
                label="Alignment"
                value={align}
                onChange={setAlign}
                display={align === "c2" ? "Chebyshev" : "Butterworth"}
                options={() => {
                  count(lazy.current, "calls");
                  return [
                    { value: "b2", label: "Butterworth", description: "Flat to the corner" },
                    { value: "c2", label: "Chebyshev", description: "A small hump before the corner" },
                  ];
                }}
              />
            )}
          </FieldRow>
        </div>
      </Specimen>
      <Specimen name="A divider, a choice refused with why, a row that does something (divider, refused, actions)">
        <div ref={refused}>
          <FieldRow label="Role">
            {(id) => (
              <MenuSelect
                id={id}
                label="Role"
                value={role}
                onChange={setRole}
                helpOptions={false}
                onRefused={(r) => {
                  if (refused.current) refused.current.dataset.refused = r;
                }}
                actions={[{ label: "Add a way…", onSelect: () => count(refused.current, "added") }]}
                options={[
                  { value: "sub", label: "Subwoofer", description: "Not in this order", refused: true },
                  { value: "mid", label: "Midrange" },
                  { value: "tweeter", label: "Tweeter" },
                  { value: "shared", label: "Woofer's box", divider: true },
                ]}
              />
            )}
          </FieldRow>
        </div>
      </Specimen>
      <Specimen name="Can't be opened now (disabled)">
        <FieldRow label="Locked">{(id) => <MenuSelect id={id} label="Locked" value="a" onChange={() => {}} disabled helpOptions={false} options={[{ value: "a", label: "Linked to the woofer" }]} />}</FieldRow>
      </Specimen>
      <Specimen name="A value that is none of the choices: the box says what it is, no choice ticked (display)">
        <FieldRow label="Shelf">
          {(id) => (
            <MenuSelect
              id={id}
              label="Shelf"
              value=""
              onChange={() => {}}
              display="+4 dB at 200 Hz"
              helpOptions={false}
              options={[
                { value: "off", label: "Off" },
                { value: "3", label: "+3 dB" },
                { value: "6", label: "+6 dB" },
              ]}
            />
          )}
        </FieldRow>
      </Specimen>
      <Specimen name="Picking the ticked choice again: nothing by default, the handler again with repick">
        <div ref={picks}>
          <FieldRow label="Pick again">{(id) => <MenuSelect id={id} label="Pick again" value="a" onChange={() => count(picks.current, "picks")} helpOptions={false} options={[{ value: "a", label: "Sheet A" }, { value: "b", label: "Sheet B" }]} />}</FieldRow>
        </div>
        <div ref={repicks}>
          <FieldRow label="Pick again (repick)">
            {(id) => <MenuSelect id={id} label="Pick again (repick)" value="a" repick onChange={() => count(repicks.current, "repicks")} helpOptions={false} options={[{ value: "a", label: "Sheet A" }, { value: "b", label: "Sheet B" }]} />}
          </FieldRow>
        </div>
      </Specimen>
      <Specimen name={'In a chart header: the pill with a caret (look="header")'}>
        <div>
          <MenuSelect
            look="header"
            label="Unit"
            align="start"
            value={unit}
            onChange={setUnit}
            helpOptions={false}
            options={[
              { value: "mm", label: "mm", description: "Peak cone excursion" },
              { value: "%", label: "%", description: "Of Xmax" },
            ]}
          />
        </div>
      </Specimen>
    </Block>
  );
}

function Results() {
  const [wide, setWide] = useState(false);
  return (
    <Block title="Results and tables" note="A table of results: column titles over a line, numbers right-aligned with their units muted; on a phone one card per row. A result block sits in a frame with its action beside its title.">
      <Specimen name="Table, a row open on its details">
        <table className="ui-table">
          <thead>
            <tr>
              <th>Box</th>
              <th>Vb</th>
              <th>F3</th>
              <th>Limits</th>
            </tr>
          </thead>
          <tbody>
            <tr data-dim="">
              <td>vs Compare</td>
              <td />
              <td>
                <Qty value="49.0" unit="Hz" />
              </td>
              <td>
                <span title="Xmax">
                  <Icon name="alert" tone="over" size={16} />
                </span>
              </td>
            </tr>
            <tr>
              <td>Sealed</td>
              <td>
                <Qty value="40.0" unit="L" />
              </td>
              <td>
                <Qty value="52.1" unit="Hz" />
              </td>
              <td>
                <OkMark label="OK" />
              </td>
            </tr>
            <tr data-open="">
              <td>Ported</td>
              <td>
                <Qty value="46.0" unit="L" tone="accent" />
              </td>
              <td>
                <Qty value="38.4" unit="Hz" />
              </td>
              <td>
                <Button variant="ghost" size="sm" icon="alert" tone="over" label="Port speed" />
              </td>
            </tr>
            <tr>
              <td colSpan={4}>
                <Stack gap="2">
                  <Stats
                    items={[
                      { label: "Built", value: <Qty value="40.0" unit="L" /> },
                      { label: "Fb", value: <Qty value="36.0" unit="Hz" /> },
                      { label: "Port", value: <Qty value="21" unit="m/s" /> },
                    ]}
                  />
                  <Hint>Over: port speed 21 m/s (within up to 17 m/s).</Hint>
                </Stack>
              </td>
            </tr>
            <tr>
              <td>PR</td>
              <td>–</td>
              <td>
                <Qty value="45.0–120" unit="Hz" />
              </td>
              <td>
                <Button variant="ghost" size="sm" icon="alert" tone="warn" label="Xmax <30 Hz" />
              </td>
            </tr>
          </tbody>
        </table>
      </Specimen>
      <Specimen name="Table with caps titles, icons, bars and an action column">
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
              <th data-fit="" aria-label="Apply" />
            </tr>
          </thead>
          <tbody>
            {[
              { name: "Classic TL", f3: "34", size: "96", v: [1, 1], chip: <Chip tone="accent">Deepest</Chip> },
              { name: "MLTL", f3: "39", size: "41", v: [0.87, 0.15], chip: <Chip tone="over">Over Xmax</Chip> },
            ].map((r) => (
              <tr key={r.name}>
                <td>
                  <span className="cat-row">
                    {r.name}
                    {r.chip}
                  </span>
                </td>
                <td>
                  <div className="ui-table-stack">
                    <Qty value={r.f3} unit="Hz" strong />
                    <Meter value={r.v[0]!} />
                  </div>
                </td>
                <td>
                  <div className="ui-table-stack">
                    <Qty value={r.size} unit="L" strong />
                    <Meter value={r.v[1]!} />
                  </div>
                </td>
                <td data-fit="">
                  <Button size="sm" aria-label={`Apply ${r.name}`}>
                    Apply
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Specimen>
      <Specimen name="Row card with stat boxes (a table row on a phone)">
        <RowCard
          title="Classic TL"
          chips={<Chip tone="accent">Deepest</Chip>}
          action={
            <Button size="sm" aria-label="Apply Classic TL">
              Apply
            </Button>
          }
        >
          <StatBoxes
            items={[
              { label: "F3", value: "34 Hz" },
              { label: "Size", value: "2016 L" },
              { label: "Ripple", value: "6 dB" },
              { label: "Cone", value: "4.2 mm" },
            ]}
          />
        </RowCard>
      </Specimen>
      <Specimen name="Frame, a title row with a button">
        <Frame>
          <Stack gap="2">
            <Subheading level={4} action={<Button size="sm">Use it</Button>}>
              Smoothest line
            </Subheading>
            <div>
              <Readout label="Driver" value="15 % along" />
              <Readout label="F3" value="41.2 Hz" note="now 44.0" />
            </div>
            <Hint>49 tried. The length is retuned to 40 Hz when used.</Hint>
          </Stack>
        </Frame>
        <Stack gap="2">
          <Hint>A title row with a hairline, tight inside a Stack:</Hint>
          <Subheading level={4} divider tight action={<Button size="sm">Use these values</Button>}>
            Fitted values
          </Subheading>
        </Stack>
      </Specimen>
      <Specimen name="Marks, counts and icon tones">
        <div className="cat-row">
          <OkMark label="OK" />
          <OkMark solid label="All OK" />
          <IconCount n={3} icon="box" label="3 boxes" />
          <Icon name="driver" tone="muted" size={16} />
          <Icon name="alert" tone="over" size={16} />
          <Icon name="alert" tone="warn" size={16} />
          <Button variant="ghost" size="sm" aria-label="Checks: all OK">
            <OkMark solid />
          </Button>
        </div>
      </Specimen>
      <Specimen name="A menu trigger that fills its row, a file button with an icon">
        <Stack gap="2">
          <Menu
            label="A very long way name that gets cut"
            ariaLabel="View: a very long way name that gets cut"
            fill
            lead={<span className="way-badge" style={{ ["--way-color" as string]: "#5aa2ec" }}>W</span>}
            items={[{ kind: "heading", label: "Ways" }, { label: "Woofer", checked: true, onSelect: () => {} }]}
          />
          <FileButton icon="upload" accept=".zma">
            Load a sweep (.zma)
          </FileButton>
        </Stack>
      </Specimen>
      <Specimen name="A menu trigger for a bar at the window's foot">
        <Menu
          label="Woofer"
          ariaLabel="View: Woofer"
          bar
          lead={<span className="way-badge" style={{ ["--way-color" as string]: "#5aa2ec" }}>W</span>}
          items={[
            { kind: "heading", label: "Ways" },
            { label: "Woofer", checked: true, onSelect: () => {} },
            { label: "Settings", icon: <Icon name="gear" />, checked: false, onSelect: () => {} },
          ]}
        />
      </Specimen>
      <Specimen name="Wide window with a line under its title">
        <ActionRow>
          <Button onClick={() => setWide(true)}>Open wide sheet</Button>
        </ActionRow>
        <Sheet open={wide} onClose={() => setWide(false)} title="Compare types" subtitle="Select a simulation preset as a starting point" size="wide">
          <Notice>As wide as the driver database's window on wider screens; full screen on a phone.</Notice>
        </Sheet>
      </Specimen>
    </Block>
  );
}
