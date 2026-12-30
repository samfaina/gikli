// Tests of which side panes of the Log show, whether each takes a column beside the graph or floats over it, and what moves
// them (#561).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createLogPanes, paneSteps, type LogPanes, type PaneSizes, type PaneState } from "./log-panes.ts";

/** The room the cards of the Log have in a window `width` pixels wide: less the Navigation bar and the margins of the view. */
const room = (width: number): number => width - 48 - 16;

/** The sizes of the stylesheet's tokens. */
const SIZES: PaneSizes = { graphMin: 540, branches: 220, commitDetails: 340, gap: 8 };

const BESIDE: PaneState = { shown: true, floating: false };
const PUT_AWAY: PaneState = { shown: false, floating: false };
const OPEN_OVER: PaneState = { shown: true, floating: true };
const CLOSED_OVER: PaneState = { shown: false, floating: true };

/** The panes of a Log in a window `width` pixels wide, with every pane kept, as gikli starts. */
function panesAt(width: number): LogPanes {
  const panes = createLogPanes(SIZES);
  panes.resized(room(width));
  return panes;
}

describe("where the panes of the log go", () => {
  it("puts both beside the graph from a window of 1180 px", () => {
    assert.deepEqual(panesAt(1180).shown(), { branches: BESIDE, commitDetails: BESIDE });
  });

  it("gives the column to the commit details first: the branches float under 1180 px, put away", () => {
    assert.deepEqual(panesAt(1179).shown(), { branches: CLOSED_OVER, commitDetails: BESIDE });
    assert.deepEqual(panesAt(952).shown(), { branches: CLOSED_OVER, commitDetails: BESIDE });
  });

  it("floats the commit details under 952 px, put away, and the branches take the column they leave", () => {
    assert.deepEqual(panesAt(951).shown(), { branches: BESIDE, commitDetails: CLOSED_OVER });
    assert.deepEqual(panesAt(832).shown(), { branches: BESIDE, commitDetails: CLOSED_OVER });
  });

  it("floats both under 832 px, put away", () => {
    assert.deepEqual(panesAt(831).shown(), { branches: CLOSED_OVER, commitDetails: CLOSED_OVER });
  });

  it("puts the branches beside from 832 px with the commit details put away", () => {
    const panes = panesAt(1000);
    panes.setKept({ branches: true, commitDetails: false });

    assert.deepEqual(panes.shown(), { branches: BESIDE, commitDetails: PUT_AWAY });
  });

  it("keeps a pane that is put away out of the columns", () => {
    const panes = panesAt(1440);
    panes.setKept({ branches: false, commitDetails: true });

    assert.deepEqual(panes.shown(), { branches: PUT_AWAY, commitDetails: BESIDE });
  });
});

describe("the buttons of the panes", () => {
  it("puts away a pane beside the graph, which is kept, and brings it back", () => {
    const panes = panesAt(1440);

    const away = panes.toggle("branches");
    assert.deepEqual(away.keep, { pane: "branches", shown: false });
    assert.deepEqual(away.drawing?.panes.branches, PUT_AWAY);

    const back = panes.toggle("branches");
    assert.deepEqual(back.keep, { pane: "branches", shown: true });
    assert.deepEqual(back.drawing?.panes.branches, BESIDE);
  });

  it("opens and closes a floating pane, and keeps nothing of it", () => {
    const panes = panesAt(800);

    const open = panes.toggle("branches");
    assert.equal(open.keep, null);
    assert.deepEqual(open.drawing?.panes.branches, OPEN_OVER);

    const closed = panes.toggle("branches");
    assert.equal(closed.keep, null);
    assert.deepEqual(closed.drawing?.panes.branches, CLOSED_OVER);
  });

  it("brings the branches beside as the commit details are put away, and floats them as the details come back", () => {
    const panes = panesAt(1000);

    assert.deepEqual(panes.toggle("commitDetails").drawing?.panes, { branches: BESIDE, commitDetails: PUT_AWAY });
    assert.deepEqual(panes.toggle("commitDetails").drawing?.panes, { branches: CLOSED_OVER, commitDetails: BESIDE });
  });
});

describe("the commit details over the graph", () => {
  it("open as the user chooses a commit", () => {
    const panes = panesAt(900);

    assert.deepEqual(panes.commitChosen()?.panes.commitDetails, OPEN_OVER);
  });

  it("stay as they are as another commit is chosen while they are open", () => {
    const panes = panesAt(900);
    panes.commitChosen();

    assert.equal(panes.commitChosen(), null);
  });

  it("open for a commit even when the user keeps them put away beside the graph", () => {
    const panes = panesAt(900);
    panes.setKept({ branches: true, commitDetails: false });

    assert.deepEqual(panes.commitChosen()?.panes.commitDetails, OPEN_OVER);
  });

  it("do not open for a click that adds commits to the selection", () => {
    const panes = panesAt(900);

    assert.equal(panes.commitChosen("toggle"), null);
    assert.equal(panes.commitChosen("range"), null);
  });

  it("do not come back beside the graph for a commit once put away there", () => {
    const panes = panesAt(1440);
    panes.toggle("commitDetails");

    assert.equal(panes.commitChosen(), null);
    assert.deepEqual(panes.shown().commitDetails, PUT_AWAY);
  });
});

describe("Escape in the log", () => {
  it("closes every floating pane", () => {
    const panes = panesAt(800);
    panes.toggle("branches");
    panes.commitChosen();

    assert.deepEqual(panes.escaped()?.panes, { branches: CLOSED_OVER, commitDetails: CLOSED_OVER });
  });

  it("is left to what is under it while no floating pane is open", () => {
    assert.equal(panesAt(800).escaped(), null);
    assert.equal(panesAt(1440).escaped(), null);
  });

  it("leaves the panes beside the graph", () => {
    const panes = panesAt(1000);
    panes.toggle("branches");

    assert.deepEqual(panes.escaped()?.panes, { branches: CLOSED_OVER, commitDetails: BESIDE });
  });
});

describe("two floating panes with no room for both", () => {
  // Under 632 px the two would overlap: 220 and 340 px, with 8 px between them, in the 568 px the cards have.
  it("leaves the one asked for last: the other closes", () => {
    const panes = panesAt(631);
    panes.toggle("branches");

    assert.deepEqual(panes.commitChosen()?.panes, { branches: CLOSED_OVER, commitDetails: OPEN_OVER });
    assert.deepEqual(panes.toggle("branches").drawing?.panes, { branches: OPEN_OVER, commitDetails: CLOSED_OVER });
  });

  it("keeps both open from 632 px", () => {
    const panes = panesAt(632);
    panes.toggle("branches");

    assert.deepEqual(panes.commitChosen()?.panes, { branches: OPEN_OVER, commitDetails: OPEN_OVER });
  });

  it("keeps the commit details as the window narrows with both open", () => {
    const panes = panesAt(800);
    panes.toggle("branches");
    panes.commitChosen();

    assert.deepEqual(panes.resized(room(480))?.panes, { branches: CLOSED_OVER, commitDetails: OPEN_OVER });
  });
});

describe("what is kept of the panes", () => {
  it("holds again once the window is wide, whatever was done with a floating pane", () => {
    const panes = panesAt(900);
    panes.commitChosen();

    assert.deepEqual(panes.resized(room(1440))?.panes, { branches: BESIDE, commitDetails: BESIDE });
    assert.deepEqual(panes.resized(room(900))?.panes, { branches: BESIDE, commitDetails: CLOSED_OVER });
  });

  it("forgets a floating pane that was open once it went beside the graph", () => {
    const panes = panesAt(800);
    panes.toggle("branches");
    panes.resized(room(1440));
    panes.resized(room(800));

    assert.deepEqual(panes.shown().branches, CLOSED_OVER);
  });

  it("closes the floating panes as the log opens on another Repository", () => {
    const panes = panesAt(800);
    panes.toggle("branches");
    panes.commitChosen();

    assert.deepEqual(panes.opened(), { panes: { branches: CLOSED_OVER, commitDetails: CLOSED_OVER }, animate: false });
  });
});

describe("what animates", () => {
  it("is what the user does: a button, a chosen commit and Escape", () => {
    const panes = panesAt(800);

    assert.equal(panes.toggle("branches").drawing?.animate, true);
    assert.equal(panes.commitChosen()?.animate, true);
    assert.equal(panes.escaped()?.animate, true);
  });

  it("is not a change of the width of the window, nor of the settings", () => {
    const panes = panesAt(1440);

    assert.equal(panes.resized(room(1000))?.animate, false);
    assert.equal(panes.setKept({ branches: true, commitDetails: false })?.animate, false);
  });

  it("is nothing when a change moves no pane, so that one on its way goes on", () => {
    const panes = panesAt(1440);

    assert.equal(panes.resized(room(1300)), null);
    assert.equal(panes.setKept({ branches: true, commitDetails: true }), null);
    assert.equal(panes.opened(), null);
  });
});

describe("how a pane is drawn from one state to the next", () => {
  it("is put in place at once when nothing animates, or nothing is drawn yet", () => {
    assert.deepEqual(paneSteps(null, BESIDE, true), [{ ...BESIDE, motion: false }]);
    assert.deepEqual(paneSteps(BESIDE, CLOSED_OVER, false), [{ ...CLOSED_OVER, motion: false }]);
    // Out of sight it has no way to go.
    assert.deepEqual(paneSteps(PUT_AWAY, CLOSED_OVER, true), [{ ...CLOSED_OVER, motion: false }]);
  });

  it("moves to where it is to be from the same kind of place", () => {
    assert.deepEqual(paneSteps(BESIDE, PUT_AWAY, true), [{ ...PUT_AWAY, motion: true }]);
    assert.deepEqual(paneSteps(PUT_AWAY, BESIDE, true), [{ ...BESIDE, motion: true }]);
    assert.deepEqual(paneSteps(CLOSED_OVER, OPEN_OVER, true), [{ ...OPEN_OVER, motion: true }]);
  });

  it("leaves from where it is, when it is to be elsewhere once out of sight", () => {
    assert.deepEqual(paneSteps(BESIDE, CLOSED_OVER, true), [{ ...PUT_AWAY, motion: true }]);
    assert.deepEqual(paneSteps(OPEN_OVER, PUT_AWAY, true), [{ ...CLOSED_OVER, motion: true }]);
  });

  it("is put where it comes from out of sight, and comes in from there", () => {
    assert.deepEqual(paneSteps(PUT_AWAY, OPEN_OVER, true), [
      { ...CLOSED_OVER, motion: false },
      { ...OPEN_OVER, motion: true },
    ]);
    assert.deepEqual(paneSteps(OPEN_OVER, BESIDE, true), [
      { ...PUT_AWAY, motion: false },
      { ...BESIDE, motion: true },
    ]);
  });
});
