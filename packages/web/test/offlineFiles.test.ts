import { test } from "node:test";
import assert from "node:assert/strict";
import { offlineFiles, type BundleFile } from "../src/offlineFiles.ts";

const chunk = (fileName: string, o: Partial<BundleFile> = {}): BundleFile => ({ type: "chunk", fileName, ...o });
const asset = (fileName: string): BundleFile => ({ type: "asset", fileName });
const meta = (css: string[] = [], assets: string[] = []) => ({ importedCss: new Set(css), importedAssets: new Set(assets) });

test("offline list: the app's static and on-demand files and the workers, not other entries, source maps or jsPDF's unused parts", () => {
  const files = [
    chunk("assets/main-a.js", { facadeModuleId: "/x/packages/web/app/index.html", imports: ["assets/common-a.js"], dynamicImports: ["assets/Box3D-a.js", "assets/TraceSheet-a.js", "assets/pdfExport-a.js"], viteMetadata: meta(["assets/main-a.css"], ["assets/inter-a.woff2"]) }),
    chunk("assets/common-a.js"),
    chunk("assets/Box3D-a.js"),
    chunk("assets/TraceSheet-a.js", { dynamicImports: ["assets/pdf-a.js"], viteMetadata: meta(["assets/TraceSheet-a.css"]) }),
    chunk("assets/pdf-a.js", { viteMetadata: meta([], ["assets/pdf.worker.min-a.mjs"]) }),
    chunk("assets/pdfExport-a.js", { dynamicImports: ["assets/html2canvas-a.js", "assets/purify.es-a.js", "assets/index.es-a.js"] }),
    chunk("assets/html2canvas-a.js"),
    chunk("assets/purify.es-a.js"),
    chunk("assets/index.es-a.js"),
    asset("assets/main-a.css"),
    asset("assets/TraceSheet-a.css"),
    asset("assets/inter-a.woff2"),
    asset("assets/pdf.worker.min-a.mjs"),
    asset("assets/designsWorker-a.js"),
    asset("assets/main-a.js.map"),
    chunk("assets/ui-a.js", { facadeModuleId: "/x/packages/web/ui/index.html", imports: ["assets/common-a.js"] }),
    chunk("assets/calc-sealed-box-a.js", { facadeModuleId: "/x/packages/web/src/calculators/sealedBox.ts" }),
  ];
  const bundle = Object.fromEntries(files.map((f) => [f.fileName, f]));
  assert.deepEqual(offlineFiles(bundle, "/x/packages/web/app/index.html"), [
    "assets/Box3D-a.js",
    "assets/TraceSheet-a.css",
    "assets/TraceSheet-a.js",
    "assets/common-a.js",
    "assets/designsWorker-a.js",
    "assets/index.es-a.js",
    "assets/inter-a.woff2",
    "assets/main-a.css",
    "assets/main-a.js",
    "assets/pdf-a.js",
    "assets/pdf.worker.min-a.mjs",
    "assets/pdfExport-a.js",
  ]);
});
