// Tests of the Changelist line of the Changes view: the lane each Changelist takes and the rows its line runs between (#212).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ChangeNode } from "./core.ts";
import { changelistLanes, stationRows } from "./changelist-line.ts";

const file = (path: string): ChangeNode => ({ kind: "file", path, status: "modified", originalPath: null, conflict: null, submodule: null });
const folder = (path: string, children: ChangeNode[]): ChangeNode => ({ kind: "folder", path, hasChanges: true, children });

describe("the lane of each Changelist", () => {
  it("gives the Active changelist the first lane, and the others the next lanes in their order", () => {
    const lanes = changelistLanes([
      { id: "feature", active: false },
      { id: "default", active: true },
      { id: "docs", active: false },
    ]);
    assert.deepEqual([...lanes], [
      ["feature", 2],
      ["default", 1],
      ["docs", 3],
    ]);
  });

  it("starts again from the second lane past the seventh, as the first is the Active changelist's", () => {
    const lists = ["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((id, index) => ({ id, active: index === 0 }));
    assert.deepEqual([...changelistLanes(lists).values()], [1, 2, 3, 4, 5, 6, 7, 2, 3]);
  });
});

describe("the rows the line of a group runs between", () => {
  it("runs from the first file to the last in a flat list", () => {
    assert.deepEqual(stationRows([file("a"), file("b"), file("c")]), { first: 0, last: 2 });
  });

  it("counts the rows of folders, which come before their files", () => {
    // docs/, docs/a, src/, src/components/, src/components/b, c
    const nodes = [folder("docs", [file("docs/a")]), folder("src", [folder("src/components", [file("src/components/b")])]), file("c")];
    assert.deepEqual(stationRows(nodes), { first: 1, last: 5 });
  });

  it("has no line in a group without files", () => {
    assert.equal(stationRows([]), null);
  });
});
