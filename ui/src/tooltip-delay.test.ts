// Tests of when the next tooltip comes at once and when it waits (#576), given the order of what happened.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { TooltipDelay } from "./tooltip-delay.ts";

describe("when a tooltip comes", () => {
  it("waits for the first one", () => {
    assert.equal(new TooltipDelay().before(1000), 500);
  });

  it("comes at once while another shows", () => {
    const delay = new TooltipDelay();
    delay.showed();
    assert.equal(delay.before(5000), 0);
  });

  it("comes at once up to 300 ms after one went because the pointer left, and waits after that", () => {
    const delay = new TooltipDelay();
    delay.showed();
    delay.left(1000);
    assert.equal(delay.before(1000), 0);
    assert.equal(delay.before(1300), 0);
    assert.equal(delay.before(1301), 500);
  });

  it("counts the 300 ms from when the one that showed went, whatever the pointer passed after it", () => {
    const delay = new TooltipDelay();
    delay.showed();
    delay.left(1000);
    // An element whose tooltip never showed is left: it says nothing of the one that did.
    delay.left(1200);
    assert.equal(delay.before(1400), 500);
  });

  it("does not come at once after leaving an element whose tooltip never showed", () => {
    const delay = new TooltipDelay();
    delay.left(1000);
    assert.equal(delay.before(1100), 500);
  });

  it("waits again after Escape, a click or a scroll, whether one shows or has just gone", () => {
    const showing = new TooltipDelay();
    showing.showed();
    showing.dismissed();
    assert.equal(showing.before(1000), 500);

    const gone = new TooltipDelay();
    gone.showed();
    gone.left(1000);
    gone.dismissed();
    assert.equal(gone.before(1100), 500);
  });
});
