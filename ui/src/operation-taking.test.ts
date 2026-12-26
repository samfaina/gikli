// Tests of the actions being taken on an Operation in progress: where the focus was as they started, and which read spends that.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createOperationTaking } from "./operation-taking.ts";

describe("the actions being taken on an operation", () => {
  it("count the focus one started with in the banner in the read of the operation after it", () => {
    const taking = createOperationTaking();
    taking.start(true);
    taking.end();
    assert.equal(taking.operationRead(), true);
  });

  it("count it once: a banner that goes later, with no action taken, had no focus", () => {
    const taking = createOperationTaking();
    taking.start(true);
    taking.end();
    taking.operationRead();
    assert.equal(taking.operationRead(), false);
  });

  it("still count it after a read that comes while the action is being taken", () => {
    const taking = createOperationTaking();
    taking.start(true);
    assert.equal(taking.operationRead(), true);
    taking.end();
    assert.equal(taking.operationRead(), true);
  });

  it("do not count a focus that was elsewhere", () => {
    const taking = createOperationTaking();
    taking.start(false);
    taking.end();
    assert.equal(taking.operationRead(), false);
  });

  it("are being taken until every one ended", () => {
    const taking = createOperationTaking();
    assert.equal(taking.any(), false);
    taking.start(true);
    taking.start(true);
    taking.end();
    assert.equal(taking.any(), true);
    taking.end();
    assert.equal(taking.any(), false);
  });
});
