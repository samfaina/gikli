// What keeps the home folder of whoever takes the screenshots, and with it their name, out of a public repository.

/** `text` with one separator, `/`, and in lower case, as Windows does not tell either apart in a path. */
const comparable = (text) => text.replace(/[\\/]+/g, "/").toLowerCase();

/** What goes on with the name of a folder: after `C:\Users\ana`, the `bel` of another one. */
const NAME_GOES_ON = /^[\p{L}\p{M}\p{N}_-]/u;

/**
 * Whether any of `texts`, those a page shows, holds the path of `folder` or of something in it, whatever its case and separators. A
 * folder whose name goes on after that of `folder` is another one, unless it goes on with a space or a dot, which may as well be the
 * message around the path.
 */
export function showsFolder(texts, folder) {
  const wanted = comparable(folder).replace(/\/$/, "");
  return texts.some((text) =>
    comparable(text)
      .split(wanted)
      .slice(1)
      .some((after) => !NAME_GOES_ON.test(after)),
  );
}

/** Thrown instead of writing the screenshot `file` of a page that shows the home folder. It does not say which folder that is. */
export class HomeFolderShown extends Error {
  constructor(file) {
    super(
      `${file} was not written: the page shows your home folder, and the repository is public.\n` +
        "If this checkout is in your home folder, move cargo's target folder out of it (CARGO_TARGET_DIR, or build.target-dir in " +
        "cargo's configuration): the samples and gikli's temporary folder are in it. If it is not, look for what else the page shows " +
        "from there, such as a git installed in it.",
    );
  }
}
