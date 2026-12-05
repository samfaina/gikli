// Starts e2e/linux-smoke.sh, which runs the smoke test in the Linux CI image: in WSL on Windows,
// with bash anywhere else. Its arguments go on to the script; `--help` lists them.

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// wsl.exe starts bash in the WSL path of the current directory, so the relative path holds there.
const [command, ...prefix] = process.platform === "win32" ? ["wsl", "-e", "bash"] : ["bash"];
const result = spawnSync(command, [...prefix, "e2e/linux-smoke.sh", ...process.argv.slice(2)], { cwd: root, stdio: "inherit" });
if (result.error) {
  console.error(`could not start ${command}: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
