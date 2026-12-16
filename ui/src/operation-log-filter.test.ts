// Tests of which Operation Log entries belong to a Project, and of how the select offers the open Projects (#303).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { belongsToProject, projectOptions, type FilterProject } from "./operation-log-filter.ts";

const project = (folder: string, ...roots: string[]): FilterProject => ({ folder, roots });

describe("which entries belong to a Project", () => {
  it("takes the entries run in the Project's folder, or inside it", () => {
    const acme = project("C:\\work\\acme");
    assert.equal(belongsToProject("C:\\work\\acme", acme), true);
    assert.equal(belongsToProject("C:\\work\\acme\\services\\api", acme), true);
    assert.equal(belongsToProject("C:\\work\\other", acme), false);
  });

  it("takes the entries run in a Repository root of the Project, or inside it", () => {
    const workspace = project("C:\\work\\workspace", "C:\\work\\workspace\\api", "D:\\elsewhere\\lib");
    assert.equal(belongsToProject("C:\\work\\workspace\\api", workspace), true);
    assert.equal(belongsToProject("D:\\elsewhere\\lib", workspace), true);
    assert.equal(belongsToProject("D:\\elsewhere\\lib\\src", workspace), true);
    assert.equal(belongsToProject("D:\\elsewhere", workspace), false);
  });

  it("takes the commands run in the Repository root above a Project opened in a subfolder of it", () => {
    const sub = project("C:\\work\\mono\\packages\\web", "C:\\work\\mono");
    assert.equal(belongsToProject("C:\\work\\mono", sub), true);
    assert.equal(belongsToProject("C:\\work\\mono\\packages\\web", sub), true);
  });

  it("compares whole path components: C:\\a\\bc is not inside C:\\a\\b", () => {
    const b = project("C:\\a\\b");
    assert.equal(belongsToProject("C:\\a\\bc", b), false);
    assert.equal(belongsToProject("C:\\a\\bc\\d", b), false);
    assert.equal(belongsToProject("C:\\a\\b\\c", b), true);
    const rooted = project("C:\\p", "C:\\a\\b");
    assert.equal(belongsToProject("C:\\a\\bc", rooted), false);
    assert.equal(belongsToProject("/home/me/gikli-old", project("/home/me/gikli")), false);
  });

  it("does not take the parent of a folder", () => {
    assert.equal(belongsToProject("C:\\work", project("C:\\work\\acme")), false);
  });

  it("reads both separators, and ignores a trailing one", () => {
    const acme = project("C:\\work\\acme\\");
    assert.equal(belongsToProject("C:/work/acme/src/", acme), true);
    assert.equal(belongsToProject("/home/me/acme/src", project("/home/me/acme/")), true);
  });

  it("ignores case on a Windows path, and keeps it on any other", () => {
    assert.equal(belongsToProject("c:\\Work\\ACME\\src", project("C:\\work\\acme")), true);
    assert.equal(belongsToProject("/home/me/Acme", project("/home/me/acme")), false);
  });

  it("takes no entry of the temporary folder of the git path test, or of a clone's destination", () => {
    const acme = project("C:\\work\\acme", "C:\\work\\acme");
    assert.equal(belongsToProject("C:\\Users\\me\\AppData\\Local\\Temp", acme), false);
    assert.equal(belongsToProject("C:\\work", acme), false);
  });
});

describe("how the select offers the open Projects", () => {
  it("names each Project by its folder name", () => {
    assert.deepEqual(projectOptions(["C:\\work\\gikli", "C:\\work\\acme-web"]), [
      { folder: "C:\\work\\gikli", label: "gikli" },
      { folder: "C:\\work\\acme-web", label: "acme-web" },
    ]);
    assert.deepEqual(projectOptions([]), []);
  });

  it("names the Projects that share a folder name by their whole paths, and leaves the others alone", () => {
    assert.deepEqual(projectOptions(["C:\\work\\gikli", "D:\\fork\\gikli", "C:\\work\\acme-web"]), [
      { folder: "C:\\work\\gikli", label: "C:\\work\\gikli" },
      { folder: "D:\\fork\\gikli", label: "D:\\fork\\gikli" },
      { folder: "C:\\work\\acme-web", label: "acme-web" },
    ]);
  });

  it("compares folder names as written, case included", () => {
    assert.deepEqual(
      projectOptions(["/a/Gikli", "/b/gikli"]).map(({ label }) => label),
      ["Gikli", "gikli"],
    );
  });
});
