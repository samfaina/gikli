// Tests of where a tooltip goes in the window (#576): under or over its element, beside the menu, list or capsule it is in, or
// under the group it is one of, always inside the window.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { placeTooltip } from "./tooltip-place.ts";

const window = { width: 800, height: 520 };
const GAP = 6;

const box = (left: number, top: number, width: number, height = 28) => ({ left, top, right: left + width, bottom: top + height });
const size = (width: number, height = 24) => ({ width, height });

describe("where a tooltip goes", () => {
  const place = (anchor: ReturnType<typeof box>, tooltip: ReturnType<typeof size>) => placeTooltip(anchor, tooltip, window, GAP);

  it("goes under its element, starting at its left edge", () => {
    assert.deepEqual(place(box(100, 40, 200), size(160)), { left: 100, top: 74 });
  });

  it("goes over it when it does not fit under and there is more room over it", () => {
    assert.deepEqual(place(box(100, 470, 200), size(160)), { left: 100, top: 440 });
  });

  it("stays under an element with more room under it, moved up to stay in the window", () => {
    assert.deepEqual(place(box(100, 100, 200), size(160, 500)), { left: 100, top: 14 });
  });

  it("centres a short one under an element up to 48 px wide, as an icon", () => {
    assert.deepEqual(place(box(200, 40, 28), size(60)), { left: 184, top: 74 });
    assert.deepEqual(place(box(200, 40, 48), size(60)), { left: 194, top: 74 });
    assert.deepEqual(place(box(200, 40, 49), size(60)), { left: 200, top: 74 });
  });

  it("starts a wide one 60 px before the centre of an icon", () => {
    assert.deepEqual(place(box(200, 40, 28), size(360)), { left: 154, top: 74 });
  });

  it("stays inside the window at each of its edges", () => {
    assert.deepEqual(place(box(0, 40, 28), size(100)), { left: 6, top: 74 });
    assert.deepEqual(place(box(772, 40, 28), size(100)), { left: 694, top: 74 });
    assert.deepEqual(place(box(700, 40, 90), size(200)), { left: 594, top: 74 });
    assert.deepEqual(place(box(200, 0, 28), size(60)), { left: 184, top: 34 });
    assert.deepEqual(place(box(200, 492, 28), size(60)), { left: 184, top: 462 });
    // An element scrolled out of the window.
    assert.deepEqual(place(box(100, -100, 200), size(160)), { left: 100, top: 6 });
    assert.deepEqual(place(box(100, 600, 200), size(160)), { left: 100, top: 490 });
  });
});

describe("where the tooltip of an element with a side goes", () => {
  const menu = box(200, 40, 240, 300);
  const row = box(208, 100, 224);
  const place = (side: "left" | "right", container: ReturnType<typeof box>, tooltip: ReturnType<typeof size>, anchor = row) =>
    placeTooltip(anchor, tooltip, window, GAP, { side, container });

  it("goes beside the whole menu at the side asked for, level with its element", () => {
    assert.deepEqual(place("right", menu, size(180, 40)), { left: 446, top: 94 });
    assert.deepEqual(place("left", menu, size(180, 40)), { left: 14, top: 94 });
  });

  it("goes to the other side with no room at the one asked for", () => {
    assert.deepEqual(place("right", box(500, 40, 240, 300), size(180, 40)), { left: 314, top: 94 });
    assert.deepEqual(place("left", box(100, 40, 240, 300), size(180, 40)), { left: 346, top: 94 });
  });

  it("stays in the window level with an element near its top or bottom", () => {
    assert.equal(place("right", menu, size(180, 80), box(208, 0, 224)).top, 6);
    assert.equal(place("right", menu, size(180, 80), box(208, 492, 224)).top, 434);
  });

  it("goes under the whole menu with room at neither side, and is not squeezed", () => {
    const wide = box(200, 40, 400, 300);
    assert.deepEqual(place("right", wide, size(360, 72)), { left: 208, top: 346 });
    assert.deepEqual(place("left", wide, size(360, 72), box(560, 100, 28)), { left: 434, top: 346 });
  });

  it("goes by the rule of any tooltip with no room beside the menu nor under it", () => {
    const full = box(200, 40, 400, 460);
    assert.deepEqual(place("right", full, size(360, 72)), { left: 208, top: 134 });
  });
});

describe("where the tooltip of an option of a group goes, as those of Pull", () => {
  const group = box(150, 200, 420, 60);
  const option = box(280, 200, 90);
  const place = (tooltip: ReturnType<typeof size>, around = group, anchor = option) =>
    placeTooltip(anchor, tooltip, window, GAP, { under: around });

  it("goes under the whole group, starting at the left edge of the option", () => {
    assert.deepEqual(place(size(360, 40)), { left: 280, top: 266 });
  });

  it("stays inside the window", () => {
    assert.equal(place(size(360, 40), group, box(500, 200, 60)).left, 434);
  });

  it("goes over the whole group when it does not fit under it, so that it hides no option", () => {
    assert.deepEqual(place(size(360, 40), box(150, 440, 420, 60), box(280, 440, 90)), { left: 280, top: 394 });
  });

  it("goes by the rule of any tooltip with no room under nor over the group", () => {
    assert.deepEqual(place(size(360, 40), box(150, 20, 420, 480), box(280, 20, 90)), { left: 280, top: 54 });
  });
});
