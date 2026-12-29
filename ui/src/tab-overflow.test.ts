// Tests of which Project tabs the row hides, where it fades, and where the focus goes when the menu of every tab is drawn again (#274).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createTabKeeper, fadedEdges, hiddenTabs, rowToFocus } from "./tab-overflow.ts";

describe("which tabs the row hides", () => {
  const row = { start: 0, end: 300 };

  it("hides none while every tab lies wholly in the row", () => {
    assert.deepEqual(
      hiddenTabs(row, [
        { start: 4, end: 100 },
        { start: 104, end: 200 },
        { start: 204, end: 296 },
      ]),
      [],
    );
  });

  it("hides a tab that lies wholly past either edge", () => {
    assert.deepEqual(
      hiddenTabs(row, [
        { start: -200, end: -104 },
        { start: 4, end: 100 },
        { start: 320, end: 416 },
      ]),
      [0, 2],
    );
  });

  it("hides a tab cut off halfway, at either edge", () => {
    assert.deepEqual(
      hiddenTabs(row, [
        { start: -48, end: 48 },
        { start: 52, end: 148 },
        { start: 252, end: 348 },
      ]),
      [0, 2],
    );
  });

  it("counts a tab that touches the edge of the row as wholly in it", () => {
    assert.deepEqual(
      hiddenTabs(row, [
        { start: 0, end: 96 },
        { start: 204, end: 300 },
      ]),
      [],
    );
  });

  it("does not count a tab by a fraction of a pixel that rounding takes off", () => {
    assert.deepEqual(hiddenTabs(row, [{ start: -0.4, end: 299.6 }]), []);
    assert.deepEqual(hiddenTabs(row, [{ start: 0, end: 301.5 }]), [0]);
  });

  it("hides none when there are no tabs", () => {
    assert.deepEqual(hiddenTabs(row, []), []);
  });
});

describe("where the row fades", () => {
  const row = { start: 0, end: 300 };

  it("fades neither edge when every tab fits", () => {
    assert.deepEqual(fadedEdges(row, [{ start: 4, end: 296 }]), { start: false, end: false });
  });

  it("fades the end while a tab lies past it, from the start of the row", () => {
    assert.deepEqual(
      fadedEdges(row, [
        { start: 4, end: 200 },
        { start: 204, end: 400 },
      ]),
      { start: false, end: true },
    );
  });

  it("fades both edges while the row is scrolled between its ends", () => {
    assert.deepEqual(
      fadedEdges(row, [
        { start: -96, end: 100 },
        { start: 104, end: 300 },
        { start: 304, end: 400 },
      ]),
      { start: true, end: true },
    );
  });

  it("fades only the start once the row is scrolled to its end", () => {
    assert.deepEqual(
      fadedEdges(row, [
        { start: -100, end: 96 },
        { start: 100, end: 296 },
      ]),
      { start: true, end: false },
    );
  });

  it("does not fade where only the padding of the row is out of it, as no tab is cut off there", () => {
    // The row is scrolled by the 4 px of its padding, or its padding runs past its end: every tab is whole.
    assert.deepEqual(fadedEdges(row, [{ start: 0, end: 296 }]), { start: false, end: false });
    assert.deepEqual(fadedEdges(row, [{ start: 4, end: 300 }]), { start: false, end: false });
  });

  it("fades the edge of a tab cut off halfway", () => {
    assert.deepEqual(fadedEdges(row, [{ start: -48, end: 252 }]), { start: true, end: false });
    assert.deepEqual(fadedEdges(row, [{ start: 52, end: 352 }]), { start: false, end: true });
  });

  it("fades nowhere when there are no tabs", () => {
    assert.deepEqual(fadedEdges(row, []), { start: false, end: false });
  });
});

describe("where the focus goes when the menu is drawn again", () => {
  it("stays on the row of the same tab while that tab is open", () => {
    assert.equal(rowToFocus("b", ["a", "b", "c"], "c"), "b");
  });

  it("goes to the row of the tab in view when its own tab closed", () => {
    assert.equal(rowToFocus("b", ["a", "c"], "c"), "c");
  });

  it("goes to the row of the tab in view when no row held it", () => {
    assert.equal(rowToFocus(null, ["a", "b", "c"], "a"), "a");
  });

  it("goes to the first row when no tab is in view", () => {
    assert.equal(rowToFocus("b", ["a", "c"], null), "a");
  });

  it("goes nowhere when no tab is open", () => {
    assert.equal(rowToFocus("a", [], null), null);
  });
});

describe("when the row scrolls back to the tab in view", () => {
  it("does when the row showed it whole and it grows, as with a longer name in its Repository selector", () => {
    const keeper = createTabKeeper();
    keeper.sized(500, 200);
    keeper.seen(true, 500, 200);

    assert.equal(keeper.sized(500, 320), true);
  });

  it("does when the row showed it whole and narrows, as the window does", () => {
    const keeper = createTabKeeper();
    keeper.sized(500, 200);
    keeper.seen(true, 500, 200);

    assert.equal(keeper.sized(400, 200), true);
  });

  it("does not while neither changes width", () => {
    const keeper = createTabKeeper();
    keeper.sized(500, 200);
    keeper.seen(true, 500, 200);

    assert.equal(keeper.sized(500, 200), false);
  });

  it("does not once the wheel turned the tab out, as when the button of the tabs hidden then takes more of the row", () => {
    const keeper = createTabKeeper();
    keeper.sized(500, 200);
    keeper.seen(false, 500, 200);

    assert.equal(keeper.sized(486, 200), false);
  });

  it("does again once the row shows it whole", () => {
    const keeper = createTabKeeper();
    keeper.sized(500, 200);
    keeper.seen(false, 500, 200);
    keeper.sized(486, 200);
    keeper.seen(true, 486, 200);

    assert.equal(keeper.sized(400, 200), true);
  });

  it("does when the button of the tabs hidden takes its room and the row is looked at before it is sized for it", () => {
    const keeper = createTabKeeper();
    keeper.sized(500, 200);
    keeper.seen(true, 500, 200);
    // The scroll that brought the tab in sends a look of its own, at the row the button has narrowed by now.
    keeper.seen(false, 456, 200);

    assert.equal(keeper.sized(456, 200), true);
  });
});
