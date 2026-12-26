// Tests of the banner of an Operation in progress: what its words say, which action is primary, and how it names its Repository.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { OperationAction, OperationInProgress, OperationKind } from "./core.ts";
import { bannerName, bannerWords, countShows, isResolving, primaryAction, type Words } from "./operation-banner-text.ts";
import { en } from "./strings/en.ts";

const KINDS: OperationKind[] = ["merge", "rebase", "revert", "cherryPick"];

function half(kind: OperationKind, actions: OperationAction[]): OperationInProgress {
  return { kind, actions, source: "other", target: "main", step: null };
}

const inConflict: OperationInProgress[] = [
  half("merge", ["resolve", "abort"]),
  half("rebase", ["resolve", "skip", "abort"]),
  half("revert", ["resolve", "skip", "abort"]),
  half("cherryPick", ["resolve", "skip", "abort"]),
];

const resolved: OperationInProgress[] = [
  half("merge", ["commitMerge", "abort"]),
  half("rebase", ["continue", "skip", "abort"]),
  half("revert", ["continue", "skip", "abort"]),
  half("cherryPick", ["continue", "skip", "abort"]),
];

describe("a read of the changes", () => {
  it("shows its count while files are in conflict, or that it is not known any more", () => {
    assert.equal(countShows(inConflict[0]!, 2), true);
    assert.equal(countShows(inConflict[0]!, null), true);
  });

  it("shows nothing when it finds none before the operation is read again, which may be over", () => {
    assert.equal(countShows(inConflict[0]!, 0), false);
  });

  it("shows nothing once no file is in conflict, which the operation says", () => {
    assert.equal(countShows(resolved[0]!, 0), false);
    assert.equal(countShows(resolved[0]!, 1), false);
  });
});

describe("the primary action of the banner", () => {
  it("is Resolve while files are in conflict, whatever the operation", () => {
    for (const operation of inConflict) {
      assert.equal(primaryAction(operation), "resolve");
      assert.equal(isResolving(operation), true);
    }
  });

  it("is the step that ends the merge, or Continue, once no file is in conflict", () => {
    assert.equal(primaryAction(resolved[0]!), "commitMerge");
    for (const operation of resolved.slice(1)) {
      assert.equal(primaryAction(operation), "continue");
      assert.equal(isResolving(operation), false);
    }
  });

  it("is never Skip Commit or Abort", () => {
    for (const operation of [...inConflict, ...resolved]) {
      assert.ok(!["skip", "abort"].includes(primaryAction(operation)!), operation.kind);
    }
  });
});

/** The text of `words`, as the UI fills it in. */
function read({ key, values }: Words): string {
  return en[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? assert.fail(`${key} has no ${name}`));
}

const rebase: OperationInProgress = {
  kind: "rebase",
  actions: ["resolve", "skip", "abort"],
  source: "feature/tls",
  target: "main",
  step: { number: 4, total: 12 },
};

describe("the bullet of the banner", () => {
  it("says the operation and its step, whole and in short", () => {
    const { bullet, shortBullet } = bannerWords(rebase, 2);
    assert.equal(read(bullet), "Rebasing 4 of 12");
    assert.equal(read(shortBullet), "Rebasing 4/12");
  });

  it("says the operation alone where it has no step", () => {
    const said = KINDS.map((kind) => bannerWords(half(kind, ["abort"]), 0));
    assert.deepEqual(said.map(({ bullet }) => read(bullet)), ["Merging", "Rebasing", "Reverting", "Cherry-picking"]);
    assert.deepEqual(said.map(({ shortBullet }) => read(shortBullet)), ["Merging", "Rebasing", "Reverting", "Cherry-picking"]);
  });
});

describe("the names in the banner", () => {
  const names = (kind: OperationKind, source: string | null, target: string | null): string | null => {
    const { names: said } = bannerWords({ ...rebase, kind, source, target }, 2);
    return said === null ? null : read(said);
  };

  it("say what goes onto what, or into it for a merge", () => {
    assert.equal(names("rebase", "feature/tls", "main"), "feature/tls onto main");
    assert.equal(names("cherryPick", "0440144", "main"), "0440144 onto main");
    assert.equal(names("merge", "feature/tls", "main"), "feature/tls into main");
  });

  it("say the one there is where git does not keep the other, and nothing with neither", () => {
    assert.equal(names("merge", null, "main"), "into main");
    assert.equal(names("rebase", null, "main"), "onto main");
    assert.equal(names("rebase", "feature/tls", null), "feature/tls");
    assert.equal(names("rebase", null, null), null);
  });
});

describe("the files in conflict in the banner", () => {
  const files = (operation: OperationInProgress, count: number | null): string[] => {
    const { files: whole, shortFiles } = bannerWords(operation, count);
    return [read(whole), read(shortFiles)];
  };

  it("are counted, whole and in short", () => {
    assert.deepEqual(files(rebase, 1), ["1 file in conflict", "1 conflict"]);
    assert.deepEqual(files(rebase, 2), ["2 files in conflict", "2 conflicts"]);
  });

  it("are said without a number while the changes, read apart, do not have them", () => {
    assert.deepEqual(files(rebase, null), ["files in conflict", "conflicts"]);
    assert.deepEqual(files(rebase, 0), ["files in conflict", "conflicts"]);
  });

  it("are none once resolving them is no longer the next step, whatever the last read of the changes had", () => {
    for (const operation of resolved) {
      assert.deepEqual(files(operation, 2), ["no file in conflict", "no conflicts"]);
    }
  });
});

describe("the name of the banner", () => {
  const name = (operation: OperationInProgress, repository: string | null): string => {
    const words = bannerWords(operation, 2);
    return bannerName(words, repository).map(read).join(", ");
  };

  it("says all of it whole, whatever shows", () => {
    assert.equal(name(rebase, null), "Rebasing 4 of 12, feature/tls onto main, 2 files in conflict");
    assert.equal(name({ ...rebase, source: null, target: null, step: null }, null), "Rebasing, 2 files in conflict");
  });

  it("names the Repository by its path in the Project where it holds several", () => {
    assert.equal(name(rebase, "api"), "Repository api, Rebasing 4 of 12, feature/tls onto main, 2 files in conflict");
  });
});
