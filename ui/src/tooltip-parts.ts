// The parts of the text of a tooltip, told from the text and from what its element carries, so that the places that give an
// element its `title` say nothing more (Tooltips in DESIGN.md). No DOM, so the rules are tested on their own (ADR-0014).

import type { ChangeStatus } from "./core";

/** What the element of a tooltip says of itself besides its title. */
export interface Carried {
  /** Whether it says its keys, with `aria-keyshortcuts`. */
  shortcut: boolean;
  /** Whether it is a toggle that is on, with `aria-pressed`. */
  pressed: boolean;
  /** The status of the file whose path the element is, in a list of files. */
  status: ChangeStatus | null;
  /** The path the element is about or shows. */
  path: string | null;
  /** A path or a name its title says inside a text, as where a renamed file came from: it stays whole. */
  named: string | null;
  /** Whether it shows what the user wrote, as a commit's subject or a stash's message. */
  written: boolean;
}

/**
 * A stretch of a line: text; the keys of a shortcut, drawn as a chip; the "on" of a toggle that is; or a path or the name of a
 * branch, its folders apart from its name.
 */
export type Run =
  | { kind: "text"; text: string }
  | { kind: "chip"; text: string }
  | { kind: "on"; text: string }
  | { kind: "path"; folders: string; name: string };

export interface Line {
  /** Whether it only introduces the lines under it. */
  muted: boolean;
  runs: Run[];
}

/** A tooltip about a path, from top to bottom: the name, the folders, and at the foot what the text says of it. */
export interface Subject {
  name: string;
  /** Without the separator that would end them; "" for none. */
  folders: string;
  /** The status of a file, its word, and the detail of it, as where a renamed one came from. */
  file: { status: ChangeStatus; word: string; detail: string | null } | null;
  /** The lines under the path, as the state of a Project. */
  lines: string[];
}

/**
 * The form of a tooltip: lines of text; a path that is its subject; or a path alone, which is its one line where that fits and
 * its subject where it does not, as only drawing it tells.
 */
export type Parts =
  | { form: "lines"; lines: Line[] }
  | { form: "subject"; subject: Subject }
  | { form: "lone-path"; lines: Line[]; subject: Subject };

const MODIFIER = "(?:Ctrl|Cmd|Alt|Shift|Meta|⌘|⌥|⌃|⇧)\\+?";
/** A key that says it is one with no modifier before it. */
const NAMED_KEY = "(?:F\\d{1,2}|Esc|Enter|Delete|Tab)";
/** Any key, after a modifier. */
const ANY_KEY = `(?:${NAMED_KEY}|Left|Right|Up|Down|[A-Z0-9]|[^\\sA-Za-z0-9()])`;
const CHORD = `(?:${MODIFIER})+${ANY_KEY}`;
/** The keys of a shortcut in brackets, as a title writes them after what they do. */
const BRACKETED_KEYS = new RegExp(`\\((${CHORD}|${NAMED_KEY})\\)`, "g");
const ONLY_KEYS = new RegExp(`^${CHORD}$`);

/** What a toggle that is on adds to its name, in brackets at the end of its title. */
const ON_MARK = /^(.+ )\(([^()]+)\)$/;

/** The start of an absolute path: a drive, a network path or, on Unix, its root. */
const ABSOLUTE = /^(?:[A-Za-z]:[\\/]|\\\\|\/(?![\\/\s]))/;
/** The separators of a root, which its folders keep: without them they would name something else. */
const ROOT = /^(?:[A-Za-z]:)?[\\/]+$/;

/** The folders of `path`, with the separator that ends them, and its name; a separator that ends the path stays with the name. */
function split(path: string): { folders: string; name: string } {
  const before = path.slice(0, -1);
  const start = Math.max(before.lastIndexOf("/"), before.lastIndexOf("\\")) + 1;
  return { folders: path.slice(0, start), name: path.slice(start) };
}

/** The parts of the tooltip `title` of an element that carries `carried`. */
export function tooltipParts(title: string, carried: Carried): Parts {
  const texts = title.split("\n");
  const first = texts[0]!;
  if (carried.status !== null && carried.path !== null) {
    const subject = fileSubject(title, carried.status, carried.path);
    if (subject !== null) {
      return { form: "subject", subject };
    }
  }
  // In what the user wrote, a word with a separator says nothing of being a path, as "and/or". One word alone is a name.
  const prose = carried.written && /\s/.test(title);
  const alone = !prose && (carried.path === null ? ABSOLUTE.test(first) : first === carried.path);
  // A path that is the whole first line is known whole, whatever it holds.
  const told = alone ? { ...carried, path: first } : carried;
  const lines = texts.map((text, at) => ({
    muted: at === 0 && texts.length > 1 && text.endsWith(":"),
    runs: prose ? joined([{ kind: "text", text }]) : runsOf(text, told),
  }));
  if (!alone) {
    return { form: "lines", lines };
  }
  const subject: Subject = { ...splitSubject(first), file: null, lines: texts.slice(1) };
  if (texts.length > 1) {
    return { form: "subject", subject };
  }
  return subject.folders === "" ? { form: "lines", lines } : { form: "lone-path", lines, subject };
}

/** The subject of the title of a file with a status, "Renamed: src/new.ts from src/old.ts"; null when it is not one. */
function fileSubject(title: string, status: ChangeStatus, path: string): Subject | null {
  const at = title.indexOf(": ");
  const said = title.slice(at + 2);
  if (at === -1 || !said.startsWith(path)) {
    return null;
  }
  const detail = said.slice(path.length).trim();
  return { ...splitSubject(path), file: { status, word: title.slice(0, at), detail: detail === "" ? null : detail }, lines: [] };
}

/** The name of `path` and its folders, as a subject shows them. */
function splitSubject(path: string): { name: string; folders: string } {
  const { folders, name } = split(path);
  return { name, folders: ROOT.test(folders) ? folders : folders.replace(/[\\/]+$/, "") };
}

/** The line `text` of the title of an element that carries `carried`, as runs. */
function runsOf(text: string, carried: Carried): Run[] {
  if (carried.shortcut && ONLY_KEYS.test(text)) {
    return [{ kind: "chip", text }];
  }
  const known = [carried.named, carried.path].filter((path): path is string => path !== null && path !== "");
  const on = carried.pressed ? ON_MARK.exec(text) : null;
  if (on !== null) {
    return joined([...pathRuns(on[1]!, known), { kind: "on", text: on[2]! }]);
  }
  if (!carried.shortcut) {
    return joined(pathRuns(text, known));
  }
  // Split at the brackets that hold keys, which leaves the keys at the odd places.
  return joined(
    text.split(BRACKETED_KEYS).flatMap((piece, at): Run[] => (at % 2 === 1 ? [{ kind: "chip", text: piece }] : pathRuns(piece, known))),
  );
}

/**
 * `text` as runs, with each path or name of a branch in it apart: those of `known`, the paths its element carries, whole, and
 * any other word with a separator.
 */
function pathRuns(text: string, known: readonly string[]): Run[] {
  for (const path of known) {
    const at = text.indexOf(path);
    const end = at + path.length;
    // Only as a word of its own: a branch in a directory of branches starts with the path of the directory.
    if (at !== -1 && (at === 0 || /[\s"'(]/.test(text[at - 1]!)) && (end === text.length || /[\s"').,:;]/.test(text[end]!))) {
      return [...pathRuns(text.slice(0, at), known), ...wordRuns(path), ...pathRuns(text.slice(end), known)];
    }
  }
  return text.split(/(\s+)/).flatMap((word) => {
    const [, before, path, after] = /^(["'([]*)(.*?)([.,:;!?)\]"'…]*)$/s.exec(word)!;
    return [{ kind: "text" as const, text: before! }, ...wordRuns(path!), { kind: "text" as const, text: after! }];
  });
}

/** `word` as a path when it has both folders and a name, and as text otherwise, as a date has separators and no name. */
function wordRuns(word: string): Run[] {
  const { folders, name } = split(word);
  return folders !== "" && name !== "" && /\p{L}/u.test(word) ? [{ kind: "path", folders, name }] : [{ kind: "text", text: word }];
}

/** `runs` with the texts that follow each other as one, and without the empty ones. */
function joined(runs: Run[]): Run[] {
  const kept: Run[] = [];
  for (const run of runs) {
    const last = kept.at(-1);
    if (run.kind !== "text") {
      kept.push(run);
    } else if (run.text !== "") {
      if (last?.kind === "text") {
        last.text += run.text;
      } else {
        kept.push({ ...run });
      }
    }
  }
  return kept;
}
