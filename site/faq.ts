/**
 * The /faq/ page (site/faq.md, from the Project doc faq-draft): its counts are filled in when the
 * site is built, from the same data as the landing page, so they never go stale. A placeholder is
 * `{{faq:<name>}}`; an unknown name throws (naming it), so a typo can't reach the page.
 */
import type { LandingData } from "./landing.ts";

const fmt = (n: number) => n.toLocaleString("en-GB");
/** "About N": to the nearest 50 under 10,000 (2,164 → 2,150), else the nearest 100. */
const about = (n: number, step = n < 10000 ? 50 : 100) => fmt(Math.round(n / step) * step);

export const FAQ_PAGE = {
  title: "Questions and answers",
  description: "Is it free, how accurate is it against WinISD and Hornresp, which boxes and files it handles, where the driver data comes from and what happens to your designs.",
  path: "/faq/",
};

export function faqNumbers(d: Pick<LandingData, "validation" | "drivers" | "prs" | "brands">): Record<string, string> {
  return {
    drivers: about(d.drivers),
    brands: fmt(d.brands.length),
    prs: fmt(d.prs),
    winisdProjects: fmt(d.validation.winisdProjects),
    winisdRunValues: about(d.validation.winisdRunValues, 100),
    hornrespLines: fmt(d.validation.hornrespLines),
  };
}

export function fillFaq(md: string, numbers: Record<string, string>): string {
  return md.replace(/\{\{faq:(\w+)\}\}/g, (all, name: string) => {
    const v = numbers[name];
    if (v === undefined) throw new Error(`faq.md: ${all}: no such number`);
    return v;
  });
}
