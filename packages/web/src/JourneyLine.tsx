import { useSyncExternalStore } from "react";
import { hideJourney, JOURNEY_STEPS, journeyHidden, onJourneyChange, type JourneyNext } from "./journey.ts";
import { Button, Menu } from "./ui/index.ts";

/** Whether the next-step line is hidden in this browser (by hand, or after a share or export). */
export const useJourneyHidden = () => useSyncExternalStore(onJourneyChange, journeyHidden, () => true);

/**
 * The next-step line (#915): one button that does the next thing a design needs, and a menu to
 * hide it for good. An instruction, not a warning: what is wrong now stays in Checks.
 */
export function JourneyLine(p: { next: JourneyNext; onGo: () => void }) {
  return (
    <div className="journey-line" data-ph-capture-attribute-ui_area="journey">
      <Button className="journey-go" onClick={p.onGo}>
        <span className="journey-step">
          Step {p.next.step} of {JOURNEY_STEPS}
        </span>
        <span className="journey-text">{p.next.text}</span>
        <span aria-hidden="true">›</span>
      </Button>
      <Menu label="Steps" icon="more" iconOnly align="end" items={[{ label: "Hide the steps", onSelect: hideJourney }]} />
    </div>
  );
}
