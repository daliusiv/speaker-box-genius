/**
 * The build files the app needs offline, written to dist/offline.json for the service worker.
 *
 * app/index.html links only the files the first screen needs. Views loaded on demand (the 3D view,
 * the curve tracer and pdf.js) and the workers are not in it, so without this list the service
 * worker never saved them, and removed them again when it tidied old builds: offline they failed.
 */

/** The parts of a Rollup output file this reads (structural, so the test needs no Rollup). */
export interface BundleFile {
  type: "chunk" | "asset";
  fileName: string;
  facadeModuleId?: string | null;
  imports?: string[];
  dynamicImports?: string[];
  viteMetadata?: { importedCss: Set<string>; importedAssets: Set<string> };
}

/**
 * Optional parts of jsPDF that only its `doc.html()` loads, which the app never calls (pdfExport.ts):
 * not worth saving on every device (#1665).
 */
const UNUSED = /^(.*\/)?(html2canvas|purify)[.-]/;

const slashes = (p: string) => p.replace(/\\/g, "/");

/** Every file reachable from the app's page (`page`: its full path), static and on-demand imports with their CSS and assets, plus the workers. */
export function offlineFiles(bundle: Record<string, BundleFile>, page: string): string[] {
  const out = new Set<string>();
  const walk = (name: string) => {
    if (out.has(name)) return;
    const f = bundle[name];
    if (!f) return;
    out.add(name);
    if (f.type !== "chunk") return;
    for (const n of f.imports ?? []) walk(n);
    for (const n of f.dynamicImports ?? []) if (!UNUSED.test(n)) walk(n);
    for (const n of f.viteMetadata?.importedCss ?? []) walk(n);
    for (const n of f.viteMetadata?.importedAssets ?? []) walk(n);
  };
  for (const f of Object.values(bundle)) {
    if (f.type === "chunk" && f.facadeModuleId && slashes(f.facadeModuleId) === slashes(page)) walk(f.fileName);
  }
  // Workers are built on their own and only referenced by URL: take them by name.
  for (const f of Object.values(bundle)) if (/worker/i.test(f.fileName)) out.add(f.fileName);
  return [...out].filter((n) => !n.endsWith(".map") && !n.endsWith(".html")).sort();
}

/** Vite plugin: writes offline.json ({ files }) at the root of dist, for the app at /app/. */
export function offlineListPlugin() {
  let page = "";
  return {
    name: "sbg-offline-list",
    apply: "build" as const,
    configResolved(config: { root: string }) {
      page = `${slashes(config.root).replace(/\/$/, "")}/app/index.html`;
    },
    generateBundle(this: { emitFile: (f: { type: "asset"; fileName: string; source: string }) => unknown; error: (m: string) => never }, _: unknown, bundle: Record<string, BundleFile>) {
      const files = offlineFiles(bundle, page);
      if (!files.some((f) => f.endsWith(".js"))) this.error("offline.json: the app's page was not found in the bundle");
      this.emitFile({ type: "asset", fileName: "offline.json", source: `${JSON.stringify({ files })}\n` });
    },
  };
}
