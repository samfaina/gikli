// Takes the screenshots of the UI listed in docs/design/after/README.md, light and dark, into a
// folder: `npm run screenshots -- <folder>`. See that README.
//
// It makes the sample repositories again, builds the app in debug, and drives it with Playwright
// through WebView2's DevTools (CDP), at 1440×900 and 1×, with the theme forced through
// `prefers-color-scheme`. Windows only: CDP is WebView2's, and gikli runs on WebView2 there alone.
//
// With --no-build it uses the debug build already there, to take the set again quickly while
// changing the steps in scenes.js. With --scenes=<name>[,<name>…] it takes those screenshots alone:
// run-plan.js says what such a run opens.

import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

import { hasExited, waitForDevTools } from "../attach.js";
import { runGitPastIndexLock, sandboxGitEnvironment } from "../sandbox-git.js";
import { targetDirectory } from "../target-directory.js";
import { HomeFolderShown, showsFolder } from "./home-folder.js";
import { planRun } from "./run-plan.js";
import { createSampleRepositories, removeWslDocs } from "./sample-repositories.js";
import { LAUNCHES, stepFiles, THEMES, VIEWPORT } from "./scenes.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** How long a step waits for what it expects before it fails. */
const STEP_TIMEOUT = 30000;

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

/** The settings folder of the launch at `index`, which its steps may reach as `config`. */
function configFolder(samples, index) {
  return path.join(samples.sandbox, `config-${index}`);
}

/** How long a later launch of gikli may run: it waits up to 10 s for the running gikli to answer. */
const LATER_LAUNCH_TIMEOUT = 30000;

/** The temporary folder of every gikli of a run. */
function temporaryFolder(samples) {
  return path.join(samples.sandbox, "temp");
}

/** The environment of every gikli of a run: its settings in `config`, its git configuration and temporary folder in the sandbox. */
function gikliEnvironment(samples, config) {
  const env = {
    // The git configuration of the samples alone, so that the developer's does not show.
    ...sandboxGitEnvironment(samples.gitconfig),
    // gikli shows without taking the foreground from what the developer is doing meanwhile.
    GIKLI_NO_ACTIVATE: "1",
    GIKLI_CONFIG_FOLDER: config,
    // The samples sit inside gikli's own checkout, which git would otherwise find above the workspace.
    GIT_CEILING_DIRECTORIES: samples.demo,
    // gikli runs `git --version` in the temporary folder, and the Operation Log shows it: the developer's is in their home folder.
    TEMP: temporaryFolder(samples),
    TMP: temporaryFolder(samples),
  };
  delete env.GIKLI_PROJECT_FOLDER;
  return env;
}

/**
 * Launches gikli again with `args`, on the config folder `config` of the gikli a launch already
 * runs, and resolves once it exits, having handed its folder over to that gikli. Rejects when it
 * fails, or still runs after {@link LATER_LAUNCH_TIMEOUT}.
 */
async function launchAgain(application, samples, config, args) {
  const again = spawn(application, args, { env: gikliEnvironment(samples, config), stdio: "ignore" });
  const code = await Promise.race([once(again, "exit").then(([exit]) => exit), delay(LATER_LAUNCH_TIMEOUT, "running")]);
  if (code === "running") {
    again.kill();
    throw new Error(`the later launch of gikli still ran after ${LATER_LAUNCH_TIMEOUT / 1000} s`);
  }
  if (code !== 0) {
    throw new Error(`the later launch of gikli exited with ${code}`);
  }
}

/**
 * Launches gikli on `project` (none if undefined), in a settings folder and a WebView2 profile of
 * its own, with `extraEnv` added to its environment, and connects Playwright to its window. Resolves with the app, the connection and the page.
 */
async function launch(application, samples, index, project, extraEnv = {}) {
  const port = await freePort();
  const env = {
    ...gikliEnvironment(samples, configFolder(samples, index)),
    // A profile of its own, so that the port is opened even with the developer's gikli running.
    WEBVIEW2_USER_DATA_FOLDER: path.join(samples.sandbox, `webview-${index}`),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    ...extraEnv,
  };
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
    // News folds after a while in a window in front, which would hang on how long the steps take: the steps that show it say so.
    // The page can still be on its way: the script says it to the one that comes, and the function, tried again if a page goes
    // meanwhile, to the one there.
    await page.addInitScript(() => (document.hasFocus = () => false));
    await page.waitForFunction(() => {
      document.hasFocus = () => false;
      window.dispatchEvent(new Event("blur"));
      return true;
    });
    return { app, browser, page };
  } catch (error) {
    await browser?.close().catch(() => {});
    await stopApp(app);
    throw error;
  }
}

/**
 * Waits for what a step changed to be painted: the fonts, and two frames. A read that ended shows that it did for a moment
 * longer, its band full, which no screenshot is of.
 */
async function settle(page) {
  await page.waitForTimeout(250);
  await page.waitForFunction(() => document.querySelector('[data-testid="read-band"][value]:not([hidden])') === null);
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

/** The themes `step` is taken in, in order. */
const themesOf = (step) => (step.oneTheme === undefined || step.forcedColors ? THEMES : [step.oneTheme]);

/**
 * What `page` shows as text: its text, in view or scrolled out of it, and the values of its fields. Rejects when the page does not
 * answer in {@link STEP_TIMEOUT}, as `evaluate` would wait for ever on one that hangs.
 */
function pageTexts(page) {
  const texts = page.evaluate(() => [
    document.body.innerText,
    ...Array.from(document.querySelectorAll("input, textarea, select"), (field) => field.value),
  ]);
  const late = delay(STEP_TIMEOUT, undefined, { ref: false }).then(() => {
    throw new Error(`the page did not say what it shows in ${STEP_TIMEOUT / 1000} s`);
  });
  return Promise.race([texts, late]);
}

/**
 * Writes the screenshot `file` of `page` into `output`, with Playwright's `options`. Every screenshot goes through here: one of a
 * page that shows the home folder is not written, and throws {@link HomeFolderShown}.
 */
async function writeScreenshot(page, output, file, options = {}) {
  if (showsFolder(await pageTexts(page), os.homedir())) {
    throw new HomeFolderShown(file);
  }
  await page.screenshot({ ...options, path: path.join(output, file) });
}

/** Writes the screenshots of `step` into `output`, one for each of its themes. */
async function takeScreenshots(page, step, output) {
  const themes = themesOf(step);
  const files = stepFiles(step);
  for (const [index, theme] of themes.entries()) {
    await page.emulateMedia({ colorScheme: theme, forcedColors: step.forcedColors ? "active" : "none" });
    const hidden = step.fullPage ? await hiddenHeight(page) : 0;
    if (hidden > 0) {
      await page.setViewportSize({ width: VIEWPORT.width, height: VIEWPORT.height + hidden });
    }
    await settle(page);
    await writeScreenshot(page, output, files[index], { animations: "disabled", caret: "hide" });
    if (hidden > 0) {
      await page.setViewportSize(VIEWPORT);
    }
    console.log(`  ${files[index]}`);
  }
  if (step.forcedColors) {
    // The steps after it, and a screenshot of where one fails, are not in forced-colors mode.
    await page.emulateMedia({ forcedColors: "none" });
  }
}

/**
 * Leaves the page as taking the screenshots of `step` does, without writing them: in its last theme, with what its `run` changed
 * painted. The steps after it were written against that.
 */
async function passOver(page, step) {
  await page.emulateMedia({ colorScheme: themesOf(step).at(-1), forcedColors: "none" });
  await settle(page);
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

/**
 * Runs `steps`, those planned of `launched`, the launch at `launchIndex` of `application`, and writes into `output` the screenshots
 * of the ones that say so; on a failure, a screenshot of where it stopped, unless it shows the home folder.
 */
async function runSteps(application, launched, launchIndex, steps, page, samples, output) {
  const config = configFolder(samples, launchIndex);
  const context = {
    page,
    samples,
    git: sampleGit(samples),
    config,
    launchAgain: (args) => launchAgain(application, samples, config, args),
  };
  for (const [index, { step, write }] of steps.entries()) {
    const name = step.shot ?? `step ${index + 1}`;
    try {
      await step.run(context);
      if (write) {
        await takeScreenshots(page, step, output);
      } else if (step.shot !== undefined) {
        await passOver(page, step);
      }
      await step.after?.(context);
    } catch (error) {
      if (error instanceof HomeFolderShown) {
        throw error;
      }
      const failed = `failed-${name}.png`;
      let where = `Where it stopped: ${path.join(output, failed)}`;
      await writeScreenshot(page, output, failed).catch((notWritten) => {
        if (notWritten instanceof HomeFolderShown) {
          where = notWritten.message;
        }
      });
      throw new Error(`${launched.name}, ${name}: ${error.message}\n${where}`, { cause: error });
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const build = !args.includes("--no-build");
  // With --only=<name>, only the launch of that name, to change its steps quickly.
  const only = args.find((arg) => arg.startsWith("--only="))?.slice("--only=".length);
  // With --scenes=<name>[,<name>…], only the screenshots of those names.
  // A bare --scenes names none, which is a usage error below.
  const isScenesArg = (arg) => arg === "--scenes" || arg.startsWith("--scenes=");
  const scenesArgs = args.filter(isScenesArg);
  const scenes = scenesArgs.length === 0 ? undefined : scenesArgs.flatMap((arg) => arg.slice("--scenes=".length).split(",")).filter(Boolean);
  const folders = args.filter((arg) => arg !== "--no-build" && !arg.startsWith("--only=") && !isScenesArg(arg));
  if (folders.length !== 1 || scenes?.length === 0 || (scenes !== undefined && only !== undefined)) {
    console.error("Usage: npm run screenshots -- <folder> [--no-build] [--only=<launch name> | --scenes=<name>[,<name>…]]");
    process.exit(2);
  }
  if (only !== undefined && !LAUNCHES.some((launched) => launched.name === only)) {
    throw new Error(`No launch is called ${only}: ${LAUNCHES.map((launched) => launched.name).join(", ")}.`);
  }
  const plan = planRun(LAUNCHES, scenes);
  if (process.platform !== "win32") {
    throw new Error("The screenshots are taken on Windows, where gikli runs on WebView2 and Playwright reaches it through CDP.");
  }
  // npm runs the script from the root of the package; a relative folder is the caller's.
  const output = path.resolve(process.env.INIT_CWD ?? process.cwd(), folders[0]);
  fs.mkdirSync(output, { recursive: true });

  // The samples go next to the build, in `demo`.
  const target = targetDirectory();
  console.log("Creating the sample repositories.");
  const samples = createSampleRepositories(path.join(target, "demo"));
  fs.mkdirSync(temporaryFolder(samples));
  if (build) {
    const built = spawnSync("npx tauri build --debug --no-bundle", { cwd: root, stdio: "inherit", shell: true });
    if (built.status !== 0) {
      throw new Error("building gikli failed");
    }
  }
  const application = path.join(target, "debug", "gikli.exe");

  try {
    for (const { launched, index, steps } of plan) {
      if (only !== undefined && launched.name !== only) {
        continue;
      }
      console.log(`gikli on ${launched.name}:`);
      launched.prepare?.({ samples, config: configFolder(samples, index) });
      const { app, browser, page } = await launch(application, samples, index, launched.project(samples), launched.env);
      try {
        await runSteps(application, launched, index, steps, page, samples, output);
      } finally {
        await browser.close().catch(() => {});
        await stopApp(app);
      }
    }
  } finally {
    // Only a run that reached acme-wsl made it: removing it would start WSL for nothing.
    if (samples.wslDocs !== undefined) {
      removeWslDocs();
    }
  }
  console.log(`The screenshots are in ${output}.`);
}

main().catch((error) => {
  // That one is careful not to say where the home folder is, and its stack would, with this checkout in it.
  console.error(error instanceof HomeFolderShown ? error.message : error);
  process.exit(1);
});
