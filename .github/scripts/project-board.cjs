// Keeps the maintainer's project board in step with issue labels and pull requests.
// Run by .github/workflows/project-board.yml through actions/github-script.
//
// The board is a kanban of the lanes. Columns (the older name is used while the board
// still has it): Decide (Awaiting approval), Yours, To build (Todo), Building (In progress),
// Merging (In review), Ideas, Parked, Done. The board's own workflows put new items in
// Inbox and closed or merged ones in Done; this script moves everything in between:
//   - a lane label on an open issue moves it: "lane: decide" → Decide, "lane: yours" → Yours
//     (Decide until the board has a Yours column), "lane: build" → To build (Building with
//     "status: in progress"), "lane: idea" → Ideas, "parked" → Parked. Ideas and Parked are
//     skipped with a warning while the board has no such column;
//   - the older "status: …" labels still move an issue (one status label at a time);
//   - a pull request that is a draft or labelled "wip" is Building, one labelled
//     "lane: decide" is Decide, any other open one is Merging; the issues its description
//     closes ("Closes #12", "Fixes #12", "Resolves #12") follow it to Building or Merging
//     unless their own lane says they wait (decide, yours, idea, parked);
//   - run by hand (workflow_dispatch), it places every open issue with a lane or status
//     label and every open pull request.

/** Column keys → the names a board may use for them, first match wins. */
const COLUMNS = {
  decide: ["Decide", "Awaiting approval"],
  yours: ["Yours", "Decide", "Awaiting approval"],
  build: ["To build", "Todo"],
  building: ["Building", "In progress"],
  merging: ["Merging", "In review"],
  ideas: ["Ideas"],
  parked: ["Parked"],
};
/** Columns a board may go without: their items stay where they are. */
const OPTIONAL = ["ideas", "parked"];

const LANE_LABELS = {
  "lane: decide": "decide",
  "lane: yours": "yours",
  "lane: build": "build",
  "lane: idea": "ideas",
  parked: "parked",
};

const STATUS_LABELS = {
  "status: todo": "Todo",
  "status: awaiting approval": "Awaiting approval",
  "status: in progress": "In progress",
};
const STATUS_KEYS = { "status: todo": "build", "status: awaiting approval": "decide", "status: in progress": "building" };

/** Lanes whose issues wait for something other than a pull request. */
const WAITING = ["decide", "yours", "ideas", "parked"];

const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)\b/gi;

/** Issue numbers a pull request description closes, in order, without repeats. */
function closedIssues(body) {
  const out = [];
  for (const m of (body || "").matchAll(CLOSING)) {
    const n = Number(m[1]);
    if (!out.includes(n)) out.push(n);
  }
  return out;
}

const names = (labels) => (labels || []).map((l) => (typeof l === "string" ? l : l.name));

/** The column key a pull request belongs in. */
function prKey(pr) {
  const labels = names(pr.labels);
  if (labels.includes("lane: decide")) return "decide";
  return pr.draft || labels.includes("wip") ? "building" : "merging";
}

/** The column a pull request belongs in (by its older name). */
function prStatus(pr) {
  return COLUMNS[prKey(pr)][COLUMNS[prKey(pr)].length - 1];
}

/** The column key an issue's labels put it in, or null when it has no lane or status label. */
function issueKey(labels, justAdded) {
  const all = names(labels);
  const lane = LANE_LABELS[justAdded] ? justAdded : all.find((n) => LANE_LABELS[n]);
  if (lane) {
    const key = LANE_LABELS[lane];
    return key === "build" && all.includes("status: in progress") ? "building" : key;
  }
  const status = STATUS_KEYS[justAdded] ? justAdded : all.find((n) => STATUS_KEYS[n]);
  return status ? STATUS_KEYS[status] : null;
}

const PROJECT_QUERY = `query($owner: String!, $number: Int!) {
  user(login: $owner) {
    projectV2(number: $number) {
      id
      field(name: "Status") { ... on ProjectV2SingleSelectField { id options { id name } } }
    }
  }
}`;

const ADD_ITEM = `mutation($project: ID!, $content: ID!) {
  addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
}`;

const SET_STATUS = `mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
  updateProjectV2ItemFieldValue(input: {
    projectId: $project, itemId: $item, fieldId: $field, value: { singleSelectOptionId: $option }
  }) { projectV2Item { id } }
}`;

const ITEM_STATUS = `query($item: ID!) {
  node(id: $item) {
    ... on ProjectV2Item { fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } }
  }
}`;

async function loadBoard(github, owner, number) {
  const res = await github.graphql(PROJECT_QUERY, { owner, number });
  const project = res.user && res.user.projectV2;
  if (!project) throw new Error(`Project ${number} not found for ${owner} (check PROJECT_TOKEN has the project scope).`);
  if (!project.field || !project.field.options) throw new Error(`Project ${number} has no single-select Status field.`);
  return { id: project.id, field: project.field.id, options: project.field.options };
}

/** The board's column for a key, or null for a column the board may go without. */
function columnFor(board, key) {
  const wanted = COLUMNS[key] || [key];
  for (const name of wanted) {
    const opt = board.options.find((o) => o.name.toLowerCase() === name.toLowerCase());
    if (opt) return opt;
  }
  if (OPTIONAL.includes(key)) return null;
  const name = wanted[wanted.length - 1];
  throw new Error(`Status "${name}" isn't a column on the board (has: ${board.options.map((o) => o.name).join(", ")}).`);
}

/**
 * Puts an issue or pull request (by node id) in a column. The board's "item added"
 * workflow can land a moment after the item is added and reset it to Inbox, so the
 * status is read back once and set again if it changed.
 */
async function setStatus(github, board, contentId, key, wait) {
  const column = columnFor(board, key);
  if (!column) return null;
  const added = await github.graphql(ADD_ITEM, { project: board.id, content: contentId });
  const item = added.addProjectV2ItemById.item.id;
  const vars = { project: board.id, item, field: board.field, option: column.id };
  await github.graphql(SET_STATUS, vars);
  await wait(5000);
  const now = await github.graphql(ITEM_STATUS, { item });
  const value = now.node && now.node.fieldValueByName;
  if (!value || value.name !== column.name) await github.graphql(SET_STATUS, vars);
  return column.name;
}

/** Removes every status label but `keep` from an issue. */
async function dropStatusLabels(github, repo, issue, keep) {
  for (const label of issue.labels || []) {
    const name = typeof label === "string" ? label : label.name;
    if (name !== keep && STATUS_LABELS[name]) {
      await github.rest.issues.removeLabel({ ...repo, issue_number: issue.number, name });
    }
  }
}

/** The column an issue's labels put it in, or null when it has no status label. */
function labelStatus(labels) {
  for (const label of labels || []) {
    const name = typeof label === "string" ? label : label.name;
    if (STATUS_LABELS[name]) return STATUS_LABELS[name];
  }
  return null;
}

/** Moves the open issues a pull request closes to its column, unless their own lane says they wait. */
async function moveClosed({ github, core, repo, board, pr, key, wait }) {
  if (key === "decide") key = "merging";
  for (const n of closedIssues(pr.body)) {
    let issue;
    try {
      issue = (await github.rest.issues.get({ ...repo, issue_number: n })).data;
    } catch {
      core.warning(`#${n} isn't an issue in this repo; skipped.`);
      continue;
    }
    if (issue.pull_request || issue.state !== "open") continue;
    if (WAITING.includes(issueKey(issue.labels))) continue;
    await dropStatusLabels(github, repo, issue, null);
    const column = await setStatus(github, board, issue.node_id, key, wait);
    core.info(`#${n} → ${column} (closed by PR #${pr.number})`);
  }
}

/**
 * Puts every open issue with a lane or status label and every open pull request in its column
 * (run by hand: after a bulk import, or to add items that predate the board). Issues first,
 * then pull requests, so the issues a pull request closes end up with it.
 */
async function syncAll({ github, context, core, projectNumber }) {
  const repo = context.repo;
  const board = await loadBoard(github, repo.owner, projectNumber);
  const items = await github.paginate(github.rest.issues.listForRepo, { ...repo, state: "open", per_page: 100 });
  const noWait = async () => {};
  let moved = 0;
  const skipped = new Set();
  for (const it of items) {
    if (it.pull_request) continue;
    const key = issueKey(it.labels);
    if (!key) continue;
    if (await setStatus(github, board, it.node_id, key, noWait)) moved++;
    else skipped.add(COLUMNS[key][0]);
  }
  for (const it of items) {
    if (!it.pull_request) continue;
    const pr = (await github.rest.pulls.get({ ...repo, pull_number: it.number })).data;
    const key = prKey({ ...pr, labels: pr.labels || it.labels });
    await setStatus(github, board, it.node_id, key, noWait);
    moved++;
    await moveClosed({ github, core, repo, board, pr, key, wait: noWait });
  }
  for (const name of skipped) core.warning(`The board has no "${name}" column: its items were left where they are.`);
  core.info(`${moved} of ${items.length} open items placed.`);
}

async function run({ github, context, core, projectNumber, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const repo = context.repo;
  const owner = context.repo.owner;
  const p = context.payload;

  if (context.eventName === "workflow_dispatch") {
    await syncAll({ github, context, core, projectNumber });
    return;
  }

  if (context.eventName === "issues") {
    const name = p.label && p.label.name;
    if ((!LANE_LABELS[name] && !STATUS_KEYS[name]) || p.issue.state !== "open") return;
    if (STATUS_KEYS[name]) await dropStatusLabels(github, repo, p.issue, name);
    const key = issueKey(p.issue.labels, name);
    const board = await loadBoard(github, owner, projectNumber);
    const column = await setStatus(github, board, p.issue.node_id, key, wait);
    if (column) core.info(`#${p.issue.number} → ${column}`);
    else core.warning(`#${p.issue.number}: the board has no "${COLUMNS[key][0]}" column; left where it is.`);
    return;
  }

  if (context.eventName === "pull_request") {
    const pr = p.pull_request;
    if (pr.state !== "open") return;
    if (p.action === "edited" && !(p.changes && p.changes.body)) return;
    if ((p.action === "labeled" || p.action === "unlabeled") && !["wip", "lane: decide"].includes(p.label && p.label.name)) return;
    const key = prKey(pr);
    const board = await loadBoard(github, owner, projectNumber);
    const column = await setStatus(github, board, pr.node_id, key, wait);
    core.info(`PR #${pr.number} → ${column}`);
    await moveClosed({ github, core, repo, board, pr, key, wait });
  }
}

module.exports = { run, closedIssues, prStatus, prKey, issueKey, labelStatus, STATUS_LABELS, LANE_LABELS, COLUMNS };
