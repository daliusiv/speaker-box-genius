/** Runs the speaker's simulation for Checks (speakerChecks.ts) off the main thread: one reply per request. */
import type { Curve } from "@sbg/engine";
import { simulateSpeaker, wayExcursions } from "./speakerSim.ts";
import type { SpeakerChecksReply, SpeakerChecksRequest } from "./speakerChecks.ts";
// Distances from where Build cuts ports and PRs (#1065): registered on load.
import "./ventPlace.ts";

const post = (m: SpeakerChecksReply) => (self as unknown as { postMessage: (m: SpeakerChecksReply) => void }).postMessage(m);

self.onmessage = (e: MessageEvent<SpeakerChecksRequest>) => {
  const { id, s, curves, silent } = e.data;
  try {
    const file = (k: string): Curve | null => curves[k] ?? null;
    post({ id, sim: { result: simulateSpeaker(s, { file, silent: new Set(silent), angles: [] }), excursion: wayExcursions(s) } });
  } catch (err) {
    post({ id, error: (err as Error).message });
  }
};
