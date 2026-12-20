// Tests of where the list a select opens goes in the window (#469): under its control, above it, or over it, and how tall.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { placeList } from "./list-place.ts";

describe("where a floating list goes", () => {
  const window = { width: 480, height: 320 };
  const control = (top: number, left = 100) => ({ left, top, bottom: top + 28 });
  const place = (at: { left: number; top: number; bottom: number }, width: number, height: number) =>
    placeList(at, { width, height }, window, 4);

  it("goes under its control when there is room there", () => {
    assert.deepEqual(place(control(40), 200, 100), { left: 100, top: 72, maxHeight: 312 });
  });

  it("goes above its control when there is no room under it", () => {
    assert.deepEqual(place(control(250), 200, 100), { left: 100, top: 146, maxHeight: 312 });
  });

  it("covers its control to show whole when there is room on neither side", () => {
    assert.deepEqual(place(control(140), 200, 200), { left: 100, top: 116, maxHeight: 312 });
  });

  it("takes the whole height of the window, and scrolls, when it is taller than it", () => {
    assert.deepEqual(place(control(140), 200, 900), { left: 100, top: 4, maxHeight: 312 });
  });

  it("never covers a control that stays in view, as a text field: it takes the side with more room, and scrolls", () => {
    const beside = (at: { left: number; top: number; bottom: number }, height: number) =>
      placeList(at, { width: 200, height }, window, 4, true);
    // Under and above it, when there is room there: the list takes no more than that side has, so it cannot grow over it.
    assert.deepEqual(beside(control(40), 100), { left: 100, top: 72, maxHeight: 244 });
    assert.deepEqual(beside(control(250), 100), { left: 100, top: 146, maxHeight: 242 });
    // Room on neither side: 144 px under a control at 140 and 132 above it; 204 above one at 212 and 72 under it.
    assert.deepEqual(beside(control(140), 200), { left: 100, top: 172, maxHeight: 144 });
    assert.deepEqual(beside(control(212), 900), { left: 100, top: 4, maxHeight: 204 });
  });

  it("stays inside the window at its right and left edges", () => {
    assert.equal(place(control(40, 440), 200, 100).left, 276);
    assert.equal(place(control(40, -20), 200, 100).left, 4);
    assert.equal(place(control(40, 100), 900, 100).left, 4);
  });

  it("stays inside the window when its control is scrolled out of it", () => {
    assert.equal(place(control(-200), 200, 100).top, 4);
    assert.equal(place(control(600), 200, 100).top, 216);
  });
});
