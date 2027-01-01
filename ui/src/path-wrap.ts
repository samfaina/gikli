// Where a path may break across lines, with no DOM so the rule is tested on its own (ADR-0014). A path breaks only after a `\` or a
// `/`, so each line ends on a whole folder name with its separator. `dom.ts` draws the pieces: a break as a `<wbr>`, and a joined run
// as a span that does not wrap, since a browser would also break after a hyphen or at a space inside a name.

/**
 * A part of a text as it is drawn: some of its characters; a place where the line may break; or characters of a path that no break
 * may split, a hyphen or a space of a folder name with the character at each side of it.
 */
export type Piece = { kind: "text"; text: string } | { kind: "break" } | { kind: "joined"; text: string };

/** A text and the paths it holds, as a sentence that names a Repository by its path: the paths break after a separator when it is drawn. */
export interface PathText {
  text: string;
  paths: string[];
}

const SEPARATOR = /[\\/]/;

/**
 * A run of hyphens and spaces in a folder name, with the character at each side of it, which a browser would break at. It is
 * the length of a run that no line is likely to cut, since a span that does not wrap cannot break in the middle of a longer one.
 */
const BREAKABLE_RUN = /[^\s-]?[\s-]{1,8}[^\s-]?/g;

/** What starts a path and stays with the name after it: separators alone, or a URL scheme or a drive and then separators. */
export const PATH_PREFIX = /^(?:[A-Za-z][\w+.-]*:)?[\\/]+$/;

/**
 * `text` as pieces, with a break after each separator of each of `paths` that it holds, except one that ends the path. The text of
 * the pieces, joined, is `text`. Where two paths start in the same place, the longer is the one.
 */
export function wrapPaths(text: string, paths: readonly string[]): Piece[] {
  const pieces: Piece[] = [];
  const keep = (from: number, to: number): void => {
    if (to > from) {
      const last = pieces.at(-1);
      if (last?.kind === "text") {
        last.text += text.slice(from, to);
      } else {
        pieces.push({ kind: "text", text: text.slice(from, to) });
      }
    }
  };
  /**
   * The name of a folder, `text` from `from` to `to`, with no break at its hyphens and spaces. `to` is where its separator is, which
   * goes with a hyphen or a space that ends the name, or a line could start on the separator.
   */
  const name = (from: number, to: number, separator: boolean): void => {
    let kept = from;
    for (const run of text.slice(from, to).matchAll(BREAKABLE_RUN)) {
      keep(kept, from + run.index);
      const end = from + run.index + run[0].length;
      const endsName = separator && end === to && /[\s-]$/.test(run[0]);
      pieces.push({ kind: "joined", text: run[0] + (endsName ? text[to] : "") });
      kept = end + (endsName ? 1 : 0);
    }
    keep(kept, separator ? to + 1 : to);
  };
  const wanted = paths.filter((path) => path !== "");
  let done = 0;
  while (done < text.length) {
    const next = earliest(text, wanted, done);
    if (next === null) {
      keep(done, text.length);
      break;
    }
    keep(done, next.at);
    const end = next.at + next.path.length;
    let piece = next.at;
    for (let index = next.at; index < end; index += 1) {
      // A break goes after a separator that a name follows: the ones that start a path, as the \\ of a network path, the https:// of
      // a URL or the C:\ of a drive, or come in a row, stay with that name, or a line could end on them alone.
      if (SEPARATOR.test(text[index]!) && index + 1 < end && !SEPARATOR.test(text[index + 1]!) && !PATH_PREFIX.test(text.slice(next.at, index + 1))) {
        name(piece, index, true);
        pieces.push({ kind: "break" });
        piece = index + 1;
      }
    }
    name(piece, end, false);
    done = next.at + next.path.length;
  }
  return pieces;
}

/** The first of `paths` in `text` from `from` on, and where, the longest one where several start there; null when it holds none. */
function earliest(text: string, paths: readonly string[], from: number): { path: string; at: number } | null {
  let found: { path: string; at: number } | null = null;
  for (const path of paths) {
    const at = text.indexOf(path, from);
    if (at !== -1 && (found === null || at < found.at || (at === found.at && path.length > found.path.length))) {
      found = { path, at };
    }
  }
  return found;
}

/** The words of `text` that hold a separator, which a tooltip takes for paths where it breaks its lines, whatever else it says of them. */
export function pathsIn(text: string): string[] {
  return text.split(/\s+/).filter((word) => SEPARATOR.test(word));
}
