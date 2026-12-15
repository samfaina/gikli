// Tests of what the Repository selector marks for each Repository of a Project, and for those out of view (#294).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { heldOutOfView, heldStates, markerOf, sameState, type RepositoryState } from "./repository-state.ts";

const calm: RepositoryState = { running: false, operationInProgress: false, changes: false };
const state = (held: Partial<RepositoryState>): RepositoryState => ({ ...calm, ...held });

describe("the marker of a Repository", () => {
  it("is none while nothing holds", () => {
    assert.equal(markerOf(calm), null);
  });

  it("is the one that holds when only one does", () => {
    assert.equal(markerOf(state({ changes: true })), "changes");
    assert.equal(markerOf(state({ operationInProgress: true })), "operationInProgress");
    assert.equal(markerOf(state({ running: true })), "running");
  });

  it("goes by the priority of the tab: a running operation, then an Operation in progress, then uncommitted changes", () => {
    assert.equal(markerOf(state({ running: true, operationInProgress: true, changes: true })), "running");
    assert.equal(markerOf(state({ operationInProgress: true, changes: true })), "operationInProgress");
  });
});

describe("the states that hold for a Repository", () => {
  it("lists every one that holds, in the order of the priority", () => {
    assert.deepEqual(heldStates(state({ changes: true, running: true })), ["running", "changes"]);
    assert.deepEqual(heldStates(state({ changes: true, running: true, operationInProgress: true })), ["running", "operationInProgress", "changes"]);
    assert.deepEqual(heldStates(calm), []);
  });
});

describe("what holds out of view", () => {
  const roots = ["/p/platform", "/p/api", "/p/web"];

  it("leaves out the Repository in view, whatever it has", () => {
    const states = new Map([["/p/platform", state({ running: true, operationInProgress: true, changes: true })]]);
    assert.deepEqual(heldOutOfView(states, roots, "/p/platform"), []);
  });

  it("lists every state that holds in some other Repository, by priority, once each", () => {
    const states = new Map([
      ["/p/api", state({ changes: true })],
      ["/p/web", state({ changes: true, running: true })],
    ]);
    assert.deepEqual(heldOutOfView(states, roots, "/p/platform"), ["running", "changes"]);
  });

  it("counts every Repository when none is in view", () => {
    const states = new Map([["/p/api", state({ operationInProgress: true })]]);
    assert.deepEqual(heldOutOfView(states, roots, null), ["operationInProgress"]);
  });

  it("ignores the state of a root the Project no longer holds", () => {
    const states = new Map([["/p/gone", state({ running: true })]]);
    assert.deepEqual(heldOutOfView(states, roots, "/p/platform"), []);
  });

  it("takes a Repository with no state read yet as calm", () => {
    assert.deepEqual(heldOutOfView(new Map(), roots, "/p/platform"), []);
  });
});

describe("whether two states are the same", () => {
  it("compares what holds, not the objects", () => {
    assert.equal(sameState(state({ changes: true }), state({ changes: true })), true);
    assert.equal(sameState(state({ changes: true }), state({ running: true })), false);
    assert.equal(sameState(calm, undefined), true);
  });
});
