import type { Design } from "../sim.ts";
import type { AppState, DesignState } from "../state.ts";
import type { IconName } from "../iconPaths.ts";

/** One file to hand to the browser (or into a zip). */
export interface OutFile {
  name: string;
  data: string | Uint8Array;
  type: string;
}

/** A setting a format shows in the Save & Export window. Plain data, so formats stay testable without React. */
export type OptionField =
  | { key: string; label: string; kind: "select"; choices: { value: string; text: string; /** One line under the name in the list. */ line?: string; /** A shorter name for the closed box. */ short?: string }[]; help?: (value: string) => string }
  | { key: string; label: string; kind: "text"; help?: () => string };

export interface ExportContext {
  state: AppState;
  /** The simulated designs (runDesigns), comparison runs included. */
  designs: Design[];
  shareUrl: string;
}

/** Files to download, a message for something saved without a file, or why it can't be done. */
export type ExportResult = { files: OutFile[]; notes?: string[] } | { message: string } | string;

export interface ExportFormat {
  id: string;
  group: "project" | "sim" | "crossover" | "dsp" | "build";
  label: string;
  /** Shown next to the label: ".wpr", "this device"… */
  ext: string;
  icon: IconName;
  help: string;
  /** "workspace": the whole project; "designs": a checklist of boxes. */
  scope: "workspace" | "designs";
  /** Can this box be written? A string says why not (shown greyed). */
  supports?: (d: DesignState, s: AppState) => true | string;
  options?: OptionField[];
  /** The options as shown for this project (labels that name its baffle, fields it doesn't need); `options` by default. */
  optionsFor?: (s: AppState) => OptionField[];
  /** Files each picked box gives (for the button's count); 1 by default. */
  filesPerDesign?: number;
  defaults?: (s: AppState) => Record<string, string>;
  run(ctx: ExportContext, designIds: string[], opts: Record<string, string>): ExportResult;
  /** Button text; "Download" by default. */
  action?: string;
  /** Ask before running (#1152): the question's title, text and button, or null to run at once. */
  confirm?: (s: AppState, opts: Record<string, string>) => { title: string; text: string; action: string } | null;
  /** A line under the help about the current project (what the export will use). */
  detail?: (s: AppState) => string;
  /** Whether the format is listed for this project (all formats by default). */
  shown?: (s: AppState) => boolean;
  /** The button picks a file instead of running the export: the app takes it from there (`onPick`). */
  pick?: { accept: string };
  /** The export lives in a view (Build's cut list): the button hands it to the app (`onApp`), which runs it there. */
  app?: true;
}

/** A file name from a driver or design name. */
export const safeName = (s: string, fallback = "speaker-box") => s.replace(/[^\w.-]+/g, " ").trim() || fallback;

export const GROUPS: Record<ExportFormat["group"], string> = {
  project: "Project",
  sim: "Simulators & data",
  crossover: "Crossover tools",
  dsp: "DSP",
  build: "Build",
};
