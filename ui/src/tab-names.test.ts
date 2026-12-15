// Tests of how the open tabs are named when folder names repeat (#273).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { displayNames, displayText, type DisplayName } from "./tab-names.ts";

/** The text each tab shows, for the folders of the open tabs. */
const texts = (folders: string[]): string[] => displayNames(folders).map(displayText);

describe("how open tabs are named", () => {
  it("names a tab whose folder name no other shares by its folder name alone", () => {
    assert.deepEqual(texts(["C:\\work\\gikli", "C:\\work\\acme-web"]), ["gikli", "acme-web"]);
    assert.deepEqual(texts(["/home/me/gikli"]), ["gikli"]);
    assert.deepEqual(texts([]), []);
  });

  it("adds the parent folder to the tabs whose folder name is shared, and leaves the others alone", () => {
    assert.deepEqual(texts(["C:\\work\\gikli", "C:\\fork\\gikli", "C:\\work\\acme-web"]), ["work\\gikli", "fork\\gikli", "acme-web"]);
    assert.deepEqual(texts(["/work/gikli", "/fork/gikli"]), ["work/gikli", "fork/gikli"]);
  });

  it("goes back to the folder name alone once the other tab is gone", () => {
    assert.deepEqual(texts(["C:\\work\\gikli", "C:\\fork\\gikli"]), ["work\\gikli", "fork\\gikli"]);
    assert.deepEqual(texts(["C:\\work\\gikli"]), ["gikli"]);
  });

  it("gives each tab only as many folders as it needs", () => {
    assert.deepEqual(texts(["/a/x/gikli", "/b/x/gikli", "/c/y/gikli"]), ["a/x/gikli", "b/x/gikli", "y/gikli"]);
  });

  it("adds more folders while the names stay the same", () => {
    assert.deepEqual(texts(["/a/work/gikli", "/b/work/gikli"]), ["a/work/gikli", "b/work/gikli"]);
  });

  it("names a path that runs out of folders up to its root", () => {
    assert.deepEqual(texts(["C:\\gikli", "D:\\gikli"]), ["C:\\gikli", "D:\\gikli"]);
    assert.deepEqual(texts(["/gikli", "/a/gikli"]), ["/gikli", "a/gikli"]);
  });

  it("names a path inside WSL against a Windows one", () => {
    assert.deepEqual(texts(["\\\\wsl$\\Ubuntu\\gikli", "C:\\gikli"]), ["Ubuntu\\gikli", "C:\\gikli"]);
  });

  it("compares folder names exactly as written, case included", () => {
    assert.deepEqual(texts(["C:\\work\\Gikli", "C:\\fork\\gikli"]), ["Gikli", "gikli"]);
  });

  it("does not take a folder whose name only ends like another for the same one", () => {
    assert.deepEqual(texts(["C:\\work\\gikli", "C:\\work\\xgikli"]), ["gikli", "xgikli"]);
  });

  it("ignores a trailing separator", () => {
    assert.deepEqual(texts(["C:\\work\\gikli\\", "C:\\fork\\gikli"]), ["work\\gikli", "fork\\gikli"]);
  });

  it("does not tell a folder apart from itself, as when a tab is open twice", () => {
    assert.deepEqual(texts(["C:\\work\\gikli", "C:\\work\\gikli", "C:\\work\\acme-web"]), ["gikli", "gikli", "acme-web"]);
  });

  it("keeps the name of a path that starts with its folder name, with no root before it", () => {
    assert.deepEqual(texts(["gikli", "work/gikli"]), ["gikli", "work/gikli"]);
    assert.deepEqual(texts(["C:", "D:\\C:"]), ["C:", "D:\\C:"]);
  });

  it("splits a name into the parent folders that may narrow and the folder name that stays whole", () => {
    const [work, , alone, root] = displayNames(["C:\\work\\gikli", "C:\\fork\\gikli", "C:\\work\\acme-web", "/gikli"]);
    assert.deepEqual(work, { parent: "work", separator: "\\", folder: "gikli" } satisfies DisplayName);
    assert.deepEqual(alone, { parent: "", separator: "", folder: "acme-web" } satisfies DisplayName);
    // Up to its root, the folders added are none and the separator that starts the path stays before the folder.
    assert.deepEqual(root, { parent: "", separator: "/", folder: "gikli" } satisfies DisplayName);
  });
});
