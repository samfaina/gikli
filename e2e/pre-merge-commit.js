// The pre-merge-commit hook of the smoke test and the screenshots of the UI: it holds a merge in a Repository until the case
// lets it go on.

import fs from "node:fs";
import path from "node:path";

import { runGit } from "./sandbox-git.js";

/** The file the hook of {@link installHoldingPreMergeCommit} creates once a merge it holds with `hold` reached it. */
export function heldMarker(hold) {
  return `${hold} reached`;
}

/**
 * Makes every merge commit in `repository` wait while the file `hold` exists: a merge there is held until the case removes `hold`.
 * The hook creates {@link heldMarker} of `hold` once it runs, so the case knows the merge has reached it. The first one that ends
 * while the file `refusal` exists removes it and fails, as a hook that found something wrong. The hook is the repository's own, as
 * `core.hooksPath` in its configuration takes the place of the global one. The hold ends by itself, so a case that fails before it
 * removes `hold` leaves no process behind.
 */
export function installHoldingPreMergeCommit(repository, gitconfig, hold, refusal) {
  const hooks = path.join(repository, ".git", "hooks");
  const shellPath = (file) => file.replaceAll("\\", "/");
  fs.mkdirSync(hooks, { recursive: true });
  fs.writeFileSync(
    path.join(hooks, "pre-merge-commit"),
    `#!/bin/sh
if [ -e '${shellPath(hold)}' ]; then
  : > '${shellPath(heldMarker(hold))}'
fi
waited=0
while [ -e '${shellPath(hold)}' ] && [ "$waited" -lt 3000 ]; do
  sleep 0.1
  waited=$((waited + 1))
done
if [ -e '${shellPath(refusal)}' ]; then
  rm '${shellPath(refusal)}'
  echo 'Found 2 broken links in the docs.'
  exit 1
fi
`,
    { mode: 0o755 },
  );
  runGit(repository, gitconfig, "config", "core.hooksPath", shellPath(hooks));
}
