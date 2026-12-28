// The side-by-side diff of a changed file. The core decides what differs, what collapses and which
// file comes next; this shows it in CodeMirror (ADR-0002), which keeps the two sides aligned and
// scrolling together and follows the user's edits until they save.

import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { Change, MergeView, diff as diffOfEdit } from "@codemirror/merge";
import { EditorState, Prec, RangeSetBuilder, StateEffect, StateField, Text, type Extension } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, drawSelection, highlightSpecialChars, keymap, lineNumbers, type DecorationSet } from "@codemirror/view";

import {
  readDiff,
  readStagingDiff,
  saveLocalFile,
  saveUnstagedFile,
  type FileDiff,
  type LineRange,
  type LocalReadOnly,
  type Repository,
  type StagingSide,
  type TextDiff,
} from "./core";
import { isInView, isShowBesideKey, regionsBesideLine, type FoldedRegion } from "./folded-regions";
import { diffTheme } from "./diff-theme";
import { backButton } from "./back";
import { hasShortcutKey, isMac, pathNodes, type Elements } from "./dom";
import { plainFact } from "./empty-state";
import { headerAction } from "./header-actions";
import { type IconName, icon } from "./icons";
import { ask } from "./question-dialog";
import { t, type StringKey } from "./strings";

/** What the diff view needs from the window around it. */
export interface DiffViewHost {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** What to show for an error from the core with `button` inside it, as the way out of it. */
  errorViewWithButton(error: unknown, button: HTMLButtonElement): HTMLElement;
  /** The diff took the place of the changes view. */
  opened(): void;
  /** The changes view is back, and the user was last looking at the file at `path`. */
  closed(path: string): void;
}

export interface DiffView {
  /** Shows the diff of the file at `path` on `side` of the index, or against HEAD when it is left out, first saving what the user edited in the file shown. */
  open(repository: Repository, path: string, side?: StagingSide | null): Promise<void>;
  /** Saves what the user edited and goes back to the changes view. Stays when that fails. */
  close(): Promise<void>;
  /** Saves what the user edited, and returns whether nothing is left unsaved. */
  saveEdits(): Promise<boolean>;
  /** Reads the file shown again, unless it holds edits the user has not saved. */
  refresh(): Promise<void>;
  /** The root of the Repository of the file shown, if any. */
  shownRoot(): string | null;
}

/** The file shown, with what it takes to show it and to save it. */
interface Shown {
  diff: FileDiff;
  /** The side of the index asked for, which next and previous file stay on. A conflicted file has a diff on no side. */
  side: StagingSide | null;
  /** The editors, when the file has a text diff. */
  merge: MergeView | null;
  /** The local side as it is on disk. */
  savedLocal: Text;
}

const READ_ONLY_LABELS: Record<LocalReadOnly, StringKey> = {
  turnedOff: "diffLocalSideTurnedOff",
  noLocalFile: "diffLocalSideMissing",
  notUtf8: "diffLocalSideNotUtf8",
  symbolicLink: "diffLocalSideLink",
  index: "diffLocalSideIndex",
  revision: "diffLocalSideRevision",
  stash: "diffLocalSideStash",
};

/** The diff of the file at `path` on `side` of the index, or against HEAD when `side` is null. */
function readFile(repository: Repository, path: string, side: StagingSide | null): Promise<FileDiff> {
  return side === null ? readDiff(repository, path) : readStagingDiff(repository, path, side);
}

/**
 * Indents and outdents with the shortcut key and the keys where a US keyboard has ] and [, whatever they type: a layout that types
 * the brackets with AltGr cannot type Ctrl+]. Alt is no part of it, as AltGr+] arrives as Ctrl+Alt+] and has to type the bracket.
 * A key that types a bracket is left to `defaultKeymap`, which binds Ctrl+] and Ctrl+[ by what they type. It goes before that
 * keymap, which would otherwise take a key by its key code: the Swedish å, where [ is, has the one of ].
 */
const indentByKeyPosition = Prec.high(
  EditorView.domEventHandlers({
    keydown(event, view) {
      if (!hasShortcutKey(event) || event.altKey || event.shiftKey || event.key === "]" || event.key === "[") {
        return false;
      }
      if (event.code === "BracketRight") {
        return indentMore(view);
      }
      return event.code === "BracketLeft" && indentLess(view);
    },
  }),
);

/**
 * CodeMirror's `defaultKeymap` without Ctrl+Alt+\\, which reindents the selected lines: AltGr+\\ arrives as it, so a layout that types
 * the backslash with AltGr could not type it. With no language set, reindenting only takes the indentation away.
 */
const editingKeymap = defaultKeymap.filter((binding) => binding.key !== "Mod-Alt-\\");

/**
 * Brings back the folded region beside the cursor with the shortcut key and the key {@link isShowBesideKey} takes, through `show`.
 * It goes before {@link indentByKeyPosition}, which would take the = a layout types where a US keyboard has ].
 */
function showBesideByKey(show: (view: EditorView) => void): Extension {
  return Prec.high(
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (!hasShortcutKey(event) || !isShowBesideKey(event)) {
          return false;
        }
        show(view);
        return true;
      },
    }),
  );
}

/** The key of {@link showBesideByKey}, as assistive technology is told of it. */
function showBesideKeyshortcut(): string {
  return isMac() ? "Meta+=" : "Control+=";
}

/**
 * What the local side says of its shortcuts: in its tooltip, which goes under the label of the side, the element with the id
 * `label`, and to assistive technology. The indent ones only while it can be edited.
 */
function localShortcutAttributes(label: string, editable: boolean): Record<string, string> {
  const mac = isMac();
  const showBeside = t(mac ? "diffShowBesideShortcutMac" : "diffShowBesideShortcut");
  const indent = t(mac ? "diffIndentShortcutsMac" : "diffIndentShortcuts");
  const indentKeys = mac ? "Meta+] Meta+[" : "Control+] Control+[";
  return {
    title: editable ? `${indent}\n${showBeside}` : showBeside,
    "aria-keyshortcuts": editable ? `${indentKeys} ${showBesideKeyshortcut()}` : showBesideKeyshortcut(),
    // gikli focuses this side as the diff opens, which is no moment for a tooltip.
    "data-tooltip-focus": "tab",
    // The editor is as tall as its file, which would take its tooltip far from what shows of it.
    "data-tooltip-anchor": label,
  };
}

/** Brings back the lines of the collapsed region with this index. */
const expandRegion = StateEffect.define<number>();

/** The marker in place of the lines of a collapsed region. A click brings them back on both sides. */
class CollapsedLines extends WidgetType {
  constructor(
    readonly count: number,
    readonly expand: () => void,
    /** The tooltip of the marker, where there is more to say than the marker does. */
    readonly hint: string | null,
  ) {
    super();
  }

  override eq(other: CollapsedLines): boolean {
    return this.count === other.count;
  }

  override toDOM(): HTMLElement {
    const marker = document.createElement("div");
    marker.className = "cm-collapsedLines";
    marker.dataset.testid = "diff-collapsed-lines";
    marker.append(icon("chevrons-up-down"), document.createTextNode(t("diffUnchangedLines", { count: String(this.count) })));
    if (this.hint !== null) {
      marker.title = this.hint;
    }
    marker.addEventListener("click", this.expand);
    return marker;
  }

  override ignoreEvent(event: Event): boolean {
    return event instanceof MouseEvent;
  }
}

/** The collapsed regions of a side that are still hidden, each as the marker in place of its lines. */
const foldedLines = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(hidden, transaction) {
    let updated = hidden.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(expandRegion)) {
        updated = updated.update({ filter: (_from, _to, decoration) => decoration.spec.region !== effect.value });
      }
    }
    return updated;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Collapses `regions`, lines of the side this goes on. `expand` brings one back by its index, and `hint` is its tooltip. */
function collapsedLines(regions: LineRange[], expand: (index: number) => void, hint: string | null = null): Extension {
  return foldedLines.init((state) => {
    const hidden = new RangeSetBuilder<Decoration>();
    regions.forEach((region, index) => {
      if (region.end <= state.doc.lines) {
        hidden.add(
          state.doc.line(region.start + 1).from,
          state.doc.line(region.end).to,
          Decoration.replace({
            block: true,
            widget: new CollapsedLines(region.end - region.start, () => expand(index), hint),
            region: index,
          }),
        );
      }
    });
    return hidden.finish();
  });
}

/** The regions still hidden in `state`, each by its index and the lines it hides, counted from 1. */
function foldedRegions(state: EditorState): (FoldedRegion & { index: number })[] {
  const found = [];
  for (const hidden = state.field(foldedLines).iter(); hidden.value !== null; hidden.next()) {
    const index: number = hidden.value.spec.region;
    found.push({ index, first: state.doc.lineAt(hidden.from).number, last: state.doc.lineAt(hidden.to).number });
  }
  return found;
}

/** Brings back the lines of `regions` on both sides of `merge`. */
function expandRegions(merge: MergeView, regions: readonly { index: number }[]): void {
  dispatchOnBothSides(
    merge,
    regions.map(({ index }) => expandRegion.of(index)),
  );
}

/** Brings back the lines of `regions`, and keeps the line of the cursor of `view`, a side of `merge`, where it was on screen. */
function expandKeepingCursorLine(merge: MergeView, view: EditorView, regions: readonly { index: number }[]): void {
  const line = () => view.lineBlockAt(view.state.selection.main.head);
  const lineTop = (): number => line().top - merge.dom.scrollTop;
  const before = lineTop();
  // With the cursor's line off screen there is nothing to keep, and CodeMirror keeps what is in view.
  const shows = isInView(before, line().height, merge.dom.clientHeight);
  expandRegions(merge, regions);
  if (!shows) {
    return;
  }
  const keep = (): void => {
    const scrollTop = merge.dom.scrollTop + lineTop() - before;
    // With too little below the cursor to scroll that far, as in a short file, the editors get room past their end.
    if (scrollTop > merge.dom.scrollHeight - merge.dom.clientHeight) {
      (merge.dom.firstElementChild as HTMLElement).style.minHeight = `${scrollTop + merge.dom.clientHeight}px`;
    }
    merge.dom.scrollTop = scrollTop;
  };
  keep();
  // CodeMirror measures in the next frame, and there keeps a scroller that was at its foot at its foot.
  requestAnimationFrame(keep);
}

/** Sets the conflict blocks of the local side, as the core found them in the file as it is now. */
const setConflicts = StateEffect.define<LineRange[]>();

/** A conflict block in the editor: where its first line and its last line start. */
interface ConflictBlock {
  first: number;
  last: number;
}

/** The blocks of `ranges`, lines of `doc` counted from 0. */
function blocksIn(doc: Text, ranges: LineRange[]): ConflictBlock[] {
  return ranges
    .filter((range) => range.start < range.end && range.end <= doc.lines)
    .map((range) => ({ first: doc.line(range.start + 1).from, last: doc.line(range.end).from }));
}

/** The lines of `blocks` in `doc`, each outlined as a part of its block, the first and the last as its markers. */
function conflictDecorations(doc: Text, blocks: ConflictBlock[]): DecorationSet {
  const outlined = new RangeSetBuilder<Decoration>();
  for (const block of blocks) {
    const first = doc.lineAt(block.first).number;
    const last = doc.lineAt(block.last).number;
    for (let number = first; number <= last; number++) {
      const classes = ["cm-conflict"];
      if (number === first) {
        classes.push("cm-conflict-first");
      }
      if (number === last) {
        classes.push("cm-conflict-last");
      }
      const start = doc.line(number).from;
      outlined.add(start, start, Decoration.line({ class: classes.join(" ") }));
    }
  }
  return outlined.finish();
}

/**
 * Outlines the conflict blocks of the local side, `ranges` at first. Each block follows the user's edits from its first line to its
 * last, the lines typed into it included, until {@link setConflicts} sets them again; one whose last line goes above its first goes.
 */
function conflictBlocks(ranges: LineRange[]): Extension {
  const field = StateField.define<ConflictBlock[]>({
    create: (state) => blocksIn(state.doc, ranges),
    update(blocks, transaction) {
      let updated = blocks;
      if (transaction.docChanged) {
        // A line typed in front of a marker goes above the block, so the marker keeps its line.
        updated = blocks
          .map(({ first, last }) => ({ first: transaction.changes.mapPos(first, 1), last: transaction.changes.mapPos(last, 1) }))
          .filter(({ first, last }) => first <= last);
      }
      for (const effect of transaction.effects) {
        if (effect.is(setConflicts)) {
          updated = blocksIn(transaction.state.doc, effect.value);
        }
      }
      return updated;
    },
  });
  return [field, EditorView.decorations.compute([field], (state) => conflictDecorations(state.doc, state.field(field)))];
}

/** The position in `doc` where the line `line`, counted from 0, starts, or its end past the last line. */
function positionOfLine(doc: Text, line: number): number {
  return line < doc.lines ? doc.line(line + 1).from : doc.length;
}

/**
 * A document of the lines of `text`, which has `\n` between them. CodeMirror takes a carriage return
 * in a string for a line break as well, and to git it is part of the line.
 */
function documentOf(text: string | null): Text {
  return Text.of((text ?? "").split("\n"));
}

/** The ids of the labels over the two sides of a diff, which name them. */
export interface SideLabels {
  older: string;
  newer: string;
}

/**
 * A read-only side-by-side view of `text` in `parent`, as the preview of a file history shows a
 * revision. It keeps to the differences the core found, and hides the regions it collapsed until
 * the user clicks them. Where its sides have labels over them, `labels` names them by those.
 */
export function createDiffPreview(parent: HTMLElement, text: TextDiff, labels: SideLabels | null = null): MergeView {
  const headDocument = documentOf(text.head);
  const localDocument = documentOf(text.local);
  const differences = text.differences.map(
    ({ head: inHead, local: inLocal }) =>
      new Change(
        positionOfLine(headDocument, inHead.start),
        positionOfLine(headDocument, inHead.end),
        positionOfLine(localDocument, inLocal.start),
        positionOfLine(localDocument, inLocal.end),
      ),
  );
  const expand = (index: number): void => expandRegions(merge, [{ index }]);
  const shared: Extension = [
    lineNumbers(),
    highlightSpecialChars(),
    EditorState.readOnly.of(true),
    diffTheme,
  ];
  const named = (label: string | undefined): Extension => (label === undefined ? [] : EditorView.contentAttributes.of({ "aria-labelledby": label }));
  const merge: MergeView = new MergeView({
    parent,
    a: { doc: headDocument, extensions: [shared, named(labels?.older), collapsedLines(text.collapsed.map((region) => region.head), expand)] },
    b: { doc: localDocument, extensions: [shared, named(labels?.newer), collapsedLines(text.collapsed.map((region) => region.local), expand)] },
    highlightChanges: false,
    gutter: true,
    diffConfig: { override: () => differences },
  });
  return merge;
}

export function createDiffView(element: Elements, host: DiffViewHost): DiffView {
  const section = element<HTMLElement>("diff");
  const title = element<HTMLElement>("diff-title");
  const conflictTag = element<HTMLElement>("diff-conflict");
  conflictTag.textContent = t("diffConflict");
  conflictTag.title = t("diffConflictTooltip");
  const message = element<HTMLElement>("diff-message");
  const headLabel = element<HTMLElement>("diff-head-label");
  const localLabel = element<HTMLElement>("diff-local-label");
  const content = element<HTMLElement>("diff-content");
  const saveButton = element<HTMLButtonElement>("diff-save");
  /** Its capsule keeps its place while the file cannot be saved, so that nothing moves when one that cannot is opened. */
  const saveCapsule = element<HTMLElement>("diff-save-capsule");
  const expandButton = element<HTMLButtonElement>("diff-expand-unchanged");
  headerAction(expandButton, "chevrons-up-down", t("diffExpandUnchanged"));
  expandButton.addEventListener("click", expandUnchanged);
  const previousFileButton = element<HTMLButtonElement>("diff-previous-file");
  const nextFileButton = element<HTMLButtonElement>("diff-next-file");

  const key = t(isMac() ? "shortcutKeyMac" : "shortcutKey");
  /** The key shortcuts take, as `aria-keyshortcuts` writes it. */
  const modifier = isMac() ? "Meta" : "Control";
  const setUpButton = (id: string, label: StringKey, shortcut: StringKey, keys: string, act: () => void, symbol: IconName): void => {
    const made = element<HTMLButtonElement>(id);
    headerAction(made, symbol, t(label), { title: t("diffWithShortcut", { action: t(label), shortcut: t(shortcut, { key }) }), keys });
    made.addEventListener("click", act);
  };

  setUpButton("diff-previous-difference", "diffPreviousDifference", "shortcutPreviousDifference", "Shift+F7", () => void moveToDifference(-1), "chevron-up");
  setUpButton("diff-next-difference", "diffNextDifference", "shortcutNextDifference", "F7", () => void moveToDifference(1), "chevron-down");
  setUpButton("diff-previous-file", "diffPreviousFile", "shortcutPreviousFile", `${modifier}+Alt+ArrowLeft`, () => void moveToFile("previous"), "chevron-left");
  setUpButton("diff-next-file", "diffNextFile", "shortcutNextFile", `${modifier}+Alt+ArrowRight`, () => void moveToFile("next"), "chevron-right");
  setUpButton("diff-save", "diffSave", "shortcutSave", `${modifier}+S`, () => void saveEdits(), "save");
  const closeButton = element<HTMLButtonElement>("diff-close");
  backButton(closeButton);
  closeButton.addEventListener("click", () => void close());

  section.addEventListener("keydown", (event) => {
    const withModifier = hasShortcutKey(event);
    if (event.key === "F7") {
      event.preventDefault();
      void moveToDifference(event.shiftKey ? -1 : 1);
    } else if (withModifier && event.altKey && event.key === "ArrowLeft") {
      event.preventDefault();
      void moveToFile("previous");
    } else if (withModifier && event.altKey && event.key === "ArrowRight") {
      event.preventDefault();
      void moveToFile("next");
    } else if (withModifier && !event.altKey && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void saveEdits();
    } else if (event.key === "Escape") {
      event.preventDefault();
      void close();
    }
  });

  let shown: Shown | null = null;
  /** Counts the files asked for: a read for an earlier one no longer counts, whatever it was for. */
  let lastOpen = 0;
  /** Counts the times the file shown was read again, or saved: the answer to an earlier read no longer counts. */
  let lastRefresh = 0;
  /** The save running, so that nothing else starts from what it is about to change. */
  let saving: Promise<boolean> | null = null;

  /** Titles the diff with the file at `path`, its folder quieter than its name, and where it was moved from. */
  function showTitle(path: string, originalPath: string | null): void {
    const slash = path.lastIndexOf("/") + 1;
    const folder = document.createElement("span");
    folder.className = "diff-title-folder";
    folder.append(...pathNodes(path.slice(0, slash)));
    const parts: Node[] = [folder, document.createTextNode(path.slice(slash))];
    if (originalPath !== null) {
      const from = document.createElement("span");
      from.className = "diff-title-from";
      from.append(...pathNodes(t("diffMovedFrom", { original: originalPath }), [originalPath]));
      parts.push(document.createTextNode(" "), from);
    }
    title.replaceChildren(...parts);
  }

  function hasEdits(): boolean {
    return shown?.merge != null && !shown.merge.b.state.doc.eq(shown.savedLocal);
  }

  function say(said: string | HTMLElement): void {
    message.replaceChildren(said);
  }

  /** Shows `diff`, read for `side`. With `keepPlace`, stays where the user was in the same file. */
  function show(diff: FileDiff, side: StagingSide | null, keepPlace: boolean): void {
    const scrollTop = keepPlace ? (shown?.merge?.dom.scrollTop ?? 0) : 0;
    shown?.merge?.destroy();
    content.replaceChildren();
    message.replaceChildren();
    const merge = diff.content.kind === "text" ? showText(diff.content) : null;
    shown = {
      diff,
      side,
      merge,
      savedLocal: merge?.b.state.doc ?? Text.empty,
    };
    if (diff.content.kind === "binary") {
      say(t("diffBinaryFile"));
    } else if (diff.content.kind === "folder") {
      say(t("diffFolder"));
    } else if (diff.content.differences.length === 0) {
      say(plainFact("diffNoDifferences"));
    }
    updateControls();
    if (merge !== null) {
      if (keepPlace) {
        merge.dom.scrollTop = scrollTop;
      } else {
        goToFirstDifference(merge);
        merge.b.focus();
      }
    } else if (!keepPlace) {
      element<HTMLElement>("diff-close").focus();
    }
  }

  /** The two editors of a text diff, in the view. */
  function showText(text: TextDiff): MergeView {
    const headDocument = documentOf(text.head);
    const localDocument = documentOf(text.local);
    const head = headDocument.toString();
    const local = localDocument.toString();
    const differences = text.differences.map(
      ({ head: inHead, local: inLocal }) =>
        new Change(
          positionOfLine(headDocument, inHead.start),
          positionOfLine(headDocument, inHead.end),
          positionOfLine(localDocument, inLocal.start),
          positionOfLine(localDocument, inLocal.end),
        ),
    );
    const expand = (index: number): void => expandRegions(merge, [{ index }]);
    const hint = t(isMac() ? "diffShowLinesMac" : "diffShowLines");
    const showBeside = (view: EditorView): void => {
      const line = view.state.doc.lineAt(view.state.selection.main.head).number;
      const beside = regionsBesideLine(foldedRegions(view.state), line);
      if (beside.length > 0) {
        expandKeepingCursorLine(merge, view, beside);
      }
    };
    const shared: Extension = [
      lineNumbers(),
      highlightSpecialChars(),
      drawSelection(),
      diffTheme,
      showBesideByKey(showBeside),
    ];
    const merge: MergeView = new MergeView({
      parent: content,
      a: {
        doc: headDocument,
        extensions: [
          shared,
          EditorState.readOnly.of(true),
          // Each editor is named by the label over its side, which says what it holds.
          EditorView.contentAttributes.of({ "aria-labelledby": headLabel.id, "aria-keyshortcuts": showBesideKeyshortcut() }),
          collapsedLines(text.collapsed.map((region) => region.head), expand, hint),
        ],
      },
      b: {
        doc: localDocument,
        extensions: [
          shared,
          EditorState.readOnly.of(text.localReadOnly !== null),
          EditorView.contentAttributes.of({
            "aria-labelledby": localLabel.id,
            ...localShortcutAttributes(localLabel.id, text.localReadOnly === null),
          }),
          history(),
          // Tab is left to move the focus, as in any field.
          keymap.of([...editingKeymap, ...historyKeymap]),
          indentByKeyPosition,
          EditorView.updateListener.of((update) => {
            const expanded = update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(expandRegion)));
            if (update.docChanged || expanded) {
              updateControls();
            }
          }),
          collapsedLines(text.collapsed.map((region) => region.local), expand, hint),
          conflictBlocks(text.conflicts),
        ],
      },
      highlightChanges: false,
      gutter: true,
      diffConfig: {
        // What the core says for the file as it read it. It knows of line endings, and CodeMirror
        // does not. CodeMirror follows the user's edits from there with its own diff, also after a
        // save, as drawing the editors again would lose the cursor and the undo history.
        override: (a, b) => (a === head && b === local ? differences : diffOfEdit(a, b, { scanLimit: 500 })),
      },
    });
    return merge;
  }

  /** Brings back every folded region of the file shown, and leaves the focus in the local side. */
  function expandUnchanged(): void {
    const merge = shown?.merge;
    if (merge == null) {
      return;
    }
    // Before the button disables itself, which would leave the focus nowhere.
    merge.b.focus();
    expandKeepingCursorLine(merge, merge.b, foldedRegions(merge.b.state));
  }

  function goToFirstDifference(merge: MergeView): void {
    const first = merge.chunks[0];
    if (first !== undefined) {
      placeCursor(merge, first.fromB);
    }
  }

  function placeCursor(merge: MergeView, position: number): void {
    merge.b.dispatch({
      selection: { anchor: position },
      effects: EditorView.scrollIntoView(position, { y: "center" }),
    });
    merge.b.focus();
  }

  /** Shows Save, or only the place of its capsule while the file cannot be saved. */
  function showSave(available: boolean): void {
    saveCapsule.classList.toggle("vacant", !available);
  }

  function updateControls(): void {
    if (shown === null) {
      return;
    }
    const { diff, merge } = shown;
    showTitle(diff.path, diff.originalPath);
    expandButton.disabled = merge === null || merge.b.state.field(foldedLines).size === 0;
    previousFileButton.disabled = diff.previousFile === null;
    nextFileButton.disabled = diff.nextFile === null;
    showSave(diff.content.kind === "text" && diff.content.localReadOnly === null);
    saveButton.disabled = !hasEdits();
    const text = diff.content.kind === "text" ? diff.content : null;
    const noConflict = text === null || text.conflicts.length === 0;
    // Hiding what has the focus would leave it nowhere, out of reach of the keys of the diff.
    if (noConflict && document.activeElement === conflictTag) {
      (merge?.b ?? closeButton).focus();
    }
    conflictTag.hidden = noConflict;
    const headSideMissing = text !== null && text.head === null;
    if (diff.side === "unstaged") {
      headLabel.textContent = t(headSideMissing ? "diffIndexSideMissing" : "diffIndexSide");
    } else {
      headLabel.textContent = t(headSideMissing ? "diffHeadSideMissing" : "diffHeadSide");
    }
    const readOnly = text?.localReadOnly ?? null;
    const edited = hasEdits() ? "diffLocalSideEdited" : "diffLocalSide";
    localLabel.textContent = t(readOnly === null ? edited : READ_ONLY_LABELS[readOnly]);
    section.dataset.edited = String(hasEdits());
  }

  /** Moves to the next difference after the cursor or the one before it, and on to the next file after the last one when the core says so. */
  async function moveToDifference(direction: 1 | -1): Promise<void> {
    if (shown === null) {
      return;
    }
    const { diff, merge } = shown;
    if (merge === null) {
      // A file without a text diff has one place to look, so the review moves on from it.
      if (direction === 1 && diff.afterLastDifference !== null) {
        await open(diff.repository, diff.afterLastDifference, shown.side);
      }
      return;
    }
    const cursor = merge.b.state.selection.main.head;
    const chunks = merge.chunks;
    const target =
      direction === 1
        ? chunks.find((chunk) => chunk.fromB > cursor)
        : [...chunks].reverse().find((chunk) => chunk.fromB < cursor);
    if (target !== undefined) {
      if (message.textContent === t("diffNoNextDifference") || message.textContent === t("diffNoPreviousDifference")) {
        message.replaceChildren();
      }
      placeCursor(merge, target.fromB);
    } else if (direction === 1 && diff.afterLastDifference !== null) {
      await open(diff.repository, diff.afterLastDifference, shown.side);
    } else {
      say(t(direction === 1 ? "diffNoNextDifference" : "diffNoPreviousDifference"));
    }
  }

  async function moveToFile(direction: "previous" | "next"): Promise<void> {
    const path = direction === "previous" ? shown?.diff.previousFile : shown?.diff.nextFile;
    if (shown !== null && path != null) {
      await open(shown.diff.repository, path, shown.side);
    }
  }

  async function open(repository: Repository, path: string, side: StagingSide | null = null): Promise<void> {
    if (!(await saveEdits())) {
      return;
    }
    const asked = ++lastOpen;
    try {
      const diff = await readFile(repository, path, side);
      if (asked === lastOpen) {
        section.hidden = false;
        host.opened();
        show(diff, side, false);
      }
    } catch (error) {
      if (asked !== lastOpen) {
        return;
      }
      if (shown === null) {
        // Nothing to go back from, so the error shows in the view of the file asked for.
        section.hidden = false;
        host.opened();
        showTitle(path, null);
        conflictTag.hidden = true;
        content.replaceChildren();
        headLabel.textContent = "";
        localLabel.textContent = "";
        showSave(false);
        expandButton.disabled = true;
        previousFileButton.disabled = true;
        nextFileButton.disabled = true;
        lastAskedFor = path;
      }
      message.replaceChildren(host.errorView(error));
    }
  }

  /** The file asked for when reading it failed, which is then what the user was looking at. */
  let lastAskedFor: string | null = null;

  function saveEdits(): Promise<boolean> {
    if (saving !== null) {
      return saving;
    }
    if (shown === null || shown.merge === null || !hasEdits()) {
      return Promise.resolve(true);
    }
    lastRefresh++;
    saving = saveShown(shown, shown.merge).finally(() => {
      saving = null;
      updateControls();
    });
    return saving;
  }

  async function saveShown(file: Shown, merge: MergeView): Promise<boolean> {
    if (file.diff.content.kind !== "text") {
      return true;
    }
    const edited = merge.b.state.doc;
    try {
      const save = file.side === "unstaged" ? saveUnstagedFile : saveLocalFile;
      const saved = await save(file.diff.repository, file.diff.path, edited.toString(), file.diff.content.localVersion);
      // The editors stay as they are, with the user's cursor and undo history, and already show this text.
      file.diff = saved;
      file.savedLocal = edited;
      // The core counted the blocks in the text saved; what the user typed meanwhile keeps the blocks it moved.
      if (merge.b.state.doc.eq(edited)) {
        merge.b.dispatch({ effects: setConflicts.of(saved.content.kind === "text" ? saved.content.conflicts : []) });
      }
      message.replaceChildren();
      if (saved.content.kind === "text" && saved.content.differences.length === 0) {
        say(plainFact("diffNoDifferences"));
      }
      return true;
    } catch (error) {
      message.replaceChildren(host.errorViewWithButton(error, discardEditsButton(file)));
      return false;
    }
  }

  /**
   * The way out of edits that cannot be saved, whatever the reason, as moving on and closing wait for
   * the save. It discards them after asking, and shows the file as it is now.
   */
  function discardEditsButton(file: Shown): HTMLButtonElement {
    const reload = document.createElement("button");
    reload.type = "button";
    reload.dataset.testid = "diff-discard-edits";
    reload.className = "button-danger";
    reload.textContent = t("diffDiscardEdits");
    reload.addEventListener("click", async () => {
      const { path } = file.diff;
      const sure = await ask(reload, {
        about: "discardEdits",
        title: t("diffDiscardEditsTitle"),
        explanation: t("diffDiscardEditsExplanation", { path }),
        paths: [path],
        action: t("diffDiscardEditsConfirm"),
        loses: true,
      });
      if (!sure) {
        return;
      }
      try {
        show(await readFile(file.diff.repository, file.diff.path, file.side), file.side, true);
      } catch (error) {
        message.replaceChildren(host.errorView(error));
      }
    });
    return reload;
  }

  async function close(): Promise<void> {
    if (section.hidden || !(await saveEdits())) {
      return;
    }
    lastOpen++;
    const path = shown?.diff.path ?? lastAskedFor ?? "";
    shown?.merge?.destroy();
    shown = null;
    lastAskedFor = null;
    content.replaceChildren();
    message.replaceChildren();
    section.hidden = true;
    host.closed(path);
  }

  async function refresh(): Promise<void> {
    if (shown === null || saving !== null || hasEdits()) {
      return;
    }
    const file = shown;
    const { diff } = file;
    const opened = lastOpen;
    const asked = ++lastRefresh;
    // `shown` also changes when a file asked for before this read arrives first.
    const stillCounts = (): boolean => opened === lastOpen && asked === lastRefresh && shown === file;
    try {
      const fresh = await readFile(diff.repository, diff.path, file.side);
      if (!stillCounts() || shown === null || saving !== null || hasEdits()) {
        return;
      }
      if (sameEditors(shown.diff, fresh)) {
        shown.diff = fresh;
        // The file may have left the conflicts, or come into them, with the same text.
        shown.merge?.b.dispatch({ effects: setConflicts.of(fresh.content.kind === "text" ? fresh.content.conflicts : []) });
        updateControls();
      } else {
        show(fresh, file.side, true);
      }
    } catch (error) {
      if (stillCounts()) {
        message.replaceChildren(host.errorView(error));
      }
    }
  }

  return {
    open,
    close,
    saveEdits,
    refresh,
    shownRoot: () => shown?.diff.repository.root ?? null,
  };
}

function dispatchOnBothSides(merge: MergeView, effects: readonly StateEffect<unknown>[]): void {
  merge.a.dispatch({ effects });
  merge.b.dispatch({ effects });
}

/** Whether the editors of `shown` also show `fresh`, so nothing moves under the user. */
function sameEditors(shown: FileDiff, fresh: FileDiff): boolean {
  if (shown.content.kind !== "text" || fresh.content.kind !== "text") {
    return shown.content.kind === fresh.content.kind;
  }
  return (
    shown.content.head === fresh.content.head &&
    shown.content.local === fresh.content.local &&
    shown.content.localReadOnly === fresh.content.localReadOnly &&
    JSON.stringify(shown.content.differences) === JSON.stringify(fresh.content.differences)
  );
}
