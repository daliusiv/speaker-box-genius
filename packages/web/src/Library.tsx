import { startTransition, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { REPO } from "./components.tsx";
import { track } from "./telemetry.ts";
import { DRIVER_AS_PR, SENS_TITLE, doubtsXmax, flagText, xmaxText, type DataQuality, type DbIndex } from "./library.ts";
import { useUnits } from "./units.ts";
import { boxSuits, suitsOpenBaffle, suitsOpenBaffleDsp } from "./boxType.ts";
import { Icon } from "./Icon.tsx";
import { looseToken, matchRank, matchToken, norm } from "./searchMatch.ts";
import { Button, ButtonLink, Chip, FieldButton, Hint, MenuSelect, ScrollFade, TextField } from "./ui/index.ts";
import type { SimDelta, SimilarInput, SimilarTier } from "@sbg/engine";
import { ROLE_NAME, type WayRole } from "./speaker.ts";
import { columnsForRole, ROLE_TYPES } from "./wayStyle.ts";
import { dF3Hz, rankForApp, similarRows, TIER_ORDER, TIER_TEXT, type SimilarBox, type SimilarRow } from "./similarApp.ts";

/**
 * Database browser: a button that opens a modal with search, filters and a
 * sortable table. Generic over the row type so drivers and passive radiators
 * share it.
 */

interface Column<R> {
  key: string;
  label: string;
  title?: string;
  /** Sort key; omit to make the column unsortable. */
  sort?: (r: R) => number | string | undefined;
  cell: (r: R) => ReactNode;
  num?: boolean;
  /** Hidden on narrow screens. */
  wide?: boolean;
  /** The sort key is the value turned round (best = highest first): the arrow shows the values' order. */
  reversed?: boolean;
}

interface ChipFilter<R> {
  key: string;
  label: string;
  kind: "chips" | "select";
  options: { value: string; text: string }[];
  match: (r: R, value: string) => boolean;
  hint?: string;
}

type Filters = Record<string, string[]>;

/** A closed list's rows: one array, so its effects don't run on every change of the project (#1815). */
const NO_ROWS: never[] = [];
/** Rows drawn first when a browser opens (a screenful and more). */
const FIRST_ROWS = 60;
/** Rows added each time the list is scrolled near its end. Drawing all ~2,000 rows made every
 * keypress, filter tap and pick take 1–2 s on a phone (field INP p75 1.2 s on the Driver tab). */
const MORE_ROWS = 200;
/** A tap this soon after the rows appear isn't aimed at one; it's a repeat of the tap that opened it. */
const TAP_GUARD_MS = 150;

function Browser<R extends { id: string; brand: string; model: string }>(props: {
  button: string;
  title: string;
  rows: R[];
  columns: Column<R>[];
  filters: ChipFilter<R>[];
  searchText: (r: R) => string;
  /** A promise back means the pick is still loading (a driver's file): the button says so until it settles. */
  onPick: (id: string) => void | Promise<unknown>;
  /** Filters set when the browser first opens (e.g. PRs only, drivers on request). */
  initialFilters?: Filters;
  /** A filter that follows where the browser was opened from (a way's role): set on open and
   * whenever it changes, shown as a removable chip; a search also counts the rows it hides. */
  preset?: { key: string; values: string[]; label: string };
  /** Shown above the table. */
  note?: ReactNode;
  /** Number on the button, if not every row (e.g. real PRs, not drivers offered as PRs). */
  count?: number;
  /** What's chosen now: the button shows it (like a dropdown) instead of `button`. */
  current?: string;
  /** Phones: the row's numbers on one line under its name (the table's columns are hidden). */
  summary: (r: R) => ReactNode;
  /** The chosen item in two parts on the button: the model bold, then brand · Ω · size, muted. */
  chosen?: { model: string; meta?: string };
  /** What the rows are ("drivers"): the search box then says how many there are. */
  noun?: string;
  /** No count badge on the button (the search box carries the count). */
  noCount?: boolean;
  /** Under the search row (the Similar mode's chips). */
  top?: ReactNode;
  /** In place of "N of M" above the table. */
  status?: ReactNode;
  /** Before "Nothing matches" when a search finds nothing (a way's picker: "Show all"). */
  empty?: ReactNode;
  /** Under the table. */
  foot?: ReactNode;
  /** The column to sort by; changing it re-sorts (Similar mode sorts by match). */
  sortKey?: string;
  /** Set to a function that opens the dialog (another button can open it). */
  opener?: { current: (() => void) | null };
  /** The dialog closed (picked, Esc, ✕ or the backdrop). */
  onClose?: () => void;
  /** How the visit to the list ended (usage stats): searched or filtered, how many matched, picked or not. */
  onDone?: (r: { searched: boolean; results: number; picked: boolean }) => void;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const preset = props.preset;
  const presetSig = preset ? `${preset.key}=${preset.values.join(",")}` : "";
  const [filters, setFilters] = useState<Filters>(() => ({ ...props.initialFilters, ...(preset && { [preset.key]: preset.values }) }));
  // Another way (or role) brings its own preset; the other filters stay.
  const lastPreset = useRef(presetSig);
  useEffect(() => {
    if (lastPreset.current === presetSig) return;
    const old = lastPreset.current.split("=")[0];
    lastPreset.current = presetSig;
    setFilters((f) => {
      const next = { ...f };
      if (old) delete next[old];
      if (preset) next[preset.key] = preset.values;
      return next;
    });
  }, [presetSig]);
  /** The preset filter is on as set (not changed or removed by hand). */
  const presetOn = !!preset && (filters[preset.key] ?? []).join(",") === preset.values.join(",");
  // The filters fold away behind a button, on every screen size.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();
  const filterCount = Object.values(filters).reduce((n, v) => n + v.length, 0);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: props.sortKey ?? "name", dir: 1 });
  useEffect(() => setSort({ key: props.sortKey ?? "name", dir: 1 }), [props.sortKey]);
  const [cursor, setCursor] = useState(0);
  // The dialog's contents (and the filtered list) only exist while it's open: with ~1,800
  // drivers the table alone was ~20k elements on first load. Search, filters and sort live
  // here, so reopening keeps them.
  const [isOpen, setIsOpen] = useState(false);
  // How many rows the table shows. Building ~2,000 rows takes seconds on a phone, and doing it
  // in the tap's own render left the screen frozen with no dialog, so people tapped again and
  // that tap picked a row. Now the dialog (header, search, a progress bar) paints first, then
  // the first rows; more follow as the list is scrolled near its end, so no render ever builds
  // the whole list.
  const [limit, setLimit] = useState(0);
  const table = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  // Taps on rows from before the rows were on screen (queued while the phone was busy) are ignored.
  const rowsShownAt = useRef(Infinity);

  const open = () => {
    if (dlg.current?.open) return;
    setIsOpen(true);
    picked.current = false;
    setLimit(0);
    rowsShownAt.current = Infinity;
    dlg.current?.showModal();
    setCursor(0);
    // Select the old query so typing replaces it.
    requestAnimationFrame(() => searchBox.current?.select());
  };
  if (props.opener) props.opener.current = open;
  const close = () => dlg.current?.close();

  // After the dialog has painted: the first rows.
  useEffect(() => {
    if (!isOpen || limit !== 0) return;
    let frame = 0;
    const timer = setTimeout(() => {
      frame = requestAnimationFrame(() => startTransition(() => setLimit(FIRST_ROWS)));
    });
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [isOpen, limit]);
  useEffect(() => {
    if (!isOpen || limit === 0 || rowsShownAt.current !== Infinity) return;
    const frame = requestAnimationFrame(() => (rowsShownAt.current = performance.now() + TAP_GUARD_MS));
    return () => cancelAnimationFrame(frame);
  }, [isOpen, limit]);
  const loading = isOpen && limit === 0;
  const picked = useRef(false);
  // What was just picked, while it loads: on a slow tablet the driver took a second or more to
  // arrive after the dialog closed, and the button looked as if the tap had done nothing.
  const [arriving, setArriving] = useState<string | null>(null);
  const pick = (id: string) => {
    picked.current = true;
    close();
    const done = props.onPick(id);
    if (done) {
      setArriving(props.rows.find((r) => r.id === id)?.model ?? "");
      const clear = () => setArriving(null);
      done.then(clear, clear);
    }
  };

  // The list follows the search, filters and sort a beat behind: the keypress or tap paints
  // first, and the new list is a background render that the next keypress can cut into.
  const listQuery = useDeferredValue(query);
  const listFilters = useDeferredValue(filters);
  const listSort = useDeferredValue(sort);
  /** Typed words with the list in its own order: rows go best match first (see `shown`). */
  const searchRanked = query.split(/\s+/).some((t) => norm(t)) && sort.key === (props.sortKey ?? "name") && sort.dir === 1;
  const shown = useMemo(() => {
    if (!isOpen || limit === 0) return NO_ROWS;
    const tokens = listQuery.split(/\s+/).map(norm).filter(Boolean);
    const filtered = (r: R) =>
      props.filters.every((f) => {
        const sel = listFilters[f.key];
        return !sel || sel.length === 0 || sel.some((v) => f.match(r, v));
      });
    let list = props.rows.filter((r) => filtered(r) && tokens.every(matchToken(props.searchText(r))));
    // Nothing matches as typed: letters in order ("um15" finds "UMII15-22").
    if (list.length === 0 && tokens.length > 0) list = props.rows.filter((r) => filtered(r) && tokens.every(looseToken(norm(props.searchText(r)))));
    const col = props.columns.find((c) => c.key === listSort.key);
    const key = col?.sort ?? ((r: R) => `${r.brand} ${r.model}`);
    // Typed words and the list in its own order (not a column picked): best matches first.
    if (tokens.length > 0 && listSort.key === (props.sortKey ?? "name") && listSort.dir === 1) {
      const rank = new Map(list.map((r) => [r, matchRank(r.model, props.searchText(r), tokens)]));
      return list.sort((a, b) => rank.get(a)! - rank.get(b)! || `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`, undefined, { numeric: true }));
    }
    return list.sort((a, b) => {
      const x = key(a);
      const y = key(b);
      // Missing values always go last, whichever way the column is sorted.
      if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      return c * listSort.dir || `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`, undefined, { numeric: true });
    });
  }, [isOpen, limit === 0, props.rows, props.columns, props.filters, props.searchText, listQuery, listFilters, listSort]);
  // A search with the preset on: how many more rows it finds without it ("+14 in other types").
  const outside = useMemo(() => {
    if (!isOpen || limit === 0 || !preset || !presetOn) return 0;
    const tokens = listQuery.split(/\s+/).map(norm).filter(Boolean);
    if (tokens.length === 0) return 0;
    const pf = props.filters.find((f) => f.key === preset.key);
    if (!pf) return 0;
    const others = (r: R) =>
      props.filters.every((f) => {
        const sel = listFilters[f.key];
        return f.key === preset.key || !sel || sel.length === 0 || sel.some((v) => f.match(r, v));
      });
    const hidden = (r: R) => others(r) && !preset.values.some((v) => pf.match(r, v));
    const n = props.rows.filter((r) => hidden(r) && tokens.every(matchToken(props.searchText(r)))).length;
    return n > 0 || shown.length > 0 ? n : props.rows.filter((r) => hidden(r) && tokens.every(looseToken(norm(props.searchText(r))))).length;
  }, [isOpen, limit === 0, presetOn, presetSig, props.rows, props.filters, props.searchText, listQuery, listFilters, shown]);
  const dropPreset = () =>
    setFilters((f) => {
      const next = { ...f };
      if (preset) delete next[preset.key];
      return next;
    });

  // A new list starts at its top, with the first rows only.
  useEffect(() => {
    setLimit((l) => (l > FIRST_ROWS ? FIRST_ROWS : l));
    if (table.current) table.current.scrollTop = 0;
  }, [shown]);

  // More rows when the end of the list comes near (or the cursor arrows down to it).
  const more = limit !== 0 && limit < shown.length;
  useEffect(() => {
    if (!more || !sentinel.current) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) startTransition(() => setLimit((l) => l + MORE_ROWS));
      },
      { root: table.current, rootMargin: "0px 0px 600px 0px" },
    );
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [more, limit]);
  useEffect(() => {
    if (more && cursor >= limit - 5) setLimit((l) => l + MORE_ROWS);
  }, [cursor, more, limit]);

  useEffect(() => setCursor(0), [query, filters]);

  // The highlighted row is marked straight on the DOM, so moving it (mouse or arrow keys)
  // doesn't rebuild the rows. Keep it in view while arrowing through the list.
  useEffect(() => {
    if (!isOpen) return;
    const root = dlg.current;
    root?.querySelectorAll("tr.cursor-row").forEach((tr) => tr.classList.remove("cursor-row"));
    const row = root?.querySelector<HTMLElement>(`tr[data-i="${cursor}"]`);
    row?.classList.add("cursor-row");
    row?.scrollIntoView({ block: "nearest" });
  });

  // Rows are built only when the list or the visible count changes, not on every render of the
  // dialog (opening the filters, typing ahead of the list, moving the cursor).
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const summary = useRef(props.summary);
  summary.current = props.summary;
  const rowEls = useMemo(
    () =>
      shown.slice(0, limit).map((r, i) => (
        <tr
          key={r.id}
          data-i={i}
          onClick={(e) => {
            if (e.timeStamp >= rowsShownAt.current) pickRef.current(r.id);
          }}
          onMouseMove={() => setCursor((c) => (c === i ? c : i))}
        >
          {props.columns.map((c) => (
            <td key={c.key} className={`${c.num ? "num" : ""}${c.wide ? " wide" : ""}`}>
              {c.cell(r)}
              {c.key === "name" && <span className="lib-summary">{summary.current(r)}</span>}
            </td>
          ))}
        </tr>
      )),
    [shown, limit, props.columns],
  );

  const toggle = (key: string, value: string, multi: boolean) =>
    setFilters((f) => {
      const cur = f[key] ?? [];
      if (!multi) return { ...f, [key]: value ? [value] : [] };
      return { ...f, [key]: cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value] };
    });

  // The preset as set isn't the person's own filtering (no Clear button, not "searched" in usage stats).
  const active = query.trim() !== "" || Object.entries(filters).some(([k, v]) => v.length > 0 && !(presetOn && k === preset!.key));

  // Phones have no column headers to tap, so the sort is a choice at the top of the filters.
  const sortOptions = props.columns
    .filter((c) => c.sort || c.key === "name")
    .flatMap((c) =>
      c.key === "name"
        ? [
            { value: "name:1", label: "Name (A–Z)" },
            { value: "name:-1", label: "Name (Z–A)" },
          ]
        : [
            { value: `${c.key}:1`, label: `${c.label} (low first)` },
            { value: `${c.key}:-1`, label: `${c.label} (high first)` },
          ],
    );

  return (
    <div className="picker">
      {arriving !== null ? (
        <FieldButton value={arriving ? `Loading ${arriving}…` : "Loading…"} busy disabled />
      ) : props.current && props.chosen ? (
        <FieldButton value={props.chosen.model} detail={props.chosen.meta} onClick={open} disabled={props.rows.length === 0} title={`${props.current}: tap to choose another`} />
      ) : props.current ? (
        <FieldButton value={props.current} onClick={open} disabled={props.rows.length === 0} title={`${props.current}: tap to choose another`} />
      ) : (
        <FieldButton icon="search" value={props.button} count={props.noCount ? undefined : (props.count ?? props.rows.length)} onClick={open} disabled={props.rows.length === 0} />
      )}
      <dialog
        ref={dlg}
        className="library lib-framed"
        data-ph-capture-attribute-ui_area="library"
        aria-label={props.title}
        onClose={() => {
          setIsOpen(false);
          props.onDone?.({ searched: active, results: shown.length, picked: picked.current });
          props.onClose?.();
        }}
        onClick={(e) => {
          // The backdrop: outside the dialog's box (an empty part of the dialog, e.g. below the
          // progress bar while the rows load, is also the dialog itself, so check where the tap was).
          if (e.target !== e.currentTarget) return;
          const b = e.currentTarget.getBoundingClientRect();
          if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close();
        }}
      >
        {isOpen && (
          <div className="lib-inner">
            <header className="ui-sheet-head">
              <h2>{props.title}</h2>
              <span className="ui-sheet-actions">
                <ButtonLink icon="plus" label="Missing one? Add it to the database" href={`${REPO}/blob/main/CONTRIBUTING.md`} target="_blank" />
                <Button variant="ghost" icon="close" label="Close" onClick={close} />
              </span>
            </header>
            <div className="lib-searchrow">
              <TextField
                ref={searchBox}
                type="search"
                icon="search"
                className="lib-search"
                placeholder={props.noun ? `Search ${props.rows.length.toLocaleString("en")} ${props.noun}` : "Search, e.g. rss315 or scan 30w"}
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setCursor((c) => Math.min(c + 1, shown.length - 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setCursor((c) => Math.max(c - 1, 0));
                  } else if (e.key === "Enter" && shown[cursor]) {
                    e.preventDefault();
                    pick(shown[cursor].id);
                  }
                }}
                aria-label="Search"
              />
              <Button
                className="lib-filter-toggle"
                data-active={filterCount > 0 || undefined}
                aria-expanded={filtersOpen}
                aria-controls={filtersId}
                aria-label={filterCount > 0 ? `Filters, ${filterCount} on` : "Filters"}
                onClick={() => setFiltersOpen(!filtersOpen)}
              >
                Filters
                {filterCount > 0 && <Chip tone="accent">{filterCount}</Chip>}
                <Icon name={filtersOpen ? "chevronUp" : "chevronDown"} />
              </Button>
            </div>
            {props.top}
            <div className={`lib-filters${filtersOpen ? " open" : ""}`} id={filtersId}>
              <div className="lib-filter lib-sort">
                <span aria-hidden="true">Sort by</span>
                <MenuSelect label="Sort by" align="start" value={`${sort.key}:${sort.dir}`} options={sortOptions} onChange={(v) => {
                  const [key, dir] = v.split(":");
                  setSort({ key: key!, dir: Number(dir) as 1 | -1 });
                }} />
              </div>
              {props.filters.map((f) =>
                f.kind === "select" ? (
                  <div key={f.key} className="lib-filter">
                    <span aria-hidden="true">{f.label}</span>
                    <MenuSelect
                      label={f.label}
                      align="start"
                      value={filters[f.key]?.[0] ?? ""}
                      options={[{ value: "", label: "All" }, ...f.options.map((o) => ({ value: o.value, label: o.text }))]}
                      onChange={(v) => toggle(f.key, v, false)}
                    />
                  </div>
                ) : (
                  <div key={f.key} className="lib-filter" role="group" aria-label={f.label} title={f.hint}>
                    <span>{f.label}</span>
                    <div className="lib-chips">
                      {f.options.map((o) => (
                        <Chip key={o.value} pressed={filters[f.key]?.includes(o.value) ?? false} onClick={() => toggle(f.key, o.value, true)}>
                          {o.text}
                        </Chip>
                      ))}
                    </div>
                  </div>
                ),
              )}
            </div>
            {props.note}
            <div className="lib-status" role="status">
              <span>
                {loading && shown.length === 0
                ? `Loading ${props.rows.length.toLocaleString("en")} ${props.noun ?? "rows"}…`
                  : (props.status ?? `${shown.length} of ${props.rows.length}`)}
              </span>
              {presetOn && !props.status && (
                <Chip tone="accent" pressed onClick={dropPreset} label={`${preset!.label}: show all ${props.noun ?? "rows"}`}>
                  {preset!.label} <span aria-hidden="true">×</span>
                </Chip>
              )}
              {outside > 0 && !props.status && (
                <Button variant="ghost" size="sm" onClick={dropPreset}>
                  +{outside} in other types
                </Button>
              )}
              {active && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setQuery("");
                    setFilters({});
                  }}
                >
                  Clear search and filters
                </Button>
              )}
            </div>
            {loading && <progress className="lib-loading" aria-label={`Loading ${props.noun ?? "the list"}`} />}
            <div className="lib-table" ref={table} aria-busy={loading || listQuery !== query || undefined}>
              <table>
                <thead>
                  <tr>
                    {props.columns.map((c) => {
                      // A search in the list's own order ranks the best matches first: no column's arrow then.
                      const on = sort.key === c.key && !searchRanked;
                      const up = (sort.dir === 1) !== !!c.reversed;
                      return (
                        <th
                          key={c.key}
                          className={`${c.num ? "num" : ""}${c.wide ? " wide" : ""}`}
                          title={c.title}
                          aria-sort={on ? (up ? "ascending" : "descending") : undefined}
                        >
                          {c.sort || c.key === "name" ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="lib-sort-button"
                              onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? ((-s.dir) as 1 | -1) : 1 }))}
                            >
                              {c.label}
                              <span className="arrow">{on ? (up ? "▲" : "▼") : ""}</span>
                            </Button>
                          ) : (
                            c.label
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>{rowEls}</tbody>
              </table>
              {more && <div ref={sentinel} className="lib-more" aria-hidden="true" />}
              {shown.length === 0 && !loading && !props.status && (
                <p className="lib-empty">
                  {props.empty && (
                    <>
                      {props.empty}
                      <br />
                    </>
                  )}
                  Nothing matches. <a href={`${REPO}/blob/main/CONTRIBUTING.md`}>Add it to the database</a>, or enter its
                  parameters by hand.
                </p>
              )}
            </div>
            <ScrollFade />
            {props.foot}
          </div>
        )}
      </dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------

type DriverRow = DbIndex["drivers"][number];
type PrRow = DbIndex["passiveRadiators"][number];

const fmt = (v: number | undefined, d = 1) => (v === undefined ? "–" : v.toFixed(d));
const ohmsText = (r: DriverRow) => (r.coil_ohms ? `${r.coil_ohms}+${r.coil_ohms}` : `${r.ohms}`);
const uniq = <T,>(xs: T[]) => [...new Set(xs)];
const bySize = (a: number, b: number) => a - b;

function nameCell(r: { brand: string; model: string } & DataQuality) {
  const flag = flagText(r);
  return (
    <>
      <span className="lib-brand">{r.brand}</span> <b>{r.model}</b>
      {r.status === "verified" && (
        <span className="lib-tag lib-tag-ok" title="Values checked against the datasheet by a reviewer">
          verified
        </span>
      )}
      {r.source === "measured" && (
        <span className="lib-tag" title="Includes values measured by a contributor">
          measured
        </span>
      )}
      {flag && (
        <span className="lib-tag lib-tag-warn" title={flag}>
          check
        </span>
      )}
    </>
  );
}

/** Xmax, marked when it looks wrong for the cone. */
function xmaxCell(r: { xmax_mm?: number } & DataQuality) {
  if (!doubtsXmax(r)) return xmaxText(r.xmax_mm);
  return (
    <span className="lib-doubt" title={flagText(r)}>
      {xmaxText(r.xmax_mm)}?
    </span>
  );
}

/** A PR's travel: marked M when the maker publishes only the mechanical limit (Xmech). */
function prXmaxCell(r: { xmax_mm?: number; xmech?: boolean } & DataQuality) {
  if (!r.xmech) return xmaxCell(r);
  return (
    <span className="lib-mech" title="Mechanical limit (Xmech): no linear Xmax is published">
      {xmaxCell(r)}
      <span className="lib-tag">M</span>
    </span>
  );
}

function brandFilter<R extends { brand: string }>(rows: R[]): ChipFilter<R> {
  return {
    key: "brand",
    label: "Brand",
    kind: "select",
    options: uniq(rows.map((r) => r.brand))
      .sort()
      .map((b) => ({ value: b, text: b })),
    match: (r, v) => r.brand === v,
  };
}

function sizeFilter<R extends { size_in?: number }>(rows: R[]): ChipFilter<R> {
  return {
    key: "size",
    label: "Size",
    kind: "chips",
    options: uniq(rows.map((r) => r.size_in).filter((s): s is number => s !== undefined))
      .sort(bySize)
      .map((s) => ({ value: String(s), text: `${s}"` })),
    match: (r, v) => String(r.size_in) === v,
  };
}

/** A row's EBP (Fs/Qes), or null without both. */
const ebpOfRow = (r: { fs?: number; qes?: number }) => (r.fs && r.qes ? r.fs / r.qes : null);
/** One driver's displacement Sd × Xmax (cm³), or null without both. */
/** A column's value at its usual digits, but a tweeter's tiny Vas or Vd keeps one significant digit (not "0.0"). */
const small = (v: number, digits: number) => (v > 0 && v < 10 ** -digits ? String(Number(v.toPrecision(1))) : v.toFixed(digits));

const vdOfRow = (r: { sd_cm2?: number; xmax_mm?: number }) => (r.sd_cm2 && r.xmax_mm ? (r.sd_cm2 * r.xmax_mm) / 10 : null);

/**
 * Which box a driver suits, from its datasheet (boxType.ts: EBP and Qts). Infinite baffle (a
 * driver in a wall or floor, its back to an attic or the next room): low Fs (≤ 30 Hz) and a
 * high Qts (≥ 0.5) or a low EBP (< 50), as the IB builders' rule of thumb has it. Open baffle (a
 * dipole loses bass below its peak): passive needs the driver's own bass hump where the bass is
 * (its own level at 40 Hz from Fs and Qts −2 dB or better, boxType.ts); with DSP EQ a lower Qts (≥ 0.35) works if the cone can travel (Xmax ≥ 8 mm)
 * and the resonance is low (Fs ≤ 45 Hz).
 */
const SUITS: { value: string; text: string; match: (r: DbIndex["drivers"][number]) => boolean }[] = [
  { value: "sealed", text: "Sealed", match: (r) => suitsOf(r) === "sealed" },
  { value: "ported", text: "Ported", match: (r) => suitsOf(r) === "ported" },
  {
    value: "ib",
    text: "Infinite baffle",
    match: (r) => {
      const ebp = ebpOfRow(r);
      return r.fs !== undefined && r.fs <= 30 && ((r.qts ?? 0) >= 0.5 || (ebp !== null && ebp < 50));
    },
  },
  { value: "ob", text: "Open baffle (passive)", match: (r) => suitsOpenBaffle(r) },
  { value: "ob-dsp", text: "Open baffle with DSP", match: (r) => suitsOpenBaffleDsp(r) },
];

function suitsOf(r: { fs?: number; qes?: number; qts?: number }) {
  if (!r.fs || !r.qes || !r.qts || r.qts >= r.qes) return null;
  const qms = 1 / (1 / r.qts - 1 / r.qes);
  return boxSuits(r.fs, r.qes, qms)?.suits ?? null;
}

const QTS_BANDS: { value: string; text: string; lo: number; hi: number }[] = [
  { value: "low", text: "< 0.35", lo: 0, hi: 0.35 },
  { value: "mid", text: "0.35–0.5", lo: 0.35, hi: 0.5 },
  { value: "high", text: "> 0.5", lo: 0.5, hi: Infinity },
];

/** What the picker's Similar mode needs from the app (App.tsx): the main driver and your boxes. */
export interface SimilarSource {
  /** The main driver's model, for "Like … ×" and the note. */
  name: string;
  /** Its full name, for the status line ("10 like Dayton Audio RSS315HF-4"). */
  fullName: string;
  target: SimilarInput;
  boxes: SimilarBox[];
  /**
   * Stage 2 for these drivers in this box: calls `onDelta` per driver as each is simulated (null
   * when one won't), `onDone` at the end; returns a function that stops it.
   */
  check: (ids: string[], box: SimilarBox, onDelta: (id: string, delta: SimDelta | null) => void) => () => void;
}

type SimilarDriverRow = DriverRow & { sim: SimilarRow };

/** Ways whose picker opens on their own driver types; low-frequency ways and a lone driver open on every driver. */
const PRESET_ROLES: WayRole[] = ["midbass", "fullrange", "mid", "tweeter", "supertweeter"];

const signed = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(d)}`);
const tierTone = (t: SimilarTier): "accent" | "warn" | "neutral" => (t === "close" ? "accent" : t === "risky" ? "warn" : "neutral");
const boxText = (b: SimilarBox) => b.name;

export function DriverBrowser(props: { rows: DbIndex["drivers"] | undefined;
  /** `from`: "similar" when picked from Find similar drivers' list (usage stats, #1599). */
  onPick: (id: string, from?: "similar") => void | Promise<unknown>;
  button?: string;
  title?: string;
  current?: string;
  chosen?: { model: string; meta?: string };
  noCount?: boolean;
  /** Offers "Find similar drivers" (the main driver only): the search the Driver card's ⋯ item starts. */
  similar?: SimilarSource;
  /** Where to keep the function that starts "Find similar drivers" (the Driver card's ⋯ holds the item, #1345 item 27); null while it can't run. */
  similarStart?: { current: (() => void) | null };
  /** A way's fit (Add a way): a Fit column after the name, sorted by it (best first). */
  fit?: { title: string; score: (r: DbIndex["drivers"][number]) => number | undefined };
  /** The way's role (Used as): mids, tweeters and the like open on their own driver types. */
  role?: WayRole;
  /** The role whose columns to show when `role` isn't set (Add a way, which filters its rows itself). */
  columnsRole?: WayRole;
  /** The driver in use: its type stays in the preset, so it's always in the list. */
  currentId?: string;
  /** Shown when a search finds nothing (Add a way: "Show all"). */
  empty?: ReactNode;
}) {
  const units = useUnits();
  const vol = units.unit("vol");
  const disp = units.unit("disp");
  const allRows = props.rows ?? [];
  const opener = useRef<(() => void) | null>(null);
  // Similar mode: on from "Find similar drivers" until the dialog closes or "Like … ×" is pressed.
  const [like, setLike] = useState(false);
  const sim = like ? props.similar : undefined;
  const [boxId, setBoxId] = useState<string | null>(null);
  const box = sim ? (sim.boxes.find((b) => b.id === boxId) ?? sim.boxes[0]) : undefined;
  const [tiers, setTiers] = useState<SimilarTier[]>(["close", "usable", "risky"]);
  const ranked = useMemo(() => (sim ? rankForApp(sim.target, allRows) : []), [sim?.target, allRows, like]);
  const [deltas, setDeltas] = useState<{ key: string; map: Map<string, SimDelta | null> }>({ key: "", map: new Map() });
  const checkKey = box ? `${box.id}|${ranked.map((r) => r.id).join(",")}` : "";
  useEffect(() => {
    if (!sim || !box || ranked.length === 0) return;
    const map = new Map<string, SimDelta | null>();
    setDeltas({ key: checkKey, map });
    return sim.check(
      ranked.map((r) => r.id),
      box,
      (id, delta) => setDeltas((d) => (d.key === checkKey ? { key: checkKey, map: new Map(d.map).set(id, delta) } : d)),
    );
    // checkKey carries the box and the list.
  }, [checkKey]);
  const byId = useMemo(() => new Map(allRows.map((r) => [r.id, r])), [allRows]);
  const simRows = useMemo<SimilarDriverRow[]>(() => {
    if (!sim) return [];
    const map = deltas.key === checkKey ? deltas.map : new Map<string, SimDelta | null>();
    return similarRows(ranked, map).flatMap((s) => (byId.has(s.id) ? [{ ...byId.get(s.id)!, sim: s }] : []));
  }, [sim, ranked, deltas, checkKey, byId]);
  const rows: DriverRow[] = sim ? simRows.filter((r) => tiers.includes(r.sim.tier)) : allRows;
  const currentType = props.currentId ? byId.get(props.currentId)?.type : undefined;
  const preset = useMemo(() => {
    const role = props.role;
    if (!role || !PRESET_ROLES.includes(role)) return undefined;
    const values = uniq([...ROLE_TYPES[role], ...(currentType ? [currentType] : [])]);
    return { key: "type", values, label: `${ROLE_NAME[role]} types` };
  }, [props.role, currentType]);

  const filters = useMemo<ChipFilter<DriverRow>[]>(() => {
    const ohms = uniq(rows.map(ohmsText)).sort((a, b) => {
      // Single-coil values first, then DVC, each numerically.
      const dvc = (s: string) => (s.includes("+") ? 1 : 0);
      return dvc(a) - dvc(b) || parseFloat(a) - parseFloat(b);
    });
    const types = uniq(rows.map((r) => r.type)).sort();
    const list: ChipFilter<DriverRow>[] = [
      brandFilter(rows),
      sizeFilter(rows),
      {
        key: "ohms",
        label: "Impedance",
        kind: "chips",
        options: ohms.map((o) => ({ value: o, text: o.includes("+") ? `DVC ${o} Ω` : `${o} Ω` })),
        match: (r, v) => ohmsText(r) === v,
        hint: "DVC = dual voice coil, shown per coil",
      },
      {
        key: "qts",
        label: "Qts",
        kind: "chips",
        options: QTS_BANDS.map((b) => ({ value: b.value, text: b.text })),
        match: (r, v) => {
          const b = QTS_BANDS.find((x) => x.value === v)!;
          return r.qts !== undefined && r.qts >= b.lo && r.qts < b.hi;
        },
        hint: "Lower Qts generally suits ported boxes; higher Qts suits small sealed boxes",
      },
      {
        key: "suits",
        label: "Suits",
        kind: "chips",
        options: SUITS.map((s) => ({ value: s.value, text: s.text })),
        match: (r, v) => SUITS.find((s) => s.value === v)!.match(r),
        hint: "From EBP (Fs/Qes) and Qts. Infinite baffle: Fs ≤ 30 Hz with Qts ≥ 0.5 or EBP < 50. Open baffle: passive when its own level at 40 Hz (from Fs and Qts) is −2 dB or better; with DSP Qts ≥ 0.35, Xmax ≥ 8 mm and Fs ≤ 45 Hz",
      },
    ];
    if (types.length > 1) {
      list.push({
        key: "type",
        label: "Type",
        kind: "chips",
        options: types.map((t) => ({ value: t, text: t })),
        match: (r, v) => r.type === v,
      });
    }
    return list;
  }, [rows]);

  const columns = useMemo<Column<DriverRow>[]>(
    () => [
      { key: "name", label: "Driver", cell: nameCell },
      { key: "size", label: "Size", sort: (r) => r.size_in, cell: (r) => (r.size_in ? `${r.size_in}"` : "–"), num: true },
      { key: "ohms", label: "Ω", sort: (r) => r.ohms, cell: ohmsText, num: true, title: "Nominal impedance (DVC: per coil)" },
      { key: "fs", label: "Fs", sort: (r) => r.fs, cell: (r) => fmt(r.fs), num: true, title: "Resonance, Hz" },
      { key: "qts", label: "Qts", sort: (r) => r.qts, cell: (r) => fmt(r.qts, 2), num: true },
      { key: "ebp", label: "EBP", sort: (r) => ebpOfRow(r) ?? undefined, cell: (r) => fmt(ebpOfRow(r) ?? undefined, 0), num: true, wide: true, title: "Efficiency bandwidth product, Fs/Qes: under ~50 suits sealed (or infinite baffle), over ~100 ported" },
      {
        key: "vas",
        label: `Vas ${vol.unit}`,
        sort: (r) => r.vas_l,
        cell: (r) => (!r.vas_l ? "–" : small(r.vas_l * vol.k, vol.digits)),
        num: true,
        wide: true,
      },
      { key: "xmax", label: "Xmax", sort: (r) => r.xmax_mm, cell: xmaxCell, num: true, title: "One-way linear excursion, mm" },
      {
        key: "vd",
        label: `Vd ${disp.unit}`,
        sort: (r) => vdOfRow(r) ?? undefined,
        cell: (r) => {
          const v = vdOfRow(r);
          return !v ? "–" : small(v * disp.k, disp.digits);
        },
        num: true,
        wide: true,
        title: "Displacement of one driver, Sd × Xmax: the air it can move (compare drivers for output in the deep bass)",
      },
      { key: "pe", label: "Pe W", sort: (r) => r.pe_w, cell: (r) => fmt(r.pe_w, 0), num: true, wide: true, title: "Thermal power handling" },
    ],
    [vol.unit, vol.k, vol.digits, disp.unit, disp.k, disp.digits],
  );
  // Tweeter and super-tweeter ways: sensitivity in place of EBP, Vas and Vd (#1128).
  const roleColumns = useMemo(
    () => columnsForRole(columns, props.role ?? props.columnsRole, { key: "sens", label: "Sens dB", sort: (r) => r.sens_db, cell: (r) => fmt(r.sens_db, 1), num: true, wide: true, title: SENS_TITLE }),
    [columns, props.role, props.columnsRole],
  );

  // Similar mode: Match, F3 and Max SPL in place of EBP, Vas, Vd and Pe (sorted by match).
  const simOf = (r: DriverRow) => (r as SimilarDriverRow).sim;
  const pending = (r: DriverRow) => simOf(r).delta === undefined;
  // Add a way: the way's fit, best first (sorting the higher score up: the table sorts ascending).
  const fitColumns = useMemo<Column<DriverRow>[]>(() => {
    const fit = props.fit;
    if (!fit) return roleColumns;
    const fitCol: Column<DriverRow> = { key: "fit", label: "Fit", sort: (r) => -(fit.score(r) ?? -1), reversed: true, cell: (r) => fmt(fit.score(r), 0), num: true, title: fit.title };
    return [roleColumns[0]!, fitCol, ...roleColumns.slice(1)];
  }, [roleColumns, props.fit]);
  const simColumns = useMemo<Column<DriverRow>[]>(() => {
    const keep = (k: string) => columns.find((c) => c.key === k)!;
    return [
      keep("name"),
      {
        key: "match",
        label: "Match",
        sort: (r) => TIER_ORDER[simOf(r).tier] + simOf(r).distance,
        cell: (r) => <Chip tone={tierTone(simOf(r).tier)}>{TIER_TEXT[simOf(r).tier]}</Chip>,
        title: "How close its published T/S parameters are, then checked in your box: Close, Usable or Risky",
      },
      keep("size"),
      keep("ohms"),
      { ...keep("fs"), wide: true },
      { ...keep("qts"), wide: true },
      keep("xmax"),
      {
        key: "f3",
        label: "F3",
        sort: (r) => dF3Hz(simOf(r).delta) ?? undefined,
        cell: (r) => (pending(r) ? "…" : signed(dF3Hz(simOf(r).delta))),
        num: true,
        title: "F3 in your box against the main driver's (Hz; lower is deeper)",
      },
      {
        key: "maxspl",
        label: "Max SPL",
        sort: (r) => simOf(r).delta?.dMaxSpl ?? undefined,
        cell: (r) => (pending(r) ? "…" : signed(simOf(r).delta?.dMaxSpl)),
        num: true,
        title: "Max SPL over the octave above F3, in your box, against the main driver's (dB; each at its own rated power)",
      },
    ];
  }, [columns]);

  // "Find similar drivers" is an item of the Driver card's ⋯ (#1345 item 27): it starts here.
  const canSimilar = !!props.similar && allRows.length > 0;
  useEffect(() => {
    if (!props.similarStart) return;
    props.similarStart.current = canSimilar
      ? () => {
          setLike(true);
          setBoxId(null);
          opener.current?.();
        }
      : null;
  });

  const shownBox = box;
  const top = sim && (
    <div className="lib-similar">
      <Chip tone="accent" pressed onClick={() => setLike(false)}>
        Like {sim.name} <span aria-hidden="true">×</span>
        <span className="sr-only"> (show all drivers)</span>
      </Chip>
      {sim.boxes.length > 0 && shownBox && (
        <div className="lib-similar-box">
          <span aria-hidden="true">in</span>
          <MenuSelect label="Box the F3 and Max SPL changes come from" align="start" value={shownBox.id} options={sim.boxes.map((b) => ({ value: b.id, label: boxText(b) }))} onChange={setBoxId} />
        </div>
      )}
      <div className="lib-chips" role="group" aria-label="Match">
        {(["close", "usable", "risky"] as const).map((k) => (
          <Chip key={k} pressed={tiers.includes(k)} onClick={() => setTiers((ts) => (ts.includes(k) ? ts.filter((x) => x !== k) : [...ts, k]))}>
            {TIER_TEXT[k]}
          </Chip>
        ))}
      </div>
    </div>
  );
  const status = sim && (
    <>
      {ranked.length === 0
        ? `No similar drivers in the database for ${sim.fullName}`
        : `${rows.length === simRows.length ? rows.length : `${rows.length} of ${simRows.length}`} like ${sim.fullName}${shownBox ? ` · F3 and Max SPL vs it in your ${shownBox.name} box` : ""}`}
      <Button variant="ghost" size="sm" onClick={() => setLike(false)}>
        Show all drivers
      </Button>
    </>
  );
  const foot = sim && (
    <Hint className="lib-note">
      Tap a driver to use it in place of {sim.name}; Undo brings it back. Similar parameters, simulated at each driver's rated power.{" "}
      <a href="/about/#credits" target="_blank" rel="noreferrer">
        How this is scored
      </a>
    </Hint>
  );

  return (
    <>
      <Browser
        button={props.button ?? "Browse drivers"}
        title={props.title ?? "Driver database"}
        current={props.current}
        chosen={props.chosen}
        noCount={props.noCount}
        noun={sim ? "similar drivers" : "drivers"}
        summary={(r) =>
          sim ? (
            <>
              {TIER_TEXT[simOf(r).tier]} · F3 <b>{pending(r) ? "…" : `${signed(dF3Hz(simOf(r).delta))} Hz`}</b> · Max SPL <b>{pending(r) ? "…" : `${signed(simOf(r).delta?.dMaxSpl)} dB`}</b> · {ohmsText(r)} Ω
            </>
          ) : (
            <>
              {r.size_in ? `${r.size_in}"` : "–"} · {ohmsText(r)} Ω · Fs <b>{fmt(r.fs)}</b> · Qts <b>{fmt(r.qts, 2)}</b> · Xmax <b>{xmaxCell(r)}</b>
            </>
          )
        }
        rows={rows}
        columns={sim ? simColumns : fitColumns}
        filters={filters}
        preset={sim ? undefined : preset}
        searchText={(r) => `${r.brand} ${r.model} ${r.type} ${r.size_in ?? ""}in`}
        onPick={(id) => props.onPick(id, sim ? "similar" : undefined)}
        top={top}
        status={status}
        foot={foot}
        empty={props.empty}
        sortKey={sim ? "match" : props.fit ? "fit" : "name"}
        opener={opener}
        onClose={() => setLike(false)}
        onDone={(r) => {
          if (sim) return;
          track("driver_search", {
            searched: r.searched ? "yes" : "no",
            results: !r.searched ? undefined : r.results === 0 ? "0" : r.results <= 10 ? "1-10" : "11+",
            picked: r.picked ? "yes" : "no",
          });
        }}
      />
    </>
  );
}

type PrChoiceRow = PrRow & { kind: "pr" | "driver" };

/**
 * Passive radiators, plus (on request) drivers that can stand in for one: an unpowered
 * woofer works as a PR. Driver ids carry the DRIVER_AS_PR prefix.
 */
export function PassiveRadiatorBrowser(props: {
  rows: DbIndex["passiveRadiators"] | undefined;
  drivers?: DbIndex["drivers"];
  /** The chosen PR's name: the button shows it, like a dropdown. */
  current?: string;
  onPick: (id: string) => void;
}) {
  const rows = useMemo<PrChoiceRow[]>(() => {
    const prs: PrChoiceRow[] = (props.rows ?? []).map((r) => ({ ...r, kind: "pr" }));
    const drivers: PrChoiceRow[] = (props.drivers ?? [])
      .filter((d) => d.sd_cm2 !== undefined && d.xmax_mm !== undefined && d.xmax_mm > 0)
      .map((d) => ({ id: DRIVER_AS_PR + d.id, brand: d.brand, model: d.model, size_in: d.size_in, sd_cm2: d.sd_cm2, xmax_mm: d.xmax_mm, status: d.status, source: d.source, flags: d.flags, kind: "driver" }));
    return [...prs, ...drivers];
  }, [props.rows, props.drivers]);
  const prCount = props.rows?.length ?? 0;
  const filters = useMemo<ChipFilter<PrChoiceRow>[]>(() => {
    const list: ChipFilter<PrChoiceRow>[] = [];
    if (rows.length > prCount) {
      list.push({
        key: "kind",
        label: "Show",
        kind: "chips",
        options: [
          { value: "pr", text: "Passive radiators" },
          { value: "driver", text: "Drivers as PRs" },
        ],
        match: (r, v) => r.kind === v,
        hint: "An unpowered woofer works as a passive radiator (leave its terminals unconnected)",
      });
    }
    list.push(brandFilter(rows), sizeFilter(rows));
    return list;
  }, [rows, prCount]);
  const columns = useMemo<Column<PrChoiceRow>[]>(
    () => [
      {
        key: "name",
        label: "Passive radiator",
        cell: (r) => (
          <>
            {nameCell(r)}
            {r.kind === "driver" && <span className="lib-tag">driver</span>}
          </>
        ),
      },
      { key: "size", label: "Size", sort: (r) => r.size_in, cell: (r) => (r.size_in ? `${r.size_in}"` : "–"), num: true },
      { key: "sd", label: "Sd cm²", sort: (r) => r.sd_cm2, cell: (r) => fmt(r.sd_cm2, 0), num: true },
      { key: "xmax", label: "Xmax", sort: (r) => r.xmax_mm, cell: prXmaxCell, num: true, title: "One-way linear excursion, mm (M: only the mechanical limit, Xmech, is published)" },
      {
        key: "vd",
        label: "Vd cm³",
        sort: (r) => vdOfRow(r) ?? undefined,
        cell: (r) => fmt(vdOfRow(r) ?? undefined, 0),
        num: true,
        title: "Air one PR can move, Sd × Xmax: the PRs together should move at least the drivers' Vd, about twice is usual",
      },
    ],
    [],
  );
  return (
    <Browser
      current={props.current}
      chosen={props.current ? { model: props.current } : undefined}
      noun="passive radiators"
      summary={(r) => (
        <>
          {r.size_in ? `${r.size_in}"` : "–"} · Sd <b>{fmt(r.sd_cm2, 0)}</b> cm² · Xmax <b>{prXmaxCell(r)}</b>
        </>
      )}
      button="Browse passive radiators"
      title="Passive radiator database"
      rows={rows}
      columns={columns}
      filters={filters}
      initialFilters={rows.length > prCount ? { kind: ["pr"] } : undefined}
      count={prCount}
      note={
        rows.length > prCount ? (
          <Hint className="lib-note">
            An unpowered woofer works as a passive radiator. Turn on <b>Drivers as PRs</b> in the filters to choose from{" "}
            {rows.length - prCount} drivers too.
          </Hint>
        ) : undefined
      }
      searchText={(r) => `${r.brand} ${r.model} ${r.size_in ?? ""}in ${r.kind === "driver" ? "driver woofer" : "pr passive"}`}
      onPick={props.onPick}
    />
  );
}
