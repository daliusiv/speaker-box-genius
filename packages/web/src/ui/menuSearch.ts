/** A dropdown with more options than this gets a search field above them. */
export const SEARCH_ABOVE = 10;

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Whether an option's name holds every word typed, in any order, whatever the case or accents. An empty search matches everything. */
export function matchesSearch(label: string, query: string): boolean {
  const name = fold(label);
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => name.includes(word));
}
