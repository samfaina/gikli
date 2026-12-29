// Tests of which directories of the Branches pane stay closed (#487).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createClosedDirectories, createPaneDirectories } from "./closed-directories.ts";

describe("the directories closed in the Branches pane", () => {
  it("keeps a directory the user closed, and has every other one open", () => {
    const directoriesOf = createClosedDirectories();
    directoriesOf("C:/repository", "local").set("feature", true);

    // Asked for again, as the pane is drawn again.
    assert.equal(directoriesOf("C:/repository", "local").isClosed("feature"), true);
    assert.equal(directoriesOf("C:/repository", "local").isClosed("bugfix"), false);
  });

  it("has a directory open again once the user opens it", () => {
    const directories = createClosedDirectories()("C:/repository", "local");
    directories.set("feature", true);
    directories.set("feature", false);

    assert.equal(directories.isClosed("feature"), false);
  });

  it("forgets a directory no branch is left in, so that it is open when one appears in it again", () => {
    const directoriesOf = createClosedDirectories();
    const local = directoriesOf("C:/repository", "local");
    local.set("feature", true);
    local.set("feature/ui", true);
    local.set("bug", true);
    directoriesOf("C:/repository", "remote").set("bug", true);

    local.forgetEmpty(["feature/search", "bugfix/header", "main"]);

    assert.equal(local.isClosed("feature"), true);
    assert.equal(local.isClosed("feature/ui"), false);
    // bugfix is another directory than bug.
    assert.equal(local.isClosed("bug"), false);
    assert.equal(directoriesOf("C:/repository", "remote").isClosed("bug"), true);
  });

  it("opens every directory a branch is in, so that the branch shows", () => {
    const directories = createClosedDirectories()("C:/repository", "remote");
    directories.set("origin", true);
    directories.set("origin/feature", true);
    directories.set("origin/feat", true);

    directories.openTo("origin/feature/search");

    assert.equal(directories.isClosed("origin"), false);
    assert.equal(directories.isClosed("origin/feature"), false);
    // feature is another directory than feat.
    assert.equal(directories.isClosed("origin/feat"), true);
  });

  it("tells the local and the remote directories apart, and those of each Repository", () => {
    const directoriesOf = createClosedDirectories();
    directoriesOf("C:/repository", "local").set("origin", true);

    assert.equal(directoriesOf("C:/repository", "remote").isClosed("origin"), false);
    assert.equal(directoriesOf("C:/other", "local").isClosed("origin"), false);
  });
});

describe("the directories of the Branches pane while it searches", () => {
  it("opens every one for a search, those the user closed too, and closes them again after it", () => {
    const directories = createPaneDirectories(createClosedDirectories());
    directories.of("C:/repository", "local", false).set("feature", true);

    assert.equal(directories.of("C:/repository", "local", true).isClosed("feature"), false);

    directories.searchEnded();
    assert.equal(directories.of("C:/repository", "local", false).isClosed("feature"), true);
  });

  it("keeps what the user closes during a search for that search alone", () => {
    const directories = createPaneDirectories(createClosedDirectories());
    directories.of("C:/repository", "local", true).set("bugfix", true);

    // Drawn again, as at another letter of the same search.
    assert.equal(directories.of("C:/repository", "local", true).isClosed("bugfix"), true);
    assert.equal(directories.of("C:/repository", "local", false).isClosed("bugfix"), false);

    directories.searchEnded();
    assert.equal(directories.of("C:/repository", "local", true).isClosed("bugfix"), false);
  });

  it("forgets the emptied directories the user closed by every branch of the group, not by those a search found", () => {
    const directories = createPaneDirectories(createClosedDirectories());
    directories.of("C:/repository", "local", false).set("feature", true);
    directories.of("C:/repository", "local", false).set("bugfix", true);

    directories.forgetEmpty("C:/repository", "local", ["feature/login", "main"]);

    assert.equal(directories.of("C:/repository", "local", false).isClosed("feature"), true);
    assert.equal(directories.of("C:/repository", "local", false).isClosed("bugfix"), false);
  });
});
