// When the progress of a long operation shows, holds and leaves, and what the summary of several says: the order of the events
// decides it, so it is tested on its own, with the clock passed in (ADR-0014).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createProgressTimeline, summaryBar, type ProgressTimeline } from "./progress-timeline.ts";

const REVEAL = 400;
const HOLD = 600;

function timeline(): ProgressTimeline {
  return createProgressTimeline({ reveal: REVEAL, hold: HOLD });
}

describe("an operation that ends before its reveal", () => {
  it("never shows", () => {
    const shown = timeline();
    shown.started(1, 1000);
    assert.deepEqual(shown.shown(1100), []);
    shown.ended(1, 1200, false);
    assert.deepEqual(shown.shown(1200), []);
    assert.deepEqual(shown.shown(2000), []);
    assert.equal(shown.nextChange(1200), null);
  });

  it("does not count as revealed", () => {
    const shown = timeline();
    shown.started(1, 0);
    shown.ended(1, 399, false);
    assert.equal(shown.isRevealed(1, 399), false);
  });
});

describe("an operation that runs on", () => {
  it("shows once it has run the reveal delay, and not before", () => {
    const shown = timeline();
    shown.started(1, 1000);
    assert.deepEqual(shown.shown(1399), []);
    assert.deepEqual(shown.shown(1400), [{ id: 1, phase: "running" }]);
    assert.deepEqual(shown.shown(60_000), [{ id: 1, phase: "running" }]);
  });

  it("says when it will show by itself", () => {
    const shown = timeline();
    shown.started(1, 1000);
    assert.equal(shown.nextChange(1000), 400);
    assert.equal(shown.nextChange(1300), 100);
    assert.equal(shown.nextChange(1400), null);
  });

  it("is revealed from the moment it shows", () => {
    const shown = timeline();
    shown.started(1, 0);
    assert.equal(shown.isRevealed(1, 399), false);
    assert.equal(shown.isRevealed(1, 400), true);
    assert.equal(shown.isRevealed(2, 400), false);
  });
});

describe("an operation that ends after its reveal", () => {
  it("is held until it has shown the least time, saying that it ended", () => {
    const shown = timeline();
    shown.started(1, 0);
    shown.ended(1, 500, false);
    assert.deepEqual(shown.shown(500), [{ id: 1, phase: "ended" }]);
    assert.deepEqual(shown.shown(999), [{ id: 1, phase: "ended" }]);
    assert.deepEqual(shown.shown(1000), []);
  });

  it("says when it will leave by itself", () => {
    const shown = timeline();
    shown.started(1, 0);
    shown.ended(1, 500, false);
    assert.equal(shown.nextChange(500), 500);
    assert.equal(shown.nextChange(900), 100);
    assert.equal(shown.nextChange(1000), null);
  });

  it("says that it was cancelled when the user cancelled it", () => {
    const shown = timeline();
    shown.started(1, 0);
    shown.ended(1, 450, true);
    assert.deepEqual(shown.shown(450), [{ id: 1, phase: "cancelled" }]);
  });

  it("is not revealed once ended: its marker does not turn", () => {
    const shown = timeline();
    shown.started(1, 0);
    shown.ended(1, 500, false);
    assert.equal(shown.isRevealed(1, 500), false);
  });

  it("leaves at once when it ends after its least time", () => {
    const shown = timeline();
    shown.started(1, 0);
    shown.ended(1, 1000, false);
    assert.deepEqual(shown.shown(1000), []);
    shown.started(2, 2000);
    shown.ended(2, 5000, true);
    assert.deepEqual(shown.shown(5000), []);
  });

  it("is held the whole least time when it ends the moment it shows", () => {
    const shown = timeline();
    shown.started(1, 0);
    shown.ended(1, 400, false);
    assert.deepEqual(shown.shown(400), [{ id: 1, phase: "ended" }]);
    assert.deepEqual(shown.shown(999), [{ id: 1, phase: "ended" }]);
    assert.deepEqual(shown.shown(1000), []);
  });

  it("is held from the moment it showed, though the clock was read late", () => {
    const shown = timeline();
    shown.started(1, 0);
    // Nobody read the clock between 0 and 450: it showed at 400 all the same, so it is held until 1000.
    shown.ended(1, 450, false);
    assert.deepEqual(shown.shown(999), [{ id: 1, phase: "ended" }]);
    assert.deepEqual(shown.shown(1000), []);
  });
});

describe("several operations", () => {
  it("show in the order they started", () => {
    const shown = timeline();
    shown.started(7, 0);
    shown.started(3, 100);
    assert.deepEqual(shown.shown(600), [
      { id: 7, phase: "running" },
      { id: 3, phase: "running" },
    ]);
  });

  it("each follow their own times", () => {
    const shown = timeline();
    shown.started(1, 0);
    shown.started(2, 300);
    shown.ended(1, 500, false);
    assert.deepEqual(shown.shown(500), [{ id: 1, phase: "ended" }]);
    assert.deepEqual(shown.shown(700), [
      { id: 1, phase: "ended" },
      { id: 2, phase: "running" },
    ]);
    assert.deepEqual(shown.shown(1000), [{ id: 2, phase: "running" }]);
    assert.equal(shown.nextChange(500), 200);
  });

  it("say the nearest change", () => {
    const shown = timeline();
    shown.started(1, 0);
    shown.started(2, 100);
    assert.equal(shown.nextChange(0), 400);
    assert.equal(shown.nextChange(400), 100);
  });
});

describe("an operation started again under the same id", () => {
  it("starts over", () => {
    const shown = timeline();
    shown.started(1, 0);
    shown.ended(1, 100, false);
    shown.started(1, 5000);
    assert.deepEqual(shown.shown(5100), []);
    assert.deepEqual(shown.shown(5400), [{ id: 1, phase: "running" }]);
  });
});

describe("times given as a function", () => {
  it("are read as each operation starts, and keep for the operation they started", () => {
    let reveal = 400;
    const shown = createProgressTimeline(() => ({ reveal, hold: HOLD }));
    shown.started(1, 0);
    reveal = 1000;
    shown.started(2, 0);
    assert.deepEqual(shown.shown(400), [{ id: 1, phase: "running" }]);
    assert.deepEqual(shown.shown(1000), [
      { id: 1, phase: "running" },
      { id: 2, phase: "running" },
    ]);
  });
});

describe("the bar of several operations", () => {
  it("shows the average of their percents while each reports one", () => {
    assert.equal(summaryBar([{ percent: 10 }, { percent: 30 }, { percent: 80 }]), 40);
  });

  it("rounds the average to a whole percent", () => {
    assert.equal(summaryBar([{ percent: 10 }, { percent: 11 }]), 11);
  });

  it("is indeterminate while one reports none", () => {
    assert.equal(summaryBar([{ percent: 10 }, null]), null);
    assert.equal(summaryBar([null, null]), null);
  });

  it("is indeterminate with none to average", () => {
    assert.equal(summaryBar([]), null);
  });
});
