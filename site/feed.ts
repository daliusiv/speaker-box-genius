/**
 * An Atom feed of the released versions in CHANGELOG.md (/changelog/feed.xml), for the landing
 * page's "Follow updates". One entry per numbered section; Unreleased is left out.
 */
import { parse } from "../scripts/changelog.ts";
import { escapeHtml } from "./siteMeta.ts";

/** `render`: Markdown to HTML (the site build's markdown()). */
export function changelogFeed(md: string, site: string, render: (md: string) => string): string {
  const versions = parse(md)
    .sections.map((s) => ({ m: /^(\d+\.\d+\.\d+) \((\d{4}-\d{2}-\d{2})\)$/.exec(s.heading), body: s.body }))
    .filter((x): x is { m: RegExpExecArray; body: string } => x.m !== null)
    .slice(0, 20);
  const updated = versions[0] ? `${versions[0].m[2]}T00:00:00Z` : "2025-01-01T00:00:00Z";
  const entries = versions.map(({ m, body }) => {
    const [, v, date] = m;
    return `<entry>
<title>Speaker Box Genius ${v}</title>
<id>${site}/changelog/#${v!.replace(/\./g, "")}</id>
<link href="${site}/changelog/"/>
<updated>${date}T00:00:00Z</updated>
<content type="html">${escapeHtml(render(body.replace(/\]\(\//g, `](${site}/`)))}</content>
</entry>`;
  });
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<title>Speaker Box Genius changelog</title>
<subtitle>New versions of Speaker Box Genius: features, fixes and driver data.</subtitle>
<id>${site}/changelog/</id>
<link href="${site}/changelog/feed.xml" rel="self"/>
<link href="${site}/changelog/"/>
<author><name>Speaker Box Genius</name></author>
<updated>${updated}</updated>
${entries.join("\n")}
</feed>
`;
}
