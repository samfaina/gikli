// Tests of the banner of an Operation in progress: which message it reads, which action is primary, and how it names its Repository.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { OperationAction, OperationInProgress, OperationKind } from "./core.ts";
import { bannerMessage, isResolving, operationNoun, primaryAction } from "./operation-banner-text.ts";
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

describe("the message of the banner", () => {
  it("says to resolve while files are in conflict, and to go on once none is", () => {
    assert.equal(bannerMessage(inConflict[1]!, null).key, "operationBannerResolve");
    assert.equal(bannerMessage(resolved[1]!, null).key, "operationBannerGoOn");
  });

  it("names the operation", () => {
    for (const kind of KINDS) {
      const { noun } = bannerMessage(half(kind, ["abort"]), null);
      assert.equal(noun, operationNoun(kind));
    }
  });

  it("names no Repository where the Project holds only one", () => {
    for (const operation of [...inConflict, ...resolved]) {
      const { key, values } = bannerMessage(operation, null);
      assert.ok(!key.endsWith("In"), `${operation.kind} takes the string without a Repository`);
      assert.deepEqual(values, {});
      assert.doesNotMatch(en[key], /\{repository\}/);
    }
  });

  it("names the Repository by its path in the Project where it holds several", () => {
    for (const operation of [...inConflict, ...resolved]) {
      const { key, values } = bannerMessage(operation, "api");
      assert.ok(key.endsWith("In"), `${operation.kind} takes the string with a Repository`);
      assert.deepEqual(values, { repository: "api" });
      assert.match(en[key], /\{repository\}/);
    }
  });
});
