// Tests of the list of screenshots the script takes, against the set it takes again.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "node:test";

import { screenshotFiles } from "./scenes.js";

const current = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "design", "current");

it("takes every screenshot of docs/design/current, in files of the same names", () => {
  const taken = fs.readdirSync(current).filter((file) => file.endsWith(".png"));
  assert.deepEqual([...screenshotFiles()].sort(), taken.sort());
});

it("takes each screenshot once", () => {
  const files = screenshotFiles();
  assert.deepEqual(files.filter((file, index) => files.indexOf(file) !== index), []);
});
