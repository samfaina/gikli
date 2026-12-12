// Tests of where the focus goes when the notifications of a Project are drawn again while one of them held it (#234).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { focusOnRedraw } from "./notification-focus.ts";

describe("where the focus goes when the notifications are drawn again", () => {
  it("stays on the notification that held it while it still shows, as when another one comes", () => {
    assert.deepEqual(focusOnRedraw(3, [3, 7]), { to: "same", id: 3 });
  });

  it("goes to the notification after it once it goes", () => {
    assert.deepEqual(focusOnRedraw(3, [1, 5, 8]), { to: "other", id: 5 });
  });

  it("goes to the notification before it once the last one goes", () => {
    assert.deepEqual(focusOnRedraw(8, [1, 5]), { to: "other", id: 5 });
  });

  it("goes past the notifications once none is left", () => {
    assert.deepEqual(focusOnRedraw(3, []), { to: "past" });
  });
});
