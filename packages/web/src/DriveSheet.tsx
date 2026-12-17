import { useEffect, useState } from "react";
import { Button, Chip, ChipGroup, Hint, Segmented, Sheet, Stack, TextField } from "./ui/index.ts";
import "./drive-sheet.css";
import { DRIVE_LIMITS, parseDrive, roundDrive, type Drive } from "./driveInput.ts";

/**
 * Phones: the drive's value, W / V and the quick choices in a bottom sheet, opened from the value
 * next to the slider, so the drive bar stays one row. Unit and quick choices apply at once;
 * a typed value applies on Done or Enter.
 */
export function DriveSheet(props: {
  open: boolean;
  onClose: () => void;
  drive: Drive;
  power: number;
  volts: number;
  rated: number;
  onUnit: (to: Drive) => void;
  onValue: (drive: Drive, v: number) => void;
  onQuick: (watts: number) => void;
  /** The W / V tooltip's numbers ("250 W = 39.4 V into 6.2 Ω …"), shown under the value. */
  math?: string;
  /** System: its charts at your drive or at 2.83 V (#791); 2.83 V doesn't change the drive. */
  reference?: { on: boolean; onChange: (on: boolean) => void; driveText: string };
}) {
  const value = props.drive === "volts" ? props.volts : props.power;
  const unit = props.drive === "volts" ? "V" : "W";
  const [text, setText] = useState(String(value));
  // A new unit (or a quick choice) shows its value in the field.
  useEffect(() => setText(String(value)), [value, props.drive, props.open]);
  const typed = parseDrive(text);
  const refOn = props.reference?.on ?? false;
  const apply = () => {
    if (!refOn && typed !== null) props.onValue(props.drive, roundDrive(props.drive, typed));
    props.onClose();
  };
  const { min, max } = DRIVE_LIMITS[props.drive];
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={refOn ? "Charts at 2.83 V" : props.drive === "volts" ? "Voltage" : "Power"}
      className="drive-sheet"
      bottom
      footer={
        <>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" onClick={apply} disabled={!refOn && typed === null}>
            Done
          </Button>
        </>
      }
    >
      <Stack gap="4">
        {props.reference && (
          <Segmented
            label="Charts at"
            value={refOn ? "ref" : "drive"}
            options={[
              { value: "drive", label: "Your drive" },
              { value: "ref", label: "2.83 V" },
            ]}
            onChange={(v) => props.reference!.onChange(v === "ref")}
          />
        )}
        {refOn ? (
          <Hint>
            System&apos;s charts at 2.83 V, the level datasheets, XSim and VituixCAD use. Xmax warnings use your drive: {props.reference!.driveText}.
          </Hint>
        ) : (
          <>
            <Stack gap="2">
              <form
                className="drive-sheet-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  apply();
                }}
              >
                <TextField
                  aria-label={`Drive (${unit})`}
                  inputMode="decimal"
                  enterKeyHint="done"
                  autoFocus
                  value={text}
                  aria-describedby="drive-sheet-range"
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setText(e.currentTarget.value)}
                />
                <span className="drive-sheet-unit" aria-hidden="true">
                  {unit}
                </span>
                <Segmented
                  label="Drive by"
                  value={props.drive}
                  options={[
                    { value: "watts", label: "Watts" },
                    { value: "volts", label: "Volts" },
                  ]}
                  onChange={props.onUnit}
                />
              </form>
              <Hint id="drive-sheet-range">
                {props.drive === "volts" ? `${min}–${max} V, a fixed voltage like the 2.83 V datasheets quote.` : `${min}–${max} W.`}{" "}
                {props.math ?? (props.drive === "volts" ? "" : "Turned into volts with Re (V = √(P·Re)), like WinISD.")}
              </Hint>
            </Stack>
            <ChipGroup label="Set the drive to">
              <Chip
                onClick={() => {
                  props.onQuick(1);
                  props.onClose();
                }}
              >
                1 W
              </Chip>
              {props.rated > 0 && (
                <Chip
                  onClick={() => {
                    props.onQuick(props.rated);
                    props.onClose();
                  }}
                >
                  Rated {props.rated} W
                </Chip>
              )}
            </ChipGroup>
          </>
        )}
      </Stack>
    </Sheet>
  );
}
