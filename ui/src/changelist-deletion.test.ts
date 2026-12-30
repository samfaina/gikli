// Tests of deleting a Changelist: when gikli asks first, what the question says is lost, and when it asks again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { changelistDeletion, deletionAsks, deletionExplanation } from "./changelist-deletion.ts";
import type { Changelist } from "./core.ts";
import { en } from "./strings/en.ts";

/** The text of the question about a Changelist with what is in `written`, with changes unless `empty`. */
function said(written: { description?: string; comment?: string }, empty = false): string {
  const list = { description: written.description ?? null, comment: written.comment ?? null, group: { nodes: empty ? [] : [CHANGE] } };
  return deletionExplanation(list)
    .map((key) => en[key])
    .join(" ");
}

/** A change of a Changelist, of which only that it is there counts. */
const CHANGE = { kind: "folder" as const, path: "src", hasChanges: true, children: [] };

describe("when deleting a Changelist asks first", () => {
  it("asks where it has a description or a comment, which are lost with it", () => {
    assert.equal(deletionAsks({ description: "Work on the cart", comment: null }), true);
    assert.equal(deletionAsks({ description: null, comment: "Show the item count" }), true);
    assert.equal(deletionAsks({ description: "Work on the cart", comment: "Show the item count" }), true);
  });

  it("does not ask where it has neither", () => {
    assert.equal(deletionAsks({ description: null, comment: null }), false);
  });
});

describe("what the question says is lost", () => {
  it("is only the description where the Changelist has no comment", () => {
    assert.equal(said({ description: "Work on the cart" }), "Its description is lost. Its changes go to the Active changelist.");
  });

  it("is only the comment where the Changelist has no description", () => {
    assert.equal(said({ comment: "Show the item count" }), "Its comment is lost. Its changes go to the Active changelist.");
  });

  it("is both where the Changelist has both", () => {
    assert.equal(
      said({ description: "Work on the cart", comment: "Show the item count" }),
      "Its description and its comment are lost. Its changes go to the Active changelist.",
    );
  });

  it("says nothing about the changes of an empty Changelist", () => {
    assert.equal(said({ description: "Work on the cart" }, true), "Its description is lost.");
    assert.equal(said({ comment: "Show the item count" }, true), "Its comment is lost.");
    assert.equal(said({ description: "a", comment: "b" }, true), "Its description and its comment are lost.");
  });
});

function changelist(written: Partial<Changelist> = {}): Changelist {
  return { id: "feature", name: "Feature", description: null, comment: null, active: false, group: { changes: [], nodes: [] }, ...written };
}

/**
 * Deleting with a core that holds `now`, which the test can change while a question is open, and that deletes it only as the user
 * saw it, and a user who answers each question with the next of `answers`. It notes what was asked about and what was deleted.
 */
function deleting(now: Changelist, ...answers: (boolean | (() => boolean))[]) {
  const core = { now };
  const asked: Changelist[] = [];
  /** For each question, whether it was said that the Changelist is not as it was shown. */
  const again: boolean[] = [];
  const deleted: string[] = [];
  const remove = changelistDeletion({
    ask: async (list, changed) => {
      asked.push(list);
      again.push(changed);
      const answer = answers.shift();
      assert.notEqual(answer, undefined, "asked more than the test answers");
      return typeof answer === "function" ? answer() : answer!;
    },
    delete: async (id, seen) => {
      if (seen.description !== core.now.description || seen.comment !== core.now.comment) {
        return core.now;
      }
      deleted.push(id);
      return undefined;
    },
  });
  return { core, asked, again, deleted, remove };
}

describe("deleting a Changelist", () => {
  it("is done at once where the Changelist has no description and no comment", async () => {
    const { asked, deleted, remove } = deleting(changelist());
    await remove(changelist());
    assert.deepEqual(asked, []);
    assert.deepEqual(deleted, ["feature"]);
  });

  it("asks where something was written in it since it was drawn, saying that it changed", async () => {
    const commented = changelist({ comment: "Show the item count" });
    const { asked, again, deleted, remove } = deleting(commented, false);
    await remove(changelist());
    assert.deepEqual(asked, [commented]);
    assert.deepEqual(again, [true]);
    assert.deepEqual(deleted, []);
  });

  it("waits for the user to confirm where it has something to lose, and Cancel leaves it", async () => {
    const list = changelist({ comment: "Show the item count" });
    const { asked, again, deleted, remove } = deleting(list, false);
    await remove(list);
    assert.deepEqual(asked, [list]);
    assert.deepEqual(again, [false]);
    assert.deepEqual(deleted, []);
  });

  it("is done once the user confirmed", async () => {
    const list = changelist({ comment: "Show the item count" });
    const { asked, deleted, remove } = deleting(list, true);
    await remove(list);
    assert.equal(asked.length, 1);
    assert.deepEqual(deleted, ["feature"]);
  });

  for (const written of ["description", "comment"] as const) {
    it(`asks again, with what it is now, where the ${written} changed while the question was open`, async () => {
      const list = changelist({ [written]: "as asked about" });
      const changed = changelist({ [written]: "written meanwhile" });
      const { core, asked, again, deleted, remove } = deleting(
        list,
        () => {
          core.now = changed;
          return true;
        },
        false,
      );
      await remove(list);
      assert.deepEqual(asked, [list, changed]);
      // The same words would else come back, as where only the text changed, and pass for a click that missed.
      assert.deepEqual(again, [false, true]);
      assert.deepEqual(deleted, []);
    });
  }

  it("is done once the user confirmed what it is now", async () => {
    const list = changelist({ description: "Work on the cart" });
    const commented = changelist({ description: "Work on the cart", comment: "Show the item count" });
    const { asked, deleted, remove } = deleting(commented, true, true);
    await remove(list);
    assert.deepEqual(asked, [list, commented]);
    assert.deepEqual(deleted, ["feature"]);
  });

  it("is done without asking again where nothing is left to lose", async () => {
    const list = changelist({ comment: "Show the item count" });
    const { asked, deleted, remove } = deleting(changelist(), true);
    await remove(list);
    assert.equal(asked.length, 1);
    assert.deepEqual(deleted, ["feature"]);
  });

  it("asks once where Delete is pressed again before it ended, and again after", async () => {
    const list = changelist({ comment: "Show the item count" });
    const { asked, remove } = deleting(list, false, false);
    await Promise.all([remove(list), remove(list)]);
    assert.equal(asked.length, 1);
    await remove(list);
    assert.equal(asked.length, 2);
  });
});
