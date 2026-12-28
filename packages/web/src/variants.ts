/**
 * Crossover variants (#587): other crossovers kept beside the one in use. The one in use stays where it
 * always was (the ways' networks, levels and polarities, and the Crossover card's settings), so nothing else
 * in the app has to know about them; `speaker.variants` holds its name, the saved ones and Before tune, the
 * crossover from before the last tune or build.
 */
import { BEFORE, canonical, setWaysXo, VARIANT_SETTINGS, type Variant, type Variants } from "./speaker.ts";
import type { AppState } from "./state.ts";

/** Saved beside the one in use, at most, by Save as new variant. */
export const MAX_SAVED = 4;
export { BEFORE };
const nameOf = (n: number) => `Variant ${n}`;

const variantsOf = (s: AppState): Variants => canonical(s).speaker.variants ?? { name: nameOf(1), saved: [] };
export const nameInUse = (s: AppState): string => variantsOf(s).name;
/** The others: saved ones by number, Before tune last. */
export function otherVariants(s: AppState): Variant[] {
  const { saved, before } = variantsOf(s);
  return [...saved].sort(byName).concat(before ? [before] : []);
}
const numberOf = (name: string) => (name === BEFORE ? Infinity : Number(/(\d+)$/.exec(name)?.[1] ?? 1e6));
const byName = (a: { name: string }, b: { name: string }) => numberOf(a.name) - numberOf(b.name) || a.name.localeCompare(b.name);

/** Menu rows (their value a variant's name) by number, Before tune last. */
export const inOrder = <T extends { value: string }>(rows: T[]): T[] => rows.sort((a, b) => byName({ name: a.value }, { name: b.value }));
export const savedCount = (s: AppState): number => variantsOf(s).saved.length;

/** The crossover in use as a variant. */
function inUse(s: AppState, name = nameInUse(s)): Variant {
  const { ways, crossover } = canonical(s).speaker;
  return {
    name,
    ways: Object.fromEntries(ways.map((w) => [w.id, { network: w.network, level_db: w.level_db, invert: w.invert }])),
    crossover: Object.fromEntries(VARIANT_SETTINGS.filter((k) => crossover[k] !== undefined).map((k) => [k, crossover[k]])),
  };
}

/** Kept while there is another crossover: with none, the project is as it was before variants. */
function withVariants(s: AppState, v: Variants): AppState {
  const { variants: _, ...speaker } = canonical(s).speaker;
  return { ...canonical(s), speaker: { ...speaker, ...(v.saved.length || v.before ? { variants: v } : {}) } };
}

/** `v` put away: Before tune in its own place, any other among the saved ones. */
const putAway = (all: Variants, v: Variant): Variants => (v.name === BEFORE ? { ...all, before: v } : { ...all, saved: [...all.saved.filter((x) => x.name !== v.name), v] });
const without = ({ before, ...all }: Variants, name: string): Variants => (name === BEFORE ? all : { ...all, saved: all.saved.filter((x) => x.name !== name), ...(before ? { before } : {}) });

const freeName = (v: Variants) => {
  let n = 1;
  while (v.name === nameOf(n) || v.saved.some((x) => x.name === nameOf(n))) n++;
  return nameOf(n);
};

/** Was it saved with other ways than the speaker has now? */
export function savedWithOtherWays(s: AppState, v: Variant): boolean {
  return !!v.mixed || canonical(s).speaker.ways.some((w) => !v.ways[w.id]);
}

/** The speaker with `v`'s crossover in: a way it has no parts for keeps its own. Points belong to its own ways: with others now, the suggested ones. */
export function applied(s0: AppState, v: Variant): AppState {
  const s = setWaysXo(s0, canonical(s0).speaker.ways.map((w) => v.ways[w.id] ?? null));
  const crossover = { ...s.speaker.crossover };
  for (const k of VARIANT_SETTINGS) delete crossover[k];
  const { points, ...rest } = v.crossover;
  return { ...s, speaker: { ...s.speaker, crossover: { ...crossover, ...rest, ...(points !== undefined && !savedWithOtherWays(s0, v) ? { points } : {}) } } };
}

/** Uses the variant `name`; the one in use is put away under its own name. */
export function switchVariant(s: AppState, name: string): AppState {
  const v = otherVariants(s).find((x) => x.name === name);
  if (!v) return canonical(s);
  return withVariants(applied(s, v), { ...putAway(without(variantsOf(s), name), inUse(s)), name });
}

export const canSave = (s: AppState): boolean => variantsOf(s).saved.length < MAX_SAVED;

/** Keeps the crossover as it stands under its name; the one in use goes on as a new variant with the same parts. */
export function saveVariant(s: AppState): AppState {
  if (!canSave(s)) return canonical(s);
  const all = variantsOf(s);
  return withVariants(s, { ...putAway(all, inUse(s)), name: freeName(all) });
}

/** The variant that comes into use when the one in use is deleted: the next in the menu, else the one before it, Before tune last. */
function nextAfter(s: AppState): Variant | undefined {
  const others = otherVariants(s);
  const own = others.filter((v) => v.name !== BEFORE);
  return own.find((v) => byName(v, { name: nameInUse(s) }) > 0) ?? own.at(-1) ?? others[0];
}
export const afterDelete = (s: AppState): string => nextAfter(s)?.name ?? nameInUse(s);

/** Removes the crossover in use and goes to `afterDelete`. */
export function deleteVariant(s: AppState): AppState {
  const next = nextAfter(s);
  if (!next) return canonical(s);
  return withVariants(applied(s, next), { ...without(variantsOf(s), next.name), name: next.name });
}

/**
 * `next` (the same speaker with new parts from a tune or a build) with the parts of `s` kept as Before tune, in the
 * place of the last ones. With no parts before, or the same ones after, there is nothing to keep.
 */
export function keepBefore(s0: AppState, next: AppState): AppState {
  const s = canonical(s0);
  const parts = (x: AppState) => JSON.stringify(canonical(x).speaker.ways.map((w) => [w.network, w.level_db, w.invert]));
  if (!s.speaker.ways.some((w) => w.network.length) || parts(s) === parts(next)) return next;
  const all = variantsOf(s);
  // Tuned while Before tune itself was in use: the new parts are a variant of their own.
  return withVariants(next, { ...all, name: all.name === BEFORE ? freeName(all) : all.name, before: inUse(s, BEFORE) });
}

/** The sentence a build's or a tune's toast ends with when it kept the parts from before. */
export const KEPT_LINE = `The parts from before are the variant ${BEFORE}.`;

/** The project with the crossover in use only: what a link and the exports made from it carry unless asked for more. */
export function onlyInUse(s0: AppState): AppState {
  const s = canonical(s0);
  if (!s.speaker.variants) return s;
  const { variants: _, ...speaker } = s.speaker;
  return { ...s, speaker };
}
