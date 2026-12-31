// Tests of the changes chosen in the list of the Repository selector, one after another (#580).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createRepositoryChanges } from "./repository-changes.ts";

/** Changes whose answers the test gives, with what the queue told, in order. */
function queue() {
  const told: string[] = [];
  const started: string[] = [];
  const answers = new Map<string, { resolve: (project: string) => void; reject: (error: unknown) => void }>();
  const changes = createRepositoryChanges<string>({
    waitingChanged: () => told.push("waiting"),
    made: (project, root, comesIntoView) => told.push(`${root} made ${project}${comesIntoView ? ", in view" : ""}`),
    failed: (error, root) => told.push(`${root} failed ${String(error)}`),
  });
  const choose = (root: string, adds = true) =>
    changes.choose(root, adds, () => {
      started.push(root);
      return new Promise((resolve, reject) => answers.set(root, { resolve, reject }));
    });
  /** Answers the change on the Repository at `root`, and lets what follows from it happen. */
  const answer = async (root: string, error?: string) => {
    const { resolve, reject } = answers.get(root)!;
    if (error === undefined) {
      resolve("project");
    } else {
      reject(error);
    }
    await settled();
  };
  const outcomes = () => told.filter((line) => line !== "waiting");
  return { changes, choose, answer, started, told, outcomes };
}

/** Once every promise that can go on has. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("the changes chosen in the Repository selector", () => {
  it("changes are made one at a time, in the order they were chosen", async () => {
    const { choose, answer, started, outcomes } = queue();
    choose("alpha");
    choose("beta", false);
    await settled();
    assert.deepEqual(started, ["alpha"]);

    await answer("alpha");
    assert.deepEqual(started, ["alpha", "beta"]);
    await answer("beta");
    assert.deepEqual(outcomes(), ["alpha made project, in view", "beta made project"]);
  });

  it("a Repository waits from the choice until its change is made or failed", async () => {
    const { changes, choose, answer } = queue();
    choose("alpha");
    choose("beta");
    await settled();
    assert.deepEqual([changes.waits("alpha"), changes.waits("beta"), changes.waits("gamma")], [true, true, false]);

    await answer("alpha", "gone");
    assert.deepEqual([changes.waits("alpha"), changes.waits("beta")], [false, true]);
    await answer("beta");
    assert.equal(changes.waits("beta"), false);
  });

  it("a change that fails says why and does not hold those after it", async () => {
    const { choose, answer, outcomes } = queue();
    choose("alpha");
    choose("beta");
    await settled();
    await answer("alpha", "gone");
    await answer("beta");
    assert.deepEqual(outcomes(), ["alpha failed gone", "beta made project, in view"]);
  });

  it("a Repository added before the user chose another does not come into view", async () => {
    const { changes, choose, answer, outcomes } = queue();
    choose("alpha");
    choose("beta");
    await settled();
    await answer("alpha");
    changes.viewChosen();
    await answer("beta");
    choose("gamma");
    await settled();
    await answer("gamma");
    assert.deepEqual(outcomes(), ["alpha made project, in view", "beta made project", "gamma made project, in view"]);
  });

  it("a change that cannot be shown says so and does not hold those after it", async () => {
    const failed: string[] = [];
    const shown: string[] = [];
    const changes = createRepositoryChanges<string>({
      waitingChanged: () => {},
      made: (project) => {
        if (project === "broken") {
          throw new Error("not drawn");
        }
        shown.push(project);
      },
      failed: (error, root) => failed.push(`${root}: ${(error as Error).message}`),
    });
    changes.choose("alpha", true, () => Promise.resolve("broken"));
    changes.choose("beta", true, () => Promise.resolve("fine"));
    await settled();
    assert.deepEqual(failed, ["alpha: not drawn"]);
    assert.deepEqual(shown, ["fine"]);
  });
});
