// What a dialog offers and whether it runs: another offer that reaches it while its action runs is refused.

import assert from "node:assert/strict";
import { it } from "node:test";

import { offeredAction } from "./offered-action.ts";

it("refuses another offer while the action runs, and keeps the one that runs", () => {
  const dialog = offeredAction<string>();
  dialog.offer("api");
  assert.equal(dialog.start(), "api");

  assert.equal(dialog.offer("web"), false);

  dialog.end();
  assert.equal(dialog.start(), "api", "what failed can be tried again");
});

it("takes a new offer once the action ended", () => {
  const dialog = offeredAction<string>();
  dialog.offer("api");
  dialog.start();
  dialog.end();

  assert.equal(dialog.offer("web"), true);

  assert.equal(dialog.start(), "web");
});

it("starts nothing while the action runs, or with nothing offered", () => {
  const dialog = offeredAction<string>();
  assert.equal(dialog.start(), null);
  dialog.offer("api");
  dialog.start();
  assert.equal(dialog.running(), true);
  assert.equal(dialog.start(), null);
  dialog.end();
  dialog.withdraw();
  assert.equal(dialog.start(), null);
});
