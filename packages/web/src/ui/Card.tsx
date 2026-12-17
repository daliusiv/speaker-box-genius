import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CardHead } from "./CardHead.tsx";
import { cardMenu, HelpScope, useCardHelp } from "./CardMenu.tsx";
import { collectHelpGroups, type HelpEntry } from "./Help.tsx";
import { Menu, type MenuItem } from "./Menu.tsx";

/**
 * A panel whose title row is a `CardHead` band: the title, then actions on the right, then a ⋯
 * menu: the card's `menu` items, Help (the whole card: `about` first, the fields outside its rows,
 * then each fold row under its title), and `remove` last under a separator. The ⋯ shows only when
 * it has something in it. Its fold rows have no ⓘ of their own: the card's Help lists them.
 */
export function Card(props: {
  title?: string;
  lead?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  flush?: boolean;
  /** Fields that only show after a choice: listed in the card's Help with the ones on screen. */
  help?: readonly HelpEntry[];
  /** The ⋯ menu's own items, and what deletes or removes the card (last, under a separator). */
  menu?: { items?: readonly MenuItem[]; remove?: readonly MenuItem[] };
  /** What the card is for: the first entry of its Help ("About <title>"). */
  about?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const help = useCardHelp({ root: ref, title: props.title ?? "", about: props.about, extra: props.help });
  // Help shows in the menu only when there's something to explain (checked after each render, as fields come and go).
  const [explained, setExplained] = useState(false);
  useLayoutEffect(() => {
    const now = !!props.about || (props.help?.length ?? 0) > 0 || collectHelpGroups(ref.current).length > 0;
    if (now !== explained) setExplained(now);
  });
  const menu = props.menu;
  const hasMenu = !!props.title && (explained || !!menu?.items?.length || !!menu?.remove?.length);
  return (
    <section className="ui-card" ref={ref}>
      {(props.title || props.lead || props.actions) && (
        <CardHead
          lead={props.lead}
          title={props.title ?? null}
          actions={
            (props.actions || hasMenu) && (
              <>
                {props.actions}
                {hasMenu && <Menu label={`More for ${props.title}`} icon="more" iconOnly align="end" items={() => cardMenu({ items: menu?.items, help: help.item(), remove: menu?.remove })} />}
              </>
            )
          }
        />
      )}
      <HelpScope.Provider value={!!props.title}>{props.flush ? props.children : <div className="ui-card-body">{props.children}</div>}</HelpScope.Provider>
      {help.sheet}
    </section>
  );
}
