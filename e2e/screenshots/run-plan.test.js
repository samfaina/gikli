// Tests of what a run of the screenshot command opens, runs and writes.

import assert from "node:assert/strict";
import { it } from "node:test";

import { planRun } from "./run-plan.js";

const LAUNCHES = [
  { name: "shop", steps: [{ shot: "cart" }, {}, { shot: "checkout" }, { shot: "receipt" }] },
  { name: "docs", steps: [{ shot: "index" }, { shot: "page" }] },
];

/** The plan in short: each launch it opens, with its index and its steps, each marked with * when it writes its screenshot. */
const inShort = (plan) =>
  plan.map(({ launched, index, steps }) => [launched.name, index, steps.map(({ step, write }) => `${step.shot ?? "-"}${write ? "*" : ""}`)]);

it("runs every step of every launch and writes every screenshot when no scene is asked for", () => {
  assert.deepEqual(inShort(planRun(LAUNCHES)), [
    ["shop", 0, ["cart*", "-", "checkout*", "receipt*"]],
    ["docs", 1, ["index*", "page*"]],
  ]);
});

it("opens only the launches with a chosen scene, and runs their steps up to the last one", () => {
  assert.deepEqual(inShort(planRun(LAUNCHES, ["checkout"])), [["shop", 0, ["cart", "-", "checkout*"]]]);
});

it("keeps the place of a launch in the list, which names its settings folder", () => {
  assert.deepEqual(inShort(planRun(LAUNCHES, ["index"])), [["docs", 1, ["index*"]]]);
});

it("takes several scenes, in the order of the steps", () => {
  assert.deepEqual(inShort(planRun(LAUNCHES, ["page", "checkout", "cart"])), [
    ["shop", 0, ["cart*", "-", "checkout*"]],
    ["docs", 1, ["index", "page*"]],
  ]);
});

it("takes every step that shares a chosen name", () => {
  const launches = [{ name: "shop", steps: [{ shot: "menu" }, { shot: "menu", forcedColors: true }, { shot: "cart" }] }];
  assert.deepEqual(inShort(planRun(launches, ["menu"])), [["shop", 0, ["menu*", "menu*"]]]);
});

it("refuses a name that no step has, and says which", () => {
  assert.throws(() => planRun(LAUNCHES, ["cart", "basket", "-", "til"]), { message: /basket, -, til\b/ });
});
