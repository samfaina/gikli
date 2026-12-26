// Tests of how the path of a file splits into its folders and its name, which a file row writes apart (#521).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { splitPath } from "./path-parts.ts";

describe("the parts of the path of a file", () => {
  it("has the folders, with their separators, before the name", () => {
    assert.deepEqual(splitPath("src/components/price-tag.ts"), { folders: "src/components/", name: "price-tag.ts" });
  });

  it("has no folders for a file at the root", () => {
    assert.deepEqual(splitPath("README.md"), { folders: "", name: "README.md" });
  });

  it("has only what is under the folder a tree shows the file in", () => {
    assert.deepEqual(splitPath("src/components/cart.ts", "src/components"), { folders: "", name: "cart.ts" });
    assert.deepEqual(splitPath("src/components/cart.ts", "src"), { folders: "components/", name: "cart.ts" });
  });

  it("takes the last folder as the name of a path that ends in a separator, as a folder git ignores whole", () => {
    assert.deepEqual(splitPath("node_modules/"), { folders: "", name: "node_modules/" });
    assert.deepEqual(splitPath("packages/web/dist/"), { folders: "packages/web/", name: "dist/" });
    assert.deepEqual(splitPath("packages/web/dist/", "packages/web"), { folders: "", name: "dist/" });
  });
});
