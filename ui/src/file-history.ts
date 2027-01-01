// File history: the revisions of one file, newest first and followed through its renames, with a
// preview of what the selected one changed in the file and every file its commit changed. From
// there the user gets the file back as it was in a revision. The core reads all of it; this draws it.
// While it reads again, the revisions on screen stay until the new ones come, and how the read shows,
// `read-signal.ts` decides.

import type { MergeView } from "@codemirror/merge";

import {
  commitChanges,
  fileHistory,
  getFileVersion,
  logBranches,
  revisionFileDiff,
  setFileHistoryRowLimit,
  settings,
  type ChangeNode,
  type CommitChanges,
  type FileHistory,
  type FileRevision,
  type RefLabel,
  type Repository,
} from "./core";
import { createDiffPreview } from "./diff-view";
import { backButton, isBackEscape } from "./back";
import { folderName, pointAt, type Elements } from "./dom";
import { emptyState, plainFact } from "./empty-state";
import { fileHistoryEmpty } from "./empty-states";
import { changedFile, fillFileRow, showPathTitle } from "./file-row";
import { headerAction } from "./header-actions";
import { keepInPlace } from "./keep-in-place";
import { cell, fillCommitRow } from "./listed-commit";
import { note, SHORT_HASH_LENGTH } from "./log-details";
import { ask } from "./question-dialog";
import type { Asked } from "./read-signal";
import { createReadSignalView } from "./read-signal-view";
import { showPlates, watchLead } from "./row-plate";
import { makeSelect } from "./select";
import { t } from "./strings";
import { retitle } from "./tooltip";

/** What the file history needs from the window around it. */
export interface FileHistoryViewHost {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The file history took the place of the view the user opened it from. */
  opened(): void;
  /** The view the user opened it from is back. */
  closed(): void;
}

export interface FileHistoryView {
  /** Shows the history of the file at `path` in `repository`, on the current branch. */
  open(repository: Repository, path: string): void;
  /** Goes back to the view the user opened it from. */
  close(): void;
}

export function createFileHistoryView(element: Elements, host: FileHistoryViewHost): FileHistoryView {
  const view = element<HTMLElement>("file-history");
  const title = element<HTMLElement>("file-history-title");
  const message = element<HTMLElement>("file-history-message");
  const list = element<HTMLElement>("file-history-list");
  const leadChanged = watchLead(list);
  const branchSelect = makeSelect(element<HTMLButtonElement>("file-history-branch"));
  const limitInput = element<HTMLInputElement>("file-history-limit");
  const refreshButton = element<HTMLButtonElement>("file-history-refresh");
  const closeButton = element<HTMLButtonElement>("file-history-close");
  const getButton = element<HTMLButtonElement>("file-history-get");
  const previewTitle = element<HTMLElement>("file-history-preview-title");
  const preview = element<HTMLElement>("file-history-preview");
  const filesTitle = element<HTMLElement>("file-history-files-title");
  const files = element<HTMLElement>("file-history-files");

  let repository: Repository | null = null;
  let path = "";
  let history: FileHistory | null = null;
  let selected: FileRevision | null = null;
  /** The branches the history can be filtered by, as the branch filter lists them. */
  let branches: RefLabel[] = [];
  let merge: MergeView | null = null;
  /** Tells the answer to the latest read from one that a later one overtook. */
  let latestRead = 0;
  let latestSelection = 0;
  /** What the card says above the revisions, or in their place, and the words of a read under way, which stand in for it. */
  let found: (Node | string)[] = [];
  let reading: Node | null = null;

  const kept = keepInPlace(message, list);
  const signal = createReadSignalView({
    anchor: element<HTMLElement>("file-history-read-signal"),
    list,
    showMiddle: (words) => {
      reading = words;
      draw();
    },
  });

  element<HTMLElement>("file-history-branch-label").textContent = t("fileHistoryBranch");
  element<HTMLElement>("file-history-limit-label").textContent = t("fileHistoryRowLimit");
  // In a narrow window the labels do not show (styles.css), and the tooltips say what each control is.
  const unlabeled = window.matchMedia("(max-width: 1100px)");
  const titleControls = (): void => {
    retitle(branchSelect, unlabeled.matches ? t("fileHistoryBranch") : null);
    retitle(limitInput, unlabeled.matches ? t("fileHistoryRowLimit") : null);
  };
  headerAction(refreshButton, "refresh-cw", t("fileHistoryRefresh"));
  backButton(closeButton);
  getButton.textContent = t("fileHistoryGet");
  getButton.title = t("fileHistoryGetHint");
  previewTitle.textContent = t("fileHistoryPreview");
  filesTitle.textContent = t("fileHistoryAffectedFiles");
  refreshButton.addEventListener("click", () => void refresh());
  closeButton.addEventListener("click", close);
  getButton.addEventListener("click", () => void getVersion());
  branchSelect.addEventListener("change", () => void read());
  limitInput.addEventListener("change", () => void changeLimit());
  list.addEventListener("keydown", onKey);
  list.setAttribute("aria-label", t("fileHistoryRevisions"));

  /** Draws what the card says. */
  function draw(): void {
    kept.around(() => message.replaceChildren(...(reading === null ? found : [reading])));
  }

  /** Says `said` in the card. */
  function say(...said: (Node | string)[]): void {
    found = said;
    draw();
  }

  /** What a read of the history asks now: another question for another branch. */
  function askedNow(): Asked {
    return { question: branchSelect.value, words: { kind: "history" } };
  }

  function open(toShow: Repository, file: string): void {
    repository = toShow;
    path = file;
    history = null;
    signal.clear();
    say();
    markEmpty(false);
    branches = [];
    branchSelect.offer([{ value: "", label: t("fileHistoryCurrentBranch") }]);
    const [before, after] = t("fileHistoryTitle").split("{path}");
    showPathTitle(title, file, { before, after });
    view.hidden = false;
    host.opened();
    void settings().then((current) => {
      limitInput.value = String(current.fileHistoryRowLimit);
    });
    void listBranches(toShow);
    void read();
    list.focus();
    window.addEventListener("keydown", onEscape);
    // Only while the screen is open, as the window outlives the view of a closed Project tab.
    unlabeled.addEventListener("change", titleControls);
    titleControls();
  }

  // Escape goes back from anywhere while the screen is the one on screen, as from Settings.
  function onEscape(event: KeyboardEvent): void {
    if (view.getClientRects().length === 0 || !isBackEscape(event)) {
      return;
    }
    event.preventDefault();
    close();
  }

  function close(): void {
    window.removeEventListener("keydown", onEscape);
    unlabeled.removeEventListener("change", titleControls);
    repository = null;
    latestRead += 1;
    latestSelection += 1;
    signal.clear();
    select(null);
    list.replaceChildren();
    view.hidden = true;
    host.closed();
  }

  async function refresh(): Promise<void> {
    if (repository === null) {
      return;
    }
    // The branches are read before the history: the time of the read counts from here.
    const before = signal.preparing(askedNow());
    await listBranches(repository);
    const done = read();
    signal.dropped(before);
    await done;
  }

  /** Lists the branches of `shown` in the branch filter, after the current branch, keeping the one chosen. */
  async function listBranches(shown: Repository): Promise<void> {
    const chosen = chosenBranch();
    let listed: RefLabel[] = [];
    try {
      listed = await logBranches(shown);
    } catch {
      // The filter then offers the current branch only; the history says why it cannot be read.
    }
    if (repository !== shown) {
      return;
    }
    branches = listed;
    const current = { value: "", label: t("fileHistoryCurrentBranch") };
    branchSelect.offer([current, ...branches.map((branch) => ({ value: branchValue(branch), label: branch.name }))]);
    branchSelect.value = chosen === undefined ? "" : branchValue(chosen);
  }

  /** What tells the branch from the others, wherever it is among them: a local and a remote branch can share a name. */
  function branchValue(branch: RefLabel): string {
    return `${branch.kind} ${branch.name}`;
  }

  /** The branch or tag chosen to read the history of, or undefined for the current branch. */
  function chosenBranch(): RefLabel | undefined {
    return branches.find((branch) => branchValue(branch) === branchSelect.value);
  }

  /** Reads the history again, keeping the revision selected when it is still listed. */
  async function read(): Promise<void> {
    if (repository === null) {
      return;
    }
    const shown = repository;
    const thisRead = ++latestRead;
    const chosen = [chosenBranch()].filter((branch) => branch !== undefined);
    const asked = askedNow();
    const ticket = signal.reading(asked);
    try {
      const read = await fileHistory(shown, path, chosen);
      if (thisRead !== latestRead) {
        return;
      }
      history = read;
      const empty = read.revisions.length === 0;
      say(
        ...(empty
          ? [emptyState(fileHistoryEmpty(chosen[0]?.name ?? null), "full")]
          : read.more
            ? [t("fileHistoryMore", { count: String(read.revisions.length) })]
            : []),
      );
      markEmpty(empty);
      drawRows(read);
      const still = read.revisions.find((revision) => revision.hash === selected?.hash) ?? read.revisions[0] ?? null;
      select(still);
      signal.ended(ticket, empty ? null : asked.question);
    } catch (error) {
      if (thisRead === latestRead) {
        // Emptied first: with no rows, there are none to keep in place under the error.
        list.replaceChildren();
        say(host.errorView(error));
        markEmpty(false);
        select(null);
        // No revision is left on screen to turn grey at the next read.
        signal.ended(ticket, null);
      }
    }
  }

  /** Marks the history as holding no revision: the list then takes the width, and the card of the revision, which there is none of, goes. */
  function markEmpty(empty: boolean): void {
    view.toggleAttribute("data-empty", empty);
  }

  async function changeLimit(): Promise<void> {
    const limit = Number.parseInt(limitInput.value, 10);
    if (Number.isNaN(limit)) {
      return;
    }
    // The limit is saved before the history is read: the time of the read counts from here.
    const before = signal.preparing(askedNow());
    try {
      const saved = await setFileHistoryRowLimit(limit);
      limitInput.value = String(saved.fileHistoryRowLimit);
      const done = read();
      signal.dropped(before);
      await done;
    } catch (error) {
      signal.failed(before);
      say(host.errorView(error));
    }
  }

  /** The rows of the revisions, with the path each one has the file at: the renames column. */
  function drawRows(read: FileHistory): void {
    const rows = read.revisions.map((revision, index) => {
      const row = document.createElement("div");
      row.className = "file-history-row list-row";
      row.dataset.testid = "file-history-row";
      row.dataset.index = String(index);
      row.setAttribute("role", "option");
      row.id = `${list.id}-${revision.hash}`;
      const pathText = revision.originalPath === null ? revision.path : t("logRenamedFrom", { path: revision.path, from: revision.originalPath });
      const pathCell = cell("file-history-path", pathText);
      pathCell.classList.toggle("file-history-path-other", revision.path !== read.path);
      pathCell.dataset.tooltipPath = revision.path;
      if (revision.originalPath !== null) {
        pathCell.dataset.tooltipNamed = revision.originalPath;
      }
      fillCommitRow(row, revision).after(pathCell);
      row.addEventListener("click", () => {
        select(revision);
        list.focus();
      });
      return row;
    });
    list.replaceChildren(...rows);
  }

  function onKey(event: KeyboardEvent): void {
    if (history === null || history.revisions.length === 0 || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) {
      return;
    }
    event.preventDefault();
    const from = selected === null ? -1 : history.revisions.indexOf(selected);
    const to = Math.min(Math.max(from + (event.key === "ArrowDown" ? 1 : -1), 0), history.revisions.length - 1);
    select(history.revisions[to] ?? null);
  }

  /** Selects `revision`, previewing what it changed in the file and listing every file its commit changed. */
  function select(revision: FileRevision | null): void {
    selected = revision;
    const thisSelection = ++latestSelection;
    const index = revision === null || history === null ? -1 : history.revisions.indexOf(revision);
    const rows = [...list.children] as HTMLElement[];
    const isShown = (row: HTMLElement): boolean => row.dataset.index === String(index);
    showPlates(rows, isShown);
    leadChanged();
    pointAt(list, rows.find(isShown));
    for (const row of rows) {
      const isSelected = isShown(row);
      row.setAttribute("aria-selected", String(isSelected));
      if (isSelected) {
        row.scrollIntoView({ block: "nearest" });
      }
    }
    merge?.destroy();
    merge = null;
    preview.replaceChildren();
    files.replaceChildren();
    getButton.disabled = revision === null;
    if (revision !== null && repository !== null) {
      void showRevision(repository, revision, thisSelection);
    }
  }

  async function showRevision(shown: Repository, revision: FileRevision, thisSelection: number): Promise<void> {
    const [diff, changes] = await Promise.allSettled([
      revisionFileDiff(shown, revision.hash, revision.path),
      commitChanges(shown, revision.hash),
    ]);
    if (thisSelection !== latestSelection) {
      return;
    }
    if (diff.status === "rejected") {
      preview.replaceChildren(host.errorView(diff.reason));
    } else if (diff.value.content.kind === "binary") {
      preview.replaceChildren(note(t("diffBinaryFile")));
    } else if (diff.value.content.kind === "folder") {
      preview.replaceChildren(note(t("diffFolder")));
    } else {
      merge = createDiffPreview(preview, diff.value.content);
    }
    // The core lists the changes against the first parent first.
    const againstFirstParent = changes.status === "fulfilled" ? changes.value[0] : undefined;
    files.replaceChildren(changes.status === "fulfilled" ? filesView(againstFirstParent, revision.path) : host.errorView(changes.reason));
  }

  /** Brings the file back to its version in the selected revision, once the user confirmed it. */
  async function getVersion(): Promise<void> {
    const revision = selected;
    const shown = repository;
    if (revision === null || shown === null) {
      return;
    }
    const hash = revision.hash.slice(0, SHORT_HASH_LENGTH);
    const sure = await ask(view, {
      about: "getVersion",
      title: t("fileHistoryGetTitle", { name: folderName(path), hash }),
      explanation: t("fileHistoryGetExplanation", { path, hash }),
      paths: [path],
      action: t("fileHistoryGetConfirm"),
      loses: true,
    });
    if (!sure) {
      return;
    }
    try {
      await getFileVersion(shown, revision.hash, revision.path, path);
      say(t("fileHistoryGot", { path, hash }));
    } catch (error) {
      say(host.errorView(error));
    }
  }

  return { open, close };
}

/** Every file the commit changed against its first parent, `path` marked as the file of the history. */
function filesView(changes: CommitChanges | undefined, path: string): HTMLElement {
  if (changes === undefined || changes.group.nodes.length === 0) {
    return plainFact("logNoChangedFiles");
  }
  const listed = document.createElement("ul");
  const add = (nodes: ChangeNode[]): void => {
    for (const node of nodes) {
      if (node.kind === "folder") {
        add(node.children);
        continue;
      }
      const item = document.createElement("li");
      item.dataset.testid = "file-history-affected-file";
      item.classList.toggle("file-history-this-file", node.path === path);
      fillFileRow(item, changedFile(node));
      listed.append(item);
    }
  };
  add(changes.group.nodes);
  return listed;
}
