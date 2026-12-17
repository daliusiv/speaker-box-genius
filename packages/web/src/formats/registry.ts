import { baffleFrdFormat } from "./baffleFrd.ts";
import { cutListFormat, freecadFormat, partsCsvFormat, workshopPackFormat } from "./build.ts";
import { csvFormat } from "./csv.ts";
import { dspFormat } from "./dsp.ts";
import { hornrespFormat } from "./hornresp.ts";
import { browserFormat, projectFormat } from "./project.ts";
import { simFrdFormat } from "./simFrd.ts";
import { speakerFrdFormat } from "./speakerFrd.ts";
import { spiceFormat } from "./spice.ts";
import type { ExportFormat } from "./types.ts";
import { wdrFormat, wprFormat } from "./winisd.ts";

/**
 * Everything Save & Export offers, in the order shown. A new format is one file and one line
 * here: the window builds its list, box checklist and settings from these.
 */
export const EXPORT_FORMATS: ExportFormat[] = [browserFormat, projectFormat, csvFormat, wprFormat, wdrFormat, hornrespFormat, spiceFormat, baffleFrdFormat, simFrdFormat, speakerFrdFormat, dspFormat, workshopPackFormat, cutListFormat, partsCsvFormat, freecadFormat];

export const exportFormat = (id: string) => EXPORT_FORMATS.find((f) => f.id === id);
