import { buildRecord, checkRecord, type SubmissionFields } from "../../db-tools/src/submission.ts";
import { NAME_MAX } from "../../schema/src/index.ts";

// Apart from submitForm.ts, which the app loads at once: only the submit form needs the database's record checks (#1043).

/**
 * The form's check of what it will send. The submit Worker cuts a brand or model name at the
 * database's limit, so the check reads the names as cut and never stops a long one.
 */
export function checkFields(fields: SubmissionFields, via: Parameters<typeof buildRecord>[1], brands: ReadonlyMap<string, string>, ctx: Parameters<typeof checkRecord>[1]) {
  return checkRecord(buildRecord({ ...fields, brand: fields.brand.slice(0, NAME_MAX), model: fields.model.slice(0, NAME_MAX) }, via, brands), ctx);
}
