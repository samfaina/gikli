import assert from "node:assert/strict";
import { test } from "node:test";
import { focusTarget, HeldFocus } from "./focus-target.ts";

test("the focus goes to the tab in view", () => {
  assert.equal(focusTarget({ inView: true, tabs: 2, started: true }), "tabInView");
  assert.equal(focusTarget({ inView: true, tabs: 1, started: false }), "tabInView");
});

test("with no tab, to Open Folder… on the welcome screen, as the strip and its + are gone", () => {
  assert.equal(focusTarget({ inView: false, tabs: 0, started: true }), "openFolder");
});

test("with tabs none of which is in view yet, as while a start reopens them, to the +", () => {
  assert.equal(focusTarget({ inView: false, tabs: 1, started: false }), "addProject");
});

test("with no tab while gikli starts, to the Navigation bar, as neither the strip nor the welcome screen shows yet", () => {
  assert.equal(focusTarget({ inView: false, tabs: 0, started: false }), "navigationBar");
});

test("a held focus moves on once, when there is something to take it", () => {
  const held = new HeldFocus<string>();
  held.hold("operation log");
  assert.equal(held.release("operation log"), true);
  assert.equal(held.release("operation log"), false);
});

test("a focus the user moved meanwhile stays where it is", () => {
  const held = new HeldFocus<string>();
  held.hold("operation log");
  assert.equal(held.release("settings"), false);
  assert.equal(held.release("operation log"), false);
});

test("with nothing held, no focus moves", () => {
  assert.equal(new HeldFocus<string>().release(null), false);
});
