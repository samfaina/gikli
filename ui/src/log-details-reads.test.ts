// Tests of which answers to the reads of a commit's details the card of the Log draws, as reads overtake one another and
// fail, and of what it keeps of them from one drawing to the next (#553).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { detailsReads } from "./log-details-reads.ts";

describe("what the card of the Log draws of the reads of a commit's details", () => {
  it("draws what a read answers, and not again what is on screen", () => {
    const reads = detailsReads();
    assert.equal(reads.onScreen(), false);
    assert.equal(reads.begin().answered("one tag"), true);
    assert.equal(reads.onScreen(), true);
    assert.equal(reads.begin().answered("one tag"), false);
    assert.equal(reads.begin().answered("two tags"), true);
  });

  it("draws nothing a later read overtook, whichever answers first", () => {
    const reads = detailsReads();
    const older = reads.begin();
    const newer = reads.begin();
    assert.equal(newer.answered("two tags"), true);
    assert.equal(older.answered("one tag"), false);

    const oldest = reads.begin();
    reads.begin();
    assert.equal(oldest.answered("three tags"), false);
  });

  it("draws the same answer again after a failure took its place", () => {
    const reads = detailsReads();
    reads.begin().answered("one tag");
    assert.equal(reads.begin().failed(), true);
    assert.equal(reads.onScreen(), false);
    assert.equal(reads.begin().answered("one tag"), true);
  });

  it("shows no failure a later read overtook", () => {
    const reads = detailsReads();
    const older = reads.begin();
    reads.begin().answered("one tag");
    assert.equal(older.failed(), false);
    assert.equal(reads.onScreen(), true);
  });

  it("forgets what is drawn, and the reads still on their way, for another commit", () => {
    const reads = detailsReads();
    reads.begin().answered("one tag");
    const before = reads.begin();
    reads.forget();
    assert.equal(reads.onScreen(), false);
    assert.equal(before.answered("two tags"), false);
    assert.equal(before.failed(), false);
  });

  it("keeps a list shown whole while the commit is drawn again, and not for another", () => {
    const reads = detailsReads();
    assert.equal(reads.isWhole("refs"), false);
    reads.showWhole("refs");
    reads.begin().answered("eight tags");
    assert.equal(reads.isWhole("refs"), true);
    assert.equal(reads.isWhole("branches"), false);
    reads.forget();
    assert.equal(reads.isWhole("refs"), false);
  });
});
