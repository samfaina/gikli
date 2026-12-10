// Tests of what the path to git shows when Settings open: a path typed and not saved stays until it is saved or cleared (#215).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { gitPathOnOpen } from "./git-path-draft.ts";

describe("what the path to git shows when Settings open", () => {
  it("shows the saved path the first time", () => {
    assert.deepEqual(gitPathOnOpen({ typed: "", shownSaved: null, saved: "C:\\Git\\bin\\git.exe" }), {
      value: "C:\\Git\\bin\\git.exe",
      unsaved: false,
    });
  });

  it("keeps a path the user typed and did not save", () => {
    assert.deepEqual(gitPathOnOpen({ typed: "D:\\tools\\git.exe", shownSaved: "", saved: null }), {
      value: "D:\\tools\\git.exe",
      unsaved: true,
    });
  });

  it("shows the saved path again once the user cleared the field", () => {
    assert.deepEqual(gitPathOnOpen({ typed: "  ", shownSaved: "C:\\Git\\bin\\git.exe", saved: "C:\\Git\\bin\\git.exe" }), {
      value: "C:\\Git\\bin\\git.exe",
      unsaved: false,
    });
  });

  it("does not take a path the user typed for unsaved once it is the one saved", () => {
    assert.deepEqual(gitPathOnOpen({ typed: "D:\\tools\\git.exe ", shownSaved: "", saved: "D:\\tools\\git.exe" }), {
      value: "D:\\tools\\git.exe",
      unsaved: false,
    });
  });
});
