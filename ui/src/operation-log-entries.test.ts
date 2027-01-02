// Tests of what the Operation Log shows while a Project is chosen, and of the bookkeeping by id that a read, an event and a clear
// share whatever the filter hides (#303).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { LoggedAction, OperationLogEntry } from "./core.ts";
import { createLogEntries as createEntries } from "./operation-log-entries.ts";
import { belongsToProject, type FilterProject } from "./operation-log-filter.ts";

const createLogEntries = (limit: number) => createEntries(limit, belongsToProject);

const entry = (id: number, folder: string, said: Partial<OperationLogEntry> = {}): OperationLogEntry => ({
  id,
  folder,
  args: ["status"],
  exitCode: 0,
  stdout: "",
  stderr: "",
  error: null,
  cancelled: false,
  startedAt: 0,
  duration: 1,
  readOnly: false,
  failed: false,
  action: null,
  ...said,
});

const read = (id: number): OperationLogEntry => entry(id, "C:\\work\\acme", { readOnly: true });
const change = (id: number): OperationLogEntry => entry(id, "C:\\work\\acme");
const failedRead = (id: number): OperationLogEntry => entry(id, "C:\\work\\acme", { readOnly: true, failed: true });
const appendAll = (log: ReturnType<typeof createLogEntries>, ...entries: OperationLogEntry[]): void => {
  entries.forEach((each) => log.append(each));
};

const IGNORED = { added: false };
const acme: FilterProject = { folder: "C:\\work\\acme", roots: ["C:\\work\\acme"] };
const docs: FilterProject = { folder: "C:\\work\\docs", roots: [] };
const ids = (entries: OperationLogEntry[]): number[] => entries.map(({ id }) => id);

describe("what the Operation Log shows", () => {
  it("shows every entry while no Project is chosen, those of no open Project too", () => {
    const log = createLogEntries(1000);
    log.append(entry(1, "C:\\work\\acme"));
    log.append(entry(2, "C:\\Users\\me\\AppData\\Local\\Temp"));
    assert.deepEqual(ids(log.visible()), [1, 2]);
  });

  it("shows only the entries of the Project chosen, and every entry again once it is not", () => {
    const log = createLogEntries(1000);
    log.append(entry(1, "C:\\work\\acme"));
    log.append(entry(2, "C:\\work\\docs\\guide"));
    log.append(entry(3, "C:\\Users\\me\\AppData\\Local\\Temp"));
    log.filterBy(acme);
    assert.deepEqual(ids(log.visible()), [1]);
    log.filterBy(docs);
    assert.deepEqual(ids(log.visible()), [2]);
    log.filterBy(null);
    assert.deepEqual(ids(log.visible()), [1, 2, 3]);
  });

  it("shows under each Project an entry that belongs to several", () => {
    const log = createLogEntries(1000);
    log.append(entry(1, "C:\\shared\\repo"));
    log.filterBy({ folder: "C:\\work\\a", roots: ["C:\\shared\\repo"] });
    assert.deepEqual(ids(log.visible()), [1]);
    log.filterBy({ folder: "C:\\work\\b", roots: ["C:\\shared\\repo"] });
    assert.deepEqual(ids(log.visible()), [1]);
  });

  it("follows the Repositories of the Project at once when the filter is set again with them changed", () => {
    const log = createLogEntries(1000);
    log.append(entry(1, "C:\\work\\acme\\api"));
    log.append(entry(2, "D:\\other\\lib"));
    log.filterBy({ folder: "C:\\work\\acme", roots: [] });
    assert.deepEqual(ids(log.visible()), [1]);
    log.filterBy({ folder: "C:\\work\\acme", roots: ["D:\\other\\lib"] });
    assert.deepEqual(ids(log.visible()), [1, 2]);
  });
});

describe("what an entry that arrives does", () => {
  it("is shown when it belongs to the Project chosen, with nothing dropped", () => {
    const log = createLogEntries(1000);
    log.filterBy(acme);
    assert.deepEqual(log.append(entry(1, "C:\\work\\acme")), { added: true, shown: true, dropped: null });
  });

  it("stays hidden when it belongs to another Project, and is kept for when the filter changes", () => {
    const log = createLogEntries(1000);
    log.filterBy(acme);
    assert.deepEqual(log.append(entry(1, "C:\\work\\docs")), { added: true, shown: false, dropped: null });
    assert.deepEqual(ids(log.visible()), []);
    log.filterBy(docs);
    assert.deepEqual(ids(log.visible()), [1]);
  });

  it("is ignored when the log already has it, or has cleared it", () => {
    const log = createLogEntries(1000);
    log.append(entry(5, "C:\\work\\acme"));
    assert.deepEqual(log.append(entry(5, "C:\\work\\acme")), IGNORED);
    assert.deepEqual(log.append(entry(4, "C:\\work\\acme")), IGNORED);
    log.clear(10);
    assert.deepEqual(log.append(entry(9, "C:\\work\\acme")), IGNORED);
    assert.deepEqual(log.append(entry(10, "C:\\work\\acme")), { added: true, shown: true, dropped: null });
  });

  it("is ignored by the id of an entry the filter hides: the bookkeeping is of the whole log", () => {
    const log = createLogEntries(1000);
    log.filterBy(acme);
    log.append(entry(7, "C:\\work\\docs"));
    assert.deepEqual(log.append(entry(7, "C:\\work\\docs")), IGNORED);
    assert.deepEqual(log.append(entry(6, "C:\\work\\acme")), IGNORED);
  });
});

describe("the limits of the whole log", () => {
  it("keeps the last entries of the whole log, whatever the filter shows", () => {
    const log = createLogEntries(3);
    log.filterBy(acme);
    log.append(entry(1, "C:\\work\\acme"));
    log.append(entry(2, "C:\\work\\docs"));
    log.append(entry(3, "C:\\work\\docs"));
    // Entry 1 goes with the limit: it was shown, so the view drops it, though the new entry stays hidden.
    assert.deepEqual(log.append(entry(4, "C:\\work\\docs")), { added: true, shown: false, dropped: 0 });
    assert.deepEqual(ids(log.visible()), []);
    log.filterBy(null);
    assert.deepEqual(ids(log.visible()), [2, 3, 4]);
  });

  it("says that an entry dropped by the limit was one the view shows", () => {
    const log = createLogEntries(2);
    log.filterBy(acme);
    log.append(entry(1, "C:\\work\\acme"));
    log.append(entry(2, "C:\\work\\acme"));
    assert.deepEqual(log.append(entry(3, "C:\\work\\acme")), { added: true, shown: true, dropped: 0 });
    assert.deepEqual(ids(log.visible()), [2, 3]);
  });

  it("does not say so for an entry the view never showed", () => {
    const log = createLogEntries(2);
    log.filterBy(acme);
    log.append(entry(1, "C:\\work\\docs"));
    log.append(entry(2, "C:\\work\\acme"));
    assert.deepEqual(log.append(entry(3, "C:\\work\\acme")), { added: true, shown: true, dropped: null });
  });
});

describe("the limit of reads and the one of the other commands", () => {
  it("drop each the oldest of its own kind", () => {
    const log = createLogEntries(2);
    appendAll(log, change(1), read(2), read(3), read(4));
    assert.deepEqual(ids(log.visible()), [1, 3, 4]);
    appendAll(log, change(5), change(6));
    assert.deepEqual(ids(log.visible()), [3, 4, 5, 6]);
  });

  it("count a read that failed with the other commands", () => {
    const log = createLogEntries(2);
    appendAll(log, failedRead(1), read(2), read(3), read(4));
    assert.deepEqual(ids(log.visible()), [1, 3, 4]);
    appendAll(log, change(5), change(6));
    assert.deepEqual(ids(log.visible()), [3, 4, 5, 6]);
  });

  it("say where, among the entries that show, the one dropped was", () => {
    const log = createLogEntries(2);
    log.filterBy(acme);
    appendAll(log, change(1), entry(2, "C:\\work\\docs"), read(3), read(4));
    assert.deepEqual(log.append(read(5)), { added: true, shown: true, dropped: 1 });
    assert.deepEqual(ids(log.visible()), [1, 4, 5]);
  });

  it("hold when a read of the log arrives after entries that dropped some of it", () => {
    const log = createLogEntries(2);
    appendAll(log, read(5), read(6), read(7));
    assert.equal(log.merge([change(1), read(2), change(3), change(4), read(5)]), true);
    assert.deepEqual(ids(log.visible()), [3, 4, 6, 7]);
    assert.equal(log.merge([read(2), change(3)]), false);
  });

  it("start again with a clear, also for a read of the log taken before it", () => {
    const log = createLogEntries(2);
    appendAll(log, change(1), read(2), read(3));
    log.clear(4);
    appendAll(log, read(4));
    assert.equal(log.merge([change(1), read(2), read(3)]), false);
    assert.deepEqual(ids(log.visible()), [4]);
    appendAll(log, read(5), change(6), change(7), read(8));
    assert.deepEqual(ids(log.visible()), [5, 6, 7, 8]);
  });
});

describe("an action that changes", () => {
  const running: LoggedAction = { id: 1, folder: "C:\\work\\acme", ended: false, kind: "push", branch: null, remote: "origin", remoteBranch: "main" };
  const done: LoggedAction = { ...running, branch: "main", ended: true };
  const of = (id: number, action: LoggedAction): OperationLogEntry => entry(id, "C:\\work\\acme", { action });
  const actions = (entries: OperationLogEntry[]): (LoggedAction | null)[] => entries.map(({ action }) => action);

  it("is as it is now on every command of it, and on no other", () => {
    const log = createLogEntries(1000);
    const other: LoggedAction = { id: 2, folder: null, ended: false, kind: "testGit", path: "git" };
    appendAll(log, of(1, running), of(2, other), of(3, running), change(4));
    log.changeAction(done);
    assert.deepEqual(actions(log.visible()), [done, other, done, null]);
  });

  it("is as it is now on the commands a late read of the log brings", () => {
    const log = createLogEntries(1000);
    appendAll(log, of(5, running));
    log.changeAction(done);
    log.merge([of(3, running), of(4, running)]);
    assert.deepEqual(actions(log.visible()), [done, done, done]);
  });
});

describe("a read of the log", () => {
  it("puts the older entries before those that arrived as events, once, and says it changed what shows", () => {
    const log = createLogEntries(1000);
    log.filterBy(acme);
    log.append(entry(5, "C:\\work\\acme"));
    assert.equal(log.merge([entry(3, "C:\\work\\acme"), entry(4, "C:\\work\\docs"), entry(5, "C:\\work\\acme")]), true);
    assert.deepEqual(ids(log.visible()), [3, 5]);
    assert.equal(log.merge([entry(3, "C:\\work\\acme")]), false);
  });

  it("does not bring back what was cleared", () => {
    const log = createLogEntries(1000);
    log.clear(4);
    log.merge([entry(2, "C:\\work\\acme"), entry(3, "C:\\work\\acme"), entry(4, "C:\\work\\acme")]);
    assert.deepEqual(ids(log.visible()), [4]);
  });

  it("keeps no more than the limit, the newest", () => {
    const log = createLogEntries(2);
    log.merge([entry(1, "C:\\work\\acme"), entry(2, "C:\\work\\acme"), entry(3, "C:\\work\\acme")]);
    assert.deepEqual(ids(log.visible()), [2, 3]);
  });

  it("keeps the entries the filter hides, for when it changes", () => {
    const log = createLogEntries(1000);
    log.filterBy(acme);
    log.merge([entry(1, "C:\\work\\docs"), entry(2, "C:\\work\\acme")]);
    assert.deepEqual(ids(log.visible()), [2]);
    log.filterBy(null);
    assert.deepEqual(ids(log.visible()), [1, 2]);
  });
});

describe("clearing the log", () => {
  it("empties the whole log whatever the filter, the entries it hides too", () => {
    const log = createLogEntries(1000);
    log.append(entry(1, "C:\\work\\acme"));
    log.append(entry(2, "C:\\work\\docs"));
    log.filterBy(acme);
    assert.equal(log.clear(3), true);
    assert.deepEqual(ids(log.visible()), []);
    log.filterBy(null);
    assert.deepEqual(ids(log.visible()), []);
  });

  it("says whether it dropped anything", () => {
    const log = createLogEntries(1000);
    assert.equal(log.clear(5), false);
    log.append(entry(6, "C:\\work\\acme"));
    assert.equal(log.clear(6), false);
    assert.equal(log.clear(7), true);
  });
});
