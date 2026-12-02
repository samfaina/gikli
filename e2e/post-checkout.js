// The post-checkout hook that makes a clone wait, in the smoke test and in the screenshots of the UI.

import fs from "node:fs";
import path from "node:path";

import { runGit } from "./sandbox-git.js";

/** The marker in the sandbox that makes the next post-checkout hook wait: see {@link installBlockingPostCheckout}. */
export const BLOCK_POST_CHECKOUT = "block-post-checkout";

/**
 * Makes the next `post-checkout` after {@link BLOCK_POST_CHECKOUT} appears in `sandbox` block until
 * gikli ends it. Every other run of the hook exits at once. The hook comes from the global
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
if [ -e '${folder}/${BLOCK_POST_CHECKOUT}' ]; then
  rm '${folder}/${BLOCK_POST_CHECKOUT}'
  sleep 300
fi
`,
    { mode: 0o755 },
  );
  runGit(sandbox, gitconfig, "config", "--global", "core.hooksPath", hooks.replaceAll("\\", "/"));
}
