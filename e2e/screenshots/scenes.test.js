// Tests of the list of screenshots the script takes, against the set it keeps up to date and the set before the redesign.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "node:test";

import { screenshotFiles } from "./scenes.js";

const design = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "design");

/** The screenshots in docs/design/`folder`. */
const screenshotsIn = (folder) => fs.readdirSync(path.join(design, folder)).filter((file) => file.endsWith(".png"));

it("takes every screenshot of docs/design/after, in files of the same names", () => {
  assert.deepEqual([...screenshotFiles()].sort(), screenshotsIn("after").sort());
});

it("takes again every screenshot of docs/design/current, the UI before the redesign", () => {
  const taken = new Set(screenshotFiles());
  assert.deepEqual(
    screenshotsIn("current").filter((file) => !taken.has(file)),
    [],
  );
});

it("takes each screenshot once", () => {
  const files = screenshotFiles();
  assert.deepEqual(files.filter((file, index) => files.indexOf(file) !== index), []);
});
