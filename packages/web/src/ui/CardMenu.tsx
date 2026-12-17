import { createContext, useState, type RefObject } from "react";
import type { IconName } from "../Icon.tsx";
import { collectHelpGroups, HelpSheet, type HelpEntry, type HelpGroup } from "./Help.tsx";
import type { MenuItem } from "./Menu.tsx";

/** Inside a card whose ⋯ › Help lists its fold rows: those rows have no ⓘ of their own. */
export const HelpScope = createContext(false);

/**
 * A card's ⋯ menu in its one order: the card's own items, then Help, then (under a separator)
 * what deletes or removes it, always last.
 */
export function cardMenu(parts: { items?: readonly MenuItem[]; help?: MenuItem | null; remove?: readonly MenuItem[] }): MenuItem[] {
  const out: MenuItem[] = [...(parts.items ?? [])];
  if (parts.help) out.push(parts.help);
  if (parts.remove?.length) out.push({ kind: "separator" }, ...parts.remove);
  return out;
}

/**
 * The Help item of a card's ⋯ menu and the sheet it opens: the card's `about` line first, then its
 * fields (`collectHelpGroups`: the ones outside its rows, then each fold row under its title).
 * `item()` is null when there's nothing to explain, so the menu leaves Help out.
 */
export function useCardHelp(props: { root: RefObject<HTMLElement | null>; title: string; icon?: IconName; about?: string; extra?: readonly HelpEntry[]; only?: (el: Element) => boolean }) {
  const [groups, setGroups] = useState<HelpGroup[] | null>(null);
  const collect = (): HelpGroup[] => {
    const found = collectHelpGroups(props.root.current, { only: props.only });
    const loose = found[0] && !found[0].heading ? found[0] : { entries: [] };
    const rest = found.filter((g) => g !== loose);
    const more = (props.extra ?? []).filter((x) => !found.some((g) => g.entries.some((e) => e.label === x.label)));
    const head = [...(props.about ? [{ label: `About ${props.title}`, text: props.about }] : []), ...loose.entries, ...more];
    return [{ entries: head }, ...rest].filter((g) => g.entries.length > 0);
  };
  const item = (): Extract<MenuItem, { onSelect: () => void }> | null => (collect().length ? { label: "Help", onSelect: () => setGroups(collect()) } : null);
  const sheet = <HelpSheet open={groups !== null} onClose={() => setGroups(null)} title={props.title} icon={props.icon} entries={[]} groups={groups ?? []} />;
  return { item, sheet };
}
