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
