// Tests of how the path of a file splits into its folders and its name, which a file row writes apart (#521).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { splitPath, splitRepositoryPath } from "./path-parts.ts";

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

describe("the parts of the path of a Repository", () => {
  it("has the folders, with the separator after each, before the name, with either separator", () => {
    assert.deepEqual(splitRepositoryPath("C:\\code\\acme-web"), { folders: "C:\\code\\", name: "acme-web" });
    assert.deepEqual(splitRepositoryPath("C:/code/acme-web"), { folders: "C:/code/", name: "acme-web" });
    assert.deepEqual(splitRepositoryPath("/home/dev/acme-web"), { folders: "/home/dev/", name: "acme-web" });
  });

  it("takes a root as the name, with no folders", () => {
    assert.deepEqual(splitRepositoryPath("C:\\"), { folders: "", name: "C:\\" });
    assert.deepEqual(splitRepositoryPath("/"), { folders: "", name: "/" });
  });

  it("takes the last folder of a network path as the name", () => {
    assert.deepEqual(splitRepositoryPath("\\\\server\\share\\acme-web"), { folders: "\\\\server\\share\\", name: "acme-web" });
    assert.deepEqual(splitRepositoryPath("\\\\server\\share"), { folders: "\\\\server\\", name: "share" });
  });

  it("keeps a separator that ends the path with the name", () => {
    assert.deepEqual(splitRepositoryPath("C:\\code\\acme-web\\"), { folders: "C:\\code\\", name: "acme-web\\" });
  });
});
