import { useEffect, useRef, useState } from "react";
import { Sparkle } from "./Logo.tsx";
import { ActionRow, Button, Card, Hint, Notice, Stack } from "./ui/index.ts";
import "./welcome.css";

/**
 * First-visit help. The "Getting started" card never opens by itself (on a first visit it
 * filled most of the screen with text before any chart): it opens from Getting started tips
 * in the footer or the menu. People who open a shared link get a one-line note that the
 * design is theirs to change; it closes by itself on their first change (it had followed them
 * onto a newly added way's charts).
 */

/**
 * Whether the page was opened from a link carrying a design. Read once, before the app
 * rewrites the address. The app keeps its own design in the address bar too, so a reload
 * of this tab (marked in sessionStorage, which lives as long as the tab) doesn't count.
 */
const OPENED_FROM_LINK = (() => {
  if (typeof location === "undefined" || !/(?:^#|&)[sz]=/.test(location.hash)) return false;
  try {
    const seen = sessionStorage.getItem("sbg.tab") === "1";
    sessionStorage.setItem("sbg.tab", "1");
    return !seen;
  } catch {
    return true;
  }
})();
try {
  sessionStorage.setItem("sbg.tab", "1");
} catch {
  /* unavailable */
}

/** A keyboard and mouse (not a touch screen): shortcuts like Ctrl+Z are worth mentioning. */
const KEYBOARD = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: fine)").matches;

/** `changed`: the design has an undoable step (the person has changed something). */
export function useWelcome(changed = false) {
  const [tips, setTips] = useState(false);
  const [linkNote, setLinkNote] = useState(OPENED_FROM_LINK);
  useEffect(() => {
    if (changed) setLinkNote(false);
  }, [changed]);
  // What opened the tips: focus goes back there when they close (else to the page's heading), not to the page's body (T-010).
  const opener = useRef<HTMLElement | null>(null);
  return {
    tips,
    linkNote,
    dismissTips: () => {
      setTips(false);
      const back = opener.current;
      opener.current = null;
      requestAnimationFrame(() => {
        // The footer's link is drawn again once the tips close (a new element): the same button, found by its text.
        const again = back && !back.isConnected ? [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === back.textContent) : undefined;
        const to = back?.isConnected ? back : (again ?? document.querySelector<HTMLElement>("h1 a"));
        to?.focus();
      });
    },
    showTips: () => {
      const a = document.activeElement;
      opener.current = a instanceof HTMLElement && a !== document.body ? a : null;
      setLinkNote(false);
      setTips(true);
    },
    dismissLinkNote: () => setLinkNote(false),
  };
}

/** "over 1,500": the database's driver count rounded down to the hundred, once it has loaded. */
export function driverCountText(n: number | undefined): string {
  return n && n >= 100 ? ` (over ${(Math.floor(n / 100) * 100).toLocaleString("en-GB")} in the database)` : "";
}

export function GettingStarted(props: { onDismiss: () => void; onAssistant?: () => void; drivers?: number }) {
  return (
    <section className="welcome" aria-label="Getting started">
      <Card title="Getting started" actions={<Button variant="ghost" icon="close" label="Close getting started tips" onClick={props.onDismiss} />}>
        <Stack gap="3">
          {props.onAssistant && (
            <div>
              <Hint>Not sure which driver or box? Tell the Design assistant what you&apos;re building and your limits, and it ranks drivers and boxes from the database.</Hint>
              <ActionRow>
                <Button variant="ghost" size="sm" onClick={props.onAssistant}>
                  <Sparkle />
                  Ask the Design assistant
                </Button>
              </ActionRow>
            </div>
          )}
          <ol className="welcome-steps">
            <li>
              <b>Load your driver.</b> In <i>Driver</i>, use <i>Browse drivers</i>{driverCountText(props.drivers)} or type the
              parameters in; <i>Edit T/S → Fill from</i> pastes from a datasheet or imports a WinISD file. Values you type are never
              overwritten; the rest are calculated.
            </li>
            <li>
              <b>Shape the boxes.</b> In <i>Boxes</i>, a sealed, a ported and a passive radiator design are already set up for
              comparison. Change the volume and tuning, try a preset like <i>QB3</i>, or add a bandpass. Up to 8 designs.
              Made a mistake? <i>Undo</i> (↶ at the top{KEYBOARD ? ", or Ctrl+Z" : ""}) takes it back.
            </li>
            <li>
              <b>Read the charts.</b> Dashed red lines are limits: cone and PR Xmax, port chuffing. Raise <i>Power</i> above the
              charts to see where each design runs out, and check <i>Maximum SPL</i> for what limits it first. Red in the table
              means over a limit.
            </li>
            <li>
              <b>Add more ways.</b> <i>Add a way</i> (the + with the ways) adds a tweeter, a mid or a sub, each with its own driver,
              boxes and charts. <i>System</i> designs the crossover for the whole speaker; <i>Build</i> makes its cabinet, cut list
              and 3D view.
            </li>
            <li>
              <b>Share it.</b> The address bar is always a live link to exactly what you see. <i>Share</i> also makes a forum
              image, Reddit or diyAudio text, and a CSV.
            </li>
          </ol>
          <ActionRow align="between">
            <Hint>Works offline after your first visit.</Hint>
            <Button onClick={props.onDismiss}>Got it</Button>
          </ActionRow>
        </Stack>
      </Card>
    </section>
  );
}

export function LinkNote(props: { onDismiss: () => void; onTips: () => void }) {
  return (
    <div className="link-note">
      <Notice
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={props.onTips}>
              How does this work?
            </Button>
            <Button variant="ghost" size="sm" onClick={props.onDismiss}>
              Close
            </Button>
          </>
        }
      >
        You opened a design from a link. It&apos;s your own copy: change anything, and the original link stays as it was.
      </Notice>
    </div>
  );
}
