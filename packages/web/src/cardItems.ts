import { createContext, useContext, useEffect } from "react";
import type { MenuItem } from "./ui/Menu.tsx";

/**
 * A box card's own ⋯ items that its body adds (Find best tuning…, #1345 item 37): the card's
 * menu reads them as it opens, after its own items and before Help.
 */
export const CardItems = createContext<{ current: MenuItem[] } | null>(null);

/** Put these items in the enclosing card's ⋯ (kept up to date on every render; gone when the body goes). */
export function useCardItems(items: MenuItem[] | null): void {
  const slot = useContext(CardItems);
  useEffect(() => {
    if (!slot) return;
    slot.current = items ?? [];
    return () => {
      slot.current = [];
    };
  });
}
