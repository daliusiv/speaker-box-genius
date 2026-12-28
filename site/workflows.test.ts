import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "../packages/db-tools/src/load.ts";

/**
 * The dev repo's Cloudflare preview must be built exactly like the public GitHub Pages site, so
 * what's tested in the preview is what goes live. Compare the build steps of the two workflows:
 * everything from checkout to `pnpm build:site`.
 */
function buildSteps(file: string): string {
  const s = readFileSync(join(REPO_ROOT, ".github", "workflows", file), "utf8");
  const start = s.indexOf("      - uses: actions/checkout@");
  const endMark = "        run: pnpm build:site\n";
  const end = s.indexOf(endMark);
  assert.ok(start > 0 && end > start, `${file}: build steps found`);
  return s.slice(start, end + endMark.length);
}

test("preview.yml builds the site with the same steps as deploy-pages.yml", () => {
  assert.equal(buildSteps("preview.yml"), buildSteps("deploy-pages.yml"));
});

test("third-party actions are pinned to a full commit SHA with its version in a comment", () => {
  const dir = join(REPO_ROOT, ".github", "workflows");
  const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.length > 10, "workflows found");
  let thirdParty = 0;
  for (const file of files) {
    for (const [i, line] of readFileSync(join(dir, file), "utf8").split("\n").entries()) {
      const m = line.match(/^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/);
      if (!m) continue;
      const [, ref, rest] = m as unknown as [string, string, string];
      const where = `${file}:${i + 1} ${ref}`;
      // GitHub's own actions stay on major tags; local actions have no ref.
      if (ref.startsWith("actions/") || ref.startsWith("./")) {
        if (ref.startsWith("actions/")) assert.match(ref, /@v\d+$/, `${where}: actions/* on a major tag`);
        continue;
      }
      thirdParty++;
      assert.match(ref, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `${where}: pin to a 40-character commit SHA`);
      assert.match(rest, /^\s+# v\d+\.\d+\.\d+\s*$/, `${where}: version in a comment (# vX.Y.Z)`);
    }
  }
  assert.ok(thirdParty > 0, "third-party actions found");
});

test("each deploy workflow runs in one repo only", () => {
  const pages = readFileSync(join(REPO_ROOT, ".github", "workflows", "deploy-pages.yml"), "utf8");
  const preview = readFileSync(join(REPO_ROOT, ".github", "workflows", "preview.yml"), "utf8");
  assert.ok(pages.includes("if: ${{ github.event.repository.private != true }}"));
  assert.match(preview, /\$\{\{ github\.event\.repository\.private == true && /, "preview: private repo only");
  assert.ok(preview.includes("contains(github.event.pull_request.labels.*.name, 'preview')"), "a pull request needs the preview label");
  assert.ok(preview.includes("site/preview.ts packages/web/dist"));
});

test("the preview Worker serves the built site", () => {
  const cfg = readFileSync(join(REPO_ROOT, ".github", "cloudflare", "wrangler.jsonc"), "utf8");
  assert.doesNotMatch(cfg, /"name"|workers\.dev/, "the Worker's name and URL stay out of the (public) code");
  assert.match(cfg, /"directory": "\.\.\/\.\.\/packages\/web\/dist"/);
  const preview = readFileSync(join(REPO_ROOT, ".github", "workflows", "preview.yml"), "utf8");
  assert.equal(preview.split('--config .github/cloudflare/wrangler.jsonc --name "$WORKER"').length - 1, 2, "deploy and versions upload use the config and the repo variable");
  assert.doesNotMatch(preview, /daliusiv|speaker-box-genius-dev/, "no account or Worker names in the workflow");
});

test("the preview's build job holds no secrets and its upload job runs none of the repo's code (#1219)", () => {
  const preview = readFileSync(join(REPO_ROOT, ".github", "workflows", "preview.yml"), "utf8");
  const at = preview.indexOf("\n  upload:\n");
  assert.ok(at > 0, "an upload job of its own");
  const build = preview.slice(0, at), upload = preview.slice(at);
  assert.doesNotMatch(build, /secrets\./, "no secret in the build job");
  assert.match(upload, /secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(upload, /needs: build/);
  assert.doesNotMatch(upload, /pnpm|node --|RUNNER_TOOL_CACHE/, "the upload job installs and runs nothing of the repo's");
  assert.match(upload, /runs-on: ubuntu-latest/, "the token stays off the shared self-hosted disks");
  // On a pull request the preview's own install keeps to a store of its own (ci.yml's and ui-visual.yml's still share the runner's).
  assert.match(build, /pull_request" \]; then\n\s+echo "npm_config_store_dir=\$RUNNER_TEMP\/pnpm-store"/);
});

/** The shell script of a named step (`run: |`), without its indent. */
function scriptOf(file: string, step: string): string {
  const s = readFileSync(join(REPO_ROOT, ".github", "workflows", file), "utf8");
  const at = s.indexOf(`      - name: ${step}\n`);
  assert.ok(at > 0, `${file}: step "${step}"`);
  const body = s.slice(s.indexOf("        run: |\n", at) + "        run: |\n".length).split("\n");
  const end = body.findIndex((l) => l !== "" && !l.startsWith("          "));
  return body.slice(0, end < 0 ? undefined : end).map((l) => l.slice(10)).join("\n");
}

test("a failed preview upload fails its job (#1219)", () => {
  const run = scriptOf("preview.yml", "Upload to Cloudflare");
  assert.ok(run.includes("| tee"), "the output is kept for the links");
  assert.ok(run.indexOf("set -o pipefail") >= 0 && run.indexOf("set -o pipefail") < run.indexOf("npx"), "pipefail before the upload");
});

test("the preview's upload job unpacks files and folders only, no links (#1219)", () => {
  const run = scriptOf("preview.yml", "Unpack the built site");
  const dir = mkdtempSync(join(tmpdir(), "sbg-unpack-"));
  try {
    const unpack = (link: "none" | "symlink") => {
      const src = join(dir, `src-${link}`), work = join(dir, `work-${link}`), temp = join(dir, `temp-${link}`);
      for (const d of [join(src, "dist", "app"), join(work, "packages", "web"), temp]) mkdirSync(d, { recursive: true });
      writeFileSync(join(src, "dist", "app", "index.html"), "ok");
      if (link === "symlink") symlinkSync("/etc/hostname", join(src, "dist", "host.txt"));
      assert.equal(spawnSync("tar", ["-czf", join(temp, "site.tgz"), "-C", src, "dist"]).status, 0, "packed");
      const r = spawnSync("bash", ["-e", "-c", run], { cwd: work, env: { ...process.env, RUNNER_TEMP: temp }, encoding: "utf8" });
      return { status: r.status, out: r.stdout, page: existsSync(join(work, "packages", "web", "dist", "app", "index.html")) };
    };
    assert.deepEqual(unpack("none"), { status: 0, out: "", page: true });
    const bad = unpack("symlink");
    assert.equal(bad.status, 1);
    assert.match(bad.out, /::error::The built site holds 1 links/);
    assert.equal(bad.page, false, "nothing unpacked");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the preview deletes its packed site after the upload, failed or not", () => {
  const preview = readFileSync(join(REPO_ROOT, ".github", "workflows", "preview.yml"), "utf8");
  const upload = preview.slice(preview.indexOf("\n  upload:\n"));
  assert.match(upload, /permissions:\n\s+contents: read\n\s+actions: write/);
  assert.doesNotMatch(preview.slice(0, preview.indexOf("\n  upload:\n")), /actions: write/, "the build job can't delete anything");
  assert.match(upload, /- name: Delete the packed site\n\s+if: \$\{\{ always\(\) \}\}/);
  const run = scriptOf("preview.yml", "Delete the packed site");
  const dir = mkdtempSync(join(tmpdir(), "sbg-artifact-"));
  try {
    // A stand-in for gh: lists two files for this run and logs what it is asked to delete.
    writeFileSync(join(dir, "gh"), `#!/bin/bash
if [ "$2" = "-X" ]; then echo "$3 $4" >> "$LOG"; [ "$MODE" != nodelete ]; exit; fi
[ "$MODE" = nolist ] && exit 1
[ "$2" = "repos/o/r/actions/runs/7/artifacts?name=site" ] && printf '11\\n12\\n'
`, { mode: 0o755 });
    const go = (mode: string) => {
      const log = join(dir, `log-${mode}`);
      writeFileSync(log, "");
      const r = spawnSync("bash", ["-e", "-c", run], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, LOG: log, MODE: mode, GITHUB_REPOSITORY: "o/r", GITHUB_RUN_ID: "7" }, encoding: "utf8" });
      return { status: r.status, warned: r.stdout.includes("::warning::"), deleted: readFileSync(log, "utf8") };
    };
    const both = "DELETE repos/o/r/actions/artifacts/11\nDELETE repos/o/r/actions/artifacts/12\n";
    assert.deepEqual(go("ok"), { status: 0, warned: false, deleted: both });
    assert.deepEqual(go("nodelete"), { status: 0, warned: true, deleted: both }, "a refused delete only warns");
    assert.deepEqual(go("nolist"), { status: 0, warned: true, deleted: "" }, "a failed list only warns");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the public sync runs only in the private repo and names no repos or accounts", () => {
  const sync = readFileSync(join(REPO_ROOT, ".github", "workflows", "sync-public.yml"), "utf8");
  assert.ok(sync.includes("if: ${{ github.event.repository.private == true }}"));
  assert.ok(sync.includes("bash scripts/sync-public.sh"));
  assert.ok(sync.includes("${{ vars.PUBLIC_REPO }}"), "public repo comes from a variable");
  assert.doesNotMatch(sync, /daliusiv|speaker-box-genius|workers\.dev/);
  const script = readFileSync(join(REPO_ROOT, "scripts", "sync-public.sh"), "utf8");
  assert.doesNotMatch(script, /daliusiv|speaker-box-genius-dev|workers\.dev/);
});

test("the submit Worker deploys from the private repo only and keeps names and secrets out of the code", () => {
  const wf = readFileSync(join(REPO_ROOT, ".github", "workflows", "submit-worker.yml"), "utf8");
  assert.ok(wf.includes("if: ${{ github.event.repository.private == true }}"));
  assert.ok(wf.includes('--config .github/cloudflare/submit-worker.jsonc --name "$WORKER"'));
  assert.ok(wf.includes("${{ vars.CF_SUBMIT_WORKER_NAME }}"));
  assert.doesNotMatch(wf, /daliusiv|speaker-box-genius|workers\.dev/);
  const cfg = readFileSync(join(REPO_ROOT, ".github", "cloudflare", "submit-worker.jsonc"), "utf8");
  assert.doesNotMatch(cfg, /"name"\s*:\s*"(?!PER_IP)/, "no Worker name in the config");
  assert.doesNotMatch(cfg, /GH_APP_PRIVATE_KEY"\s*:|TURNSTILE_SECRET"\s*:|TARGET_REPO"\s*:|daliusiv|workers\.dev/, "secrets and the repo stay in the dashboard");
  assert.match(cfg, /"workers_dev": false/);
  assert.match(cfg, /"keep_vars": true/, "a deploy must not wipe DRY_RUN / TARGET_REPO / EXTRA_ORIGINS set in the dashboard");
  assert.match(cfg, /"observability": \{ "enabled": false \}/);
  assert.match(cfg, /"period": (10|60)/, "the rate limit binding only takes 10 or 60 s");
});

test("the submit Worker is uploaded from a GitHub-hosted machine, after its tests (#1219)", () => {
  const wf = readFileSync(join(REPO_ROOT, ".github", "workflows", "submit-worker.yml"), "utf8");
  const at = wf.indexOf("\n  deploy:\n");
  assert.ok(at > 0, "a deploy job of its own");
  const tests = wf.slice(0, at), deploy = wf.slice(at);
  assert.doesNotMatch(tests, /secrets\./, "no secret in the test job");
  assert.match(deploy, /needs: test\n\s+runs-on: ubuntu-latest/, "the token stays off the shared self-hosted disks");
  assert.match(deploy, /secrets\.CLOUDFLARE_API_TOKEN/);
  assert.doesNotMatch(deploy, /pnpm|node --|RUNNER_TOOL_CACHE/, "the deploy job installs and runs nothing of the repo's");
});

test("data-only changes from public merge themselves; anything else waits for a person", () => {
  const wf = readFileSync(join(REPO_ROOT, ".github", "workflows", "merge-public-data.yml"), "utf8");
  assert.ok(wf.includes("github.event.repository.private == true"), "dev repo only");
  assert.ok(wf.includes("github.event.workflow_run.head_branch == 'sync/from-public'"), "only the sync's branch");
  assert.ok(wf.includes(`grep -Ev '^(drivers|passive-radiators)/'`), "data-only rule");
  const limits = wf.indexOf('scripts/public-data.ts "$number" "$sha"');
  assert.ok(limits > 0 && limits < wf.indexOf("-X PUT"), "deleted files and moved T/S values are looked for before merging");
  assert.match(wf, /checkout@v7\n\s+with:\n\s+ref: main\n/, "main's own copy of the check");
  assert.ok(wf.includes("-f sha=\"$sha\""), "merges the head that was checked, nothing newer");
  assert.match(wf, /\^check\|completed\|success\$/, "CI must have passed");
  assert.doesNotMatch(wf, /daliusiv|speaker-box-genius|workers\.dev/);
  // The PR it merges is the one sync-public.yml opens.
  const sync = readFileSync(join(REPO_ROOT, ".github", "workflows", "sync-public.yml"), "utf8");
  assert.ok(sync.includes("INCOMING_BRANCH: sync/from-public"));
});

test("no output from the public data check never reads as safe (#1857)", () => {
  const s = readFileSync(join(REPO_ROOT, ".github", "workflows", "merge-public-data.yml"), "utf8");
  const guard = s.indexOf('if [ "$(tail -n 1 <<< "$odd")" != ok ]; then');
  assert.ok(guard > s.indexOf("scripts/public-data.ts \"$number\"") && guard < s.indexOf("gh api -X PUT"));
  assert.match(readFileSync(join(REPO_ROOT, "scripts", "public-data.ts"), "utf8"), /console\.log\("ok"\);\n\}\n$/);
});

test("the Search Console report runs in the private repo only, read-only, with the key in a secret", () => {
  const wf = readFileSync(join(REPO_ROOT, ".github", "workflows", "search-console.yml"), "utf8");
  assert.ok(wf.includes("if: ${{ github.event.repository.private == true }}"), "dev repo only");
  assert.ok(wf.includes("${{ secrets.GSC_SERVICE_ACCOUNT }}"));
  assert.match(wf, /permissions:\n  contents: read\n  issues: write\n/);
  assert.doesNotMatch(wf, /daliusiv|speaker-box-genius-dev|workers\.dev/);
  const script = readFileSync(join(REPO_ROOT, "scripts", "search-console.ts"), "utf8");
  assert.ok(script.includes("auth/webmasters.readonly"), "read-only scope");
});

test("the app matrix nightly and the datasheet curves run in the private repo only", () => {
  for (const file of ["app-matrix-nightly.yml", "datasheet-curves.yml"]) {
    const wf = readFileSync(join(REPO_ROOT, ".github", "workflows", file), "utf8");
    assert.match(wf, /^jobs:\n  \w+:\n(    #.*\n)*    if: \$\{\{ github\.event\.repository\.private == true \}\}\n/m, `${file}: dev repo only`);
  }
});

test("the scheduled brand importers run in the private repo only", () => {
  const dir = join(REPO_ROOT, ".github", "workflows");
  const scheduled = readdirSync(dir).filter((f) => f.endsWith("-import.yml") && /^ {2}schedule:/m.test(readFileSync(join(dir, f), "utf8")));
  assert.equal(scheduled.length, 6);
  for (const f of scheduled) assert.match(readFileSync(join(dir, f), "utf8"), /^ {4}if: \$\{\{ github\.event\.repository\.private == true \}\}$/m, f);
});

/** The script of a workflow's step, as the runner gets it. */
function stepScript(file: string, step: string): string {
  const s = readFileSync(join(REPO_ROOT, ".github", "workflows", file), "utf8");
  const from = s.indexOf(`      - name: ${step}\n`);
  assert.ok(from > 0, `${file}: ${step}`);
  const lines = s.slice(s.indexOf("        run: |\n", from) + "        run: |\n".length).split("\n");
  const end = lines.findIndex((l) => l !== "" && !l.startsWith("          "));
  return lines.slice(0, end < 0 ? undefined : end).map((l) => l.slice(10)).join("\n");
}

test("the app matrix nightly takes whole numbers only (#1857)", () => {
  const script = stepScript("app-matrix-nightly.yml", "Check the inputs");
  const code = (SAMPLE: string, SEEDS: string) => spawnSync("bash", ["-e", "-c", script], { env: { ...process.env, SAMPLE, SEEDS } }).status;
  assert.equal(code("2000", "6"), 0);
  for (const bad of ["", "6x", "-1", "a[$(id)]"]) assert.deepEqual([code("2000", bad), code(bad, "6")], [1, 1], bad);
});

test("fetch-pages: two addresses with the same last part are both kept (#1857)", () => {
  const dir = mkdtempSync(join(tmpdir(), "fetch-pages-"));
  try {
    mkdirSync(join(dir, "bin"));
    // curl's stand-in writes the address into the -o file.
    writeFileSync(join(dir, "bin", "curl"), '#!/bin/bash\nwhile [ "$1" != -o ]; do shift; done\nprintf %s "$4" > "$2"\n', { mode: 0o755 });
    writeFileSync(join(dir, "bin", "sleep"), "#!/bin/sh\n", { mode: 0o755 });
    writeFileSync(join(dir, "fetch-urls.txt"), "https://a.example/1/index.html\nhttps://a.example/2/index.html\n");
    const r = spawnSync("bash", ["-e", "-c", stepScript("fetch-pages.yml", "Pages")], { cwd: dir, env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}` } });
    assert.equal(r.status, 0, String(r.stderr));
    const read = (f: string) => readFileSync(join(dir, "pages", "raw", f), "utf8");
    assert.deepEqual([read("index.html"), read("2-index.html")], ["https://a.example/1/index.html", "https://a.example/2/index.html"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("uptime alerts run in the private repo only and pass the payload through env, never inline", () => {
  const wf = readFileSync(join(REPO_ROOT, ".github", "workflows", "uptime.yml"), "utf8");
  assert.ok(wf.includes("if: ${{ github.event.repository.private == true }}"), "dev repo only");
  assert.match(wf, /repository_dispatch:\n    types: \[uptime\]/);
  assert.match(wf, /permissions:\n  issues: write\n/);
  const run = wf.slice(wf.indexOf("        run: |"));
  assert.doesNotMatch(run, /\$\{\{/, "no ${{ }} inside the script (payload is untrusted)");
  assert.doesNotMatch(wf, /daliusiv|speaker-box-genius-dev|workers\.dev/);
});

/**
 * Security: values a pull request or issue author controls (branch name, titles, bodies) must reach
 * a `run:` script through `env:`, never pasted into it with `${{ }}`, where a crafted branch name
 * would run as a command. And installs follow the lockfile, so a PR can't pull in other packages.
 */
test("workflows never paste PR-controlled values into scripts, and installs are frozen", () => {
  const dir = join(REPO_ROOT, ".github", "workflows");
  const UNTRUSTED = /\$\{\{\s*github\.(head_ref|event\.(pull_request|issue|comment|review|head_commit|commits|workflow_run)\.[\w.]*(title|body|ref|label|name|message|login|branch|full_name))/;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".yml"))) {
    const lines = readFileSync(join(dir, file), "utf8").split("\n");
    let runIndent = -1;
    lines.forEach((line, i) => {
      const indent = line.search(/\S/);
      if (runIndent >= 0 && line.trim() !== "" && indent <= runIndent) runIndent = -1;
      const run = /^(\s*)(- )?run: ?(.*)$/.exec(line);
      if (run) {
        if (UNTRUSTED.test(run[3]!)) assert.fail(`${file}:${i + 1}: PR-controlled value in a run script`);
        if (run[3] === "|" || run[3] === ">") runIndent = run[1]!.length + (run[2] ? 2 : 0);
        return;
      }
      if (runIndent >= 0 && UNTRUSTED.test(line)) assert.fail(`${file}:${i + 1}: PR-controlled value in a run script`);
      assert.ok(!/pnpm install[^\n]*--no-frozen-lockfile/.test(line), `${file}:${i + 1}: install must follow the lockfile`);
    });
  }
});

/** #1394: CI posts `pnpm proof`'s table on bug-fix PRs, after `check`, and never fails CI with it. */
test("ci.yml: the proof job runs after check on [bug] / [build] / [follow-up] PRs and never fails CI (#1394)", () => {
  const ci = readFileSync(join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8");
  // From `proof:` to the next job key (or top-level key), not to the end of the file (#1558 nit 2).
  const rest = ci.slice(ci.indexOf("\n  proof:\n") + 1);
  const next = rest.slice(1).search(/\n(?:  )?[\w-]+:/);
  const job = next < 0 ? rest : rest.slice(0, next + 1);
  assert.ok(job.length > 20, "proof job found");
  assert.match(job, /\n    needs: check\n/);
  for (const t of ["[bug]", "[build]", "[follow-up]"]) assert.ok(job.includes(`startsWith(github.event.pull_request.title, '${t}')`), t);
  assert.match(job, /github\.event\.repository\.private/, "dev repo only");
  assert.match(job, /!contains\(github\.event\.pull_request\.labels\.\*\.name, 'wip'\)/, "not while wip");
  assert.match(job, /\n    continue-on-error: true\n/, "the whole job, not only its last step");
  assert.match(job, /pnpm --silent proof --base HEAD\^1 --head HEAD/);
  assert.match(job, /<!-- pnpm-proof -->/, "one comment, found again by its marker");
  assert.match(job, /pull-requests: write/);
});
