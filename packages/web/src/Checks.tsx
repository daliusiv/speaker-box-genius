/**
 * Checks on screen (plan: Checks, #798): the marker beside a value, the badge with the count of
 * open issues, and the panel that lists every issue in the project (a side panel on desktop, a
 * bottom sheet on phones). The issues themselves come from checks.ts.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { badgeOf, isDriveIssue, sectionIssues, shownActions, type CheckAction, type CheckedIssue, type Issue, type IssueAction, type Section } from "./checks.ts";
import type { FixCard, FixCardAction } from "./checksFix.ts";
import { keepShown, showRow } from "./keepShown.ts";
import { Button } from "./ui/Button.tsx";
import { Dot, IssueBadge, IssueFold, IssueLineView, IssueMarker, IssueRowButton } from "./ui/Issue.tsx";
import { Chip } from "./ui/Chip.tsx";
import { Sheet } from "./ui/Sheet.tsx";

export type ChecksFrom = "marker" | "badge" | "toast" | "journey";

export interface ChecksApi {
  issues: readonly CheckedIssue[];
  /** The selected way's id: a box's issue id is `<kind>:<way id>:<design id>`. */
  wayId: string;
  /** Every way's id, by canonical index. */
  wayIds: readonly string[];
  /** `back`: the focused issue's action that only leads back to where Checks was opened from (left out). */
  open: (id: string | null, from: ChecksFrom, back?: CheckAction) => void;
  /** A mounted screen's own findings (the cut list, the 3D view), while it's open; [] takes them back. */
  report: (source: string, issues: Issue[]) => void;
}

export const ChecksContext = createContext<ChecksApi | null>(null);

/** The id of a box's issue on the selected way. */
export function useBoxIssueId(): (kind: string, designId: string) => string {
  const api = useContext(ChecksContext);
  return (kind, designId) => `${kind}:${api?.wayId ?? ""}:${designId}`;
}

const markTone = (i: CheckedIssue) => (i.state === "accepted" ? "accepted" : i.tone);

/** Whether Checks has this issue now (a screen leaves out what the marker stands for, or the marker's slot). */
export function useHasIssue(id: string): boolean {
  const api = useContext(ChecksContext);
  return !!api?.issues.some((i) => i.id === id);
}

/** The marker beside a value: nothing when the issue isn't there; a click opens Checks on it. */
export function IssueMark(props: { id: string }) {
  const api = useContext(ChecksContext);
  const issue = api?.issues.find((i) => i.id === props.id);
  if (!api || !issue) return null;
  const tone = markTone(issue);
  const label = `${issue.title}${issue.state === "accepted" ? " (ignored)" : ""}: show in Checks`;
  return (
    <IssueMarker
      tone={tone}
      label={label}
      onClick={(e) => {
        e.stopPropagation();
        api.open(issue.id, "marker");
      }}
    />
  );
}

/**
 * Where a warning used to be a notice: one line, its marker and title; the why and the fixes are
 * in Checks (a click opens it there). Nothing when the issue isn't there.
 */
export function IssueLine(props: { id: string; children?: ReactNode; back?: CheckAction }) {
  const api = useContext(ChecksContext);
  const issue = api?.issues.find((i) => i.id === props.id);
  if (!api || !issue) return null;
  return (
    <IssueLineView tone={markTone(issue)} marker={<IssueMark id={props.id} />} text={`${issue.title}${issue.value ? ` · ${issue.value.text}` : ""}`} onOpen={() => api.open(issue.id, "marker", props.back)}>
      {props.children}
    </IssueLineView>
  );
}

/** Hands a screen's findings to Checks while it's on the page. */
export function ReportIssues(props: { source: string; issues: Issue[] }) {
  const api = useContext(ChecksContext);
  const key = props.issues.map((i) => `${i.id}|${i.title}|${i.detail}|${i.value?.text ?? ""}`).join("\n");
  useEffect(() => {
    api?.report(props.source, props.issues);
  }, [key]);
  useEffect(() => () => api?.report(props.source, []), []);
  return null;
}

/** A finding only this screen works out, as an issue: reported to Checks, shown as its line (with `children` as its buttons). */
export function IssueNotice(props: { issue: Issue; children?: ReactNode }) {
  return (
    <>
      <ReportIssues source={props.issue.id} issues={[props.issue]} />
      <IssueLine id={props.issue.id}>{props.children}</IssueLine>
    </>
  );
}

/** The badge: open issues and the worst tone; a quiet "Checks ✓" with none. `compact`: the count only (phones). */
export function ChecksBadge(props: { compact?: boolean; className?: string }) {
  const api = useContext(ChecksContext);
  if (!api) return null;
  const { count, tone } = badgeOf(api.issues);
  const open = () => api.open(null, "badge");
  if (!count)
    return props.compact ? null : (
      <Button variant="ghost" icon="check" className={["ck-badge-ok", props.className].filter(Boolean).join(" ")} onClick={open} title="Checks: nothing over a limit">
        Checks
      </Button>
    );
  const over = api.issues.filter((i) => i.state !== "accepted" && i.tone === "over").length;
  const label = `Checks: ${count} open${over && over < count ? ` (${over} over a limit)` : ""}`;
  return (
    <IssueBadge tone={tone} count={count} label={label} compact={props.compact} className={props.className} onClick={open} />
  );
}

/** A row's second line: the box (its dot), the way or area, and where it is worst. */
function Where(props: { issue: Issue }) {
  const { group, where } = props.issue;
  return (
    <span className="s">
      {group.color && <Dot color={group.color} />}
      <span>{[group.label, where].filter(Boolean).join(" · ")}</span>
    </span>
  );
}

const boxName = (i: Issue) => i.group.label.split(" · ").at(-1) ?? i.group.label;

function IssueRow(props: {
  issue: CheckedIssue;
  open: boolean;
  hit: boolean;
  /** The action that only leads back to where Checks was opened from: left out. */
  back?: CheckAction | undefined;
  /** The fix card's fix clears it. */
  cleared: boolean;
  onToggle: () => void;
  onAction: (a: IssueAction) => void;
  onAccept: () => void;
  onUnaccept: () => void;
}) {
  const { issue: i } = props;
  const tone = markTone(i);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (props.hit) return keepShown(row.current);
  }, [props.hit, props.open]);
  const value = i.state === "accepted" && i.value && i.acceptedAt !== undefined ? `${i.value.text} · at ${i.value.show(i.acceptedAt)}` : i.value?.text;
  return (
    <div ref={row} className={`ck-row${props.open ? " is-open" : ""}${props.hit ? " is-hit" : ""}`} data-tone={tone} data-issue={i.id}>
      <IssueRowButton tone={tone} title={i.title} where={<Where issue={i} />} value={value || undefined} open={props.open} onToggle={props.onToggle} />
      {props.open && (
        <div className="ck-more">
          {i.state === "reopened" && i.value && i.acceptedAt !== undefined && (
            <div className="was">
              <Chip tone="warn">Was accepted at {i.value.show(i.acceptedAt)}</Chip>
            </div>
          )}
          {props.cleared && i.state !== "accepted" && (
            <div className="was">
              <Chip tone="accent">Cleared by the fix</Chip>
            </div>
          )}
          <p>{i.detail}</p>
          <div className="ck-acts ck-acts-stack">
            {i.state !== "accepted" &&
              shownActions(i, props.back).map((a) => (
                <Button key={a.id} size="sm" variant="secondary" onClick={() => props.onAction(a)}>
                  {a.label}
                </Button>
              ))}
            {i.state === "accepted" ? (
              <Button size="sm" variant="ghost" onClick={props.onUnaccept}>
                Take back
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={props.onAccept} title="Ignore it: it stays listed, greyed, and comes back if it gets more than 10 % worse">
                {i.state === "reopened" && i.value ? `Ignore at ${i.value.show(i.value.now)}` : "Ignore"}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Boxes being compared (none picked for the speaker): one kind of issue on several boxes of a
 * way, as one row with the boxes side by side.
 */
function MergedRow(props: {
  issues: CheckedIssue[];
  open: boolean;
  hit: boolean;
  onToggle: () => void;
  onAction: (i: CheckedIssue, a: IssueAction) => void;
  onAccept: (i: CheckedIssue) => void;
}) {
  const list = [...props.issues].sort((a, b) => (b.value?.now ?? 0) - (a.value?.now ?? 0));
  const worst = list[0]!;
  const best = list.at(-1)!;
  const tone = list.some((i) => i.tone === "over") ? "over" : worst.tone;
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (props.hit) showRow(row.current);
  }, [props.hit, props.open]);
  const way = worst.group.label.split(" · ")[0];
  const all = { ...worst, designIds: list.flatMap((i) => i.designIds ?? []) };
  const chart = worst.actions.find((a) => a.id === "chart");
  return (
    <div ref={row} className={`ck-row${props.open ? " is-open" : ""}${props.hit ? " is-hit" : ""}`} data-tone={tone} data-issue={worst.mergeKey}>
      <IssueRowButton
        tone={tone}
        title={worst.title}
        where={
          // The way, then each box as an item (its dot, name, value) that wraps whole: no separators left at a line end.
          <span className="s ck-where-boxes">
            <span>{way}</span>
            {list.map((i) => (
              <span key={i.id} className="ck-wbox">
                {i.group.color && <Dot color={i.group.color} />}
                {boxName(i)}
                {i.value && <span className="n">{i.value.show(i.value.now)}</span>}
              </span>
            ))}
          </span>
        }
        value={worst.value ? `worst ${worst.value.show(worst.value.now)}` : `${list.length} boxes`}
        open={props.open}
        onToggle={props.onToggle}
      />
      {props.open && (
        <div className="ck-more">
          <ul className="ck-boxes">
            {list.map((i) => (
              <li key={i.id}>
                {i.group.color && <Dot color={i.group.color} />}
                <span>{boxName(i)}</span>
                <span className="n">{[i.value?.text, i.where].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
          <div className="ck-acts ck-acts-stack">
            {list.length > 1 && best.value && (
              <Button size="sm" variant="secondary" onClick={() => props.onAction(best, { id: "use_box", label: "" })}>
                Use {boxName(best)} in the speaker
              </Button>
            )}
            {chart && (
              <Button size="sm" variant="secondary" onClick={() => props.onAction(all, chart)}>
                {chart.label}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => list.forEach(props.onAccept)} title="Ignore it on each box: it stays listed, greyed, and comes back if it gets more than 10 % worse">
              Ignore
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

const SECTION_TITLE: Record<Section, string> = { cant: "Can't be built", drive: "Over at the drive", build: "Build", check: "Worth checking", missing: "Missing data" };

/** A cell of the compare table: on a tight card "(amplifier)" goes under its figure; every other cell stays on one line. */
function cleanCell(text: string) {
  const at = text.indexOf(" (amplifier)");
  if (at < 0) return text;
  return (
    <span className="ck-cmp-amp">
      <span>{text.slice(0, at)}</span> <span>{text.slice(at + 1)}</span>
    </span>
  );
}

/** One plan for everything the drive causes (checksFix.ts): the top of Checks, scrolling with the list. */
export function FixCardView(props: { card: FixCard; onAction: (a: FixCardAction) => void }) {
  const { card } = props;
  return (
    <section className="ck-fix" data-kind={card.kind} data-busy={card.busy || undefined} aria-live="polite" aria-label={card.label}>
      <div className="k">{card.label}</div>
      <div className="h">{card.head}</div>
      {card.lines.map((l) => (
        <p key={l}>{l}</p>
      ))}
      {card.rows && (
        <table className="ck-cmp">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Box</span>
              </th>
              <th scope="col">now</th>
              {card.hpHead && <th scope="col">{card.hpHead}</th>}
            </tr>
          </thead>
          <tbody>
            {card.rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">
                  <span className="ck-nm" title={r.name}>
                    {r.color && <Dot color={r.color} />}
                    <span className="ck-nm-t">{r.name}</span>
                  </span>
                </th>
                <td>{cleanCell(r.now)}</td>
                {card.hpHead && <td>{r.hp === null ? "…" : cleanCell(r.hp)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {card.actions.length > 0 && (
        <div className="ck-acts">
          {card.actions.map((a, k) => (
            <Button key={a.id} size="sm" variant={a.primary ? "primary" : k === 0 ? "secondary" : "ghost"} onClick={() => props.onAction(a)}>
              {a.label}
            </Button>
          ))}
        </div>
      )}
      {card.note && <p className="m">{card.note}</p>}
      {card.busy && <p className="m">Checking a high-pass…</p>}
    </section>
  );
}

/** The list: counted issues by how bad they are, worst first; then the other boxes' and the accepted ones. */
function ChecksList(props: {
  issues: readonly CheckedIssue[];
  focus: string | null;
  back?: CheckAction | undefined;
  /** The drive, for the section's title ("Over at 250 W"). */
  drive?: string;
  /** The fix card offers a one-tap fix: the red drive rows say it clears them. */
  clears: boolean;
  /** The fix card already says nothing is over. */
  quiet: boolean;
  onAction: (i: CheckedIssue, a: IssueAction) => void;
  onAccept: (i: CheckedIssue) => void;
  onUnaccept: (i: CheckedIssue) => void;
}) {
  // A kind on two or more boxes being compared is one row, keyed by what they share.
  const shared = new Map<string, number>();
  for (const i of props.issues) if (i.state !== "accepted" && !i.alt && i.mergeKey) shared.set(i.mergeKey, (shared.get(i.mergeKey) ?? 0) + 1);
  const keyOf = (i: CheckedIssue) => (i.state !== "accepted" && !i.alt && i.mergeKey && (shared.get(i.mergeKey) ?? 0) > 1 ? i.mergeKey : i.id);
  const focusKey = (id: string | null) => {
    const hit = id ? props.issues.find((i) => i.id === id) : undefined;
    return hit ? keyOf(hit) : id;
  };
  const [opened, setOpened] = useState<string | null>(focusKey(props.focus));
  useEffect(() => setOpened(focusKey(props.focus)), [props.focus]);
  const live = props.issues.filter((i) => i.state !== "accepted");
  const accepted = props.issues.filter((i) => i.state === "accepted");
  const others = live.filter((i) => i.alt);
  const focusIn = (list: readonly CheckedIssue[]) => !!props.focus && list.some((i) => i.id === props.focus);
  const [showOthers, setShowOthers] = useState(focusIn(others));
  useEffect(() => {
    if (focusIn(others)) setShowOthers(true);
  }, [props.focus]);
  const row = (i: CheckedIssue) => (
    <IssueRow
      key={i.id}
      issue={i}
      open={opened === i.id}
      hit={props.focus === i.id}
      back={props.focus === i.id ? props.back : undefined}
      cleared={props.clears && !i.alt && i.tone === "over" && isDriveIssue(i)}
      onToggle={() => setOpened(opened === i.id ? null : i.id)}
      onAction={(a) => props.onAction(i, a)}
      onAccept={() => props.onAccept(i)}
      onUnaccept={() => props.onUnaccept(i)}
    />
  );
  /** A section's rows: one per issue, or one per kind while a way's boxes are compared. */
  const rows = (list: readonly CheckedIssue[]) => {
    const seen = new Set<string>();
    return list.map((i) => {
      const key = keyOf(i);
      if (seen.has(key)) return null;
      seen.add(key);
      const same = key === i.id ? [i] : list.filter((x) => keyOf(x) === key);
      if (same.length < 2) return row(i);
      return (
        <MergedRow
          key={key}
          issues={same}
          open={opened === key}
          hit={same.some((x) => x.id === props.focus)}
          onToggle={() => setOpened(opened === key ? null : key)}
          onAction={props.onAction}
          onAccept={props.onAccept}
        />
      );
    });
  };
  if (!props.issues.length) return <p className="ck-none">{props.quiet ? "Nothing to check." : "Nothing over a limit, and nothing to check."}</p>;
  const otherNames = [...new Set(others.map(boxName))].join(", ");
  const otherOver = others.filter((i) => i.tone === "over").length;
  return (
    <>
      {sectionIssues(live).map(({ section, issues }) => (
        <section key={section} className="ck-group" data-section={section}>
          <h3>{section === "drive" && props.drive ? `Over at ${props.drive}` : SECTION_TITLE[section]}</h3>
          {rows(issues)}
        </section>
      ))}
      {others.length > 0 && (
        <section className="ck-group ck-sub">
          <h3>
            <IssueFold title="Other boxes" summary={`${otherNames} · ${otherOver ? `${otherOver} over` : `${others.length} to check`}`} open={showOthers} onToggle={() => setShowOthers(!showOthers)} />
          </h3>
          {showOthers && others.map(row)}
        </section>
      )}
      {accepted.length > 0 && (
        <section className="ck-group ck-sub">
          <h3>
            Ignored <span className="here">{accepted.length}</span>
          </h3>
          {accepted.map(row)}
        </section>
      )}
    </>
  );
}

export function ChecksPanel(props: {
  open: boolean;
  focus: string | null;
  back?: CheckAction | undefined;
  narrow: boolean;
  /** The drive in words ("250 W"). */
  drive?: string;
  /** The plan for what the drive causes. */
  fix?: FixCard | null;
  onFix: (a: FixCardAction) => void;
  onClose: () => void;
  onAction: (i: CheckedIssue, a: IssueAction) => void;
  onAccept: (i: CheckedIssue) => void;
  onUnaccept: (i: CheckedIssue) => void;
}) {
  const api = useContext(ChecksContext);
  const ref = useRef<HTMLElement>(null);
  const back = useRef<Element | null>(null);
  useEffect(() => {
    if (!props.open || props.narrow) return;
    back.current = document.activeElement;
    const hit = props.focus && ref.current?.querySelector<HTMLElement>(`[data-issue="${CSS.escape(props.focus)}"] .ck-line`);
    (hit || ref.current?.querySelector<HTMLElement>(".ck-close"))?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("keydown", onKey);
      if (back.current instanceof HTMLElement && document.contains(back.current)) back.current.focus();
    };
  }, [props.open, props.narrow, props.focus]);
  if (!api) return null;
  // The same count as the badge: the boxes that count, a compared kind once.
  const total = badgeOf(api.issues).count;
  const over = badgeOf(api.issues.filter((i) => i.tone === "over")).count;
  const rest = total - over;
  const counts = (
    <span className="counts">
      {over > 0 && <Chip tone="over">{over} over</Chip>}
      {rest > 0 && <Chip tone="warn">{rest} to check</Chip>}
    </span>
  );
  const list = <ChecksList issues={api.issues} focus={props.focus} back={props.back} drive={props.drive} clears={props.fix?.kind === "fix"} quiet={props.fix?.kind === "clear"} onAction={props.onAction} onAccept={props.onAccept} onUnaccept={props.onUnaccept} />;
  const card = props.fix ? <FixCardView card={props.fix} onAction={props.onFix} /> : null;
  if (props.narrow)
    return (
      <Sheet open={props.open} onClose={props.onClose} title="Checks" icon="alert" bottom className="ck-sheet" actions={counts}>
        <div className="ck-body">
          {card}
          {list}
        </div>
      </Sheet>
    );
  if (!props.open) return null;
  return (
    <aside ref={ref} className="ck-panel" aria-label="Checks">
      <header className="ck-head">
        <h2>Checks</h2>
        {counts}
        <Button variant="ghost" icon="close" label="Close" className="ck-close" onClick={props.onClose} />
      </header>
      <div className="ck-body">
        {card}
        {list}
      </div>
    </aside>
  );
}
