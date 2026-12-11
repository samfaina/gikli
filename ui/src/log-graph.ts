// The shape of the lines of the Log graph, drawn as Fork draws them: straight down a lane, a rounded corner where a line
// leaves or reaches its node sideways, and a smooth S where it moves from one lane to another away from it. This works out
// the SVG path of each line, with no DOM, so the shapes are tested on their own (ADR-0014); the Log draws them.

import type { GraphLine } from "./core";

/** The width of a lane of the graph in pixels: room for a 3 px line and the 14 px ring of a station, with air between lanes. */
export const LANE_WIDTH = 16;

/** The middle of the lane in `column`. */
export function laneCenter(column: number): number {
  return column * LANE_WIDTH + LANE_WIDTH / 2;
}

/** Where a node sits: its column, and the height of its middle in the row. */
export interface NodePlace {
  column: number;
  y: number;
}

/**
 * The SVG path of `line`, from the height `top` in its `from` lane to the height `bottom` in its `to` lane. An end at `node`
 * meets it sideways, through a corner as round as the line's height allows; a line that changes lanes elsewhere bends in an S.
 */
export function linePath(line: GraphLine, top: number, bottom: number, node: NodePlace): string {
  const x1 = laneCenter(line.from);
  const x2 = laneCenter(line.to);
  if (x1 === x2) {
    return `M ${x1} ${top} V ${bottom}`;
  }
  const height = bottom - top;
  const radius = Math.min(height, Math.abs(x2 - x1));
  const toward = Math.sign(x2 - x1);
  if (line.from === node.column && top === node.y) {
    // Out of the node sideways, then down into the lane it goes to.
    return `M ${x1} ${top} H ${x2 - toward * radius} Q ${x2} ${top} ${x2} ${top + radius} V ${bottom}`;
  }
  if (line.to === node.column && bottom === node.y) {
    // Down its lane, then sideways into the node.
    return `M ${x1} ${top} V ${bottom - radius} Q ${x1} ${bottom} ${x1 + toward * radius} ${bottom} H ${x2}`;
  }
  const middle = (top + bottom) / 2;
  return `M ${x1} ${top} C ${x1} ${middle} ${x2} ${middle} ${x2} ${bottom}`;
}
