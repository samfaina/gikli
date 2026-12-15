// Tests of the text of a notification: which string it takes and which Repository it names, by the rule of the Operation strip (#281).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Notification, NotificationKind, Repository } from "./core.ts";
import { en } from "./strings/en.ts";
import { notificationMessage } from "./notification-text.ts";

const repository = { root: "L:\\projects\\conflict-demo\\api" } as Repository;
const backup = { reference: "refs/gikli/backups/1", branch: "main", commit: "0123456789abcdef0123456789abcdef01234567" };
const stash = { name: "stash@{0}", message: "work in progress" } as never;

const KINDS: NotificationKind[] = [
  { kind: "hookNotFinished", repository, hook: "post-checkout" },
  { kind: "hookFailed", repository, hook: "post-checkout", output: "boom" },
  { kind: "branchesDeleted", repository, head: null, branches: [{ name: "a", commit: "c", upstream: null, unmerged: false }] },
  {
    kind: "branchesDeleted",
    repository,
    head: null,
    branches: [
      { name: "a", commit: "c", upstream: null, unmerged: false },
      { name: "b", commit: "d", upstream: null, unmerged: true },
    ],
  },
  { kind: "rebaseStopped", repository },
  { kind: "conflictsUnresolved", repository },
  { kind: "historyRewritten", repository, rewrite: "undoCommit", backup, head: null },
  { kind: "historyRewritten", repository, rewrite: "amend", backup, head: null },
  { kind: "historyRewritten", repository, rewrite: "dropLocalCommits", backup, head: null },
  { kind: "stashKept", repository, stash },
];

function messageOf(kind: NotificationKind, named: string | null) {
  const notification: Notification = { id: 1, project: "L:\\projects\\conflict-demo", kind, actions: [] };
  return notificationMessage(notification, named, 8);
}

describe("the text of a notification", () => {
  it("names no Repository where the Project holds only one", () => {
    for (const kind of KINDS) {
      const { key, values } = messageOf(kind, null);
      assert.ok(!key.endsWith("In"), `${kind.kind} takes the string without a Repository`);
      assert.ok(!("repository" in values) && !("root" in values), `${kind.kind} passes no Repository`);
      assert.doesNotMatch(en[key], /\{repository\}|\{root\}/);
    }
  });

  it("names the Repository by its path in the Project where it holds several", () => {
    for (const kind of KINDS) {
      const { key, values } = messageOf(kind, "api");
      assert.ok(key.endsWith("In"), `${kind.kind} takes the string with a Repository`);
      assert.equal(values.repository, "api");
      assert.doesNotMatch(en[key], /\{root\}/);
      assert.match(en[key], /\{repository\}/);
    }
  });

  it("takes the paired strings for a conflict", () => {
    assert.deepEqual(messageOf({ kind: "conflictsUnresolved", repository }, null), { key: "notificationConflictsUnresolved", values: {} });
    assert.deepEqual(messageOf({ kind: "conflictsUnresolved", repository }, "api"), {
      key: "notificationConflictsUnresolvedIn",
      values: { repository: "api" },
    });
  });

  it("lists the branches deleted, and the ones whose commits went with them", () => {
    const deleted = KINDS[3]!;
    assert.deepEqual(messageOf(deleted, null), {
      key: "notificationBranchesDeletedUnmerged",
      values: { branches: "a, b", unmerged: "b" },
    });
    assert.deepEqual(messageOf(KINDS[2]!, "api"), { key: "notificationBranchesDeletedIn", values: { branches: "a", repository: "api" } });
  });

  it("names the Backup of a history rewrite and the commit by its short hash", () => {
    assert.deepEqual(messageOf({ kind: "historyRewritten", repository, rewrite: "amend", backup: { ...backup, branch: null }, head: null }, null), {
      key: "notificationCommitAmended",
      values: { hash: "01234567", branch: "HEAD", backup: "refs/gikli/backups/1" },
    });
  });
});
