/** Works out open baffles' impulse and step responses (transientRunner.ts) off the main thread: one reply per request. */
import { transientsOf, type Design } from "./sim.ts";
import type { TransientsReply, TransientsRequest } from "./transientRunner.ts";
// Distances from where Build cuts ports and PRs (#1065): registered on load.
import "./ventPlace.ts";

const post = (m: TransientsReply) => (self as unknown as { postMessage: (m: TransientsReply) => void }).postMessage(m);

self.onmessage = (e: MessageEvent<TransientsRequest>) => {
  const { id, s, solved, designs } = e.data;
  try {
    // transientsOf reads only the slim fields.
    post({ id, transients: transientsOf(s, solved, designs as Design[]) });
  } catch (err) {
    post({ id, error: (err as Error).message });
  }
};
