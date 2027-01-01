// Tests of which error the Log keeps and which goes, as its reads and the user's actions start and end in any order (#583).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createLogMessages } from "./log-messages.ts";

const said = () => createLogMessages<string>();

describe("the error of an action", () => {
  it("stays as a read goes on and ends, and says that it reads under it", () => {
    const log = said();

    log.actionFailed("checkout failed");
    log.readShows("reading");
    assert.deepEqual(log.shown(), ["checkout failed", "reading"]);

    log.readEnded(null);
    log.readShows(null);
    assert.deepEqual(log.shown(), ["checkout failed"]);
  });

  it("stays when it comes while the log is read", () => {
    const log = said();

    log.readShows("reading");
    log.actionFailed("no such commit");
    assert.deepEqual(log.shown(), ["no such commit", "reading"]);

    log.readEnded(null);
    log.readShows(null);
    assert.deepEqual(log.shown(), ["no such commit"]);
  });

  it("goes with the user's next action in the log, and the log says that it reads again", () => {
    const log = said();

    log.actionFailed("fetch failed");
    log.acted();
    log.readShows("reading");

    assert.deepEqual(log.shown(), ["reading"]);
  });

  it("gives way to the error of that next action", () => {
    const log = said();

    log.actionFailed("fetch failed");
    log.acted();
    log.actionFailed("no such commit");

    assert.deepEqual(log.shown(), ["no such commit"]);
  });

  it("keeps the words of a read until the signal takes them away, though a read failed or ended meanwhile", () => {
    const log = said();

    log.readShows("reading");
    log.readFailed("could not read");
    assert.deepEqual(log.shown(), ["could not read", "reading"]);

    // A search goes on with nothing found, page after page.
    log.readEnded(null);
    log.readEnded(null);
    assert.deepEqual(log.shown(), ["reading"]);

    log.readShows(null);
    assert.deepEqual(log.shown(), []);
  });

  it("stays over what a log with no commit to list says, and over a search that goes on", () => {
    const log = said();

    log.actionFailed("no such commit");
    log.readEnded("no commits match");
    assert.deepEqual(log.shown(), ["no such commit", "no commits match"]);

    log.readShows("searching");
    assert.deepEqual(log.shown(), ["no such commit", "searching"]);
  });
});

describe("the error of a read", () => {
  it("stays through the next read, which says under it that it reads, and goes once that one ends well", () => {
    const log = said();

    log.readShows("reading");
    log.readFailed("unreadable");
    log.readShows(null);
    assert.deepEqual(log.shown(), ["unreadable"]);

    log.readShows("reading");
    assert.deepEqual(log.shown(), ["unreadable", "reading"]);

    log.readEnded(null);
    log.readShows(null);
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
    log.readShows("reading");
    log.readFailed("unreadable");
    log.readShows(null);
    assert.deepEqual(log.shown(), ["checkout failed", "unreadable"]);

    log.acted();
    assert.deepEqual(log.shown(), ["unreadable"]);
  });
});

describe("what the log says of its read", () => {
  it("is what the read before found until the words of the next one show, and then what that one found", () => {
    const log = said();

    log.readEnded("no commits");
    assert.deepEqual(log.shown(), ["no commits"]);

    log.readShows("reading");
    assert.deepEqual(log.shown(), ["reading"]);

    log.readEnded("no commits match");
    log.readShows(null);
    assert.deepEqual(log.shown(), ["no commits match"]);
  });

  it("is what the read before found again when the words go with nothing read", () => {
    const log = said();

    log.readEnded("no commits");
    log.readShows("reading");
    log.readShows(null);

    assert.deepEqual(log.shown(), ["no commits"]);
  });

  it("is nothing once the log is cleared, with no error left for another Repository", () => {
    const log = said();

    log.actionFailed("checkout failed");
    log.readFailed("unreadable");
    log.clear();

    assert.deepEqual(log.shown(), []);
  });
});
