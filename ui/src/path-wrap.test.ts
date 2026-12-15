// Tests of where a path may break across lines (#287).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pathsIn, wrapPaths, type Piece } from "./path-wrap.ts";

/** The pieces as one string, a break shown as `|` and a joined run in brackets, so a case reads as the line it breaks. */
const shown = (pieces: Piece[]): string =>
  pieces.map((piece) => (piece.kind === "break" ? "|" : piece.kind === "joined" ? `[${piece.text}]` : piece.text)).join("");

/** The pieces as one string with no marks: the text the user sees and copies. */
const plain = (pieces: Piece[]): string => pieces.map((piece) => (piece.kind === "break" ? "" : piece.text)).join("");

describe("where a path may break", () => {
  it("breaks after each separator of a path, whichever kind it uses", () => {
    assert.equal(shown(wrapPaths("L:\\work\\target\\demo", ["L:\\work\\target\\demo"])), "L:\\work\\|target\\|demo");
    assert.equal(shown(wrapPaths("/home/me/gikli", ["/home/me/gikli"])), "/home/|me/|gikli");
    assert.equal(shown(wrapPaths("a\\b/c", ["a\\b/c"])), "a\\|b/|c");
  });

  it("keeps the separator at the end of the line it breaks, never at the start of the next", () => {
    const pieces = wrapPaths("a/b", ["a/b"]);
    assert.deepEqual(pieces, [{ kind: "text", text: "a/" }, { kind: "break" }, { kind: "text", text: "b" }]);
  });

  it("leaves the separators that start a path with the name after them, as the \\\\ of a network path or the / of a root", () => {
    assert.equal(shown(wrapPaths("\\\\wsl.localhost\\Ubuntu\\tmp", ["\\\\wsl.localhost\\Ubuntu\\tmp"])), "\\\\wsl.localhost\\|Ubuntu\\|tmp");
    assert.equal(shown(wrapPaths("file:///L:/work/app", ["file:///L:/work/app"])), "file:///L:/|work/|app");
  });

  it("keeps the scheme of a URL, and the drive of a path, with the name after them", () => {
    assert.equal(shown(wrapPaths("https://github.com/acme/web.git", ["https://github.com/acme/web.git"])), "https://github.com/|acme/|web.git");
  });

  it("gives no break between a separator and the one next to it", () => {
    assert.equal(shown(wrapPaths("a//b", ["a//b"])), "a//|b");
  });

  it("keeps a separator with the hyphen or space that ends the name before it", () => {
    assert.equal(shown(wrapPaths("foo-\\bar", ["foo-\\bar"])), "fo[o-\\]|bar");
    assert.equal(shown(wrapPaths("a /c", ["a /c"])), "[a /]|c");
    assert.equal(shown(wrapPaths("a b/c", ["a b/c"])), "[a b]/|c");
  });

  it("gives no break inside a folder name, as at the hyphen of demo-207", () => {
    assert.equal(shown(wrapPaths("target\\demo-207\\clones", ["target\\demo-207\\clones"])), "target\\|dem[o-2]07\\|clones");
    assert.equal(shown(wrapPaths("no-such-remote.git", ["no-such-remote.git"])), "n[o-s]uc[h-r]emote.git");
  });

  it("gives no break at a space inside a folder name", () => {
    assert.equal(shown(wrapPaths("C:\\My Documents\\app", ["C:\\My Documents\\app"])), "C:\\M[y D]ocuments\\|app");
  });

  it("joins a run of hyphens, and a hyphen at either end of a name, to what is next to it", () => {
    assert.equal(shown(wrapPaths("a--b", ["a--b"])), "[a--b]");
    assert.equal(shown(wrapPaths("x/-y/z-", ["x/-y/z-"])), "x/|[-y]/|[z-]");
  });

  it("keeps a long run of hyphens in parts, so a name longer than the line can still break", () => {
    const pieces = wrapPaths(`a${"-".repeat(40)}b`, [`a${"-".repeat(40)}b`]);
    assert.ok(pieces.length > 1);
    assert.ok(pieces.every((piece) => piece.kind === "break" || piece.text.length <= 10));
  });

  it("leaves the hyphens and spaces outside its paths alone", () => {
    assert.equal(shown(wrapPaths("Checking out my-branch in a/b-c", ["a/b-c"])), "Checking out my-branch in a/|[b-c]");
  });

  it("gives no break after a separator that ends the path", () => {
    assert.equal(shown(wrapPaths("C:\\work\\", ["C:\\work\\"])), "C:\\work\\");
    assert.equal(shown(wrapPaths("/", ["/"])), "/");
  });

  it("keeps the text of the pieces equal to the text it was given, so copying it adds nothing", () => {
    const text = "Fetching every remote of C:\\a\\b and /c/d";
    const pieces = wrapPaths(text, ["C:\\a\\b", "/c/d"]);
    assert.equal(plain(pieces), text);
    assert.equal(plain(wrapPaths("C:\\My Docs\\demo-207", ["C:\\My Docs\\demo-207"])), "C:\\My Docs\\demo-207");
  });

  it("breaks only inside the paths of a sentence, not at the other slashes it holds", () => {
    assert.equal(shown(wrapPaths("Fetching feature/x of work\\app from origin", ["work\\app"])), "Fetching feature/x of work\\|app from origin");
  });

  it("breaks each path the sentence holds, and each place it holds one", () => {
    assert.equal(shown(wrapPaths("a/b to a/b and c/d", ["a/b", "c/d"])), "a/|b to a/|b and c/|d");
  });

  it("takes the longer path where two start in the same place", () => {
    assert.equal(shown(wrapPaths("in a/b/c", ["a/b", "a/b/c"])), "in a/|b/|c");
  });

  it("ignores an empty path", () => {
    assert.equal(shown(wrapPaths("a/b", [""])), "a/b");
  });

  it("gives no pieces for no text", () => {
    assert.deepEqual(wrapPaths("", [""]), []);
  });
});

describe("which words of a tooltip are paths", () => {
  it("takes the words that hold a separator, of either kind", () => {
    assert.deepEqual(pathsIn("Fetch every remote of work\\app and lib/core"), ["work\\app", "lib/core"]);
  });

  it("takes none from words with no separator, or from no text", () => {
    assert.deepEqual(pathsIn("Cancel: Checking out main"), []);
    assert.deepEqual(pathsIn(""), []);
  });

  it("takes each line of a tooltip that has several", () => {
    assert.deepEqual(pathsIn("C:\\work\\gikli\nThe Project did not open"), ["C:\\work\\gikli"]);
  });
});
