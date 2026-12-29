// Tests of what a list or a card with nothing to show says: which fact, and which hint under it, in each place (#526). The words
// are those of the issue's table, a name between ** and the icon of an action in parentheses, as the table writes them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CurrentBranch, LogFilter } from "./core.ts";
import {
  branchesEmpty,
  paneEmpty,
  deleteBranchesEmpty,
  fileHistoryEmpty,
  logEmpty,
  logUnselected,
  NO_CHANGES,
  NO_REMOTE_TO_PULL,
  NO_REPOSITORY,
  operationLogEmpty,
  pushEmpty,
  stashesEmpty,
  textPieces,
  type EmptyState,
  type EmptyText,
} from "./empty-states.ts";
import { en } from "./strings/en.ts";

/** `text` as the user reads it, its names and actions marked. */
function words(text: EmptyText): string {
  return textPieces(text, (key) => en[key])
    .map((piece) => {
      switch (piece.kind) {
        case "text":
          return piece.text;
        case "name":
          return `**${piece.text}**`;
        case "action":
          return `(${piece.icon}) **${piece.text}**`;
      }
    })
    .join("");
}

/** The fact of `state`, and its hint where it has one. */
const said = (state: EmptyState): string[] => [state.fact, state.hint].filter((text) => text !== null).map(words);

const onMain: CurrentBranch = { kind: "branch", name: "main", upstream: null };
const detached: CurrentBranch = { kind: "detached", hash: "1f2e3d4c5b6a79880716253443526170" };

const filter = (search: string | null, branch: string | null): LogFilter => ({
  branches: branch === null ? [] : [{ name: branch, kind: "local" }],
  text: search === null ? null : { text: search, regex: false, matchCase: false },
  collapsed: { all: false, collapsed: [], expanded: [] },
});

describe("the Log with no commit to list", () => {
  it("says that there is none yet, and where the first one is made", () => {
    assert.deepEqual(said(logEmpty(filter(null, null))), ["No commits yet.", "Make the first one in Changes."]);
  });

  it("says which search found none, and that clearing it shows them all", () => {
    assert.deepEqual(said(logEmpty(filter("payments", null))), [
      "No commits match **“payments”**.",
      "Clear the search to see every commit.",
    ]);
  });

  it("names the branch the search was in, which may be what leaves them out", () => {
    assert.deepEqual(said(logEmpty(filter("payments", "feature/cart"))), [
      "No commits of **feature/cart** match **“payments”**.",
      "Clear the search, or pick All branches.",
    ]);
  });

  it("shows a search as the user typed it, braces included", () => {
    assert.equal(said(logEmpty(filter("{branch} $&", "main")))[0], "No commits of **main** match **“{branch} $&”**.");
  });
});

describe("the details of the Log with no commit selected", () => {
  it("asks to select one only while the list has some", () => {
    assert.deepEqual(said(logUnselected(true)), ["No commit selected.", "Select one to see what it changed."]);
    assert.deepEqual(said(logUnselected(false)), ["No commit selected."]);
  });
});

describe("the Branch selector with nothing to list", () => {
  it("says that the current branch becomes one with its first commit", () => {
    assert.deepEqual(said(branchesEmpty("", true, onMain)), ["No branches yet.", "**main** becomes one with its first commit."]);
    assert.deepEqual(said(branchesEmpty("  ", false, onMain)), ["No branches yet.", "**main** becomes one with its first commit."]);
  });

  it("has no current branch to name on a detached HEAD", () => {
    assert.deepEqual(said(branchesEmpty("", true, detached)), ["No branches yet."]);
  });

  it("says which search found none, without the spaces around it that the search ignores", () => {
    assert.deepEqual(said(branchesEmpty(" payments ", true, onMain)), [
      "No branches or tags match **“payments”**.",
      "Clear the search to see them all.",
    ]);
  });

  it("speaks of no tag, and says why, while Show tags is off", () => {
    assert.deepEqual(said(branchesEmpty("payments", false, detached)), [
      "No branches match **“payments”**.",
      "Clear the search to see them all. Show tags is off.",
    ]);
  });
});

describe("the Branches pane with no branch a search finds", () => {
  it("says which search, without the spaces around it, and how to see them all", () => {
    assert.deepEqual(said(paneEmpty(" payments ")), ["No branches match **“payments”**.", "Clear the search to see them all."]);
  });
});

describe("Push with nothing to send", () => {
  const target = { remote: "origin", branch: "feature/cart" };

  it("says that the target has every commit of the branch", () => {
    assert.deepEqual(said(pushEmpty("cart", target, false)), [
      "Nothing to push.",
      "**origin/feature/cart** already has every commit of **cart**.",
    ]);
  });

  it("says that the push creates a branch the remote does not have", () => {
    assert.deepEqual(said(pushEmpty("cart", target, true)), [
      "No new commits to push.",
      "The remote has them all on other branches. Push creates **origin/feature/cart**.",
    ]);
  });
});

describe("the Stashes with none", () => {
  it("names the action that makes one, with its icon", () => {
    assert.deepEqual(said(stashesEmpty(null)), [
      "No stashes.",
      "(archive) **Stash…** sets your local changes aside, so you can bring them back later.",
    ]);
  });

  it("says what the Repository needs before it can stash", () => {
    assert.deepEqual(said(stashesEmpty("noCommits")), [
      "This Repository cannot stash yet.",
      "git stashes changes against a commit. Make the first one in Changes.",
    ]);
  });
});

describe("the Operation Log with no entry", () => {
  it("says what shows there", () => {
    assert.deepEqual(said(operationLogEmpty(null)), ["No git commands.", "The commands gikli runs show here."]);
  });

  it("names the Project it is narrowed to, and how to see the rest", () => {
    assert.deepEqual(said(operationLogEmpty({ folder: "L:\\work\\acme-web", label: "acme-web" })), [
      "No git commands of **acme-web**.",
      "The list shows this Project alone. Choose All Projects to see every command.",
    ]);
  });

  it("wraps the name of a Project as a path where it is one, as when two open Projects share a folder name", () => {
    const folder = "L:\\work\\acme-web";
    const nameIn = (label: string) => textPieces(operationLogEmpty({ folder, label }).fact, (key) => en[key])[1];
    assert.deepEqual(nameIn(folder), { kind: "name", text: folder, path: true });
    assert.deepEqual(nameIn("acme-web"), { kind: "name", text: "acme-web", path: false });
  });
});

describe("the file history with no revision", () => {
  it("speaks of the current branch alone while it reads that one", () => {
    assert.deepEqual(said(fileHistoryEmpty(null)), [
      "No commit of the current branch changed this file.",
      "Another branch may have: choose it in Branch.",
    ]);
  });

  it("names another branch or tag", () => {
    assert.deepEqual(said(fileHistoryEmpty("v1.0")), [
      "No commit of **v1.0** changed this file.",
      "Another branch may have: choose it in Branch.",
    ]);
  });
});

describe("Delete Branches with none to delete", () => {
  it("says why the current branch is not on offer", () => {
    assert.deepEqual(said(deleteBranchesEmpty(onMain)), [
      "No other local branch to delete.",
      "git does not delete the current branch, **main**.",
    ]);
  });

  it("has no current branch to name on a detached HEAD", () => {
    assert.deepEqual(said(deleteBranchesEmpty(detached)), ["No other local branch to delete."]);
  });
});

describe("the places that always say the same", () => {
  it("says what fills Changes", () => {
    assert.deepEqual(said(NO_CHANGES), ["No uncommitted changes.", "What you change in the folder shows here."]);
  });

  it("says where a Repository is added", () => {
    assert.deepEqual(said(NO_REPOSITORY), ["No Repository added yet.", "Add one from the Repository selector, in the Project tab."]);
  });

  it("names the action that defines a remote, with its icon", () => {
    assert.deepEqual(said(NO_REMOTE_TO_PULL), ["No remote to pull from.", "(arrow-up-from-line) **Push…** lets you define one."]);
  });
});
