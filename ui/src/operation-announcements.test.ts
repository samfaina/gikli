// Which changes of a long operation a screen reader is told about, and which only change its row.

import assert from "node:assert/strict";
import { it } from "node:test";

import type { RunningOperation } from "./core";
import { announcedChange } from "./operation-announcements.ts";

const fetching: RunningOperation = {
  id: 1,
  operation: { kind: "fetchAll", repository: { root: "/work/api" } },
  progress: null,
  hook: null,
  cancellable: true,
};

it("announces the start of an operation", () => {
  assert.deepEqual(announcedChange(undefined, fetching), { kind: "start" });
});

const receiving: RunningOperation = { ...fetching, progress: { phase: "Receiving objects", percent: 35 } };

it("announces each new phase, the first included", () => {
  assert.deepEqual(announcedChange(fetching, receiving), { kind: "phase", phase: "Receiving objects" });
  const resolving = { ...fetching, progress: { phase: "Resolving deltas", percent: 0 } };
  assert.deepEqual(announcedChange(receiving, resolving), { kind: "phase", phase: "Resolving deltas" });
});

it("says nothing of a new percent of the same phase", () => {
  const further = { ...fetching, progress: { phase: "Receiving objects", percent: 36 } };
  assert.equal(announcedChange(receiving, further), null);
});

const hooked: RunningOperation = { ...receiving, hook: "pre-push" };

it("announces the hook the operation starts to wait on", () => {
  assert.deepEqual(announcedChange(receiving, hooked), { kind: "hook", hook: "pre-push" });
  assert.deepEqual(announcedChange(hooked, { ...hooked, hook: "reference-transaction" }), {
    kind: "hook",
    hook: "reference-transaction",
  });
});

it("says nothing when the hook ends, or of progress while it waits", () => {
  assert.equal(announcedChange(hooked, receiving), null);
  assert.equal(announcedChange(hooked, { ...hooked, progress: { phase: "Receiving objects", percent: 80 } }), null);
});

it("announces the end of an operation", () => {
  assert.deepEqual(announcedChange(hooked, undefined), { kind: "end" });
});

it("says nothing of an operation that does not run and did not", () => {
  assert.equal(announcedChange(undefined, undefined), null);
});
