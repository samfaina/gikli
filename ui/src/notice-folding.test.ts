// Tests of when a notification folds into the count of the foot, and of what the count holds (#529).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { noticeFolding, type NoticeFolding } from "./notice-folding.ts";

/** A folding with a clock the test moves, in sight from the start, and the ids in the order they folded. */
function folding(): { notices: NoticeFolding; pass: (ms: number) => void; told: number[] } {
  let now = 0;
  let timers: { at: number; run: () => void }[] = [];
  const told: number[] = [];
  const notices = noticeFolding(
    {
      now: () => now,
      after: (ms, run) => {
        const timer = { at: now + ms, run };
        timers.push(timer);
        return () => {
          timers = timers.filter((other) => other !== timer);
        };
      },
    },
    (id) => told.push(id),
  );
  notices.inSight(true);
  const pass = (ms: number): void => {
    const end = now + ms;
    for (;;) {
      const next = timers.filter(({ at }) => at <= end).sort((first, second) => first.at - second.at)[0];
      if (next === undefined) {
        break;
      }
      timers = timers.filter((other) => other !== next);
      now = Math.max(now, next.at);
      next.run();
    }
    now = end;
  };
  return { notices, pass, told };
}

describe("when a notification folds", () => {
  it("folds news into the count after 6 s in view", () => {
    const { notices, pass, told } = folding();
    notices.raised(1, true);
    pass(5999);
    assert.deepEqual(notices.folded(), []);
    pass(1);
    assert.deepEqual(notices.folded(), [1]);
    assert.deepEqual(told, [1]);
  });

  it("waits while one of its actions runs, whatever the pointer and the focus do", () => {
    const { notices, pass } = folding();
    notices.raised(1, true);
    notices.hold(1, "action", true);
    notices.hold(1, "focus", false);
    notices.inSight(false);
    notices.inSight(true);
    pass(60_000);
    assert.deepEqual(notices.folded(), []);
    notices.hold(1, "action", false);
    pass(6000);
    assert.deepEqual(notices.folded(), [1]);
  });

  it("never folds what needs the user", () => {
    const { notices, pass } = folding();
    notices.raised(1, false);
    pass(60_000);
    assert.deepEqual(notices.folded(), []);
  });

  it("counts only the time in sight, and goes on from where it was", () => {
    const { notices, pass } = folding();
    notices.raised(1, true);
    pass(4000);
    notices.inSight(false);
    pass(60_000);
    assert.deepEqual(notices.folded(), []);
    notices.inSight(true);
    pass(1999);
    assert.deepEqual(notices.folded(), []);
    pass(1);
    assert.deepEqual(notices.folded(), [1]);
  });

  it("starts no time for one that comes out of sight", () => {
    const { notices, pass } = folding();
    notices.inSight(false);
    notices.raised(1, true);
    pass(60_000);
    assert.deepEqual(notices.folded(), []);
    notices.inSight(true);
    pass(6000);
    assert.deepEqual(notices.folded(), [1]);
  });

  it("waits while the pointer or the focus is on it, until neither is, and holds no other", () => {
    const { notices, pass } = folding();
    notices.raised(1, true);
    notices.raised(2, true);
    pass(5000);
    notices.hold(1, "pointer", true);
    notices.hold(1, "focus", true);
    pass(1000);
    assert.deepEqual(notices.folded(), [2]);
    notices.hold(1, "pointer", false);
    pass(60_000);
    assert.deepEqual(notices.folded(), [2]);
    notices.hold(1, "focus", false);
    pass(999);
    assert.deepEqual(notices.folded(), [2]);
    pass(1);
    assert.deepEqual(notices.folded(), [1, 2]);
  });

  it("waits while the Branch selector covers it, those that come meanwhile too (#544)", () => {
    const { notices, pass } = folding();
    notices.raised(1, true);
    pass(4000);
    notices.hold(1, "cover", true);
    notices.raised(2, true);
    notices.hold(2, "cover", true);
    pass(60_000);
    assert.deepEqual(notices.folded(), []);
    notices.hold(1, "cover", false);
    notices.hold(2, "cover", false);
    pass(2000);
    assert.deepEqual(notices.folded(), [1]);
    pass(4000);
    assert.deepEqual(notices.folded(), [1, 2]);
  });

  it("does not fold one that goes while it waits", () => {
    const { notices, pass, told } = folding();
    notices.raised(1, true);
    pass(3000);
    notices.removed(1);
    pass(60_000);
    assert.deepEqual(notices.folded(), []);
    assert.deepEqual(told, []);
  });

  it("gives one that changes its whole time again, as it says something else", () => {
    const { notices, pass } = folding();
    notices.raised(1, true);
    pass(5000);
    notices.changed(1);
    pass(5999);
    assert.deepEqual(notices.folded(), []);
    pass(1);
    assert.deepEqual(notices.folded(), [1]);
  });

  it("folds nothing more once stopped", () => {
    const { notices, pass, told } = folding();
    notices.raised(1, true);
    notices.stop();
    pass(60_000);
    assert.deepEqual(told, []);
  });
});

describe("what the count holds", () => {
  it("keeps each one that folded until it goes, out of sight and changed too", () => {
    const { notices, pass, told } = folding();
    notices.raised(1, true);
    notices.raised(2, true);
    pass(6000);
    notices.changed(1);
    notices.inSight(false);
    notices.inSight(true);
    pass(60_000);
    assert.deepEqual(notices.folded(), [1, 2]);
    assert.deepEqual(told, [1, 2], "each folds once");
    notices.removed(1);
    assert.deepEqual(notices.folded(), [2]);
  });
});
