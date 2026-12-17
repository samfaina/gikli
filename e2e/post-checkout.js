// The post-checkout hooks of the smoke test: a global one that makes a clone wait, or ask for a passphrase, also in the screenshots
// of the UI, and one that holds a checkout in a Repository until the case lets it go on.

import fs from "node:fs";
import path from "node:path";

import { runGit } from "./sandbox-git.js";

/** The marker in the sandbox that makes the next post-checkout hook wait: see {@link installBlockingPostCheckout}. */
export const BLOCK_POST_CHECKOUT = "block-post-checkout";

/** The marker in the sandbox that makes the next post-checkout hook ask for a passphrase: see {@link installBlockingPostCheckout}. */
export const ASK_IN_POST_CHECKOUT = "ask-in-post-checkout";

/**
 * Makes the next `post-checkout` after {@link BLOCK_POST_CHECKOUT} appears in `sandbox` block until
 * gikli ends it, and the next one after {@link ASK_IN_POST_CHECKOUT} appears ask for the passphrase
 * of a key through gikli's askpass, as ssh would, and go on whatever the answer. Every other run of
 * the hook exits at once. The hook comes from the global
 * configuration because a clone has no repository of its own to hold one before it starts. The
 * block outlasts any case and still ends by itself, so a case that fails before it cancels leaves no
 * process for good.
 */
export function installBlockingPostCheckout(sandbox, gitconfig) {
  const hooks = path.join(sandbox, "hooks");
  const folder = sandbox.replaceAll("\\", "/");
  fs.mkdirSync(hooks);
  fs.writeFileSync(
    path.join(hooks, "post-checkout"),
    `#!/bin/sh
if [ -e '${folder}/${ASK_IN_POST_CHECKOUT}' ]; then
  rm '${folder}/${ASK_IN_POST_CHECKOUT}'
  "$GIT_ASKPASS" "Enter passphrase for key '/c/Users/laura/.ssh/id_ed25519': " > /dev/null
fi
if [ -e '${folder}/${BLOCK_POST_CHECKOUT}' ]; then
  rm '${folder}/${BLOCK_POST_CHECKOUT}'
  sleep 300
fi
`,
    { mode: 0o755 },
  );
  runGit(sandbox, gitconfig, "config", "--global", "core.hooksPath", hooks.replaceAll("\\", "/"));
}

/**
 * Makes every `post-checkout` in `repository` wait while the file `hold` exists, and fail once it
 * waited, as a hook that found something wrong: a checkout there is held until the case removes
 * `hold`, and ends then, done after HEAD moved, with a notification of the failed hook. A cancel
 * while it waits ends the checkout as done too. Every other run of the hook exits at once. The
 * hook is the repository's own, as `core.hooksPath` in its configuration takes the place of the
 * global one of {@link installBlockingPostCheckout}. The hold ends by itself, so a case that fails
 * before it removes `hold` leaves no process behind.
 */
export function installHoldingPostCheckout(repository, gitconfig, hold) {
  const hooks = path.join(repository, ".git", "hooks");
  const marker = hold.replaceAll("\\", "/");
  fs.mkdirSync(hooks, { recursive: true });
  fs.writeFileSync(
    path.join(hooks, "post-checkout"),
    `#!/bin/sh
if [ -e '${marker}' ]; then
  waited=0
  while [ -e '${marker}' ] && [ "$waited" -lt 3000 ]; do
    sleep 0.1
    waited=$((waited + 1))
  done
  echo 'Found 2 broken links in the docs.'
  exit 1
fi
`,
    { mode: 0o755 },
  );
  runGit(repository, gitconfig, "config", "core.hooksPath", hooks.replaceAll("\\", "/"));
}

/**
 * Makes every commit in `repository` wait in its `pre-commit` while the file `hold` exists, and go on once it is gone. It goes in
 * the hooks of the repository that {@link installHoldingPostCheckout} made its own, so it needs that call first. The hold ends by
 * itself, so a case that fails before it removes `hold` leaves no process behind.
 */
export function installHoldingPreCommit(repository, hold) {
  const marker = hold.replaceAll("\\", "/");
  fs.writeFileSync(
    path.join(repository, ".git", "hooks", "pre-commit"),
    `#!/bin/sh
waited=0
while [ -e '${marker}' ] && [ "$waited" -lt 3000 ]; do
  sleep 0.1
  waited=$((waited + 1))
done
`,
    { mode: 0o755 },
  );
}

/**
 * Makes every `post-checkout` in `repository` fail at once, once it wrote `lines` lines, as a hook that found something wrong: a
 * checkout there is done, as git moved HEAD before the hook ran, with a notification of the failed hook that shows what it wrote.
 * The hook is the repository's own, as `core.hooksPath` in its configuration takes the place of the global one.
 */
export function installFailingPostCheckout(repository, gitconfig, lines) {
  const hooks = path.join(repository, ".git", "hooks");
  fs.mkdirSync(hooks, { recursive: true });
  fs.writeFileSync(
    path.join(hooks, "post-checkout"),
    `#!/bin/sh
i=1
while [ "$i" -le ${lines} ]; do
  echo "Line $i of what the post-checkout hook found."
  i=$((i + 1))
done
exit 1
`,
    { mode: 0o755 },
  );
  runGit(repository, gitconfig, "config", "core.hooksPath", hooks.replaceAll("\\", "/"));
}
