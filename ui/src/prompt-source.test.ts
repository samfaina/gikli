// Tests of which folder the title of a Prompt names (#211).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { promptFolder, type ShownProject } from "./prompt-source.ts";

/** An open Project at `folder` that shows the Repositories at `roots`. */
const project = (folder: string, roots: readonly string[]): ShownProject => ({ folder, shows: (root) => roots.includes(root) });

const API = "C:\\work\\workspace\\api";

describe("which folder the title of a Prompt names", () => {
  it("names the Project of the tab in view when it shows the Repository the Prompt comes from", () => {
    // The workspace holds api among other Repositories: the title names the workspace, not api.
    const workspace = project("C:\\work\\workspace", [API, "C:\\work\\workspace\\web"]);
    assert.equal(promptFolder({ kind: "repository", repository: { root: API } }, workspace, [workspace]), "C:\\work\\workspace");
  });

  it("names the first open Project that shows the Repository when the tab in view does not", () => {
    // A fetch in the workspace asks while acme-web is in view; api is open on its own too, after the workspace.
    const acmeWeb = project("C:\\work\\acme-web", ["C:\\work\\acme-web"]);
    const workspace = project("C:\\work\\workspace", [API]);
    const api = project(API, [API]);
    assert.equal(promptFolder({ kind: "repository", repository: { root: API } }, acmeWeb, [acmeWeb, workspace, api]), "C:\\work\\workspace");
  });

  it("names the Repository's own folder when no open Project shows it", () => {
    // Its tab closed while git inside WSL, which cannot be cancelled, went on; or no tab has opened yet.
    const acmeWeb = project("C:\\work\\acme-web", ["C:\\work\\acme-web"]);
    assert.equal(promptFolder({ kind: "repository", repository: { root: API } }, acmeWeb, [acmeWeb]), API);
    assert.equal(promptFolder({ kind: "repository", repository: { root: API } }, null, []), API);
  });

  it("names the folder a clone goes into, whatever tab is in view", () => {
    const acmeWeb = project("C:\\work\\acme-web", ["C:\\work\\acme-web"]);
    assert.equal(promptFolder({ kind: "clone", folder: "C:\\clones\\acme-api" }, acmeWeb, [acmeWeb]), "C:\\clones\\acme-api");
  });
});
