// Tests of which directories of the Branches pane stay closed (#487).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createClosedDirectories } from "./closed-directories.ts";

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

  it("tells the local and the remote directories apart, and those of each Repository", () => {
    const directoriesOf = createClosedDirectories();
    directoriesOf("C:/repository", "local").set("origin", true);

    assert.equal(directoriesOf("C:/repository", "remote").isClosed("origin"), false);
    assert.equal(directoriesOf("C:/other", "local").isClosed("origin"), false);
  });
});
