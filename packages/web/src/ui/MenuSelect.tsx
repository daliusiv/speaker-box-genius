import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "../Icon.tsx";
import { Button } from "./Button.tsx";
import { MenuBase, MenuItems, searchItems, type MenuItem } from "./Menu.tsx";
import { SEARCH_ABOVE } from "./menuSearch.ts";
import { ScrollFade } from "./ScrollFade.tsx";
import { TextField } from "./TextField.tsx";
import { NARROW, useMedia } from "./useMedia.ts";

/** One choice of a `MenuSelect`: its name, a short name for the box, a tag (WinISD, Default), numbers, a picture and a line. */
export type MenuOption<T extends string | number> = {
  value: T;
  /** The choice's name, in the menu (and in the box, unless `short`). */
  label: string;
  /** A shorter name for the box when `label` is too long for the field's width ("Cold" for "Cold (datasheet)"). */
  short?: string;
  /** A tag beside the name (WinISD, Hornresp, Default). */
  tag?: string;
  /** Numbers after the name (`48 L · 32 Hz`), after the tag when both are given. */
  detail?: string;
  /** A picture before the name (a `MiniResponse`, a `Dot`, an `Icon`). */
  icon?: ReactNode;
  /** One line under the name: what the choice does (or, on a `disabled` one, why it can't be picked now). */
  description?: string;
  /** Can't be picked now: greyed out, its line says why. */
  disabled?: boolean;
  /** Can't be picked, but answers a tap with why (`onRefused`, a toast): looks as usual, marked so for screen readers. */
  refused?: boolean;
  /** A divider before this choice (a group of its own after the others). */
  divider?: boolean;
};

/** A row after the choices that does something instead of picking a value ("Add a box…"): no tick. */
export type MenuAction = { label: string; onSelect: () => void };

/** The help line of a set of choices, as the help sheet lists `RadioCards`: "Name (tag): line · …". */
export const optionsHelp = (options: readonly MenuOption<string | number>[]) =>
  options.map((o) => `${o.label}${o.tag ? ` (${o.tag})` : ""}${o.description ? `: ${o.description}` : ""}`).join(" · ");

type MenuSelectCommon<T extends string | number> = {
  /** The field's name: the list's label, the window's title and the trigger's accessible name ("Coil model: Le"). */
  label: string;
  value: T;
  onChange: (v: T) => void;
  /** What the field does: listed in the help sheet before every option's line (the lines alone without it). */
  help?: string;
  /** `false`: the options say what they are (48 kHz, a design's name): Help lists the field's `help` only. */
  helpOptions?: boolean;
  /** Shown in the box while `value` is none of the options (nothing picked yet); never a choice in the list. */
  placeholder?: string;
  align?: "start" | "end";
  /** The trigger's id, so a `FieldRow` label names it. */
  id?: string;
  /** Called as the list or the window opens (a tap, a click, ArrowDown): to work out what the rows show only when needed. */
  onOpen?: () => void;
  /** A tap on a `refused` choice. */
  onRefused?: (value: T) => void;
  /** `onChange` also runs when the ticked choice is picked again (a pick that does something each time). */
  repick?: boolean;
  /** Rows after the choices that do something instead of picking a value. */
  actions?: readonly MenuAction[];
  /** A line at the list's foot (in the phone window, under the choices, outside the scrolling list). */
  footer?: string;
  /** The field can't be opened. */
  disabled?: boolean;
  /** From 768 px, the list pinned to the window under the field (in a scroll box that would clip it). */
  pinned?: boolean;
};

type MenuSelectOptions<T extends string | number> =
  | {
      options: readonly MenuOption<T>[];
      /** The box's text (and the value part of its accessible name); without it the current choice's short name. */
      display?: string;
      /** `"header"`: a chart header's pill with a caret instead of a field (`id`, `placeholder` and `help` aren't used). */
      look?: "field" | "header";
    }
  | {
      /** Called only while the list or the window is open (choices that cost something to work out): no search field, and Help lists the field's `help` only. */
      options: () => readonly MenuOption<T>[];
      display: string;
      /** Only the field: a header's pill names its current choice, which needs the options array. */
      look?: "field";
    };

export type MenuSelectProps<T extends string | number> = MenuSelectCommon<T> & MenuSelectOptions<T>;

/**
 * The app's dropdown: one of a set of choices as a field (or a chart header's pill). The box shows
 * the current one (its short name); the list shows every choice with its picture, tag, numbers and
 * line, the current one ticked. On a phone (a window narrower than 768 px) the list opens as a window
 * in the middle of the screen, elsewhere under the field. More than ten choices get a search field.
 * The only part for picking one value from a list: there is no native select in the app, and `Menu`
 * draws no field or header look.
 */
export function MenuSelect<T extends string | number>(props: MenuSelectProps<T>) {
  const narrow = useMedia(NARROW);
  const [open, setOpen] = useState(false);
  // Crossing 768 px swaps the window for the list (or back): either way it starts closed, so a window hidden by widening doesn't come back by itself.
  useEffect(() => setOpen(false), [narrow]);
  const array = typeof props.options === "function" ? undefined : props.options;
  const current = array?.find((o) => o.value === props.value);
  const shown = props.display ?? (current ? (current.short ?? current.label) : (props.placeholder ?? ""));
  const search = !!array && array.length > SEARCH_ABOVE;
  const header = props.look === "header";
  const name = header ? (current ? `${props.label}: ${current.label}` : props.label) : `${props.label}: ${shown}`;
  // The rows, built only while the list or the window is open.
  const rows = (): MenuItem[] => {
    const opts = typeof props.options === "function" ? props.options() : props.options;
    // In a list where some choice has a line, a tag or numbers, every name is set the same way (a choice without a line gets an empty one).
    const lines = opts.some((o) => o.description !== undefined || o.tag !== undefined || o.detail !== undefined);
    return [
      ...opts.flatMap((o): MenuItem[] => [
        ...(o.divider ? [{ kind: "separator" as const }] : []),
        {
          label: o.label,
          icon: o.icon,
          detail: [o.tag, o.detail].filter(Boolean).join(" · ") || undefined,
          description: o.description ?? (lines ? "" : undefined),
          checked: o.value === props.value,
          disabled: o.disabled,
          refused: o.refused,
          onSelect: () => {
            if (o.refused) props.onRefused?.(o.value);
            else if (props.repick || o.value !== props.value) props.onChange(o.value);
          },
        },
      ]),
      ...(props.actions ?? []).map((a) => ({ label: a.label, onSelect: a.onSelect })),
    ];
  };
  const openWindow = () => {
    props.onOpen?.();
    setOpen(true);
  };
  const trigger = {
    "aria-haspopup": "dialog" as const,
    "aria-expanded": open,
    "aria-label": name,
    disabled: props.disabled,
    onClick: openWindow,
    // ArrowDown opens the window, as it opens the list from 768 px; focus lands on the ticked choice.
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" || open) return;
      e.preventDefault();
      openWindow();
    },
  };
  return (
    <span
      className="ui-menu-select"
      // Usage stats name a click on it as they did the native select's.
      data-ph-capture-attribute-ui_part="select"
      // In the help sheet, as option cards were: the field's help (if any), then every option's line.
      data-help={props.help ?? ""}
      data-help-title={props.label}
      data-help-options={props.helpOptions === false || !array ? undefined : optionsHelp(array)}
    >
      {narrow ? (
        <div className="ui-menu" data-align={props.align ?? "end"}>
          {header ? (
            <Button variant="ghost" className="ui-menu-header" {...trigger}>
              {shown}
              <span className="ui-menu-header-caret" aria-hidden="true">
                <Icon name="chevronDown" />
              </span>
            </Button>
          ) : (
            <Button id={props.id} className="ui-menu-field" {...trigger}>
              <span className="ui-menu-field-value" title={shown}>
                {shown}
              </span>
              <Icon name="chevronDown" />
            </Button>
          )}
          {open && <SelectWindow title={props.label} items={rows()} search={search} footer={props.footer} onClose={() => setOpen(false)} />}
        </div>
      ) : header ? (
        <MenuBase header label={shown} ariaLabel={name} align={props.align ?? "end"} items={rows} disabled={props.disabled} onOpen={props.onOpen} footer={props.footer} pinned={props.pinned} />
      ) : (
        <MenuBase
          field
          id={props.id}
          label={props.label}
          value={shown}
          align={props.align ?? "end"}
          search={search}
          items={rows}
          disabled={props.disabled}
          onOpen={props.onOpen}
          footer={props.footer}
          pinned={props.pinned}
        />
      )}
    </span>
  );
}

/**
 * A `MenuSelect`'s choices on a phone: a small modal window in the middle of the screen, there only
 * while it is open. A tap picks and closes; the close button, Escape, Back or a tap outside closes
 * with nothing changed. Closing goes through the dialog's own close(), which puts focus back on the field.
 */
function SelectWindow(props: { title: string; items: readonly MenuItem[]; search: boolean; footer?: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    const d = ref.current;
    if (!d || d.open) return;
    d.showModal();
    // Start on the current choice (in view in a long list), not on the close button.
    const at = d.querySelector<HTMLElement>('[aria-checked="true"]');
    at?.focus({ preventScroll: true });
    at?.scrollIntoView({ block: "center" });
  }, []);
  const shut = () => ref.current?.close();
  const shown = props.search ? searchItems(props.items, query) : props.items;
  const onKey = (e: KeyboardEvent) => {
    // Choices and action rows alike (an action row is reachable as it is in the list).
    const list = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitemradio]:not(:disabled), [role=menuitem]:not(:disabled)") ?? [])];
    const at = list.indexOf(document.activeElement as HTMLElement);
    const typing = e.target instanceof HTMLInputElement;
    const go = (i: number) => list[(i + list.length) % list.length]?.focus();
    if (e.key === "ArrowDown") {
      e.preventDefault();
      go(at + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      // From the search field (nothing focused in the list yet) ArrowUp lands on the last choice.
      go(at < 0 ? list.length - 1 : at - 1);
    } else if (typing && e.key === "Enter") {
      e.preventDefault();
      list[0]?.click();
    } else if (!typing && e.key === "Home") {
      e.preventDefault();
      go(0);
    } else if (!typing && e.key === "End") {
      e.preventDefault();
      go(list.length - 1);
    }
  };
  return (
    <dialog
      ref={ref}
      className="ui-select-window"
      aria-label={props.title}
      // React passes a dialog's close up the component tree: a window this one sits in (the driver database) must not take it for its own.
      onClose={(e) => {
        e.stopPropagation();
        if (e.target === ref.current) props.onClose();
      }}
      onCancel={(e) => e.stopPropagation()}
      onClick={(e) => {
        // A click on the dialog itself is either the backdrop or the window's own empty space (under a short or filtered list): only the backdrop closes.
        if (e.target !== ref.current) return;
        e.stopPropagation();
        const r = ref.current.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (!inside) shut();
      }}
      onKeyDown={onKey}
    >
      <header className="ui-sheet-head">
        <h2>{props.title}</h2>
        <span className="ui-sheet-actions">
          <Button variant="ghost" icon="close" label="Close" onClick={shut} />
        </span>
      </header>
      {props.search && (
        <TextField
          className="ui-menu-search"
          icon="search"
          placeholder="Search"
          autoComplete="off"
          spellCheck={false}
          aria-label={`Search: ${props.title}`}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      )}
      <div className="ui-select-window-list" role="menu" aria-label={props.title}>
        <MenuItems items={shown} close={shut} />
        {shown.length === 0 && <p className="ui-menu-empty">No matches</p>}
      </div>
      <ScrollFade />
      {props.footer && <p className="ui-menu-foot">{props.footer}</p>}
    </dialog>
  );
}
