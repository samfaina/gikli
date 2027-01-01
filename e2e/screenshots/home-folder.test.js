// Tests of how a screenshot is kept from showing the home folder of whoever takes it, with folders made up for them.

import assert from "node:assert/strict";
import { it } from "node:test";

import { showsFolder } from "./home-folder.js";

const HOME = "C:\\Users\\ana";

it("finds the folder in any of the texts of a page, on its own or at the start of a longer path", () => {
  assert.equal(showsFolder(["Operation Log", "C:\\Users\\ana\\AppData\\Local\\Temp\\\ngit --version"], HOME), true);
  assert.equal(showsFolder(["Open C:\\Users\\ana"], HOME), true);
});

it("does not find it in a page without it", () => {
  assert.equal(showsFolder(["Operation Log", "D:\\work\\demo\\sandbox\\temp\ngit --version", ""], HOME), false);
});

it("finds it with either separator, in the page and in the folder", () => {
  assert.equal(showsFolder(["C:/Users/ana/projects"], HOME), true);
  assert.equal(showsFolder(["C:\\Users\\ana\\projects"], "C:/Users/ana"), true);
  assert.equal(showsFolder(["C:\\Users/ana"], HOME), true);
});

it("finds it in other case", () => {
  assert.equal(showsFolder(["c:\\users\\ANA\\projects"], HOME), true);
});

it("does not take a folder whose name only starts the same for it", () => {
  assert.equal(showsFolder(["C:\\Users\\anabel\\projects"], HOME), false);
  assert.equal(showsFolder(["C:\\Users\\ana-maria", "C:\\Users\\ana_2", "C:\\Users\\anaïs"], HOME), false);
});

it("finds it after a folder whose name only starts the same", () => {
  assert.equal(showsFolder(["C:\\Users\\anabel and C:\\Users\\ana"], HOME), true);
});

it("finds it before the punctuation of a message", () => {
  assert.equal(showsFolder(["“C:\\Users\\ana” is not a repository."], HOME), true);
  assert.equal(showsFolder(["Nothing in C:\\Users\\ana."], HOME), true);
});

it("finds it when the folder is given with a separator at its end", () => {
  assert.equal(showsFolder(["Open C:\\Users\\ana"], "C:\\Users\\ana\\"), true);
});
