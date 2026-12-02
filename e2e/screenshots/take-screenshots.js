// Takes the screenshots of the UI listed in docs/design/current/README.md, light and dark, into a
// folder: `npm run screenshots -- <folder>`. See that README.
//
// It makes the sample repositories again, builds the app in debug, and drives it with Playwright
// through WebView2's DevTools (CDP), at 1440×900 and 1×, with the theme forced through
// `prefers-color-scheme`. Windows only: CDP is WebView2's, and gikli runs on WebView2 there alone.
//
// With --no-build it uses the debug build already there, to take the set again quickly while
// changing the steps in scenes.js.

import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

import { hasExited, waitForDevTools } from "../attach.js";
import { runGitPastIndexLock, sandboxGitEnvironment } from "../sandbox-git.js";
import { createSampleRepositories } from "./sample-repositories.js";
import { LAUNCHES, stepFiles, THEMES } from "./scenes.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The size of the window in the screenshots, in CSS pixels at 1×. */
const VIEWPORT = { width: 1440, height: 900 };

/** How long a step waits for what it expects before it fails. */
const STEP_TIMEOUT = 30000;

/** The folder the cargo build writes to, where the sample repositories go too, under `demo`. */
function targetDirectory() {
  const metadata = spawnSync("cargo", ["metadata", "--format-version", "1", "--no-deps"], { cwd: root, encoding: "utf8" });
  if (metadata.status !== 0) {
    throw new Error(`cargo metadata failed: ${metadata.stderr}`);
  }
  return JSON.parse(metadata.stdout).target_directory;
}

/** A TCP port nothing listens on now. */
async function freePort() {
  const server = net.createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  return port;
}

/** Stops `app` and the WebView2 processes it started. */
async function stopApp(app) {
  if (hasExited(app)) {
    return;
  }
  const exited = once(app, "exit");
  spawnSync("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" });
  await exited;
}

/**
 * Launches gikli on `project` (none if undefined), in a settings folder and a WebView2 profile of
 * its own, and connects Playwright to its window. Resolves with the app, the connection and the page.
 */
async function launch(application, samples, index, project) {
  const port = await freePort();
  const env = {
    // The git configuration of the samples alone, so that the developer's does not show.
    ...sandboxGitEnvironment(samples.gitconfig),
    GIKLI_CONFIG_FOLDER: path.join(samples.sandbox, `config-${index}`),
    // The samples sit inside gikli's own checkout, which git would otherwise find above the workspace.
    GIT_CEILING_DIRECTORIES: samples.demo,
    // A profile of its own, so that the port is opened even with the developer's gikli running.
    WEBVIEW2_USER_DATA_FOLDER: path.join(samples.sandbox, `webview-${index}`),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  };
  delete env.GIKLI_PROJECT_FOLDER;
  if (project !== undefined) {
    env.GIKLI_PROJECT_FOLDER = project;
  }
  const app = spawn(application, [], { env, stdio: "ignore" });
  let browser;
  try {
    await waitForDevTools(port, { timeout: 60000, app });
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const context = browser.contexts()[0];
    const page = context.pages()[0] ?? (await context.waitForEvent("page"));
    await page.waitForLoadState("domcontentloaded");
    page.setDefaultTimeout(STEP_TIMEOUT);
    await page.setViewportSize(VIEWPORT);
    return { app, browser, page };
  } catch (error) {
    await browser?.close().catch(() => {});
    await stopApp(app);
    throw error;
  }
}

/** Waits for what a step changed to be painted: the fonts, and two frames. */
async function settle(page) {
  await page.waitForTimeout(250);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

/**
 * How much taller than the window the page is: what its tallest scrolling area hides. A screenshot
 * of the whole page makes the window that much taller.
 */
function hiddenHeight(page) {
  return page.evaluate(() => {
    let hidden = document.documentElement.scrollHeight - document.documentElement.clientHeight;
    for (const element of document.querySelectorAll("*")) {
      const { overflowY } = getComputedStyle(element);
      if ((overflowY === "auto" || overflowY === "scroll") && element.clientHeight >= window.innerHeight / 2) {
        hidden = Math.max(hidden, element.scrollHeight - element.clientHeight);
      }
    }
    return hidden;
  });
}

/** Writes the screenshots of `step` into `output`, one for each of its themes. */
async function takeScreenshots(page, step, output) {
  const themes = step.oneTheme === undefined ? THEMES : [step.oneTheme];
  const files = stepFiles(step);
  for (const [index, theme] of themes.entries()) {
    await page.emulateMedia({ colorScheme: theme });
    const hidden = step.fullPage ? await hiddenHeight(page) : 0;
    if (hidden > 0) {
      await page.setViewportSize({ width: VIEWPORT.width, height: VIEWPORT.height + hidden });
    }
    await settle(page);
    await page.screenshot({ path: path.join(output, files[index]), animations: "disabled", caret: "hide" });
    if (hidden > 0) {
      await page.setViewportSize(VIEWPORT);
    }
    console.log(`  ${files[index]}`);
  }
}

/** git in the sample repositories, for the steps that change them as the user would outside gikli. */
function sampleGit(samples) {
  const git = (repository, ...args) => runGitPastIndexLock(repository, samples.gitconfig, ...args);
  git.expectingFailure = async (repository, ...args) => {
    try {
      await git(repository, ...args);
    } catch {
      return;
    }
    throw new Error(`git ${args.join(" ")} was expected to fail in ${repository}`);
  };
  return git;
}

/** Runs the steps of `launched` and writes their screenshots into `output`; on a failure, a screenshot of where it stopped. */
async function runSteps(launched, page, samples, output) {
  const context = { page, samples, git: sampleGit(samples) };
  for (const [index, step] of launched.steps.entries()) {
    const name = step.shot ?? `step ${index + 1}`;
    try {
      await step.run(context);
      if (step.shot !== undefined) {
        await takeScreenshots(page, step, output);
      }
      await step.after?.(context);
    } catch (error) {
      const failed = path.join(output, `failed-${name}.png`);
      await page.screenshot({ path: failed }).catch(() => {});
      throw new Error(`${launched.name}, ${name}: ${error.message}\nWhere it stopped: ${failed}`, { cause: error });
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const build = !args.includes("--no-build");
  const folders = args.filter((arg) => arg !== "--no-build");
  if (folders.length !== 1) {
    console.error("Usage: npm run screenshots -- <folder> [--no-build]");
    process.exit(2);
  }
  if (process.platform !== "win32") {
    throw new Error("The screenshots are taken on Windows, where gikli runs on WebView2 and Playwright reaches it through CDP.");
  }
  // npm runs the script from the root of the package; a relative folder is the caller's.
  const output = path.resolve(process.env.INIT_CWD ?? process.cwd(), folders[0]);
  fs.mkdirSync(output, { recursive: true });

  const target = targetDirectory();
  console.log("Creating the sample repositories.");
  const samples = createSampleRepositories(path.join(target, "demo"));
  if (build) {
    const built = spawnSync("npx tauri build --debug --no-bundle", { cwd: root, stdio: "inherit", shell: true });
    if (built.status !== 0) {
      throw new Error("building gikli failed");
    }
  }
  const application = path.join(target, "debug", "gikli.exe");

  for (const [index, launched] of LAUNCHES.entries()) {
    console.log(`gikli on ${launched.name}:`);
    const { app, browser, page } = await launch(application, samples, index, launched.project(samples));
    try {
      await runSteps(launched, page, samples, output);
    } finally {
      await browser.close().catch(() => {});
      await stopApp(app);
    }
  }
  console.log(`The screenshots are in ${output}.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
