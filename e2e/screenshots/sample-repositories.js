// The sample repositories the screenshots of the UI show, as docs/design/after/README.md
// describes them. Every run makes them again from nothing, the same each time: the same commits,
// authors and dates, so that two sets of screenshots compare side by side.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { installBlockingPostCheckout, installHoldingPostCheckout } from "../post-checkout.js";
import { sandboxGitEnvironment } from "../sandbox-git.js";

/** The people who commit in the samples. The screenshots are taken as Laura, so hers are the user's own commits. */
const LAURA = { name: "Laura Puig", email: "laura@example.com" };
const MARC = { name: "Marc Soler", email: "marc@example.com" };
const ANNA = { name: "Anna Vidal", email: "anna@example.com" };

/** The marker that makes the next read of `api` raise a password prompt: see {@link installPasswordPrompt}. */
export const ASK_FOR_PASSWORD = "ask-for-password";

/** The marker in the sandbox that holds every checkout in acme-docs while it exists: see {@link createAcmeDocs}. */
export const HOLD_CHECKOUT = "hold-checkout";

/** The marker in the sandbox that holds every checkout in acme-wsl while it exists: see {@link createWslDocs}. */
export const HOLD_WSL_CHECKOUT = "hold-wsl-checkout";

/** Where acme-wsl is inside the default WSL distribution. The same on every run, so that its path shows the same in a screenshot. */
const WSL_SAMPLES_FOLDER = "/tmp/gikli-screenshots";

/** The text of the password prompt {@link ASK_FOR_PASSWORD} raises. */
const PASSWORD_PROMPT = "Password for 'https://laura@git.example.com': ";

/**
 * Creates the sample repositories in `demo`, removing whatever it held:
 *
 * - `projects/acme-web`: branches, a merge, tags, a remote one commit ahead and two behind, a stash,
 *   and local changes of every kind;
 * - `projects/conflict-demo`: a branch whose merge and rebase stop on a conflict;
 * - `workspace`: a Project of three Repositories, with no name or email to commit with;
 * - `projects/acme-docs`: a blocked checkout of a branch with a twin, whose checkouts wait while
 *   {@link HOLD_CHECKOUT} is in `sandbox`;
 * - `projects/long-history`: a branch forked far down a long history, and a remote to fetch it from
 *   shallow;
 * - `projects/acme-shop`: what makes gikli answer with a button: a merged branch with its remote one,
 *   a stash that conflicts with the commit after it, and an untracked file another branch holds;
 * - `projects/acme-catalog`: files with every status at once, among them moved ones and long paths, in the local changes, in a
 *   commit, in a stash and in a push;
 * - `projects/acme-platform`: a branch of 240 commits whose rebase stops half way, with long names and a long path;
 * - `projects/acme-releases`: merges of every kind the graph of the Log draws: HEAD on one, one of three parents, and two on
 *   neighbouring lanes, some of branches deleted since and some of branches kept;
 * - `projects/new-app`: a Repository just made, with no commits, no remote and no files;
 * - `projects/acme-orders`: stashes enough to scroll their list, one of many files and one of a long message and long paths;
 * - `remote.git`: the remote of acme-web, which is also the one to clone;
 * - `sandbox`: what the app needs around them, as its global git configuration.
 *
 * The git configuration is the developer's in nothing: the app runs with `gitconfig` as its global
 * one, which turns no hook on until a marker in `sandbox` asks for it.
 */
export function createSampleRepositories(demo) {
  fs.rmSync(demo, { recursive: true, force: true });
  fs.mkdirSync(demo, { recursive: true });
  // The native realpath, as the app canonicalizes the folders it opens.
  const root = fs.realpathSync.native(demo);
  const sandbox = path.join(root, "sandbox");
  fs.mkdirSync(sandbox);
  const gitconfig = path.join(sandbox, ".gitconfig");
  fs.writeFileSync(gitconfig, "[init]\n\tdefaultBranch = main\n");

  const remote = path.join(root, "remote.git");
  const samples = {
    demo: root,
    sandbox,
    gitconfig,
    remote,
    acmeWeb: createAcmeWeb(path.join(root, "projects", "acme-web"), remote, gitconfig, sandbox),
    conflictDemo: createConflictDemo(path.join(root, "projects", "conflict-demo"), gitconfig),
    workspace: createWorkspace(path.join(root, "workspace"), gitconfig),
    acmeDocs: createAcmeDocs(path.join(root, "projects", "acme-docs"), gitconfig, sandbox),
    longHistory: createLongHistory(path.join(root, "projects", "long-history"), path.join(root, "long-history.git"), gitconfig),
    acmeShop: createAcmeShop(path.join(root, "projects", "acme-shop"), path.join(root, "acme-shop.git"), gitconfig),
    acmeCatalog: createAcmeCatalog(path.join(root, "projects", "acme-catalog"), path.join(root, "acme-catalog.git"), gitconfig),
    acmePlatform: createAcmePlatform(path.join(root, "projects", "acme-platform"), gitconfig),
    acmeReleases: createAcmeReleases(path.join(root, "projects", "acme-releases"), gitconfig),
    newApp: repository(path.join(root, "projects", "new-app"), gitconfig).folder,
    acmeOrders: createAcmeOrders(path.join(root, "projects", "acme-orders"), gitconfig),
    wideNames: createWideNames(path.join(root, "projects", WIDE_PROJECT), gitconfig),
    clones: path.join(root, "clones"),
  };
  installPasswordPrompt(sandbox, path.join(samples.workspace, "api"), gitconfig);
  installBlockingPostCheckout(sandbox, gitconfig);
  return samples;
}

/** Runs git in `cwd` with `gitconfig` as its global configuration and `env` on top, and returns what it wrote. */
function git(cwd, gitconfig, args, env = {}) {
  const run = spawnSync("git", args, { cwd, env: { ...sandboxGitEnvironment(gitconfig), ...env } });
  if (run.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${run.stderr}`);
  }
  return String(run.stdout);
}

/** The environment that makes git write `who` as author and committer, at `date` in local time (as 2026-01-09T05:51). */
function signedBy(who, date) {
  return {
    GIT_AUTHOR_NAME: who.name,
    GIT_AUTHOR_EMAIL: who.email,
    GIT_COMMITTER_NAME: who.name,
    GIT_COMMITTER_EMAIL: who.email,
    GIT_AUTHOR_DATE: `${date}:00`,
    GIT_COMMITTER_DATE: `${date}:00`,
  };
}

/** Writes `files`, a map of paths relative to `repository` to their text, making the folders they need. */
function write(repository, files) {
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(repository, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
}

/** A sample repository at `folder`, with helpers to build its history. */
function repository(folder, gitconfig) {
  fs.mkdirSync(folder, { recursive: true });
  const run = (...args) => git(folder, gitconfig, args);
  run("init", "--quiet");
  return {
    folder,
    git: run,
    /** Writes `files`, stages every change and commits it as `who` at `date`. */
    commit(message, who, date, files = {}) {
      write(folder, files);
      run("add", "--all");
      git(folder, gitconfig, ["commit", "--quiet", "--message", message], signedBy(who, date));
    },
    /** Merges `branch` into the current branch with a merge commit, as `who` at `date`. */
    merge(branch, who, date) {
      git(folder, gitconfig, ["merge", "--quiet", "--no-ff", "--message", `Merge branch '${branch}'`, branch], signedBy(who, date));
    },
  };
}

/** Makes the first commit of the sample with none, `samples.newApp`, dated as the others so that its hash is the same on every run. */
export function commitFirstOfNewApp({ newApp, gitconfig }) {
  write(newApp, { "README.md": "# new-app\n" });
  git(newApp, gitconfig, ["add", "README.md"]);
  git(newApp, gitconfig, ["commit", "--quiet", "--message", "Start the app"], signedBy(ANNA, "2026-01-09T10:30"));
}

/** The file of acme-orders whose diff the steps show first. */
export const ORDERS_FILE = "src/api/orders.ts";

/** The message of the stash of acme-orders that holds {@link ORDERS_LOCALES} files. */
export const ORDERS_REWORD = "Reword every message of the orders";

/** How many locale files that stash holds. */
export const ORDERS_LOCALES = 44;

/** A message longer than the three lines the head of a diff gives it. */
export const ORDERS_LONG_MESSAGE =
  "Move the session store out of the gateway and into its own service, with the replication of the two regions still to do and the tests of the failover skipped for now because they need the new cluster, which the platform team sets up next month, so that nothing of this goes out before then and the old store stays in place, with its sessions copied every night until the last of the old clients has signed in again. The runbook of the people on call also has to be written and reviewed in both regions before any of it is switched on for a customer";

/** A branch whose name is longer than the room a row of the Stashes gives it. */
const ORDERS_LONG_BRANCH = "release/2026-01-platform-hardening-with-the-new-gateway";

/** A file whose path is longer than the list of the Stashes is wide. */
const ORDERS_LONG_FILE =
  "services/gateway/src/main/configuration/environments/production/regions/eu-west-and-us-east/replicated-session-stores/failover-between-regions-with-the-new-cluster.ts";

/** A module of `count` functions that read `what`, with `note` in the ones `changed` names. */
function readers(what, count, note = "", changed = []) {
  const parts = Array.from({ length: count }, (_, index) => {
    const part = index + 1;
    const extra = changed.includes(part) ? note : "";
    return [
      `/** Reads part ${part} of the ${what}, from the cache when it is fresh. */`,
      `export async function read${part}(options: Options): Promise<string> {`,
      `  const answer = await request("/api/${what}/${part}", options);`,
      "  if (!answer.ok) {",
      `    throw new Error("Part ${part} could not be read${extra}");`,
      "  }",
      "  return answer.text();",
      "}",
      "",
    ].join("\n");
  });
  return `import { request, type Options } from "../http/request";\n\n${parts.join("\n")}`;
}

/** The locale files of acme-orders, each with `message`. */
function locales(message) {
  return Object.fromEntries(
    Array.from({ length: ORDERS_LOCALES }, (_, index) => {
      const language = ["ca", "de", "en", "es", "fr"][index % 5];
      return [`src/locales/${language}/messages-${String(index + 1).padStart(2, "0")}.json`, `{\n  "orders": "${message}"\n}\n`];
    }),
  );
}

/**
 * acme-orders: stashes enough to scroll their list, among them one of many files, one of a long message and long paths on a branch
 * with a long name, one with no message, and one that holds a file git did not track.
 */
function createAcmeOrders(folder, gitconfig) {
  const acme = repository(folder, gitconfig);
  const { git: run } = acme;
  run("config", "user.name", LAURA.name);
  run("config", "user.email", LAURA.email);
  acme.commit("Read the orders from the new API", LAURA, "2026-01-02T10:00", {
    [ORDERS_FILE]: readers("orders", 6),
    "src/api/session.ts": readers("session", 3),
    "src/api/refunds.ts": readers("refunds", 6),
    "src/components/order-table.ts": readers("table", 3),
    [ORDERS_LONG_FILE]: readers("failover", 4),
    ...locales("Your orders"),
  });
  run("branch", "feature/refunds");
  run("branch", ORDERS_LONG_BRANCH);

  // Oldest first, so the last one is stash@{0}: each a branch, a message and the files it changes.
  let minute = 0;
  const stash = (branch, message, files) => {
    run("switch", "--quiet", branch);
    write(folder, files);
    minute += 1;
    const date = `2026-01-10T09:${String(minute).padStart(2, "0")}`;
    const args = ["stash", "push", "--quiet", "--include-untracked"];
    git(folder, gitconfig, message === "" ? args : [...args, "--message", message], signedBy(LAURA, date));
  };
  const refunds = (part) => ({ "src/api/refunds.ts": readers("refunds", 6, ", try again", [part]) });
  const orders = (part) => ({ [ORDERS_FILE]: readers("orders", 6, ", try again", [part]) });
  stash("main", "", refunds(2));
  for (const [branch, message] of [
    ["main", "Filters above the table"],
    ["main", "Trace the slow request"],
    ["feature/refunds", "Local changes saved by hand"],
    ["main", "Retry once on a 502"],
    ["main", "Session timeout, half done"],
    ["feature/refunds", "Wording of the empty table"],
    ["main", "Group by customer"],
    ["main", "Orders by date, not by id"],
    ["main", "Keep the filter in the URL"],
    ["feature/refunds", "Totals of a refund"],
    ["main", "Spinner while it reads"],
    ["main", "Smaller gap between rows"],
    ["main", "Debug output, do not commit"],
    ["main", "Page size of the table"],
    ["main", "Sort by the newest"],
    ["main", "Columns of the export"],
  ]) {
    stash(branch, message, orders((minute % 6) + 1));
  }
  stash(ORDERS_LONG_BRANCH, ORDERS_LONG_MESSAGE, {
    [ORDERS_LONG_FILE]: readers("failover", 4, " from the other region", [1, 3]),
    "src/api/session.ts": readers("session", 3, ", sign in again", [2]),
  });
  stash("main", ORDERS_REWORD, { ...locales("Your recent orders"), ...orders(5) });
  stash("main", "Gap between the rows", { "src/components/order-table.ts": readers("table", 3, ", try again", [1]) });
  stash("main", "Cache the orders for a minute", {
    ...orders(1),
    "src/api/cache.ts": "export const cache = new Map<string, string>();\n",
    "src/api/session.ts": readers("session", 3, ", sign in again", [1]),
    "src/components/order-table.ts": readers("table", 3, ", try again", [2]),
  });
  run("switch", "--quiet", "main");
  return folder;
}

function createAcmeWeb(folder, remote, gitconfig, sandbox) {
  const acme = repository(folder, gitconfig);
  const { git: run } = acme;
  run("config", "user.name", LAURA.name);
  run("config", "user.email", LAURA.email);

  acme.commit("Initial commit", LAURA, "2026-01-01T19:54", {
    "README.md": "# acme-web\n\nThe storefront of Acme.\n",
    "package.json": '{\n  "name": "acme-web",\n  "version": "0.1.0",\n  "private": true\n}\n',
    "index.html": ACME_INDEX_HTML,
  });
  acme.commit("Add the header and the cart", LAURA, "2026-01-02T14:14", {
    "src/components/header.ts": HEADER_TS,
    "src/components/cart.ts": CART_TS,
    "src/main.ts": MAIN_TS,
  });
  acme.commit("Format prices with Intl.NumberFormat", MARC, "2026-01-03T05:45", { "src/utils/format.ts": FORMAT_TS });
  acme.commit("Add the base styles", ANNA, "2026-01-03T22:20", { "styles/main.css": MAIN_CSS });
  acme.commit("Add the checkout summary", MARC, "2026-01-04T10:09", { "src/components/checkout.ts": CHECKOUT_TS });
  run("switch", "--quiet", "--create", "feature/checkout");
  acme.commit("Validate the shipping address", MARC, "2026-01-04T23:34", { "src/components/checkout.ts": CHECKOUT_VALIDATED_TS });
  run("switch", "--quiet", "main");
  acme.commit("Add the contributing guide", LAURA, "2026-01-05T11:05", { "docs/CONTRIBUTING.md": CONTRIBUTING_MD });
  acme.merge("feature/checkout", LAURA, "2026-01-05T12:05");
  run("tag", "v0.2.0");

  run("switch", "--quiet", "--create", "feature/dark-mode");
  acme.commit("Follow the system's dark mode", ANNA, "2026-01-06T01:44", { "styles/main.css": MAIN_CSS + DARK_MODE_CSS });
  run("switch", "--quiet", "main");
  run("switch", "--quiet", "--create", "bugfix/header-overflow");
  acme.commit("Keep a long title inside the header", LAURA, "2026-01-06T17:25", { "src/components/header.ts": HEADER_OVERFLOW_TS });
  run("switch", "--quiet", "main");

  acme.commit("Add a debounce helper for the search box", ANNA, "2026-01-07T04:54", { "src/utils/debounce.ts": DEBOUNCE_TS });
  acme.commit("Bump the version to 0.3.0", LAURA, "2026-01-07T22:13", {
    "package.json": '{\n  "name": "acme-web",\n  "version": "0.3.0",\n  "private": true\n}\n',
  });
  run("tag", "v0.3.0");

  // The remote gets main as it is now, and one commit of Marc's on top of it.
  git(path.dirname(remote), gitconfig, ["init", "--quiet", "--bare", remote]);
  run("remote", "add", "origin", remote);
  run("push", "--quiet", "--set-upstream", "origin", "main", "feature/checkout", "feature/dark-mode");
  const elsewhere = path.join(sandbox, "deploy-work");
  git(sandbox, gitconfig, ["clone", "--quiet", remote, elsewhere]);
  write(elsewhere, { "docs/DEPLOY.md": DEPLOY_MD });
  git(elsewhere, gitconfig, ["add", "--all"]);
  git(elsewhere, gitconfig, ["commit", "--quiet", "--message", "Document the deploy"], signedBy(MARC, "2026-01-08T16:06"));
  git(elsewhere, gitconfig, ["push", "--quiet", "origin", "main"]);
  fs.rmSync(elsewhere, { recursive: true, force: true });
  // Without origin/HEAD, which recent git sets on a fetch: the remote branches are the three pushed.
  run("config", "remote.origin.followRemoteHEAD", "never");
  run("fetch", "--quiet", "origin");

  acme.commit("Add the search box", LAURA, "2026-01-08T13:39", { "src/components/search.ts": SEARCH_TS });
  acme.commit("Show the search box under the header", LAURA, "2026-01-09T05:51", { "src/main.ts": MAIN_WITH_SEARCH_TS });

  write(folder, { "styles/main.css": MAIN_CSS.replace("  color: white;\n}\n", "  color: white;\n  border-bottom: 1px solid rgba(0, 0, 0, 0.1);\n}\n"), "docs/NOTES.md": NOTES_MD });
  run("add", "--", "docs/NOTES.md");
  git(folder, gitconfig, ["stash", "push", "--quiet", "--message", "WIP header border"], signedBy(LAURA, "2026-01-09T18:08"));

  // The branch selector lists as recent the branches checked out last.
  for (const branch of ["feature/checkout", "feature/dark-mode", "bugfix/header-overflow", "main"]) {
    run("switch", "--quiet", branch);
  }

  run("rm", "--quiet", "--", "docs/CONTRIBUTING.md");
  write(folder, { ".gitignore": "dist/\nnode_modules/\n" });
  run("add", "--", ".gitignore");
  write(folder, {
    "src/components/cart.ts": CART_LOCAL_TS,
    "styles/main.css": MAIN_CSS.replace("#d9480f", "#1971c2"),
    "src/pages/product.ts": PRODUCT_TS,
    ".env.example": "API_URL=http://localhost:3000\n",
    "dist/main.js": "// Built by the bundler.\n",
    "node_modules/.package-lock.json": "{}\n",
  });
  return folder;
}

/**
 * Makes acme-web and its remote again, as {@link createSampleRepositories} made them: each launch of the screenshots that opens it
 * starts from there, whatever the launches before it did to it.
 */
export function remakeAcmeWeb({ acmeWeb, remote, gitconfig, sandbox }) {
  for (const folder of [acmeWeb, remote]) {
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  createAcmeWeb(acmeWeb, remote, gitconfig, sandbox);
}

function createConflictDemo(folder, gitconfig) {
  const demo = repository(folder, gitconfig);
  demo.git("config", "user.name", LAURA.name);
  demo.git("config", "user.email", LAURA.email);
  demo.commit("Add the configuration", LAURA, "2026-01-10T00:42", {
    "config.yml": "server:\n  port: 8080\n  host: localhost\nlogging:\n  level: info\n",
  });
  demo.git("switch", "--quiet", "--create", "feature/tls");
  demo.commit("Serve over TLS", MARC, "2026-01-10T10:49", {
    "config.yml": "server:\n  port: 8443\n  tls: true\n  host: localhost\nlogging:\n  level: debug\n",
  });
  demo.git("switch", "--quiet", "main");
  demo.commit("Move the server to 9090", LAURA, "2026-01-11T01:04", {
    "config.yml": "server:\n  port: 9090\n  host: localhost\nlogging:\n  level: warn\n",
  });
  return folder;
}

/** The branches of acme-platform, with names of 80 characters: the one with the commits, and the one a rebase takes them onto. */
export const PLATFORM_BRANCH = "feature/PLAT-4821-move-the-session-store-out-of-the-gateway-and-into-its-service";
export const PLATFORM_ONTO = "release/2026-01-platform-hardening-with-the-new-gateway-and-the-session-services";

/** The file of acme-platform whose changes conflict, at a long path. */
export const PLATFORM_FILE = "services/gateway/src/main/configuration/environments/production/session-store.yml";

/**
 * acme-platform: on {@link PLATFORM_BRANCH}, 240 commits after main. Rebased onto {@link PLATFORM_ONTO} it stops at the 87th, with
 * {@link PLATFORM_FILE} and the README in conflict.
 */
function createAcmePlatform(folder, gitconfig) {
  const platform = repository(folder, gitconfig);
  platform.git("config", "user.name", LAURA.name);
  platform.git("config", "user.email", LAURA.email);
  const readme = (store) => `# acme-platform\n\nThe sessions are in ${store}.\n`;
  const settings = (store) => `sessions:\n  store: ${store}\n`;
  platform.commit("Start the platform", LAURA, "2026-01-16T09:00", { "README.md": readme("memory"), [PLATFORM_FILE]: settings("memory") });
  platform.git("switch", "--quiet", "--create", PLATFORM_ONTO);
  platform.commit("Keep the sessions in the database", MARC, "2026-01-16T10:00", {
    "README.md": readme("the database"),
    [PLATFORM_FILE]: settings("database"),
  });
  // All at once: a git for each commit would take most of a minute.
  const commits = [];
  const start = Date.parse("2026-01-17T08:00:00Z") / 1000;
  for (let n = 1; n <= PLATFORM_COMMITS; n += 1) {
    const files = n === PLATFORM_STOP ? { "README.md": readme("their service"), [PLATFORM_FILE]: settings("service") } : { [`docs/steps/${n}.md`]: `# Step ${n}\n` };
    const message = n === PLATFORM_STOP ? "Keep the sessions in their service" : `Write step ${n} of the move`;
    commits.push(`commit refs/heads/${PLATFORM_BRANCH}`, `committer ${ANNA.name} <${ANNA.email}> ${start + n * 600} +0000`, data(message));
    if (n === 1) {
      commits.push("from refs/heads/main");
    }
    for (const [file, text] of Object.entries(files)) {
      commits.push(`M 100644 inline ${file}`, data(text));
    }
  }
  const imported = spawnSync("git", ["fast-import", "--quiet"], {
    cwd: folder,
    env: sandboxGitEnvironment(gitconfig),
    input: `${commits.join("\n")}\n`,
  });
  if (imported.status !== 0) {
    throw new Error(`git fast-import failed in ${folder}: ${imported.stderr}`);
  }
  platform.git("switch", "--quiet", PLATFORM_BRANCH);
  return folder;
}

/** How many commits {@link PLATFORM_BRANCH} has, and the one its rebase stops at. */
const PLATFORM_COMMITS = 240;
const PLATFORM_STOP = 87;

/** `text` as git fast-import takes a message or a file, by its length in bytes. */
const data = (text) => `data ${Buffer.byteLength(text)}\n${text}`;

function createWorkspace(folder, gitconfig) {
  const readme = (name, what) => `# ${name}\n\n${what}\n`;
  const api = repository(path.join(folder, "api"), gitconfig);
  api.commit("Start the API", MARC, "2026-01-12T09:30", { "README.md": readme("api", "The HTTP API of Acme.") });
  write(api.folder, {
    "README.md": `${readme("api", "The HTTP API of Acme.")}\n## Endpoints\n\n- \`GET /products\` lists the products.\n`,
    ".env.example": "DATABASE_URL=postgres://localhost/acme\n",
  });
  repository(path.join(folder, "mobile-app"), gitconfig).commit("Start the mobile app", ANNA, "2026-01-12T10:15", {
    "README.md": readme("mobile-app", "The mobile app of Acme."),
  });
  repository(path.join(folder, "shared-ui"), gitconfig).commit("Start the shared components", ANNA, "2026-01-12T11:40", {
    "README.md": readme("shared-ui", "The components the web and the mobile app share."),
  });
  return folder;
}

/** A Project folder and a Repository in it whose names are longer than the Project tab shows of them. */
const WIDE_PROJECT = "acme-storefront-web-and-mobile-clients";
export const WIDE_REPOSITORY = "recommendation-engine-background-workers";

/**
 * A folder, no Repository itself, of two: {@link WIDE_REPOSITORY}, whose branch topic conflicts with main, and checkout, with a
 * local change.
 */
function createWideNames(folder, gitconfig) {
  const wide = repository(path.join(folder, WIDE_REPOSITORY), gitconfig);
  wide.git("config", "user.name", ANNA.name);
  wide.git("config", "user.email", ANNA.email);
  wide.commit("Start the workers", ANNA, "2026-01-19T09:00", { "README.md": "# Workers\n\nThey rank the products.\n" });
  wide.git("switch", "--quiet", "--create", "topic");
  wide.commit("Rank by stock", MARC, "2026-01-19T10:00", { "README.md": "# Workers\n\nThey rank the products by stock.\n" });
  wide.git("switch", "--quiet", "main");
  wide.commit("Rank by sales", ANNA, "2026-01-19T11:00", { "README.md": "# Workers\n\nThey rank the products by sales.\n" });
  const checkout = repository(path.join(folder, "checkout"), gitconfig);
  checkout.commit("Start the checkout", ANNA, "2026-01-19T12:00", { "README.md": "# checkout\n" });
  write(checkout.folder, { "README.md": "# checkout\n\nPaying for a basket.\n" });
  return folder;
}

/**
 * acme-docs: on main, with a local change to docs/faq.md that the checkout of feature/faq would
 * overwrite and that comes back onto it without a conflict, and review/faq on the same commit as
 * feature/faq. Its own post-checkout hook holds every checkout while {@link HOLD_CHECKOUT} is in
 * `sandbox`, and fails it once the marker goes, so that a checkout runs long enough to close its tab.
 */
function createAcmeDocs(folder, gitconfig, sandbox) {
  const docs = repository(folder, gitconfig);
  docs.git("config", "user.name", LAURA.name);
  docs.git("config", "user.email", LAURA.email);
  docs.commit("Start the docs", LAURA, "2026-01-13T09:10", {
    "README.md": "# acme-docs\n\nThe help pages of the Acme storefront.\n",
    "docs/faq.md": FAQ_MD,
  });
  docs.git("switch", "--quiet", "--create", "feature/faq");
  docs.commit("Answer the questions on returns", MARC, "2026-01-13T15:20", { "docs/faq.md": FAQ_MD + FAQ_RETURNS_MD });
  docs.git("branch", "review/faq");
  docs.git("switch", "--quiet", "main");
  write(folder, { "docs/faq.md": FAQ_MD.replace("# Frequently asked questions", "# Questions and answers") });
  installHoldingPostCheckout(folder, gitconfig, path.join(sandbox, HOLD_CHECKOUT));
  return folder;
}

/**
 * Adds a second stash to the Repository at `folder`, of its local changes, which stay as they are. The stashes it had go one place
 * down, until `git stash drop` takes this one away.
 */
export function stashOnceMore(folder, gitconfig) {
  const message = "On main: Cart heading and new brand colour";
  const stash = git(folder, gitconfig, ["stash", "create", message], signedBy(LAURA, "2026-01-10T09:12")).trim();
  git(folder, gitconfig, ["stash", "store", "--message", message, stash], signedBy(LAURA, "2026-01-10T09:12"));
}

/** The branch {@link switchToDeepFilesBranch} creates. */
export const DEEP_FILES_BRANCH = "feature/payments";

/**
 * Creates {@link DEEP_FILES_BRANCH} in the Repository at `folder`, leaves it checked out and commits on it two files deep in the
 * tree, whose paths are longer than a narrow list is wide.
 */
export function switchToDeepFilesBranch(folder, gitconfig) {
  const history = repository(folder, gitconfig);
  history.git("switch", "--quiet", "--create", DEEP_FILES_BRANCH);
  const methods = "src/components/checkout/payment-methods";
  history.commit("Offer the payment methods at checkout", ANNA, "2026-03-10T10:00", {
    [`${methods}/payment-method-selector.ts`]: "export const selectors = [\"card\", \"transfer\"];\n",
    [`${methods}/payment-method-summary.ts`]: "export const summary = \"Paid by card\";\n",
  });
}

/** How many commits main has in long-history: more than the log draws an edge across whole (`LONG_EDGE`, 30 rows). */
export const LONG_HISTORY_COMMITS = 36;

/**
 * long-history: main with {@link LONG_HISTORY_COMMITS} commits, one note a day, and feature/archive, forked from its second commit
 * and newer than every other, so that its edge down to where it forked spans the whole log. Both are pushed to `remote`, which a
 * fetch with --depth makes the Repository shallow from.
 */
function createLongHistory(folder, remote, gitconfig) {
  const history = repository(folder, gitconfig);
  history.git("config", "user.name", ANNA.name);
  history.git("config", "user.email", ANNA.email);
  const day = (n) => `2026-02-${String(n).padStart(2, "0")}`;
  for (let n = 1; n <= LONG_HISTORY_COMMITS; n += 1) {
    // February has 28 days: the notes after it go on into March.
    const date = n <= 28 ? day(n) : `2026-03-${String(n - 28).padStart(2, "0")}`;
    history.commit(`Write the notes of ${date}`, n % 3 === 0 ? MARC : ANNA, `${date}T18:30`, { [`notes/${date}.md`]: `# ${date}\n` });
    if (n === 2) {
      history.git("branch", "feature/archive");
    }
  }
  history.git("switch", "--quiet", "feature/archive");
  history.commit("Archive the first notes", LAURA, "2026-03-09T09:15", { "notes/ARCHIVE.md": "# Archive\n\nThe first notes.\n" });
  history.git("switch", "--quiet", "main");
  fs.mkdirSync(remote);
  git(remote, gitconfig, ["init", "--quiet", "--bare"]);
  history.git("remote", "add", "origin", remote);
  history.git("push", "--quiet", "--set-upstream", "origin", "main", "feature/archive");
  history.git("config", "remote.origin.followRemoteHEAD", "never");
  history.git("fetch", "--quiet", "origin");
  return folder;
}

/**
 * acme-shop: main, pushed to `remote`; fix/typo, merged into it and pushed too; a stash that rewrites the line of the README that
 * the last commit of main rewrites, so that popping it stops on a conflict; a local change to src/cart.ts; and docs/receipts.md,
 * untracked on main and tracked on feature/receipts, which keeps that branch from being checked out.
 */
function createAcmeShop(folder, remote, gitconfig) {
  const shop = repository(folder, gitconfig);
  const readme = (welcome) => `# acme-shop\n\n${welcome}\n`;
  shop.git("config", "user.name", LAURA.name);
  shop.git("config", "user.email", LAURA.email);
  shop.commit("Start the shop", LAURA, "2026-01-14T09:05", {
    "README.md": readme("The shop of Acme."),
    "src/cart.ts": "export const cart: string[] = [];\n",
  });
  shop.git("switch", "--quiet", "--create", "fix/typo");
  shop.commit("Name the list of items", MARC, "2026-01-14T11:30", { "src/cart.ts": "export const items: string[] = [];\n" });
  shop.git("switch", "--quiet", "main");
  shop.merge("fix/typo", LAURA, "2026-01-14T12:00");
  shop.git("switch", "--quiet", "--create", "feature/receipts");
  shop.commit("Explain the receipts", ANNA, "2026-01-14T15:45", { "docs/receipts.md": "# Receipts\n\nEvery order gets one by email.\n" });
  shop.git("switch", "--quiet", "main");
  write(folder, { "README.md": readme("The online shop of Acme.") });
  git(folder, gitconfig, ["stash", "push", "--quiet", "--message", "Reword the welcome"], signedBy(LAURA, "2026-01-14T17:20"));
  shop.commit("Say what the shop sells", LAURA, "2026-01-15T09:10", { "README.md": readme("Acme sells tools.") });
  fs.mkdirSync(remote);
  git(remote, gitconfig, ["init", "--quiet", "--bare"]);
  shop.git("remote", "add", "origin", remote);
  shop.git("push", "--quiet", "--set-upstream", "origin", "main", "fix/typo");
  shop.git("config", "remote.origin.followRemoteHEAD", "never");
  shop.git("fetch", "--quiet", "origin");
  write(folder, {
    "src/cart.ts": "export const items: string[] = [];\nexport const total = 0;\n",
    "docs/receipts.md": "# Receipts\n\nTo be written.\n",
  });
  return folder;
}

/**
 * acme-releases: merges for the graph of the Log. feature/login, merged and deleted; fix/dates, deleted, and fix/emails, kept,
 * merged together by one commit of three parents; main merged into release/2.0, which is merged back and kept; and
 * feature/coupons, merged and deleted, by the commit HEAD is on.
 */
function createAcmeReleases(folder, gitconfig) {
  const releases = repository(folder, gitconfig);
  const { git: run } = releases;
  run("config", "user.name", LAURA.name);
  run("config", "user.email", LAURA.email);
  /** Commits `message`, with a file of its own, so that no two commits change the same one. */
  const commit = (message, who, date) => releases.commit(message, who, date, { [`notes/${date.replaceAll(":", "-")}.md`]: `${message}\n` });
  const merge = (message, date, ...branches) =>
    git(folder, gitconfig, ["merge", "--quiet", "--no-ff", "--message", message, ...branches], signedBy(LAURA, date));
  const branch = (name, from = "main") => run("switch", "--quiet", "--create", name, from);
  const back = (name) => run("switch", "--quiet", name);

  commit("Start the storefront", LAURA, "2026-01-20T09:00");
  branch("feature/login");
  commit("Sign in with an e-mail link", ANNA, "2026-01-20T10:00");
  back("main");
  commit("Add the header and the cart", LAURA, "2026-01-20T11:00");
  merge("Merge branch 'feature/login'", "2026-01-20T12:00", "feature/login");
  run("branch", "--quiet", "--delete", "feature/login");

  branch("release/2.0");
  commit("Start the release of 2.0", MARC, "2026-01-21T09:00");
  back("main");
  commit("Cache the list of products", LAURA, "2026-01-21T10:00");
  branch("fix/dates");
  commit("Show the dates in the time zone", ANNA, "2026-01-21T11:00");
  branch("fix/emails");
  commit("Translate the emails", MARC, "2026-01-21T12:00");
  back("main");
  commit("Drop the old settings", LAURA, "2026-01-21T13:00");
  merge("Merge branches 'fix/dates' and 'fix/emails'", "2026-01-21T14:00", "fix/dates", "fix/emails");
  run("branch", "--quiet", "--delete", "fix/dates");

  back("release/2.0");
  commit("Bump the version to 2.0.0", MARC, "2026-01-22T09:00");
  back("main");
  commit("Log what the payments answer", ANNA, "2026-01-22T10:00");
  back("release/2.0");
  merge("Merge branch 'main' into release/2.0", "2026-01-22T11:00", "main");
  back("main");
  merge("Merge branch 'release/2.0'", "2026-01-22T12:00", "release/2.0");
  run("tag", "v2.0.0");

  branch("feature/coupons");
  commit("Say why a coupon is refused", ANNA, "2026-01-23T09:00");
  back("main");
  merge("Merge branch 'feature/coupons'", "2026-01-23T10:00", "feature/coupons");
  run("branch", "--quiet", "--delete", "feature/coupons");
  return folder;
}

/** The file of acme-catalog whose path is longer than any narrow list, and whose name is longer than some. */
export const CATALOG_LONG_FILE = "src/components/recommendations/product-recommendations-carousel-with-lazy-images.ts";

/**
 * acme-catalog: main, one commit ahead of `remote`, which moves a file, adds one, deletes one and changes two; a stash that moves,
 * adds, deletes and changes one; a merge of feature/tls stopped on two conflicts; and local changes of every other status, a copy
 * among them, as its configuration has git look for them.
 */
function createAcmeCatalog(folder, remote, gitconfig) {
  const catalog = repository(folder, gitconfig);
  const { git: run } = catalog;
  const lines = (name, count = 12) => Array.from({ length: count }, (_, at) => `export const ${name}${at + 1} = ${at + 1};\n`).join("");
  const config = (port) => `server:\n  port: ${port}\n  host: localhost\n`;
  const LONG_CONFLICT = "src/components/recommendations/recommended-products-request.ts";
  run("config", "user.name", LAURA.name);
  run("config", "user.email", LAURA.email);
  run("config", "status.renames", "copies");
  catalog.commit("Start the catalog", LAURA, "2026-01-16T09:00", {
    "README.md": "# acme-catalog\n\nThe catalog of Acme.\n",
    "config.yml": config(8080),
    "docs/CONTRIBUTING.md": CONTRIBUTING_MD,
    "src/components/card.ts": lines("card"),
    "src/components/cart.ts": lines("cart"),
    "src/legacy/checkout-form.ts": lines("field"),
    "src/legacy/coupon.ts": lines("coupon"),
    "src/ui/badge.ts": lines("badge"),
    "src/ui/price.ts": lines("price"),
    [CATALOG_LONG_FILE]: lines("slide"),
    [LONG_CONFLICT]: lines("request"),
  });
  run("switch", "--quiet", "--create", "feature/tls");
  run("rm", "--quiet", "--", LONG_CONFLICT);
  catalog.commit("Serve over TLS", MARC, "2026-01-16T10:30", { "config.yml": config(8443) });
  run("switch", "--quiet", "main");
  catalog.commit("Move the server to 9090", LAURA, "2026-01-16T11:15", { "config.yml": config(9090), [LONG_CONFLICT]: lines("request", 13) });
  fs.mkdirSync(remote);
  git(remote, gitconfig, ["init", "--quiet", "--bare"]);
  run("remote", "add", "origin", remote);
  run("push", "--quiet", "--set-upstream", "origin", "main");
  run("config", "remote.origin.followRemoteHEAD", "never");
  run("fetch", "--quiet", "origin");

  run("mv", "src/ui/price.ts", "src/components/price-tag.ts");
  run("rm", "--quiet", "--", "src/legacy/checkout-form.ts");
  catalog.commit("Move the price tag beside the cart", LAURA, "2026-01-16T12:40", {
    "src/components/cart.ts": lines("cart", 13),
    "src/components/header.ts": lines("header"),
    [CATALOG_LONG_FILE]: lines("slide", 13),
  });

  run("mv", "src/ui/badge.ts", "src/components/discount-badge.ts");
  run("rm", "--quiet", "--", "src/legacy/coupon.ts");
  write(folder, { [CATALOG_LONG_FILE]: lines("slide", 14), "docs/NOTES.md": NOTES_MD });
  run("add", "--all");
  git(folder, gitconfig, ["stash", "push", "--quiet", "--message", "Try the discount badge"], signedBy(LAURA, "2026-01-16T15:20"));

  const merge = spawnSync("git", ["merge", "--quiet", "feature/tls"], { cwd: folder, env: sandboxGitEnvironment(gitconfig) });
  if (merge.status === 0) {
    throw new Error("the merge of feature/tls in acme-catalog was expected to stop on its conflicts");
  }
  run("mv", "docs/CONTRIBUTING.md", "docs/contributing-guide.md");
  run("mv", "src/ui/badge.ts", "src/components/recommendations/recommended-product-discount-badge.ts");
  run("rm", "--quiet", "--", "src/legacy/coupon.ts");
  write(folder, {
    ".gitignore": "dist/\nnode_modules/\n",
    "src/components/card.ts": lines("card", 13),
    "src/components/product-card.ts": lines("card", 13),
  });
  run("add", "--", ".gitignore", "src/components/card.ts", "src/components/product-card.ts");
  write(folder, {
    [CATALOG_LONG_FILE]: lines("slide", 15),
    "src/pages/product.ts": PRODUCT_TS,
    "ui/theme.ts": lines("colour"),
    "node_modules/.package-lock.json": "{}\n",
    "packages/web/dist/main.js": "// Built by the bundler.\n",
  });
  return folder;
}

/**
 * Makes the next read of `repository` after {@link ASK_FOR_PASSWORD} appears in `sandbox` ask for a
 * password through the app's askpass, as git does for a remote that wants one. git runs its file
 * system monitor in every command that reads the index, and the monitor asks. It takes the marker
 * only while it holds `taking-prompt`, so that reads at the same time raise one prompt between them.
 */
function installPasswordPrompt(sandbox, repository, gitconfig) {
  const folder = sandbox.replaceAll("\\", "/");
  const monitor = path.join(sandbox, "fsmonitor");
  fs.writeFileSync(
    monitor,
    `#!/bin/sh
if [ -e '${folder}/${ASK_FOR_PASSWORD}' ] && mkdir '${folder}/taking-prompt' 2> /dev/null; then
  rm '${folder}/${ASK_FOR_PASSWORD}' 2> /dev/null
  removed=$?
  rmdir '${folder}/taking-prompt'
  if [ "$removed" -eq 0 ]; then
    "$GIT_ASKPASS" "${PASSWORD_PROMPT}" > /dev/null
  fi
fi
exit 1
`,
    { mode: 0o755 },
  );
  git(repository, gitconfig, ["config", "core.fsmonitor", monitor.replaceAll("\\", "/")]);
}

const ACME_INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Acme</title>
    <link rel="stylesheet" href="styles/main.css" />
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="src/main.ts"></script>
  </body>
</html>
`;

const HEADER_TS = `export function renderHeader(): HTMLElement {
  const header = document.createElement("header");
  header.className = "site-header";
  header.textContent = "Acme";
  return header;
}
`;

const HEADER_OVERFLOW_TS = `export function renderHeader(): HTMLElement {
  const header = document.createElement("header");
  header.className = "site-header";
  header.textContent = "Acme";
  header.title = header.textContent;
  header.style.overflow = "hidden";
  header.style.textOverflow = "ellipsis";
  return header;
}
`;

const CART_TS = `export interface CartItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
}

export function total(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

export function renderCart(): HTMLElement {
  const cart = document.createElement("section");
  cart.className = "cart";
  return cart;
}
`;

const CART_LOCAL_TS = `import { formatPrice } from "../utils/format";

export interface CartItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
}

export function total(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

export function itemCount(items: CartItem[]): number {
  return items.reduce((count, item) => count + item.quantity, 0);
}

export function renderCart(items: CartItem[] = []): HTMLElement {
  const cart = document.createElement("section");
  cart.className = "cart";
  const heading = document.createElement("h2");
  heading.textContent = \`Cart (\${itemCount(items)})\`;
  const sum = document.createElement("p");
  sum.textContent = formatPrice(total(items));
  cart.append(heading, sum);
  return cart;
}
`;

const MAIN_TS = `import { renderHeader } from "./components/header";
import { renderCart } from "./components/cart";

const root = document.getElementById("app")!;
root.append(renderHeader(), renderCart());
`;

const MAIN_WITH_SEARCH_TS = `import { renderHeader } from "./components/header";
import { renderCart } from "./components/cart";
import { renderSearch } from "./components/search";

const root = document.getElementById("app")!;
root.append(renderHeader(), renderSearch(), renderCart());
`;

const FORMAT_TS = `const prices = new Intl.NumberFormat("en-US", { style: "currency", currency: "EUR" });

export function formatPrice(amount: number): string {
  return prices.format(amount);
}
`;

const MAIN_CSS = `:root {
  --brand: #d9480f;
  --text: #1f2328;
}

body {
  margin: 0;
  font-family: system-ui, sans-serif;
  color: var(--text);
}

.site-header {
  padding: 16px 24px;
  background: var(--brand);
  color: white;
}
`;

const DARK_MODE_CSS = `
@media (prefers-color-scheme: dark) {
  :root {
    --text: #e6edf3;
  }

  body {
    background: #0d1117;
  }
}
`;

const CHECKOUT_TS = `import { type CartItem, total } from "./cart";
import { formatPrice } from "../utils/format";

export function renderCheckout(items: CartItem[]): HTMLElement {
  const summary = document.createElement("section");
  summary.className = "checkout";
  summary.textContent = \`Total: \${formatPrice(total(items))}\`;
  return summary;
}
`;

const CHECKOUT_VALIDATED_TS = `${CHECKOUT_TS}
export function isValidAddress(address: string): boolean {
  return address.trim().length >= 5;
}
`;

const CONTRIBUTING_MD = "# Contributing\n\nOpen a pull request against `main`. Keep commits small and describe why, not what.\n";

const DEBOUNCE_TS = `export function debounce<T extends unknown[]>(run: (...args: T) => void, wait: number): (...args: T) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: T) => {
    clearTimeout(timer);
    timer = setTimeout(() => run(...args), wait);
  };
}
`;

const SEARCH_TS = `import { debounce } from "../utils/debounce";

export function renderSearch(onSearch: (text: string) => void = () => {}): HTMLElement {
  const input = document.createElement("input");
  input.type = "search";
  input.placeholder = "Search products";
  input.addEventListener("input", debounce(() => onSearch(input.value), 200));
  return input;
}
`;

const DEPLOY_MD = "# Deploy\n\nMerge into `main`: the pipeline builds `dist/` and publishes it.\n";

const NOTES_MD = "# Notes\n\nTry a thinner border under the header.\n";

const PRODUCT_TS = `export function renderProduct(id: string): HTMLElement {
  const page = document.createElement("article");
  page.dataset.id = id;
  return page;
}
`;

const FAQ_MD = `# Frequently asked questions

## Shipping

Orders leave the warehouse within two working days.
`;

const FAQ_RETURNS_MD = `
## Returns

An item can be sent back within 30 days, in its box.
`;

/** Runs `args` as a program inside the default WSL distribution, in `folder` when given, and returns what it wrote. */
function inWsl(args, folder) {
  const run = spawnSync("wsl.exe", [...(folder === undefined ? [] : ["--cd", folder]), "--exec", ...args], { encoding: "utf8" });
  if (run.status !== 0) {
    throw new Error(`${args.join(" ")} failed inside WSL: ${run.stderr || run.error}`);
  }
  return run.stdout;
}

/**
 * acme-wsl: a Repository inside the default WSL distribution, with main, feature/faq and review/faq, made with the git there, which
 * is the git gikli runs for it: gikli cannot cancel what that git does. Its own post-checkout hook holds every checkout while
 * {@link HOLD_WSL_CHECKOUT} is in `sandbox`, which the hook reads through `/mnt`, as a hook that waits on a file does. The hold
 * ends by itself after 5 minutes, so a run that fails before it removes the marker leaves no process behind for good.
 *
 * Windows only, and needs WSL with git in its default distribution: it throws without them. Returns the folder as Windows sees it,
 * under `\\wsl.localhost`, which is the one gikli opens. Remove it with {@link removeWslDocs}.
 */
export function createWslDocs(sandbox) {
  const present = spawnSync("wsl.exe", ["--exec", "git", "--version"], { encoding: "utf8" });
  if (present.status !== 0) {
    throw new Error("The screenshots of closing a tab over git inside WSL need WSL with git in its default distribution.");
  }
  const distribution = inWsl(["printenv", "WSL_DISTRO_NAME"]).trim();
  const hold = inWsl(["wslpath", "-a", path.join(sandbox, HOLD_WSL_CHECKOUT)]).trim();
  removeWslDocs();
  const linux = `${WSL_SAMPLES_FOLDER}/acme-wsl`;
  inWsl(["mkdir", "-p", linux]);
  const folder = path.win32.join(`\\\\wsl.localhost\\${distribution}`, ...linux.split("/").filter(Boolean));
  const git = (...args) =>
    inWsl(["git", "-c", "init.defaultBranch=main", "-c", `user.name=${LAURA.name}`, "-c", `user.email=${LAURA.email}`, ...args], linux);
  const commit = (message, date, files) => {
    write(folder, files);
    git("add", "--all");
    inWsl(
      ["env", `GIT_AUTHOR_DATE=${date}:00`, `GIT_COMMITTER_DATE=${date}:00`, "git", "-c", `user.name=${LAURA.name}`, "-c", `user.email=${LAURA.email}`, "commit", "--quiet", "--message", message],
      linux,
    );
  };
  git("init", "--quiet");
  commit("Start the docs", "2026-01-13T09:10", { "README.md": "# acme-wsl\n\nThe help pages of the Acme storefront, in WSL.\n", "docs/faq.md": FAQ_MD });
  git("switch", "--quiet", "--create", "feature/faq");
  commit("Answer the questions on returns", "2026-01-13T15:20", { "docs/faq.md": FAQ_MD + FAQ_RETURNS_MD });
  git("branch", "review/faq");
  git("switch", "--quiet", "main");
  const hook = path.join(folder, ".git", "hooks", "post-checkout");
  fs.writeFileSync(
    hook,
    `#!/bin/sh
waited=0
while [ -e '${hold}' ] && [ "$waited" -lt 3000 ]; do
  sleep 0.1
  waited=$((waited + 1))
done
`,
  );
  inWsl(["chmod", "+x", `${linux}/.git/hooks/post-checkout`]);
  return folder;
}

/** Removes what {@link createWslDocs} made inside WSL, if WSL answers. */
export function removeWslDocs() {
  spawnSync("wsl.exe", ["--exec", "rm", "-rf", WSL_SAMPLES_FOLDER], { stdio: "ignore" });
}
