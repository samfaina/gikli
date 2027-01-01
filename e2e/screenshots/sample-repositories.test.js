// Tests of the sample repositories the screenshots show, against what docs/design/after/README.md
// says of them, on real repositories (ADR-0006).

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, describe, it } from "node:test";

import { createSampleRepositories, HOLD_CHECKOUT, LONG_HISTORY_COMMITS, PLATFORM_BRANCH, PLATFORM_FILE, PLATFORM_ONTO, remakeAcmeWeb, WIDE_REPOSITORY } from "./sample-repositories.js";
import { runGit } from "../sandbox-git.js";

/** The sample repositories, created once in a temporary folder removed when the tests end. */
let samples;
before(() => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "gikli-samples-"));
  process.on("exit", () => fs.rmSync(folder, { recursive: true, force: true }));
  samples = createSampleRepositories(path.join(folder, "demo"));
});

/** Runs git in `repository` with the sample repositories' global configuration. */
const git = (repository, ...args) => runGit(repository, samples.gitconfig, ...args);

/** The lines of `text`, without the empty one after the last line end, sorted. */
const sortedLines = (text) => text.split("\n").filter(Boolean).sort();

/** Whether git in `repository` has a value for the configuration `key`. */
function hasConfig(repository, key) {
  try {
    git(repository, "config", key);
    return true;
  } catch {
    return false;
  }
}

describe("acme-web", () => {
  it("has branches, tags and a remote one commit ahead and two behind", () => {
    const { acmeWeb } = samples;
    assert.deepEqual(sortedLines(git(acmeWeb, "branch", "--format=%(refname:short)")), [
      "bugfix/header-overflow",
      "feature/checkout",
      "feature/dark-mode",
      "main",
    ]);
    assert.deepEqual(sortedLines(git(acmeWeb, "branch", "--remotes", "--format=%(refname:short)")), [
      "origin/feature/checkout",
      "origin/feature/dark-mode",
      "origin/main",
    ]);
    assert.deepEqual(sortedLines(git(acmeWeb, "tag")), ["v0.2.0", "v0.3.0"]);
    assert.equal(git(acmeWeb, "rev-list", "--left-right", "--count", "origin/main...main"), "1\t2\n");
  });

  it("has a merge of feature/checkout, tagged v0.2.0", () => {
    const { acmeWeb } = samples;
    assert.equal(git(acmeWeb, "log", "-1", "--format=%s", "v0.2.0"), "Merge branch 'feature/checkout'\n");
    assert.equal(git(acmeWeb, "rev-parse", "v0.2.0^2"), git(acmeWeb, "rev-parse", "feature/checkout"));
  });

  it("has commits by three authors, dated in local time from the first of January 2026", () => {
    const { acmeWeb } = samples;
    assert.deepEqual(sortedLines(git(acmeWeb, "log", "--all", "--format=%an <%ae>")).filter((line, index, all) => all.indexOf(line) === index), [
      "Anna Vidal <anna@example.com>",
      "Laura Puig <laura@example.com>",
      "Marc Soler <marc@example.com>",
    ]);
    const root = git(acmeWeb, "rev-list", "--max-parents=0", "HEAD").trim();
    assert.equal(git(acmeWeb, "log", "-1", "--date=format:%d/%m/%Y %H:%M", "--format=%ad %s", root), "01/01/2026 19:54 Initial commit\n");
    assert.equal(git(acmeWeb, "log", "-1", "--date=format:%d/%m/%Y %H:%M", "--format=%ad %s", "main"), "09/01/2026 05:51 Show the search box under the header\n");
  });

  it("commits as Laura Puig, so her commits are the user's own", () => {
    assert.equal(git(samples.acmeWeb, "config", "user.name"), "Laura Puig\n");
  });

  it("has a stash", () => {
    const { acmeWeb } = samples;
    assert.equal(git(acmeWeb, "stash", "list", "--format=%gd: %gs"), "stash@{0}: On main: WIP header border\n");
    assert.deepEqual(sortedLines(git(acmeWeb, "stash", "show", "--name-only", "stash@{0}")), ["docs/NOTES.md", "styles/main.css"]);
  });

  it("has local changes: staged, unstaged, untracked and ignored", () => {
    const status = git(samples.acmeWeb, "status", "--porcelain", "--ignored", "--untracked-files=normal");
    assert.deepEqual(sortedLines(status), [
      " M src/components/cart.ts",
      " M styles/main.css",
      "!! dist/",
      "!! node_modules/",
      "?? .env.example",
      "?? src/pages/",
      "A  .gitignore",
      "D  docs/CONTRIBUTING.md",
    ]);
  });

  it("has checked out the other branches last, so the branch selector lists them as recent", () => {
    const moves = git(samples.acmeWeb, "reflog", "--format=%gs")
      .split("\n")
      .filter((line) => line.startsWith("checkout: moving from"))
      .slice(0, 4);
    assert.deepEqual(moves, [
      "checkout: moving from bugfix/header-overflow to main",
      "checkout: moving from feature/dark-mode to bugfix/header-overflow",
      "checkout: moving from feature/checkout to feature/dark-mode",
      "checkout: moving from main to feature/checkout",
    ]);
  });

  it("has a blocked checkout of feature/dark-mode, over the local change to styles/main.css", () => {
    const { acmeWeb } = samples;
    const changedLocally = sortedLines(git(acmeWeb, "diff", "--name-only", "HEAD"));
    const changedByCheckout = sortedLines(git(acmeWeb, "diff", "--name-only", "HEAD", "feature/dark-mode"));
    assert.deepEqual(changedLocally.filter((file) => changedByCheckout.includes(file)), ["styles/main.css"]);
  });

  it("is made again as it was, with its remote, whatever the steps of a launch did to them", () => {
    const { acmeWeb, remote } = samples;
    const state = () => ({
      refs: git(acmeWeb, "for-each-ref"),
      remoteRefs: git(remote, "for-each-ref"),
      status: git(acmeWeb, "status", "--porcelain", "--ignored"),
      stashes: git(acmeWeb, "stash", "list"),
      checkouts: git(acmeWeb, "reflog", "--format=%gs"),
      config: git(acmeWeb, "config", "--local", "--list"),
    });
    const made = state();
    const changelists = path.join(acmeWeb, ".git", "gikli", "changelists.json");
    git(acmeWeb, "stash", "drop", "--quiet");
    git(acmeWeb, "reset", "--quiet");
    git(acmeWeb, "switch", "--quiet", "--create", "spike/search");
    git(acmeWeb, "config", "core.hooksPath", "elsewhere");
    git(remote, "branch", "elsewhere", "main");
    fs.mkdirSync(path.dirname(changelists), { recursive: true });
    fs.writeFileSync(changelists, "{}");

    remakeAcmeWeb(samples);

    assert.deepEqual(state(), made);
    assert.equal(fs.existsSync(changelists), false);
  });
});

describe("conflict-demo", () => {
  it("is clean on main, with no upstream", () => {
    const { conflictDemo } = samples;
    assert.equal(git(conflictDemo, "status", "--porcelain"), "");
    assert.equal(git(conflictDemo, "symbolic-ref", "--short", "HEAD"), "main\n");
    assert.equal(hasConfig(conflictDemo, "branch.main.remote"), false);
  });

  it("has a merge and a rebase of feature/tls that both stop on a conflict in config.yml", () => {
    const { conflictDemo } = samples;
    assert.throws(() => git(conflictDemo, "merge", "--quiet", "feature/tls"), /failed/);
    assert.equal(git(conflictDemo, "diff", "--name-only", "--diff-filter=U"), "config.yml\n");
    git(conflictDemo, "merge", "--abort");

    git(conflictDemo, "switch", "--quiet", "feature/tls");
    assert.throws(() => git(conflictDemo, "rebase", "main"), /failed/);
    assert.equal(git(conflictDemo, "diff", "--name-only", "--diff-filter=U"), "config.yml\n");
    git(conflictDemo, "rebase", "--abort");
    git(conflictDemo, "switch", "--quiet", "main");
  });
});

describe("acme-platform", () => {
  it("has a rebase that stops at the 87th of 240 commits, between branches of 80 characters, on two conflicts", () => {
    const { acmePlatform } = samples;
    assert.deepEqual([PLATFORM_BRANCH.length, PLATFORM_ONTO.length], [80, 80]);
    assert.equal(git(acmePlatform, "status", "--porcelain"), "");
    assert.throws(() => git(acmePlatform, "rebase", PLATFORM_ONTO), /failed/);
    const step = (file) => fs.readFileSync(path.join(acmePlatform, ".git", "rebase-merge", file), "utf8").trim();
    assert.deepEqual([step("msgnum"), step("end")], ["87", "240"]);
    assert.deepEqual(sortedLines(git(acmePlatform, "diff", "--name-only", "--diff-filter=U")), ["README.md", PLATFORM_FILE]);
    git(acmePlatform, "rebase", "--abort");
  });
});

describe("workspace", () => {
  it("is a folder of three Repositories, which is not a Repository itself", () => {
    const { workspace } = samples;
    assert.deepEqual(fs.readdirSync(workspace).sort(), ["api", "mobile-app", "shared-ui"]);
    assert.equal(fs.existsSync(path.join(workspace, ".git")), false);
    for (const name of ["api", "mobile-app", "shared-ui"]) {
      assert.ok(fs.existsSync(path.join(workspace, name, ".git")), `${name} is a Repository`);
    }
  });

  it("has local changes in api alone", () => {
    const { workspace } = samples;
    assert.deepEqual(sortedLines(git(path.join(workspace, "api"), "status", "--porcelain")), [" M README.md", "?? .env.example"]);
    assert.equal(git(path.join(workspace, "mobile-app"), "status", "--porcelain"), "");
    assert.equal(git(path.join(workspace, "shared-ui"), "status", "--porcelain"), "");
  });

  it("has no name or email to commit with", () => {
    for (const name of ["api", "mobile-app", "shared-ui"]) {
      const repository = path.join(samples.workspace, name);
      assert.equal(hasConfig(repository, "user.name") || hasConfig(repository, "user.email"), false, `${name} has none`);
    }
  });
});

describe("wide names", () => {
  it("is a folder of two Repositories, one of a long name, whose branch topic conflicts with main", () => {
    const { wideNames } = samples;
    assert.equal(fs.existsSync(path.join(wideNames, ".git")), false);
    assert.deepEqual(fs.readdirSync(wideNames).sort(), ["checkout", WIDE_REPOSITORY]);
    const wide = path.join(wideNames, WIDE_REPOSITORY);
    assert.throws(() => git(wide, "merge", "--no-commit", "--no-ff", "topic"), /failed/);
    assert.deepEqual(sortedLines(git(wide, "diff", "--name-only", "--diff-filter=U")), ["README.md"]);
    git(wide, "merge", "--abort");
  });
});

describe("long-history", () => {
  it("has feature/archive, the newest commit, forked from the second commit of a main longer than an edge the log draws whole", () => {
    const { longHistory } = samples;
    assert.equal(git(longHistory, "symbolic-ref", "--short", "HEAD"), "main\n");
    assert.equal(git(longHistory, "rev-list", "--count", "main"), `${LONG_HISTORY_COMMITS}\n`);
    assert.ok(LONG_HISTORY_COMMITS > 30 + 2, "the edge of feature/archive spans more than LONG_EDGE rows");
    assert.equal(git(longHistory, "rev-list", "--count", "main..feature/archive"), "1\n");
    assert.equal(git(longHistory, "rev-list", "--count", "feature/archive..main"), `${LONG_HISTORY_COMMITS - 2}\n`);
    const newest = git(longHistory, "log", "--all", "--max-count=1", "--format=%s");
    assert.equal(newest, "Archive the first notes\n");
  });

  it("has both branches on its remote, which a fetch with --depth makes it shallow from", () => {
    const { longHistory } = samples;
    assert.deepEqual(sortedLines(git(longHistory, "branch", "--remotes", "--format=%(refname:short)")), ["origin/feature/archive", "origin/main"]);
    assert.equal(git(longHistory, "rev-parse", "--is-shallow-repository"), "false\n");
  });
});

describe("acme-docs", () => {
  it("is on main, with feature/faq and review/faq on one commit ahead of it", () => {
    const { acmeDocs } = samples;
    assert.equal(git(acmeDocs, "symbolic-ref", "--short", "HEAD"), "main\n");
    assert.deepEqual(sortedLines(git(acmeDocs, "branch", "--format=%(refname:short)")), ["feature/faq", "main", "review/faq"]);
    assert.equal(git(acmeDocs, "rev-parse", "review/faq"), git(acmeDocs, "rev-parse", "feature/faq"));
    assert.equal(git(acmeDocs, "rev-list", "--count", "main..feature/faq"), "1\n");
  });

  it("has a blocked checkout of feature/faq, over a local change that comes back onto it without a conflict", () => {
    const { acmeDocs } = samples;
    assert.equal(git(acmeDocs, "status", "--porcelain"), " M docs/faq.md\n");
    assert.equal(git(acmeDocs, "diff", "--name-only", "HEAD", "feature/faq"), "docs/faq.md\n");
    // The local change merges onto the branch's version of the file, as its restore after the checkout does; git merge-file fails on a conflict.
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "gikli-faq-"));
    try {
      fs.copyFileSync(path.join(acmeDocs, "docs", "faq.md"), path.join(folder, "local.md"));
      fs.writeFileSync(path.join(folder, "base.md"), git(acmeDocs, "show", "main:docs/faq.md"));
      fs.writeFileSync(path.join(folder, "branch.md"), git(acmeDocs, "show", "feature/faq:docs/faq.md"));
      const merged = git(folder, "merge-file", "-p", "local.md", "base.md", "branch.md");
      assert.ok(merged.startsWith("# Questions and answers\n"), "the local change is kept");
      assert.ok(merged.includes("## Returns\n"), "the branch's change is taken");
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  it("holds its checkouts with a post-checkout hook of its own, while the marker is in the sandbox", () => {
    const { acmeDocs, sandbox } = samples;
    const hooks = git(acmeDocs, "config", "core.hooksPath").trim();
    assert.equal(path.resolve(hooks), path.join(acmeDocs, ".git", "hooks"));
    const hook = fs.readFileSync(path.join(acmeDocs, ".git", "hooks", "post-checkout"), "utf8");
    assert.ok(hook.includes(path.join(sandbox, HOLD_CHECKOUT).replaceAll("\\", "/")), "the hook waits on the marker");
  });
});

describe("acme-catalog", () => {
  it("has a file of every status in its local changes, with the merge stopped on two conflicts", () => {
    const { acmeCatalog } = samples;
    const status = git(acmeCatalog, "status", "--porcelain", "--untracked-files=all", "--ignored=matching");
    const codes = new Set(status.split("\n").filter(Boolean).map((line) => line.slice(0, 2)));
    assert.deepEqual([...codes].sort(), ["!!", " M", "??", "A ", "C ", "D ", "M ", "R ", "UD", "UU"].sort());
  });

  it("moves a file in its stash, and in the one commit its remote lacks", () => {
    const { acmeCatalog } = samples;
    const moved = (...range) => git(acmeCatalog, "diff-tree", "-r", "-M", "--diff-filter=R", "--name-only", ...range);
    assert.equal(moved("stash@{0}^1", "stash@{0}"), "src/components/discount-badge.ts\n");
    assert.equal(moved("origin/main", "main"), "src/components/price-tag.ts\n");
    assert.equal(git(acmeCatalog, "rev-list", "--count", "origin/main..main"), "1\n");
  });
});

describe("new-app", () => {
  it("has no commits, no remote and no files", () => {
    const { newApp } = samples;
    assert.throws(() => git(newApp, "rev-parse", "--verify", "HEAD"));
    assert.equal(git(newApp, "remote"), "");
    assert.equal(git(newApp, "status", "--porcelain"), "");
  });
});

describe("the remote", () => {
  it("is a bare repository acme-web pushes to, to clone from", () => {
    const { acmeWeb, remote } = samples;
    assert.equal(git(remote, "rev-parse", "--is-bare-repository"), "true\n");
    assert.equal(path.resolve(git(acmeWeb, "remote", "get-url", "origin").trim()), remote);
  });
});
