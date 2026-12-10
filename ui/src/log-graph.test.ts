// Tests of the shape of the lines of the Log graph: straight down a lane, a rounded corner where a line meets its node, and
// an S-curve where a line moves between lanes (#213).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { laneCenter, linePath } from "./log-graph.ts";

type Point = [number, number];

/** Where the path `d` starts and ends, and the way it heads as it leaves its start and as it reaches its end. */
function shape(d: string): { start: Point; end: Point; leaving: Point; arriving: Point } {
  const tokens = d.trim().split(/[\s,]+/);
  // Each point the path goes through, control points among them, in order.
  const points: Point[] = [];
  let at: Point = [0, 0];
  for (let index = 0; index < tokens.length; ) {
    const command = tokens[index++];
    const take = (): number => Number(tokens[index++]);
    if (command === "M" || command === "L") {
      at = [take(), take()];
      points.push(at);
    } else if (command === "H") {
      at = [take(), at[1]];
      points.push(at);
    } else if (command === "V") {
      at = [at[0], take()];
      points.push(at);
    } else if (command === "Q" || command === "C") {
      const count = command === "Q" ? 2 : 3;
      for (let point = 0; point < count; point++) {
        at = [take(), take()];
        points.push(at);
      }
    } else {
      throw new Error(`unexpected command ${command} in ${d}`);
    }
  }
  const distinct = points.filter((point, index) => index === 0 || point.join() !== points[index - 1]?.join());
  const nth = (index: number): Point => {
    const point = distinct.at(index);
    assert.ok(point !== undefined, `${d} goes through too few points`);
    return point;
  };
  const heading = (from: Point, to: Point): Point => [Math.sign(to[0] - from[0]), Math.sign(to[1] - from[1])];
  return { start: nth(0), end: nth(-1), leaving: heading(nth(0), nth(1)), arriving: heading(nth(-2), nth(-1)) };
}

const DOWN: Point = [0, 1];
const RIGHT: Point = [1, 0];
const LEFT: Point = [-1, 0];

describe("a line of the Log graph", () => {
  it("runs straight down its lane when it stays in it", () => {
    const line = shape(linePath({ from: 2, to: 2 }, 0, 14, { column: 0, y: 14 }));

    assert.deepEqual(line.start, [laneCenter(2), 0]);
    assert.deepEqual(line.end, [laneCenter(2), 14]);
    assert.deepEqual(line.leaving, DOWN);
    assert.deepEqual(line.arriving, DOWN);
  });

  it("leaves its node sideways and turns down into the lane it goes to", () => {
    // The second parent of a merge, a lane to the right.
    const line = shape(linePath({ from: 0, to: 1 }, 14, 28, { column: 0, y: 14 }));

    assert.deepEqual(line.start, [laneCenter(0), 14]);
    assert.deepEqual(line.end, [laneCenter(1), 28]);
    assert.deepEqual(line.leaving, RIGHT);
    assert.deepEqual(line.arriving, DOWN);
  });

  it("comes down its lane and turns sideways into its node", () => {
    // A child on a branch to the right that starts at this commit.
    const line = shape(linePath({ from: 3, to: 1 }, 0, 14, { column: 1, y: 14 }));

    assert.deepEqual(line.start, [laneCenter(3), 0]);
    assert.deepEqual(line.end, [laneCenter(1), 14]);
    assert.deepEqual(line.leaving, DOWN);
    assert.deepEqual(line.arriving, LEFT);
  });

  it("leaves and reaches a lane heading down when it moves between lanes away from its node", () => {
    // A line closing up the gap a branch that ended left.
    const line = shape(linePath({ from: 2, to: 1 }, 14, 28, { column: 0, y: 14 }));

    assert.deepEqual(line.start, [laneCenter(2), 14]);
    assert.deepEqual(line.end, [laneCenter(1), 28]);
    assert.deepEqual(line.leaving, DOWN);
    assert.deepEqual(line.arriving, DOWN);
  });
});
