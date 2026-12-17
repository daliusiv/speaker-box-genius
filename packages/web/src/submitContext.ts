import { createContext } from "react";
import type { PrParams } from "./state.ts";

/** Opens the submit form for a passive radiator (Designs' PR card); null when the website form is off. */
export const SubmitPrContext = createContext<((name: string, params: PrParams) => void) | null>(null);

/** Where a driver or PR submission stands (SubmitDialog). */
export type SubmitStatus =
  | { kind: "edit" }
  | { kind: "sending" }
  | { kind: "done"; prUrl: string; prNumber: number; dryRun?: boolean }
  | { kind: "failed"; message: string };
