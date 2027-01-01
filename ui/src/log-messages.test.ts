// Tests of which error the Log keeps and which goes, as its reads and the user's actions start and end in any order (#583).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createLogMessages } from "./log-messages.ts";

const said = () => createLogMessages<string>();

describe("the error of an action", () => {
  it("stays as a read starts and ends, which is what says then", () => {
    const log = said();

    log.actionFailed("checkout failed");
    log.reading("reading");
    assert.deepEqual(log.shown(), ["checkout failed"]);

    log.readEnded(null);
    assert.deepEqual(log.shown(), ["checkout failed"]);
  });

  it("stays when it comes while the log is read", () => {
    const log = said();

    log.reading("reading");
    log.actionFailed("no such commit");
    assert.deepEqual(log.shown(), ["no such commit"]);

    log.readEnded(null);
    assert.deepEqual(log.shown(), ["no such commit"]);
  });

  it("goes with the user's next action in the log, and the log says that it reads again", () => {
    const log = said();

    log.actionFailed("fetch failed");
    log.acted();
    log.reading("reading");

    assert.deepEqual(log.shown(), ["reading"]);
  });

  it("gives way to the error of that next action", () => {
    const log = said();

    log.actionFailed("fetch failed");
    log.acted();
    log.actionFailed("no such commit");

    assert.deepEqual(log.shown(), ["no such commit"]);
  });

  it("stays over what a log with no commit to list says, and over a search that goes on", () => {
    const log = said();

    log.actionFailed("no such commit");
    log.readEnded("no commits match");
    assert.deepEqual(log.shown(), ["no such commit", "no commits match"]);

    log.readEnded("searching");
    assert.deepEqual(log.shown(), ["no such commit", "searching"]);
  });
});

describe("the error of a read", () => {
  it("stays through the next read, which says under it that it reads, and goes once that one ends well", () => {
    const log = said();

    log.reading("reading");
    log.readFailed("unreadable");
    assert.deepEqual(log.shown(), ["unreadable"]);

    log.reading("reading");
    assert.deepEqual(log.shown(), ["unreadable", "reading"]);

    log.readEnded(null);
    assert.deepEqual(log.shown(), []);
  });

  it("does not go with an action of the user, which reads nothing", () => {
    const log = said();

    log.readFailed("unreadable");
    log.acted();

    assert.deepEqual(log.shown(), ["unreadable"]);
  });

  it("shows under the error of an action, which neither it nor the read that fails takes away", () => {
    const log = said();

    log.actionFailed("checkout failed");
    log.reading("reading");
    log.readFailed("unreadable");
    assert.deepEqual(log.shown(), ["checkout failed", "unreadable"]);

    log.acted();
    assert.deepEqual(log.shown(), ["unreadable"]);
  });
});

describe("what the log says of its read", () => {
  it("is that it reads, and then what the read found", () => {
    const log = said();

    log.readEnded("no commits");
    log.reading("reading");
    assert.deepEqual(log.shown(), ["reading"]);

    log.readEnded("no commits match");
    assert.deepEqual(log.shown(), ["no commits match"]);
  });

  it("is nothing once the log is cleared, with no error left for another Repository", () => {
    const log = said();

    log.actionFailed("checkout failed");
    log.readFailed("unreadable");
    log.clear();

    assert.deepEqual(log.shown(), []);
  });
});
