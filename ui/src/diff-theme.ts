// The look of the editors of a diff, which CodeMirror draws: every value is a token of DESIGN.md
// (ui/src/tokens.css), so the editors follow the system's theme as the rest of the window does, and
// ui/design-tokens.test.js checks that this holds no literal values. What lays out the editors in the
// window, outside them, stays in styles.css.

import { EditorView } from "@codemirror/view";

export const diffTheme = EditorView.theme({
  "&": {
    backgroundColor: "var(--panel)",
    color: "var(--ink)",
    font: "var(--type-mono)",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-scroller": {
    font: "inherit",
  },
  ".cm-line": {
    padding: "0 var(--space-4)",
  },
  ".cm-gutters": {
    borderRight: "var(--line-hairline) solid var(--rule)",
    backgroundColor: "var(--panel)",
    color: "var(--ink-faint)",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 var(--space-3) 0 var(--space-5)",
  },
  ".cm-activeLine, .cm-activeLineGutter": {
    backgroundColor: "transparent",
  },
  // The native caret too, which the read-only previews show.
  ".cm-content": {
    caretColor: "var(--ink)",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--ink)",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--selection)",
  },
  ".cm-specialChar": {
    color: "var(--status-conflicted)",
  },

  // What the change removed, on the left, and added, on the right: the lines, and stronger, the words.
  "&.cm-merge-a .cm-changedLine, .cm-deletedChunk": {
    backgroundColor: "var(--diff-removed)",
  },
  "&.cm-merge-b .cm-changedLine, .cm-inlineChangedLine": {
    backgroundColor: "var(--diff-added)",
  },
  "&.cm-merge-a .cm-changedText, .cm-deletedChunk .cm-deletedText": {
    background: "var(--diff-removed-word)",
  },
  "&.cm-merge-b .cm-changedText": {
    background: "var(--diff-added-word)",
  },
  // The mark in the gutter beside each changed line, in the status color of what happened to it.
  ".cm-changeGutter": {
    width: "var(--size-change-mark)",
    padding: "0",
  },
  "&.cm-merge-a .cm-changedLineGutter, .cm-deletedLineGutter": {
    background: "var(--status-deleted)",
  },
  "&.cm-merge-b .cm-changedLineGutter": {
    background: "var(--status-added)",
  },

  // The marker in place of unchanged lines, which a click brings back.
  ".cm-collapsedLines": {
    display: "flex",
    alignItems: "center",
    gap: "var(--space-3)",
    padding: "var(--space-1) var(--space-5)",
    background: "var(--field)",
    color: "var(--ink-muted)",
    font: "var(--type-small)",
    cursor: "pointer",
  },
  ".cm-collapsedLines:hover": {
    background: "var(--field-hover)",
    color: "var(--ink)",
  },
  ".cm-collapsedLines::before, .cm-collapsedLines::after": {
    content: "none",
  },
  ".cm-collapsedLines .icon": {
    width: "var(--size-icon-small)",
    height: "var(--size-icon-small)",
  },

  // A block of the local side where git left a conflict, outlined from its first marker to its last.
  // The outline takes its width from the line's padding, so the text of the block stays in line with the lines around it.
  ".cm-conflict": {
    borderRight: "var(--line-outline) solid var(--status-conflicted)",
    borderLeft: "var(--line-outline) solid var(--status-conflicted)",
    padding: "0 calc(var(--space-4) - var(--line-outline))",
  },
  ".cm-conflict-first": {
    borderTop: "var(--line-outline) solid var(--status-conflicted)",
    borderTopLeftRadius: "var(--radius-xs)",
    borderTopRightRadius: "var(--radius-xs)",
  },
  ".cm-conflict-last": {
    borderBottom: "var(--line-outline) solid var(--status-conflicted)",
    borderBottomLeftRadius: "var(--radius-xs)",
    borderBottomRightRadius: "var(--radius-xs)",
  },
  ".cm-conflict-first, .cm-conflict-last": {
    color: "var(--status-conflicted)",
    fontWeight: "var(--weight-strong)",
  },
});
