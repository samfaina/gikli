// Tests of where the focus goes in the list of the Repository selector once its rows changed (#580).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { type ChoiceRow, focusAfter } from "./repository-focus.ts";

const added = (root: string): ChoiceRow => ({ group: "repositories", root, actions: ["choose", "take-out"] });
const found = (root: string): ChoiceRow => ({ group: "found", root, actions: ["add", "ignore"] });
const ignored = (root: string): ChoiceRow => ({ group: "ignored", root, actions: ["add", "stop-ignoring"] });

describe("where the focus goes in the list of the Repository selector once its rows changed", () => {
  it("stays on the same button while its row is in its group, wherever it is now", () => {
    const was = { group: "found", root: "b", action: "ignore" };

    assert.deepEqual(focusAfter(was, [found("b")], [found("a"), found("b")]), was);
  });

  it("goes to the same button of the row now in the place of the one that left", () => {
    const before = [found("a"), found("b"), found("c")];
    const after = [added("b"), found("a"), found("c")];

    assert.deepEqual(focusAfter({ group: "found", root: "b", action: "add" }, before, after), { group: "found", root: "c", action: "add" });
  });

  it("goes to the last row of the group when the last one left", () => {
    const before = [found("a"), found("b")];
    const after = [found("a"), ignored("b")];

    assert.deepEqual(focusAfter({ group: "found", root: "b", action: "ignore" }, before, after), { group: "found", root: "a", action: "ignore" });
  });

  it("does not follow a row to another group that has the same button", () => {
    const before = [ignored("b"), ignored("c")];
    const after = [found("b"), ignored("c")];

    assert.deepEqual(focusAfter({ group: "ignored", root: "b", action: "add" }, before, after), { group: "ignored", root: "c", action: "add" });
  });

  it("goes to the first button of a row that has not the same one", () => {
    const after = [{ group: "found", root: "b", actions: ["add"] }];

    assert.deepEqual(focusAfter({ group: "found", root: "a", action: "ignore" }, [found("a"), found("b")], after), {
      group: "found",
      root: "b",
      action: "add",
    });
  });

  it("goes to the first button of the list once the group is gone, and nowhere in an empty list", () => {
    const was = { group: "found", root: "b", action: "add" };
    const before = [added("a"), found("b")];

    assert.deepEqual(focusAfter(was, before, [added("a"), added("b")]), { group: "repositories", root: "a", action: "choose" });
    assert.equal(focusAfter(was, before, []), null);
  });
});
