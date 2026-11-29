// The file system monitor git runs in the smoke test's Repository, which lets the smoke test step
// into the app's reads.

import fs from "node:fs";
import path from "node:path";

import { runGit } from "./sandbox-git.js";

/**
 * Writes the script `fsmonitor` in `sandbox` and makes it the file system monitor of `repository`.
 * git runs it in every command that reads the index, such as `git status` in a read of the
 * changes, the first thing a read of a diff does, or `git ls-files` in a read of the status area.
 * The script answers neither protocol of the monitor, so git runs it twice in a row in each one.
 *
 * Every run holds while `hold-reads` exists in `sandbox`, and adds a line to `held-reads` when it
 * starts to. The second run of a command starts once the first ends, so a held command adds one
 * line while the hold lasts. The hold ends by itself, so a case that fails before it removes the
 * marker leaves no process behind.
 *
 * The next read after `ask-for-prompt` appears in `sandbox` raises a prompt, and leaves the answer
 * in `prompt-answer`. It asks through gikli's askpass, so the test needs no server that wants
 * credentials. Reads that run at the same time, as one of the changes and one of the status area
 * after the watcher saw a file change, raise one prompt between them (issue #238): a read takes the
 * marker only while it holds `taking-prompt`, a folder only one of them can create, and only the
 * read that took it asks. Neither checking the marker before removing it nor renaming it is enough:
 * with the sh of Git for Windows, several reads that rename the marker at the same time all succeed.
 * A run ended between creating `taking-prompt` and removing it leaves the folder, and with it no
 * later marker can be taken. The smoke test writes one marker in a sandbox of its own, which that
 * run has already lost either way.
 */
export function installFsmonitor(sandbox, repository, gitconfig) {
  const monitor = path.join(sandbox, "fsmonitor");
  const folder = sandbox.replaceAll("\\", "/");
  fs.writeFileSync(
    monitor,
    `#!/bin/sh
if [ -e '${folder}/hold-reads' ]; then
  echo held >> '${folder}/held-reads'
  waited=0
  while [ -e '${folder}/hold-reads' ] && [ "$waited" -lt 600 ]; do
    sleep 0.1
    waited=$((waited + 1))
  done
fi
if [ -e '${folder}/ask-for-prompt' ] && mkdir '${folder}/taking-prompt' 2> /dev/null; then
  rm '${folder}/ask-for-prompt' 2> /dev/null
  removed=$?
  rmdir '${folder}/taking-prompt'
  if [ "$removed" -eq 0 ]; then
    "$GIT_ASKPASS" 'Username for smoke: ' > '${folder}/prompt-answer'
  fi
fi
exit 1
`,
    { mode: 0o755 },
  );
  runGit(repository, gitconfig, "config", "core.fsmonitor", monitor.replaceAll("\\", "/"));
}
