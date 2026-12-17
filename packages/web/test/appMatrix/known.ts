/**
 * The app matrix's KNOWN (#1570): the rules each case breaks today, by case key (cases.ts keyOf), each
 * with the issue that fixes it. A case here may not break more rules, and once it holds it must come
 * off. APP_MATRIX_DUMP=<file> writes what breaks now.
 */
import type { Rule } from "./rules.ts";
import type { SystemRule } from "./rulesSystem.ts";
import type { BuildRule } from "./rulesBuild.ts";
import type { StateRule } from "./rulesState.ts";
import type { DataRule } from "./rulesData.ts";
import type { FaultRule } from "./rulesFaults.ts";

export type AnyRule = Rule | SystemRule | BuildRule | "cabinet" | StateRule;

export const KNOWN_CASES: Record<string, AnyRule[]> = {
};

/** The rules an action sequence (tier T2, appMatrix/sequences.ts) breaks today, by `seq:<case key>`, each with its issue. */
export const KNOWN_SEQUENCES: Record<string, AnyRule[]> = {};

/** Rule 42 (rulesData.ts): the database records a re-import doesn't give back as they are, by record id. */
export const KNOWN_DATA: Record<string, DataRule[]> = {};

/** Rules 43–45 (rulesFaults.ts): the fault cases broken today, by the case's name, each with its issue. */
export const KNOWN_FAULTS: Record<string, FaultRule> = {};
