/** Works out the drivers' fields on the cabinet (System → Directivity) off the page: a few seconds of edge diffraction, or one frequency range of it. */
import { cabinetDirectivity } from "@sbg/engine";
import type { FieldJob } from "./speakerDirectivity.ts";

type Req = { id: number; job: FieldJob; range?: [number, number] };
const post = (m: unknown) => (self as unknown as { postMessage: (m: unknown) => void }).postMessage(m);

self.onmessage = (e: MessageEvent<Req>) => {
  const { id, job, range } = e.data;
  try {
    post({ id, fields: cabinetDirectivity(job.cab, job.srcs, job.freqs, job.dirs, range ? { range } : {}) });
  } catch (err) {
    post({ id, error: (err as Error).message });
  }
};
