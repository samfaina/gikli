// Tests of where a form in a modal dialog starts and when Ctrl+Enter runs its primary action (#297).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { shortcutRuns, startingField, startingSelection, takesShortcut, type FormField, type PrimaryAction } from "./modal-form.ts";

/** A field the user can reach, with text in it and not needed to save, unless `changes` says otherwise. */
const field = (changes: Partial<FormField> = {}): FormField => ({ reachable: true, required: false, empty: false, autofocus: false, ...changes });

/** A primary action that shows, is enabled and is no danger action, unless `changes` says otherwise. */
const primary = (changes: Partial<PrimaryAction> = {}): PrimaryAction => ({ shown: true, danger: false, enabled: true, ...changes });

describe("where a form in a modal dialog starts", () => {
  it("starts on the first field that is empty and that saving needs", () => {
    // Move with "New Changelist…" chosen: the target select, then Name, empty and needed.
    assert.equal(startingField([field(), field({ required: true, empty: true }), field()]), 1);
  });

  it("starts on the first field when every field saving needs has text", () => {
    // Rename: Name has the Changelist's name.
    assert.equal(startingField([field({ required: true }), field({ empty: true })]), 0);
  });

  it("starts on the first field when no field is needed", () => {
    // Comment: the comment alone, which can be empty.
    assert.equal(startingField([field({ empty: true })]), 0);
  });

  it("passes over a field the user cannot reach", () => {
    // Move with a Changelist chosen: Name is hidden, empty and needed, so the form starts on the target select.
    assert.equal(startingField([field(), field({ reachable: false, required: true, empty: true })]), 0);
    // New Changelist asked for nothing but a description: Name is hidden.
    assert.equal(startingField([field({ reachable: false, required: true, empty: true }), field({ empty: true })]), 1);
  });

  it("starts on the field marked to start on when no field saving needs is empty", () => {
    // Stash: the Repository select, then the message, which the user writes first.
    assert.equal(startingField([field(), field({ empty: true, autofocus: true }), field()]), 1);
  });

  it("starts on an empty field saving needs before the field marked to start on", () => {
    assert.equal(startingField([field({ autofocus: true }), field({ required: true, empty: true })]), 1);
  });

  it("passes over a field marked to start on that the user cannot reach", () => {
    assert.equal(startingField([field(), field({ reachable: false, autofocus: true })]), 0);
  });

  it("starts nowhere when no field can be reached, so the dialog starts on its safest action", () => {
    assert.equal(startingField([]), null);
    assert.equal(startingField([field({ reachable: false })]), null);
  });

  it("selects the text of a single-line field it starts on", () => {
    // Rename Changelist: Name, which the user types anew.
    assert.equal(startingSelection({ multiline: false }), "all");
  });

  it("puts the caret at the end of the text of a multi-line field it starts on", () => {
    // Comment on a Changelist: the comment the user came to edit, which the first key must not replace.
    assert.equal(startingSelection({ multiline: true }), "end");
  });
});

describe("Ctrl+Enter in a modal dialog", () => {
  it("is the shortcut of a primary action that shows and is no danger action", () => {
    assert.equal(takesShortcut(primary()), true);
    assert.equal(takesShortcut(primary({ enabled: false })), true, "a disabled action still says its shortcut");
  });

  it("is no shortcut in a dialog with no form, or of a primary action that is hidden or a danger action", () => {
    assert.equal(takesShortcut(null), false);
    assert.equal(takesShortcut(primary({ shown: false })), false);
    assert.equal(takesShortcut(primary({ danger: true })), false);
  });

  it("runs the primary action once, not on the repeats of a held key", () => {
    assert.equal(shortcutRuns(primary(), false), true);
    assert.equal(shortcutRuns(primary(), true), false);
  });

  it("does nothing while the primary action is disabled, as during a save", () => {
    assert.equal(shortcutRuns(primary({ enabled: false }), false), false);
  });

  it("never runs a danger action, a hidden one, or one in a dialog with no form", () => {
    assert.equal(shortcutRuns(primary({ danger: true }), false), false);
    assert.equal(shortcutRuns(primary({ shown: false }), false), false);
    assert.equal(shortcutRuns(null, false), false);
  });
});
