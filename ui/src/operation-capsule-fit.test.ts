// Tests of what the capsule of an Operation in progress shows for the room there is: what gives way, in which order, and what never does.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fitCapsule, type CapsuleFit, type PartWidths } from "./operation-capsule-fit.ts";

/** A long rebase with long names. Its actions with the gap before them and the edges take 300 + 10 + 10 px, and all of it in short 480. */
const rebase: PartWidths = {
  edges: 10,
  gap: 10,
  bullet: 120,
  route: 150,
  names: [500, 400],
  joint: 40,
  files: 110,
  actions: 300,
  short: 480,
};

/** What the capsule shows with `beside` px beside the title, and no less room on a line of its own than any width here asks. */
const beside = (room: number, widths = rebase): CapsuleFit => fitCapsule(widths, { beside: room, line: 5000 });

/** What it shows on a line of its own of `line` px, with no room beside the title. */
const onLine = (line: number, widths = rebase): CapsuleFit => fitCapsule(widths, { beside: 0, line });

describe("the capsule beside the title", () => {
  it("shows every part whole, each name up to 200 px, with room for them", () => {
    // 10 + 120 + 10 + 150 + 10 + (200 + 40 + 200) + 10 + 110 + 10 + 300
    assert.deepEqual(beside(1170), { place: "beside", names: 200, route: true, short: false, actionsBelow: false });
  });

  it("shortens the names first, down to 72 px", () => {
    assert.deepEqual(beside(1169), { place: "beside", names: 199, route: true, short: false, actionsBelow: false });
    assert.deepEqual(beside(914), { place: "beside", names: 72, route: true, short: false, actionsBelow: false });
  });

  it("then drops the route, which gives its room to the names", () => {
    assert.deepEqual(beside(913), { place: "beside", names: 151, route: false, short: false, actionsBelow: false });
    assert.deepEqual(beside(754), { place: "beside", names: 72, route: false, short: false, actionsBelow: false });
  });

  it("then drops the names", () => {
    assert.deepEqual(beside(753), { place: "beside", names: null, route: false, short: false, actionsBelow: false });
    assert.deepEqual(beside(560), { place: "beside", names: null, route: false, short: false, actionsBelow: false });
  });

  it("then shortens the words", () => {
    assert.deepEqual(beside(559), { place: "beside", names: null, route: false, short: true, actionsBelow: false });
    assert.deepEqual(beside(480), { place: "beside", names: null, route: false, short: true, actionsBelow: false });
  });

  it("then takes a line of its own, and starts again with all of it", () => {
    assert.deepEqual(beside(479), { place: "line", names: 200, route: true, short: false, actionsBelow: false });
  });

  it("gives a short name its whole width, and what it leaves to the long one", () => {
    // 10 + 120 + 10 + 150 + 10 + (30 + 40 + 100) + 10 + 110 + 10 + 300
    assert.equal(beside(900, { ...rebase, names: [30, 500] }).names, 100);
    assert.equal(beside(900, { ...rebase, names: [500, 30] }).names, 100);
  });

  it("counts no gap for the parts an operation does not have", () => {
    // A revert with no step and no names git does not keep: 10 + 120 + 10 + 110 + 10 + 300.
    const bare: PartWidths = { ...rebase, route: 0, names: [], joint: 0 };
    assert.deepEqual(beside(560, bare), { place: "beside", names: null, route: false, short: false, actionsBelow: false });
    // With one name, 40 px of words around it: 560 + 10 + 40 + 72.
    assert.equal(beside(682, { ...bare, names: [500], joint: 40 }).names, 72);
    assert.equal(beside(681, { ...bare, names: [500], joint: 40 }).names, null);
  });
});

describe("the capsule on a line of its own", () => {
  it("gives way in the same order", () => {
    assert.deepEqual(onLine(1169), { place: "line", names: 199, route: true, short: false, actionsBelow: false });
    assert.deepEqual(onLine(913), { place: "line", names: 151, route: false, short: false, actionsBelow: false });
    assert.deepEqual(onLine(753), { place: "line", names: null, route: false, short: false, actionsBelow: false });
    assert.deepEqual(onLine(480), { place: "line", names: null, route: false, short: true, actionsBelow: false });
  });

  it("puts the actions under the words at last, which start again with the whole row", () => {
    // 10 + 120 + 10 + (89 + 40 + 89) + 10 + 110: the row of the words, with no actions in it.
    assert.deepEqual(onLine(479), { place: "line", names: 89, route: false, short: false, actionsBelow: true });
    assert.deepEqual(onLine(300), { place: "line", names: null, route: false, short: false, actionsBelow: true });
    assert.deepEqual(onLine(249), { place: "line", names: null, route: false, short: true, actionsBelow: true });
  });

  it("shows the least there is where nothing fits", () => {
    assert.deepEqual(onLine(50), { place: "line", names: null, route: false, short: true, actionsBelow: true });
  });
});

describe("any room", () => {
  it("is never outgrown, and more of it never shows less in the same place", () => {
    /** How wide the capsule is with `fit`, its actions beside its words. */
    const width = (fit: CapsuleFit): number => {
      const names = rebase.names.reduce((sum, name) => sum + Math.min(name, fit.names ?? 0), 0);
      return fit.short ? 480 : 10 + 120 + (fit.route ? 10 + 150 : 0) + (fit.names === null ? 0 : 10 + 40 + names) + 10 + 110 + 10 + 300;
    };
    const rank = (fit: CapsuleFit): number => (fit.route ? 4 : 0) + (fit.names === null ? 0 : 2) + (fit.short ? 0 : 1);
    for (let room = 480; room < 1300; room++) {
      const fit = beside(room);
      assert.equal(fit.place, "beside", `${room}`);
      assert.ok(width(fit) <= room, `${width(fit)} in ${room}`);
      assert.ok(rank(beside(room + 1)) >= rank(fit), `${room}`);
    }
  });
});
