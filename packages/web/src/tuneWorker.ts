/** Tunes a crossover (engine xoTune.ts) off the page: sends the best so far as it goes, then the end. */
import { tuneSteps, type TuneInput } from "@sbg/engine";
import type { TuneMessage } from "./tuneRun.ts";

const post = (m: TuneMessage) => (self as unknown as { postMessage: (m: TuneMessage) => void }).postMessage(m);

self.onmessage = (e: MessageEvent<TuneInput>) => {
  try {
    let sent: unknown = null;
    for (const { best } of tuneSteps(e.data)) {
      if (!best || best === sent) continue;
      sent = best;
      post({ best });
    }
    post({ done: true });
  } catch (err) {
    post({ error: (err as Error).message });
  }
};
