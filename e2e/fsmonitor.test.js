// Tests of the file system monitor the smoke test installs, run by a real git (ADR-0006).

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { installFsmonitor } from "./fsmonitor.js";
import { runGit, sandboxGitconfig, sandboxGitEnvironment } from "./sandbox-git.js";

/**
 * A sandbox as the smoke test's, removed when the test ends: a repository with the monitor, and an
 * askpass that adds a line to `asked` each time it is asked and answers `ada`.
 */
function sandbox(t) {
  const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "gikli-fsmonitor-")));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const gitconfig = sandboxGitconfig(folder);
  fs.writeFileSync(gitconfig, "");
  const repository = path.join(folder, "repository");
  fs.mkdirSync(repository);
  runGit(repository, gitconfig, "init", "--quiet");
  fs.writeFileSync(path.join(repository, "file.txt"), "new");
  installFsmonitor(folder, repository, gitconfig);
  const askpass = path.join(folder, "askpass");
  const asked = path.join(folder, "asked");
  fs.writeFileSync(askpass, `#!/bin/sh\necho "$1" >> '${asked.replaceAll("\\", "/")}'\necho ada\n`, { mode: 0o755 });
  return { folder, repository, gitconfig, askpass, asked };
}

/** Runs `git status` in the sandbox's repository, as the app does, and resolves once it has exited. */
function gitStatus({ repository, gitconfig, askpass }) {
  const git = spawn("git", ["status", "--porcelain"], {
    cwd: repository,
    stdio: "ignore",
    env: { ...sandboxGitEnvironment(gitconfig), GIT_ASKPASS: askpass },
  });
  return new Promise((resolve, reject) => {
    git.once("exit", resolve);
    git.once("error", reject);
  });
}

/** The questions the sandbox's askpass was asked, one per line. */
function questions({ asked }) {
  return fs.existsSync(asked) ? fs.readFileSync(asked, "utf8").split("\n").filter(Boolean) : [];
}

describe("installFsmonitor", () => {
  it("asks once for a marker, and leaves the answer in prompt-answer", async (t) => {
    const fixture = sandbox(t);
    fs.writeFileSync(path.join(fixture.folder, "ask-for-prompt"), "");

    await gitStatus(fixture);
    await gitStatus(fixture);

    assert.deepEqual(questions(fixture), ["Username for smoke: "]);
    assert.equal(fs.readFileSync(path.join(fixture.folder, "prompt-answer"), "utf8"), "ada\n");
    assert.equal(fs.existsSync(path.join(fixture.folder, "ask-for-prompt")), false);
  });

  it("asks once for a marker that several git status see at the same time", async (t) => {
    const fixture = sandbox(t);
    // Without an atomic take, two of them ask in most rounds on Windows, where sh starts slowly.
    for (let round = 1; round <= 10; round += 1) {
      fs.rmSync(fixture.asked, { force: true });
      fs.writeFileSync(path.join(fixture.folder, "ask-for-prompt"), "");

      await Promise.all([gitStatus(fixture), gitStatus(fixture), gitStatus(fixture)]);

      assert.equal(questions(fixture).length, 1, `round ${round} asked ${questions(fixture).length} times`);
    }
  });
});
