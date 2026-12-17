/**
 * The site's address, its owner and the app as schema.org data, and HTML escaping: shared by the
 * site build (build.ts), the landing page (landing.ts) and the changelog feed (feed.ts) without
 * an import cycle.
 */
export const SITE = "https://speakerboxgenius.com";
const REPO = "https://github.com/daliusiv/speaker-box-genius";

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Speaker Box Genius as a schema.org Organization: every page's author and publisher. The
 * @id, logo and sameAs are defined on the landing page (site/landing.ts), so search engines tie the
 * name to this site and its repo (not to the Genius speaker brand).
 */
export const ORG = { "@type": "Organization", "@id": `${SITE}/#organization`, name: "Speaker Box Genius", url: `${SITE}/`, logo: `${SITE}/icons/icon-512.png`, sameAs: [REPO] };

/** The app at /app/ (the landing page defines it with this @id): what the WinISD and Hornresp alternative pages are about. */
export const APP_LD = {
  "@type": "WebApplication",
  "@id": `${SITE}/#app`,
  name: "Speaker Box Genius",
  url: `${SITE}/app/`,
  applicationCategory: "DesignApplication",
  operatingSystem: "Any (runs in a web browser)",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "GBP" },
  publisher: { "@id": `${SITE}/#organization` },
};
