// Load hook for `pnpm proof` (scripts/proof.ts): runs a branch's test files on the base commit.
//
// A test file that imports something the fix added (`import { newThing } from "../src/x.ts"`) can't
// even load on the base: one missing export fails the whole file, which proves nothing. This hook
// rewrites the named imports of test files into reads from the module namespace, and gives each
// name the base doesn't have a stand-in that throws "<name> from <module> is not on base" when it
// is used (called, read, compared as a number, …). So only the tests that use new code fail, and
// they fail with that message, which proof.ts sorts apart from a real assertion failure. Each
// stand-in also prints `[proof-missing] <name>` on stderr when the file loads.
//
// Imported with `--import`: on the main thread it registers itself; on the hooks thread it is the hook.
import { isMainThread } from "node:worker_threads";
import { register } from "node:module";

/** Files the hook rewrites: tests and their helpers. */
export const TEST_FILE = /\/(test|e2e)\/[^?#]+\.tsx?$|\/site\/[^/?#]+\.test\.ts$/;

/** `import { a } from "…"`, also with a default import first: `import def, { a } from "…"`. */
const NAMED = /\bimport\s*(?:([A-Za-z_$][\w$]*)\s*,\s*)?\{([^}]*)\}\s*from\s*(["'])(\.{1,2}\/[^"']*|@sbg\/[^"']*)\3\s*;?/g;

const HELPER = `
function __proofPick(ns, spec, name) {
  if (name in ns) return ns[name];
  process.stderr.write("[proof-missing] " + name + " from " + spec + "\\n");
  const fail = () => { throw new Error("proof: " + name + " from " + spec + " is not on base"); };
  return new Proxy(function () {}, {
    get: (_t, k) => (k === "then" ? undefined : fail()),
    apply: fail, construct: fail, has: fail, set: fail, ownKeys: fail, getPrototypeOf: fail,
  });
}
`;

/** Rewrite the named imports from repo modules (relative or `@sbg/*`) into checked namespace reads. */
export function soften(source: string): string {
  let n = 0;
  const out = source.replace(NAMED, (all, def: string | undefined, names: string, q: string, spec: string) => {
    const parts = names
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith("type "));
    if (!parts.length) return all;
    const id = `__proofNs${n++}`;
    const binds = parts.map((p) => {
      const [name, local] = p.split(/\s+as\s+/).map((s) => s.trim()) as [string, string?];
      return `${local ?? name} = __proofPick(${id}, ${JSON.stringify(spec)}, ${JSON.stringify(name)})`;
    });
    const types = names
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.startsWith("type "));
    const typeImport = types.length ? ` import { ${types.join(", ")} } from ${q}${spec}${q};` : "";
    return `import ${def ? `${def}, ` : ""}* as ${id} from ${q}${spec}${q};${typeImport} const ${binds.join(", ")};`;
  });
  return n ? `${out}\n${HELPER}` : out;
}

export async function load(
  url: string,
  context: object,
  nextLoad: (url: string, context: object) => Promise<{ source?: string | ArrayBuffer | Uint8Array | null; format?: string }>,
) {
  const r = await nextLoad(url, context);
  if (!TEST_FILE.test(url) || r.source == null || !String(r.format).includes("module")) return r;
  const text = typeof r.source === "string" ? r.source : Buffer.from(r.source as Uint8Array).toString("utf8");
  return { ...r, source: soften(text) };
}

if (isMainThread) register(import.meta.url);
