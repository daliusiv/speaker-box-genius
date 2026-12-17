import type { CutList } from "@sbg/engine";

type Hole = CutList["holes"][number];
type Panel = CutList["panels"][number];

/** One entry of a part's Cutouts cell: the hole (size and what) and where to mark it. */
export interface CutoutEntry {
  /** "⌀230 driver", "2× ⌀230 PR", "300 × 44 mm mouth", "⌀ ? tweeter · type it from the datasheet". */
  text: string;
  /** "centre 153 mm from the top", "into the mid chamber · centre 191 mm from the top". */
  where?: string;
  /** The hole it came from (the caller adds a flush recess to a driver's entry). */
  hole: Hole;
}

/** How a length is written (mm as "230", or inches) and its unit after a number (" mm" or ""). */
export interface LengthFormat {
  len: (mm: number) => string;
  unit: string;
}

/** The panel a hole's wall belongs to: the `where` text's first words ("Front, …", "Left side", "Divider 2, …"). */
export function panelOfHole(h: Hole, panels: readonly Pick<Panel, "name">[]): number {
  const head = h.where.split(/[,(]/)[0]!.trim().toLowerCase();
  const names = panels.map((p) => p.name.toLowerCase());
  const find = (ok: (n: string) => boolean) => names.findIndex(ok);
  if (h.wall === "left" || h.wall === "right" || /^(left|right) side/.test(head)) return find((n) => n.startsWith("side"));
  if (h.wall === "back" || head === "back") return find((n) => n.startsWith("back"));
  if (h.wall === "top" || h.wall === "bottom" || head === "top" || head === "bottom") return find((n) => n.startsWith("top"));
  if (head === "front" || head.startsWith("baffle")) {
    const front = find((n) => n.startsWith("front") || n.startsWith("baffle"));
    return front;
  }
  if (head === "board") return find((n) => /^(mounting )?board/.test(n));
  if (head.startsWith("divider")) {
    // "Divider 2" → the panel "Divider 2 (…)"; a bandpass box's one "Divider".
    const exact = find((n) => n.startsWith(head + " ") || n === head);
    return exact >= 0 ? exact : find((n) => n.startsWith("divider"));
  }
  return find((n) => n.startsWith(head));
}

/** The short name of what a hole is for: "driver", "PR", "port hole", "mouth", "Mid". */
export function holeWhat(h: Hole, driverName?: string): string {
  if (/^passive radiator/i.test(h.name)) return "PR";
  if (/^driver cutout/i.test(h.name)) return driverName ?? "driver";
  if (/^port hole/i.test(h.name)) return "port hole";
  if (/^slot port opening/i.test(h.name)) return "slot port";
  if (/^mouth opening/i.test(h.name)) return "mouth";
  if (/^throat slot/i.test(h.name)) return "throat slot";
  // "Mid cutout", "Tweeter cutout": the way.
  return h.name.replace(/ cutout$/i, "").toLowerCase();
}

/** Where to mark it, without the wall's own name (the row already names the part). */
function whereOf(h: Hole, f: LengthFormat, frontWidth?: number): string | undefined {
  const { len, unit } = f;
  const parts = h.where.split(",").map((x) => x.trim());
  const into = /into the (.+?) chamber/i.exec(h.where);
  const head = parts[0]!;
  const words: string[] = [];
  if (into) words.push(`into the ${into[1]!.toLowerCase()} chamber`);
  if (h.at?.length) {
    const many = h.at.length > 1;
    if (/^divider/i.test(head)) words.push(`centre${many ? "s" : ""} ${h.at.map((p) => `${len(p.x)} from the left and ${len(p.y)}`).join("; ")}${unit} from the front`);
    else if (h.wall === "top" || h.wall === "bottom") words.push(`centre${many ? "s" : ""} ${h.at.map((p) => len(p.x)).join(" and ")}${unit} from the left, ${h.at.map((p) => len(p.y)).join(" and ")}${unit} from the front`);
    else if (h.wall === "left" || h.wall === "right") words.push(`centre${many ? "s" : ""} ${h.at.map((p) => len(p.y)).join(" and ")}${unit} from the top, ${h.at.map((p) => len(p.x)).join(" and ")}${unit} from the front`);
    else if (/^board/i.test(head)) words.push(parts.slice(1).filter((x) => !/^into the/i.test(x)).join(", "));
    else {
      words.push(`centre${many ? "s" : ""} ${h.at.map((p) => len(p.y)).join(" and ")}${unit} from the top`);
      // Off the middle of the front or back: where across, too (the top alone can't place it).
      if (frontWidth !== undefined && h.at.some((p) => Math.abs(p.x - frontWidth / 2) > 2)) words[words.length - 1] += `, ${h.at.map((p) => len(p.x)).join(" and ")}${unit} from the left`;
    }
    return words.join(" · ") || undefined;
  }
  // The rest of the engine's own words: "centre 140 mm from the top", "at the bottom", "along the back edge (over run 1)".
  const rest = parts
    .slice(1)
    .filter((x) => !/^into the/i.test(x))
    .join(", ");
  const paren = /\(([^)]*)\)/.exec(head)?.[1];
  if (rest) words.push(rest);
  else if (paren && !into) words.push(paren);
  return words.join(" · ") || undefined;
}

/**
 * The Cutouts column (#997): each part's holes, from the same holes the cut list has always
 * listed. Left and right side holes of one kind join as "one per side". Holes on no listed part
 * are returned apart (`loose`), to be listed under the table.
 */
export function cutoutCells(c: Pick<CutList, "panels" | "holes">, f: LengthFormat, opts: { driverName?: string; frontWidth?: number } = {}): { cells: CutoutEntry[][]; loose: CutoutEntry[] } {
  const cells: CutoutEntry[][] = c.panels.map(() => []);
  const loose: CutoutEntry[] = [];
  const size = (h: Hole) =>
    h.diameter === 0 ? "⌀ ?" : h.diameter !== undefined ? `⌀${f.len(h.diameter)}` : `${f.len(h.width!)} × ${f.len(h.height!)}${f.unit}`;
  const sides = new Map<string, { entry: CutoutEntry; n: number }>();
  for (const h of c.holes) {
    const what = holeWhat(h, /^driver cutout/i.test(h.name) ? opts.driverName : undefined);
    const qty = h.qty > 1 ? `${h.qty}× ` : "";
    const unknown = h.diameter === 0 ? " · type it from the datasheet" : "";
    const entry: CutoutEntry = { text: `${qty}${size(h)} ${what}${unknown}`, where: whereOf(h, f, opts.frontWidth), hole: h };
    const k = panelOfHole(h, c.panels);
    if (k < 0) {
      loose.push(entry);
      continue;
    }
    const side = h.wall === "left" || h.wall === "right";
    if (side) {
      const key = `${k}|${h.name}|${h.diameter ?? `${h.width}x${h.height}`}|${h.qty}|${JSON.stringify(h.at ?? [])}`;
      const seen = sides.get(key);
      if (seen) {
        seen.n++;
        seen.entry.text = `${size(h)} ${what}${unknown}, ${h.qty > 1 ? `${h.qty}` : "one"} per side`;
        continue;
      }
      sides.set(key, { entry, n: 1 });
    }
    cells[k]!.push(entry);
  }
  return { cells, loose };
}
