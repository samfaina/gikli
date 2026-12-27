// Tests of whether the Log leaves out a commit the user acted on, whatever happens to the log meanwhile (#545).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isLeftOut, type SoughtCommit } from "./left-out.ts";

/** A log asked for with `asked`, whose reads and answers from the core the test ends when it wants. */
function logAskedFor(asked: string) {
  const log = {
    asked: asked as string | null,
    read: false,
    toTheEnd: true,
    reading: null as Promise<unknown> | null,
    /** What the core was asked: whether the log asked for excludes the commit. */
    questions: [] as { asked: string; answer: (excluded: boolean) => void }[],
    /** The pages being read to find the commit. */
    searches: [] as ((value?: unknown) => void)[],
  };
  const commit: SoughtCommit<string> = {
    asked: () => log.asked,
    isRead: () => log.read,
    reading: () => log.reading,
    isExcluded: (by) => new Promise((resolve) => log.questions.push({ asked: by, answer: resolve })),
    find: () => new Promise((resolve) => log.searches.push(resolve)),
    isReadToTheEnd: () => log.toTheEnd,
  };
  /** Starts a read of the log. The result ends it, with the commit among its rows or not. */
  const startRead = (): ((read: boolean) => void) => {
    let end = (): void => {};
    log.read = false;
    log.reading = new Promise<void>((resolve) => (end = resolve));
    return (read) => {
      log.read = read;
      log.reading = null;
      end();
    };
  };
  return { log, commit, startRead };
}

/** Lets what waits on an answer go on. */
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe("whether the log leaves out a commit the user acted on", () => {
  it("does not while the commit is among those read, and asks the core nothing", async () => {
    const { log, commit } = logAskedFor("every branch");
    log.read = true;

    assert.equal(await isLeftOut(commit), false);
    assert.equal(log.questions.length, 0);
  });

  it("waits for the read under way, which may bring it", async () => {
    const { log, commit, startRead } = logAskedFor("every branch");
    const endRead = startRead();

    const leftOut = isLeftOut(commit);
    await settle();
    assert.equal(log.questions.length, 0, "nothing asked while the read may bring it");
    endRead(true);

    assert.equal(await leftOut, false);
  });

  it("does when the branches, the search or a collapsed merge exclude it, without looking for it", async () => {
    const { log, commit } = logAskedFor("a branch without it");

    const leftOut = isLeftOut(commit);
    await settle();
    log.questions[0]?.answer(true);

    assert.equal(await leftOut, true);
    assert.equal(log.searches.length, 0);
  });

  it("looks for one nothing excludes, and does when the log ends without it, as once its branch is deleted", async () => {
    const { log, commit } = logAskedFor("every branch");

    const leftOut = isLeftOut(commit);
    await settle();
    log.questions[0]?.answer(false);
    await settle();
    log.searches[0]?.();

    assert.equal(await leftOut, true);
  });

  it("does not when the commit comes in a later page", async () => {
    const { log, commit } = logAskedFor("every branch");

    const leftOut = isLeftOut(commit);
    await settle();
    log.questions[0]?.answer(false);
    await settle();
    log.read = true;
    log.searches[0]?.();

    assert.equal(await leftOut, false);
  });

  it("does not say so when a page fails, as the commit may be further down", async () => {
    const { log, commit } = logAskedFor("every branch");
    log.toTheEnd = false;

    const leftOut = isLeftOut(commit);
    await settle();
    log.questions[0]?.answer(false);
    await settle();
    log.searches[0]?.();

    assert.equal(await leftOut, false);
  });

  it("asks again when the user filters the log by something else before the core answers", async () => {
    const { log, commit, startRead } = logAskedFor("a branch without it");

    const leftOut = isLeftOut(commit);
    await settle();
    log.asked = "every branch";
    const endRead = startRead();
    log.questions[0]?.answer(true);
    await settle();
    endRead(true);

    assert.equal(await leftOut, false, "the log now asked for shows it");
  });

  it("asks again when the user filters the log by something else while it looks for the commit", async () => {
    const { log, commit, startRead } = logAskedFor("every branch");

    const leftOut = isLeftOut(commit);
    await settle();
    log.questions[0]?.answer(false);
    await settle();
    log.asked = "a branch without it";
    const endRead = startRead();
    log.searches[0]?.();
    await settle();
    endRead(false);
    await settle();
    assert.equal(log.questions[1]?.asked, "a branch without it");
    log.questions[1]?.answer(true);

    assert.equal(await leftOut, true);
  });

  it("looks again when a Refresh overtakes the read it looks in", async () => {
    const { log, commit, startRead } = logAskedFor("every branch");

    const leftOut = isLeftOut(commit);
    await settle();
    log.questions[0]?.answer(false);
    await settle();
    const endRead = startRead();
    log.searches[0]?.();
    await settle();
    endRead(false);
    await settle();
    log.questions[1]?.answer(false);
    await settle();
    log.searches[1]?.();

    assert.equal(await leftOut, true, "the log read again ends without it");
  });

  it("does, and looks no further, once the log closes or shows another Repository", async () => {
    const duringRead = logAskedFor("every branch");
    const endRead = duringRead.startRead();
    const first = isLeftOut(duringRead.commit);
    await settle();
    duringRead.log.asked = null;
    endRead(false);
    assert.equal(await first, true);
    assert.equal(duringRead.log.questions.length, 0);

    const duringQuestion = logAskedFor("every branch");
    const second = isLeftOut(duringQuestion.commit);
    await settle();
    duringQuestion.log.asked = null;
    duringQuestion.log.questions[0]?.answer(false);
    assert.equal(await second, true);
    assert.equal(duringQuestion.log.searches.length, 0);
  });
});
