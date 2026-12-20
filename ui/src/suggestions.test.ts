// Tests of the text fields that suggest values (#470): which suggestions a text leaves, where the keys go, and what is shown as the
// user types and the suggestions come, in whatever order.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { narrow, narrowPrefixes, suggestionKey, suggestionLookup, type DrawnFocus, type SuggestionKeyPress } from "./suggestions.ts";

function press(key: string, over: Partial<SuggestionKeyPress> = {}): SuggestionKeyPress {
  return { key, code: key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, repeat: false, ...over };
}

const closed = { open: false, inFocus: false, held: null };
const open = { open: true, inFocus: false, held: null };
const focused = { open: true, inFocus: true, held: null };

describe("where the keys go in a field that suggests values", () => {
  it("opens the list with the arrows, on a suggestion, and with Alt, on none", () => {
    assert.equal(suggestionKey(press("ArrowDown"), closed), "open-first");
    assert.equal(suggestionKey(press("ArrowUp"), closed), "open-last");
    assert.equal(suggestionKey(press("ArrowDown", { altKey: true }), closed), "open");
    assert.equal(suggestionKey(press("ArrowUp", { altKey: true }), closed), "open");
  });

  it("moves in the open list with the arrows and by pages", () => {
    for (const key of ["ArrowDown", "ArrowUp", "PageUp", "PageDown"]) {
      assert.equal(suggestionKey(press(key), open), "move");
      assert.equal(suggestionKey(press(key), focused), "move");
    }
  });

  it("takes the suggestion in focus with Enter, and with Ctrl+Enter, which then saves no form", () => {
    assert.equal(suggestionKey(press("Enter"), focused), "take");
    assert.equal(suggestionKey(press("Enter", { ctrlKey: true }), focused), "take");
    assert.equal(suggestionKey(press("Enter", { metaKey: true }), focused), "take");
  });

  it("leaves Enter to the field with no suggestion in focus, the list closing", () => {
    assert.equal(suggestionKey(press("Enter"), open), "leave");
    assert.equal(suggestionKey(press("Enter", { ctrlKey: true }), open), "leave");
    assert.equal(suggestionKey(press("Enter"), closed), null);
  });

  it("does nothing while the Enter that took a suggestion, or the Escape that closed the list, is held down", () => {
    for (const key of ["Enter", "Escape"] as const) {
      assert.equal(suggestionKey(press(key, { repeat: true }), { ...closed, held: key }), "ignore");
      assert.equal(suggestionKey(press(key), { ...closed, held: key }), null);
    }
    assert.equal(suggestionKey(press("Escape", { repeat: true }), { ...closed, held: "Enter" }), null);
  });

  it("closes the open list with Escape, which goes no further, and leaves it to the dialog or the view with no list", () => {
    assert.equal(suggestionKey(press("Escape"), open), "close");
    assert.equal(suggestionKey(press("Escape"), closed), null);
  });

  it("closes the list on Tab, which moves on", () => {
    assert.equal(suggestionKey(press("Tab"), focused), "leave");
    assert.equal(suggestionKey(press("Unidentified", { code: "Tab", shiftKey: true }), open), "leave");
    assert.equal(suggestionKey(press("Tab"), closed), null);
  });

  it("goes back to the text with the keys that move the cursor in it", () => {
    for (const key of ["ArrowLeft", "ArrowRight", "Home", "End"]) {
      assert.equal(suggestionKey(press(key), focused), "back");
      assert.equal(suggestionKey(press(key), open), null);
      assert.equal(suggestionKey(press(key), closed), null);
    }
  });

  it("keeps the keys that select text, the shortcuts and an input method's to the field", () => {
    assert.equal(suggestionKey(press("ArrowDown", { shiftKey: true }), open), null);
    assert.equal(suggestionKey(press("ArrowDown", { ctrlKey: true }), open), null);
    assert.equal(suggestionKey(press("Enter", { isComposing: true }), focused), null);
    assert.equal(suggestionKey(press("Escape", { altKey: true }), open), null);
    assert.equal(suggestionKey(press("a"), focused), null);
    assert.equal(suggestionKey(press("PageDown"), closed), null);
  });
});

describe("which suggestions a text leaves", () => {
  const branches = ["main", "feature/cart", "bugfix/Main-menu", "release/2.0"];

  it("leaves those that hold the text, whatever the case, in their order", () => {
    assert.deepEqual(narrow(branches, "MAIN"), ["main", "bugfix/Main-menu"]);
    assert.deepEqual(narrow(branches, "/"), ["feature/cart", "bugfix/Main-menu", "release/2.0"]);
  });

  it("leaves a new branch the prefixes that start with the text, other than the one typed", () => {
    const prefixes = ["bugfix/", "feature/", "Feature/ui/"];
    assert.deepEqual(narrowPrefixes(prefixes, "f"), ["feature/", "Feature/ui/"]);
    assert.deepEqual(narrowPrefixes(prefixes, "fix"), []);
    assert.deepEqual(narrowPrefixes(prefixes, "feature/"), ["Feature/ui/"]);
    assert.deepEqual(narrowPrefixes(prefixes, ""), prefixes);
  });

  it("leaves all of them for no text, and none for a text none holds", () => {
    assert.deepEqual(narrow(branches, ""), branches);
    assert.deepEqual(narrow(branches, "v9"), []);
  });
});

/** A lookup whose source answers when the test says so, with what it was asked and what it drew. */
function watched() {
  const field = { text: "" };
  const asked: { text: string; answer(found: string[]): Promise<void>; fail(): Promise<void> }[] = [];
  const drawn: [readonly string[], DrawnFocus][] = [];
  const settled = () => new Promise<void>((resolve) => setImmediate(resolve));
  const lookup = suggestionLookup({
    text: () => field.text,
    delay: 150,
    source: (text) =>
      new Promise<string[]>((resolve, reject) => {
        asked.push({
          text,
          answer: (found) => (resolve(found), settled()),
          fail: () => (reject(new Error("git failed")), settled()),
        });
      }),
    draw: (suggestions, focus) => drawn.push([suggestions, focus]),
  });
  /** The user writes `text` in the field and stops. */
  const type = (text: string) => {
    field.text = text;
    lookup.typed();
    mock.timers.tick(150);
  };
  return { field, asked, drawn, lookup, type };
}

describe("what a field with suggestions shows as the user types and the suggestions come", () => {
  mock.timers.enable({ apis: ["setTimeout"] });

  it("asks once the user stops typing, and shows the answer with the focus where it was", async () => {
    const { field, asked, drawn, lookup } = watched();
    field.text = "f";
    lookup.typed();
    mock.timers.tick(100);
    field.text = "fe";
    lookup.typed();
    mock.timers.tick(149);
    assert.equal(asked.length, 0);
    mock.timers.tick(1);
    assert.deepEqual(asked.map(({ text }) => text), ["fe"]);
    await asked[0]!.answer(["feature/", "hotfix/fe/"]);
    assert.deepEqual(drawn.at(-1), [["feature/", "hotfix/fe/"], "keep"]);
  });

  it("narrows what it has at once as the user types, with no suggestion in focus", async () => {
    const { asked, drawn, type, field, lookup } = watched();
    type("fe");
    await asked[0]!.answer(["feature/", "hotfix/fe/"]);
    field.text = "fea";
    lookup.typed();
    assert.deepEqual(drawn.at(-1), [["feature/"], "none"]);
  });

  it("drops the answer to a text that later typing overtook", async () => {
    const { asked, drawn, type } = watched();
    type("f");
    type("v");
    await asked[1]!.answer(["v0.1"]);
    await asked[0]!.answer(["feature/"]);
    assert.deepEqual(drawn.at(-1), [["v0.1"], "keep"]);
  });

  it("shows nothing that comes after the list was dismissed, as by Escape or by leaving the field", async () => {
    const { asked, drawn, type, lookup, field } = watched();
    type("f");
    lookup.dismiss();
    const before = drawn.length;
    await asked[0]!.answer(["feature/"]);
    assert.equal(drawn.length, before);
    // Nor does a pause still running ask.
    field.text = "fe";
    lookup.typed();
    lookup.dismiss();
    mock.timers.tick(150);
    assert.equal(asked.length, 1);
  });

  it("asks at once when the list is opened, and puts the focus where the key that opened it says", async () => {
    const { asked, drawn, lookup, field } = watched();
    field.text = "ma";
    lookup.show("typed", "last");
    assert.deepEqual(asked.map(({ text }) => text), ["ma"]);
    await asked[0]!.answer(["main", "feature/cart"]);
    assert.deepEqual(drawn, [[["main"], "last"]]);
  });

  it("opens the whole list, whatever the field holds, which typing then narrows", async () => {
    const { asked, drawn, lookup, field } = watched();
    field.text = "main";
    lookup.show("whole", "none");
    assert.deepEqual(asked.map(({ text }) => text), [""]);
    await asked[0]!.answer(["main", "feature/cart"]);
    assert.deepEqual(drawn, [[["main", "feature/cart"], "none"]]);
    field.text = "cart";
    lookup.typed();
    assert.deepEqual(drawn.at(-1), [["feature/cart"], "none"]);
  });

  it("opens the whole list with the chevron over a narrowed one, and dismisses it on the next press", async () => {
    const { asked, drawn, lookup, type } = watched();
    type("ma");
    await asked[0]!.answer(["main"]);
    assert.equal(lookup.pressChevron(true), true);
    assert.equal(asked.at(-1)!.text, "");
    await asked.at(-1)!.answer(["main", "dev"]);
    assert.deepEqual(drawn.at(-1), [["main", "dev"], "none"]);
    assert.equal(lookup.pressChevron(true), false);
  });

  it("dismisses the whole list on a second press that comes before it does", async () => {
    const { asked, drawn, lookup } = watched();
    assert.equal(lookup.pressChevron(false), true);
    assert.equal(lookup.pressChevron(false), false);
    await asked[0]!.answer(["main"]);
    assert.deepEqual(drawn, []);
    assert.equal(asked.length, 1);
  });

  it("asks for the whole list again once what it opened is no longer open", async () => {
    const { asked, lookup, type } = watched();
    lookup.pressChevron(false);
    await asked[0]!.answer(["main"]);
    assert.equal(lookup.pressChevron(false), true);
    await asked[1]!.answer(["main"]);
    // Typing narrows it: the next press opens it whole again.
    type("ma");
    assert.equal(lookup.pressChevron(true), true);
  });

  it("narrows what it has by the rule of the field", async () => {
    const drawn: [readonly string[], DrawnFocus][] = [];
    let text = "";
    const lookup = suggestionLookup({
      text: () => text,
      delay: 150,
      source: () => ["bugfix/", "feature/"],
      leaves: narrowPrefixes,
      draw: (suggestions, focus) => drawn.push([suggestions, focus]),
    });
    lookup.show("whole", "none");
    text = "f";
    lookup.typed();
    assert.deepEqual(drawn.at(-1), [["feature/"], "none"]);
    lookup.dismiss();
  });

  it("forgets what it has once the field is about something else", async () => {
    const { asked, drawn, lookup, type, field } = watched();
    type("");
    await asked[0]!.answer(["main"]);
    type("m");
    lookup.forget();
    const before = drawn.length;
    await asked[1]!.answer(["main"]);
    assert.equal(drawn.length, before);
    field.text = "";
    lookup.typed();
    assert.deepEqual(drawn.at(-1), [[], "none"]);
  });

  it("says whether there is any suggestion at all, whatever the field holds, which typing does not overtake", async () => {
    const { field, asked, lookup, type } = watched();
    const said: boolean[] = [];
    field.text = "ma";
    lookup.checkForAny((any) => said.push(any));
    assert.deepEqual(asked.map(({ text }) => text), [""]);
    type("mai");
    await asked[0]!.answer([]);
    assert.deepEqual(said, [false]);
    lookup.checkForAny((any) => said.push(any));
    await asked.at(-1)!.answer(["main"]);
    assert.deepEqual(said, [false, true]);
  });

  it("says nothing of the suggestions of what the field is no longer about", async () => {
    const { asked, lookup } = watched();
    const said: boolean[] = [];
    lookup.checkForAny((any) => said.push(any));
    lookup.forget();
    await asked[0]!.answer([]);
    assert.deepEqual(said, []);
  });

  it("shows no suggestion when they cannot be read", async () => {
    const { asked, drawn, type } = watched();
    type("m");
    await asked[0]!.fail();
    assert.deepEqual(drawn.at(-1), [[], "keep"]);
  });

  it("takes what is at hand with no pause, and shows it at once", () => {
    const drawn: [readonly string[], DrawnFocus][] = [];
    const lookup = suggestionLookup({
      text: () => "ma",
      delay: 0,
      source: () => ["main", "dev"],
      draw: (suggestions, focus) => drawn.push([suggestions, focus]),
    });
    lookup.typed();
    assert.deepEqual(drawn.at(-1), [["main"], "keep"]);
    lookup.show("typed", "first");
    assert.deepEqual(drawn.at(-1), [["main"], "first"]);
  });
});
