/**
 * The app matrix's failure paths (#1577, plan H: rules 43–45), by fault injection: browser storage
 * that is missing, blocked or full; a network that stalls, errs or is gone, for the app's service
 * worker and the headless / MCP database cache; and damaged links. Each returns what is broken, as
 * [fault case, what happened], so KNOWN_FAULTS can hold a case by its name.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildIndex, buildShards } from "../../../db-tools/src/bundleData.ts";
import { loadDatabase, REPO_ROOT } from "../../../db-tools/src/load.ts";
import { siteDatabase } from "../../../headless/src/sources.ts";
import type { Store } from "../../src/browserStore.ts";
import { canKeepDrafts, putDraft, readDrafts, removeDraft, seeDraft, type Draft } from "../../src/drafts.ts";
import { readSaved, SAVE_BLOCKED, saveInBrowser } from "../../src/formats/project.ts";
import { decodeStateAny, encodeState, encodeStateShort, hasProjectLink, type AppState } from "../../src/state.ts";
import { makeWorker } from "../swHarness.ts";
import { rng } from "./cases.ts";
import { finite } from "./rules.ts";
import { runCase } from "./run.ts";

export const FAULT_RULES = ["storage", "network", "links"] as const;
export type FaultRule = (typeof FAULT_RULES)[number];
export type FaultBroken = [string, string][];

// ---------------------------------------------------------------------------------------------
// Rule 43: full storage. A write that can't be made is reported (false, or the save's message)
// and leaves what was stored as it was; a write reported as made can be read back.
// ---------------------------------------------------------------------------------------------

/** A localStorage stand-in with a fault; `held()` is what it stores under a key. */
interface FakeStore {
  store: Store | null;
  held: (key: string) => string | null;
}

const STORES: { name: string; make: (seed: Record<string, string>) => FakeStore }[] = [
  {
    // No fault: every write is made (so the faults below are the only reason one isn't).
    name: "room",
    make: (seed) => {
      const m = new Map(Object.entries(seed));
      return { store: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, held: (k) => m.get(k) ?? null };
    },
  },
  { name: "missing", make: () => ({ store: null, held: () => null }) },
  {
    name: "blocked",
    make: (seed) => ({
      store: {
        getItem: () => {
          throw new DOMException("The operation is insecure.", "SecurityError");
        },
        setItem: () => {
          throw new DOMException("The operation is insecure.", "SecurityError");
        },
      },
      held: (k) => seed[k] ?? null,
    }),
  },
  {
    // Full to the byte: a value no longer than the one it replaces still fits (as in browsers).
    name: "full",
    make: (seed) => {
      const m = new Map(Object.entries(seed));
      return {
        store: {
          getItem: (k) => m.get(k) ?? null,
          setItem: (k, v) => {
            if (v.length > (m.get(k)?.length ?? 0)) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
            m.set(k, v);
          },
        },
        held: (k) => m.get(k) ?? null,
      };
    },
  },
  {
    name: "refuses every write",
    make: (seed) => {
      const m = new Map(Object.entries(seed));
      return {
        store: {
          getItem: (k) => m.get(k) ?? null,
          setItem: () => {
            throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
          },
        },
        held: (k) => m.get(k) ?? null,
      };
    },
  },
];

const DRAFTS = "sbg.drafts";
const SAVED = "speaker-box-genius.projects";

/** Rule 43 over the storage faults, for drafts (autosave, the launcher's check, Recent) and saving by name. */
export function storageFaults(states: AppState[]): FaultBroken {
  const out: FaultBroken = [];
  const hashes = states.map((s) => encodeState(s));
  const at = new Date("2026-12-14T00:00:00Z");
  const old: Draft[] = hashes.slice(0, 3).map((hash, i) => ({ id: `d${i}`, name: `Old ${i}`, hash, savedAt: new Date(at.getTime() - (i + 1) * 3600e3).toISOString() }));
  const seed = { [DRAFTS]: JSON.stringify(old), [SAVED]: JSON.stringify([{ name: "Kept", savedAt: at.toISOString(), hash: hashes[0] }]) };
  for (const kind of STORES) {
    for (const [i, hash] of hashes.entries()) {
      const id = `${kind.name}, project ${i}`;
      const writes: { name: string; key: string; run: (s: Store | null) => boolean; holds: (s: FakeStore) => boolean }[] = [
        {
          name: "autosave (a new draft)",
          key: DRAFTS,
          run: (s) => putDraft({ id: "tab", hash, name: "New" }, at, s ?? undefined),
          holds: (f) => readDrafts(f.store ?? undefined)[0]?.hash === hash,
        },
        {
          name: "autosave (this tab's draft changed)",
          key: DRAFTS,
          run: (s) => putDraft({ id: "d1", hash: hash + "x", name: "Old 1" }, at, s ?? undefined),
          holds: (f) => readDrafts(f.store ?? undefined)[0]?.hash === hash + "x",
        },
        {
          name: "the launcher's draft check",
          key: DRAFTS,
          run: (s) => canKeepDrafts({ id: "tab", hash, name: "New" }, s ?? undefined, at),
          holds: (f) => readDrafts(f.store ?? undefined).some((d) => d.hash === hash),
        },
        { name: "seen time", key: DRAFTS, run: (s) => seeDraft("d0", at, s ?? undefined), holds: (f) => readDrafts(f.store ?? undefined)[0]?.seenAt === at.toISOString() },
      ];
      for (const w of writes) {
        const f = kind.make(seed);
        const before = f.held(w.key);
        let ok: boolean;
        try {
          // A missing store: the functions' defaults would read the real (absent) localStorage, so pass null through.
          ok = w.run(f.store);
        } catch (e) {
          out.push([`${id}: ${w.name}`, `throws ${(e as Error).name}`]);
          continue;
        }
        if (!ok && f.held(w.key) !== before) out.push([`${id}: ${w.name}`, "reported as not kept, but what was stored changed"]);
        if (ok && !w.holds(f)) out.push([`${id}: ${w.name}`, "reported as kept, but it can't be read back"]);
        if (!ok && kind.name === "room") out.push([`${id}: ${w.name}`, "not kept, with room to keep it"]);
        if (ok && (kind.name === "missing" || kind.name === "blocked" || kind.name === "refuses every write") && w.name !== "seen time") out.push([`${id}: ${w.name}`, "reported as kept where nothing can be written"]);
      }
      // Removing from Recent never throws, and keeps the rest when it can't write.
      {
        const f = kind.make(seed);
        try {
          removeDraft("d2", f.store ?? undefined);
        } catch (e) {
          out.push([`${id}: remove from Recent`, `throws ${(e as Error).name}`]);
        }
      }
      // Saving by name goes through the page's own localStorage.
      const f = kind.make(seed);
      const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
      Object.defineProperty(globalThis, "localStorage", { value: f.store ?? undefined, configurable: true, writable: true });
      try {
        const before = f.held(SAVED);
        const r = saveInBrowser(states[i]!, `Project ${i}`);
        if (!r.ok && kind.name === "room") out.push([`${id}: save by name`, "not saved, with room to save it"]);
        if (!r.ok && r.message !== SAVE_BLOCKED) out.push([`${id}: save by name`, `not saved, and says "${r.message}"`]);
        if (!r.ok && f.held(SAVED) !== before) out.push([`${id}: save by name`, "not saved, but what was stored changed"]);
        if (r.ok && !readSaved().some((x) => x.name === `Project ${i}` && x.hash === hashes[i])) out.push([`${id}: save by name`, "said saved, but it can't be read back"]);
      } catch (e) {
        out.push([`${id}: save by name`, `throws ${(e as Error).name}`]);
      } finally {
        if (had) Object.defineProperty(globalThis, "localStorage", had);
        else delete (globalThis as Record<string, unknown>).localStorage;
      }
    }
  }
  return out;
}

/**
 * Every call in the app that keeps a project in browser storage uses what it returns (the app says
 * when it wasn't kept), except those listed here with why.
 */
const UNREPORTED_OK: Record<string, string> = {
  // Reset settings reloads the page with the project in its link: the draft only orders Recent.
  "App.tsx: if (!untouched(next)) putDraft({ id: tabId(), hash, name: draftName(next) });": "the reload opens the project from its link",
  // Removing a save from Recent: the list shown is the one asked for; nothing of the user's is lost if it stays stored.
  "formats/project.ts: writeSaved(list);": "a removal that isn't stored leaves the save in Recent",
};
export function storageReported(): FaultBroken {
  const out: FaultBroken = [];
  const dir = new URL("../../src/", import.meta.url);
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /\.tsx?$/.test(e.name));
  for (const e of files) {
    const rel = join(e.parentPath, e.name).slice(dir.pathname.length);
    for (const line of readFileSync(join(e.parentPath, e.name), "utf8").split("\n")) {
      const code = line.trim();
      // A call whose result goes nowhere: at the start of a statement, or right after an if's condition.
      if (!/(?:^|[;{)]\s*)(?:void\s+)?(putDraft|saveInBrowser|canKeepDrafts|writeSaved)\(/.test(code) || code.startsWith("export ")) continue;
      const key = `${rel}: ${code}`;
      if (!UNREPORTED_OK[key]) out.push(["unreported write", key]);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Rule 44: network stall / 5xx / reject. Every request has a time limit, and with a saved copy a
// fault gives the saved copy; without one, a clear failure rather than an endless wait.
// ---------------------------------------------------------------------------------------------

/** Every request the app, the headless tools and the MCP server make carries a time limit (its own signal). */
export function timedRequests(): FaultBroken {
  const out: FaultBroken = [];
  for (const pkg of ["web/src", "headless/src", "mcp/src"]) {
    const dir = new URL(`../../../${pkg}/`, import.meta.url);
    for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!e.isFile() || !/\.tsx?$/.test(e.name)) continue;
      const text = readFileSync(join(e.parentPath, e.name), "utf8");
      for (const m of text.matchAll(/\b(fetch|fetcher|doFetch)\(/g)) {
        // The call's own text, to its closing parenthesis.
        let depth = 0;
        let end = m.index + m[0].length - 1;
        for (; end < text.length; end++) {
          if (text[end] === "(") depth++;
          else if (text[end] === ")" && --depth === 0) break;
        }
        const call = text.slice(m.index, end + 1);
        if (!/\bsignal\s*:/.test(call)) out.push(["untimed request", `${pkg}/${join(e.parentPath, e.name).slice(dir.pathname.length)}: ${call.split("\n")[0]}`]);
      }
    }
  }
  return out;
}

const FAULTS = ["stalls", "500", "503", "offline"] as const;
type Fault = (typeof FAULTS)[number];

/** The service worker: each kind of request, with and without a saved copy, under each fault. */
export async function workerFaults(): Promise<FaultBroken> {
  const out: FaultBroken = [];
  const routes: { name: string; path: string; nav: boolean; want: RegExp }[] = [
    { name: "the app", path: "/app/", nav: true, want: /<title>App</ },
    { name: "a site page", path: "/guides/port-tuning/", nav: true, want: /<title>Port tuning</ },
    { name: "the database index", path: "/db/index.json", nav: false, want: /brands/ },
    { name: "a database brand", path: "/db/example-audio.json", nav: false, want: /drivers/ },
    { name: "a build file", path: "/assets/main-abc.js", nav: false, want: /app\(\)/ },
  ];
  const extra = { "/db/index.json": JSON.stringify({ brands: { "example-audio": {} } }), "/db/example-audio.json": JSON.stringify({ drivers: {} }) };
  const settle = <T>(p: Promise<T>): Promise<{ v?: T; e?: unknown; hung?: true }> =>
    Promise.race([
      p.then(
        (v) => ({ v }),
        (e) => ({ e }),
      ),
      new Promise<{ hung: true }>((d) => setTimeout(() => d({ hung: true }), 1500)),
    ]);
  for (const r of routes)
    for (const saved of [true, false])
      for (const fault of FAULTS) {
        // Nothing saved and a stalled connection: the browser's own limits apply (the page's database loads have theirs).
        if (!saved && fault === "stalls") continue;
        const sw = makeWorker(extra);
        if (saved) {
          await sw.lifecycle("install");
          await sw.lifecycle("activate");
          await (r.nav ? sw.navigate(r.path) : sw.get(r.path));
        }
        if (fault === "stalls") sw.stalled.add(r.path);
        else if (fault === "offline") sw.setOnline(false);
        else sw.statusOf.set(r.path, Number(fault));
        const id = `service worker: ${r.name}, ${saved ? "saved" : "nothing saved"}, ${fault}`;
        const t0 = performance.now();
        const got = await settle(r.nav ? sw.navigate(r.path).then((x) => x.html) : sw.get(r.path));
        if (got.hung) {
          out.push([id, "no answer: an endless wait"]);
          continue;
        }
        if (saved) {
          if (got.e || !r.want.test(String(got.v ?? ""))) out.push([id, "not the saved copy"]);
          else if (performance.now() - t0 > 1000) out.push([id, `the saved copy after ${Math.round(performance.now() - t0)} ms`]);
        }
      }
  return out;
}

/** The headless / MCP database cache: index and a brand, cached (fresh or old) or not, under each fault and a damaged answer. */
export async function cacheFaults(): Promise<FaultBroken> {
  const out: FaultBroken = [];
  const db = loadDatabase(join(REPO_ROOT, "docs/examples"));
  const gen = "2026-01-01T00:00:00.000Z";
  const files: Record<string, string> = { "index.json": JSON.stringify(buildIndex(db, gen)) };
  for (const [brand, shard] of buildShards(db)) files[`${brand}.json`] = JSON.stringify(shard);
  const base = "https://db.test/db/";
  const good = (async (url: string) => {
    const name = new URL(url).pathname.replace("/db/", "");
    const body = files[name];
    return body === undefined ? new Response("", { status: 404 }) : new Response(body, { headers: { etag: `"${gen}"` } });
  }) as typeof fetch;
  let untimed = false;
  const faulty: Record<string, typeof fetch> = {
    // A stall answers only when its time limit calls it off; one without a limit would wait for good.
    stalls: ((_url: string, init?: RequestInit) => {
      if (!init?.signal) {
        untimed = true;
        return new Promise(() => {});
      }
      return Promise.reject(new DOMException("The operation timed out.", "TimeoutError"));
    }) as typeof fetch,
    "500": (async () => new Response("Internal error", { status: 500 })) as typeof fetch,
    "503": (async () => new Response("<html>busy</html>", { status: 503 })) as typeof fetch,
    offline: (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch,
    "an HTML page": (async () => new Response("<!doctype html><title>Captive portal</title>", { headers: { "content-type": "text/html" } })) as typeof fetch,
    "a cut-off answer": (async (url: string) => new Response((files[new URL(url).pathname.replace("/db/", "")] ?? "{}").slice(0, 40))) as typeof fetch,
  };
  for (const cache of ["fresh", "old", "none"] as const)
    for (const [fault, fetcher] of Object.entries(faulty)) {
      const dir = mkdtempSync(join(tmpdir(), "sbg-matrix-"));
      try {
        if (cache !== "none") {
          const warm = siteDatabase({ base, cacheDir: dir, fetch: good });
          await warm.index();
          await warm.shard("example-audio");
          if (cache === "old") {
            const t = new Date(Date.now() - 7 * 24 * 3600e3);
            for (const f of readdirSync(dir)) utimesSync(join(dir, f), t, t);
          }
        }
        const d = siteDatabase({ base, cacheDir: dir, fetch: fetcher, maxAgeMs: 3600e3 });
        for (const [what, call] of [
          ["the index", () => d.index().then((x) => x.generated)],
          ["a brand", () => d.shard("example-audio").then((x) => Object.keys(x.drivers).join(","))],
        ] as const) {
          const id = `database cache: ${what}, ${cache === "none" ? "nothing cached" : `cached (${cache})`}, ${fault}`;
          untimed = false;
          const got = await Promise.race([
            (call as () => Promise<string>)().then(
              (v) => ({ v }),
              (e: Error) => ({ e }),
            ),
            new Promise<{ hung: true }>((r) => setTimeout(() => r({ hung: true }), 1500)),
          ]);
          if ("hung" in got) out.push([id, untimed ? "a request without a time limit: an endless wait" : "no answer"]);
          else if (cache !== "none" && "e" in got) out.push([id, `the cached copy isn't used: ${got.e.message}`]);
          else if (cache === "none" && "v" in got) out.push([id, `answers ${JSON.stringify(got.v).slice(0, 60)} from nothing`]);
          else if (cache === "none" && "e" in got && /No brand/.test(got.e.message)) out.push([id, `called a missing brand: ${got.e.message}`]);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Rule 45: fuzzed links. A damaged link either opens as a working project or reads as no project,
// and then the app can tell it is a project link (it says "This link couldn't be opened" and keeps
// the open project: App's hashchange handler).
// ---------------------------------------------------------------------------------------------

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Damage to a link's text, as a pasted, cut or hand-edited link gets it. */
const BYTE_DAMAGE: { name: string; hit: (payload: string, r: () => number) => string }[] = [
  { name: "cut in half", hit: (p) => p.slice(0, Math.floor(p.length / 2)) },
  { name: "last 3 characters lost", hit: (p) => p.slice(0, -3) },
  {
    name: "one character changed",
    hit: (p, r) => {
      const i = Math.floor(r() * p.length);
      return p.slice(0, i) + ALPHABET[(ALPHABET.indexOf(p[i]!) + 1 + Math.floor(r() * 60)) % 64] + p.slice(i + 1);
    },
  },
  { name: "a character dropped", hit: (p, r) => ((i) => p.slice(0, i) + p.slice(i + 1))(Math.floor(r() * p.length)) },
  { name: "a stray character", hit: (p, r) => ((i) => p.slice(0, i) + "%" + p.slice(i))(Math.floor(r() * p.length)) },
  { name: "empty", hit: () => "" },
];

/** Damage to what a long link carries, as an old, newer or hand-made link has it. */
const JSON_DAMAGE: { name: string; hit: (j: Record<string, unknown>, r: () => number) => void }[] = [
  { name: "a newer version", hit: (j) => (j.v = 999) },
  { name: "numbers as text", hit: (j, r) => leaves(j, r, (v) => (typeof v === "number" ? String(v) : v)) },
  { name: "numbers out of range", hit: (j, r) => leaves(j, r, (v) => (typeof v === "number" ? (r() < 0.5 ? -v - 1 : 1e308) : v)) },
  { name: "values gone (null)", hit: (j, r) => leaves(j, r, () => null) },
  { name: "lists emptied", hit: (j) => walk(j, (o) => Object.keys(o).forEach((k) => Array.isArray(o[k]) && (o[k] = []))) },
  { name: "objects made lists", hit: (j, r) => walk(j, (o) => Object.keys(o).forEach((k) => o[k] && typeof o[k] === "object" && !Array.isArray(o[k]) && r() < 0.3 && (o[k] = [o[k]]))) },
];

type Obj = Record<string, unknown>;
function walk(o: unknown, f: (o: Obj) => void): void {
  if (!o || typeof o !== "object") return;
  if (!Array.isArray(o)) f(o as Obj);
  for (const v of Object.values(o as Obj)) walk(v, f);
}
/** Changes about a third of the leaves. */
function leaves(j: Obj, r: () => number, f: (v: unknown) => unknown) {
  walk(j, (o) => {
    for (const k of Object.keys(o)) if (o[k] === null || typeof o[k] !== "object") if (r() < 0.33) o[k] = f(o[k]);
  });
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const unb64 = (s: string) => Buffer.from(s, "base64url").toString("utf8");

/** Rule 45 over the cases' links (short and long), each damaged every way. */
export async function linkFaults(states: AppState[], seed = 45): Promise<FaultBroken> {
  const out: FaultBroken = [];
  const r = rng(seed);
  for (const [i, s] of states.entries()) {
    const long = encodeState(s);
    const short = await encodeStateShort(s);
    const tries: [string, string][] = [];
    for (const [form, link] of [
      ["short", short],
      ["long", long],
    ] as const) {
      const [prefix, payload] = [link.slice(0, 2), link.slice(2)];
      for (const d of BYTE_DAMAGE) tries.push([`${form} link ${d.name}`, `#${prefix}${d.hit(payload, r)}`]);
      tries.push([`${form} link with the other form's prefix`, `#${prefix === "z=" ? "s=" : "z="}${payload}`]);
    }
    for (const d of JSON_DAMAGE) {
      const j = JSON.parse(unb64(long.slice(2))) as Obj;
      d.hit(j, r);
      tries.push([`long link, ${d.name}`, `#s=${b64(JSON.stringify(j))}`]);
    }
    for (const [name, hash] of tries) {
      const id = `project ${i}, ${name}`;
      let got: AppState | null;
      try {
        got = await decodeStateAny(hash);
      } catch {
        // App's handler says so (BAD_LINK) on a throw too.
        continue;
      }
      if (!got) {
        if (!hasProjectLink(hash)) out.push([id, "reads as no project, and the app wouldn't say the link is damaged"]);
        continue;
      }
      try {
        const ran = runCase(got);
        for (const [, t] of finite(ran)) out.push([id, `opens with ${t}`]);
      } catch (e) {
        out.push([id, `opens, then throws: ${(e as Error).message.slice(0, 120)}`]);
      }
    }
  }
  return out;
}
