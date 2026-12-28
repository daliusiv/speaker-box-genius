import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Button, type ButtonVariant } from "./Button.tsx";
import { Icon, type IconName } from "../Icon.tsx";
import { matchesSearch } from "./menuSearch.ts";
import { TextField } from "./TextField.tsx";

export type MenuItem =
  | {
      kind?: "item";
      label: string;
      icon?: ReactNode;
      onSelect: () => void;
      /** A rich item: a line under the label, and numbers beside it. */
      description?: ReactNode;
      detail?: ReactNode;
      /** A choice in a set (the current one ticked): the item becomes a menuitemradio. */
      checked?: boolean;
      /** Removes or clears something: drawn in the over-limit colour. */
      danger?: boolean;
      /** Can't be picked now (its description says why); keyboard focus skips it. */
      disabled?: boolean;
      /** Can't be picked, but still answers a click with why (a toast): marked so for screen readers only, looks as usual. */
      refused?: boolean;
      /** A tooltip on the item (what it is, for a short label). */
      title?: string;
    }
  | { kind: "link"; label: string; href: string; icon?: ReactNode }
  | { kind: "separator" }
  /** A small heading over the items after it (a group in a longer menu). */
  | { kind: "heading"; label: string };

/** One item for a menu list built by hand (a menu with its own placement or extras). */
export function MenuItemButton(props: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "role">) {
  return <button {...props} type="button" role="menuitem" className={["ui-menu-item", props.className].filter(Boolean).join(" ")} />;
}

/** While a search is typed: the items whose name fits it (headings and separators leave with their groups). */
export function searchItems(items: readonly MenuItem[], query: string): readonly MenuItem[] {
  if (!query.trim()) return items;
  return items.filter((it) => (it.kind === undefined || it.kind === "item" || it.kind === "link") && matchesSearch(it.label, query));
}

/** A menu's items as rows (the list of a `Menu`, and of a `MenuSelect`'s window on a phone). `close` runs before an item's own action. */
export function MenuItems(props: { items: readonly MenuItem[]; close: () => void }) {
  const close = props.close;
  return (
    <>
      {props.items.map((it, i) =>
        it.kind === "separator" ? (
          <hr key={i} className="ui-menu-sep" />
        ) : it.kind === "heading" ? (
          <div key={i} className="ui-menu-head" role="presentation">
            {it.label}
          </div>
        ) : it.kind === "link" ? (
          <a key={i} className="ui-menu-item" role="menuitem" href={it.href} target="_blank" rel="noopener" onClick={close}>
            {it.icon}
            {it.label}
          </a>
        ) : (
          <button
            key={i}
            type="button"
            className={
              it.description !== undefined || it.checked !== undefined ? `ui-menu-item ui-menu-item-rich${it.icon ? "" : " ui-menu-item-noicon"}` : "ui-menu-item"
            }
            data-tone={it.danger ? "danger" : undefined}
            role={it.checked !== undefined ? "menuitemradio" : "menuitem"}
            aria-checked={it.checked}
            disabled={it.disabled}
            aria-disabled={it.disabled || it.refused || undefined}
            title={it.title}
            onClick={() => {
              close();
              it.onSelect();
            }}
          >
            {it.icon}
            {it.description !== undefined || it.detail !== undefined ? (
              <span className="ui-menu-item-text">
                <span className="ui-menu-item-label">
                  {it.label}
                  {it.detail !== undefined && <span className="ui-menu-item-detail">{it.detail}</span>}
                </span>
                {it.description !== undefined && <span className="ui-menu-item-desc">{it.description}</span>}
              </span>
            ) : (
              it.label
            )}
            {it.checked !== undefined && <span className="ui-menu-item-check">{it.checked && <Icon name="check" />}</span>}
          </button>
        ),
      )}
    </>
  );
}

/** What `MenuBase` takes: `Menu`'s props plus the field and chart-header looks that only `MenuSelect` draws. */
export type MenuBaseProps = {
  label: string;
  /** The list's items, or a function that makes them: called only while the list is open (for items that cost something to work out). */
  items: readonly MenuItem[] | (() => readonly MenuItem[]);
  variant?: ButtonVariant;
  icon?: IconName;
  /** Icon-only trigger: `label` is the accessible name. */
  iconOnly?: boolean;
  align?: "start" | "end";
  /** Labelled trigger without the ▾ (the label already says it opens choices). */
  caret?: boolean;
  /** Start open (the /ui catalogue and screenshots). */
  defaultOpen?: boolean;
  /** A trigger that looks like a field (a select): it shows `value`, with a chevron. */
  field?: boolean;
  value?: ReactNode;
  disabled?: boolean;
  /** A line at the foot of the list. */
  footer?: ReactNode;
  /**
   * The list pinned to the window under the trigger, as tall as fits (in a scroll box that would clip it), from 768 px.
   * Without it, a list the scroll box round it would cut is pinned the same way, at its own width.
   * `"content"`: as wide as its items, not the rich list's width. `"always"`: at every width (a trigger in a
   * sideways scroll row on a phone too, #1554), the list's own width, kept inside the window.
   */
  pinned?: boolean | "content" | "always";
  /** The list's accessible name when it differs from the trigger's (a button "Add a box", its list "Box type"). */
  listLabel?: string;
  /** A tooltip on the trigger. */
  title?: string;
  className?: string;
  /** Called as the list opens (to work out what it shows only when it's needed). */
  onOpen?: () => void;
  /** A labelled trigger's accessible name when its visible label is too short to say what it is (e.g. a unit). */
  ariaLabel?: string;
  /** Drawn before a labelled trigger's label (a mark that isn't one of the icons). */
  lead?: ReactNode;
  /** The field trigger's id (with `field`), so a label can name it. */
  id?: string;
  /** A chart header's picker: one pill (the segmented pill's look) with a caret. `ariaLabel` names it. */
  header?: boolean;
  /** A labelled trigger as wide as its container: content from the left, the label takes the rest and is cut with an ellipsis, the caret at the right. */
  fill?: boolean;
  /** A trigger in a bar at the window's foot (the phone's bottom bar): the lead over the label, a small ▴ after the label, the list opens upward. `ariaLabel` names it. */
  bar?: boolean;
  /** A search field above the items (a long list of choices): typing keeps the items whose name fits; focus starts in it. */
  search?: boolean;
};

/**
 * A button that opens a list of actions (or switches a view). Arrow keys move, Home/End jump,
 * Escape or a click outside closes and puts focus back on the button. It draws no field and no
 * chart-header pill: picking one value from a list is a `MenuSelect`.
 */
export function Menu(props: Omit<MenuBaseProps, "field" | "value" | "id" | "header" | "search">) {
  return <MenuBase {...props} />;
}

/** Further left than any window is wide (px). */
const AWAY = 10_000;

/**
 * Measures a list that may reach past the window's side, moved far to the left meanwhile (`left` and
 * `right` are where it really is). Measured in place, a phone's browser widens the whole page to it and
 * keeps that width after the list has slid back in (#1819); nothing left of the page widens it.
 */
function measured<T>(list: HTMLElement, read: (r: { left: number; right: number; top: number }) => T): T {
  const { transform } = list.style;
  const at = Number(/translateX\((-?[\d.]+)px\)/.exec(transform)?.[1] ?? 0);
  list.style.transform = `translateX(${at - AWAY}px)`;
  try {
    const r = list.getBoundingClientRect();
    return read({ left: r.left + AWAY, right: r.right + AWAY, top: r.top });
  } finally {
    list.style.transform = transform;
  }
}

/** The app's side panel round an element, when it is the one that scrolls (on a phone the page does). */
function panelOf(el: Element | null | undefined): HTMLElement | null {
  const panel = el?.closest("dialog") ? null : el?.closest<HTMLElement>(".panel");
  return panel && /auto|scroll/.test(getComputedStyle(panel).overflowY) ? panel : null;
}

/** Top and bottom of what shows of a window's content round an element: its scrolling body's, between the window's title and its buttons. Undefined outside a window. */
function windowBody(el: Element | null | undefined): { top: number; bottom: number } | undefined {
  const dialog = el?.closest("dialog");
  if (!dialog) return undefined;
  const d = dialog.getBoundingClientRect();
  let { top, bottom } = d;
  for (let e = el!.parentElement; e && e !== dialog; e = e.parentElement) {
    if (!/auto|scroll|hidden|clip/.test(getComputedStyle(e).overflowY)) continue;
    const r = e.getBoundingClientRect();
    top = Math.max(top, r.top);
    bottom = Math.min(bottom, r.bottom);
  }
  return { top, bottom };
}

/** Would a scroll box round the list (the app's side panel) cut it where it is? Lists in a window (`<dialog>`) stay as they are, and the page itself has its own limits below. */
function cutByScrollBox(list: HTMLElement): boolean {
  if (list.closest("dialog")) return false;
  const r = list.getBoundingClientRect();
  for (let e = list.parentElement; e && e !== document.body; e = e.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(e).overflowY)) continue;
    const b = e.getBoundingClientRect();
    const left = b.left + e.clientLeft;
    const top = b.top + e.clientTop;
    if (r.left < left || r.right > left + e.clientWidth || r.top < top || r.bottom > top + e.clientHeight) return true;
  }
  return false;
}

/**
 * The list under a trigger, with every trigger look: what `Menu` and `MenuSelect` (the field and
 * the chart-header pill) draw. Used inside the kit only; screens use `Menu` or `MenuSelect`.
 */
export function MenuBase(props: MenuBaseProps) {
  const [open, setOpen] = useState(props.defaultOpen ?? false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const items = () => [...(root.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled), [role=menuitemradio]:not(:disabled)") ?? [])];
  const [place, setPlace] = useState<CSSProperties | undefined>();
  const [query, setQuery] = useState("");
  // A search starts empty each time the list opens, with focus in it.
  useEffect(() => {
    if (!props.search) return;
    if (open) root.current?.querySelector<HTMLInputElement>(".ui-menu-search input")?.focus();
    else setQuery("");
  }, [open, props.search]);
  useLayoutEffect(() => {
    const wide = matchMedia("(min-width: 768px)").matches;
    const drawn = root.current?.querySelector<HTMLElement>(".ui-menu-list");
    // Not asked to be pinned, but the side panel would cut the list (#1863): pinned too, at its own width.
    const cut = open && !props.pinned && !props.bar && wide && !!drawn && cutByScrollBox(drawn);
    if (!open || (!props.pinned && !cut) || (props.pinned !== "always" && !wide)) {
      setPlace(undefined);
      return;
    }
    const fit = () => {
      const b = root.current?.querySelector("button")?.getBoundingClientRect();
      if (!b) return;
      const list = root.current?.querySelector<HTMLElement>(".ui-menu-list");
      const own = cut || props.pinned === "content" || props.pinned === "always";
      const width = own ? (list?.offsetWidth ?? 0) : Math.min(360, innerWidth - 24);
      const at = props.align === "end" ? Math.max(12, b.right - width) : b.left;
      const left = cut || props.pinned === "always" ? Math.max(12, Math.min(at, innerWidth - 12 - width)) : at;
      // Under the button, or over it when it doesn't fit below and there's more room above.
      const h = list?.scrollHeight ?? 0;
      const below = innerHeight - b.bottom - 6 - 12;
      // A bar that stays at the window's top (`data-top-bar`, the Speaker bar) is drawn over the page: a list opening upward ends under it.
      const bar = root.current?.closest("dialog") ? undefined : document.querySelector("[data-top-bar]")?.getBoundingClientRect();
      const above = b.top - 6 - Math.max(0, bar?.bottom ?? 0) - 12;
      const up = h > below && above > below;
      const vert = up ? { top: "auto", bottom: innerHeight - b.top + 6 } : { top: b.bottom + 6 };
      setPlace({ position: "fixed", left, right: "auto", ...vert, width: own ? undefined : width, maxHeight: Math.max(160, up ? above : below), overflowY: "auto" });
    };
    fit();
    addEventListener("scroll", fit, true);
    addEventListener("resize", fit);
    return () => {
      removeEventListener("scroll", fit, true);
      removeEventListener("resize", fit);
    };
  }, [open, props.pinned, props.align, props.bar]);
  // A list that would run off the window's side (its button mid-row on a phone) slides back in.
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (!open || place) {
      setShift(0);
      return;
    }
    const list = root.current?.querySelector<HTMLElement>(".ui-menu-list");
    if (!list) return;
    measured(list, (r) => {
      const margin = 8;
      const left = r.left - shift;
      const right = r.right - shift;
      const vw = document.documentElement.clientWidth;
      setShift(left < margin ? margin - left : right > vw - margin ? Math.max(margin - left, vw - margin - right) : 0);
    });
  }, [open, place]);
  // A list that would run off the window's bottom (or under a bar fixed there, `data-bottom-bar`)
  // opens upward when there's more room above, and scrolls if it fits neither way.
  const [vertical, setVertical] = useState<CSSProperties | undefined>();
  useLayoutEffect(() => {
    if (!open || place) {
      setVertical(undefined);
      return;
    }
    const list = root.current?.querySelector<HTMLElement>(".ui-menu-list");
    if (!list) return;
    measured(list, (r) => {
      const b = root.current?.querySelector("button")?.getBoundingClientRect();
      if (!b) return;
      // A bar at the window's foot: the list opens upward (CSS); here it only gets a max height when it is taller than the room above.
      if (props.bar) {
        const room = Math.max(120, b.top - 8 - 16);
        return setVertical(list.scrollHeight > room ? { maxHeight: room, overflowY: "auto" } : undefined);
      }
      const margin = 8;
      const gap = r.top - b.bottom;
      const bar = [...document.querySelectorAll<HTMLElement>("[data-bottom-bar]")].map((e) => e.getBoundingClientRect()).find((r) => r.height > 0);
      // Inside a window (a <dialog>, which clips) the edges of the part of it that scrolls are the limits, not the page's (#1939).
      // The margin is kept to the window's own edge; a list may end right at the scrolling part's.
      const win = root.current?.closest("dialog")?.getBoundingClientRect();
      const box = windowBody(root.current);
      const floor = Math.min(Math.min(innerHeight, bar ? bar.top : innerHeight, win ? win.bottom : innerHeight) - margin, box ? box.bottom : innerHeight);
      const ceil = Math.max(Math.max(0, win ? win.top : 0) + margin, box ? box.top : 0);
      // Only for a button on screen (one just tapped), not a list shown open off screen (/ui catalogue).
      // A button partly under the window's foot still counts: its list opens upward (Build › Export, T-069).
      if (b.bottom < 0 || b.top > floor + margin) return setVertical(undefined);
      const below = floor - b.bottom - Math.max(gap, 0);
      const above = b.top - ceil - Math.max(gap, 0);
      const h = list.scrollHeight;
      if (h <= below) return setVertical(undefined);
      const up = above > below;
      const room = Math.max(120, up ? above : below);
      setVertical({ ...(up ? { top: "auto", bottom: `calc(100% + ${Math.max(gap, 0)}px)` } : {}), ...(h > room ? { maxHeight: room, overflowY: "auto" } : {}) });
    });
  }, [open, place, props.bar]);
  // A list too tall for its room, pinned or in a window, scrolls: it opens with the ticked choice in view.
  const placed = !!place || (!!vertical?.maxHeight && !!root.current?.closest("dialog"));
  useLayoutEffect(() => {
    const list = placed ? root.current?.querySelector<HTMLElement>(".ui-menu-list") : null;
    const ticked = list?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!list || !ticked || list.scrollHeight <= list.clientHeight) return;
    const l = list.getBoundingClientRect();
    const t = ticked.getBoundingClientRect();
    if (t.top < l.top || t.bottom > l.bottom) list.scrollTop += t.top - l.top - (l.height - t.height) / 2;
  }, [placed]);
  // In the side panel the list closes once its field has scrolled out of the panel (#1942).
  useEffect(() => {
    const button = root.current?.querySelector("button");
    const panel = panelOf(button);
    if (!open || !button || !panel) return;
    const onScroll = () => {
      const b = button.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      // Under the panel's tabs, which stay at its top, is out of view too.
      const top = panel.querySelector(":scope > .panel-tabs")?.getBoundingClientRect().bottom ?? p.top;
      if (b.bottom > top && b.top < p.bottom) return;
      // The focus goes back to the field, without scrolling the panel back to it.
      if (root.current?.contains(document.activeElement)) button.focus({ preventScroll: true });
      setOpen(false);
    };
    panel.addEventListener("scroll", onScroll);
    return () => panel.removeEventListener("scroll", onScroll);
  }, [open]);
  const focusTrigger = () => root.current?.querySelector<HTMLButtonElement>("button")?.focus();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const onKey = (e: KeyboardEvent) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => list[(i + list.length) % list.length]?.focus();
    // Opened with a click nothing in the list has focus yet: ↑ and ↓ move from the ticked item, as after opening with ↓.
    const from = at < 0 && !props.search ? list.findIndex((el) => el.getAttribute("aria-checked") === "true") : at;
    // In the search field Home and End move the caret, and Enter picks the first item that fits.
    const typing = e.target instanceof HTMLInputElement;
    if (typing && (e.key === "Home" || e.key === "End")) return;
    if (typing && e.key === "Enter" && open) {
      e.preventDefault();
      list[0]?.click();
      return;
    }
    if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
      focusTrigger();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        props.onOpen?.();
        setOpen(true);
        requestAnimationFrame(() => {
          if (props.search) return;
          const all = items();
          (all.find((el) => el.getAttribute("aria-checked") === "true") ?? all[0])?.focus();
        });
      } else go(from + 1);
    } else if (e.key === "ArrowUp" && open) {
      e.preventDefault();
      // From the search field, or with nothing ticked, ArrowUp lands on the last item.
      go(from < 0 ? list.length - 1 : from - 1);
    } else if (e.key === "Home" && open) {
      e.preventDefault();
      go(0);
    } else if (e.key === "End" && open) {
      e.preventDefault();
      go(list.length - 1);
    } else if (e.key === "Tab" && open) setOpen(false);
  };

  const close = () => {
    setOpen(false);
    focusTrigger();
  };
  const all = open ? (typeof props.items === "function" ? props.items() : props.items) : [];
  const shown = props.search ? searchItems(all, query) : all;

  return (
    <div className={["ui-menu", props.className].filter(Boolean).join(" ")} ref={root} data-align={props.align ?? "start"} data-fill={props.fill ? "" : undefined} data-bar={props.bar ? "" : undefined} onKeyDown={onKey}>
      {props.field ? (
        <Button
          id={props.id}
          className="ui-menu-field"
          aria-haspopup="menu"
          title={props.title}
          aria-expanded={open}
          aria-controls={id}
          aria-label={typeof props.value === "string" ? `${props.label}: ${props.value}` : props.label}
          disabled={props.disabled}
          onClick={() => {
            if (!open) props.onOpen?.();
            setOpen(!open);
          }}
        >
          <span className="ui-menu-field-value" title={typeof props.value === "string" ? props.value : undefined}>{props.value}</span>
          <Icon name="chevronDown" />
        </Button>
      ) : props.header ? (
        <Button
          variant="ghost"
          className="ui-menu-header"
          icon={props.icon}
          aria-label={props.ariaLabel}
          aria-haspopup="menu"
          title={props.title}
          aria-expanded={open}
          aria-controls={id}
          disabled={props.disabled}
          onClick={() => {
            if (!open) props.onOpen?.();
            setOpen(!open);
          }}
        >
          {props.label}
          <span className="ui-menu-header-caret" aria-hidden="true">
            <Icon name="chevronDown" />
          </span>
        </Button>
      ) : props.bar ? (
        <Button
          variant="ghost"
          className="ui-menu-bar"
          aria-label={props.ariaLabel}
          aria-haspopup="menu"
          title={props.title}
          aria-expanded={open}
          aria-controls={id}
          disabled={props.disabled}
          onClick={() => {
            if (!open) props.onOpen?.();
            setOpen(!open);
          }}
        >
          <span className="ui-menu-bar-lead" aria-hidden="true">
            {props.lead}
          </span>
          <span className="ui-menu-bar-text">
            <span className="ui-menu-label" title={props.label}>
              {props.label}
            </span>
            <Icon name="chevronUp" size={12} />
          </span>
        </Button>
      ) : props.iconOnly && props.icon ? (
        <Button variant={props.variant ?? "ghost"} icon={props.icon} label={props.label} title={props.title} aria-haspopup="menu" aria-expanded={open} aria-controls={id} disabled={props.disabled} onClick={() => setOpen(!open)} />
      ) : (
        <Button
          variant={props.variant ?? "secondary"}
          icon={props.icon}
          aria-label={props.ariaLabel}
          aria-haspopup="menu"
          title={props.title}
          aria-expanded={open}
          aria-controls={id}
          disabled={props.disabled}
          onClick={() => setOpen(!open)}
        >
          {props.lead}
          {props.fill ? <span className="ui-menu-label">{props.label}</span> : props.label}
          {props.caret !== false && <Icon name="chevronDown" size={16} />}
        </Button>
      )}
      {open && (
        <div className="ui-menu-list" role="menu" id={id} aria-label={props.listLabel ?? props.ariaLabel ?? props.label} style={place ?? (shift || vertical ? { ...vertical, ...(shift ? { transform: `translateX(${shift}px)` } : {}) } : undefined)}>
          {props.search && (
            <TextField
              className="ui-menu-search"
              icon="search"
              placeholder="Search"
              autoComplete="off"
              spellCheck={false}
              aria-label={`Search: ${props.ariaLabel ?? props.label}`}
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
          )}
          <MenuItems items={shown} close={close} />
          {props.search && !shown.some((it) => it.kind === undefined || it.kind === "item" || it.kind === "link") && <p className="ui-menu-empty">No matches</p>}
          {props.footer && <p className="ui-menu-foot">{props.footer}</p>}
        </div>
      )}
    </div>
  );
}
