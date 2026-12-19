import assert from "node:assert/strict";
import { test } from "node:test";
import { StartScreen } from "./start-screen.ts";

const noTab = { tabs: 0, inView: false, laidOver: false };

test("as a start begins, neither the strip nor the welcome screen shows, so it does not flash before the first tab", () => {
  assert.deepEqual(new StartScreen().shows(noTab), { strip: false, welcome: false });
});

test("a start that takes long shows the welcome screen until a tab comes into view, with the tabs not in view above it", () => {
  const start = new StartScreen();
  assert.equal(start.allowWelcome(), true);
  assert.equal(start.allowWelcome(), false);
  assert.deepEqual(start.shows(noTab), { strip: false, welcome: true });
  assert.deepEqual(start.shows({ tabs: 1, inView: false, laidOver: false }), { strip: true, welcome: true });
  assert.deepEqual(start.shows({ tabs: 2, inView: true, laidOver: false }), { strip: true, welcome: false });
});

test("once the start ended, the welcome screen shows with no tab", () => {
  const start = new StartScreen();
  start.end();
  assert.equal(start.ended, true);
  assert.deepEqual(start.shows(noTab), { strip: false, welcome: true });
});

test("a view of gikli laid over them hides both", () => {
  const start = new StartScreen();
  start.end();
  assert.deepEqual(start.shows({ tabs: 0, inView: false, laidOver: true }), { strip: false, welcome: false });
  assert.deepEqual(start.shows({ tabs: 1, inView: true, laidOver: true }), { strip: false, welcome: false });
});

test("the focus on the welcome screen goes to the tab that comes into view while gikli starts", () => {
  const start = new StartScreen();
  assert.equal(start.handsOverFocus(true, true), true);
  assert.equal(start.handsOverFocus(false, true), false);
  assert.equal(start.handsOverFocus(true, false), false);
  start.end();
  assert.equal(start.handsOverFocus(true, true), false);
});

test("why something failed on the welcome screen goes, once, to the reopened tab that takes its place", () => {
  const start = new StartScreen<string>();
  start.say("not a Repository");
  assert.equal(start.takeSaid(), "not a Repository");
  assert.equal(start.takeSaid(), null);
});

test("what the welcome screen said goes once a tab takes its place", () => {
  const start = new StartScreen<string>();
  start.say("not a Repository");
  start.forget();
  assert.equal(start.takeSaid(), null);
});
