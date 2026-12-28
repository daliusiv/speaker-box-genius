import { Fragment, useState } from "react";
import type { IconName } from "../Icon.tsx";
import { Button } from "./Button.tsx";
import { Sheet } from "./Sheet.tsx";

/** One explained field: its label, what it does, and a guide to read more (opens in a new tab). */
export type HelpEntry = { label: string; text: string; link?: { href: string; text: string } };

/** A part of a card's help: the fields outside its rows (no heading), or one fold row (its title as the heading). */
export type HelpGroup = { heading?: string; entries: HelpEntry[] };

/** A row's field help as entries, for `Section help` (fields that only appear after a choice). */
export const helpEntries = (help: Readonly<Record<string, string>>): HelpEntry[] => Object.entries(help).map(([label, text]) => ({ label, text }));

/** A field's label for the help sheet: its help title, its kit label, or a legacy label's text. */
function labelOf(el: Element): string {
  const titled = el.getAttribute("data-help-title");
  if (titled) return titled;
  if (el.matches("p")) return "More";
  const kit = el.querySelector(".ui-field-label, .ui-readout > span")?.textContent?.trim();
  if (kit) return kit;
  const span = el.querySelector(":scope > span")?.textContent?.trim();
  return span || el.textContent?.trim().slice(0, 40) || "";
}

/**
 * The help texts of the fields under `root`, in page order: every `data-help` (the `help` of
 * Num, Choose, Fixed, FieldRow and MenuSelect) and every option-card group with its choices. With
 * `skipRows`, fields inside a collapsible row (`.ui-section`) are left to that row's own help.
 */
export function collectHelp(root: Element | null, opts: { skipRows?: boolean; only?: (el: Element) => boolean } = {}): HelpEntry[] {
  if (!root) return [];
  const out: HelpEntry[] = [];
  const seen = new Set<string>();
  /** Each explained field's entry, so its own option cards join it instead of repeating its label. */
  const owners = new Map<Element, HelpEntry>();
  const add = (label: string, text: string, el?: Element) => {
    const href = el?.getAttribute("data-help-href");
    const link = href ? { href, text: el!.getAttribute("data-help-link") ?? href } : undefined;
    const k = `${label}|${text}|${href ?? ""}`;
    if (!label || !(text || link) || seen.has(k)) return;
    seen.add(k);
    const e: HelpEntry = { label, text, ...(link ? { link } : {}) };
    out.push(e);
    if (el) owners.set(el, e);
  };
  for (const el of root.querySelectorAll("[data-help], fieldset.ui-radio-cards")) {
    if (opts.skipRows && el.closest(".ui-section") && root.contains(el.closest(".ui-section"))) continue;
    if (opts.only && !opts.only(el)) continue;
    if (el.matches("fieldset")) {
      const options = [...el.querySelectorAll(".ui-radio-card")].map((c) => {
        const chip = c.querySelector(".ui-radio-card-aside .ui-chip")?.textContent?.trim();
        const desc = c.querySelector(".ui-radio-card-desc")?.textContent?.trim();
        const title = c.querySelector(".ui-radio-card-title")?.firstChild?.textContent?.trim();
        return `${title}${chip ? ` (${chip})` : ""}${desc ? `: ${desc}` : ""}`;
      });
      const owner = el.parentElement?.closest("[data-help]");
      const entry = owner && owners.get(owner);
      if (entry) entry.text = `${entry.text} ${options.join(" · ")}`;
      else add(el.querySelector("legend")?.textContent?.trim() ?? "", options.join(" · "));
    } else {
      // A dropdown of choices (MenuSelect) lists its options' lines after its own help, as option cards do.
      const options = el.getAttribute("data-help-options");
      // In a field row with a help of its own: one entry, the row's text and then the choices.
      const owner = !el.getAttribute("data-help") && options ? el.parentElement?.closest("[data-help]") : null;
      const entry = owner && owners.get(owner);
      if (entry && entry.label === labelOf(el)) {
        entry.text = `${entry.text} ${options}`;
        continue;
      }
      add(labelOf(el), [el.getAttribute("data-help") ?? "", options ?? ""].filter(Boolean).join(" "), el);
    }
  }
  return out;
}

/** The title of a fold row (`Section`), as its heading in a card's help. */
const rowTitle = (row: Element) => row.querySelector(":scope > summary .ui-section-title")?.textContent?.trim() ?? "";

/**
 * A whole card's help, grouped: first the fields outside its fold rows, then each fold row under
 * its title, in page order. It lists the same entries the card's ⓘ and each row's own ⓘ list
 * between them (a row's `help` that only shows after a choice included: `Section` keeps it in the
 * page when it has no ⓘ of its own), so nothing is lost when the ⓘs go.
 */
export function collectHelpGroups(root: Element | null, opts: { only?: (el: Element) => boolean } = {}): HelpGroup[] {
  if (!root) return [];
  const keep = opts.only ?? (() => true);
  const rows = [...root.querySelectorAll(".ui-section")].filter((r) => !r.parentElement?.closest(".ui-section") && keep(r));
  const groups: HelpGroup[] = [{ entries: collectHelp(root, { skipRows: true, only: keep }) }];
  for (const row of rows) {
    const found = collectHelp(row, { only: (el) => keep(el) && !el.hasAttribute("data-help-extra") });
    const extra = collectHelp(row, { only: (el) => keep(el) && el.hasAttribute("data-help-extra") }).filter((x) => !found.some((f) => f.label === x.label));
    groups.push({ heading: rowTitle(row), entries: [...found, ...extra] });
  }
  return groups.filter((g) => g.entries.length > 0);
}

/** An entry's text, then its guide link. */
function HelpEntryText(props: { entry: HelpEntry }) {
  const { text, link } = props.entry;
  return (
    <>
      {text}
      {link && (
        <>
          {text && " "}
          <a href={link.href} target="_blank" rel="noopener">
            {link.text}
          </a>
        </>
      )}
    </>
  );
}

/** The sheet that lists explained fields: full screen on phones, a centred panel on wider screens. */
export function HelpSheet(props: {
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: IconName;
  entries: HelpEntry[];
  /** In place of `entries`: the card's help in groups, each fold row under its title. */
  groups?: HelpGroup[];
}) {
  const grouped = props.groups?.filter((g) => g.entries.length > 0);
  return (
    <Sheet open={props.open} onClose={props.onClose} title={props.title} icon={props.icon} className="ui-help-sheet">
      {grouped ? (
        grouped.length ? (
          <div className="ui-help-list ui-help-grouped">
            {grouped.map((g, i) => (
              <Fragment key={`${i}|${g.heading ?? ""}`}>
                {g.heading && <h3 className="ui-subheading ui-help-group">{g.heading}</h3>}
                <dl>
                  {g.entries.map((e) => (
                    <div key={`${e.label}|${e.text}`}>
                      <dt>{e.label}</dt>
                      <dd>
                        <HelpEntryText entry={e} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </Fragment>
            ))}
          </div>
        ) : (
          <p className="ui-help-empty">Nothing here needs explaining.</p>
        )
      ) : props.entries.length ? (
        <dl className="ui-help-list">
          {props.entries.map((e) => (
            <div key={`${e.label}|${e.text}`}>
              <dt>{e.label}</dt>
              <dd>
                <HelpEntryText entry={e} />
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="ui-help-empty">Nothing here needs explaining.</p>
      )}
      <p className="ui-help-tip">
        <kbd>↑</kbd>/<kbd>↓</kbd> nudge a number · <kbd>Shift</kbd> ×10 · <kbd>Alt</kbd> ÷10
      </p>
    </Sheet>
  );
}

/**
 * An ⓘ that opens the help sheet for a part of the screen. `collect` reads the fields' help when
 * it opens (so it always matches what's there); `extra` adds fields that only appear after a choice.
 */
export function HelpButton(props: { title: string; icon?: IconName; collect: () => HelpEntry[]; extra?: readonly HelpEntry[]; className?: string }) {
  const [entries, setEntries] = useState<HelpEntry[] | null>(null);
  const open = () => {
    const found = props.collect();
    const more = (props.extra ?? []).filter((x) => !found.some((f) => f.label === x.label));
    setEntries([...found, ...more]);
  };
  return (
    <>
      <Button variant="ghost" icon="info" label={`About ${props.title}`} className={props.className} onClick={open} />
      <HelpSheet open={entries !== null} onClose={() => setEntries(null)} title={props.title} icon={props.icon} entries={entries ?? []} />
    </>
  );
}

/**
 * An explanation that lives in the help sheet only: its card's (or row's) Help lists it, as "More"
 * unless `label` names it, in its place among the fields. Nothing shows on the card.
 */
export function HelpText(props: { text: string; label?: string; link?: { href: string; text: string } }) {
  return <span hidden data-help={props.text} data-help-title={props.label ?? "More"} data-help-href={props.link?.href} data-help-link={props.link?.text} />;
}
