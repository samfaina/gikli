// Tests of what a row of the Log draws of its bullets and subject for the width of its column, and of what gives way as
// the column gets narrower (#553).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fitRow, cutForms, type RowWidths } from "./log-row-fit.ts";

/** A row with a bullet of 140 px, a count of 24 px and a subject of 300 px, in a column of `column` px. */
const row = (column: number, more: Partial<RowWidths> = {}): RowWidths => ({
  column,
  gap: 4,
  bullet: 140,
  head: false,
  cloud: 0,
  tag: null,
  count: 24,
  countBesideTag: 24,
  subject: 300,
  leastBullet: 84,
  leastSubject: 120,
  bulletEdges: 16,
  ...more,
});

describe("what a row of the Log draws in the width of its column", () => {
  it("draws the bullet and the subject whole where they fit", () => {
    // 140 + 4 + 24 + 4 + 300.
    assert.deepEqual(fitRow(row(472)), { tag: false, bullet: 140, subject: 300 });
    assert.deepEqual(fitRow(row(600)), { tag: false, bullet: 140, subject: 300 });
  });

  it("shortens the subject first, down to its least width", () => {
    assert.deepEqual(fitRow(row(400)), { tag: false, bullet: 140, subject: 228 });
    assert.deepEqual(fitRow(row(292)), { tag: false, bullet: 140, subject: 120 });
  });

  it("then shortens the bullet, down to its least width", () => {
    assert.deepEqual(fitRow(row(270)), { tag: false, bullet: 118, subject: 120 });
    assert.deepEqual(fitRow(row(236)), { tag: false, bullet: 84, subject: 120 });
  });

  it("keeps the room of the cloud in the least width of a bullet", () => {
    assert.deepEqual(fitRow(row(236, { cloud: 16 })), { tag: false, bullet: 100, subject: 104 });
  });

  it("then takes the rest from the subject", () => {
    assert.deepEqual(fitRow(row(160)), { tag: false, bullet: 84, subject: 44 });
    assert.deepEqual(fitRow(row(112)), { tag: false, bullet: 84, subject: 0 });
  });

  it("shrinks the bullet below its least width at last, and never the count", () => {
    // The column less the count and the gap before it.
    assert.deepEqual(fitRow(row(80)), { tag: false, bullet: 52, subject: 0 });
    assert.deepEqual(fitRow(row(80, { count: 0 })), { tag: false, bullet: 80, subject: 0 });
  });

  it("draws no bullet rather than one the edge of the column would slice", () => {
    assert.deepEqual(fitRow(row(40)), { tag: false, bullet: 0, subject: 0 });
  });

  it("keeps HEAD's bullet whole while the subject gives up its room, and shrinks it at last", () => {
    assert.deepEqual(fitRow(row(236, { head: true })), { tag: false, bullet: 140, subject: 64 });
    assert.deepEqual(fitRow(row(100, { head: true })), { tag: false, bullet: 72, subject: 0 });
  });

  it("keeps a bullet and a subject shorter than their least widths as wide as they are", () => {
    assert.deepEqual(fitRow(row(122, { bullet: 50, subject: 40 })), { tag: false, bullet: 50, subject: 40 });
    assert.deepEqual(fitRow(row(120, { bullet: 50, subject: 40 })), { tag: false, bullet: 50, subject: 38 });
  });

  it("draws the tag beside HEAD's bullet where the subject keeps its least width", () => {
    const head = { head: true, tag: 60, count: 24, countBesideTag: 20 };

    // 140 + 4 + 60 + 4 + 20 + 4 + 120.
    assert.deepEqual(fitRow(row(352, head)), { tag: true, bullet: 140, subject: 120 });
    assert.deepEqual(fitRow(row(600, head)), { tag: true, bullet: 140, subject: 300 });
    // One pixel less, and the tag goes to the count: the subject takes its room.
    assert.deepEqual(fitRow(row(351, head)), { tag: false, bullet: 140, subject: 179 });
  });

  it("draws the tag beside HEAD's bullet where the subject fits whole, however short it is", () => {
    const head = { head: true, tag: 60, countBesideTag: 0, subject: 50 };

    // 140 + 4 + 60 + 4 + 50.
    assert.deepEqual(fitRow(row(258, head)), { tag: true, bullet: 140, subject: 50 });
    assert.deepEqual(fitRow(row(257, head)), { tag: false, bullet: 140, subject: 50 });
  });
});

describe("a name that does not fit in its bullet", () => {
  it("gives up its folders first, marked while two letters of the rest still show after the mark", () => {
    assert.deepEqual(cutForms("feature/cart-totals"), { marked: "…/cart-totals", least: "…/ca…", leaf: "cart-totals" });
    assert.deepEqual(cutForms("origin/feature/cart-totals"), { marked: "…/cart-totals", least: "…/ca…", leaf: "cart-totals" });
    assert.deepEqual(cutForms("@acme/storefront@5.0.0"), { marked: "…/storefront@5.0.0", least: "…/st…", leaf: "storefront@5.0.0" });
  });

  it("asks for the whole of a last part of two letters or fewer", () => {
    assert.deepEqual(cutForms("release/v2"), { marked: "…/v2", least: "…/v2", leaf: "v2" });
  });

  it("has nothing to give up without folders", () => {
    assert.equal(cutForms("v1.0.0-rc.1"), null);
  });
});
