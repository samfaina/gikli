// Tests of the route of an Operation in progress: which stations it draws for the step it is on and the commits there are.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { routeStops } from "./operation-route.ts";

/** The route of `number` of `total` as a line of text: `*` a station done, `@` the one it stopped at, `o` one left, `-` a stretch left out. */
function drawn(number: number, total: number): string {
  const marks = { done: "*", stopped: "@", left: "o" };
  return routeStops({ number, total })
    .map((stop) => (stop.kind === "stretch" ? "-" : marks[stop.state]))
    .join("");
}

const LONG = [13, 14, 15, 20, 240].flatMap((total) => Array.from({ length: total }, (_, place) => ({ number: place + 1, total })));

describe("the route of up to 12 commits", () => {
  it("has a station for each, those done before the one it stopped at and those left after", () => {
    assert.equal(drawn(4, 12), "***@oooooooo");
    assert.equal(drawn(2, 3), "*@o");
    assert.equal(drawn(1, 1), "@");
  });

  it("stops at the first and at the last", () => {
    assert.equal(drawn(1, 12), "@ooooooooooo");
    assert.equal(drawn(12, 12), "***********@");
  });
});

describe("the route of more than 12 commits", () => {
  it("takes the room of 12, whatever the step and the total", () => {
    for (const { number, total } of LONG) {
      assert.equal(drawn(number, total).length, 12, `${number} of ${total}`);
    }
  });

  it("leaves out the stretch before the last while it is near the first", () => {
    assert.equal(drawn(1, 13), "@ooooooooo-o");
    assert.equal(drawn(4, 240), "***@oooooo-o");
  });

  it("leaves out the stretch after the first while it is near the last", () => {
    assert.equal(drawn(13, 13), "*-*********@");
    assert.equal(drawn(238, 240), "*-*******@oo");
  });

  it("leaves out both in the middle, and draws those around where it stopped", () => {
    assert.equal(drawn(87, 240), "*-***@oooo-o");
  });

  it("always draws the station it stopped at, once, and those beside it", () => {
    for (const { number, total } of LONG) {
      const route = drawn(number, total);
      const at = route.indexOf("@");
      assert.equal(route.lastIndexOf("@"), at, `${number} of ${total}`);
      assert.ok(at >= 0 && route[at - 1] !== "-" && route[at + 1] !== "-", `${number} of ${total}: ${route}`);
    }
  });

  it("says of each stretch whether it is done, and never leaves out a single commit", () => {
    assert.deepEqual(
      routeStops({ number: 87, total: 240 }).filter((stop) => stop.kind === "stretch"),
      [
        { kind: "stretch", done: true, commits: 82 },
        { kind: "stretch", done: false, commits: 148 },
      ],
    );
    for (const { number, total } of LONG) {
      let commits = 0;
      for (const stop of routeStops({ number, total })) {
        commits += stop.kind === "stretch" ? stop.commits : 1;
        assert.ok(stop.kind === "station" || stop.commits >= 2, `${number} of ${total}`);
      }
      assert.equal(commits, total, `${number} of ${total}`);
    }
  });
});

describe("a step out of its route", () => {
  it("has no stations", () => {
    assert.deepEqual(routeStops({ number: 0, total: 3 }), []);
    assert.deepEqual(routeStops({ number: 4, total: 3 }), []);
  });
});
