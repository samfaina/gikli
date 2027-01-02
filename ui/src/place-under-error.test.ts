// Tests of how far a list scrolls, and with how much of a tail, as an error over it comes and goes (#584).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { placeUnderError, type AfterChange } from "./place-under-error.ts";

/** A list 300 px high that holds 1000 px of commits, with no error over it. */
const AFTER: AfterChange = { error: 0, middle: false, view: 300, content: 1000 };

describe("commits on screen under an error", () => {
  it("scroll up by the height of one that appears, so that none moves", () => {
    const placed = placeUnderError(0, { scrolled: 120, stood: true }, { ...AFTER, error: 50, view: 250 });

    assert.deepEqual(placed, { room: 50, scroll: 170, tail: 0 });
  });

  it("scroll back by it when it goes", () => {
    const placed = placeUnderError(50, { scrolled: 170, stood: true }, AFTER);

    assert.deepEqual(placed, { room: 0, scroll: 120, tail: 0 });
  });

  it("are left alone while its height stays", () => {
    const placed = placeUnderError(50, { scrolled: 170, stood: true }, { ...AFTER, error: 50 });

    assert.deepEqual(placed, { room: 50, scroll: null, tail: null });
  });

  it("scroll by the difference when a taller one takes its place", () => {
    const placed = placeUnderError(50, { scrolled: 170, stood: true }, { ...AFTER, error: 80 });

    assert.deepEqual(placed, { room: 80, scroll: 200, tail: 0 });
  });

  it("get a tail as long as a short list lacks to scroll that far", () => {
    const placed = placeUnderError(0, { scrolled: 0, stood: true }, { error: 50, middle: false, view: 250, content: 90 });

    assert.deepEqual(placed, { room: 50, scroll: 50, tail: 210 });
  });

  it("never scroll above the top, and then need no tail", () => {
    const placed = placeUnderError(50, { scrolled: 20, stood: true }, { ...AFTER, content: 90 });

    assert.deepEqual(placed, { room: 0, scroll: 0, tail: 0 });
  });
});

describe("a card with no commits on screen", () => {
  it("moves none that come under an error already there", () => {
    const placed = placeUnderError(0, { scrolled: 0, stood: false }, { ...AFTER, error: 50 });

    assert.deepEqual(placed, { room: 50, scroll: null, tail: 0 });
  });

  it("has no error to make room for while words or an empty state are in its middle, whatever its message measures", () => {
    const placed = placeUnderError(50, { scrolled: 80, stood: true }, { ...AFTER, error: 400, middle: true });

    assert.deepEqual(placed, { room: 0, scroll: null, tail: 0 });
  });
});
