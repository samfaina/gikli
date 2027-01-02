// Checks the wiring between the UI and the core, not behavior: the core's tests cover that.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { Key } from "webdriverio";

import { appEnvironment } from "./app-environment.js";
import { doubleClickUntilDisplayed } from "./double-click.js";
import { BLOCK_POST_CHECKOUT, installFailingPostCheckout, installHoldingPostCheckout, installHoldingPreCommit } from "./post-checkout.js";
import { heldMarker, installHoldingPreMergeCommit } from "./pre-merge-commit.js";
import { commitStaged, FIXTURE_IDENTITY, runGit, runGitPastIndexLock, sandboxGitconfig, sandboxGitEnvironment } from "./sandbox-git.js";
import { targetDirectory } from "./target-directory.js";

/**
 * `selector`, narrowed to what is on screen as the user sees it: the window's own views, and the Project tab in view. Every open
 * tab keeps its views in the page, hidden while another tab is in view, so the same selector would otherwise find the first tab's.
 */
function inTabInView(selector) {
  return typeof selector === "string" ? `${selector}:not(.project-tab-part[hidden] *)` : selector;
}

/** WebdriverIO's `$`, looking in the Project tab in view. */
const $ = (selector) => browser.$(inTabInView(selector));
/** WebdriverIO's `$$`, looking in the Project tab in view. */
const $$ = (selector) => browser.$$(inTabInView(selector));

/**
 * The Refresh button, once no read of the changes is under way. It is disabled during one, as when
 * the watcher saw a file change, and WebDriver drops a click on a disabled button silently.
 */
async function idleRefresh() {
  await showChanges();
  const refresh = await $('[data-testid="refresh-changes"]');
  await refresh.waitForEnabled({ timeout: 30000 });
  return refresh;
}

/**
 * Reads the changes again once a case has changed the Repository with git, and waits until that
 * read is drawn. Until then the view can show what a read saw halfway through the case's git
 * commands, as the watcher starts one on the first change it sees (issue #244): a file the case
 * committed shown as an Unversioned File, unticked in the commit panel, before it is in a commit.
 * The read the click starts sees what the case left. If the watcher started one just before the
 * click, the button drops the click, but that read started after the case's git commands too.
 * Either way, once no read is under way, the last one drawn started after them.
 */
async function readChangesAgain() {
  await (await idleRefresh()).click();
  await idleRefresh();
}

/**
 * Waits for the log to be read, as after opening it or choosing a branch in its branches pane: a read
 * draws its rows and its branches pane again, as new elements, which a click meant for those of before
 * would miss. During a read the list is busy, and after an error, or with no commit, the log says so.
 */
async function untilLogRead() {
  const message = $('[data-testid="log-message"]');
  try {
    await browser.waitUntil(
      () =>
        browser.execute(
          () =>
            document.querySelector('[data-testid="log-list"]')?.getAttribute("aria-busy") !== "true" &&
            document.querySelector('[data-testid="log-message"]')?.textContent === "",
        ),
      { timeout: 30000 },
    );
  } catch {
    // Not only a read that never ends: an error, or an empty log, leaves its message too.
    throw new Error(`the log did not come: it says "${await message.getProperty("textContent")}"`);
  }
}

/**
 * Waits for the log to be drawn for good after it opens: read, and its branches pane listed. Each of the two draws the rows
 * again, as new elements, so a row found in between goes stale before a click reaches it, and the retry of WebdriverIO
 * may meet the next draw too (issue #420: the click on a row of the log, on Linux, 80 ms after it opened). It needs a
 * Repository with a branch, as the pane lists none otherwise.
 */
async function untilLogDrawn() {
  await untilLogRead();
  // Listed, whether or not the pane shows: at the window's size it may float over the graph, put away.
  await $('[data-testid="log-branches-list"] [data-testid="branch"]').waitForExist({ timeout: 30000 });
}

/** Brings the Branches pane of the log when it is put away, as it starts at the window's size, where it floats over the graph. */
async function showBranchesPane() {
  const toggle = await $('[data-testid="log-branches-pane"]');
  await toggle.waitForDisplayed({ timeout: 30000 });
  if ((await toggle.getAttribute("aria-pressed")) !== "true") {
    await toggle.click();
  }
  await $('[data-testid="log-branches"]').waitForDisplayed({ timeout: 30000 });
}

/** Chooses `branch`, an element of the log's branches pane, and waits for the log to be read again. */
async function chooseInBranchesPane(branch) {
  await untilLogRead();
  await branch.click();
  await untilLogRead();
}

/** Shows the Changes view, from the Navigation bar when another view is in view. */
async function showChanges() {
  const item = await $('[data-testid="nav-changes"]');
  if ((await item.getAttribute("aria-current")) !== "page") {
    await item.click();
    await browser.waitUntil(async () => (await item.getAttribute("aria-current")) === "page", {
      timeout: 30000,
      timeoutMsg: "the Changes view did not come",
    });
  }
}

/**
 * Opens the clone form from the + above the views, once Settings, the Operation Log or a clone form already open are left: each
 * takes the room of the +, or holds the window.
 */
async function openCloneForm() {
  // A clone form left open by the case before holds the window, as a modal dialog does: it opens afresh.
  for (const close of ["cancel-clone", "settings-close", "operation-log-close"]) {
    const button = await $(`[data-testid="${close}"]`);
    if (await button.isDisplayed()) {
      await button.click();
    }
  }
  await $('[data-testid="add-project"]').click();
  await $('[data-testid="toggle-clone"]').click();
}

/**
 * Answers the next folder dialog with `folder`, as if the user chose it, and returns a function that puts the real dialog back
 * and checks that the dialog was asked for. WebDriver cannot reach a native dialog, and Tauri defines `invoke` so that a page
 * cannot replace it; but a command goes to the core by `fetch`, which the page can replace. This leans on how Tauri 2 sends a
 * command (its scripts/ipc-protocol.js): a POST to the `ipc` protocol, answered with the result as JSON and `Tauri-Response: ok`.
 */
async function answerFolderDialog(folder) {
  await browser.execute((answer) => {
    // A case that failed before it put the real dialog back left its stand-in.
    const realFetch = window.__e2eRealFetch ?? window.fetch;
    window.__e2eRealFetch = realFetch;
    window.__e2eFolderDialogAsked = false;
    window.fetch = (input, init) => {
      if (String(input).endsWith(`/${encodeURIComponent("plugin:dialog|open")}`)) {
        window.__e2eFolderDialogAsked = true;
        window.fetch = realFetch;
        return Promise.resolve(new Response(JSON.stringify(answer), { headers: { "Content-Type": "application/json", "Tauri-Response": "ok" } }));
      }
      return realFetch(input, init);
    };
  }, folder);
  return async () => {
    const asked = await browser.execute(() => {
      window.fetch = window.__e2eRealFetch;
      return window.__e2eFolderDialogAsked;
    });
    assert.ok(asked, "the folder dialog was asked for, and answered in its place");
  };
}

/**
 * Answers the question gikli asks about `about` before it acts: with `confirm`, its action, and else with its Cancel, which has
 * the focus as it opens.
 */
async function answerQuestion(about, { confirm }) {
  const question = await $(`[data-testid="question-dialog"][data-about="${about}"]`);
  await question.waitForDisplayed({ timeout: 30000 });
  assert.equal(await browser.execute(() => document.activeElement?.getAttribute("data-testid")), "question-cancel", "the question starts on Cancel");
  await question.$(`[data-testid="${confirm ? "question-confirm" : "question-cancel"}"]`).click();
  await question.waitForExist({ timeout: 30000, reverse: true });
}

/**
 * Holds the commands the page sends from now on until the returned function sends them: only those in `only`, or every one but
 * those in `but`, as to keep its reads of a Repository, and their git, away from the command under test. Like
 * {@link answerFolderDialog}, it leans on how Tauri 2 sends a command.
 */
async function holdCommands({ only, but }) {
  await browser.execute(
    (held, passed) => {
      const realFetch = window.__e2eRealFetch ?? window.fetch;
      window.__e2eRealFetch = realFetch;
      window.__e2eHeldCommands = [];
      window.fetch = (input, init) => {
        const command = decodeURIComponent(String(input).split("/").pop());
        if (held === null ? passed.includes(command) : !held.includes(command)) {
          return realFetch(input, init);
        }
        return new Promise((resolve, reject) => window.__e2eHeldCommands.push(() => realFetch(input, init).then(resolve, reject)));
      };
    },
    only ?? null,
    but ?? [],
  );
  return () =>
    browser.execute(() => {
      window.fetch = window.__e2eRealFetch;
      for (const send of window.__e2eHeldCommands.splice(0)) {
        send();
      }
    });
}

/**
 * Holds the answer of each `cancel_operation` the page sends from now on, until {@link releaseCancels}, and counts the answers of
 * the command `noted` that reach the page. The core cancels at once and its answer says nothing more, so while it is held the
 * cancelled call ends and its answer reaches the page first, as it may by chance. Like {@link answerFolderDialog}, it leans on
 * how Tauri 2 sends a command: by `fetch`, to a URL that ends with the command's name.
 */
async function holdCancels(noted) {
  await browser.execute((command) => {
    // A case that failed before it released the cancels left its stand-in.
    const realFetch = window.__e2eRealFetch ?? window.fetch;
    window.__e2eRealFetch = realFetch;
    window.__e2eCancelsSent = 0;
    window.__e2eHeldCancels = [];
    window.__e2eNotedAnswers = 0;
    window.fetch = (input, init) => {
      const url = String(input);
      const answer = realFetch(input, init);
      if (url.endsWith("/cancel_operation")) {
        window.__e2eCancelsSent += 1;
        return new Promise((resolve, reject) => window.__e2eHeldCancels.push(() => answer.then(resolve, reject)));
      }
      if (url.endsWith(`/${command}`)) {
        const count = () => (window.__e2eNotedAnswers += 1);
        answer.then(count, count);
      }
      return answer;
    };
  }, noted);
}

/** Lets the answers {@link holdCancels} held reach the page, and puts the real `fetch` back. */
async function releaseCancels() {
  await browser.execute(() => {
    window.fetch = window.__e2eRealFetch ?? window.fetch;
    for (const release of window.__e2eHeldCancels ?? []) {
      release();
    }
    window.__e2eHeldCancels = [];
  });
}

/** Waits until the page has sent `cancel_operation` and had an answer of the command {@link holdCancels} notes. */
async function untilCancelledCallAnswered(timeoutMsg) {
  await browser.waitUntil(() => browser.execute(() => window.__e2eCancelsSent > 0 && window.__e2eNotedAnswers > 0), {
    timeout: 30000,
    timeoutMsg,
  });
}

/**
 * Counts from now on, in `window.__e2eReads`, each redraw of the status area of the tab in view: each read of it draws it again,
 * even when it finds the same.
 */
async function countStatusReads() {
  await browser.execute((selector) => {
    window.__e2eReads = 0;
    window.__e2eReadsObserver?.disconnect();
    window.__e2eReadsObserver = new MutationObserver(() => (window.__e2eReads += 1));
    window.__e2eReadsObserver.observe(document.querySelector(selector).parentElement, { childList: true, subtree: true, characterData: true });
  }, inTabInView('[data-testid="status-branch"]'));
}

/** Stops {@link countStatusReads}. */
async function stopCountingStatusReads() {
  await browser.execute(() => {
    window.__e2eReadsObserver?.disconnect();
    delete window.__e2eReadsObserver;
    delete window.__e2eReads;
  });
}

/** Counts from now on the calls of the command `command` the page sends, until {@link stopCountingCalls}. */
async function countCalls(command) {
  await browser.execute((counted) => {
    const before = window.fetch;
    window.__e2eCalls = 0;
    window.__e2eBeforeCounting = before;
    window.fetch = (input, init) => {
      if (String(input).endsWith(`/${counted}`)) {
        window.__e2eCalls += 1;
      }
      return before(input, init);
    };
  }, command);
}

/** Puts back the `fetch` {@link countCalls} replaced, and returns how many calls it counted. */
function stopCountingCalls() {
  return browser.execute(() => {
    window.fetch = window.__e2eBeforeCounting ?? window.fetch;
    delete window.__e2eBeforeCounting;
    return window.__e2eCalls;
  });
}

/** Chooses `item` in the menu of the + above the views, with `folder` as the answer of the folder dialog it asks. */
async function addProjectFromMenu(item, folder) {
  const restore = await answerFolderDialog(folder);
  await $('[data-testid="add-project"]').click();
  await $(`[data-testid="${item}"]`).click();
  return restore;
}

/** Clicks `action` on the welcome screen, with `folder` as the answer of the folder dialog it asks. */
async function addProjectFromWelcome(action, folder) {
  const restore = await answerFolderDialog(folder);
  await $(`[data-testid="${action}"]`).click();
  return restore;
}

/** The folders the Recent Projects list in `place`, the menu of the + or the welcome screen, in their order. */
function listedRecentProjects(place) {
  return browser.execute(
    (testId) => [...document.querySelectorAll(`[data-testid="${testId}"] [data-testid="recent-project"]`)].map((row) => row.dataset.folder),
    place,
  );
}

/** The entry of the Project at `folder` among the Recent Projects in `place`, the menu of the + or the welcome screen. */
function recentProject(place, folder) {
  return $(`[data-testid="${place}"] [data-testid="recent-project"][data-folder="${cssPath(folder)}"]`);
}

/** Waits until the Recent Projects in `place` list `folder`, or no longer do when `listed` is false. */
async function untilRecentProjectListed(place, folder, listed = true) {
  await browser.waitUntil(async () => (await listedRecentProjects(place)).includes(folder) === listed, {
    timeout: 30000,
    timeoutMsg: `${folder} is ${listed ? "not " : ""}among the Recent Projects`,
  });
}

/** Waits until the Recent Projects in `place` list `folder` first. */
async function untilFirstRecentProject(place, folder) {
  await browser.waitUntil(async () => (await listedRecentProjects(place))[0] === folder, {
    timeout: 30000,
    timeoutMsg: `${folder} is not the first of the Recent Projects`,
  });
}

/** Asks the window to close, as its close button does. When nothing keeps it open, the WebDriver session ends with it. */
async function requestWindowClose() {
  await browser.execute(() => {
    void window.__TAURI_INTERNALS__.invoke("plugin:window|close", { label: window.__TAURI_INTERNALS__.metadata.currentWindow.label });
  });
}

/** Turns the setting `testId` on or off in the Settings view, then goes back to the Changes view. */
async function toggleSetting(testId) {
  await (await showSetting(testId)).click();
  await showChanges();
}

/** The setting `testId`, once on screen, with the Settings view opened if it is not. */
async function showSetting(testId) {
  const setting = await $(`[data-testid="${testId}"]`);
  if (!(await setting.isDisplayed())) {
    await $('[data-testid="toggle-settings"]').click();
  }
  await setting.waitForDisplayed({ timeout: 30000 });
  return setting;
}

/** Waits for the current window to show a Repository, and checks that its root is `folder`. */
async function expectRepositoryRoot(folder) {
  await showChanges();
  const root = await $('[data-testid="repository-root"]');
  await root.waitForDisplayed({ timeout: 30000 });
  assert.ok((await root.getText()).includes(folder), `expected ${folder} on screen`);
}

/** Fills the open clone form to clone `remote`, the smoke test's remote by default, into `target`, and starts the clone. */
async function startClone(target, remote = process.env.GIKLI_E2E_REMOTE) {
  await $('[data-testid="clone-url"]').setValue(pathToFileURL(remote).href);
  await $('[data-testid="clone-folder"]').setValue(target);
  await $('[data-testid="start-clone"]').click();
}

/** Opens the list of the select `testId` with a click, and waits for it. */
async function openSelect(testId) {
  await $(`[data-testid="${testId}"]`).click();
  await $('[data-testid="select-list"]').waitForDisplayed({ timeout: 30000 });
}

/** Waits for the list of a select to be gone. */
async function expectSelectClosed() {
  await $('[data-testid="select-list"]').waitForExist({ timeout: 30000, reverse: true });
}

/** Chooses with the pointer the option of value `value` in the select `testId`. */
async function chooseInSelect(testId, value) {
  await openSelect(testId);
  await $(`[data-testid="select-option"][data-value="${cssPath(value)}"]`).click();
  await expectSelectClosed();
}

/** The value and the name of each option the select `testId` offers, read from its list, which Escape closes again. */
async function offeredIn(testId) {
  await openSelect(testId);
  const offered = await browser.execute(() =>
    [...document.querySelectorAll('[data-testid="select-option"]')].map((option) => [option.dataset.value, option.textContent]),
  );
  await browser.keys([Key.Escape]);
  await expectSelectClosed();
  return offered;
}

/** `path` written in a CSS string, where a backslash escapes what follows it, so it is written twice. */
function cssPath(path) {
  return path.replaceAll("\\", "\\\\");
}

/**
 * Tells the page whether its window is in front. News folds into the count of the foot after a while in a window in front, and the
 * window of the smoke test is in front or not as the machine has it, so the cases run as if it were not, and the one that sees the
 * news fold brings it to the front. Said again each time the page loads.
 */
function showInFront(front) {
  return browser.execute((front) => {
    document.hasFocus = () => front;
    window.dispatchEvent(new Event(front ? "focus" : "blur"));
  }, front);
}

/** What `notification` says: its message, not the buttons or the output under it. The notification is a group named after its message. */
function notificationMessage(notification) {
  return notification.execute((shown) => document.getElementById(shown.getAttribute("aria-labelledby"))?.textContent ?? null);
}

/** The first element `selector` finds that is on screen, once there is one: the hidden tabs and Repositories hold others. */
async function displayed(selector) {
  let found;
  await browser.waitUntil(
    async () => {
      for (const candidate of await $$(selector)) {
        if (await candidate.isDisplayed()) {
          found = candidate;
          return true;
        }
      }
      return false;
    },
    { timeout: 30000, timeoutMsg: `nothing on screen matches ${selector}` },
  );
  return found;
}

/** What says that something failed, in place or in a notice. */
const FAILURES = '.message[data-tone="error"], .notice[data-tone="error"]';

/** How many elements `selector` finds on screen. */
async function displayedCount(selector) {
  let count = 0;
  for (const candidate of await $$(selector)) {
    if (await candidate.isDisplayed()) {
      count += 1;
    }
  }
  return count;
}

/** Waits until the first element `selector` finds on screen has a text that `holds`. */
async function untilDisplayedText(selector, holds, timeoutMsg) {
  await browser.waitUntil(
    async () => {
      for (const candidate of await $$(selector)) {
        if (await candidate.isDisplayed()) {
          return holds(await candidate.getText());
        }
      }
      return false;
    },
    { timeout: 30000, timeoutMsg },
  );
}

/** Waits until the Log on screen shows the commit whose subject is `subject`. */
async function untilLogShows(subject, timeoutMsg) {
  await browser.waitUntil(
    () =>
      browser.execute(
        (wanted) => [...document.querySelectorAll('[data-testid="log-row"] .log-subject')].some((shown) => shown.checkVisibility() && shown.textContent === wanted),
        subject,
      ),
    { timeout: 30000, timeoutMsg },
  );
}

/** Opens the Repository selector of the Project tab in view, and clicks what `selector` finds in it. */
async function chooseInRepositorySelector(selector) {
  await (await displayed('[data-testid="repository-selector-button"]')).click();
  await (await displayed(`[data-testid="repository-selector-menu"] ${selector}`)).click();
}

/**
 * Adds the found Repository at `root` from the Repository selector, whose list stays open, and closes it. The only Repository of its
 * Project leaves nothing to choose or change, so the selector goes with its list.
 */
async function addFromRepositorySelector(root) {
  const menu = '[data-testid="repository-selector-menu"]';
  await chooseInRepositorySelector(`[data-testid="found-repository"][data-root="${cssPath(root)}"] [data-testid="add-repository"]`);
  const added = async () => (await displayedCount(`${menu} [data-testid="repository-option"][data-root="${cssPath(root)}"]`)) === 1;
  const selectorGone = async () => (await displayedCount('[data-testid="repository-selector-button"]')) === 0;
  await browser.waitUntil(async () => (await added()) || (await selectorGone()), { timeout: 30000, timeoutMsg: `${root} was not added` });
  if (!(await selectorGone())) {
    await browser.keys("Escape");
  }
  assert.equal(await displayedCount(menu), 0, "the list closed");
}

/**
 * What the Repository selector of the Project tab in view marks, read from the page: the marker its button shows for the Repositories out of
 * view, the button's accessible name, and the marker and the tooltip of each Repository's row, by root.
 */
function repositorySelectorMarks() {
  return browser.execute(() => {
    const view = [...document.querySelectorAll('[data-testid="repository-selector"]')].find((shown) => shown.checkVisibility());
    const button = view?.querySelector('[data-testid="repository-selector-button"]');
    // Its list is out of the row of tabs, which would cut it off.
    const menu = button && document.getElementById(button.getAttribute("aria-controls"));
    return {
      summary: view?.querySelector('[data-testid="repository-selector-summary"]')?.dataset.marker ?? null,
      label: button?.getAttribute("aria-label") ?? null,
      rows: Object.fromEntries(
        [...(menu?.querySelectorAll('[data-testid="repository-option"]') ?? [])].map((option) => [
          option.dataset.root,
          { marker: option.querySelector('[data-testid="repository-option-marker"]')?.dataset.marker ?? null, title: option.title },
        ]),
      ),
    };
  });
}

/** Waits until what the Repository selector marks satisfies `holds`, and gives it. */
async function untilRepositorySelectorMarks(holds, timeoutMsg) {
  let marks = await repositorySelectorMarks();
  await browser.waitUntil(async () => holds((marks = await repositorySelectorMarks())), { timeout: 30000, timeoutMsg });
  return marks;
}

/** The Project tab of the Project at `folder`, in the strip above the views. */
function projectTab(folder) {
  // A path in a CSS string: a backslash escapes what follows it, so it is written twice.
  return $(`[data-testid="project-tab"][data-folder="${folder.replaceAll("\\", "\\\\")}"]`);
}

/** The folders of the open Project tabs, in the order of the strip. */
function openTabs() {
  return browser.execute(() => [...document.querySelectorAll('[data-testid="project-tab"]')].map((tab) => tab.dataset.folder));
}

/** Checks that neither the strip of Project tabs nor its + shows, as while no tab is open. */
async function expectNoStrip() {
  for (const selector of ["#project-strip", '[data-testid="add-project"]']) {
    assert.equal(await $(selector).isDisplayed(), false, `${selector} does not show while no tab is open`);
  }
}

/** Sends the page `event` as the core sends its own, for a moment of a long operation git gives no hand on. */
function emitCoreEvent(event, payload) {
  return browser.execute(
    (sent) => window.__TAURI_INTERNALS__.invoke("plugin:event|emit", { event: "gikli://event", payload: sent }),
    { event, payload },
  );
}

/** Checks that the focus is still on the element the page kept as `window.__e2eHeldCancel`, now `after` something. */
async function expectCancelFocused(after) {
  assert.equal(await browser.execute(() => document.activeElement === window.__e2eHeldCancel), true, `Cancel keeps the focus ${after}`);
}

/**
 * How high the window's body, which holds the views and their cards, and its foot are. The progress of a long operation takes room
 * the foot keeps for it, so neither changes while an operation starts, runs or ends.
 */
function viewHeights() {
  return browser.execute(() => ({
    body: document.getElementById("window-body").getBoundingClientRect().height,
    foot: document.getElementById("window-foot").getBoundingClientRect().height,
  }));
}

/** Checks that the focus is on the element whose `data-testid` is `testId`. */
async function expectFocus(testId) {
  assert.equal(await browser.execute(() => document.activeElement?.dataset.testid ?? null), testId);
}

/**
 * The row the list `testId` points assistive technology at with aria-activedescendant: its commit or its place, and its text.
 * Waits for it to be the selected row of the list, the lead among several, and for `is` to take it.
 */
async function activeRow(testId, is = () => true) {
  let row = null;
  await browser.waitUntil(
    async () => {
      row = await browser.execute((testId) => {
        const list = document.querySelector(`[data-testid="${testId}"]`);
        const id = list.getAttribute("aria-activedescendant");
        const found = id === null ? null : document.getElementById(id);
        if (found === null || !list.contains(found) || found.getAttribute("role") !== "option") {
          return null;
        }
        const selected = found.getAttribute("aria-selected") === "true" && found.classList.contains("lead");
        return selected ? { key: found.dataset.hash ?? found.dataset.index, text: found.textContent } : null;
      }, testId);
      return row !== null && is(row);
    },
    { timeout: 30000, timeoutMsg: `${testId} does not point at the row expected` },
  );
  return row;
}

/** Where gikli keeps the record of the open Project tabs, which the next start with no folder given opens again. */
const TAB_RECORD = path.join(process.env.GIKLI_E2E_SANDBOX, "gikli-config", "open-tabs.json");

/** Waits until the record of the open Project tabs holds `tabs`, the folders of their Projects in order, with `front` in front. */
async function untilTabRecord(tabs, front) {
  let recorded;
  await browser
    .waitUntil(
      () => {
        try {
          recorded = JSON.parse(fs.readFileSync(TAB_RECORD, "utf8"));
        } catch (error) {
          recorded = error;
          return false;
        }
        return JSON.stringify(recorded) === JSON.stringify({ tabs, front });
      },
      { timeout: 30000, interval: 200 },
    )
    .catch(() => {
      throw new Error(`the record of the tabs is not ${JSON.stringify({ tabs, front })}: ${JSON.stringify(recorded) ?? recorded}`);
    });
}

/** The least width of gikli's window, in logical pixels, as `src-tauri/tauri.conf.json` sets it. */
const LEAST_WINDOW_WIDTH = 800;

/** The folder of a Project to fill the row of tabs with: a Repository whose name `number` makes its own. */
function fillerProject(number) {
  const sandbox = process.env.GIKLI_E2E_SANDBOX;
  const folder = path.join(sandbox, "overflow", `overflow project ${number}`);
  fs.mkdirSync(folder, { recursive: true });
  runGit(folder, sandboxGitconfig(sandbox), "init", "--quiet");
  return folder;
}

/** The folders of the first `count` filler Projects. */
const fillerProjects = (count) => Array.from({ length: count }, (_, index) => fillerProject(index + 1));

/** Where gikli keeps the record of its window, which the next start opens the window as. */
const WINDOW_RECORD = path.join(process.env.GIKLI_E2E_SANDBOX, "gikli-config", "window.json");

/** gikli's window as the platform has it: its outer top-left corner and its inner size in physical pixels, and whether it is maximized. */
function mainWindow() {
  return browser.execute(async () => {
    const invoke = (command) => window.__TAURI_INTERNALS__.invoke(`plugin:window|${command}`, { label: "main" });
    const [position, size, maximized] = await Promise.all([invoke("outer_position"), invoke("inner_size"), invoke("is_maximized")]);
    return { x: position.x, y: position.y, width: size.width, height: size.height, maximized };
  });
}

/**
 * Renames the folder `from` to `to`. On Windows git, the watcher of its changes or an antivirus may hold it a moment, so the rename
 * tries again until it can.
 */
async function renameFolder(from, to) {
  let busy;
  await browser
    .waitUntil(
      () => {
        try {
          fs.renameSync(from, to);
          return true;
        } catch (error) {
          busy = error;
          return false;
        }
      },
      { timeout: 30000, interval: 500 },
    )
    .catch(() => {
      throw new Error(`${from} could not be renamed: ${busy}`);
    });
}

/**
 * Loads the page again, as F5 does in the window, and waits for its `count` Project tabs: the window asks the core what to open, which
 * gives the tabs open, as a start with no folder gives the tabs recorded.
 */
async function loadPageAgain(count) {
  await browser.refresh();
  await showInFront(false);
  await browser.waitUntil(async () => (await openTabs()).length === count, {
    timeout: 30000,
    timeoutMsg: `the ${count} tabs did not open again`,
  });
}

/** The gikli the smoke test runs, as the launcher built it. */
function application() {
  return path.join(targetDirectory(), "debug", `gikli${process.platform === "win32" ? ".exe" : ""}`);
}

/** How long a later launch of gikli may run: it waits up to 10 s for the running gikli to answer. */
const LATER_LAUNCH_TIMEOUT = 30000;

/**
 * Launches gikli again from the folder `cwd` with `args`, on the config folder of the gikli the smoke test drives, and resolves with its
 * exit code once it exits. Only `args` give it a folder.
 */
async function launchAgain(args, cwd = process.cwd()) {
  const env = appEnvironment(process.env);
  delete env.GIKLI_PROJECT_FOLDER;
  const launch = spawn(application(), args, { cwd, env, stdio: ["ignore", "inherit", "inherit"] });
  const exited = once(launch, "exit").then(([code]) => code);
  const code = await Promise.race([exited, delay(LATER_LAUNCH_TIMEOUT, "running")]);
  if (code === "running") {
    launch.kill();
    throw new Error(`the later launch of gikli still ran after ${LATER_LAUNCH_TIMEOUT / 1000} s`);
  }
  return code;
}

/** Waits for the tab of the Project at `folder` to be the one in view. */
async function expectTabInView(folder) {
  const choose = projectTab(folder).$('[data-testid="project-tab-choose"]');
  await browser.waitUntil(async () => (await choose.isExisting()) && (await choose.getAttribute("aria-selected")) === "true", {
    timeout: 30000,
    timeoutMsg: `the tab of ${folder} did not come into view`,
  });
}

/**
 * Checks that the page's title is `title`, and waits for the native title of gikli's window to be it too: the window takes it from
 * the page a moment later.
 */
async function expectTitle(title) {
  assert.equal(await browser.getTitle(), title);
  let native;
  await browser
    .waitUntil(
      async () => {
        native = await browser.execute(() => window.__TAURI_INTERNALS__.invoke("plugin:window|title", { label: "main" }));
        return native === title;
      },
      { timeout: 30000, interval: 200 },
    )
    .catch(() => {
      throw new Error(`the native title of the window is ${JSON.stringify(native)}, not ${JSON.stringify(title)}`);
    });
}

/** Brings the tab of the Project at `folder` into view by clicking it. */
async function chooseTab(folder) {
  await projectTab(folder).$('[data-testid="project-tab-choose"]').click();
  await expectTabInView(folder);
}

/**
 * Clicks the × of the tab of the Project at `folder`, which shows on the tab in view: it comes into view first. A marker that shows
 * or goes on the tab moves the × aside, and WebDriver picks the point it clicks before it clicks, so a click as the marker changes
 * lands on the tab itself and closes nothing (#396). Where the marker may still change, as just after the tab's Project opened, the
 * case waits for the marker the tab ends with before it calls this.
 */
async function clickCloseTab(folder) {
  await chooseTab(folder);
  await projectTab(folder).$('[data-testid="project-tab-close"]').click();
}

/** Closes the tab of the Project at `folder`, which holds no unsaved edits, and waits for it to go away. */
async function closeTab(folder) {
  await clickCloseTab(folder);
  await projectTab(folder).waitForExist({ timeout: 30000, reverse: true });
}

/**
 * Runs `check` in the tab of the Project at `folder`, a clone the case started, once it opens in view. Then closes it, so the
 * startup Project is in view again for the cases after it.
 */
async function inNewTab(folder, check) {
  await expectTabInView(folder);
  try {
    await check();
  } finally {
    await closeTab(folder);
    await expectTabInView(process.env.GIKLI_E2E_REPOSITORY);
  }
}

/** The branch a held Repository has beside `main`, which its checkout goes to. */
const HELD_BRANCH = "smoke/held";

/** A branch of a held Repository on the same commit as {@link HELD_BRANCH}: checking it out from there changes no file. */
const TWIN_BRANCH = "smoke/twin";

/**
 * How long a case waits for the reads a closed tab may still answer, in milliseconds: a read of the status area answers in a few
 * milliseconds, so one started within this time shows before it ends.
 */
const CLOSED_TAB_QUIET = 2000;

/**
 * How long a case lets a modal dialog settle before it looks whether the dialog closed, in milliseconds: its `close` event comes a
 * moment after it closed.
 */
const DIALOG_SETTLE_TIME = 500;

/**
 * Makes a Repository on `main`, with {@link HELD_BRANCH} one commit ahead, in a folder of its own named `name` in the sandbox, whose
 * checkouts its `post-checkout` hook holds while the file `hold` exists. With `localChange`, it has a local change the checkout
 * would overwrite, which opens the blocked checkout dialog, and which comes back onto the branch without a conflict. Two tabs show
 * it, its own Project's, in view, and that of the folder around it, so that closing the first asks nothing and the checkout goes on
 * in sight in the other. With `alone`, only its own Project's tab shows it, so closing that tab while the checkout runs asks first.
 * It also has {@link TWIN_BRANCH}.
 */
async function openHeldRepository(name, { localChange, alone = false }) {
  const sandbox = process.env.GIKLI_E2E_SANDBOX;
  const gitconfig = sandboxGitconfig(sandbox);
  const workspace = path.join(sandbox, `${name} workspace`);
  const held = path.join(workspace, name);
  const file = "held checkout.txt";
  const write = (text) => fs.writeFileSync(path.join(held, file), text);
  fs.mkdirSync(held, { recursive: true });
  runGit(held, gitconfig, "init", "--quiet");
  write("one\ntwo\nthree\n");
  runGit(held, gitconfig, "add", "--", file);
  commitStaged(held, gitconfig, "Base of the held checkout");
  runGit(held, gitconfig, "switch", "--quiet", "--create", HELD_BRANCH);
  write("one\ntwo\nthree\nfour\n");
  runGit(held, gitconfig, "add", "--", file);
  commitStaged(held, gitconfig, "On the branch the held checkout goes to");
  runGit(held, gitconfig, "branch", TWIN_BRANCH);
  runGit(held, gitconfig, "switch", "--quiet", "main");
  if (localChange) {
    write("ONE\ntwo\nthree\n");
  }
  const hold = path.join(sandbox, `hold ${name}`);
  installHoldingPostCheckout(held, gitconfig, hold);

  if (!alone) {
    const restore = await addProjectFromMenu("open-folder", workspace);
    await expectTabInView(workspace);
    await restore();
    await addFromRepositorySelector(held);
    await untilDisplayedText('[data-testid="repository-root"]', (text) => text.includes(held), "the added Repository is not in view");
  }
  const restore = await addProjectFromMenu("open-folder", held);
  await expectTabInView(held);
  await restore();
  await expectRepositoryRoot(held);
  return { workspace, held, hold };
}

/** Closes the tabs of a held Repository that are still open, so the cases after it start from the startup Project alone. */
async function closeHeldRepository({ workspace, held, hold }) {
  fs.rmSync(hold, { force: true });
  for (const folder of [held, workspace]) {
    if (await projectTab(folder).isExisting()) {
      await closeTab(folder);
    }
  }
  await expectTabInView(process.env.GIKLI_E2E_REPOSITORY);
}

/**
 * Clicks `selector` in the tab in view from the page itself, behind the modal dialog that holds the window while its action runs,
 * which WebDriver cannot click through. The user reaches a tab that closes while a dialog's action runs by closing the window,
 * which closes each tab in turn; WebDriver cannot close the window without ending its session.
 */
async function clickBehindModal(selector) {
  await browser.execute((found) => document.querySelector(found).click(), inTabInView(selector));
}

/** Clicks the × of the tab of the Project at `folder`, which is in view, behind the modal dialog that holds the window. */
async function clickCloseTabBehindModal(folder) {
  await expectTabInView(folder);
  await browser.execute(
    (shown) => document.querySelector(`[data-testid="project-tab"][data-folder="${CSS.escape(shown)}"] [data-testid="project-tab-close"]`).click(),
    folder,
  );
}

/**
 * Picks the local branch `branch` in the branch selector, opened from the status area, behind the modal dialog that holds the
 * window: see {@link clickBehindModal}.
 */
async function pickInBranchSelectorBehindModal(branch) {
  await clickBehindModal('[data-testid="status-branch"]');
  await $('[data-testid="branch-selector"]').waitForDisplayed({ timeout: 30000 });
  const found = `[data-testid="branch-group-local"] [data-testid="branch"][data-name="${branch}"]`;
  await $(found).waitForExist({ timeout: 30000 });
  await clickBehindModal(found);
}

/** Opens the branch selector from the status area, and picks the local branch `branch` in it. */
async function pickInBranchSelector(branch) {
  await $('[data-testid="status-branch"]').click();
  await $('[data-testid="branch-selector"]').waitForDisplayed({ timeout: 30000 });
  await $('[data-testid="branch-selector-search"]').setValue(branch);
  const found = $(`[data-testid="branch-group-local"] [data-testid="branch"][data-name="${branch}"]`);
  await found.waitForDisplayed({ timeout: 30000 });
  await found.click();
}

/** Opens the diff of the changed file at `file` with a double-click, and waits for its local side, which takes the focus. */
async function openDiff(file) {
  const row = `[data-testid="change"][data-path="${file}"]`;
  await $(row).waitForDisplayed({ timeout: 30000 });
  await doubleClickUntilDisplayed(browser, inTabInView(row), inTabInView('[data-testid="diff"]'));
  await expectDiffOf(file);
  await $(".cm-merge-b .cm-content").waitForDisplayed({ timeout: 30000 });
}

/** Waits for the diff view to show the file at `file`. */
async function expectDiffOf(file) {
  const title = await $('[data-testid="diff-title"]');
  await browser.waitUntil(async () => (await title.getText()) === file, {
    timeout: 30000,
    timeoutMsg: `the diff of ${file} did not show`,
  });
}

/**
 * Checks that the diff view still shows the file at `file` a moment later. Nothing on screen says
 * that what could still take it away, a late read or a closing window, will not happen.
 */
async function expectDiffStaysOn(file) {
  await browser.pause(1000);
  assert.equal(await $('[data-testid="diff-title"]').getText(), file);
}

/** Closes the diff, which saves what is edited, and waits for the changes view. */
async function closeDiff() {
  await $('[data-testid="diff-close"]').click();
  await $('[data-testid="diff"]').waitForDisplayed({ timeout: 30000, reverse: true });
  await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
}

/** Types "x" at the cursor of the local side, and waits for the view to count it as an unsaved edit. */
async function typeEdit() {
  await browser.keys(["x"]);
  const diff = await $('[data-testid="diff"]');
  await browser.waitUntil(async () => (await diff.getAttribute("data-edited")) === "true", {
    timeout: 30000,
    timeoutMsg: "the edit did not reach the local side",
  });
}

/** Waits for the cursor to be on the line of the local side that reads `text`. */
async function expectCursorOn(text) {
  const cursorLine = () =>
    browser.execute(() => {
      const node = document.getSelection()?.focusNode;
      return (node instanceof Element ? node : node?.parentElement)?.closest(".cm-line")?.textContent ?? null;
    });
  await browser.waitUntil(async () => (await cursorLine()) === text, {
    timeout: 30000,
    timeoutMsg: `the cursor did not reach "${text}"`,
  });
}

/** Waits for the diff view to say that a save failed because the file changed on disk, and to offer to discard the edits. */
async function expectSaveRefused() {
  const message = await $('[data-testid="diff-message"]');
  await browser.waitUntil(async () => /changed on disk/.test(await message.getText()), {
    timeout: 30000,
    timeoutMsg: "the reason the save failed did not show",
  });
  await $('[data-testid="diff-discard-edits"]').waitForDisplayed({ timeout: 30000 });
}

/** Clones the smoke test's remote into `name` in the sandbox from the open clone form, and returns the clone once its tab shows it. */
async function cloneIntoNewTab(name) {
  const clone = path.join(process.env.GIKLI_E2E_SANDBOX, name);
  await startClone(clone);
  await untilCloned(clone);
  return clone;
}

/** Waits for the clone into `target` to open its tab, in view, and for the tab to become the cloned Project. */
async function untilCloned(target) {
  await $('[data-testid="clone"]').waitForDisplayed({ timeout: 30000, reverse: true });
  await expectTabInView(target);
  await $('[data-testid="clone-tab"]').waitForDisplayed({ timeout: 30000, reverse: true });
}

/** The marker of the tab of the Project at `folder`, or null while it shows none. */
function markerOf(folder) {
  return browser.execute(
    (shown) => document.querySelector(`[data-testid="project-tab"][data-folder="${CSS.escape(shown)}"] [data-testid="project-tab-marker"]`)?.dataset.marker ?? null,
    folder,
  );
}

/** Waits for the tab of the Project at `folder` to show the marker `expected`, or none when it is null. */
function untilMarker(folder, expected) {
  return browser.waitUntil(async () => (await markerOf(folder)) === expected, {
    timeout: 30000,
    timeoutMsg: `the tab of ${folder} did not show the marker ${expected}`,
  });
}

/** The file every clone of the smoke test's remote holds. */
const REMOTE_FILE = process.env.GIKLI_E2E_REMOTE_FILE;

/** Changes {@link REMOTE_FILE} in the tab of `clone`, opens its diff and types an edit in it. */
async function editRemoteFile(clone) {
  await expectRepositoryRoot(clone);
  const file = path.join(clone, REMOTE_FILE);
  fs.writeFileSync(file, "changed\n");
  await (await idleRefresh()).click();
  await openDiff(REMOTE_FILE);
  await typeEdit();
  return file;
}

/** A tracked file with two differences, followed by {@link SECOND_FILE} in the changes view. */
const FIRST_FILE = "review first.txt";
/** A tracked file with one difference, which follows {@link FIRST_FILE} in the changes view. */
const SECOND_FILE = "review second.txt";

/** Twenty numbered lines, with the lines in `changed` marked as changed. */
function numberedLines(...changed) {
  return countedLines(20, changed);
}

/** A tracked file long enough that the diff scrolls once its unchanged lines show, which follows {@link SECOND_FILE}. */
const LONG_FILE = "review third.txt";

/** Two hundred numbered lines, with the lines in `changed` marked as changed. */
function longLines(...changed) {
  return countedLines(200, changed);
}

function countedLines(length, changed) {
  return Array.from({ length }, (_, index) => `line ${index + 1}${changed.includes(index + 1) ? " changed" : ""}\n`).join("");
}

/** The full path of `file` in the smoke test's repository. */
function inRepository(file) {
  return path.join(process.env.GIKLI_E2E_REPOSITORY, file);
}

/** Gives {@link FIRST_FILE} two differences and {@link SECOND_FILE} one, as they come next to each other in the changes view. */
function changeReviewFiles() {
  fs.writeFileSync(inRepository(FIRST_FILE), numberedLines(2, 15));
  fs.writeFileSync(inRepository(SECOND_FILE), numberedLines(3));
}

describe("gikli", () => {
  before(() => showInFront(false));

  it("opens the startup Project and shows its Repository root and the git version", async () => {
    await expectRepositoryRoot(process.env.GIKLI_E2E_REPOSITORY);
    await expectTitle(`${path.basename(process.env.GIKLI_E2E_REPOSITORY)} – gikli`);
    // The git in use shows in Settings, beside the path to git.
    await $('[data-testid="toggle-settings"]').click();
    const git = await $('[data-testid="git-status"]');
    await git.waitForDisplayed({ timeout: 30000 });
    assert.match(await git.getText(), /^git \d+\.\d+\.\d+$/);
    await showChanges();
  });

  it("hides a tooltip with Escape and leaves Settings in view, which a second Escape leaves", async () => {
    // The Project given at startup leaves Settings as it opens, so it opens first.
    await expectRepositoryRoot(process.env.GIKLI_E2E_REPOSITORY);
    await $('[data-testid="toggle-settings"]').click();
    const settings = await $('[data-testid="settings"]');
    await settings.waitForDisplayed({ timeout: 30000 });
    await $('[data-testid="settings-close"]').moveTo();
    const tooltip = () =>
      browser.execute(() => {
        const shown = document.getElementById("tooltip");
        return shown === null || shown.hidden ? null : shown.querySelector(".tooltip-text").textContent;
      });
    await browser.waitUntil(async () => (await tooltip()) === "Back (Esc)", {
      timeout: 30000,
      timeoutMsg: "no tooltip on the back button of Settings",
    });

    await browser.keys([Key.Escape]);
    await browser.pause(500);
    assert.equal(await tooltip(), null, "Escape hides the tooltip");
    assert.equal(await settings.isDisplayed(), true, "the Escape that hid the tooltip left Settings");
    // A key held down repeats its keydown, which WebDriver does not do, so the page sends one itself: it is the same press.
    await browser.execute(() => {
      document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", repeat: true, bubbles: true }));
    });
    await browser.pause(500);
    assert.equal(await settings.isDisplayed(), true, "holding the Escape that hid the tooltip left Settings");

    await browser.keys([Key.Escape]);
    await settings.waitForDisplayed({ timeout: 30000, reverse: true });
    await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
  });

  it("opens only the folder given at startup, and none of the tabs recorded at the last close, and records its tab", async () => {
    const startup = process.env.GIKLI_E2E_REPOSITORY;

    // The launcher recorded two other tabs before gikli started.
    assert.deepEqual(await openTabs(), [startup]);
    await untilTabRecord([startup], startup);
  });

  it("opens the window at the size and position it had when gikli last closed", async () => {
    // The launcher recorded the window of a last close before gikli started.
    const { normal } = JSON.parse(fs.readFileSync(WINDOW_RECORD, "utf8"));

    assert.deepEqual(await mainWindow(), { x: normal.x, y: normal.y, width: normal.width, height: normal.height, maximized: false });
  });

  it("offers only the three ways to open a Project in the + menu while no other Project was opened", async () => {
    await $('[data-testid="add-project"]').click();
    await $('[data-testid="add-project-menu"]').waitForDisplayed({ timeout: 30000 });

    assert.equal(await $('[data-testid="recent-projects-menu"]').isDisplayed(), false, "no Recent Projects, not even a heading");
    assert.deepEqual(await listedRecentProjects("add-project-menu"), [], "the Project open in a tab is not among them");
    for (const action of ["open-folder", "toggle-clone", "new-repository"]) {
      assert.equal(await $(`[data-testid="${action}"]`).isDisplayed(), true, `the menu offers ${action}`);
    }
    await browser.keys(["Escape"]);
    await $('[data-testid="add-project-menu"]').waitForDisplayed({ timeout: 30000, reverse: true });
  });

  it("closes the + menu as the focus leaves its button for something else (#471)", async () => {
    const focus = (selector) => browser.execute((target) => document.querySelector(target).focus(), selector);
    await $('[data-testid="add-project"]').click();
    const menu = $('[data-testid="add-project-menu"]');
    await menu.waitForDisplayed({ timeout: 30000 });

    await focus('[data-testid="add-project"]');
    assert.equal(await menu.isDisplayed(), true, "the focus on its button leaves it open");
    await focus('[data-testid="navigation-bar"] [data-view]');

    await menu.waitForDisplayed({ timeout: 5000, reverse: true, timeoutMsg: "the + menu stayed open with the focus elsewhere" });
  });

  it("switches views from the Navigation bar, by click and by keyboard, and marks the view in view", async () => {
    const item = (view) => $(`[data-testid="navigation-bar"] [data-view="${view}"]`);
    const current = () =>
      browser.execute(() => document.querySelector('[data-testid="navigation-bar"] [aria-current="page"]')?.dataset.view ?? null);
    // Off the bar: while the pointer rests on an item, its tooltip holds its title.
    await $('[data-testid="changes"]').moveTo();
    const names = await browser.execute(() =>
      [...document.querySelectorAll('[data-testid="navigation-bar"] [data-view]')].map((item) => [item.title, item.getAttribute("aria-label")]),
    );
    assert.deepEqual(names, ["Changes", "Log", "Stashes", "Operation Log", "Settings"].map((name) => [name, name]), "each item has a tooltip");
    assert.equal(await current(), "changes");

    await (await item("log")).click();
    await $('[data-testid="log"]').waitForDisplayed({ timeout: 30000 });
    assert.equal(await current(), "log");
    assert.equal(await $('[data-testid="changes"]').isDisplayed(), false, "the Log takes the place of Changes");

    // The bar is one stop of the Tab key, on the view in view; the arrow keys go from item to item, the focus shows, and Enter switches.
    const stops = await browser.execute(() =>
      [...document.querySelectorAll('[data-testid="navigation-bar"] [data-view]')].filter((item) => item.tabIndex === 0).map((item) => item.dataset.view),
    );
    assert.deepEqual(stops, ["log"]);
    // As Tab brings it there: the Log, and the Stashes, take the focus to their list once they open.
    const focusBar = () => browser.execute(() => document.querySelector('[data-testid="navigation-bar"] [tabindex="0"]').focus());
    await focusBar();
    await browser.keys(["ArrowDown"]);
    assert.equal(await browser.execute(() => document.activeElement?.dataset.view), "stashes");
    assert.notEqual(await browser.execute(() => getComputedStyle(document.activeElement).outlineStyle), "none", "the focus shows");
    // Through the mark, which WebKit needs after a click and every engine gets.
    const marked = () => browser.execute(() => document.activeElement?.dataset.keyboardFocus !== undefined);
    assert.equal(await marked(), true, "the item the arrow keys focused is marked");
    // So does the item's name, in its tooltip, as on any keyboard focus.
    await browser.waitUntil(
      () => browser.execute(() => {
        const tooltip = document.getElementById("tooltip");
        return tooltip !== null && !tooltip.hidden && tooltip.querySelector(".tooltip-text").textContent === "Stashes";
      }),
      { timeout: 30000, timeoutMsg: "the tooltip of the focused item shows" },
    );
    await browser.keys(["Enter"]);
    await $('[data-testid="stashes"]').waitForDisplayed({ timeout: 30000 });
    assert.equal(await current(), "stashes");
    await focusBar();
    await browser.keys(["End", "Enter"]);
    await $('[data-testid="settings"]').waitForDisplayed({ timeout: 30000 });
    assert.equal(await current(), "settings");
    await focusBar();
    await browser.keys(["ArrowUp", "Enter"]);
    await $('[data-testid="operation-log"]').waitForDisplayed({ timeout: 30000 });
    assert.equal(await current(), "operation-log");
    assert.equal(await $('[data-testid="settings"]').isDisplayed(), false, "Settings and the Operation Log are views of their own");

    await focusBar();
    await browser.keys(["Home", "Enter"]);
    await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
    assert.equal(await current(), "changes");
    // Changes leaves the focus on its item, and Enter, a click from the keyboard, leaves the mark and the ring.
    assert.equal(await browser.execute(() => document.activeElement?.dataset.view), "changes");
    assert.equal(await marked(), true, "Enter keeps the mark");
    assert.notEqual(await browser.execute(() => getComputedStyle(document.activeElement).outlineStyle), "none", "the focus still shows");
  });

  it("shows the Repository's changes and reads them again on refresh", async () => {
    const untracked = process.env.GIKLI_E2E_UNTRACKED_FILE;
    const change = await $('[data-testid="change-path"]');
    await change.waitForDisplayed({ timeout: 30000 });
    assert.equal(await change.getText(), untracked);

    const added = "after refresh.txt";
    fs.writeFileSync(path.join(process.env.GIKLI_E2E_REPOSITORY, added), "later\n");
    await $('[data-testid="refresh-changes"]').click();

    const paths = async () => Promise.all(await $$('[data-testid="change-path"]').map((item) => item.getText()));
    await browser.waitUntil(async () => (await paths()).length === 2, { timeout: 30000 });
    assert.deepEqual(await paths(), [added, untracked]);
  });

  it("shows the active Changelist named Changes, and new files in Unversioned Files", async () => {
    const changelist = await $('[data-testid="changelist"]');
    await changelist.waitForDisplayed({ timeout: 30000 });
    assert.equal(await changelist.getAttribute("data-active"), "true");
    assert.equal(await $('[data-testid="changelist-name"]').getText(), "Changes");
    await $('[data-testid="unversioned-files"] [data-testid="change-path"]').waitForDisplayed({ timeout: 30000 });
  });

  it("opens the diff of a changed file on a double-click, and saves the local side", async () => {
    const untracked = process.env.GIKLI_E2E_UNTRACKED_FILE;
    const diff = await doubleClickUntilDisplayed(browser, inTabInView(`[data-testid="change"][data-path="${untracked}"]`), inTabInView('[data-testid="diff"]'));

    assert.equal(await $('[data-testid="diff-title"]').getText(), untracked);
    const local = await $(".cm-merge-b .cm-content");
    await local.waitForDisplayed({ timeout: 30000 });
    assert.match(await local.getText(), /^smoke/);

    await local.click();
    await browser.keys(["x"]);
    await $('[data-testid="diff-save"]').click();
    const file = path.join(process.env.GIKLI_E2E_REPOSITORY, untracked);
    await browser.waitUntil(() => fs.readFileSync(file, "utf8") !== "smoke\n", { timeout: 30000 });

    await $('[data-testid="diff-close"]').click();
    await diff.waitForDisplayed({ timeout: 30000, reverse: true });
    await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
  });

  it("brings a prompt to the user and gives git the answer", async () => {
    const sandbox = process.env.GIKLI_E2E_SANDBOX;
    // Whichever read takes the marker raises the one prompt, also a read of the changes or of the
    // status area that the watcher starts once it sees the save of the case before. The read here is
    // started by a change of a file, not by a click on Refresh: the watcher's read can take the
    // marker before the click, and the prompt, a modal dialog, then covers the button. A read
    // already under way may have run the monitor before the marker came; the change starts another.
    fs.writeFileSync(path.join(sandbox, "ask-for-prompt"), "");
    const file = path.join(process.env.GIKLI_E2E_REPOSITORY, process.env.GIKLI_E2E_UNTRACKED_FILE);
    fs.writeFileSync(file, fs.readFileSync(file));

    const prompt = await $('[data-testid="prompt"]');
    await prompt.waitForDisplayed({ timeout: 30000 });
    assert.equal(await prompt.getAttribute("data-kind"), "username");
    // The title names the Project the prompt comes from, as its tab does.
    const project = path.basename(process.env.GIKLI_E2E_REPOSITORY);
    assert.equal((await $('[data-testid="prompt-title"]').getText()).trim(), `${project} needs a username`);
    assert.equal((await $('[data-testid="prompt-text"]').getText()).trim(), "Username for smoke:");

    await $('[data-testid="prompt-answer"]').setValue("ada");
    await $('[data-testid="prompt-submit"]').click();

    // Not `prompt` hidden: WebdriverIO finds a stale element again by its selector, so it would wait
    // on any other prompt. The one answered is the only one, and none passes on to the cases after.
    await browser.waitUntil(async () => (await $$('[data-testid="prompt"]')).length === 0, {
      timeout: 30000,
      timeoutMsg: "the answered prompt did not close, or another prompt came",
    });
    const answer = path.join(sandbox, "prompt-answer");
    await browser.waitUntil(() => fs.existsSync(answer) && fs.readFileSync(answer, "utf8") !== "", { timeout: 30000 });
    assert.equal(fs.readFileSync(answer, "utf8").trim(), "ada");
  });

  it("has the credential helper setting on by default", async () => {
    await $('[data-testid="toggle-settings"]').click();
    const setting = await $('[data-testid="use-credential-helper"]');
    await setting.waitForDisplayed({ timeout: 30000 });
    assert.equal(await setting.isSelected(), true);
  });

  it("has the setting to clone submodules on by default", async () => {
    const setting = await $('[data-testid="clone-submodules-recursively"]');
    await setting.waitForDisplayed({ timeout: 30000 });
    assert.equal(await setting.isSelected(), true);
  });

  it("offers the SSH form of a URL to clone", async () => {
    await openCloneForm();
    const url = await $('[data-testid="clone-url"]');
    await url.setValue("https://example.com/owner/repo.git");
    const ssh = await $('[data-testid="clone-url-ssh"]');
    await browser.waitUntil(() => ssh.isEnabled(), { timeout: 30000 });

    await ssh.click();

    assert.equal(await url.getValue(), "git@example.com:owner/repo.git");
  });

  /**
   * Presses the toggle at `testId`, an option of what a view shows, and waits for the setting to be saved: it waits while it
   * is, and then shows the other state in `aria-pressed`. Returns the state it shows now.
   */
  async function pressToggle(testId) {
    const toggle = await $(`[data-testid="${testId}"]`);
    const before = await toggle.getAttribute("aria-pressed");
    assert.ok(before === "true" || before === "false", `${testId} says whether it is on, in aria-pressed`);
    await toggle.click();
    // One that waits for a read stays enabled, not to lose the focus, and says so in aria-disabled.
    const waits = async () => !(await toggle.isEnabled()) || (await toggle.getAttribute("aria-disabled")) === "true";
    await browser.waitUntil(async () => !(await waits()) && (await toggle.getAttribute("aria-pressed")) !== before, {
      timeout: 30000,
      timeoutMsg: `${testId} did not change its state`,
    });
    return (await toggle.getAttribute("aria-pressed")) === "true";
  }

  it("puts away each side pane of the Log and the Stashes and brings it back, and it is still so once gikli opens again (#561)", async () => {
    const sandbox = process.env.GIKLI_E2E_SANDBOX;
    const gitconfig = sandboxGitconfig(sandbox);
    const repository = path.join(sandbox, "side panes");
    fs.mkdirSync(repository);
    runGit(repository, gitconfig, "init", "--quiet");
    fs.writeFileSync(path.join(repository, "kept.txt"), "first\n");
    runGit(repository, gitconfig, "add", "--all");
    commitStaged(repository, gitconfig, "First");
    fs.writeFileSync(path.join(repository, "kept.txt"), "stashed\n");
    runGit(repository, gitconfig, "stash", "push", "--quiet");
    // Settings and the clone form, which the cases before left, hold the window.
    for (const close of ["cancel-clone", "settings-close"]) {
      const button = await $(`[data-testid="${close}"]`);
      if (await button.isDisplayed()) {
        await button.click();
      }
    }

    /** Waits for the element `testId` to show, or not to, once a pane has moved. */
    const untilShown = (testId, shown) => $(`[data-testid="${testId}"]`).waitForDisplayed({ timeout: 30000, reverse: !shown });
    /** Waits for the button `testId` of a pane to say that its pane shows, or does not. */
    const untilPressed = (testId, pressed) =>
      browser.waitUntil(async () => (await $(`[data-testid="${testId}"]`).getAttribute("aria-pressed")) === String(pressed), {
        timeout: 30000,
        timeoutMsg: `${testId} did not turn ${pressed ? "on" : "off"}`,
      });
    const openView = async (item, view) => {
      await $(`[data-testid="${item}"]`).click();
      await $(`[data-testid="${view}"]`).waitForDisplayed({ timeout: 30000 });
    };

    const restoreMenu = await addProjectFromMenu("open-folder", repository);
    await inNewTab(repository, async () => {
      await restoreMenu();
      await openView("open-log", "log");
      // At the window's size the commit details have their column, and the branches float, put away.
      await untilShown("log-side", true);
      await untilPressed("log-branches-pane", false);
      await untilShown("log-branches", false);
      assert.equal(await pressToggle("log-branches-pane"), true);
      await untilShown("log-branches", true);
      await browser.keys([Key.Escape]);
      await untilShown("log-branches", false);
      await untilPressed("log-branches-pane", false);

      assert.equal(await pressToggle("log-details-pane"), false);
      await untilShown("log-side", false);
      // With the details away, the branches have room beside the graph, where they are kept shown.
      await untilPressed("log-branches-pane", true);
      await untilShown("log-branches", true);
      assert.equal(await pressToggle("log-branches-pane"), false);
      await untilShown("log-branches", false);

      await openView("open-stashes", "stashes");
      await untilShown("stashes-list", true);
      assert.equal(await pressToggle("stashes-pane"), false);
      await untilShown("stashes-list", false);
      await untilShown("stashes-details", true);

      await loadPageAgain(2);
      await chooseTab(repository);
      await openView("open-log", "log");
      await untilPressed("log-details-pane", false);
      await untilPressed("log-branches-pane", false);
      await untilShown("log-side", false);
      await untilShown("log-branches", false);
      await openView("open-stashes", "stashes");
      await untilPressed("stashes-pane", false);
      await untilShown("stashes-list", false);

      assert.equal(await pressToggle("stashes-pane"), true);
      await untilShown("stashes-list", true);
      await openView("open-log", "log");
      assert.equal(await pressToggle("log-branches-pane"), true);
      await untilShown("log-branches", true);
      assert.equal(await pressToggle("log-details-pane"), true);
      await untilShown("log-side", true);
    });
  });

  it("turns the options of the headers on and off with toggle buttons that say their state", async () => {
    // The case before left the clone form open, over Settings: each holds the window.
    for (const close of ["cancel-clone", "settings-close"]) {
      const button = await $(`[data-testid="${close}"]`);
      if (await button.isDisplayed()) {
        await button.click();
      }
    }
    await showChanges();
    for (const [testId, name] of [
      ["group-by-folder", "Group by folder"],
      ["show-ignored-files", "Show ignored files"],
    ]) {
      assert.equal(await $(`[data-testid="${testId}"]`).getAttribute("aria-label"), name, "the name of an icon alone is its accessible name");
      const turnedOn = await pressToggle(testId);
      assert.equal(await pressToggle(testId), !turnedOn, `${name} goes back`);
    }

    await $('[data-testid="open-log"]').click();
    await $('[data-testid="log"]').waitForDisplayed({ timeout: 30000 });
    assert.equal(await $('[data-testid="log-long-edges"]').getAttribute("aria-label"), "Show long edges");
    const longEdges = await pressToggle("log-long-edges");
    assert.equal(await pressToggle("log-long-edges"), !longEdges, "Show long edges goes back");
    // Every merge is expanded as the log opens: the pair says so, and pressing the pressed one does nothing.
    assert.equal(await $('[data-testid="log-expand-all"]').getAttribute("aria-pressed"), "true");
    assert.equal(await $('[data-testid="log-collapse-all"]').getAttribute("aria-pressed"), "false");
    await $('[data-testid="log-expand-all"]').click();
    assert.equal(await $('[data-testid="log-expand-all"]').getAttribute("aria-pressed"), "true", "pressing the pressed one changes nothing");
    await $('[data-testid="nav-changes"]').click();
    await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });

    await $('[data-testid="toggle-operation-log"]').click();
    await $('[data-testid="operation-log"]').waitForDisplayed({ timeout: 30000 });
    assert.equal(await $('[data-testid="operation-log-soft-wrap"]').getAttribute("aria-label"), "Soft wrap");
    const softWrap = await pressToggle("operation-log-soft-wrap");
    assert.equal(await $('[data-testid="operation-log-entries"]').getAttribute("class").then((names) => names.includes("soft-wrap")), softWrap);
    assert.equal(await pressToggle("operation-log-soft-wrap"), !softWrap, "Soft wrap goes back");
    await $('[data-testid="operation-log-close"]').click();
    await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
  });

  describe("with a second Project in a tab of its own", () => {
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    const clone = path.join(process.env.GIKLI_E2E_SANDBOX, "clone");

    it("clones a repository from a URL and opens the clone in a new tab of the same window", async () => {
      const windowsBefore = await browser.getWindowHandles();
      await openCloneForm();

      await cloneIntoNewTab("clone");

      await expectRepositoryRoot(clone);
      assert.deepEqual(await openTabs(), [startup, clone], "the startup Project keeps the first tab");
      assert.deepEqual(await browser.getWindowHandles(), windowsBefore, "no window opened");
      await expectTitle("clone – gikli");
    });

    it("keeps the view and the selection of each tab when the user switches away and back", async () => {
      await $('[data-testid="open-log"]').click();
      const row = $('[data-testid="log-row"]');
      await row.waitForDisplayed({ timeout: 30000 });
      await row.click();
      await browser.waitUntil(async () => (await row.getAttribute("aria-selected")) === "true", {
        timeout: 30000,
        timeoutMsg: "the commit was not selected",
      });

      await chooseTab(startup);

      await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
      assert.equal(await $('[data-testid="nav-changes"]').getAttribute("aria-current"), "page", "the startup Project is on Changes");
      assert.ok((await $('[data-testid="repository-root"]').getText()).includes(startup), `expected ${startup} on screen`);

      await chooseTab(clone);

      await $('[data-testid="log"]').waitForDisplayed({ timeout: 30000 });
      assert.equal(await $('[data-testid="open-log"]').getAttribute("aria-current"), "page", "the clone is on the Log again");
      assert.equal(await $('[data-testid="log-row"]').getAttribute("aria-selected"), "true", "the commit is still selected");
    });

    it("brings the tab of a Project already open forward when it is opened again, and opens no other", async () => {
      await chooseTab(startup);
      const windowsBefore = await browser.getWindowHandles();

      const restore = await addProjectFromMenu("open-folder", clone);

      await expectTabInView(clone);
      await restore();
      assert.deepEqual(await openTabs(), [startup, clone], "no tab opened");
      assert.deepEqual(await browser.getWindowHandles(), windowsBefore, "no window opened");
      await expectTitle("clone – gikli");
    });

    it("moves between the tabs with Ctrl+Tab and Ctrl+Shift+Tab, around the ends, and to a place with Ctrl+1 to Ctrl+9", async () => {
      await chooseTab(clone);

      await browser.keys([Key.Ctrl, Key.Tab]);
      await expectTabInView(startup);
      await browser.keys([Key.Ctrl, Key.Shift, Key.Tab]);
      await expectTabInView(clone);
      await browser.keys([Key.Ctrl, Key.Tab]);
      await expectTabInView(startup);

      await browser.keys([Key.Ctrl, "2"]);
      await expectTabInView(clone);
      await browser.keys([Key.Ctrl, "1"]);
      await expectTabInView(startup);
      await browser.keys([Key.Ctrl, "9"]);
      await expectTabInView(clone);
      await browser.keys([Key.Ctrl, "3"]);
      await browser.pause(500);
      await expectTabInView(clone);
      assert.deepEqual(await openTabs(), [startup, clone], "no tab opened or closed");
    });

    it("shows Settings and the Operation Log over the Project's views, naming no Project, and goes back where the user was", async () => {
      const mainItems = ["nav-changes", "open-log", "open-stashes"];
      const marked = () => Promise.all(mainItems.map(async (item) => (await $(`[data-testid="${item}"]`).getAttribute("aria-current")) === "page"));
      await chooseTab(clone);
      await $('[data-testid="open-log"]').click();
      await $('[data-testid="log"]').waitForDisplayed({ timeout: 30000 });

      await $('[data-testid="toggle-settings"]').click();
      await $('[data-testid="settings"]').waitForDisplayed({ timeout: 30000 });
      await expectTitle("Settings – gikli");
      assert.equal(await $('[data-testid="project-tabs"]').isDisplayed(), false, "the strip of tabs gives way to Settings");
      assert.equal(await $('[data-testid="status-area"]').isDisplayed(), false, "the tab's Status area gives way too");
      assert.equal(await $('[data-testid="nav-changes"]').isDisplayed(), true, "the views of the Project stay a click away");
      assert.deepEqual(await marked(), [false, false, false], "no view of the Project is in view");

      // No tab is in view, so the shortcuts of the tabs do nothing.
      await browser.keys([Key.Ctrl, Key.Tab]);
      await browser.keys([Key.Ctrl, "1"]);
      await browser.keys([Key.Ctrl, "w"]);
      await browser.pause(500);
      assert.equal(await $('[data-testid="settings"]').isDisplayed(), true, "Settings stay");
      assert.deepEqual(await openTabs(), [startup, clone], "no tab closed");

      await browser.keys([Key.Escape]);
      await $('[data-testid="log"]').waitForDisplayed({ timeout: 30000 });
      await expectTabInView(clone);
      await expectTitle("clone – gikli");
      assert.equal(await $('[data-testid="status-area"]').isDisplayed(), true, "the tab's Status area is back");

      await $('[data-testid="toggle-operation-log"]').click();
      await $('[data-testid="operation-log"]').waitForDisplayed({ timeout: 30000 });
      await expectTitle("Operation Log – gikli");
      assert.equal(await $('[data-testid="project-tabs"]').isDisplayed(), false, "the strip of tabs gives way to the Operation Log");
      await $('[data-testid="operation-log-close"]').click();
      await $('[data-testid="log"]').waitForDisplayed({ timeout: 30000 });
      assert.equal(await $('[data-testid="project-tabs"]').isDisplayed(), true, "the strip of tabs is back");

      await $('[data-testid="toggle-settings"]').click();
      await $('[data-testid="settings"]').waitForDisplayed({ timeout: 30000 });
      await $('[data-testid="nav-changes"]').click();
      await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
      await expectTabInView(clone);
      await expectTitle("clone – gikli");
      assert.deepEqual(await marked(), [true, false, false]);
    });

    it("narrows the Operation Log to the Project of a tab, and keeps the choice while the window runs", async () => {
      const inside = (folder, project) => folder === project || folder.startsWith(project + path.sep);
      // The text, not what is visible (the entries scrolled out of the log's card have none to an engine's WebDriver), read in one
      // call: the log holds up to 1000 entries by now.
      const folders = () =>
        browser.execute(() => [...document.querySelectorAll('[data-testid="log-entry"] .log-folder')].map((shown) => shown.textContent));
      const filter = $('[data-testid="operation-log-filter"]');
      const choose = (value) => chooseInSelect("operation-log-filter", value);
      await chooseTab(clone);
      await $('[data-testid="toggle-operation-log"]').click();
      await $('[data-testid="operation-log"]').waitForDisplayed({ timeout: 30000 });

      // All Projects first, then each Project open in a tab, in the order of the tabs, by its folder name.
      const offered = await offeredIn("operation-log-filter");
      assert.deepEqual(offered, [["", "All Projects"], [startup, path.basename(startup)], [clone, "clone"]]);
      assert.equal(await filter.getAttribute("aria-label"), "Filter by Project", "it has no visible label, so its accessible name says what it filters by");
      assert.equal(await $('[data-testid="clear-operation-log"]').getAttribute("aria-label"), "Clear");
      assert.ok((await folders()).some((folder) => !inside(folder, clone)), "the log holds the commands of the other Project too");

      await choose(clone);
      await browser.waitUntil(async () => (await folders()).every((folder) => inside(folder, clone)), { timeout: 30000, timeoutMsg: "the log still shows commands of another Project" });
      assert.ok((await folders()).length > 0, "the Project has commands to show");
      assert.equal(await $('[data-testid="clear-operation-log"]').getAttribute("aria-label"), "Clear All", "Clear empties the whole log while a Project is chosen");
      assert.equal(await $('[data-testid="clear-operation-log"]').getAttribute("title"), "Clear All", "and its tooltip says so, as it shows no word");
      assert.match(await $('[data-testid="operation-log-filter-field"]').getAttribute("class"), /\bfiltering\b/, "the select reads as narrowing the log");

      // The keyboard alone: Enter opens the list on the option chosen, the arrow keys, Home and End move in it, Enter chooses, and
      // Escape closes it with nothing changed and goes no further, so the Operation Log stays.
      await browser.execute(() => document.querySelector('[data-testid="operation-log-filter"]').focus());
      const inFocus = () =>
        browser.execute(() => {
          const control = document.querySelector('[data-testid="operation-log-filter"]');
          return document.getElementById(control.getAttribute("aria-activedescendant"))?.dataset.value ?? null;
        });
      await browser.keys(["Enter"]);
      await $('[data-testid="select-list"]').waitForDisplayed({ timeout: 30000 });
      assert.equal(await inFocus(), clone);
      await browser.keys(["Home"]);
      assert.equal(await inFocus(), "");
      await browser.keys([Key.Escape]);
      await expectSelectClosed();
      assert.equal(await filter.getValue(), clone);
      assert.equal(await $('[data-testid="operation-log"]').isDisplayed(), true, "Escape closed the list alone");
      assert.equal(await browser.execute(() => document.activeElement?.dataset.testid), "operation-log-filter");
      await browser.keys(["ArrowDown"]);
      await $('[data-testid="select-list"]').waitForDisplayed({ timeout: 30000 });
      // The pointer back over the control, long enough for its tooltip to show: it would cover the list it opened.
      await filter.moveTo();
      await browser.pause(1000);
      assert.equal(await browser.execute(() => document.getElementById("tooltip")?.checkVisibility() ?? false), false, "no tooltip over the open list");
      await browser.keys(["ArrowUp", "Enter"]);
      await expectSelectClosed();
      assert.equal(await filter.getValue(), startup);
      await browser.keys([" "]);
      await $('[data-testid="select-list"]').waitForDisplayed({ timeout: 30000 });
      await browser.keys(["End", " "]);
      await expectSelectClosed();
      assert.equal(await filter.getValue(), clone);

      // The choice survives leaving the Operation Log and coming back.
      await $('[data-testid="operation-log-close"]').click();
      await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
      await $('[data-testid="toggle-operation-log"]').click();
      await $('[data-testid="operation-log"]').waitForDisplayed({ timeout: 30000 });
      assert.equal(await filter.getValue(), clone);

      await choose("");
      await browser.waitUntil(async () => (await folders()).some((folder) => !inside(folder, clone)), { timeout: 30000, timeoutMsg: "All Projects did not show every command again" });
      assert.equal(await $('[data-testid="clear-operation-log"]').getAttribute("aria-label"), "Clear");

      await choose(clone);
      await $('[data-testid="operation-log-close"]').click();
      await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
    });

    it("closes a tab with its ×, and the tab beside it comes into view", async () => {
      await closeTab(clone);

      await expectTabInView(startup);
      assert.deepEqual(await openTabs(), [startup]);
      await expectRepositoryRoot(startup);

      // The Project the Operation Log was narrowed to is gone: the choice goes back to All Projects.
      await $('[data-testid="toggle-operation-log"]').click();
      await $('[data-testid="operation-log"]').waitForDisplayed({ timeout: 30000 });
      assert.equal(await $('[data-testid="operation-log-filter"]').getValue(), "");
      assert.equal((await offeredIn("operation-log-filter")).length, 2, "All Projects and the Project still open");
      await $('[data-testid="operation-log-close"]').click();
      await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
    });
  });

  // The cases build on each other: the first opens the tab the others use, and the last closes it.
  describe("with gikli launched again on its config folder", () => {
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    const name = "handed over";
    const handedOver = path.join(process.env.GIKLI_E2E_SANDBOX, name);

    before(() => {
      fs.mkdirSync(handedOver);
      runGit(handedOver, sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX), "init", "--quiet");
    });

    it("opens the folder of a later launch, relative to where it ran, in a new tab of the same window, and the launch exits", async () => {
      await chooseTab(startup);
      const windowsBefore = await browser.getWindowHandles();

      assert.equal(await launchAgain([name], process.env.GIKLI_E2E_SANDBOX), 0);

      await expectTabInView(handedOver);
      assert.deepEqual(await openTabs(), [startup, handedOver], "the startup Project keeps the first tab");
      assert.deepEqual(await browser.getWindowHandles(), windowsBefore, "no window opened");
      await expectRepositoryRoot(handedOver);
    });

    it("brings forward the tab of a folder already open that a later launch gives, and opens no other", async () => {
      await chooseTab(startup);

      assert.equal(await launchAgain([handedOver]), 0);

      await expectTabInView(handedOver);
      assert.deepEqual(await openTabs(), [startup, handedOver], "no tab opened");
    });

    it("opens nothing and changes no tab on a later launch with no folder", async () => {
      await chooseTab(startup);

      assert.equal(await launchAgain([]), 0);

      // The launch has exited once the running gikli took it, so nothing it hands over is still to come.
      await browser.pause(500);
      await expectTabInView(startup);
      assert.deepEqual(await openTabs(), [startup, handedOver], "no tab opened or closed");
      await closeTab(handedOver);
    });
  });

  // The cases build on each other: the first adds one of the Repositories found, the second the other, and the last closes the tab.
  describe("in a Project of several Repositories", () => {
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    const workspace = path.join(process.env.GIKLI_E2E_SANDBOX, "workspace");
    const alpha = path.join(workspace, "alpha");
    const beta = path.join(workspace, "beta");

    before(() => {
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      // Two Repositories in a folder that is not one: each with a commit, beta on a branch of its own and with a new file.
      for (const [repository, branch, subject] of [
        [alpha, "main", "Alpha commit"],
        [beta, "develop", "Beta commit"],
      ]) {
        fs.mkdirSync(repository, { recursive: true });
        runGit(repository, gitconfig, "init", "--quiet");
        runGit(repository, gitconfig, "symbolic-ref", "HEAD", `refs/heads/${branch}`);
        fs.writeFileSync(path.join(repository, "README.md"), `${subject}\n`);
        runGit(repository, gitconfig, "add", "--all");
        commitStaged(repository, gitconfig, subject);
      }
      fs.writeFileSync(path.join(beta, "beta file.txt"), "beta\n");
    });

    it("offers the Repositories found in the Project's folder in the Repository selector, with their count, and adds one", async () => {
      const restore = await addProjectFromMenu("open-folder", workspace);
      await expectTabInView(workspace);
      await restore();

      const count = await displayed('[data-testid="repository-selector-count"]');
      assert.equal(await count.getText(), "2", "the selector counts the Repositories found");
      await addFromRepositorySelector(alpha);

      await untilDisplayedText('[data-testid="repository-root"]', (text) => text.includes(alpha), "the added Repository is not in view");
      await untilDisplayedText('[data-testid="repository-selector-count"]', (text) => text === "1", "the count did not go down");
      await untilDisplayedText('[data-testid="status-branch"]', (text) => text === "main", "the Status area does not show alpha");
      assert.equal(
        (await $$('[data-testid="notification"][data-kind="unregisteredRepository"]')).length,
        0,
        "the Repositories found are not notifications",
      );
    });

    it("shows one Repository at a time, chosen in the selector, and every view follows the choice", async () => {
      await addFromRepositorySelector(beta);

      await untilDisplayedText('[data-testid="repository-root"]', (text) => text.includes(beta), "the added Repository is not in view");
      await displayed(`[data-testid="change"][data-path="beta file.txt"]`);
      await untilDisplayedText('[data-testid="status-branch"]', (text) => text === "develop", "the Status area does not show beta");
      assert.equal(await displayedCount('[data-testid="repository-root"]'), 1, "Changes shows one Repository");
      assert.equal(await displayedCount('[data-testid="current-branch"]'), 1, "the Status area shows one Repository");
      assert.equal(await displayedCount('[data-testid="repository-selector-count"]'), 0, "nothing found is left to count");

      await $('[data-testid="open-log"]').click();
      await untilLogShows("Beta commit", "the Log does not show beta");
      await chooseInRepositorySelector(`[data-testid="repository-option"][data-root="${cssPath(alpha)}"]`);

      await untilLogShows("Alpha commit", "the Log did not follow the choice");
      await untilDisplayedText('[data-testid="status-branch"]', (text) => text === "main", "the Status area did not follow the choice");
      await showChanges();
      await untilDisplayedText('[data-testid="repository-root"]', (text) => text.includes(alpha), "Changes did not follow the choice");
      // Read from the page: WebKitWebDriver gives the button's text as empty.
      assert.equal(
        await browser.execute(
          () =>
            [...document.querySelectorAll('[data-testid="repository-selector-button"]')]
              .find((shown) => shown.checkVisibility())
              ?.querySelector(".repository-selector-name")?.textContent ?? null,
        ),
        "alpha",
        "the selector names the Repository in view",
      );
    });

    it("marks in the Repository selector what happens in the Repositories out of view, also while its list is open", async () => {
      // alpha is in view, and beta has a file git does not track yet: the button marks it, and the row of beta says so in words.
      const marks = await untilRepositorySelectorMarks((found) => found.summary === "changes", "the button does not mark beta's changes");
      assert.match(marks.label, /Out of view: Uncommitted changes\./, "the button says it in words");
      assert.equal(marks.rows[beta].marker, "changes");
      assert.match(marks.rows[beta].title, /Uncommitted changes/);
      assert.equal(marks.rows[alpha].marker, null, "alpha has nothing to mark");

      // With beta in view the button leaves out what it has itself, and the row of beta keeps its marker.
      await chooseInRepositorySelector(`[data-testid="repository-option"][data-root="${cssPath(beta)}"]`);
      await untilDisplayedText('[data-testid="repository-root"]', (text) => text.includes(beta), "beta did not come into view");
      const inView = await untilRepositorySelectorMarks((found) => found.summary === null, "the button marks the Repository in view");
      assert.doesNotMatch(inView.label, /Out of view/);
      assert.equal(inView.rows[beta].marker, "changes");

      // A change in alpha while the list is open shows in the list and on the button, with no reopening.
      await (await displayed('[data-testid="repository-selector-button"]')).click();
      const menu = await displayed('[data-testid="repository-selector-menu"]');
      fs.writeFileSync(path.join(alpha, "alpha file.txt"), "alpha\n");
      const updated = await untilRepositorySelectorMarks(
        (found) => found.summary === "changes" && found.rows[alpha].marker === "changes",
        "the open list did not follow alpha's new file",
      );
      assert.match(updated.rows[alpha].title, /Uncommitted changes/);
      assert.equal(await menu.isDisplayed(), true, "the list stayed open");
      await browser.keys("Escape");

      fs.rmSync(path.join(alpha, "alpha file.txt"));
      await chooseInRepositorySelector(`[data-testid="repository-option"][data-root="${cssPath(alpha)}"]`);
      await untilDisplayedText('[data-testid="repository-root"]', (text) => text.includes(alpha), "alpha did not come back into view");
    });

    it("takes back each choice of the Repository selector with its list open, and keeps the message typed in a Repository taken out", async () => {
      const menu = '[data-testid="repository-selector-menu"]';
      const button = (group, root, action) => `${menu} [data-testid="${group}"] [data-root="${cssPath(root)}"] [data-testid="${action}"]`;
      const FOUND = "unregistered-repositories";
      /** The button of the list that has the focus: what it does, and on which Repository. */
      const focused = () =>
        browser.execute(() => [document.activeElement?.dataset.testid ?? null, document.activeElement?.closest("li[data-root]")?.dataset.root ?? null]);
      const messageShown = async () => (await displayed('[data-testid="commit-message"]')).getValue();
      await (await displayed('[data-testid="commit-message"]')).setValue("Half a message");

      // Out of the Project: the other one comes into view, and the focus goes to the row now in its place.
      await chooseInRepositorySelector(`[data-testid="repositories"] [data-root="${cssPath(alpha)}"] [data-testid="take-out-repository"]`);
      await displayed(button(FOUND, alpha, "add-repository"));
      await untilDisplayedText('[data-testid="repository-root"]', (text) => text.includes(beta), "the Repository left did not come into view");
      assert.deepEqual(await focused(), ["take-out-repository", beta]);

      // Ignored, and offered again.
      await (await displayed(button(FOUND, alpha, "ignore-repository"))).click();
      await (await displayed(button("ignored-repositories", alpha, "stop-ignoring-repository"))).click();

      // Back in the Project and in view, with what was being typed in it.
      await (await displayed(button(FOUND, alpha, "add-repository"))).click();
      await displayed(button("repositories", alpha, "take-out-repository"));
      await untilDisplayedText('[data-testid="repository-root"]', (text) => text.includes(alpha), "the Repository added back is not in view");
      assert.equal(await displayedCount(menu), 1, "the list stayed open all along");
      assert.equal(await messageShown(), "Half a message");
      await browser.keys("Escape");
      // WebKitWebDriver refuses to set an empty value.
      await (await displayed('[data-testid="commit-message"]')).clearValue();

      // It is followed again: a file changed outside gikli shows.
      fs.writeFileSync(path.join(alpha, "after.txt"), "after\n");
      await displayed(`[data-testid="change"][data-path="after.txt"]`);
      fs.rmSync(path.join(alpha, "after.txt"));
      await untilRepositorySelectorMarks((found) => found.rows[alpha].marker === null, "alpha did not go back to having nothing to mark");
    });

    it("keeps the list open over the Log and the Stashes as a Repository comes into view", async () => {
      const menu = '[data-testid="repository-selector-menu"]';
      for (const view of ["open-log", "open-stashes"]) {
        await $(`[data-testid="${view}"]`).click();
        await chooseInRepositorySelector(`[data-testid="repositories"] [data-root="${cssPath(alpha)}"] [data-testid="take-out-repository"]`);
        await (await displayed(`${menu} [data-testid="found-repository"][data-root="${cssPath(alpha)}"] [data-testid="add-repository"]`)).click();
        await displayed(`${menu} [data-testid="repository-option"][data-root="${cssPath(alpha)}"][aria-current="true"]`);
        await browser.pause(500);
        assert.equal(await displayedCount(menu), 1, `the list stayed open over ${view}`);
        await browser.keys("Escape");
      }
      await showChanges();
    });

    it("goes from Repository to Repository in the list of the selector with Up and Down, and along the buttons of one with Left and Right", async () => {
      const focused = () =>
        browser.execute(() => [document.activeElement?.dataset.testid ?? null, document.activeElement?.closest("li[data-root]")?.dataset.root ?? null]);
      await (await displayed('[data-testid="repository-selector-button"]')).click();
      assert.deepEqual(await focused(), ["repository-option", alpha], "the list opens on the Repository in view");
      for (const [key, button, root] of [
        [Key.ArrowDown, "repository-option", beta],
        [Key.ArrowRight, "take-out-repository", beta],
        [Key.ArrowUp, "take-out-repository", alpha],
        [Key.ArrowLeft, "repository-option", alpha],
      ]) {
        await browser.keys([key]);
        assert.deepEqual(await focused(), [button, root]);
      }
      await browser.keys([Key.Escape]);
    });

    it("makes every choice of the Repository selector, also those chosen before the first is made, and the Log stays in view", async () => {
      const menu = '[data-testid="repository-selector-menu"]';
      /** Presses `action` on each of the Repositories at `roots`, in order, in one go. */
      const pressEach = (action, roots) =>
        browser.execute(
          (selector, wanted) => {
            const list = [...document.querySelectorAll(selector.menu)].find((shown) => shown.checkVisibility());
            for (const root of wanted) {
              [...list.querySelectorAll("li[data-root]")].find((row) => row.dataset.root === root).querySelector(`[data-testid="${selector.action}"]`).click();
            }
          },
          { menu, action },
          roots,
        );
      await $('[data-testid="open-log"]').click();
      await (await displayed('[data-testid="repository-selector-button"]')).click();
      await displayed(menu);
      await pressEach("take-out-repository", [alpha, beta]);
      await browser.waitUntil(async () => (await displayedCount(`${menu} [data-testid="found-repository"]`)) === 2, {
        timeout: 30000,
        timeoutMsg: "both Repositories were not taken out",
      });
      // With none left the Log stays in view and says so, and opens again on the one added.
      await displayed('.no-repository-view [data-testid="no-repository"]');
      await pressEach("add-repository", [beta, alpha]);
      await browser.waitUntil(async () => (await displayedCount(`${menu} [data-testid="repository-option"]`)) === 2, {
        timeout: 30000,
        timeoutMsg: "both Repositories were not added back",
      });
      await displayed(`${menu} [data-testid="repository-option"][data-root="${cssPath(alpha)}"][aria-current="true"]`);
      await displayed('[data-testid="log"]');
      await browser.keys("Escape");
      await showChanges();
    });

    it("names the Repository in a notification by its path in the Project, as the Project holds two", async () => {
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const gone = "smoke/gone";
      runGit(beta, gitconfig, "branch", gone);
      // A branch the core takes away, as when another window of gikli does: the notification is about beta, not about the Project.
      await browser.execute(
        (project, repository, names) => window.__TAURI_INTERNALS__.invoke("delete_branches", { project, repository: { root: repository }, names }),
        workspace,
        beta,
        [gone],
      );

      const notification = $('[data-testid="notification"][data-kind="branchesDeleted"]');
      await notification.waitForDisplayed({ timeout: 30000 });
      assert.equal(await notificationMessage(notification), `Deleted ${gone} in beta.`);

      // A branch that took the name back makes Restore fail. Why goes when another Repository comes into view, as the error of the
      // selector does: over the view of that one it would read as its own.
      runGit(beta, gitconfig, "branch", gone);
      await notification.$('[data-testid="notification-action"][data-action="restoreBranches"]').click();
      const why = '[data-testid="action-messages"][data-tone="error"]';
      await untilDisplayedText(why, (text) => text.includes(gone), "nothing says why Restore failed");
      await chooseInRepositorySelector(`[data-testid="repository-option"][data-root="${cssPath(beta)}"]`);
      await $(why).waitForExist({ timeout: 30000, reverse: true });
      runGit(beta, gitconfig, "branch", "--delete", "--force", gone);

      await notification.$('[data-testid="dismiss-notification"]').click();
      await notification.waitForExist({ timeout: 30000, reverse: true });
    });

    it("keeps why a checkout failed in one Repository when one fails in another", async () => {
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const target = "smoke/locked";
      const why = '[data-testid="action-messages"][data-tone="error"]';
      const lockOf = (repository) => path.join(repository, ".git", "index.lock");
      const bringIntoView = async (repository) => {
        await chooseInRepositorySelector(`[data-testid="repository-option"][data-root="${cssPath(repository)}"]`);
        await untilDisplayedText('[data-testid="repository-root"]', (text) => text.includes(repository), `${repository} did not come into view`);
      };
      // The failure of a Repository shows while that one is in view, and names its lock.
      const untilSaid = (repository, timeoutMsg) => untilDisplayedText(why, (text) => text.includes(lockOf(repository)), timeoutMsg);
      const checkOut = async (repository) => {
        await bringIntoView(repository);
        // The Status area holds what each Repository is on, and shows the one in view alone.
        await (await displayed('[data-testid="status-branch"]')).click();
        const branch = $(`[data-testid="branch-group-local"] [data-testid="branch"][data-name="${target}"]`);
        await branch.waitForDisplayed({ timeout: 30000 });
        await branch.click();
        await $('[data-testid="branch-selector"]').waitForDisplayed({ timeout: 30000, reverse: true });
      };
      for (const repository of [alpha, beta]) {
        runGit(repository, gitconfig, "branch", target);
        fs.writeFileSync(lockOf(repository), "");
      }
      try {
        await checkOut(alpha);
        await untilSaid(alpha, "nothing says why the checkout in alpha failed");
        await checkOut(beta);
        await untilSaid(beta, "nothing says why the checkout in beta failed");
        await bringIntoView(alpha);
        await untilSaid(alpha, "the failure in beta took the place of the one in alpha");
      } finally {
        for (const repository of [alpha, beta]) {
          fs.rmSync(lockOf(repository), { force: true });
          runGit(repository, gitconfig, "branch", "--delete", "--force", target);
        }
      }
    });

    it("keeps the Repository selector in the Project tab in view, a stop of its own there, which changing tab takes along", async () => {
      // A second Project with a selector: a folder that is no Repository, with one found in it.
      const other = path.join(process.env.GIKLI_E2E_SANDBOX, "second workspace");
      const gamma = path.join(other, "gamma");
      fs.mkdirSync(gamma, { recursive: true });
      runGit(gamma, sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX), "init", "--quiet");

      /** The selectors on screen: the folder of the Project tab each is in, and the Repository it names. */
      const shownSelectors = () =>
        browser.execute(() =>
          [...document.querySelectorAll('[data-testid="repository-selector"]')]
            .filter((selector) => selector.checkVisibility())
            .map((selector) => [
              selector.closest('[data-testid="project-tab"]')?.dataset.folder ?? null,
              selector.querySelector(".repository-selector-name").textContent,
            ]),
        );
      const untilSelectorIn = async (folder, name) => {
        await browser.waitUntil(async () => isDeepStrictEqual(await shownSelectors(), [[folder, name]]), {
          timeout: 30000,
          timeoutMsg: `the one selector on screen is not in the tab of ${folder}, naming ${name}`,
        });
      };

      await untilSelectorIn(workspace, "alpha");
      const restore = await addProjectFromMenu("open-folder", other);
      await expectTabInView(other);
      await restore();
      await untilSelectorIn(other, "No Repository");
      await chooseTab(workspace);
      await untilSelectorIn(workspace, "alpha");

      // Tab goes from the tab to its selector, which opens with Enter and is no part of the name of the tab.
      const focused = () => browser.execute(() => document.activeElement?.dataset.testid ?? null);
      await browser.execute((strip) => strip.querySelector('[data-testid="project-tab-choose"]').focus(), await projectTab(workspace));
      await browser.keys([Key.Tab]);
      assert.equal(await focused(), "repository-selector-button");
      assert.equal(await projectTab(workspace).$('[data-testid="project-tab-choose"]').getAttribute("aria-label"), path.basename(workspace));
      await browser.keys([Key.Enter]);
      await displayed('[data-testid="repository-selector-menu"]');
      await browser.keys("Escape");
      assert.equal(await focused(), "repository-selector-button", "Escape gives the focus back to the selector");

      // Neither Delete nor the middle button on the selector closes the tab, as they do on the tab.
      await browser.keys([Key.Delete]);
      await browser.execute(() =>
        document.activeElement.dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true, cancelable: true })),
      );
      await browser.pause(500);
      assert.deepEqual(await openTabs(), [startup, workspace, other]);

      // In a narrow window the row is full, and the tab in view still shows whole, clear of the fade, with what it holds: its
      // name, the name of the Repository and the close button.
      const untilTabInViewWhole = (when) =>
        browser.waitUntil(
          () =>
            browser.execute(() => {
              const row = document.querySelector('[data-testid="project-tabs"]');
              const tab = row.querySelector('[data-testid="project-tab-choose"][aria-selected="true"]').closest('[data-testid="project-tab"]');
              const fade = (edge) => (row.dataset.fade?.includes(edge) ? 24 : 0);
              const { left, right } = row.getBoundingClientRect();
              const inTab = tab.getBoundingClientRect();
              const inside = ["repository-selector-button", "project-tab-close"].every((testId) => {
                const part = tab.querySelector(`[data-testid="${testId}"]`).getBoundingClientRect();
                return part.width > 0 && part.left >= inTab.left - 1 && part.right <= inTab.right + 1;
              });
              const named = tab.querySelector(".repository-selector-name").getBoundingClientRect().width > 16;
              return inside && named && inTab.left >= left + fade("start") - 1 && inTab.right <= right - fade("end") + 1;
            }),
          { timeout: 10000, timeoutMsg: `the tab in view does not show whole ${when}` },
        );
      const size = await browser.getWindowSize();
      const fillers = [];
      const openFiller = async (folder) => {
        const restoreRecent = await addProjectFromMenu("open-folder", folder);
        await expectTabInView(folder);
        await restoreRecent();
        fillers.push(folder);
      };
      try {
        // As many tabs as it takes to fill the row of a window of the least width, with a tab with a selector in view: it is the widest.
        const rowOverflows = () =>
          browser.execute(() => {
            const row = document.querySelector('[data-testid="project-tabs"]');
            return row.scrollWidth > row.clientWidth;
          });
        await browser.setWindowSize(LEAST_WINDOW_WIDTH, size.height);
        await chooseTab(other);
        await untilSelectorIn(other, "No Repository");
        for (const folder of fillerProjects(8)) {
          if (await rowOverflows()) {
            break;
          }
          await openFiller(folder);
          await chooseTab(other);
          await untilSelectorIn(other, "No Repository");
        }

        // The window narrows with that tab in view, to where the row only just no longer holds every tab: the button of the tabs
        // hidden then comes and takes its room from the row. The width is found from what the least window leaves the row.
        await displayed('[data-testid="tab-overflow"]');
        const { needed, room } = await browser.execute(() => {
          const row = document.querySelector('[data-testid="project-tabs"]');
          return { needed: row.scrollWidth, room: row.clientWidth + document.querySelector('[data-testid="tab-overflow"]').offsetWidth };
        });
        await browser.setWindowSize(size.width, size.height);
        await $('[data-testid="tab-overflow"]').waitForDisplayed({ reverse: true });
        await browser.setWindowSize(Math.max(LEAST_WINDOW_WIDTH, LEAST_WINDOW_WIDTH + needed - room - 12), size.height);
        await displayed('[data-testid="tab-overflow"]');
        await untilTabInViewWhole("once the window narrows");

        // At the least width the row hides some tabs, so one is chosen as a user would, from the menu of the hidden tabs, once the
        // window has its width and the row has followed.
        await browser.setWindowSize(LEAST_WINDOW_WIDTH, size.height);
        await browser.waitUntil(() => browser.execute((least) => window.innerWidth <= least, LEAST_WINDOW_WIDTH), {
          timeout: 10000,
          timeoutMsg: "the window did not narrow",
        });
        await untilTabInViewWhole("at the least width");
        await $('[data-testid="tab-overflow"]').click();
        await $(`[data-testid="tab-overflow-menu"] [data-testid="tab-overflow-item"][data-folder="${cssPath(workspace)}"]`).click();
        await expectTabInView(workspace);
        await untilSelectorIn(workspace, "alpha");
        await untilTabInViewWhole("chosen in the narrow window");

        // One tab more, so that the row has somewhere to scroll with the narrower tab in view.
        await openFiller(fillerProject(fillers.length + 1));
        await chooseTab(workspace);
        await untilSelectorIn(workspace, "alpha");
        await untilTabInViewWhole("chosen with one tab more");

        // The open list goes where its button goes as the row scrolls.
        const button = await projectTab(workspace).$('[data-testid="repository-selector-button"]');
        await button.click();
        // The list of this button: each Project has its own.
        const menuLeft = () =>
          browser.execute((opener) => document.getElementById(opener.getAttribute("aria-controls")).getBoundingClientRect().left, button);
        await browser.waitUntil(async () => (await menuLeft()) > 0, { timeout: 10000, timeoutMsg: "the list did not open" });
        const before = await menuLeft();
        await browser.execute(() => {
          const row = document.querySelector('[data-testid="project-tabs"]');
          row.scrollLeft = row.scrollLeft > (row.scrollWidth - row.clientWidth) / 2 ? 0 : row.scrollWidth;
        });
        await browser.waitUntil(async () => Math.abs((await menuLeft()) - before) > 20, {
          timeout: 10000,
          timeoutMsg: "the open list stayed where it was as the row scrolled",
        });
        await browser.keys("Escape");
      } finally {
        await browser.setWindowSize(size.width, size.height);
      }
      for (const folder of fillers) {
        await closeTab(folder);
      }
      await closeTab(other);
    });

    it("shows no selector for a Project of one Repository with nothing found", async () => {
      await closeTab(workspace);
      await expectTabInView(startup);

      await expectRepositoryRoot(startup);
      assert.equal(await displayedCount('[data-testid="repository-selector"]'), 0);
    });
  });

  // The cases build on each other: the first opens the tabs the others use, and the last closes them.
  describe("with two Projects whose folders have the same name", () => {
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    const sandbox = process.env.GIKLI_E2E_SANDBOX;
    const folderName = path.basename(startup);
    const fork = path.join(sandbox, "fork", folderName);
    const solo = path.join(sandbox, "solo", "only one of its name");
    /** What the startup Project's tab shows once another open tab's folder has its name too: the parent folder, then the name. */
    const startupName = `${path.basename(path.dirname(startup))}${path.sep}${folderName}`;
    const forkName = `fork${path.sep}${folderName}`;

    /** The name the tab of the Project at `folder` shows. Read from the page: WebKitWebDriver gives the text of some elements as empty. */
    const tabName = (folder) =>
      browser.execute(
        (shown) =>
          document.querySelector(`[data-testid="project-tab"][data-folder="${CSS.escape(shown)}"] [data-testid="project-tab-name"]`)?.textContent ?? null,
        folder,
      );

    /** Waits until the tab of the Project at `folder` shows `name`. */
    const untilTabName = (folder, name) =>
      browser.waitUntil(async () => (await tabName(folder)) === name, {
        timeout: 30000,
        timeoutMsg: `the tab of ${folder} does not show ${name}`,
      });

    before(() => {
      const gitconfig = sandboxGitconfig(sandbox);
      for (const folder of [fork, solo]) {
        fs.mkdirSync(folder, { recursive: true });
        runGit(folder, gitconfig, "init", "--quiet");
      }
    });

    it("shows the parent folder in the tabs of both, and in the window title while one is in view, and the folder name alone in the others", async () => {
      await expectTabInView(startup);
      assert.equal(await tabName(startup), folderName, "a folder name no other tab shares is shown alone");

      const restoreFork = await addProjectFromMenu("open-folder", fork);
      await expectTabInView(fork);
      await restoreFork();
      const restoreSolo = await addProjectFromMenu("open-folder", solo);
      await expectTabInView(solo);
      await restoreSolo();

      await untilTabName(startup, startupName);
      await untilTabName(fork, forkName);
      assert.equal(await tabName(solo), path.basename(solo), "the tab whose folder name is its own shows it alone");
      await expectTitle(`${path.basename(solo)} – gikli`);
      await chooseTab(fork);
      await expectTitle(`${forkName} – gikli`);
      await chooseTab(startup);
      await expectTitle(`${startupName} – gikli`);
    });

    // At a scale of 150 % an odd CSS pixel is a pixel and a half, which puts the edge of the tab's fill between two rows and softens
    // it (#423). Even ones are whole at 100 %, 150 % and 200 %. This checks the geometry that guarantees it, not the rendering.
    it("puts the top and bottom edge of the tab in view on even pixels, so they stay sharp on a display scaled to 150 %", async () => {
      await expectTabInView(startup);
      const { top, bottom } = await browser.execute(() => {
        const tab = document.querySelector('[data-testid="project-tab-choose"][aria-selected="true"]').closest('[data-testid="project-tab"]');
        const { top, bottom } = tab.getBoundingClientRect();
        return { top, bottom };
      });
      assert.equal(top % 2, 0, `the tab starts at y = ${top}`);
      assert.equal(bottom % 2, 0, `the tab ends at y = ${bottom}`);
    });

    it("keeps the whole path in the tooltip and names the tab in its close button", async () => {
      const choose = projectTab(fork).$('[data-testid="project-tab-choose"]');
      assert.ok((await choose.getAttribute("title")).includes(fork), "the tooltip holds the whole path");
      assert.equal(await projectTab(fork).$('[data-testid="project-tab-close"]').getAttribute("aria-label"), `Close ${forkName}`);
      assert.equal(await projectTab(startup).$('[data-testid="project-tab-close"]').getAttribute("aria-label"), `Close ${startupName}`);
    });

    it("names the other tab by its folder name alone again once one of them closes", async () => {
      // The tab with a folder name of its own closes first: the two that share one keep their names.
      await closeTab(solo);
      assert.equal(await tabName(startup), startupName);
      assert.equal(await tabName(fork), forkName);

      await closeTab(fork);

      await untilTabName(startup, folderName);
      await expectTabInView(startup);
      await expectTitle(`${folderName} – gikli`);
      assert.equal(await projectTab(startup).$('[data-testid="project-tab-close"]').getAttribute("aria-label"), `Close ${folderName}`);
    });
  });

  // The cases build on each other: the first narrows the window and opens the tabs the others use, and the last closes them.
  describe("with more Project tabs than fit in the row", () => {
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    /** The Projects opened to fill the row: with the startup one, more tabs than a window of the least width holds. */
    let projects;
    /** How wide the window is while the cases run: its least width, where the fewest tabs fill the row. */
    /** The size of the window before the cases narrowed it. */
    let wideWindow;

    const overflowButton = () => $('[data-testid="tab-overflow"]');
    const overflowMenu = () => $('[data-testid="tab-overflow-menu"]');
    /** The row of the menu of the tab of the Project at `folder`. */
    const menuItem = (folder) => $(`[data-testid="tab-overflow-menu"] [data-testid="tab-overflow-item"][data-folder="${cssPath(folder)}"]`);

    /** Which tabs of the row are cut off or out of it, as the page lays them out, by the folder of their Project, and the row's fade. */
    const rowState = () =>
      browser.execute(() => {
        const row = document.querySelector('[data-testid="project-tabs"]');
        const start = row.getBoundingClientRect().left + row.clientLeft;
        const end = start + row.clientWidth;
        const hidden = [...document.querySelectorAll('[data-testid="project-tab"]')]
          .filter((tab) => {
            const { left, right } = tab.getBoundingClientRect();
            return left < start - 1 || right > end + 1;
          })
          .map((tab) => tab.dataset.folder);
        return { hidden, fade: row.dataset.fade ?? null };
      });

    /** The folder of the tab or the row of the menu that holds the focus, if one does. */
    const focusedFolder = () =>
      browser.execute(() => {
        const focused = document.activeElement;
        return focused?.closest('[data-testid="project-tab"]')?.dataset.folder ?? focused?.dataset.folder ?? null;
      });

    /** The folder of the Project of the tab in view. */
    const folderInView = () =>
      browser.execute(
        () => document.querySelector('[data-testid="project-tab-choose"][aria-selected="true"]')?.closest('[data-testid="project-tab"]')?.dataset.folder ?? null,
      );

    before(async () => {
      projects = fillerProjects(8);
      wideWindow = await browser.getWindowSize();
      await browser.setWindowSize(LEAST_WINDOW_WIDTH, wideWindow.height);
    });

    after(async () => {
      await browser.setWindowSize(wideWindow.width, wideWindow.height);
    });

    it("shows no button while every tab fits", async () => {
      await expectTabInView(startup);

      assert.equal(await overflowButton().isDisplayed(), false);
      assert.equal((await rowState()).fade, null, "the row fades nowhere");
    });

    it("shows a button before the + with how many tabs the row hides once they do not fit, and fades the row", async () => {
      for (const folder of projects) {
        const restore = await addProjectFromMenu("open-folder", folder);
        await expectTabInView(folder);
        await restore();
      }

      await overflowButton().waitForDisplayed({ timeout: 30000 });
      const { hidden } = await rowState();
      assert.ok(hidden.length > 0, "the row hides some tab");
      await browser.waitUntil(async () => (await overflowButton().$('[data-testid="tab-overflow-count"]').getText()) === String(hidden.length), {
        timeout: 30000,
        timeoutMsg: `the button does not say that the row hides ${hidden.length} tabs`,
      });
      assert.match(await overflowButton().getAttribute("aria-label"), new RegExp(`^${hidden.length} tabs? (is|are) hidden\\.`));
      assert.equal(await overflowButton().getAttribute("aria-haspopup"), "menu");
      assert.notEqual((await rowState()).fade, null, "the row fades where it cuts tabs off");
      const edges = await browser.execute(() => ({
        button: document.querySelector('[data-testid="tab-overflow"]').getBoundingClientRect().right,
        plus: document.querySelector('[data-testid="add-project"]').getBoundingClientRect().left,
      }));
      assert.ok(edges.button <= edges.plus, "the button is before the +");
    });

    it("opens a menu of every open Project in the order of the tabs, the tab in view checked, with the focus on its row", async () => {
      const last = projects.at(-1);

      await overflowButton().click();

      await overflowMenu().waitForDisplayed({ timeout: 30000 });
      assert.equal(await overflowButton().getAttribute("aria-expanded"), "true");
      const listed = await browser.execute(() => [...document.querySelectorAll('[data-testid="tab-overflow-item"]')].map((row) => row.dataset.folder));
      assert.deepEqual(listed, await openTabs(), "a row for each tab, in their order");
      assert.equal(await menuItem(last).getAttribute("aria-checked"), "true", "the tab in view is checked");
      assert.equal(await menuItem(startup).getAttribute("aria-checked"), "false");
      assert.equal(await focusedFolder(), last, "the focus is on the row of the tab in view");
    });

    it("moves the focus through the menu with the arrow keys, Home and End, and closes it with Escape, back on its button", async () => {
      const all = await openTabs();

      await browser.keys(["ArrowUp"]);
      assert.equal(await focusedFolder(), all.at(-2));
      await browser.keys(["Home"]);
      assert.equal(await focusedFolder(), all[0]);
      await browser.keys(["ArrowUp"]);
      assert.equal(await focusedFolder(), all.at(-1), "ArrowUp goes round from the first row");
      await browser.keys(["End"]);
      assert.equal(await focusedFolder(), all.at(-1));
      await browser.keys(["Escape"]);

      await overflowMenu().waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(await overflowButton().getAttribute("aria-expanded"), "false");
      assert.equal(await browser.execute(() => document.activeElement?.dataset.testid), "tab-overflow", "the focus is back on the button");
    });

    it("chooses a tab the row hides from the menu: it comes into view whole, the row scrolls to it, and it takes the focus", async () => {
      const [hidden] = (await rowState()).hidden;
      assert.ok(hidden !== undefined, "a tab is hidden");

      await overflowButton().click();
      await overflowMenu().waitForDisplayed({ timeout: 30000 });
      await menuItem(hidden).click();

      await overflowMenu().waitForDisplayed({ timeout: 30000, reverse: true });
      await expectTabInView(hidden);
      assert.equal((await rowState()).hidden.includes(hidden), false, "its tab lies wholly in the row");
      assert.equal(await focusedFolder(), hidden, "the focus is on its tab");
    });

    it("only scrolls the row to the tab in view when that is the one chosen, after the wheel turned it out of the row", async () => {
      const inView = await folderInView();
      await browser.execute(() => {
        const row = document.querySelector('[data-testid="project-tabs"]');
        row.scrollLeft = row.scrollLeft === 0 ? row.scrollWidth : 0;
      });
      await browser.waitUntil(async () => (await rowState()).hidden.includes(inView), {
        timeout: 30000,
        timeoutMsg: "the tab in view is still in the row",
      });

      await overflowButton().click();
      await overflowMenu().waitForDisplayed({ timeout: 30000 });
      await menuItem(inView).click();

      await browser.waitUntil(async () => !(await rowState()).hidden.includes(inView), { timeout: 30000, timeoutMsg: "the row did not scroll to the tab" });
      await expectTabInView(inView);
      assert.equal(await focusedFolder(), inView);
    });

    it("follows the tabs while open, and closes with the focus on the tab in view once they all fit again", async () => {
      await chooseTab(projects.at(-1));
      await overflowButton().click();
      await overflowMenu().waitForDisplayed({ timeout: 30000 });

      // Ctrl+W closes the tab in view wherever the focus is, here in the menu: its row goes, and the menu keeps the focus.
      await browser.keys([Key.Ctrl, "w"]);

      await browser.waitUntil(async () => !(await openTabs()).includes(projects.at(-1)), { timeout: 30000, timeoutMsg: "the tab did not close" });
      await browser.waitUntil(async () => (await $$('[data-testid="tab-overflow-item"]')).length === (await openTabs()).length, {
        timeout: 30000,
        timeoutMsg: "the menu does not list the tabs left",
      });
      if (await overflowButton().isDisplayed()) {
        assert.equal(await overflowMenu().isDisplayed(), true, "the menu stays while the row hides tabs");
        assert.equal(await focusedFolder(), await folderInView(), "the focus is on the row of the tab now in view");
      }
      // The tabs come out until they fit.
      for (let guard = 0; guard < projects.length && (await overflowButton().isDisplayed()); guard += 1) {
        const count = (await openTabs()).length;
        await browser.keys([Key.Ctrl, "w"]);
        await browser.waitUntil(async () => (await openTabs()).length === count - 1, { timeout: 30000, timeoutMsg: "the tab did not close" });
        await browser.pause(300);
      }

      await overflowButton().waitForDisplayed({ timeout: 30000, reverse: true });
      await overflowMenu().waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(await focusedFolder(), await folderInView(), "the focus goes to the tab in view");
      assert.equal((await rowState()).fade, null, "the row fades nowhere once every tab fits");
    });

    it("leaves the startup Project in view alone, once the tabs opened for the case close", async () => {
      for (const folder of projects) {
        if ((await openTabs()).includes(folder)) {
          await closeTab(folder);
        }
      }

      await expectTabInView(startup);
      assert.deepEqual(await openTabs(), [startup]);
    });
  });

  // The cases build on each other: the clone that the first one starts runs until the last one cancels it.
  describe("with a clone that runs", () => {
    it("opens the tab of a clone as soon as it starts, with its progress, and the user works in other tabs meanwhile", async () => {
      const sandbox = process.env.GIKLI_E2E_SANDBOX;
      const startup = process.env.GIKLI_E2E_REPOSITORY;
      const target = path.join(sandbox, "cancelled clone");
      const block = path.join(sandbox, BLOCK_POST_CHECKOUT);
      fs.writeFileSync(block, "");
      await expectTabInView(startup);
      await openCloneForm();

      // Given as a user may write it, not as the core resolves it: the tab still knows the clone as its own.
      await startClone(`${sandbox}/elsewhere/../cancelled clone`);

      await expectTabInView(target);
      assert.deepEqual(await openTabs(), [startup, target]);
      // Not getText: WebKitWebDriver answers "" for an element with overflow: hidden, as the name of a tab is.
      assert.equal(await projectTab(target).$('[data-testid="project-tab-choose"]').getProperty("textContent"), "cancelled clone");
      const hook = await $('[data-testid="clone-tab"] [data-testid="operation"] [data-testid="operation-hook"]');
      await hook.waitForDisplayed({ timeout: 30000 });
      assert.equal(await $('[data-testid="window-operations"]').isDisplayed(), false, "the clone shows in its tab");
      await untilMarker(target, "running");

      await chooseTab(startup);

      await expectRepositoryRoot(startup);
      assert.equal(await $('[data-testid="operation"]').isExisting(), false, "the clone shows only in its tab");
      assert.equal(await markerOf(target), "running", "the tab still turns while it is out of view");
      await chooseTab(target);
      await hook.waitForDisplayed({ timeout: 30000 });
    });

    it("asks before closing the tab of a clone that runs, and keeps it", async () => {
      const target = path.join(process.env.GIKLI_E2E_SANDBOX, "cancelled clone");
      const dialog = $('[data-testid="close-tab-dialog"]');

      await browser.keys([Key.Ctrl, "w"]);

      await dialog.waitForDisplayed({ timeout: 30000 });
      assert.equal(await $('[data-testid="close-tab-title"]').getText(), "Close cancelled clone?");
      assert.match(await $('[data-testid="close-tab-operations"]').getText(), /Cloning/);
      await $('[data-testid="close-tab-keep"]').click();
      await dialog.waitForDisplayed({ timeout: 30000, reverse: true });
      await expectTabInView(target);
    });

    it("cancels a clone from the view of running operations while its post-checkout hook blocks", async () => {
      const sandbox = process.env.GIKLI_E2E_SANDBOX;
      const startup = process.env.GIKLI_E2E_REPOSITORY;
      const target = path.join(sandbox, "cancelled clone");
      const block = path.join(sandbox, BLOCK_POST_CHECKOUT);

      const hook = await $('[data-testid="operation"] [data-testid="operation-hook"]');
      await hook.waitForDisplayed({ timeout: 30000 });
      assert.match(await hook.getText(), /post-checkout/);
      const cancel = await $('[data-testid="operation"] [data-testid="cancel-operation"]');
      await cancel.waitForDisplayed({ timeout: 30000 });
      await cancel.click();

      // Queried afresh: the row goes once the operation ends.
      await browser.waitUntil(async () => (await $$('[data-testid="operation"]')).length === 0, {
        timeout: 30000,
        timeoutMsg: "the operation stayed in the view",
      });
      // gikli shows the hook as git starts it, so the cancel can end the hook before it took the
      // marker away, and the next checkout, such as one from the branch selector, would block.
      fs.rmSync(block, { force: true });
      await inNewTab(target, async () => {
        await expectRepositoryRoot(target);
        assert.deepEqual(await openTabs(), [startup, target], "the tab of the clone became the clone, in its place");
        const notification = await $('[data-testid="notification"][data-kind="hookNotFinished"]');
        await notification.waitForDisplayed({ timeout: 30000 });
        assert.match(await notification.getText(), /post-checkout/);
      });
    });
  });

  it("leaves the tab of a clone that failed with the error, and closing it leaves nothing behind", async () => {
    const sandbox = process.env.GIKLI_E2E_SANDBOX;
    const target = path.join(sandbox, "failed clone");
    await expectTabInView(process.env.GIKLI_E2E_REPOSITORY);
    await openCloneForm();

    await startClone(target, path.join(sandbox, "no remote.git"));

    await expectTabInView(target);
    const result = $('[data-testid="clone-tab"] [data-testid="clone-result"]');
    await result.waitForDisplayed({ timeout: 30000 });
    assert.notEqual(await result.getText(), "", "the tab says why the clone failed");
    assert.equal(await $('[data-testid="clone-tab"] [data-testid="operation"]').isExisting(), false, "nothing runs any more");
    await untilMarker(target, "cloneFailed");

    // The Folder breaks only after a separator, with a break that is no character: what is selected, and so copied, is the path
    // as it is, though the folder's name holds a space.
    const folder = await $('[data-testid="clone-tab"] [data-testid="clone-tab-folder"]');
    const shown = await browser.execute((element) => {
      const selection = window.getSelection();
      selection.selectAllChildren(element);
      const selected = selection.toString();
      selection.removeAllRanges();
      return { breaks: element.querySelectorAll("wbr").length, joined: element.querySelectorAll(".path-joined").length, selected };
    }, folder);
    assert.equal(await folder.getText(), target, "the Folder shows the path as it is");
    assert.equal(shown.selected, target, "copying the Folder gives the path with no extra characters");
    assert.ok(shown.breaks > 0, "the Folder can break after a separator");
    assert.ok(shown.joined > 0, "the Folder does not break at the space in its name");

    await closeTab(target);

    await expectTabInView(process.env.GIKLI_E2E_REPOSITORY);
    assert.deepEqual(await openTabs(), [process.env.GIKLI_E2E_REPOSITORY]);
    assert.equal(fs.existsSync(target), false, "the clone left no folder behind");
  });

  it("lets the tab of a clone that failed reopen the form with its URL and folder, and the new clone takes its place", async () => {
    const sandbox = process.env.GIKLI_E2E_SANDBOX;
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    const target = path.join(sandbox, "retried clone");
    const missing = pathToFileURL(path.join(sandbox, "no remote.git")).href;
    await expectTabInView(startup);
    await openCloneForm();
    await startClone(target, path.join(sandbox, "no remote.git"));
    await expectTabInView(target);
    await $('[data-testid="clone-tab"] [data-testid="clone-result"]').waitForDisplayed({ timeout: 30000 });
    await untilMarker(target, "cloneFailed");
    // Another clone started from the form after it leaves the form holding the values of that one, not of the failed tab.
    await openCloneForm();
    const after = await cloneIntoNewTab("clone after the failed one");
    assert.deepEqual(await openTabs(), [startup, target, after]);
    await chooseTab(target);

    // The form comes filled with the failed clone's URL and folder, and Cancel leaves the tab as it was.
    await $('[data-testid="clone-tab-edit"]').click();
    await $('[data-testid="clone"]').waitForDisplayed({ timeout: 30000 });
    assert.equal(await $('[data-testid="clone-url"]').getValue(), missing);
    assert.equal(await $('[data-testid="clone-folder"]').getValue(), target);
    assert.equal(await $('[data-testid="start-clone"]').isEnabled(), true, "the clone can start");
    await $('[data-testid="cancel-clone"]').click();
    await $('[data-testid="clone"]').waitForDisplayed({ timeout: 30000, reverse: true });
    assert.deepEqual(await openTabs(), [startup, target, after], "the failed tab stays where it was");
    await expectTabInView(target);
    assert.equal(await $('[data-testid="clone-tab"]').isDisplayed(), true);
    await untilMarker(target, "cloneFailed");

    // With the URL changed to the smoke test's remote, the clone starts in the failed tab's place and becomes the Project.
    await $('[data-testid="clone-tab-edit"]').click();
    await $('[data-testid="clone"]').waitForDisplayed({ timeout: 30000 });
    await $('[data-testid="clone-url"]').setValue(pathToFileURL(process.env.GIKLI_E2E_REMOTE).href);
    await $('[data-testid="start-clone"]').click();
    await untilCloned(target);
    assert.deepEqual(await openTabs(), [startup, target, after], "one tab for the clone, in the failed tab's place");
    await expectRepositoryRoot(target);

    await closeTab(target);
    await closeTab(after);
    await expectTabInView(startup);
  });

  it("asks before closing a tab while an operation runs in its Project, and keeps the tab or cancels the operation and closes it", async () => {
    const sandbox = process.env.GIKLI_E2E_SANDBOX;
    const branch = "smoke/busy";
    await openCloneForm();
    const busy = await cloneIntoNewTab("busy clone");
    await expectRepositoryRoot(busy);
    runGit(busy, sandboxGitconfig(sandbox), "branch", branch);
    // After the clone, whose own checkout must not wait.
    const block = path.join(sandbox, BLOCK_POST_CHECKOUT);
    fs.writeFileSync(block, "");
    try {
      await $('[data-testid="status-branch"]').click();
      await $('[data-testid="branch-selector"]').waitForDisplayed({ timeout: 30000 });
      await $('[data-testid="branch-selector-search"]').setValue(branch);
      const found = $(`[data-testid="branch-group-local"] [data-testid="branch"][data-name="${branch}"]`);
      await found.waitForDisplayed({ timeout: 30000 });
      await found.click();
      await $('[data-testid="operation"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000 });
      const dialog = $('[data-testid="close-tab-dialog"]');

      await clickCloseTab(busy);

      await dialog.waitForDisplayed({ timeout: 30000 });
      assert.equal(await $('[data-testid="close-tab-title"]').getText(), "Close busy clone?");
      assert.match(await $('[data-testid="close-tab-operations"]').getText(), /Checking out smoke\/busy/);
      await $('[data-testid="close-tab-keep"]').click();
      await dialog.waitForDisplayed({ timeout: 30000, reverse: true });
      await expectTabInView(busy);
      assert.equal((await $$('[data-testid="operation"]')).length, 1, "the operation still runs");

      await browser.keys([Key.Ctrl, "w"]);

      await dialog.waitForDisplayed({ timeout: 30000 });
      await $('[data-testid="close-tab-cancel-operations"]').click();
      await projectTab(busy).waitForExist({ timeout: 30000, reverse: true });
      await expectTabInView(process.env.GIKLI_E2E_REPOSITORY);
      await browser.waitUntil(async () => (await $$('[data-testid="operation"]')).length === 0, {
        timeout: 30000,
        timeoutMsg: "the operation was not cancelled",
      });
    } finally {
      fs.rmSync(block, { force: true });
    }
  });

  it("leaves the other tabs alone when the checkout of a dialog ends after its tab closed", async () => {
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    const repository = await openHeldRepository("held", { localChange: true });
    const { workspace, held, hold } = repository;
    fs.writeFileSync(hold, "");
    try {
      await pickInBranchSelector(HELD_BRANCH);
      await $('[data-testid="blocked-checkout-dialog"]').waitForDisplayed({ timeout: 30000 });
      // Kept by the page: the tab takes its views out of it as it closes.
      assert.equal(
        await browser.execute((selector) => {
          window.__e2eClosedDialog = document.querySelector(selector);
          return window.__e2eClosedDialog?.open;
        }, inTabInView('[data-testid="blocked-checkout-dialog"]')),
        true,
        "the page keeps the dialog on screen",
      );
      await $('[data-testid="blocked-checkout-save"]').click();
      await $('[data-testid="operations"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000 });
      // Escape does nothing while the checkout runs, also the second one, which the browser would take to close the dialog: Save had
      // the focus and became disabled, so the focus left the dialog. A dialog that closed and showed again at once would look open
      // to a single read, which could also fall between the two (#397), so the case counts the times it closed instead.
      await browser.execute(() => {
        window.__e2eDialogCloses = 0;
        window.__e2eClosedDialog.addEventListener("close", () => (window.__e2eDialogCloses += 1));
      });
      await browser.keys("Escape");
      await browser.keys("Escape");
      await delay(DIALOG_SETTLE_TIME);
      assert.deepEqual(
        await browser.execute(() => ({ open: window.__e2eClosedDialog.open, closes: window.__e2eDialogCloses })),
        { open: true, closes: 0 },
        "Escape leaves the dialog whose checkout runs",
      );

      await clickCloseTabBehindModal(held);

      await projectTab(held).waitForExist({ timeout: 30000, reverse: true });
      await expectTabInView(workspace);
      await $('[data-testid="operations"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000 });
      fs.rmSync(hold);
      try {
        await browser.waitUntil(() => browser.execute(() => !window.__e2eClosedDialog.open), { timeout: 30000 });
      } catch {
        const says = await browser.execute(() => window.__e2eClosedDialog.querySelector('[data-testid="blocked-checkout-message"]')?.textContent);
        throw new Error(`the dialog of the closed tab did not close once its checkout ended: it says "${says}"`);
      }
      assert.equal(
        await browser.execute(() => window.__e2eClosedDialog.querySelector(".message")?.textContent ?? null),
        null,
        "the dialog of the closed tab shows no error",
      );
      // The checkout moved HEAD before its hook failed.
      await untilDisplayedText('[data-testid="status-branch"]', (text) => text === HELD_BRANCH, "the other tab did not follow the checkout");
      assert.deepEqual(await openTabs(), [startup, workspace], "no tab opened or closed");
      await expectTabInView(workspace);
      for (const dialog of ["blocked-checkout-dialog", "conflicts"]) {
        assert.equal(await displayedCount(`[data-testid="${dialog}"]`), 0, `no ${dialog} opened`);
      }
      assert.equal(await displayedCount(FAILURES), 0, "no error shows");
    } finally {
      await browser.execute(() => {
        delete window.__e2eClosedDialog;
        delete window.__e2eDialogCloses;
      });
      await closeHeldRepository(repository);
    }
  });

  it("leaves the closed tab and the other tabs alone when a checkout picked in the branch selector ends after its tab closed", async () => {
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    const repository = await openHeldRepository("picked", { localChange: false });
    const { workspace, held, hold } = repository;
    fs.writeFileSync(hold, "");
    try {
      await pickInBranchSelector(HELD_BRANCH);
      await $('[data-testid="operations"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000 });
      // Kept by the page, which the tab takes it out of as it closes: what HEAD is on in the status area of the tab.
      await browser.execute((selector) => {
        window.__e2eClosedStatus = document.querySelector(selector).parentElement;
      }, inTabInView('[data-testid="status-branch"]'));

      await clickCloseTab(held);

      await projectTab(held).waitForExist({ timeout: 30000, reverse: true });
      await expectTabInView(workspace);
      await $('[data-testid="operations"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000 });
      // Each read of the status area draws it again, even when it finds the same. Git moves HEAD before the hook runs, so the tab may
      // have read it while it was open: a read it started then answers within the quiet time, before the count starts.
      await browser.execute(() => {
        window.__e2eClosedReads = 0;
        new MutationObserver(() => (window.__e2eClosedReads += 1)).observe(window.__e2eClosedStatus, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      });
      await new Promise((resolve) => setTimeout(resolve, CLOSED_TAB_QUIET));
      await browser.execute(() => (window.__e2eClosedReads = 0));
      fs.rmSync(hold);
      await $('[data-testid="operations"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000, reverse: true });
      // The checkout moved HEAD before its hook failed.
      await untilDisplayedText('[data-testid="status-branch"]', (text) => text === HELD_BRANCH, "the other tab did not follow the checkout");
      // A read the closed tab started as the checkout ended would answer within the quiet time, as the other tab's did.
      await new Promise((resolve) => setTimeout(resolve, CLOSED_TAB_QUIET));
      assert.equal(await browser.execute(() => window.__e2eClosedReads), 0, "the closed tab read what HEAD is on again");
      assert.deepEqual(await openTabs(), [startup, workspace], "no tab opened or closed");
      await expectTabInView(workspace);
      for (const dialog of ["branch-selector", "blocked-checkout-dialog", "local-commits-dialog", "conflicts"]) {
        assert.equal(await displayedCount(`[data-testid="${dialog}"]`), 0, `no ${dialog} opened`);
      }
      assert.equal(await displayedCount(FAILURES), 0, "no error shows");
    } finally {
      await browser.execute(() => {
        delete window.__e2eClosedStatus;
        delete window.__e2eClosedReads;
      });
      await closeHeldRepository(repository);
    }
  });

  it("leaves the closed tab and the other tabs alone when a Commit and Push from its commit panel ends after its tab closed, and still pushes", async () => {
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
    const repository = await openHeldRepository("committing", { localChange: true });
    const { workspace, held, hold } = repository;
    // The app's git commits, and the sandbox's global configuration names nobody.
    runGit(held, gitconfig, "config", "user.name", "gikli");
    runGit(held, gitconfig, "config", "user.email", "gikli@example.com");
    const remote = path.join(process.env.GIKLI_E2E_SANDBOX, "committing remote.git");
    fs.mkdirSync(remote);
    runGit(remote, gitconfig, "init", "--quiet", "--bare");
    runGit(held, gitconfig, "remote", "add", "origin", remote);
    runGit(held, gitconfig, "push", "--quiet", "--set-upstream", "origin", "main");
    installHoldingPreCommit(held, hold);
    const message = "Committed once its tab had closed";
    fs.writeFileSync(hold, "");
    const showPushDialog = (show) =>
      browser.execute((value) => window.__TAURI_INTERNALS__.invoke("set_show_push_dialog_for_commit_and_push", { show: value }), show);
    try {
      // Commit and Push pushes at once, without the push dialog.
      await showPushDialog(false);
      await $('[data-testid="commit-message"]').setValue(message);
      await $('[data-testid="commit-and-push-submit"]').waitForEnabled({ timeout: 30000 });
      await $('[data-testid="commit-and-push-submit"]').click();
      await $('[data-testid="operations"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000 });
      // Kept by the page, which the tab takes them out of as it closes: its changes with its commit panel, and its status area.
      await browser.execute(
        (panel, status) => {
          window.__e2eClosedViews = [panel, status].map((selector) => document.querySelector(selector).parentElement);
        },
        inTabInView('[data-testid="commit-panel"]'),
        inTabInView('[data-testid="status-branch"]'),
      );

      await clickCloseTab(held);

      await projectTab(held).waitForExist({ timeout: 30000, reverse: true });
      await expectTabInView(workspace);
      await browser.execute(() => {
        const observer = new MutationObserver(() => (window.__e2eClosedChanges += 1));
        for (const view of window.__e2eClosedViews) {
          observer.observe(view, { childList: true, subtree: true, characterData: true, attributes: true });
        }
      });
      // A read the tab started while it was open answers within the quiet time, before the count starts.
      await delay(CLOSED_TAB_QUIET);
      await browser.execute(() => (window.__e2eClosedChanges = 0));
      fs.rmSync(hold);
      await $('[data-testid="operations"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(runGit(held, gitconfig, "log", "-1", "--format=%s"), `${message}\n`, "the commit went through");
      await browser.waitUntil(async () => runGit(remote, gitconfig, "log", "-1", "--format=%s", "main") === `${message}\n`, {
        timeout: 30000,
        timeoutMsg: "the commit was not pushed once its tab had closed",
      });
      // What the closed tab would read or show once the commit ended happens within the quiet time.
      await delay(CLOSED_TAB_QUIET);
      assert.equal(await browser.execute(() => window.__e2eClosedChanges), 0, "the closed tab read or showed something");
      assert.deepEqual(await openTabs(), [startup, workspace], "no tab opened or closed");
      await expectTabInView(workspace);
      assert.equal(await displayedCount('[data-testid="commit-identity-dialog"]'), 0, "no dialog opened");
      assert.equal(await displayedCount(FAILURES), 0, "no error shows");
    } finally {
      await showPushDialog(true);
      await browser.execute(() => {
        delete window.__e2eClosedViews;
        delete window.__e2eClosedChanges;
      });
      await closeHeldRepository(repository);
    }
  });

  describe("while a tab closes, its operations being cancelled", () => {
    /**
     * Opens a held Repository in a tab of its own, holds a checkout from its blocked checkout dialog, closes the tab and answers to
     * cancel the checkout and close, while the answer of the cancel is held: the cancelled checkout ends, as done since its
     * post-checkout hook was cancelled, and reaches the dialog first. Counts the reads of the status area from just before the
     * answer. Returns the held Repository.
     */
    async function cancelHeldCheckoutAndClose(name) {
      const repository = await openHeldRepository(name, { localChange: true, alone: true });
      fs.writeFileSync(repository.hold, "");
      await pickInBranchSelector(HELD_BRANCH);
      await $('[data-testid="blocked-checkout-dialog"]').waitForDisplayed({ timeout: 30000 });
      await holdCancels("check_out_over_local_changes");
      await $('[data-testid="blocked-checkout-save"]').click();
      await $('[data-testid="operations"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000 });

      await clickCloseTabBehindModal(repository.held);
      await $('[data-testid="close-tab-dialog"]').waitForDisplayed({ timeout: 30000 });
      // A read started before the answer ends within the quiet time, before the count starts.
      await new Promise((resolve) => setTimeout(resolve, CLOSED_TAB_QUIET));
      await countStatusReads();
      await $('[data-testid="close-tab-cancel-operations"]').click();

      await untilCancelledCallAnswered("the cancelled checkout did not end while the cancel was held");
      // What the dialog would do with the failure happens within the quiet time.
      await new Promise((resolve) => setTimeout(resolve, CLOSED_TAB_QUIET));
      return repository;
    }

    /** Checks that the blocked checkout dialog in view still says that it checks out, with no error. */
    async function expectDialogStillRuns() {
      // What runs shows in the line above the dialog's actions, in place of its message, which says nothing of it. The operation
      // ended, cancelled, so the line is empty, and the dialog's own Cancel waits until the checkout's answer comes.
      assert.equal(await $('[data-testid="blocked-checkout-message"]').getText(), "", "the dialog's message makes room for what runs");
      assert.equal(await $('[data-testid="blocked-checkout-cancel"]').getAttribute("aria-disabled"), "true", "the dialog still waits for its checkout");
      assert.equal(await displayedCount('[data-testid="blocked-checkout-dialog"] .message'), 0, "the dialog shows no error");
    }

    it("shows nothing of a dialog's cancelled checkout that ends before the tab goes away, and reads nothing again", async () => {
      const startup = process.env.GIKLI_E2E_REPOSITORY;
      let repository = null;
      try {
        repository = await cancelHeldCheckoutAndClose("cancelled");
        const { held } = repository;
        await expectTabInView(held);
        await expectDialogStillRuns();
        assert.equal(await browser.execute(() => window.__e2eReads), 0, "the closing tab read its status area again");
        for (const dialog of ["branch-selector", "local-commits-dialog", "conflicts"]) {
          assert.equal(await displayedCount(`[data-testid="${dialog}"]`), 0, `no ${dialog} opened`);
        }
        // Kept by the page: the tab takes its views out of it as it closes.
        await browser.execute((selector) => {
          window.__e2eClosedDialog = document.querySelector(selector);
        }, inTabInView('[data-testid="blocked-checkout-dialog"]'));

        await releaseCancels();

        await projectTab(held).waitForExist({ timeout: 30000, reverse: true });
        await expectTabInView(startup);
        assert.deepEqual(await openTabs(), [startup], "no other tab opened or closed");
        await browser.waitUntil(() => browser.execute(() => !window.__e2eClosedDialog.open), {
          timeout: 30000,
          timeoutMsg: "the dialog of the closed tab did not close",
        });
        assert.equal(
          await browser.execute(() => window.__e2eClosedDialog.querySelector(".message")?.textContent ?? null),
          null,
          "the dialog of the closed tab shows no error",
        );
        assert.equal(await displayedCount(FAILURES), 0, "no error shows");
      } finally {
        await releaseCancels();
        await stopCountingStatusReads();
        await browser.execute(() => delete window.__e2eClosedDialog);
        if (repository !== null) {
          await closeHeldRepository(repository);
        }
      }
    });

    it("shows how a dialog's cancelled checkout ended once the tab stays, as the question came back and the user kept it", async () => {
      let repository = null;
      try {
        repository = await cancelHeldCheckoutAndClose("kept");
        const { held, hold } = repository;
        await expectDialogStillRuns();
        // Another long operation starts in its Project while the cancel is held, so the question comes back once it is not.
        await pickInBranchSelectorBehindModal(TWIN_BRANCH);
        await browser.waitUntil(async () => (await displayedCount('[data-testid="operations"] [data-testid="operation-hook"]')) === 1, {
          timeout: 30000,
          timeoutMsg: `the checkout of ${TWIN_BRANCH} did not wait on its hook`,
        });
        await expectDialogStillRuns();
        // Far enough apart for the watcher to report each on its own.
        for (let written = 1; written <= 5; written += 1) {
          fs.writeFileSync(path.join(held, `written while closing ${written}.txt`), "new\n");
          await delay(1000);
        }

        await releaseCancels();

        const question = $('[data-testid="close-tab-dialog"]');
        await question.waitForDisplayed({ timeout: 30000 });
        assert.match(await $('[data-testid="close-tab-operations"]').getText(), new RegExp(`Checking out ${TWIN_BRANCH}`));
        await expectDialogStillRuns();
        assert.equal(await browser.execute(() => window.__e2eReads), 0, "the closing tab read its status area again");
        // The reads the core is asked for: the status area draws the last of them alone, so its redraws do not count them.
        await countCalls("current_branch");
        await $('[data-testid="close-tab-keep"]').click();
        await question.waitForDisplayed({ timeout: 30000, reverse: true });

        await expectTabInView(held);
        // Cancelled while post-checkout ran, after git moved HEAD: the checkout is done, and the hook did not finish.
        await $('[data-testid="blocked-checkout-dialog"]').waitForDisplayed({ timeout: 30000, reverse: true });
        await $('[data-testid="notification"][data-kind="hookNotFinished"]').waitForDisplayed({ timeout: 30000 });
        await browser.waitUntil(() => browser.execute(() => window.__e2eReads > 0), {
          timeout: 30000,
          timeoutMsg: "the tab that stayed did not read its status area again",
        });
        // What else the tab would read happens within the quiet time.
        await delay(CLOSED_TAB_QUIET);
        const reads = await stopCountingCalls();
        assert.ok(reads >= 1 && reads <= 2, `the tab that stayed read its status area ${reads} times after 5 changes while it was closing`);

        // The checkout of the twin ends once its hook ends, so that the tab then closes without asking.
        fs.rmSync(hold);
        await browser.waitUntil(async () => (await displayedCount('[data-testid="operations"] [data-testid="operation"]')) === 0, {
          timeout: 30000,
          timeoutMsg: `the checkout of ${TWIN_BRANCH} did not end`,
        });
      } finally {
        await releaseCancels();
        await stopCountingStatusReads();
        if (repository !== null) {
          await closeHeldRepository(repository);
        }
      }
    });

    it("shows no error of a commit from the commit panel, cancelled as its tab closes, before the tab goes", async () => {
      const startup = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      let repository = null;
      try {
        repository = await openHeldRepository("closing commit", { localChange: true, alone: true });
        const { held, hold } = repository;
        // The app's git commits, and the sandbox's global configuration names nobody.
        runGit(held, gitconfig, "config", "user.name", "gikli");
        runGit(held, gitconfig, "config", "user.email", "gikli@example.com");
        installHoldingPreCommit(held, hold);
        fs.writeFileSync(hold, "");
        await $('[data-testid="commit-message"]').setValue("Cancelled as its tab closes");
        await $('[data-testid="commit-submit"]').waitForEnabled({ timeout: 30000 });
        await holdCancels("commit_files");
        await $('[data-testid="commit-submit"]').click();
        await $('[data-testid="operations"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000 });
        await clickCloseTab(held);
        await $('[data-testid="close-tab-dialog"]').waitForDisplayed({ timeout: 30000 });

        await $('[data-testid="close-tab-cancel-operations"]').click();

        await untilCancelledCallAnswered("the cancelled commit did not end while the cancel was held");
        // What the panel would do with the failure happens within the quiet time.
        await delay(CLOSED_TAB_QUIET);
        await expectTabInView(held);
        assert.equal(await displayedCount(FAILURES), 0, "the closing tab shows an error");
        assert.equal(await $('[data-testid="commit-submit"]').isEnabled(), false, "the panel does not go on committing");

        await releaseCancels();

        await projectTab(held).waitForExist({ timeout: 30000, reverse: true });
        await expectTabInView(startup);
        assert.equal(await displayedCount(FAILURES), 0, "no error shows");
      } finally {
        await releaseCancels();
        if (repository !== null) {
          await closeHeldRepository(repository);
        }
      }
    });

    it("keeps a tab whose Project opens again during its close, asks nothing more, and closes it on a new close", async () => {
      const startup = process.env.GIKLI_E2E_REPOSITORY;
      let repository = null;
      try {
        repository = await cancelHeldCheckoutAndClose("reopened");
        const { held } = repository;
        // Another long operation starts in its Project while the cancel is held.
        await pickInBranchSelectorBehindModal(TWIN_BRANCH);
        await browser.waitUntil(async () => (await displayedCount('[data-testid="operations"] [data-testid="operation-hook"]')) === 1, {
          timeout: 30000,
          timeoutMsg: `the checkout of ${TWIN_BRANCH} did not wait on its hook`,
        });

        assert.equal(await launchAgain([held]), 0);

        // Opened again, the tab stays, and what its dialog held applies.
        await $('[data-testid="blocked-checkout-dialog"]').waitForDisplayed({ timeout: 30000, reverse: true });
        await releaseCancels();
        // The question would be back as soon as the cancel returned.
        await delay(CLOSED_TAB_QUIET);
        assert.equal(await displayedCount('[data-testid="close-tab-dialog"]'), 0, "no question shows for the tab that stayed");
        await expectTabInView(held);

        await clickCloseTab(held);

        const question = $('[data-testid="close-tab-dialog"]');
        await question.waitForDisplayed({ timeout: 30000 });
        assert.match(await $('[data-testid="close-tab-operations"]').getText(), new RegExp(`Checking out ${TWIN_BRANCH}`));
        await $('[data-testid="close-tab-cancel-operations"]').click();
        await projectTab(held).waitForExist({ timeout: 30000, reverse: true });
        await expectTabInView(startup);
      } finally {
        await releaseCancels();
        await stopCountingStatusReads();
        if (repository !== null) {
          await closeHeldRepository(repository);
        }
      }
    });
  });

  it("keeps the size of the views while a long operation starts, runs and ends, and shows it at the right of the Status area's row", async () => {
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    await chooseTab(startup);
    await expectRepositoryRoot(startup);
    const before = await viewHeights();
    // The core knows no such operation: the page is told of one that waits on a hook, so that it runs as long as the case needs.
    const held = { id: 2000000, operation: { kind: "fetchAll", repository: { root: startup } }, cancellable: true };
    await emitCoreEvent("operationStarted", held);
    await emitCoreEvent("operationHook", { id: held.id, hook: "reference-transaction" });
    // Once it has run its reveal delay, not before: one that ends sooner shows nothing.
    await $('[data-testid="operations"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000 });
    const place = await browser.execute(() => {
      const shown = (selector) => [...document.querySelectorAll(selector)].find((element) => element.checkVisibility());
      const area = shown('[data-testid="status-area"]').getBoundingClientRect();
      const operation = shown('[data-testid="operations"] [data-testid="operation"]').getBoundingClientRect();
      return { areaRight: area.right, areaTop: area.top, areaBottom: area.bottom, left: operation.left, top: operation.top, bottom: operation.bottom };
    });
    assert.ok(place.left >= place.areaRight - 1, "the operation is at the right of the Status area");
    assert.ok(place.top >= place.areaTop - 1 && place.bottom <= place.areaBottom + 1, "the operation is in the Status area's row");
    assert.deepEqual(await viewHeights(), before, "the views and the foot keep their size while the operation runs");
    await emitCoreEvent("operationFinished", { id: held.id });
    await browser.waitUntil(async () => (await displayedCount('[data-testid="operation"]')) === 0, {
      timeout: 30000,
      timeoutMsg: "the operation stayed once it ended",
    });
    assert.deepEqual(await viewHeights(), before, "the views and the foot keep their size once the operation ended");
  });

  it("opens the list of several operations held at once, and each Cancel in it works", async () => {
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    await chooseTab(startup);
    await expectRepositoryRoot(startup);
    // The core knows no such operations: the page is told of two that wait on a hook, so that they run as long as the case needs. A
    // case that looks for the row of an operation must hold it, as one that runs less than its reveal delay shows nothing.
    const operations = [2000001, 2000002].map((id) => ({ id, operation: { kind: "fetchAll", repository: { root: startup } }, cancellable: true }));
    for (const operation of operations) {
      await emitCoreEvent("operationStarted", operation);
      await emitCoreEvent("operationHook", { id: operation.id, hook: "reference-transaction" });
    }
    const summary = $('[data-testid="operations-summary"]');
    await summary.waitForDisplayed({ timeout: 30000 });
    assert.equal(await summary.getText(), "2 operations running");
    await summary.click();
    await $('[data-testid="operations-list"]').waitForDisplayed({ timeout: 30000 });
    assert.equal(await displayedCount('[data-testid="operations-list"] [data-testid="operation"]'), 2);
    // Their bars form a column: the hook goes under the words and never takes the bar's width.
    const bars = await browser.execute(() =>
      [...document.querySelectorAll('[data-testid="operations-list"] [data-testid="operation"] progress')].map((bar) => {
        const { left, width } = bar.getBoundingClientRect();
        return { left, width };
      }),
    );
    assert.equal(bars.length, 2);
    assert.deepEqual(bars[0], bars[1], "the bars of the rows are one column");
    for (const index of [0, 1]) {
      await (await $$('[data-testid="operations-list"] [data-testid="cancel-operation"]'))[index].click();
    }
    await browser.waitUntil(
      async () =>
        await browser.execute(() =>
          [...document.querySelectorAll('[data-testid="operations-list"] [data-testid="cancel-operation"]')].every(
            (cancel) => cancel.getAttribute("aria-disabled") === "true",
          ),
        ),
      { timeout: 30000, timeoutMsg: "each Cancel did not wait once pressed" },
    );
    for (const { id } of operations) {
      await emitCoreEvent("operationFinished", { id });
    }
    // None runs any more: the list closes and nothing shows once the held end is over.
    await $('[data-testid="operations-list"]').waitForDisplayed({ timeout: 30000, reverse: true });
    await browser.waitUntil(async () => (await displayedCount('[data-testid="operation"]')) === 0, {
      timeout: 30000,
      timeoutMsg: "the operations stayed once they ended",
    });
  });

  it("shows a long operation and a notification only in the tab of their Project, and marks each tab", async () => {
    const sandbox = process.env.GIKLI_E2E_SANDBOX;
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    const branch = "smoke/marked";
    const gone = "smoke/gone";
    await expectRepositoryRoot(startup);
    await openCloneForm();
    const marked = await cloneIntoNewTab("marked clone");
    await expectRepositoryRoot(marked);
    runGit(marked, sandboxGitconfig(sandbox), "branch", branch);
    runGit(marked, sandboxGitconfig(sandbox), "branch", gone);
    // The startup Project holds a file git does not track yet; the fresh clone holds nothing to commit.
    await untilMarker(startup, "changes");
    await untilMarker(marked, null);
    const block = path.join(sandbox, BLOCK_POST_CHECKOUT);
    fs.writeFileSync(block, "");
    try {
      await $('[data-testid="status-branch"]').click();
      await $('[data-testid="branch-selector"]').waitForDisplayed({ timeout: 30000 });
      await $('[data-testid="branch-selector-search"]').setValue(branch);
      const found = $(`[data-testid="branch-group-local"] [data-testid="branch"][data-name="${branch}"]`);
      await found.waitForDisplayed({ timeout: 30000 });
      await found.click();

      // The operation shows at the right end of its Project's Status area row, which keeps its height, and the tab turns a spinner.
      await $('[data-testid="operations"] [data-testid="operation-hook"]').waitForDisplayed({ timeout: 30000 });
      const place = await browser.execute(() => {
        const shown = (selector) => [...document.querySelectorAll(selector)].find((element) => element.checkVisibility());
        const area = shown('[data-testid="status-area"]').getBoundingClientRect();
        const operation = shown('[data-testid="operations"] [data-testid="operation"]').getBoundingClientRect();
        return { areaRight: area.right, areaTop: area.top, areaBottom: area.bottom, left: operation.left, top: operation.top, bottom: operation.bottom };
      });
      assert.ok(place.left >= place.areaRight - 1, "the operation is at the right of the Status area");
      assert.ok(place.top >= place.areaTop - 1 && place.bottom <= place.areaBottom + 1, "the operation is in the Status area's row");
      assert.equal(await $('[data-testid="window-operations"]').isDisplayed(), false, "the window's own strip stays for operations no tab shows");
      assert.match(await $('[data-testid="operations"]').getText(), /Checking out smoke\/marked/);
      await untilMarker(marked, "running");

      // The row changes in place while the operation reports: its Cancel keeps the focus, and only what matters is announced.
      const [running] = await browser.execute(() => window.__TAURI_INTERNALS__.invoke("running_operations"));
      const announced = () =>
        browser.execute(() => {
          return document.getElementById("window-operations-announcer").textContent;
        });
      await browser.execute(() => {
        const cancels = [...document.querySelectorAll('[data-testid="operations"] [data-testid="cancel-operation"]')];
        window.__e2eHeldCancel = cancels.find((shown) => shown.checkVisibility());
        window.__e2eHeldCancel.focus();
      });
      for (const percent of [10, 55]) {
        await emitCoreEvent("operationProgress", { id: running.id, progress: { phase: "Updating files", percent } });
        await browser.waitUntil(async () => (await $('[data-testid="operations"]').getText()).includes(`${percent}%`), {
          timeout: 30000,
          timeoutMsg: `the row did not show ${percent}%`,
        });
        await expectCancelFocused("as the operation reports its progress");
        assert.equal(await announced(), "Checking out smoke/marked: Updating files", "the phase is announced, not its percent");
      }
      await emitCoreEvent("operationHook", { id: running.id, hook: "reference-transaction" });
      await browser.waitUntil(
        async () => (await announced()) === "Checking out smoke/marked: waiting on the reference-transaction hook",
        { timeout: 30000, timeoutMsg: "the hook was not announced" },
      );
      await expectCancelFocused("as the operation waits on another hook");
      assert.equal(
        await browser.execute(() => {
          const bar = window.__e2eHeldCancel.parentElement.querySelector("progress");
          return document.getElementById(bar.getAttribute("aria-labelledby"))?.textContent;
        }),
        "Checking out smoke/marked: Updating files",
        "the bar is named after its row's words, the percent being outside them",
      );
      // A second operation, made up, comes and reports beside it: two show as a count with one bar, which opens the list.
      const beside = { id: 1000000, operation: { kind: "fetchAll", repository: { root: marked } }, cancellable: true };
      await emitCoreEvent("operationStarted", beside);
      await emitCoreEvent("operationProgress", { id: beside.id, progress: { phase: "Receiving objects", percent: 34 } });
      const summary = $('[data-testid="operations-summary"]');
      await summary.waitForDisplayed({ timeout: 30000 });
      assert.equal(await summary.getText(), "2 operations running");
      await summary.click();
      await $('[data-testid="operations-list"]').waitForDisplayed({ timeout: 30000 });
      assert.equal(await displayedCount('[data-testid="operations-list"] [data-testid="operation"]'), 2);
      // Pressed, the Cancel of the second keeps the focus while it waits. The core knows no such operation, so nothing ends it.
      await browser.execute(() => {
        const rows = [...document.querySelectorAll('[data-testid="operations-list"] [data-testid="operation"]')];
        window.__e2eHeldCancel = rows[1].querySelector('[data-testid="cancel-operation"]');
        window.__e2eHeldCancel.focus();
      });
      await browser.keys([Key.Enter]);
      await browser.waitUntil(async () => await browser.execute(() => window.__e2eHeldCancel.getAttribute("aria-disabled") === "true"), {
        timeout: 30000,
        timeoutMsg: "the pressed Cancel did not wait",
      });
      await expectCancelFocused("once pressed");
      await emitCoreEvent("operationFinished", { id: beside.id });
      await browser.waitUntil(async () => (await displayedCount('[data-testid="operations-list"] [data-testid="operation"]')) === 1, {
        timeout: 30000,
        timeoutMsg: "the second operation stayed in the list",
      });
      // Escape closes the list, and the focus goes back to what opened it.
      await browser.keys([Key.Escape]);
      await $('[data-testid="operations-list"]').waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(await browser.execute(() => document.activeElement?.classList.contains("operation-words") ?? false), true, "the focus is on the words");

      await chooseTab(startup);

      assert.equal((await $$('[data-testid="operation"]')).length, 0, "the operation does not show in another Project's tab");
      assert.equal(await markerOf(marked), "running", "the tab still turns while it is out of view");

      await chooseTab(marked);
      await $('[data-testid="operations"] [data-testid="cancel-operation"]').click();

      await browser.waitUntil(async () => (await $$('[data-testid="operation"]')).length === 0, {
        timeout: 30000,
        timeoutMsg: "the operation was not cancelled",
      });
      await untilMarker(marked, null);
      await chooseTab(startup);
      // A branch the core takes away, as when another window of gikli does, while the tab of its Project is out of view.
      await browser.execute(
        (project, names) => window.__TAURI_INTERNALS__.invoke("delete_branches", { project, repository: { root: project }, names }),
        marked,
        [gone],
      );

      await untilMarker(marked, "notification");
      assert.equal((await $$('[data-testid="notification"]')).length, 0, "the notification is not this Project's");

      await chooseTab(marked);

      const notification = $('[data-testid="notification"][data-kind="branchesDeleted"]');
      await notification.waitForDisplayed({ timeout: 30000 });
      // The Project holds one Repository, which its tab already names: the text names none.
      assert.equal(await notificationMessage(notification), `Deleted ${gone}.`);
      // Read once its tab is in view.
      await browser.waitUntil(async () => (await markerOf(marked)) !== "notification", {
        timeout: 30000,
        timeoutMsg: "the notification stayed unread in view",
      });
      await notification.$('[data-testid="dismiss-notification"]').click();
      await notification.waitForExist({ timeout: 30000, reverse: true });
    } finally {
      fs.rmSync(block, { force: true });
    }
    await closeTab(marked);
    await expectTabInView(startup);
  });

  it("shows what a failed post-checkout hook wrote in a named block that Tab reaches and the keyboard scrolls, and keeps the focus as the notification goes", async () => {
    const sandbox = process.env.GIKLI_E2E_SANDBOX;
    const gitconfig = sandboxGitconfig(sandbox);
    const folder = path.join(sandbox, "failed post-checkout");
    const branch = "smoke/hook-failed";
    const inProject = () => browser.execute(() => document.activeElement !== document.body && document.activeElement?.closest(".project-tab-part") != null);
    fs.mkdirSync(folder, { recursive: true });
    runGit(folder, gitconfig, "init", "--quiet");
    fs.writeFileSync(path.join(folder, "checked out.txt"), "one\n");
    runGit(folder, gitconfig, "add", "--", "checked out.txt");
    commitStaged(folder, gitconfig, "Before the failed post-checkout");
    runGit(folder, gitconfig, "branch", branch);
    // More lines than the block's 200 px show, so that it scrolls.
    installFailingPostCheckout(folder, gitconfig, 40);
    await expectRepositoryRoot(process.env.GIKLI_E2E_REPOSITORY);
    const restore = await addProjectFromMenu("open-folder", folder);
    await expectTabInView(folder);
    await restore();
    await expectRepositoryRoot(folder);
    try {
      await pickInBranchSelector(branch);
      const notification = $('[data-testid="notification"][data-kind="hookFailed"]');
      await notification.waitForDisplayed({ timeout: 30000 });
      // Found again each time, as a notification that changes is drawn again.
      const output = () => $('[data-testid="notification"][data-kind="hookFailed"] [data-testid="notification-hook-output"]');
      assert.match(await output().getProperty("textContent"), /Line 40 of what the post-checkout hook found\./);
      assert.equal(await output().getAttribute("tabindex"), "0");
      assert.equal(await output().getAttribute("role"), "region");
      assert.equal(await output().getAttribute("aria-label"), "Hook output");
      // The notification is a group named after its message, not after the output under it.
      assert.equal(await notification.getAttribute("role"), "group");
      const name = await notificationMessage(notification);
      // The Project holds one Repository, which its tab names: the message names none.
      assert.match(name ?? "", /^The post-checkout hook failed\./);
      assert.doesNotMatch(name ?? "", /Line 1 of/);
      assert.ok(
        await output().execute((block) => block.scrollHeight > block.clientHeight),
        "the output is taller than the block, which scrolls",
      );

      // A checkout slow enough to show its progress leaves it there for a moment once it ends, its Cancel unseen but with its room:
      // it would be taken for what comes before the block, and it takes no focus.
      await browser.waitUntil(async () => (await displayedCount('[data-testid="operation"]')) === 0, {
        timeout: 30000,
        timeoutMsg: "the checkout stayed once it ended",
      });
      // Tab from what comes before it reaches the block, with the focus ring, and Page Down scrolls it.
      await output().execute((block) => {
        const tabbable = [...document.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")].filter(
          (found) => found.tabIndex >= 0 && !found.disabled && found.getClientRects().length > 0,
        );
        tabbable[tabbable.indexOf(block) - 1].focus();
      });
      await browser.keys(Key.Tab);
      assert.equal(await browser.execute(() => document.activeElement?.dataset.testid), "notification-hook-output");
      assert.ok(await output().execute((block) => block.matches(":focus-visible")), "the block shows the focus ring");
      await browser.keys(Key.PageDown);
      await browser.waitUntil(async () => (await output().getProperty("scrollTop")) > 0, {
        timeout: 30000,
        timeoutMsg: "Page Down did not scroll the block",
      });

      // As another notification comes, the block keeps the focus, scrolled as far as it was. Page Down scrolls smoothly, and
      // WebKitGTK can hold a value for a while on the way, so the block is read once it stayed still for a second.
      let scrolled = -1;
      let still = 0;
      await browser.waitUntil(
        async () => {
          const now = await output().getProperty("scrollTop");
          still = now === scrolled ? still + 1 : 0;
          scrolled = now;
          return still === 5;
        },
        { timeout: 30000, interval: 200, timeoutMsg: "the block did not stop scrolling" },
      );
      const deleteBranches = (names) =>
        browser.execute(
          (project, names) => window.__TAURI_INTERNALS__.invoke("delete_branches", { project, repository: { root: project }, names }),
          folder,
          names,
        );
      // Two branches with commits only on them: their notification offers View Commits… once, for both.
      const unmerged = ["smoke/unmerged-a", "smoke/unmerged-b"];
      for (const name of unmerged) {
        runGit(folder, gitconfig, "branch", name, runGit(folder, gitconfig, ...FIXTURE_IDENTITY, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", name).trim());
      }
      await deleteBranches(unmerged);
      const deleted = '[data-testid="notification"][data-kind="branchesDeleted"]';
      await $(deleted).waitForDisplayed({ timeout: 30000 });
      assert.equal(await browser.execute(() => document.activeElement?.dataset.testid), "notification-hook-output");
      assert.equal(await output().getProperty("scrollTop"), scrolled, "the block is scrolled as far as it was");

      assert.deepEqual(
        await $$(`${deleted} [data-testid="notification-action"]`).map((action) => action.getText()),
        ["Restore", "View Commits…"],
      );

      // Its commits show under the branch each was of, and closing them gives the focus back to what opened them.
      const viewCommits = () => $(`${deleted} [data-testid="notification-action"][data-action="showUnmergedCommits"]`);
      await viewCommits().execute((button) => button.focus());
      await browser.keys(Key.Enter);
      await $('[data-testid="unmerged-commits"]').waitForDisplayed({ timeout: 30000 });
      assert.deepEqual(await $$('[data-testid="unmerged-commits-branch"]').map((name) => name.getText()), unmerged);
      assert.equal((await $$('[data-testid="unmerged-commit"]')).length, 2);
      await browser.keys(Key.Escape);
      await $('[data-testid="unmerged-commits"]').waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(await viewCommits().isFocused(), true, "closing the commits gives the focus back to View Commits…");

      // It keeps the focus as another notification comes.
      runGit(folder, gitconfig, "branch", "smoke/gone");
      await deleteBranches(["smoke/gone"]);
      await browser.waitUntil(async () => (await $$(deleted)).length === 2, { timeout: 30000, timeoutMsg: "no other notification came" });
      assert.equal(await viewCommits().isFocused(), true, "the same View Commits… has the focus");
      while ((await $$(deleted)).length > 0) {
        const count = (await $$(deleted)).length;
        await $(deleted).$('[data-testid="dismiss-notification"]').click();
        await browser.waitUntil(async () => (await $$(deleted)).length < count, { timeout: 30000, timeoutMsg: "the notification did not go" });
      }

      // A click focuses it too, without the ring.
      await browser.execute(() => document.activeElement?.blur());
      await output().click();
      assert.equal(await browser.execute(() => document.activeElement?.dataset.testid), "notification-hook-output");
      assert.equal(await output().execute((block) => block.matches(":focus-visible")), false, "a click leaves no focus ring");

      // Dismissed while the block has the focus, as a click on its × leaves it on WebKit, the focus stays in the tab.
      await output().execute((block) => block.closest('[data-testid="notification"]').querySelector('[data-testid="dismiss-notification"]').click());
      await notification.waitForExist({ timeout: 30000, reverse: true });
      assert.equal(await inProject(), true, "the focus stays in the tab");
    } finally {
      await closeTab(folder);
      await expectTabInView(process.env.GIKLI_E2E_REPOSITORY);
    }
  });

  it("folds the news of a deleted branch into the count of the foot, moving nothing, and restores the branch from the list the count opens", async () => {
    const sandbox = process.env.GIKLI_E2E_SANDBOX;
    const gitconfig = sandboxGitconfig(sandbox);
    const folder = path.join(sandbox, "folded news");
    const branch = "smoke/folded";
    fs.mkdirSync(folder, { recursive: true });
    runGit(folder, gitconfig, "init", "--quiet");
    runGit(folder, gitconfig, ...FIXTURE_IDENTITY, "commit", "--quiet", "--allow-empty", "--message", "Before the folded news");
    runGit(folder, gitconfig, "branch", branch);
    // More than the view shows, so the list scrolls under the notice.
    for (let file = 10; file < 50; file += 1) {
      fs.writeFileSync(path.join(folder, `listed ${file}.txt`), "one\n");
    }
    await expectRepositoryRoot(process.env.GIKLI_E2E_REPOSITORY);
    const restoreDialog = await addProjectFromMenu("open-folder", folder);
    await expectTabInView(folder);
    await restoreDialog();
    await expectRepositoryRoot(folder);
    try {
      const last = $('[data-testid="change"][data-path="listed 49.txt"]');
      await last.waitForExist({ timeout: 30000 });
      const cards = () =>
        browser.execute(() =>
          [".changes-column", ".commit-panel"].map((card) => {
            const { x, y, width, height } = [...document.querySelectorAll(card)].find((shown) => shown.checkVisibility()).getBoundingClientRect();
            return [x, y, width, height];
          }),
        );
      const before = await cards();
      await browser.execute(
        (project, names) => window.__TAURI_INTERNALS__.invoke("delete_branches", { project, repository: { root: project }, names }),
        folder,
        [branch],
      );
      const notification = $('[data-testid="notification"][data-kind="branchesDeleted"]');
      await notification.waitForDisplayed({ timeout: 30000 });
      assert.deepEqual(await cards(), before, "the notice moved the cards");

      // The list scrolls its last row clear of the notice: a press on it reaches the row.
      const reached = await last.execute((row) => {
        for (let scroller = row.parentElement; scroller !== null; scroller = scroller.parentElement) {
          scroller.scrollTop = scroller.scrollHeight;
        }
        const { left, top, width, height } = row.getBoundingClientRect();
        return row.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      });
      assert.equal(reached, true, "the notice covers the last row of the list scrolled to its end");

      // Out of the way of the pointer, on which a notice waits.
      await $('[data-testid="add-project"]').moveTo();
      await showInFront(true);
      const count = $('[data-testid="notifications-count"]');
      await count.waitForDisplayed({ timeout: 30000 });
      assert.equal((await count.getText()).trim(), "1 notification");
      assert.equal(await notification.isDisplayed(), false, "the notice stayed as it went into the count");
      assert.deepEqual(await cards(), before, "the cards moved as the notice folded");

      // With the keyboard alone: Enter opens the list, Escape closes it and gives the focus back, and Tab reaches its actions.
      await count.execute((button) => button.focus());
      await browser.keys(Key.Enter);
      await notification.waitForDisplayed({ timeout: 30000 });
      await browser.keys(Key.Escape);
      await notification.waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(await count.isFocused(), true, "Escape gives the focus back to the count");
      await browser.keys(Key.Enter);
      await notification.waitForDisplayed({ timeout: 30000 });
      await browser.keys(Key.Tab);
      assert.equal(await browser.execute(() => document.activeElement?.dataset.action), "restoreBranches");
      await browser.keys(Key.Enter);
      await notification.waitForExist({ timeout: 30000, reverse: true });
      await count.waitForDisplayed({ timeout: 30000, reverse: true });
      assert.notEqual(runGit(folder, gitconfig, "branch", "--list", branch).trim(), "", "Restore did not bring the branch back");
      assert.deepEqual(await cards(), before, "the cards moved as the notice went");
    } finally {
      await showInFront(false);
      await closeTab(folder);
      await expectTabInView(process.env.GIKLI_E2E_REPOSITORY);
    }
  });

  it("shows in the log where the history of a shallow Repository is cut, and fetches the rest", async () => {
    const sandbox = process.env.GIKLI_E2E_SANDBOX;
    const gitconfig = sandboxGitconfig(sandbox);
    const remote = path.join(sandbox, "history remote.git");
    const work = path.join(sandbox, "history work");
    fs.mkdirSync(remote);
    fs.mkdirSync(work);
    runGit(remote, gitconfig, "init", "--quiet", "--bare");
    runGit(work, gitconfig, "init", "--quiet");
    for (const subject of ["Older", "Newer"]) {
      fs.writeFileSync(path.join(work, "history.txt"), `${subject}\n`);
      runGit(work, gitconfig, "add", "--all");
      commitStaged(work, gitconfig, subject);
    }
    runGit(work, gitconfig, "push", "--quiet", remote, "main");
    const target = path.join(sandbox, "shallow clone");
    await openCloneForm();
    await startClone(target, remote);
    await untilCloned(target);
    // gikli clones the whole history, which plain git cuts after the newest commit, as `git clone --depth 1` does.
    runGit(target, gitconfig, "fetch", "--quiet", "--depth", "1", "origin");

    await inNewTab(target, async () => {
      await expectRepositoryRoot(target);
      await $('[data-testid="open-log"]').click();
      const notice = $('[data-testid="log-history-cut"]');
      await notice.waitForDisplayed({ timeout: 30000 });
      await $('[data-testid="log-history-cut-mark"]').waitForExist({ timeout: 30000 });
      // The graph is hidden from assistive technology, so the row of the cut says it in words.
      const cutRow = await browser.execute(
        () => document.querySelector('[data-testid="log-history-cut-mark"]').closest('[data-testid="log-row"]').textContent,
      );
      assert.ok(cutRow.includes("history cut here"), `the row says the history is cut at it: ${cutRow}`);
      // The mark says it in gikli's tooltip, which reads the attribute, and not in the system's, which an SVG title brings.
      const said = await browser.execute(() => {
        const mark = document.querySelector('[data-testid="log-history-cut-mark"]');
        return { title: mark.getAttribute("title"), svgTitles: mark.querySelectorAll("title").length };
      });
      assert.deepEqual(said, { title: "The history is cut here: its older commits are not in this Repository.", svgTitles: 0 });

      await $('[data-testid="log-fetch-rest"]').click();

      await notice.waitForDisplayed({ timeout: 30000, reverse: true });
      await browser.waitUntil(async () => (await $$('[data-testid="log-row"]')).length === 2, {
        timeout: 30000,
        timeoutMsg: "the older commit did not come",
      });
    });
  });

  it("keeps the rejected push dialog open while its merge runs, and shows there how it ended", async () => {
    const sandbox = process.env.GIKLI_E2E_SANDBOX;
    const gitconfig = sandboxGitconfig(sandbox);
    const remote = path.join(sandbox, "rejected remote.git");
    const mine = path.join(sandbox, "rejected push");
    const theirs = path.join(sandbox, "rejected theirs");
    const git = (cwd, ...args) => runGit(cwd, gitconfig, ...args);
    const commitFile = (cwd, file) => {
      fs.writeFileSync(path.join(cwd, file), `${file}\n`);
      git(cwd, "add", "--", file);
      commitStaged(cwd, gitconfig, file);
    };
    fs.mkdirSync(remote);
    fs.mkdirSync(mine);
    git(remote, "init", "--quiet", "--bare");
    git(mine, "init", "--quiet");
    // The app's git commits the merge, and the sandbox's global configuration names nobody.
    git(mine, "config", "user.name", "gikli");
    git(mine, "config", "user.email", "gikli@example.com");
    // The app's git and the case's write the same line endings, so the case can abort the merge the app left.
    git(mine, "config", "core.autocrlf", "false");
    commitFile(mine, "first.txt");
    git(mine, "remote", "add", "origin", remote);
    git(mine, "push", "--quiet", "--set-upstream", "origin", "main");
    git(sandbox, "clone", "--quiet", remote, theirs);
    commitFile(theirs, "theirs.txt");
    git(theirs, "push", "--quiet", "origin", "main");
    commitFile(mine, "mine.txt");
    const hold = path.join(sandbox, "hold rejected push");
    const refusal = path.join(sandbox, "refuse rejected push");
    installHoldingPreMergeCommit(mine, gitconfig, hold, refusal);
    const restore = await addProjectFromMenu("open-folder", mine);
    await expectTabInView(mine);
    await restore();

    try {
      await expectRepositoryRoot(mine);
      await $('[data-testid="open-push"]').click();
      const push = $('[data-testid="push-start"]');
      await push.waitForDisplayed({ timeout: 30000 });
      await push.waitForEnabled({ timeout: 30000 });
      await push.click();
      const dialog = $('[data-testid="rejected-push-dialog"]');
      await dialog.waitForDisplayed({ timeout: 30000 });
      const merge = $('[data-testid="rejected-push-merge"]');
      const cancel = $('[data-testid="rejected-push-cancel"]');
      await browser.execute((selector) => {
        window.__e2eDialogCloses = 0;
        document.querySelector(selector).addEventListener("close", () => (window.__e2eDialogCloses += 1));
      }, inTabInView('[data-testid="rejected-push-dialog"]'));

      fs.writeFileSync(hold, "");
      fs.writeFileSync(refusal, "");
      await merge.click();
      await browser.waitUntil(() => fs.existsSync(heldMarker(hold)), { timeout: 30000, timeoutMsg: "the merge did not reach its hook" });

      // Waiting, not disabled: the Cancel of the operation in the dialog's line is the live one, and keeps the focus it has.
      assert.equal(await cancel.getAttribute("aria-disabled"), "true", "Cancel waits while the merge runs");
      // The second Escape is the one the browser would take to close the dialog (#397).
      await browser.keys("Escape");
      await browser.keys("Escape");
      await delay(DIALOG_SETTLE_TIME);
      assert.equal(await dialog.isDisplayed(), true, "Escape leaves the dialog whose merge runs");
      assert.equal(await browser.execute(() => window.__e2eDialogCloses), 0, "the dialog never closed");

      fs.rmSync(hold);

      await $('[data-testid="rejected-push-message"] .message').waitForDisplayed({ timeout: 30000 });
      assert.equal(await cancel.getAttribute("aria-disabled"), null, "Cancel is back once the merge failed");
      // The hook that refused left the merge for the user to commit or abort.
      await runGitPastIndexLock(mine, gitconfig, "merge", "--abort");
      await merge.click();

      await dialog.waitForDisplayed({ timeout: 30000, reverse: true });
      await $('[data-testid="push-dialog"]').waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(git(remote, "rev-parse", "main"), git(mine, "rev-parse", "main"), "the merge was pushed");
    } finally {
      fs.rmSync(hold, { force: true });
      await browser.execute(() => delete window.__e2eDialogCloses);
      // A case that failed halfway leaves the dialogs open, over the tab it closes next.
      for (const testId of ["rejected-push-cancel", "push-cancel"]) {
        const button = $(`[data-testid="${testId}"]`);
        if (await button.isDisplayed()) {
          await button.click().catch((error) => console.warn(`closing ${testId} failed: ${error.message}`));
        }
      }
      await closeTab(mine);
      await expectTabInView(process.env.GIKLI_E2E_REPOSITORY);
    }
  });

  // These come after the cases that assert the exact list of changes, because they add to it.
  describe("in the diff of tracked files", () => {
    before(async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      fs.writeFileSync(inRepository(FIRST_FILE), numberedLines());
      fs.writeFileSync(inRepository(SECOND_FILE), numberedLines());
      fs.writeFileSync(inRepository(LONG_FILE), longLines());
      runGit(repository, gitconfig, "add", "--", FIRST_FILE, SECOND_FILE, LONG_FILE);
      commitStaged(repository, gitconfig, "Files to review");
      changeReviewFiles();
      await (await idleRefresh()).click();
    });

    beforeEach(changeReviewFiles);

    it("goes to the next difference with F7 and to the previous one with Shift+F7", async () => {
      await openDiff(FIRST_FILE);
      await expectCursorOn("line 2 changed");

      await browser.keys([Key.F7]);
      await expectCursorOn("line 15 changed");

      await browser.keys([Key.Shift, Key.F7]);
      await expectCursorOn("line 2 changed");

      await closeDiff();
    });

    it("goes to the next file with F7 after the last difference", async () => {
      await openDiff(FIRST_FILE);
      await browser.keys([Key.F7]);
      await expectCursorOn("line 15 changed");

      await browser.keys([Key.F7]);

      await expectDiffOf(SECOND_FILE);
      await closeDiff();
    });

    it("goes to the next file with Ctrl+Alt+Right and to the previous one with Ctrl+Alt+Left", async () => {
      await openDiff(FIRST_FILE);

      await browser.keys([Key.Ctrl, Key.Alt, Key.ArrowRight]);
      await expectDiffOf(SECOND_FILE);

      await browser.keys([Key.Ctrl, Key.Alt, Key.ArrowLeft]);
      await expectDiffOf(FIRST_FILE);

      await closeDiff();
    });

    it("saves what the user edited on moving to the next file", async () => {
      await openDiff(FIRST_FILE);
      await typeEdit();

      await browser.keys([Key.Ctrl, Key.Alt, Key.ArrowRight]);

      await expectDiffOf(SECOND_FILE);
      assert.ok(fs.readFileSync(inRepository(FIRST_FILE), "utf8").includes("xline 2 changed"), "the edit is not on disk");
      await closeDiff();
    });

    it("stays in the file with the reason and the way to discard the edits when the save on moving fails", async () => {
      const file = inRepository(FIRST_FILE);
      const contentBefore = fs.readFileSync(file);
      await openDiff(FIRST_FILE);
      await typeEdit();
      // After the edit: before it, the view would just read the file again.
      fs.writeFileSync(file, "changed elsewhere\n");

      await browser.keys([Key.Ctrl, Key.Alt, Key.ArrowRight]);

      await expectSaveRefused();
      assert.equal(await $('[data-testid="diff-title"]').getText(), FIRST_FILE);

      // Cancel keeps the edits, and confirming drops them and shows the file as it is on disk.
      await $('[data-testid="diff-discard-edits"]').click();
      await answerQuestion("discardEdits", { confirm: false });
      assert.equal(await $('[data-testid="diff"]').getAttribute("data-edited"), "true", "Cancel keeps the edits");
      await $('[data-testid="diff-discard-edits"]').click();
      await answerQuestion("discardEdits", { confirm: true });
      await browser.waitUntil(async () => (await $('[data-testid="diff"]').getAttribute("data-edited")) !== "true", {
        timeout: 30000,
        timeoutMsg: "the edits were not discarded",
      });
      assert.equal(fs.readFileSync(file, "utf8"), "changed elsewhere\n", "the file on disk stays as it was changed");
      await closeDiff();
      fs.writeFileSync(file, contentBefore);
    });

    it("shows the next file when a file changes on disk during its read", async () => {
      const sandbox = process.env.GIKLI_E2E_SANDBOX;
      const hold = path.join(sandbox, "hold-reads");
      const heldLog = path.join(sandbox, "held-reads");
      const heldReads = () => (fs.existsSync(heldLog) ? fs.readFileSync(heldLog, "utf8").trim().split("\n").length : 0);
      await openDiff(FIRST_FILE);
      // A read under way would count as one of the reads held below, and so would one started by
      // what the watcher has yet to announce of the files written before this case.
      await browser.pause(1000);
      await idleRefresh();
      fs.writeFileSync(hold, "");
      try {
        await browser.keys([Key.Ctrl, Key.Alt, Key.ArrowRight]);
        await browser.waitUntil(() => heldReads() >= 1, { timeout: 30000, timeoutMsg: "the read of the next file did not start" });

        fs.writeFileSync(inRepository("during the read.txt"), "new\n");
        // The read of the next file, and the two the change starts: the changes view and the diff.
        await browser.waitUntil(() => heldReads() >= 3, { timeout: 30000, timeoutMsg: "the change on disk started no read" });
      } finally {
        fs.rmSync(hold, { force: true });
      }

      await expectDiffOf(SECOND_FILE);
      // Whichever read ends last, the view stays on the file the user moved to.
      await idleRefresh();
      await expectDiffStaysOn(SECOND_FILE);
      await closeDiff();
    });

    /**
     * Where the focus is in the diff: the `data-testid` of a control of its header, "head" or "local" for the editor of that side,
     * and null anywhere else.
     */
    const focusStop = () =>
      browser.execute(() => {
        const focused = document.activeElement;
        if (focused?.closest('[data-testid="diff"] .cm-merge-a')) return "head";
        if (focused?.closest('[data-testid="diff"] .cm-merge-b')) return "local";
        return focused?.closest('[data-testid="diff"] header')?.querySelector(":focus")?.dataset.testid ?? null;
      });

    /** The attribute `name` of the local side's editor. */
    const localAttribute = (name) =>
      browser.execute((attribute) => document.querySelector('[data-testid="diff"] .cm-merge-b .cm-content').getAttribute(attribute), name);

    /**
     * Fires on the side "a" (HEAD) or "b" (local) the keydown of a key that WebDriver cannot type, as a layout sends it, and returns
     * whether it was taken.
     */
    const keydownOnSide = (side, init) =>
      browser.execute(
        (which, event) => {
          const down = new KeyboardEvent("keydown", { ...event, bubbles: true, cancelable: true });
          document.querySelector(`[data-testid="diff"] .cm-merge-${which} .cm-content`).dispatchEvent(down);
          return down.defaultPrevented;
        },
        side,
        init,
      );

    const keydownOnLocalSide = (init) => keydownOnSide("b", init);

    const isEdited = async () => (await $('[data-testid="diff"]').getAttribute("data-edited")) === "true";

    const tooltipText = () =>
      browser.execute(() => {
        const shown = document.querySelector('[role="tooltip"]');
        return shown !== null && shown.getClientRects().length > 0 ? shown.querySelector(".tooltip-text").textContent : null;
      });

    it("moves the focus with Tab and Shift+Tab, through the header, the HEAD side and the local side, and changes nothing", async () => {
      const before = fs.readFileSync(inRepository(FIRST_FILE), "utf8");
      await openDiff(FIRST_FILE);
      assert.equal(await focusStop(), "local", "the diff opens on its local side");
      await expectCursorOn("line 2 changed");

      await browser.keys([Key.Tab]);
      assert.notEqual(await focusStop(), "local", "Tab leaves the local side");
      assert.equal(await isEdited(), false, "Tab changes nothing");
      await browser.keys([Key.Shift, Key.Tab]);
      assert.equal(await focusStop(), "local");

      await browser.keys([Key.Shift, Key.Tab]);
      assert.equal(await focusStop(), "head", "Shift+Tab from the local side goes to the HEAD side");

      // The header also holds buttons that do not show, which are no stops.
      const buttons = await browser.execute(() =>
        [...document.querySelectorAll('[data-testid="diff"] header button:not(:disabled)')]
          .filter((button) => button.getClientRects().length > 0)
          .map((button) => button.dataset.testid),
      );
      assert.ok(buttons.includes("diff-next-file") && buttons.includes("diff-close"), buttons.join(", "));
      for (const button of [...buttons].reverse()) {
        await browser.keys([Key.Shift, Key.Tab]);
        assert.equal(await focusStop(), button, "Shift+Tab goes back through the header");
      }
      for (const stop of [...buttons.slice(1), "head", "local"]) {
        await browser.keys([Key.Tab]);
        assert.equal(await focusStop(), stop, "Tab follows the order of the page");
      }

      assert.equal(await isEdited(), false);
      await browser.keys([Key.Escape]);
      await $('[data-testid="diff"]').waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(fs.readFileSync(inRepository(FIRST_FILE), "utf8"), before, "the file is as it was");
    });

    it("indents with Ctrl+] and outdents with Ctrl+[, each undone by Ctrl+Z", async () => {
      await openDiff(FIRST_FILE);
      await expectCursorOn("line 2 changed");

      await browser.keys([Key.Ctrl, "]"]);
      await expectCursorOn("  line 2 changed");
      await browser.keys([Key.Ctrl, "z"]);
      await expectCursorOn("line 2 changed");

      await browser.keys([Key.Ctrl, "]"]);
      await expectCursorOn("  line 2 changed");
      // Past the time within which the history joins two edits of a line into one step to undo.
      await browser.pause(1000);
      await browser.keys([Key.Ctrl, "["]);
      await expectCursorOn("line 2 changed");
      await browser.keys([Key.Ctrl, "z"]);
      await expectCursorOn("  line 2 changed");
      await browser.keys([Key.Ctrl, "z"]);
      await expectCursorOn("line 2 changed");
      assert.equal(await isEdited(), false);

      await closeDiff();
    });

    // A layout that types the brackets with AltGr sends them as Ctrl+Alt, so those cannot be the shortcut (#358).
    it("indents with Ctrl and the key where a US keyboard has a bracket, and leaves the brackets AltGr types to be typed", async () => {
      await openDiff(FIRST_FILE);
      await expectCursorOn("line 2 changed");

      // The Spanish layout: these two keys type + and `, and ] and [ with AltGr.
      assert.equal(await keydownOnLocalSide({ key: "+", code: "BracketRight", keyCode: 187, ctrlKey: true }), true);
      await expectCursorOn("  line 2 changed");
      assert.equal(await keydownOnLocalSide({ key: "`", code: "BracketLeft", keyCode: 186, ctrlKey: true }), true);
      await expectCursorOn("line 2 changed");

      // The Swedish layout: the key where a US keyboard has [ types å, with the virtual key that keyboard gives ].
      await keydownOnLocalSide({ key: "+", code: "BracketRight", keyCode: 187, ctrlKey: true });
      await expectCursorOn("  line 2 changed");
      assert.equal(await keydownOnLocalSide({ key: "\u00e5", code: "BracketLeft", keyCode: 221, ctrlKey: true }), true);
      await expectCursorOn("line 2 changed");

      // The Spanish layout types \ with AltGr too, on the key left of 1, which CodeMirror binds with Ctrl+Alt to reindent.
      for (const [key, code, keyCode] of [
        ["]", "BracketRight", 187],
        ["[", "BracketLeft", 186],
        ["\\", "Backquote", 220],
      ]) {
        assert.equal(await keydownOnLocalSide({ key, code, keyCode, ctrlKey: true, altKey: true }), false, `AltGr types ${key}`);
      }
      await expectCursorOn("line 2 changed");
      assert.equal(await isEdited(), false);

      await closeDiff();
    });

    it("names the indent shortcut on the local side, in a tooltip that Tab brings and opening the diff does not", async () => {
      await openDiff(FIRST_FILE);
      // The pointer may rest on the local side or on the title, which have tooltips of their own.
      await $('[data-testid="diff-head-label"]').moveTo();
      const shortcuts = "Indent (Ctrl+]) or outdent (Ctrl+[)\nShow the unchanged lines next to the cursor (Ctrl+=)";
      assert.equal(await localAttribute("title"), shortcuts);
      assert.equal(await localAttribute("aria-keyshortcuts"), "Control+] Control+[ Control+=");
      // Past the tooltip's delay.
      await browser.pause(1000);
      assert.equal(await tooltipText(), null, "opening the diff brings no tooltip");

      await browser.keys([Key.Shift, Key.Tab]);
      await browser.keys([Key.Tab]);
      await browser.waitUntil(async () => (await tooltipText()) === shortcuts, {
        timeout: 30000,
        timeoutMsg: "Tab to the local side brought no tooltip",
      });
      // The editor is as tall as its file, so the tooltip goes under the label of its side.
      const gap = await browser.execute(
        () =>
          document.querySelector('[role="tooltip"]').getBoundingClientRect().top -
          document.querySelector('[data-testid="diff-local-label"]').getBoundingClientRect().bottom,
      );
      assert.ok(gap >= 0 && gap <= 16, `the tooltip is ${gap} px under the label of the local side`);
      // It covers lines of the editor, so it goes as soon as the user works in it.
      await browser.keys([Key.ArrowRight]);
      assert.equal(await tooltipText(), null, "a key in the editor takes the tooltip away");

      // WebKitGTK names Shift+Tab by its code alone, which WebDriver on Windows cannot send.
      await browser.execute(() => {
        const side = (which) => document.querySelector(`[data-testid="diff"] .cm-merge-${which} .cm-content`);
        side("a").focus();
        document.activeElement.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Unidentified", code: "Tab", shiftKey: true, bubbles: true }),
        );
        side("b").focus();
      });
      await browser.waitUntil(async () => (await tooltipText()) !== null, {
        timeout: 30000,
        timeoutMsg: "Shift+Tab to the local side brought no tooltip",
      });

      await closeDiff();
    });

    it("names no indent shortcut on a read-only local side, where Tab moves the focus and Ctrl+= still shows lines", async () => {
      // git reads Latin-1, and gikli edits UTF-8 only.
      const latin1 = Buffer.from(`caf\u00e9\n${numberedLines(2)}`, "latin1");
      fs.writeFileSync(inRepository(FIRST_FILE), latin1);
      await openDiff(FIRST_FILE);
      assert.match(await $('[data-testid="diff-local-label"]').getText(), /read-only/);
      await $('[data-testid="diff-head-label"]').moveTo();
      assert.equal(await localAttribute("title"), "Show the unchanged lines next to the cursor (Ctrl+=)");
      assert.equal(await localAttribute("aria-keyshortcuts"), "Control+=");
      assert.equal(await focusStop(), "local");

      await browser.keys([Key.Ctrl, "]"]);
      await browser.keys([Key.Ctrl, "["]);
      await keydownOnLocalSide({ key: "+", code: "BracketRight", keyCode: 187, ctrlKey: true });
      assert.equal(await isEdited(), false, "the shortcuts change nothing");

      // Down to the line right above the folded row, past the line the Latin-1 file adds.
      for (let press = 0; press < 6; press++) {
        await browser.keys([Key.ArrowDown]);
      }
      await expectCursorOn("line 6");
      await expectFoldedRows([["14 unchanged lines"], ["14 unchanged lines"]]);
      await browser.keys([Key.Ctrl, "="]);
      await expectFoldedRows([[], []]);
      await browser.keys([Key.Tab]);
      assert.notEqual(await focusStop(), "local", "Tab leaves a read-only local side");

      await closeDiff();
      assert.ok(fs.readFileSync(inRepository(FIRST_FILE)).equals(latin1), "the file is as it was");
    });

    it("keeps its capsules where they are for a short path, a long one and a file that cannot be saved", async () => {
      const place = async (testId) => (await $(`[data-testid="${testId}"]`).getLocation("x"));
      const folder = "a-folder-with-a-long-name-for-the-title-to-wrap-in";
      const long = `${folder}/another-folder-with-a-long-name/and-a-third-folder-with-a-long-name/a-file-with-a-long-name.txt`;
      try {
        await openDiff(FIRST_FILE);
        const short = { next: await place("diff-next-file"), save: await place("diff-save") };
        assert.equal(await $('[data-testid="diff-save"]').isDisplayed(), true, "Save is there while the file can be saved");
        await closeDiff();

        fs.mkdirSync(path.dirname(inRepository(long)), { recursive: true });
        fs.writeFileSync(inRepository(long), numberedLines());
        await readChangesAgain();
        await openDiff(long);
        assert.equal(await place("diff-next-file"), short.next, "Next File does not move with the path");
        assert.equal(await place("diff-save"), short.save, "nor does Save");
        await closeDiff();

        // git reads Latin-1, and gikli edits UTF-8 only.
        fs.writeFileSync(inRepository(FIRST_FILE), Buffer.from(`caf\u00e9\n${numberedLines(2)}`, "latin1"));
        await openDiff(FIRST_FILE);
        assert.match(await $('[data-testid="diff-local-label"]').getText(), /read-only/);
        assert.equal(await $('[data-testid="diff-save"]').isDisplayed(), false, "Save gives way where the file cannot be saved");
        assert.equal(await place("diff-next-file"), short.next, "its capsule keeps its place, so Next File does not move");
        assert.equal(await $('[data-testid="diff-next-file"]').getAttribute("aria-keyshortcuts"), "Control+Alt+ArrowRight", "Next File says its key");
        assert.equal(await $('[data-testid="diff-next-file"]').getAttribute("aria-label"), "Next File", "and its name, as it shows no word");
        await closeDiff();
      } finally {
        fs.rmSync(inRepository(folder), { recursive: true, force: true });
      }
    });

    /** The text of the rows in place of folded lines, those of the HEAD side and those of the local side. */
    const foldedRows = () =>
      browser.execute(() =>
        ["a", "b"].map((side) =>
          [...document.querySelectorAll(`[data-testid="diff"] .cm-merge-${side} [data-testid="diff-collapsed-lines"]`)].map(
            (row) => row.textContent,
          ),
        ),
      );

    /**
     * Waits for the folded rows of both sides to be `expected`: CodeMirror draws the side that did not take a key, a click or the
     * cursor in a later frame.
     */
    const expectFoldedRows = async (expected) => {
      await browser
        .waitUntil(async () => isDeepStrictEqual(await foldedRows(), expected), { timeout: 30000 })
        // The assertion below says what the rows were.
        .catch(() => {});
      assert.deepEqual(await foldedRows(), expected);
    };

    /** The folded rows of each side of the diff of {@link LONG_FILE} with line 100 changed. */
    const LONG_FOLDS = ["95 unchanged lines", "96 unchanged lines"];

    /** Where the line of the cursor is on screen. */
    const cursorLineTop = () =>
      browser.execute(() => {
        const node = document.getSelection().focusNode;
        return (node instanceof Element ? node : node.parentElement).closest(".cm-line").getBoundingClientRect().top;
      });

    const assertCursorLineAt = async (top) => {
      // Past the frame in which CodeMirror measures the lines brought back.
      await browser.pause(200);
      const now = await cursorLineTop();
      assert.ok(Math.abs(now - top) <= 1, `the cursor's line moved from ${top} to ${now}`);
    };

    /** The first row in place of folded lines on the side "a" (HEAD) or "b" (local). */
    const foldedRow = (side) => $(`[data-testid="diff"] .cm-merge-${side} [data-testid="diff-collapsed-lines"]`);

    /** The line of the side "a" (HEAD) or "b" (local) that reads `text`. */
    const lineOf = async (side, text) =>
      $(
        await browser.execute(
          (which, wanted) =>
            [...document.querySelectorAll(`[data-testid="diff"] .cm-merge-${which} .cm-line`)].find((line) => line.textContent === wanted),
          side,
          text,
        ),
      );

    const expandButton = () => $('[data-testid="diff-expand-unchanged"]');

    /** Shift+Tab, from the local side back through the page, until the focus is on `stop`. */
    const shiftTabTo = async (stop) => {
      for (let press = 0; press < 12 && (await focusStop()) !== stop; press++) {
        await browser.keys([Key.Shift, Key.Tab]);
      }
      assert.equal(await focusStop(), stop);
    };

    describe("with unchanged lines folded away", () => {
      beforeEach(async () => {
        fs.writeFileSync(inRepository(LONG_FILE), longLines(100));
        await readChangesAgain();
      });

      // Back to the file as committed, so that it is no change for the other cases.
      afterEach(() => fs.writeFileSync(inRepository(LONG_FILE), longLines()));

      it("brings back the folded region beside the cursor with Ctrl+= and Ctrl+NumPad+, on both sides, and none from elsewhere", async () => {
        await openDiff(LONG_FILE);
        await expectCursorOn("line 100 changed");
        await expectFoldedRows([LONG_FOLDS, LONG_FOLDS]);

        await browser.keys([Key.Ctrl, "="]);
        assert.deepEqual(await foldedRows(), [LONG_FOLDS, LONG_FOLDS], "no folded row touches the cursor's line");

        for (let press = 0; press < 4; press++) {
          await browser.keys([Key.ArrowUp]);
        }
        await expectCursorOn("line 96");
        let top = await cursorLineTop();
        await browser.keys([Key.Ctrl, "="]);
        await expectFoldedRows([["96 unchanged lines"], ["96 unchanged lines"]]);
        await assertCursorLineAt(top);

        for (let press = 0; press < 8; press++) {
          await browser.keys([Key.ArrowDown]);
        }
        await expectCursorOn("line 104");
        top = await cursorLineTop();
        await browser.keys([Key.Ctrl, Key.Add]);
        await expectFoldedRows([[], []]);
        await assertCursorLineAt(top);
        assert.equal(await expandButton().isEnabled(), false);
        assert.equal(await isEdited(), false, "the keys change nothing");

        await closeDiff();
      });

      it("takes the key by what it types and by where a US keyboard has =, on the HEAD side too, and leaves AltGr alone", async () => {
        await openDiff(LONG_FILE);
        const keydownOnHeadSide = (init) => keydownOnSide("a", init);
        assert.equal(await $('[data-testid="diff"] .cm-merge-a .cm-content').getAttribute("aria-keyshortcuts"), "Control+=");

        assert.equal(await keydownOnHeadSide({ key: "=", code: "Digit0", ctrlKey: true, altKey: true }), false, "AltGr types =");
        await expectFoldedRows([LONG_FOLDS, LONG_FOLDS]);

        // The Spanish layout: the key where a US keyboard has = types an inverted exclamation mark.
        await (await lineOf("a", "line 96")).click();
        assert.equal(await keydownOnHeadSide({ key: "\u00a1", code: "Equal", keyCode: 221, ctrlKey: true }), true);
        await expectFoldedRows([["96 unchanged lines"], ["96 unchanged lines"]]);

        // And = is Shift+0 there.
        await (await lineOf("a", "line 104")).click();
        assert.equal(await keydownOnHeadSide({ key: "=", code: "Digit0", keyCode: 48, ctrlKey: true, shiftKey: true }), true);
        await expectFoldedRows([[], []]);
        // CodeMirror draws only the rows near what shows, so the button says that no region is left anywhere.
        assert.equal(await expandButton().isEnabled(), false);

        await closeDiff();
      });

      it("shows every unchanged line with Expand Unchanged Lines, which leaves the focus in the local side", async () => {
        await openDiff(LONG_FILE);
        await expectCursorOn("line 100 changed");
        // Before the focus leaves the editor, and with it the selection this reads.
        const top = await cursorLineTop();
        assert.equal(await expandButton().isEnabled(), true);
        await shiftTabTo("diff-expand-unchanged");
        await browser.keys([Key.Shift, Key.Tab]);
        assert.equal(await focusStop(), "diff-next-difference");
        await browser.keys([Key.Tab]);
        await browser.keys([Key.Tab]);
        assert.equal(await focusStop(), "diff-previous-file");
        await browser.keys([Key.Shift, Key.Tab]);

        await browser.keys([Key.Enter]);

        await expectFoldedRows([[], []]);
        assert.equal(await expandButton().isEnabled(), false);
        assert.equal(await focusStop(), "local");
        await expectCursorOn("line 100 changed");
        await assertCursorLineAt(top);
        assert.equal(await isEdited(), false, "Enter on the button types nothing");

        await closeDiff();
      });

      it("brings back a folded region on a click, and names the key in its tooltip", async () => {
        await openDiff(LONG_FILE);
        assert.equal(await expandButton().isEnabled(), true, "the diff drawn again has folded regions");
        // From the text of the local side, whose own tooltip the row's takes over from.
        await (await lineOf("b", "line 97")).moveTo();
        await foldedRow("b").moveTo();
        await browser.waitUntil(async () => (await tooltipText()) === "Show these lines (Ctrl+=)", {
          timeout: 30000,
          timeoutMsg: "the folded row showed no tooltip",
        });

        await $$('[data-testid="diff"] .cm-merge-a [data-testid="diff-collapsed-lines"]')[1].click();
        await expectFoldedRows([["95 unchanged lines"], ["95 unchanged lines"]]);
        assert.equal(await expandButton().isEnabled(), true);
        await foldedRow("b").click();
        await expectFoldedRows([[], []]);
        assert.equal(await expandButton().isEnabled(), false);

        await closeDiff();
      });
    });

    it("disables Expand Unchanged Lines in a diff with no folded region", async () => {
      fs.writeFileSync(inRepository(FIRST_FILE), numberedLines(3, 8, 13, 18));
      await openDiff(FIRST_FILE);
      await expectFoldedRows([[], []]);
      assert.equal(await expandButton().isEnabled(), false);
      await closeDiff();
    });

    it("stops Tab on the Conflict tag of a file in conflict, which shows its tooltip", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const blob = runGit(repository, gitconfig, "rev-parse", `HEAD:${FIRST_FILE}`).trim();
      // The file in the index as git leaves a conflict, with no merge to end once the case is over.
      const stages = [1, 2, 3].map((stage) => `100644 ${blob} ${stage}\t${FIRST_FILE}\n`).join("");
      const conflicted = spawnSync("git", ["update-index", "--index-info"], {
        cwd: repository,
        env: sandboxGitEnvironment(gitconfig),
        input: `0 ${"0".repeat(40)}\t${FIRST_FILE}\n${stages}`,
      });
      assert.equal(conflicted.status, 0, String(conflicted.stderr));
      try {
        fs.writeFileSync(inRepository(FIRST_FILE), `<<<<<<< ours\nours\n=======\ntheirs\n>>>>>>> theirs\n${numberedLines()}`);
        await readChangesAgain();
        await openDiff(FIRST_FILE);

        await shiftTabTo("diff-conflict");
        await browser.waitUntil(async () => /the outlined blocks on the local side/.test((await tooltipText()) ?? ""), {
          timeout: 30000,
          timeoutMsg: "the Conflict tag showed no tooltip",
        });
        assert.notEqual(
          await browser.execute(() => getComputedStyle(document.activeElement).outlineStyle),
          "none",
          "the tag shows the focus ring",
        );
        await browser.keys([Key.Tab]);
        assert.equal(await focusStop(), "diff-previous-difference", "the tag comes right before Previous Difference");

        // Resolved outside while the tag has the focus: the tag goes, and the focus stays in the diff, where Escape closes it.
        await browser.keys([Key.Shift, Key.Tab]);
        assert.equal(await focusStop(), "diff-conflict");
        fs.writeFileSync(inRepository(FIRST_FILE), `resolved\n${numberedLines()}`);
        await $('[data-testid="diff-conflict"]').waitForDisplayed({ timeout: 30000, reverse: true });
        assert.equal(await focusStop(), "local");
        await browser.keys([Key.Escape]);
        // The first Escape may only hide the tooltip the focus brought.
        if (await $('[data-testid="diff"]').isDisplayed()) {
          await browser.keys([Key.Escape]);
        }
        await $('[data-testid="diff"]').waitForDisplayed({ timeout: 30000, reverse: true });
      } finally {
        await runGitPastIndexLock(repository, gitconfig, "reset", "--quiet", "--", FIRST_FILE);
      }
    });

    // On Linux, WebKitGTK's WebDriver does not scroll a row into view before the double-click.
    it("opens the diff of a file whose row starts below the window", async () => {
      await showChanges();
      const row = `[data-testid="change"][data-path="${FIRST_FILE}"]`;
      await $(row).waitForDisplayed({ timeout: 30000 });
      // Room over the changes taller than the window pushes them below it, whatever the layout caps them at.
      const belowWindow = await browser.execute((selector) => {
        const changes = document.querySelector('[data-testid="changes"]');
        changes.style.marginTop = "150vh";
        document.querySelector(".window-body").scrollTop = 0;
        // The changes scroll in their card too, which an earlier case may have left scrolled.
        changes.closest(".changes-scroll").scrollTop = 0;
        return document.querySelector(selector).getBoundingClientRect().top - window.innerHeight;
      }, row);
      try {
        assert.ok(belowWindow >= 0, `the row starts ${-belowWindow} px above the bottom of the window`);

        await openDiff(FIRST_FILE);

        await closeDiff();
      } finally {
        await browser.execute(() => {
          document.querySelector('[data-testid="changes"]').style.removeProperty("margin-top");
        });
      }
    });
  });

  // After the cases that count on which Changelist is active.
  describe("with a Changelist the user created", () => {
    /** A file git tracks, as a new file git does not track goes to Unversioned Files. */
    const STAGED_FILE = "for the new changelist.txt";

    /** The selector of the Changelist called `name`. */
    const changelist = (name) => `[data-testid="changelist"][data-name="${name}"]`;

    /** Waits for the Changelist called `name` to be the Active changelist. */
    async function expectActive(name) {
      await browser.waitUntil(async () => (await $(changelist(name)).getAttribute("data-active")) === "true", {
        timeout: 30000,
        timeoutMsg: `${name} did not become active`,
      });
    }

    /** The `data-testid` of the element with the focus. */
    const focusedTestId = () => browser.execute(() => document.activeElement?.dataset.testid);

    /** Clicks the button `testId` of the Changelist called `name`, once no read can draw it again. */
    async function clickInChangelist(name, testId) {
      await idleRefresh();
      await $(`${changelist(name)} [data-testid="${testId}"]`).click();
    }

    /** Waits for the Changelist called `name` to show the change at `file`. */
    async function expectChangeIn(name, file) {
      await $(`${changelist(name)} [data-testid="change"][data-path="${file}"]`).waitForDisplayed({ timeout: 30000 });
    }

    /**
     * Opens the context menu of what `selector` finds with a right-click. On Linux it fires the event
     * the click would: after a right-click from WebKitWebDriver, whatever the element, every key it
     * types for the rest of the session loses Shift, so "Moved" reaches the field as "moved" and a
     * path to clone as "7tmp7...". WebKitWebDriver's right-click also clicks the element: on a branch
     * in the branch selector it checks the branch out, and the selector closes with the menu in it.
     */
    async function openContextMenu(selector) {
      const target = await $(selector);
      await target.waitForDisplayed({ timeout: 30000 });
      if (process.platform !== "linux") {
        await target.click({ button: "right" });
        return;
      }
      await browser.execute((targetSelector) => {
        const element = document.querySelector(targetSelector);
        const { left, top, width, height } = element.getBoundingClientRect();
        const center = { clientX: left + width / 2, clientY: top + height / 2 };
        element.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, ...center }));
      }, selector);
    }

    it("creates a Changelist, sets it active, and a new change goes to it", async () => {
      await $('[data-testid="new-changelist"]').click();
      await $('[data-testid="changelist-form-name"]').setValue("Feature");
      await $('[data-testid="changelist-form-description"]').setValue("Work for the smoke test");
      await $('[data-testid="changelist-form-submit"]').click();
      await $(changelist("Feature")).waitForDisplayed({ timeout: 30000 });
      assert.equal(await $(`${changelist("Feature")} [data-testid="changelist-description"]`).getText(), "Work for the smoke test");

      await clickInChangelist("Feature", "set-active-changelist");
      await expectActive("Feature");

      fs.writeFileSync(inRepository(STAGED_FILE), "new\n");
      runGit(process.env.GIKLI_E2E_REPOSITORY, sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX), "add", "--", STAGED_FILE);
      await (await idleRefresh()).click();
      await expectChangeIn("Feature", STAGED_FILE);
    });

    it("renames a Changelist, and deleting it, once confirmed, moves its changes to the Active changelist", async () => {
      assert.equal(await $(`${changelist("Feature")} [data-testid="delete-changelist"]`).isExisting(), false);

      await clickInChangelist("Feature", "rename-changelist");
      await $('[data-testid="changelist-form-name"]').setValue("Renamed");
      await $('[data-testid="changelist-form-submit"]').click();
      await $(changelist("Renamed")).waitForDisplayed({ timeout: 30000 });

      await clickInChangelist("Changes", "set-active-changelist");
      await expectActive("Changes");
      await clickInChangelist("Renamed", "comment-changelist");
      await $('[data-testid="changelist-form-comment"]').setValue("Add the renamed feature");
      await $('[data-testid="changelist-form-submit"]').click();
      const comment = $(`${changelist("Renamed")} [data-testid="changelist-comment"]`);
      await comment.waitForDisplayed({ timeout: 30000 });

      await clickInChangelist("Renamed", "delete-changelist");
      await answerQuestion("deleteChangelist", { confirm: false });

      assert.equal(await comment.getText(), "Add the renamed feature");
      assert.deepEqual(
        await browser.execute(() => [
          document.activeElement?.getAttribute("aria-label"),
          document.activeElement?.closest('[data-testid="changelist"]')?.dataset.name,
        ]),
        ["Delete Renamed…", "Renamed"],
        "Cancel leaves the focus on the Delete button",
      );

      await clickInChangelist("Renamed", "delete-changelist");
      await answerQuestion("deleteChangelist", { confirm: true });

      await $(changelist("Renamed")).waitForDisplayed({ timeout: 30000, reverse: true });
      await expectChangeIn("Changes", STAGED_FILE);
    });

    it("moves a selected change to a new Changelist from the menu, which becomes active", async () => {
      await idleRefresh();
      await openContextMenu(`${changelist("Changes")} [data-testid="change"][data-path="${STAGED_FILE}"]`);
      await $('[data-testid="move-to-another-changelist"]').click();
      // With one Changelist, the only place to go is a new one, so the form starts on its name.
      await $('[data-testid="move-form-name"]').waitForDisplayed({ timeout: 30000 });
      assert.equal(await focusedTestId(), "move-form-name");
      await $('[data-testid="move-form-name"]').setValue("Moved");
      await $('[data-testid="move-form-make-active"]').click();
      await $('[data-testid="move-form-submit"]').click();

      await expectChangeIn("Moved", STAGED_FILE);
      await expectActive("Moved");
    });

    it("moves a change to another Changelist by dragging it", async () => {
      await idleRefresh();
      const row = `${changelist("Moved")} [data-testid="change"][data-path="${STAGED_FILE}"]`;
      assert.equal(await $(row).getAttribute("draggable"), "true");
      // tauri-driver speaks classic WebDriver, whose mouse does not start an HTML drag.
      await browser.execute(
        (rowSelector, listSelector) => {
          const dataTransfer = new DataTransfer();
          const fire = (target, type) => target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
          const row = document.querySelector(rowSelector);
          const list = document.querySelector(listSelector);
          fire(row, "dragstart");
          fire(list, "dragover");
          fire(list, "drop");
          fire(row, "dragend");
        },
        row,
        changelist("Changes"),
      );

      await expectChangeIn("Changes", STAGED_FILE);
    });

    it("says in a band how many of its files are ticked, and keeps the focus on a Changelist set active (#568)", async () => {
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const files = ["ticked in the band.txt", "unticked in the band.txt"];
      for (const file of files) {
        fs.writeFileSync(inRepository(file), "new\n");
      }
      runGit(process.env.GIKLI_E2E_REPOSITORY, gitconfig, "add", "--", ...files);
      await (await idleRefresh()).click();
      for (const file of files) {
        await expectChangeIn("Moved", file);
      }
      const count = $(`${changelist("Moved")} [data-testid="change-group-count"]`);
      assert.equal(await count.getText(), "2 files");

      await $(`${changelist("Moved")} [data-testid="change"][data-path="${files[1]}"] [data-testid="commit-tick"]`).click();

      assert.equal(await count.getText(), "1 of 2 files");

      // By the keyboard, as a click does not focus a button in every WebKit.
      await idleRefresh();
      await browser.execute((selector) => document.querySelector(selector).focus(), `${changelist("Changes")} [data-testid="set-active-changelist"]`);
      await browser.keys([Key.Enter]);
      await expectActive("Changes");
      // Set active is gone from its band, so the focus is on the first action it still has.
      await browser.waitUntil(async () => (await focusedTestId()) === "rename-changelist", {
        timeout: 30000,
        timeoutMsg: "the focus did not stay on the actions of the Changelist set active",
      });
      assert.equal(await browser.execute(() => document.activeElement.closest('[data-testid="changelist"]')?.dataset.name), "Changes");

      // Back as the cases after this one expect.
      await clickInChangelist("Moved", "set-active-changelist");
      await expectActive("Moved");
      runGit(process.env.GIKLI_E2E_REPOSITORY, gitconfig, "reset", "--quiet", "--", ...files);
      for (const file of files) {
        fs.rmSync(inRepository(file));
      }
      await (await idleRefresh()).click();
      await $(`[data-testid="change"][data-path="${files[0]}"]`).waitForExist({ timeout: 30000, reverse: true });
      await $(`[data-testid="change"][data-path="${files[1]}"]`).waitForExist({ timeout: 30000, reverse: true });
    });

    it("gives the focus back to the row as drawn now, when a read drew the rows again under its menu (#471)", async () => {
      const arrived = "arrives under an open menu.txt";
      const row = `${changelist("Changes")} [data-testid="change"][data-path="${STAGED_FILE}"]`;
      await idleRefresh();
      await openContextMenu(row);
      await $('[data-testid="change-menu"]').waitForDisplayed({ timeout: 30000 });
      fs.writeFileSync(inRepository(arrived), "new\n");
      await $(`[data-testid="change"][data-path="${arrived}"]`).waitForDisplayed({ timeout: 30000 });

      await browser.keys([Key.Escape]);

      await $('[data-testid="change-menu"]').waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(await browser.execute(() => document.activeElement?.dataset.path ?? null), STAGED_FILE);
      fs.rmSync(inRepository(arrived));
      await $(`[data-testid="change"][data-path="${arrived}"]`).waitForExist({ timeout: 30000, reverse: true });
    });

    it("offers the Changelists to move to in a list inside the dialog, where Escape closes the list alone", async () => {
      await idleRefresh();
      await openContextMenu(`${changelist("Changes")} [data-testid="change"][data-path="${STAGED_FILE}"]`);
      await $('[data-testid="move-to-another-changelist"]').click();
      const target = $('[data-testid="move-form-target"]');
      await target.waitForDisplayed({ timeout: 30000 });
      assert.equal(await focusedTestId(), "move-form-target");
      const chosen = await target.getValue();
      assert.equal(await $('[data-testid="move-form-name"]').isDisplayed(), false, "the form is on a Changelist there is");

      await browser.keys(["Enter"]);
      const list = $('[data-testid="move-form"] [data-testid="select-list"]');
      await list.waitForDisplayed({ timeout: 30000 });
      await browser.keys(["End"]);
      await browser.keys([Key.Escape]);
      await expectSelectClosed();
      assert.equal(await $('[data-testid="move-form"]').isDisplayed(), true, "Escape closed the list alone");
      assert.equal(await target.getValue(), chosen);
      assert.equal(await focusedTestId(), "move-form-target");

      // New Changelist… is the last option, and needs a name.
      await browser.keys([" "]);
      await list.waitForDisplayed({ timeout: 30000 });
      await browser.keys(["End", "Enter"]);
      await expectSelectClosed();
      await $('[data-testid="move-form-name"]').waitForDisplayed({ timeout: 30000 });

      await chooseInSelect("move-form-target", chosen);
      await $('[data-testid="move-form-name"]').waitForDisplayed({ timeout: 30000, reverse: true });

      // With the list closed, Escape does what Cancel does.
      await browser.keys([Key.Escape]);
      await $('[data-testid="move-form"]').waitForDisplayed({ timeout: 30000, reverse: true });
    });

    it("keeps a comment on a Changelist, saved with Ctrl+Enter from the comment, where Enter adds a line", async () => {
      await clickInChangelist("Moved", "comment-changelist");
      const field = $('[data-testid="changelist-form-comment"]');
      await field.waitForDisplayed({ timeout: 30000 });
      assert.equal(await focusedTestId(), "changelist-form-comment");
      // WebKitWebDriver drops characters typed one key at a time, so the text goes in with setValue.
      await field.setValue("Add the feature");
      await browser.keys([Key.Enter]);
      assert.equal(await field.getValue(), "Add the feature\n");
      assert.equal(await $('[data-testid="changelist-form"]').isDisplayed(), true, "Enter adds a line and saves nothing");
      await browser.keys([Key.Backspace]);
      await browser.keys([Key.Ctrl, Key.Enter]);
      await $('[data-testid="changelist-form"]').waitForDisplayed({ timeout: 30000, reverse: true });

      const comment = $(`${changelist("Moved")} [data-testid="changelist-comment"]`);
      await comment.waitForDisplayed({ timeout: 30000 });
      assert.equal(await comment.getText(), "Add the feature");
    });

    it("adds an Unversioned File from the menu, and rolls it back only after the list is confirmed", async () => {
      const file = "added and rolled back.txt";
      fs.writeFileSync(inRepository(file), "new\n");
      await (await idleRefresh()).click();

      await openContextMenu(`[data-testid="unversioned-files"] [data-testid="change"][data-path="${file}"]`);
      await $('[data-testid="add-to-git"]').click();
      await expectChangeIn("Moved", file);

      await idleRefresh();
      await openContextMenu(`${changelist("Moved")} [data-testid="change"][data-path="${file}"]`);
      await $('[data-testid="rollback-changes"]').click();
      await $(`[data-testid="rollback-file"][data-path="${file}"]`).waitForDisplayed({ timeout: 30000 });
      assert.ok(fs.existsSync(inRepository(file)), "nothing goes before the user confirms");

      await $('[data-testid="rollback-delete-added"]').click();
      await $('[data-testid="rollback-confirm"]').click();

      await $(`[data-testid="change"][data-path="${file}"]`).waitForDisplayed({ timeout: 30000, reverse: true });
      assert.ok(!fs.existsSync(inRepository(file)), "its local copy goes with it");
    });

    it("commits the Active changelist from the panel beside the changes, once it knows who is committing", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const file = "committed from the panel.txt";
      fs.writeFileSync(inRepository(file), "new\n");
      runGit(repository, gitconfig, "add", "--", file);
      await (await idleRefresh()).click();
      await expectChangeIn("Moved", file);

      const tick = (path) => $(`[data-testid="change"][data-path="${path}"] [data-testid="commit-tick"]`);
      await browser.waitUntil(async () => (await tick(file).isExisting()) && tick(file).isSelected(), {
        timeout: 30000,
        timeoutMsg: "the file of the Active changelist was not ticked",
      });
      assert.equal(await tick(STAGED_FILE).isSelected(), false);
      await browser.waitUntil(async () => (await $('[data-testid="commit-message"]').getValue()) === "Add the feature", {
        timeout: 30000,
        timeoutMsg: "the message was not pre-filled from the comment of the Changelist",
      });

      await $('[data-testid="commit-message"]').setValue("Commit from the panel");
      await $('[data-testid="commit-submit"]').click();
      await $('[data-testid="commit-identity-name"]').waitForDisplayed({ timeout: 30000 });
      assert.equal(runGit(repository, gitconfig, "rev-list", "--count", "HEAD"), "1\n", "nothing is committed before the answer");

      await $('[data-testid="commit-identity-name"]').setValue("Smoke");
      await $('[data-testid="commit-identity-email"]').setValue("smoke@example.com");
      await $('[data-testid="commit-identity-save"]').click();

      await $(`[data-testid="change"][data-path="${file}"]`).waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(runGit(repository, gitconfig, "log", "-1", "--format=%s|%an"), "Commit from the panel|Smoke\n");
      // The watcher can show the changes after the commit before the panel reads the setting that clears the message.
      await browser.waitUntil(async () => (await $('[data-testid="commit-message"]').getValue()) === "", {
        timeout: 30000,
        timeoutMsg: "the message was not cleared after the commit",
      });
    });

    it("keeps the message after a commit when the option to clear it is off", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const setting = await showSetting("clear-commit-message-after-commit");
      assert.equal(await setting.isSelected(), true);
      await setting.click();

      const file = "committed with the message kept.txt";
      fs.writeFileSync(inRepository(file), "new\n");
      runGit(repository, gitconfig, "add", "--", file);
      await (await idleRefresh()).click();
      await expectChangeIn("Moved", file);
      const message = $('[data-testid="commit-message"]');
      await browser.waitUntil(async () => (await message.getValue()) === "Add the feature", {
        timeout: 30000,
        timeoutMsg: "the message was not pre-filled from the comment of the Changelist",
      });

      // Ctrl+Enter in the message commits, as Commit does, and never pushes.
      await message.click();
      await browser.keys([Key.Ctrl, Key.Enter]);

      await $(`[data-testid="change"][data-path="${file}"]`).waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(runGit(repository, gitconfig, "log", "-1", "--format=%s"), "Add the feature\n");
      assert.equal(await message.getValue(), "Add the feature");
      // A push after the commit would open the push dialog or say how it went in the panel, once the core answers it.
      await browser.pause(1000);
      assert.equal(await $('[data-testid="push-dialog"]').isDisplayed(), false, "Commit and Push did not run");
      assert.equal(await $('[data-testid="commit-result"]').getText(), "", "Commit and Push did not run");
      await toggleSetting("clear-commit-message-after-commit");
    });

    it("amends the last commit from the panel, starting from its message", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const message = $('[data-testid="commit-message"]');
      const amend = $('[data-testid="commit-amend"]');
      const commitNew = async (file) => {
        fs.writeFileSync(inRepository(file), "new\n");
        runGit(repository, gitconfig, "add", "--", file);
        await (await idleRefresh()).click();
        await expectChangeIn("Moved", file);
      };

      const first = "committed before the amend.txt";
      await commitNew(first);
      await message.setValue("To be amended");
      await $('[data-testid="commit-submit"]').click();
      await $(`[data-testid="change"][data-path="${first}"]`).waitForDisplayed({ timeout: 30000, reverse: true });
      const commits = runGit(repository, gitconfig, "rev-list", "--count", "HEAD");

      const second = "amended from the panel.txt";
      await commitNew(second);
      await browser.waitUntil(async () => (await message.getValue()) === "Add the feature", {
        timeout: 30000,
        timeoutMsg: "the message was not pre-filled from the comment of the Changelist",
      });
      await amend.click();
      await browser.waitUntil(async () => (await message.getValue()) === "To be amended", {
        timeout: 30000,
        timeoutMsg: "the message was not pre-filled from the last commit",
      });
      await amend.click();
      await browser.waitUntil(async () => (await message.getValue()) === "Add the feature", {
        timeout: 30000,
        timeoutMsg: "unticking did not bring back the message from the comment",
      });
      await amend.click();
      await browser.waitUntil(async () => (await message.getValue()) === "To be amended", {
        timeout: 30000,
        timeoutMsg: "ticking again did not bring back the message of the last commit",
      });

      await message.setValue("Amended from the panel");
      await amend.click();
      await amend.click();
      await $('[data-testid="commit-submit"]').click();

      await $(`[data-testid="change"][data-path="${second}"]`).waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(runGit(repository, gitconfig, "rev-list", "--count", "HEAD"), commits, "the last commit is replaced");
      assert.equal(runGit(repository, gitconfig, "log", "-1", "--format=%s"), "Amended from the panel\n");
      assert.deepEqual(runGit(repository, gitconfig, "show", "--format=", "--name-only", "HEAD").trim().split("\n").sort(), [first, second].sort());
      // The watcher can show the changes after the amend before the panel hears back from it, so the tick goes a moment later.
      await browser.waitUntil(async () => !(await amend.isSelected()), {
        timeout: 30000,
        timeoutMsg: "the next commit is a new one",
      });
      const rewritten = $('[data-testid="notification"][data-kind="historyRewritten"]');
      await rewritten.waitForDisplayed({ timeout: 30000 });
      const undo = rewritten.$('[data-testid="notification-action"][data-action="restoreBackup"]');
      assert.equal(await undo.isExisting(), true, "the notification of the amend offers Undo");
      await rewritten.$('[data-testid="dismiss-notification"]').click();
      await rewritten.waitForDisplayed({ timeout: 30000, reverse: true });
    });

    it("shows what a failed pre-commit hook wrote in a named block that Tab reaches and the keyboard scrolls, and keeps the focus in the panel as it goes", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const localConfig = (key) => {
        try {
          return runGit(repository, gitconfig, "config", "--local", "--get", key).trim();
        } catch {
          return null;
        }
      };
      const restoreConfig = (key, value) =>
        value === null ? runGit(repository, gitconfig, "config", "--local", "--unset", key) : runGit(repository, gitconfig, "config", "--local", key, value);
      // A run of this case alone has no identity from the commit cases before it.
      const name = localConfig("user.name");
      const email = localConfig("user.email");
      const hooksPath = localConfig("core.hooksPath");
      const hooks = path.join(process.env.GIKLI_E2E_SANDBOX, "failing-pre-commit");
      fs.mkdirSync(hooks, { recursive: true });
      // More lines than the block's 200 px show, so that it scrolls.
      fs.writeFileSync(
        path.join(hooks, "pre-commit"),
        `#!/bin/sh
i=1
while [ "$i" -le 40 ]; do
  echo "Line $i of what the linter found."
  i=$((i + 1))
done
exit 1
`,
        { mode: 0o755 },
      );
      const file = "stopped by the pre-commit hook.txt";
      const message = $('[data-testid="commit-message"]');
      const shownMessage = await message.getValue();
      const commits = runGit(repository, gitconfig, "rev-list", "--all", "--count");
      try {
        runGit(repository, gitconfig, "config", "--local", "core.hooksPath", hooks.replaceAll("\\", "/"));
        runGit(repository, gitconfig, "config", "--local", "user.name", name ?? "Smoke");
        runGit(repository, gitconfig, "config", "--local", "user.email", email ?? "smoke@example.com");
        fs.writeFileSync(inRepository(file), "new\n");
        runGit(repository, gitconfig, "add", "--", file);
        await (await idleRefresh()).click();
        const tick = $(`[data-testid="change"][data-path="${file}"] [data-testid="commit-tick"]`);
        await tick.waitForExist({ timeout: 30000 });
        if (!(await tick.isSelected())) {
          await tick.click();
        }
        await message.setValue("Stopped by the hook");
        await $('[data-testid="commit-submit"]').click();

        const output = $('[data-testid="commit-result"] [data-testid="hook-output"]');
        await output.waitForDisplayed({ timeout: 30000 });
        assert.match(await output.getProperty("textContent"), /Line 40 of what the linter found\./);
        assert.equal(await output.getAttribute("tabindex"), "0");
        assert.equal(await output.getAttribute("role"), "region");
        assert.equal(await output.getAttribute("aria-label"), "Hook output");
        assert.ok(
          await output.execute((block) => block.scrollHeight > block.clientHeight),
          "the output is taller than the block, which scrolls",
        );

        // Tab from the message reaches the block, with the focus ring, and Page Down scrolls it.
        await message.click();
        await browser.keys(Key.Tab);
        assert.equal(await browser.execute(() => document.activeElement?.dataset.testid), "hook-output");
        assert.ok(await output.execute((block) => block.matches(":focus-visible")), "the block shows the focus ring");
        await browser.keys(Key.PageDown);
        await browser.waitUntil(async () => (await output.getProperty("scrollTop")) > 0, {
          timeout: 30000,
          timeoutMsg: "Page Down did not scroll the block",
        });

        // A click focuses it too, without the ring.
        await message.click();
        await output.click();
        assert.equal(await browser.execute(() => document.activeElement?.dataset.testid), "hook-output");
        assert.equal(await output.execute((block) => block.matches(":focus-visible")), false, "a click leaves no focus ring");
        assert.equal(runGit(repository, gitconfig, "rev-list", "--all", "--count"), commits, "nothing is committed");

        // Ctrl+Enter from the block commits again, which takes the block away: the focus goes to the message, not out of the panel.
        await output.execute((block) => (block.dataset.shownBefore = ""));
        await browser.keys([Key.Ctrl, Key.Enter]);
        await browser.waitUntil(
          () =>
            browser.execute(() => {
              const block = document.querySelector('[data-testid="commit-result"] [data-testid="hook-output"]');
              return block !== null && block.dataset.shownBefore === undefined;
            }),
          { timeout: 30000, timeoutMsg: "the commit again did not fail in the hook" },
        );
        assert.equal(await browser.execute(() => document.activeElement?.dataset.testid), "commit-message");
      } finally {
        restoreConfig("core.hooksPath", hooksPath);
        restoreConfig("user.name", name);
        restoreConfig("user.email", email);
        runGit(repository, gitconfig, "rm", "--quiet", "--cached", "--ignore-unmatch", "--", file);
        fs.rmSync(inRepository(file), { force: true });
        // WebKitWebDriver refuses to set an empty value.
        await (shownMessage === "" ? message.clearValue() : message.setValue(shownMessage)).catch((error) =>
          console.warn(`putting the message back failed: ${error.message}`),
        );
      }
    });

    it("shows the commits in the log, and goes back to the changes", async () => {
      await $('[data-testid="open-log"]').click();
      const row = $('[data-testid="log-row"] .log-subject');
      await row.waitForDisplayed({ timeout: 30000 });
      // Not getText: WebKitWebDriver answers "" for an element with overflow: hidden, as a cell of the log is.
      assert.equal(await row.getProperty("textContent"), "Amended from the panel");

      await $('[data-testid="nav-changes"]').click();
      await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
    });

    it("suggests values in a list of its own under Go to, a new branch's name and Pull's Branch, which take any text", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const git = (...args) => runGit(repository, gitconfig, ...args).trim();
      git("branch", "suggest/alpha", "HEAD");
      git("branch", "suggest/beta", "HEAD");
      git("remote", "add", "suggested", process.env.GIKLI_E2E_REMOTE);
      git("fetch", "--quiet", "suggested");

      const list = $('[data-testid="select-list"]');
      /** What the list open offers, or null with no list. */
      const offered = () =>
        browser.execute(() => {
          const list = document.querySelector('[data-testid="select-list"]');
          return list && [...list.querySelectorAll('[data-testid="select-option"]')].map((option) => option.dataset.value);
        });
      const expectOffered = async (values) =>
        browser.waitUntil(async () => JSON.stringify(await offered()) === JSON.stringify(values), {
          timeout: 30000,
          timeoutMsg: `the list did not offer ${JSON.stringify(values)}`,
        });
      /** What a screen reader hears of the field `testId`: its role, whether its list is open, and the suggestion in focus. */
      const heard = (testId) =>
        browser.execute((testId) => {
          const field = document.querySelector(`[data-testid="${testId}"]`);
          const inFocus = document.getElementById(field.getAttribute("aria-activedescendant"));
          return [field.getAttribute("role"), field.getAttribute("aria-expanded"), inFocus?.dataset.value ?? null, document.activeElement === field];
        }, testId);
      const chevron = (testId) => $(`[data-testid="${testId}"] + [data-testid="field-chevron"]`);

      try {
        await $('[data-testid="open-log"]').click();
        await $('[data-testid="log-row"]').waitForDisplayed({ timeout: 30000 });

        // Go to: typing narrows the list, the arrows move in it with the cursor in the field, and Enter fills the field.
        const goTo = $('[data-testid="log-go-to"]');
        await goTo.setValue("suggest/");
        await expectOffered(["suggest/alpha", "suggest/beta"]);
        assert.deepEqual(await heard("log-go-to"), ["combobox", "true", null, true]);
        await browser.keys(["ArrowDown"]);
        await browser.keys(["ArrowDown"]);
        assert.deepEqual(await heard("log-go-to"), ["combobox", "true", "suggest/beta", true]);
        await browser.keys(["Enter"]);
        await expectSelectClosed();
        assert.equal(await goTo.getValue(), "suggest/beta");
        assert.equal(await $('[data-testid="log-row"][aria-selected="true"]').isExisting(), false, "taking a suggestion goes nowhere");

        // Escape closes the list alone; the chevron opens all of them, whatever the field holds.
        await chevron("log-go-to").click();
        await list.waitForDisplayed({ timeout: 30000 });
        assert.ok((await offered()).includes("main"), "the chevron opens the whole list");
        await browser.keys([Key.Escape]);
        await expectSelectClosed();
        assert.equal(await goTo.getValue(), "suggest/beta");

        // Past the suggestions, Enter goes to what was typed, as it did.
        const hash = git("rev-parse", "HEAD");
        await goTo.setValue(hash);
        await expectSelectClosed();
        await browser.keys(["Enter"]);
        await browser.waitUntil(async () => (await $('[data-testid="log-row"][aria-selected="true"]').isExisting()), {
          timeout: 30000,
          timeoutMsg: "Enter did not go to the commit typed",
        });

        // A new branch's name: the dialog stays under Escape and under the Enter that takes a suggestion.
        await showBranchesPane();
        await $('[data-testid="log-new-branch"]').click();
        const newBranch = $('[data-testid="new-branch"]');
        await newBranch.waitForDisplayed({ timeout: 30000 });
        const name = $('[data-testid="new-branch-name"]');
        await name.setValue("sugg");
        await expectOffered(["suggest/"]);
        await browser.keys([Key.Escape]);
        await expectSelectClosed();
        assert.equal(await newBranch.isDisplayed(), true, "Escape closed the list alone");
        await browser.keys(["ArrowDown"]);
        await expectOffered(["suggest/"]);
        assert.deepEqual(await heard("new-branch-name"), ["combobox", "true", "suggest/", true]);
        await browser.keys(["Enter"]);
        await expectSelectClosed();
        assert.equal(await name.getValue(), "suggest/");
        assert.equal(await newBranch.isDisplayed(), true, "the Enter that takes a suggestion saves no form");
        await browser.keys(["m", "y", " ", "o", "w", "n"]);
        await browser.waitUntil(async () => (await name.getValue()) === "suggest/my-own", { timeout: 30000, timeoutMsg: "the name did not take what was typed" });
        await $('[data-testid="new-branch-cancel"]').click();
        await newBranch.waitForDisplayed({ timeout: 30000, reverse: true });

        // Pull's Branch: the branches of the remote chosen, and any other text.
        await $('[data-testid="nav-changes"]').click();
        await $('[data-testid="open-pull"]').click();
        const pull = $('[data-testid="pull-dialog"]');
        await pull.waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="pull-remote"]').waitForEnabled({ timeout: 30000 });
        await browser.waitUntil(async () => (await $('[data-testid="pull-remote"]').getValue()) !== "", { timeout: 30000, timeoutMsg: "no remote to pull from" });
        await chooseInSelect("pull-remote", "suggested");
        const branch = $('[data-testid="pull-branch"]');
        await chevron("pull-branch").click();
        await expectOffered(["main"]);
        await $('[data-testid="select-option"][data-value="main"]').click();
        await expectSelectClosed();
        assert.equal(await branch.getValue(), "main");
        await branch.setValue("not-there-yet");
        await expectSelectClosed();
        assert.equal(await $('[data-testid="pull-start"]').isEnabled(), true);
        await branch.setValue("ai");
        await expectOffered(["main"]);
        await browser.keys([Key.Escape]);
        await expectSelectClosed();
        assert.equal(await pull.isDisplayed(), true, "Escape closed the list alone");
        assert.equal(await branch.getValue(), "ai");
        await browser.keys([Key.Escape]);
        await pull.waitForDisplayed({ timeout: 30000, reverse: true });
      } finally {
        for (const testId of ["new-branch-cancel", "pull-cancel"]) {
          if (await $(`[data-testid="${testId}"]`).isDisplayed()) {
            await $(`[data-testid="${testId}"]`).click();
          }
        }
        await $('[data-testid="nav-changes"]').click();
        await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
        git("remote", "remove", "suggested");
        git("branch", "--delete", "--force", "suggest/alpha", "suggest/beta");
      }
    });

    /**
     * Closes what a case about branches leaves open when it fails halfway, so the next cases find the
     * window as they expect: the branch selector, with the menu of a branch in it, and the dialog of a
     * blocked checkout or merge, which covers the bottom of the window. A click that fails does not
     * stop the cleanup of git that follows it.
     */
    async function closeBranchSelectorAndBlockedDialogs() {
      for (const testId of ["branch-selector-close", "blocked-checkout-cancel", "blocked-merge-cancel"]) {
        const button = $(`[data-testid="${testId}"]`);
        if (await button.isDisplayed()) {
          await button.click().catch((error) => console.warn(`closing ${testId} failed: ${error.message}`));
        }
      }
    }

    /**
     * Skipped on Linux (issue #154). On WebKitGTK a click right after a checkout is lost now and
     * then: the branch selector does not open, or a button inside it does nothing. On `main` this
     * case failed in 3 of 20 runs on Linux (latest git) in one measurement, and in 0 of 60 on
     * Linux (latest git) and 2 of 60 on Linux (minimum git) in another. On Windows the cause was
     * the status area drawing its branch button again between the press and the release, which it
     * no longer does, and the case after this one shows it. On Linux both cases still failed with
     * that fix, once in 60 runs each, with a click lost elsewhere too (the selector's close
     * button), so the cause there is not yet known. Run them again on Linux once it is.
     */
    const itOffLinux = process.platform === "linux" ? it.skip : it;

    itOffLinux("finds a branch in the selector and checks it out, creates a branch, and filters the log by a branch in the branches pane", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      runGit(repository, gitconfig, "branch", "feature/smoke", "HEAD~1");
      const latestSubject = runGit(repository, gitconfig, "log", "-1", "--format=%s", "feature/smoke").trim();
      const headSubject = runGit(repository, gitconfig, "log", "-1", "--format=%s", "HEAD").trim();
      const onBranch = () => runGit(repository, gitconfig, "symbolic-ref", "--short", "HEAD").trim();
      // Not getText for the subjects: WebKitWebDriver answers "" for an element with overflow: hidden.
      const subject = async (selector) => (await $(`${selector} .log-subject`)).getProperty("textContent");
      const firstSubject = async () => subject('[data-testid="log-row"]');
      const expectFirst = async (text) =>
        browser.waitUntil(async () => (await firstSubject()) === text, { timeout: 30000, timeoutMsg: `the log did not start at ${text}` });
      const selector = $('[data-testid="branch-selector"]');
      const openSelector = async () => {
        await $('[data-testid="status-branch"]').click();
        await selector.waitForDisplayed({ timeout: 30000 });
      };
      const expectStatusBranch = async (name) =>
        browser.waitUntil(async () => (await $('[data-testid="status-branch"]').getText()) === name, {
          timeout: 30000,
          timeoutMsg: `the status area did not show ${name}`,
        });
      /** Checks out the local branch `name` from the selector, found by searching `search`. */
      const checkOutFromSelector = async (search, name) => {
        await openSelector();
        await $('[data-testid="branch-selector-search"]').setValue(search);
        const found = $(`[data-testid="branch-group-local"] [data-testid="branch"][data-name="${name}"]`);
        await found.waitForDisplayed({ timeout: 30000 });
        await found.click();
        // Picking a branch closes the selector at once.
        await selector.waitForDisplayed({ timeout: 30000, reverse: true });
        try {
          await expectStatusBranch(name);
        } catch {
          // A checkout that failed says why in a notice.
          const said = await $(inTabInView('[data-testid="notices"]')).getProperty("textContent");
          const running = await $('[data-testid="operations"]').getProperty("textContent");
          throw new Error(`the checkout of ${name} did not happen: ${said} (running: ${running})`);
        }
        assert.equal(onBranch(), name);
      };

      await openSelector();
      await browser.waitUntil(async () => /main/.test(await $('[data-testid="branch-selector-current"]').getText()), {
        timeout: 30000,
        timeoutMsg: "the selector did not show the current branch",
      });
      await $('[data-testid="branch-selector-search"]').setValue("smoke");
      // A search finds it by its whole name, in no directory.
      const found = $('[data-testid="branch-group-local"] [data-testid="branch"][data-name="feature/smoke"]');
      await found.waitForDisplayed({ timeout: 30000 });
      await browser.waitUntil(async () => (await $$('[data-testid="branch-selector-groups"] [data-testid="branch"]')).length === 1, {
        timeout: 30000,
        timeoutMsg: "the search kept other branches",
      });
      await $('[data-testid="branch-selector-close"]').click();
      await selector.waitForDisplayed({ timeout: 30000, reverse: true });
      await checkOutFromSelector("smoke", "feature/smoke");
      await checkOutFromSelector("main", "main");

      await openSelector();
      await $('[data-testid="branch-selector-new-branch"]').click();
      const dialog = $('[data-testid="new-branch"]');
      await dialog.waitForDisplayed({ timeout: 30000 });
      const name = $('[data-testid="new-branch-name"]');
      await name.setValue("smoke new");
      await browser.waitUntil(async () => (await name.getValue()) === "smoke-new", {
        timeout: 30000,
        timeoutMsg: "the space did not become -",
      });
      assert.equal(await $('[data-testid="new-branch-check-out"]').isSelected(), true, "checked out by default");
      await $('[data-testid="new-branch-create"]').click();
      await dialog.waitForDisplayed({ timeout: 30000, reverse: true });
      await expectStatusBranch("smoke-new");
      assert.equal(onBranch(), "smoke-new");
      await checkOutFromSelector("main", "main");

      await $('[data-testid="open-log"]').click();
      await expectFirst(headSubject);
      await showBranchesPane();
      await $('[data-testid="log-branches-list"] [data-testid="branch"][data-name="feature/smoke"]').click();
      await expectFirst(latestSubject);
      await $('[data-testid="log-all-branches"]').click();
      await expectFirst(headSubject);

      await $('[data-testid="nav-changes"]').click();
      await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
      runGit(repository, gitconfig, "branch", "--delete", "--force", "feature/smoke", "smoke-new");
    });

    it("opens the branch selector over the views, and checks out a branch with the search, Down and Enter", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      runGit(repository, gitconfig, "branch", "smoke/keyboard");
      const selector = $('[data-testid="branch-selector"]');
      const branch = $('[data-testid="status-branch"]');
      /** Where the cards of the Changes view are, and how big. */
      const cards = () =>
        browser.execute(
          (selectors) =>
            selectors.map((selector) => {
              const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
              return { x, y, width, height };
            }),
          [inTabInView('[data-testid="changes"]'), inTabInView('[data-testid="commit-panel"]')],
        );
      const focusedTestId = () => browser.execute(() => document.activeElement?.dataset.testid ?? document.activeElement?.tagName);
      const openSelector = async () => {
        await branch.click();
        await selector.waitForDisplayed({ timeout: 30000 });
        assert.equal(await focusedTestId(), "branch-selector-search", "the focus is not in the search");
        assert.equal(await branch.getAttribute("aria-expanded"), "true");
      };
      const expectClosed = async () => {
        await selector.waitForDisplayed({ timeout: 30000, reverse: true });
        assert.equal(await focusedTestId(), "status-branch", "the focus did not go back to the branch");
        assert.equal(await branch.getAttribute("aria-expanded"), "false");
      };
      try {
        const before = await cards();
        await openSelector();
        assert.deepEqual(await cards(), before, "the views changed as the selector opened");
        await browser.keys(Key.Escape);
        await expectClosed();

        await openSelector();
        // A click on the title of a group, which takes no focus of its own, leaves it in the search.
        await $('[data-testid="branch-group-local"] h3').click();
        assert.equal(await focusedTestId(), "branch-selector-search", "a click on a title took the focus off the search");
        await $('[data-testid="branch-selector-search"]').setValue("smoke/keyboard");
        const listed = () => $$('[data-testid="branch-selector-groups"] [data-testid="branch"]');
        await browser.waitUntil(async () => (await listed()).length === 1, { timeout: 30000, timeoutMsg: "the search kept other branches" });
        assert.deepEqual(await cards(), before, "the views changed with a search");
        await browser.keys(Key.ArrowDown);
        await browser.keys(Key.Enter);
        await expectClosed();
        await browser.waitUntil(async () => (await branch.getText()) === "smoke/keyboard", {
          timeout: 30000,
          timeoutMsg: "the status area did not show smoke/keyboard",
        });
        assert.deepEqual(await cards(), before, "the views changed once it closed");
      } finally {
        await closeBranchSelectorAndBlockedDialogs();
        runGit(repository, gitconfig, "switch", "--quiet", "main");
        runGit(repository, gitconfig, "branch", "--delete", "--force", "smoke/keyboard");
        await browser.waitUntil(async () => (await branch.getText()) === "main", { timeout: 30000, timeoutMsg: "the status area did not show main" });
      }
    });

    /** Opens the selector on a Repository with the branch smoke/keyboard, runs `body` and leaves both as they were. */
    async function inSelectorWithABranchInADirectory(body) {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      runGit(repository, gitconfig, "branch", "smoke/keyboard");
      try {
        await $('[data-testid="status-branch"]').click();
        await $('[data-testid="branch-selector"]').waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="branch-group-local"] [data-testid="branch"][data-name="smoke/keyboard"]').waitForDisplayed({ timeout: 30000 });
        await body(repository);
      } finally {
        await closeBranchSelectorAndBlockedDialogs();
        runGit(repository, gitconfig, "branch", "--delete", "--force", "smoke/keyboard");
      }
    }

    /** Takes the keys down to the row of smoke/keyboard in Local. */
    async function focusBranchInADirectory() {
      const inFocus = () =>
        browser.execute(
          () => document.querySelector('[data-testid="branch-group-local"] [data-testid="branch"][data-active]')?.dataset.name ?? null,
        );
      for (let presses = 0; presses < 30 && (await inFocus()) !== "smoke/keyboard"; presses += 1) {
        await browser.keys(Key.ArrowDown);
      }
      assert.equal(await inFocus(), "smoke/keyboard", "the keys did not get to the branch");
    }

    it("keeps the branch selector below a view header that grows while it is open", async () => {
      await inSelectorWithABranchInADirectory(async () => {
        const grow = (height) =>
          browser.execute((minHeight) => {
            [...document.querySelectorAll(".view-header")].find((header) => header.checkVisibility()).style.minHeight = minHeight;
          }, height);
        try {
          await grow("500px");
          await browser.waitUntil(
            () =>
              browser.execute(() => {
                const shown = (selector) => [...document.querySelectorAll(selector)].find((found) => found.checkVisibility());
                const header = shown(".view-header").getBoundingClientRect();
                return shown('[data-testid="branch-selector"]').getBoundingClientRect().top >= header.bottom - 0.5;
              }),
            { timeout: 10000, timeoutMsg: "the selector covers the view header" },
          );
        } finally {
          await grow("");
        }
      });
    });

    it("takes the keys off a row of the branch selector that its directory hides", async () => {
      await inSelectorWithABranchInADirectory(async () => {
        await focusBranchInADirectory();
        await $('[data-testid="branch-group-local"] details[data-path="smoke"] > summary').click();
        await browser.waitUntil(
          async () => (await $('[data-testid="branch-selector-search"]').getAttribute("aria-activedescendant")) === null,
          { timeout: 10000, timeoutMsg: "the search still names the hidden row" },
        );
      });
    });

    it("gives the keys back to the search when an operation closes the menu of a branch", async () => {
      await inSelectorWithABranchInADirectory(async (repository) => {
        await focusBranchInADirectory();
        await browser.keys([Key.Shift, Key.F10]);
        const menu = $('[data-testid="branch-menu"]');
        await menu.waitForDisplayed({ timeout: 30000 });
        // The core knows no such operation: the page is told of one, as of one that starts while the menu is open.
        const held = { id: 2000100, operation: { kind: "fetchAll", repository: { root: repository } }, cancellable: true };
        await emitCoreEvent("operationStarted", held);
        try {
          await menu.waitForDisplayed({ timeout: 30000, reverse: true });
          assert.equal(await browser.execute(() => document.activeElement?.dataset.testid ?? document.activeElement?.tagName), "branch-selector-search");
        } finally {
          await emitCoreEvent("operationFinished", { id: held.id });
        }
      });
    });

    it("lists the files that block a checkout, and checks out over them once they are saved", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const file = "blocked checkout.txt";
      const write = (text) => fs.writeFileSync(path.join(repository, file), text);
      const onBranch = () => runGit(repository, gitconfig, "symbolic-ref", "--short", "HEAD").trim();
      // On branches of their own, so main keeps its commits.
      runGit(repository, gitconfig, "switch", "--quiet", "--create", "smoke/blocked-base");
      write("one\ntwo\nthree\n");
      runGit(repository, gitconfig, "add", "--", file);
      commitStaged(repository, gitconfig, "Base of the blocked checkout");
      runGit(repository, gitconfig, "switch", "--quiet", "--create", "smoke/blocked");
      write("one\ntwo\nthree\nfour\n");
      runGit(repository, gitconfig, "add", "--", file);
      commitStaged(repository, gitconfig, "On the branch the checkout is blocked from");
      runGit(repository, gitconfig, "switch", "--quiet", "smoke/blocked-base");
      write("ONE\ntwo\nthree\n");

      try {
        await $('[data-testid="status-branch"]').click();
        const selector = $('[data-testid="branch-selector"]');
        await selector.waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="branch-selector-search"]').setValue("smoke/blocked");
        const found = $('[data-testid="branch-group-local"] [data-testid="branch"][data-name="smoke/blocked"]');
        await found.waitForDisplayed({ timeout: 30000 });
        await found.click();
        const dialog = $('[data-testid="blocked-checkout-dialog"]');
        await dialog.waitForDisplayed({ timeout: 30000 });
        const listed = [];
        for (const item of await $$('[data-testid="blocked-checkout-local-files"] [data-testid="blocked-checkout-file"]')) {
          listed.push(await item.getProperty("textContent"));
        }
        assert.deepEqual(listed, [file]);
        assert.equal(onBranch(), "smoke/blocked-base", "nothing changed yet");

        await $('[data-testid="blocked-checkout-save"]').click();
        await dialog.waitForDisplayed({ timeout: 30000, reverse: true });
        await browser.waitUntil(async () => (await $('[data-testid="status-branch"]').getText()) === "smoke/blocked", {
          timeout: 30000,
          timeoutMsg: "the status area did not show smoke/blocked",
        });
        assert.equal(onBranch(), "smoke/blocked");
        // The app's git writes line endings as the system configuration says, as on Windows.
        const restored = fs.readFileSync(path.join(repository, file), "utf8").replaceAll("\r\n", "\n");
        assert.equal(restored, "ONE\ntwo\nthree\nfour\n");
      } finally {
        // The next cases start from main, whatever this one left.
        await closeBranchSelectorAndBlockedDialogs();
        runGit(repository, gitconfig, "restore", "--", file);
        runGit(repository, gitconfig, "switch", "--quiet", "main");
        runGit(repository, gitconfig, "branch", "--delete", "--force", "smoke/blocked", "smoke/blocked-base");
      }
    });

    it("merges a branch into the current one from its menu, saving and restoring the local changes that block it", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const file = "blocked merge.txt";
      const write = (text) => fs.writeFileSync(path.join(repository, file), text);
      const commitOf = (revision) => runGit(repository, gitconfig, "rev-parse", revision).trim();
      // On branches of their own, so main keeps its commits.
      runGit(repository, gitconfig, "switch", "--quiet", "--create", "smoke/merge-base");
      write("one\ntwo\nthree\n");
      runGit(repository, gitconfig, "add", "--", file);
      commitStaged(repository, gitconfig, "Base of the blocked merge");
      runGit(repository, gitconfig, "switch", "--quiet", "--create", "smoke/merge");
      write("one\ntwo\nthree\nfour\n");
      runGit(repository, gitconfig, "add", "--", file);
      commitStaged(repository, gitconfig, "On the branch the merge brings in");
      runGit(repository, gitconfig, "switch", "--quiet", "smoke/merge-base");
      write("ONE\ntwo\nthree\n");

      try {
        await $('[data-testid="status-branch"]').click();
        const selector = $('[data-testid="branch-selector"]');
        await selector.waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="branch-selector-search"]').setValue("smoke/merge");
        await openContextMenu('[data-testid="branch-group-local"] [data-testid="branch"][data-name="smoke/merge"]');
        const merge = $('[data-testid="branch-menu"] [data-testid="branch-menu-merge"]');
        await merge.waitForDisplayed({ timeout: 30000 });
        await merge.click();
        const dialog = $('[data-testid="blocked-merge-dialog"]');
        await dialog.waitForDisplayed({ timeout: 30000 });
        const listed = [];
        for (const item of await $$('[data-testid="blocked-merge-local-files"] [data-testid="blocked-merge-file"]')) {
          listed.push(await item.getProperty("textContent"));
        }
        assert.deepEqual(listed, [file]);
        assert.notEqual(commitOf("HEAD"), commitOf("smoke/merge"), "nothing merged yet");

        await $('[data-testid="blocked-merge-save"]').click();
        await dialog.waitForDisplayed({ timeout: 30000, reverse: true });
        await browser.waitUntil(() => commitOf("HEAD") === commitOf("smoke/merge"), {
          timeout: 30000,
          timeoutMsg: "the merge did not fast-forward to smoke/merge",
        });
        // The app's git writes line endings as the system configuration says, as on Windows.
        const restored = fs.readFileSync(path.join(repository, file), "utf8").replaceAll("\r\n", "\n");
        assert.equal(restored, "ONE\ntwo\nthree\nfour\n");
      } finally {
        // The next cases start from main, whatever this one left.
        await closeBranchSelectorAndBlockedDialogs();
        runGit(repository, gitconfig, "restore", "--", file);
        runGit(repository, gitconfig, "switch", "--quiet", "main");
        runGit(repository, gitconfig, "branch", "--delete", "--force", "smoke/merge", "smoke/merge-base");
      }
    });

    /** Runs git in the smoke test's repository, as the cases about commits do. */
    const git = (...args) => runGit(process.env.GIKLI_E2E_REPOSITORY, sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX), ...args);

    /** Runs git in the smoke test's repository once the app's own git no longer holds the lock of the index. */
    const gitPastIndexLock = (...args) => runGitPastIndexLock(process.env.GIKLI_E2E_REPOSITORY, sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX), ...args);

    /** The full hash of the commit `revision` names in the smoke test's repository. */
    const commitOf = (revision) => git("rev-parse", revision).trim();

    /**
     * Commits `name` holding `text` in the smoke test's repository, without a line end, which `core.autocrlf` would change when
     * the app's git writes the file.
     */
    const commitFileHolding = (name, text, message) => {
      fs.writeFileSync(inRepository(name), text);
      git("add", "--", name);
      commitStaged(process.env.GIKLI_E2E_REPOSITORY, sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX), message);
    };

    /**
     * Unstages what the cases before left staged, and returns its paths, for {@link stageAgain} to
     * stage once the case is over: git cherry-picks only onto an index that matches HEAD, and gikli
     * reverts only then, as aborting the revert would lose what is staged. The files stay on disk
     * meantime: a new file shows in Unversioned Files until it is staged again, and then goes to the
     * Active changelist.
     */
    async function unstageAll() {
      const staged = git("diff", "--cached", "--name-only", "--no-renames", "-z").split("\0").filter(Boolean);
      if (staged.length > 0) {
        await gitPastIndexLock("reset", "--quiet", "--", ...staged);
      }
      return staged;
    }

    /** Stages `paths` again, as {@link unstageAll} found them. */
    async function stageAgain(paths) {
      if (paths.length > 0) {
        await gitPastIndexLock("add", "--", ...paths);
      }
    }

    /**
     * Goes back to Changes when a case about commits leaves the log in view, then waits for the cherry-pick or the
     * revert the case started, if one still runs, so that the cleanup of git that follows does not race
     * it. Neither a click that fails nor an operation that does not end stops that cleanup.
     */
    async function leaveLogAndWaitForOperations() {
      if (await $('[data-testid="log"]').isDisplayed()) {
        await $('[data-testid="nav-changes"]')
          .click()
          .catch((error) => console.warn(`leaving the log failed: ${error.message}`));
      }
      await $('[data-testid="operations"]')
        .waitForDisplayed({ timeout: 30000, reverse: true })
        .catch((error) => console.warn(`an operation is still running: ${error.message}`));
    }

    /** Whether `ref` names a commit in the smoke test's repository, as `REVERT_HEAD` does while a revert is in progress. */
    function hasRef(ref) {
      try {
        git("rev-parse", "--quiet", "--verify", `${ref}^{commit}`);
        return true;
      } catch {
        return false;
      }
    }

    /**
     * Ends the cherry-pick or the revert a case about commits leaves in progress when it fails
     * halfway, keeping the changes the cases before it left in the working tree, goes back to main,
     * and deletes those of `branches` the case made.
     */
    async function endOperationAndReturnToMain(...branches) {
      if (hasRef("REVERT_HEAD") || hasRef("CHERRY_PICK_HEAD")) {
        // --merge takes back what the index holds alone: the changes the cases before left are not staged.
        await gitPastIndexLock("reset", "--quiet", "--merge");
      }
      await gitPastIndexLock("switch", "--quiet", "main");
      const made = branches.filter((branch) => git("branch", "--list", branch).trim() !== "");
      if (made.length > 0) {
        await gitPastIndexLock("branch", "--delete", "--force", ...made);
      }
    }

    it("cherry-picks a commit of another branch onto the current one from the commit menu of the log", async () => {
      const file = "cherry-picked.txt";
      const subject = "On the branch the cherry-pick takes from";
      const staged = await unstageAll();
      try {
        // On branches of their own, so main keeps its commits.
        git("switch", "--quiet", "--create", "smoke/cherry-pick-onto");
        git("switch", "--quiet", "--create", "smoke/cherry-pick");
        // Without a line end, which `core.autocrlf` would change when the app's git writes the file.
        fs.writeFileSync(inRepository(file), "picked");
        git("add", "--", file);
        commitStaged(process.env.GIKLI_E2E_REPOSITORY, sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX), subject);
        const picked = commitOf("HEAD");
        git("switch", "--quiet", "smoke/cherry-pick-onto");
        const base = commitOf("HEAD");

        // The log opens on every branch, the one the commit is on among them.
        await $('[data-testid="open-log"]').click();
        const row = `[data-testid="log-row"][data-hash="${picked}"]`;
        await $(row).waitForDisplayed({ timeout: 30000 });
        await untilLogRead();
        // The right-click selects the commit alone, and opens its menu.
        await openContextMenu(row);
        const cherryPick = $('[data-testid="commit-menu"] [data-testid="commit-cherry-pick"]');
        await cherryPick.waitForEnabled({ timeout: 30000 });

        // Home and End go to the first and the last item of the menu, as in every menu, and Escape closes it back on the log.
        const items = await browser.execute(() =>
          [...document.querySelectorAll('[data-testid="commit-menu"] button:not(:disabled)')].map((item) => item.dataset.testid),
        );
        const focusedItem = () => browser.execute(() => document.activeElement?.dataset.testid);
        await browser.keys(["End"]);
        assert.equal(await focusedItem(), items.at(-1));
        await browser.keys(["Home"]);
        assert.equal(await focusedItem(), items[0]);
        await browser.keys([Key.Escape]);
        await $('[data-testid="commit-menu"]').waitForDisplayed({ timeout: 30000, reverse: true });
        await expectFocus("log-list");

        await openContextMenu(row);
        await cherryPick.waitForEnabled({ timeout: 30000 });
        await cherryPick.click();

        await browser.waitUntil(() => commitOf("HEAD") !== base, { timeout: 30000, timeoutMsg: "nothing was cherry-picked" });
        const head = commitOf("HEAD");
        assert.equal(commitOf("HEAD~1"), base, "the commit goes on top of the current branch");
        assert.equal(git("log", "-1", "--format=%s", "HEAD"), `${subject}\n`);
        assert.equal(commitOf(`HEAD:${file}`), commitOf(`${picked}:${file}`), "the commit brings the change");
        const onCurrentBranch = $(`[data-testid="log-row"][data-hash="${head}"]`);
        await onCurrentBranch.waitForDisplayed({ timeout: 30000 });
        assert.ok((await onCurrentBranch.getAttribute("class")).split(" ").includes("current-branch"), "the log shows it on the current branch");
        // Not getText: WebKitWebDriver answers "" for an element with overflow: hidden, as a cell of the log is.
        assert.equal(await onCurrentBranch.$(".log-subject").getProperty("textContent"), subject);

        await $('[data-testid="nav-changes"]').click();
        await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
      } finally {
        // The next cases start from main, whatever this one left.
        await leaveLogAndWaitForOperations();
        await endOperationAndReturnToMain("smoke/cherry-pick", "smoke/cherry-pick-onto");
        await stageAgain(staged);
      }
    });

    it("collapses a merge from the commit menu of the log and with -, and expands it from its mark and with +", async () => {
      const subject = "On a branch merged and deleted";
      try {
        git("switch", "--quiet", "--create", "smoke/collapse-into");
        git("switch", "--quiet", "--create", "smoke/collapse-side");
        git(...FIXTURE_IDENTITY, "commit", "--quiet", "--allow-empty", "--message", subject);
        const hidden = commitOf("HEAD");
        git("switch", "--quiet", "smoke/collapse-into");
        git(...FIXTURE_IDENTITY, "merge", "--quiet", "--no-ff", "--message", "Merge the branch to collapse", "smoke/collapse-side");
        git("branch", "--quiet", "--delete", "smoke/collapse-side");
        const merge = commitOf("HEAD");

        await $('[data-testid="open-log"]').click();
        const hiddenRow = `[data-testid="log-row"][data-hash="${hidden}"]`;
        const mergeRow = `[data-testid="log-row"][data-hash="${merge}"]`;
        await $(hiddenRow).waitForDisplayed({ timeout: 30000 });
        await untilLogRead();
        await openContextMenu(mergeRow);
        const collapseItem = $('[data-testid="commit-menu"] [data-testid="commit-collapse"]');
        await collapseItem.waitForEnabled({ timeout: 30000 });
        await collapseItem.click();

        const mark = `${mergeRow} [data-testid="log-collapsed-mark"]`;
        await $(mark).waitForExist({ timeout: 30000 });
        await $(hiddenRow).waitForExist({ timeout: 30000, reverse: true });
        // Both buttons wait while a change of the merges collapsed is under way.
        await $('[data-testid="log-collapse-all"]:not([aria-disabled])').waitForExist({ timeout: 30000 });
        // One merge collapsed and the others not: neither of the pair is pressed.
        assert.equal(await $('[data-testid="log-expand-all"]').getAttribute("aria-pressed"), "false", "some merges are collapsed");
        assert.equal(await $('[data-testid="log-collapse-all"]').getAttribute("aria-pressed"), "false", "and some are not");
        // Dispatched, as WebKitWebDriver does not click inside an SVG.
        await browser.execute((selector) => {
          document.querySelector(selector).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        }, mark);

        await $(hiddenRow).waitForExist({ timeout: 30000 });
        await $(mark).waitForExist({ timeout: 30000, reverse: true });
        await $('[data-testid="log-collapse-all"]:not([aria-disabled])').waitForExist({ timeout: 30000 });
        assert.equal(await $('[data-testid="log-expand-all"]').getAttribute("aria-pressed"), "true", "no merge is left collapsed");
        assert.equal(await $('[data-testid="log-collapse-all"]').getAttribute("aria-pressed"), "false");

        // The keys do what the menu does (#546), with the focus on the list and the merge still selected.
        await expectFocus("log-list");
        await browser.keys(["-"]);
        await $(mark).waitForExist({ timeout: 30000 });
        await $(hiddenRow).waitForExist({ timeout: 30000, reverse: true });
        // A key does nothing while a change of the merges collapsed is under way.
        await $('[data-testid="log-collapse-all"]:not([aria-disabled])').waitForExist({ timeout: 30000 });
        assert.equal(await $(mergeRow).getAttribute("aria-selected"), "true", "the merge stays selected");
        await expectFocus("log-list");
        await browser.keys(["+"]);
        await $(hiddenRow).waitForExist({ timeout: 30000 });
        await $(mark).waitForExist({ timeout: 30000, reverse: true });
        await $('[data-testid="log-collapse-all"]:not([aria-disabled])').waitForExist({ timeout: 30000 });
        assert.equal(await $(mergeRow).getAttribute("aria-selected"), "true");

        // In a field they are characters as any other.
        const search = $('[data-testid="log-search"]');
        await search.click();
        await browser.keys(["-", "+"]);
        assert.equal(await search.getValue(), "-+");
      } finally {
        // The next cases start from main, with every merge expanded.
        await $('[data-testid="log-collapse-all"]:not([aria-disabled])').waitForExist({ timeout: 30000 });
        if ((await $('[data-testid="log-expand-all"]').getAttribute("aria-pressed")) !== "true") {
          await $('[data-testid="log-expand-all"]').click();
        }
        await leaveLogAndWaitForOperations();
        await endOperationAndReturnToMain("smoke/collapse-into", "smoke/collapse-side");
      }
    });

    it("points the log at the row the arrows choose, which says what its station shows", async () => {
      try {
        git("switch", "--quiet", "--create", "smoke/announce-into");
        // More commits than the log draws beyond its view, so that scrolling to its end takes the newest rows off it.
        const tree = commitOf("HEAD^{tree}");
        let tip = commitOf("HEAD");
        for (let count = 1; count <= 70; count += 1) {
          tip = git(...FIXTURE_IDENTITY, "commit-tree", tree, "-p", tip, "-m", `Behind the merge to announce ${count}`).trim();
        }
        git("reset", "--quiet", "--soft", tip);
        git("switch", "--quiet", "--create", "smoke/announce-side");
        git(...FIXTURE_IDENTITY, "commit", "--quiet", "--allow-empty", "--message", "On the side of the merge to announce");
        git("switch", "--quiet", "smoke/announce-into");
        git(...FIXTURE_IDENTITY, "merge", "--quiet", "--no-ff", "--message", "Merge to announce", "smoke/announce-side");
        git("branch", "--quiet", "--delete", "smoke/announce-side");
        const merge = commitOf("HEAD");

        await $('[data-testid="open-log"]').click();
        const mergeRow = `[data-testid="log-row"][data-hash="${merge}"]`;
        await $(mergeRow).waitForDisplayed({ timeout: 30000 });
        await untilLogDrawn();
        const list = $('[data-testid="log-list"]');
        assert.equal(await list.getAttribute("role"), "listbox");
        assert.equal(await list.getAttribute("aria-multiselectable"), "true");
        assert.equal(await list.getAttribute("aria-label"), "Commits");

        // On its date: the bullet of HEAD stays whole, and may leave the subject no width to click in a narrow card.
        await $(`${mergeRow} .log-date`).click();
        const chosen = await activeRow("log-list", (row) => row.key === merge);
        assert.ok(chosen.text.includes("Merge commit, where HEAD is"), `the row says it is a merge where HEAD is: ${chosen.text}`);
        // Once: the words of the row say where HEAD is, so the name of its bullet does not, and its tooltip still does.
        const bullet = $(`${mergeRow} .log-label`);
        assert.equal(await bullet.getAttribute("aria-label"), "Branch smoke/announce-into");
        assert.equal(await bullet.getAttribute("title"), "Branch smoke/announce-into, where HEAD is");
        await expectFocus("log-list");
        await browser.keys(["ArrowDown"]);
        const below = await activeRow("log-list", (row) => row.key !== merge);
        assert.equal(below.text.includes("Merge commit"), false, `the row below is no merge: ${below.text}`);
        assert.equal(below.text.includes("where HEAD is"), false, `HEAD is not on the row below: ${below.text}`);
        await browser.keys(["ArrowUp"]);
        await activeRow("log-list", (row) => row.key === merge);

        // Nothing in a row is an image with no name, and no row says aria-expanded, which an option does not take.
        const unnamed = await browser.execute(() =>
          [...document.querySelectorAll('[data-testid="log-row"] :is(svg, img, [role="img"])')]
            .filter((image) => image.checkVisibility() && image.closest('[aria-hidden="true"]') === null && !image.getAttribute("aria-label"))
            .map((image) => image.outerHTML.slice(0, 80)),
        );
        assert.deepEqual(unnamed, []);
        assert.equal(await $('[data-testid="log-row"][aria-expanded]').isExisting(), false);

        await browser.keys(["-"]);
        await activeRow("log-list", (row) => row.key === merge && row.text.includes("Merge commit, its commits hidden, where HEAD is"));
        // Both buttons wait while a change of the merges collapsed is under way.
        await $('[data-testid="log-collapse-all"]:not([aria-disabled])').waitForExist({ timeout: 30000 });
        await browser.keys(["+"]);
        await activeRow("log-list", (row) => row.key === merge && !row.text.includes("its commits hidden"));
        await $('[data-testid="log-collapse-all"]:not([aria-disabled])').waitForExist({ timeout: 30000 });

        // Scrolled to the end, the row selected is not drawn, and the list points at none.
        const scrollTo = (end) =>
          browser.execute((end) => {
            const list = document.querySelector('[data-testid="log-list"]');
            list.scrollTop = end ? list.scrollHeight : 0;
          }, end);
        await scrollTo(true);
        await $(mergeRow).waitForExist({ timeout: 30000, reverse: true });
        assert.equal(await list.getAttribute("aria-activedescendant"), null);
        await scrollTo(false);
        await activeRow("log-list", (row) => row.key === merge);
      } finally {
        await leaveLogAndWaitForOperations();
        await endOperationAndReturnToMain("smoke/announce-into", "smoke/announce-side");
      }
    });

    it("keeps the same commit at the top of the view on Refresh, with a new one above it (#583)", async () => {
      try {
        git("switch", "--quiet", "--create", "smoke/keep-place");
        const tree = commitOf("HEAD^{tree}");
        let tip = commitOf("HEAD");
        for (let count = 1; count <= 70; count += 1) {
          tip = git(...FIXTURE_IDENTITY, "commit-tree", tree, "-p", tip, "-m", `Around the place to keep ${count}`).trim();
        }
        git("reset", "--quiet", "--soft", tip);

        await $('[data-testid="open-log"]').click();
        await $(`[data-testid="log-row"][data-hash="${tip}"]`).waitForDisplayed({ timeout: 30000 });
        await untilLogDrawn();
        /** The commit at the top of the view of the log, and how far below that top its row starts. */
        const atTheTop = () =>
          browser.execute(() => {
            const top = document.querySelector('[data-testid="log-list"]').getBoundingClientRect().top;
            // The end of a row that shows only in the room above the next one does not count.
            const row = [...document.querySelectorAll('[data-testid="log-row"]')].find((found) => found.getBoundingClientRect().bottom > top + 8);
            return { hash: row.dataset.hash, offset: Math.round(row.getBoundingClientRect().top - top) };
          });
        await browser.execute(() => {
          document.querySelector('[data-testid="log-list"]').scrollTop = 20 * 28 + 10;
        });
        await browser.waitUntil(async () => (await atTheTop()).hash !== tip, { timeoutMsg: "the log did not scroll" });
        const before = await atTheTop();
        git(...FIXTURE_IDENTITY, "commit", "--quiet", "--allow-empty", "--message", "Above the place to keep");
        const newest = commitOf("HEAD");

        await $('[data-testid="log-refresh"]').click();
        await $(`[data-testid="log-row"][data-hash="${newest}"]`).waitForExist({ timeout: 30000 });
        await untilLogRead();

        assert.deepEqual(await atTheTop(), before);
      } finally {
        await leaveLogAndWaitForOperations();
        await endOperationAndReturnToMain("smoke/keep-place");
      }
    });

    it("marks one lead among the commits a Shift+click selects, and keeps a commit an arrow selects whole in view", async () => {
      /** The commits the log draws, in its order: the hash of each, and whether it is selected and the lead. */
      const drawnRows = () =>
        browser.execute(() =>
          [...document.querySelectorAll('[data-testid="log-row"]')].map((row) => ({
            hash: row.dataset.hash,
            selected: row.classList.contains("selected"),
            lead: row.classList.contains("lead"),
          })),
        );
      // Dispatched, as a click with Shift held is not typed the same by every WebDriver.
      const clickRow = (hash, shiftKey = false) =>
        browser.execute(
          (clicked, range) =>
            document
              .querySelector(`[data-testid="log-row"][data-hash="${clicked}"]`)
              .dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: range })),
          hash,
          shiftKey,
        );
      /** Waits until the commits selected are `hashes`, the first of them the only lead and the one whose details show. */
      const expectSelected = async (hashes) => {
        const shown = async () => ({
          selected: (await drawnRows()).filter((row) => row.selected).map((row) => row.hash),
          leads: (await drawnRows()).filter((row) => row.lead).map((row) => row.hash),
          details: await browser.execute(() => document.querySelector('[data-testid="log-details"] .log-hash-value')?.textContent ?? null),
        });
        const wanted = JSON.stringify({ selected: hashes, leads: [hashes[0]], details: hashes[0] });
        await browser.waitUntil(async () => JSON.stringify(await shown()) === wanted, {
          timeout: 30000,
          timeoutMsg: `the log did not show ${wanted}`,
        });
      };
      /** How far the row of the lead is inside the top and the bottom of the list, in pixels: negative where the list cuts it. */
      const roomAroundLead = () =>
        browser.execute(() => {
          const list = document.querySelector('[data-testid="log-list"]').getBoundingClientRect();
          const row = document.querySelector('[data-testid="log-row"].lead').getBoundingClientRect();
          return { above: Math.round(row.top - list.top), below: Math.round(list.bottom - row.bottom) };
        });
      /** Scrolls the log to `top`, and selects the last commit that shows whole there. Resolves to the one after it. */
      const selectLastWhole = async (top) => {
        await browser.execute((to) => {
          document.querySelector('[data-testid="log-list"]').scrollTop = to;
        }, top);
        // The log draws the rows of where it is scrolled to in the next frame.
        const found = await browser.waitUntil(
          () =>
            browser.execute(() => {
              const edge = document.querySelector('[data-testid="log-list"]').getBoundingClientRect().bottom;
              const rows = [...document.querySelectorAll('[data-testid="log-row"]')];
              const cut = rows.findIndex((row) => row.getBoundingClientRect().bottom > edge);
              return cut > 0 ? { last: rows[cut - 1].dataset.hash, next: rows[cut].dataset.hash } : null;
            }),
          { timeout: 30000, timeoutMsg: "no commit shows under the ones in view" },
        );
        await clickRow(found.last);
        await expectSelected([found.last]);
        return found.next;
      };
      try {
        // On a branch of its own, so main keeps its commits: enough of them for the log to scroll.
        git("switch", "--quiet", "--create", "smoke/lead");
        for (let made = 1; made <= 60; made += 1) {
          git(...FIXTURE_IDENTITY, "commit", "--quiet", "--allow-empty", "--message", `To scroll past, ${made}`);
        }

        await $('[data-testid="open-log"]').click();
        await $(`[data-testid="log-row"][data-hash="${commitOf("HEAD")}"]`).waitForDisplayed({ timeout: 30000 });
        await untilLogRead();

        const [first, second, third] = (await drawnRows()).map((row) => row.hash);
        await clickRow(first);
        await expectSelected([first]);
        await clickRow(third, true);
        await expectSelected([first, second, third]);

        // An arrow at the bottom of the rows in view brings the next one in whole, with the room its plate keeps.
        const next = await selectLastWhole(300);
        await browser.execute(() => document.querySelector('[data-testid="log-list"]').focus());
        await browser.keys(["ArrowDown"]);
        await expectSelected([next]);
        const room = await roomAroundLead();
        assert.ok(room.above >= 4 && room.below >= 4, `the list cuts the row selected: ${JSON.stringify(room)}`);

        // One ring says where the keyboard is: that row's while it shows, and the list's own once it is scrolled out of view.
        const expectListRing = (rings, when) =>
          browser.waitUntil(
            () =>
              browser.execute(
                (wanted) => (getComputedStyle(document.querySelector('[data-testid="log-list"]')).outlineStyle !== "none") === wanted,
                rings,
              ),
            { timeout: 30000, timeoutMsg: `the log ${rings ? "has no ring" : "keeps its own ring"} ${when}` },
          );
        await expectListRing(false, "with the row selected in view");
        await browser.execute(() => {
          document.querySelector('[data-testid="log-list"]').scrollTop = 0;
        });
        await expectListRing(true, "with the row selected out of view");
      } finally {
        await leaveLogAndWaitForOperations();
        await endOperationAndReturnToMain("smoke/lead");
      }
    });

    // The panel commits as who the user said in the case that commits from it first.
    it("reverts a commit from the commit menu of the log, and commits the inverse commit from the panel as it starts", async () => {
      const file = "reverted.txt";
      const subject = "The commit the revert undoes";
      /** Commits `file` holding `text`, without a line end, which `core.autocrlf` would change when the app's git writes the file. */
      const commitFile = (text, message) => {
        fs.writeFileSync(inRepository(file), text);
        git("add", "--", file);
        commitStaged(process.env.GIKLI_E2E_REPOSITORY, sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX), message);
      };
      const staged = await unstageAll();
      try {
        // On a branch of its own, so main keeps its commits.
        git("switch", "--quiet", "--create", "smoke/revert");
        commitFile("before", "Before the reverted commit");
        commitFile("after", subject);
        const reverted = commitOf("HEAD");

        await $('[data-testid="open-log"]').click();
        const row = `[data-testid="log-row"][data-hash="${reverted}"]`;
        await $(row).waitForDisplayed({ timeout: 30000 });
        await untilLogRead();
        // The right-click selects the commit alone, and opens its menu.
        await openContextMenu(row);
        const revert = $('[data-testid="commit-menu"] [data-testid="commit-revert"]');
        await revert.waitForEnabled({ timeout: 30000 });
        await revert.click();

        await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
        const ticked = async () => {
          const paths = [];
          for (const item of await $$('[data-testid="change"]:has([data-testid="commit-tick"])')) {
            if (await item.$('[data-testid="commit-tick"]').isSelected()) {
              paths.push(await item.getAttribute("data-path"));
            }
          }
          return paths;
        };
        await browser.waitUntil(async () => JSON.stringify(await ticked()) === JSON.stringify([file]), {
          timeout: 30000,
          timeoutMsg: "the panel did not tick the reverted file alone",
        });
        const message = $('[data-testid="commit-message"]');
        await browser.waitUntil(async () => (await message.getValue()).startsWith(`Revert "${subject}"`), {
          timeout: 30000,
          timeoutMsg: "the panel did not start from the automatic message of the revert",
        });
        assert.equal(commitOf("HEAD"), reverted, "nothing is committed before the panel");

        await $('[data-testid="commit-submit"]').click();

        await browser.waitUntil(() => commitOf("HEAD") !== reverted, { timeout: 30000, timeoutMsg: "the inverse commit was not made" });
        assert.equal(commitOf("HEAD~1"), reverted, "the inverse commit goes on top of the reverted one");
        assert.equal(git("log", "-1", "--format=%s", "HEAD"), `Revert "${subject}"\n`);
        assert.equal(commitOf(`HEAD:${file}`), commitOf(`${reverted}~1:${file}`), "the file is back as it was before the reverted commit");
        assert.equal(hasRef("REVERT_HEAD"), false, "no revert is left in progress");
        assert.equal(git("status", "--porcelain", "--", file), "", "the working tree has nothing left of the revert");
      } finally {
        // The next cases start from main, whatever this one left.
        await leaveLogAndWaitForOperations();
        await endOperationAndReturnToMain("smoke/revert");
        await stageAgain(staged);
      }
    });

    it("asks before a commit from the panel leaves changes out of a merge in progress, and commits the merge once confirmed", async () => {
      const file = "merged.txt";
      const unticked = "left out of the merge.txt";
      const staged = await unstageAll();
      try {
        // On branches of their own, so main keeps its commits.
        git("switch", "--quiet", "--create", "smoke/merge-into");
        commitFileHolding(unticked, "before", "Before the merge");
        git("switch", "--quiet", "--create", "smoke/merge-from");
        commitFileHolding(file, "merged", "On the branch the merge brings in");
        const brought = commitOf("HEAD");
        git("switch", "--quiet", "smoke/merge-into");
        const base = commitOf("HEAD");
        git("merge", "--quiet", "--no-ff", "--no-commit", "smoke/merge-from");
        fs.writeFileSync(inRepository(unticked), "edited during the merge");

        // What the merge brought and the edit come into the Active changelist, and so are ticked.
        const tick = (path) => $(`[data-testid="change"][data-path="${path}"] [data-testid="commit-tick"]`);
        await readChangesAgain();
        // The banner of the merge comes once its operation is read. In a narrow window it takes a line, which moves the list down: a
        // click before it lands on another row.
        await $('[data-testid="operation-banner"][data-kind="merge"]').waitForDisplayed({ timeout: 30000 });
        for (const path of [file, unticked]) {
          await browser.waitUntil(async () => (await tick(path).isExisting()) && tick(path).isSelected(), {
            timeout: 30000,
            timeoutMsg: `${path} was not ticked`,
          });
        }
        await tick(unticked).click();
        await $('[data-testid="commit-message"]').setValue("Merge from the panel");
        const check = $('[data-testid="commit-merge-check"]');
        const leftOut = async () => {
          const paths = [];
          for (const item of await $$('[data-testid="commit-merge-check-file"]')) {
            paths.push(await item.getAttribute("data-path"));
          }
          return paths;
        };

        const statusBefore = git("status", "--porcelain");
        await $('[data-testid="commit-submit"]').click();
        await check.waitForDisplayed({ timeout: 30000 });
        const listed = await leftOut();
        assert.ok(listed.includes(unticked), "the change left out is listed");
        assert.ok(!listed.includes(file), "a ticked change is not left out");
        await $('[data-testid="commit-merge-check-cancel"]').click();
        await check.waitForDisplayed({ timeout: 30000, reverse: true });
        assert.equal(commitOf("HEAD"), base, "nothing is committed on cancel");
        assert.ok(hasRef("MERGE_HEAD"), "the merge stays in progress");
        assert.equal(git("status", "--porcelain"), statusBefore, "cancelling changes nothing");

        await $('[data-testid="commit-submit"]').click();
        await check.waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="commit-merge-check-proceed"]').click();

        await browser.waitUntil(() => commitOf("HEAD") !== base, { timeout: 30000, timeoutMsg: "the merge commit was not made" });
        assert.equal(git("rev-parse", "HEAD^1", "HEAD^2"), `${base}\n${brought}\n`, "the commit is the merge commit");
        assert.equal(hasRef("MERGE_HEAD"), false, "no merge is left in progress");
        assert.equal(git("diff", "--name-only", "HEAD^1", "HEAD"), `${file}\n`, "the change left out stays out of the merge commit");
        assert.equal(git("diff", "--name-only", "HEAD", "--", unticked), `${unticked}\n`, "the change left out stays a local change");
      } finally {
        // The next cases start from main, whatever this one left. main has no file left out, so its edit goes first.
        if (hasRef("MERGE_HEAD")) {
          await gitPastIndexLock("merge", "--abort");
        }
        if (fs.existsSync(inRepository(unticked))) {
          await gitPastIndexLock("checkout", "HEAD", "--", unticked);
        }
        await endOperationAndReturnToMain("smoke/merge-into", "smoke/merge-from");
        await stageAgain(staged);
      }
    });

    // As in JetBrains, whose check looks only at the Repositories of the ticked changes of the Changelists.
    it("does not ask before a commit from the panel with only Unversioned Files ticked during a merge", async () => {
      const file = "merged alone.txt";
      const unversioned = "unversioned during the merge.txt";
      const staged = await unstageAll();
      try {
        // On branches of their own, so main keeps its commits.
        git("switch", "--quiet", "--create", "smoke/merge-into");
        git("switch", "--quiet", "--create", "smoke/merge-from");
        // Without a line end, which `core.autocrlf` would change when the app's git writes the file.
        fs.writeFileSync(inRepository(file), "merged");
        git("add", "--", file);
        commitStaged(process.env.GIKLI_E2E_REPOSITORY, sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX), "On the branch the merge brings in");
        const brought = commitOf("HEAD");
        git("switch", "--quiet", "smoke/merge-into");
        const base = commitOf("HEAD");
        git("merge", "--quiet", "--no-ff", "--no-commit", "smoke/merge-from");
        fs.writeFileSync(inRepository(unversioned), "new");

        const tick = (path) => $(`[data-testid="change"][data-path="${path}"] [data-testid="commit-tick"]`);
        await readChangesAgain();
        // The banner of the merge comes once its operation is read. In a narrow window it takes a line, which moves the list down: a
        // click before it lands on another row.
        await $('[data-testid="operation-banner"][data-kind="merge"]').waitForDisplayed({ timeout: 30000 });
        await browser.waitUntil(async () => (await tick(file).isExisting()) && (await tick(unversioned).isExisting()), {
          timeout: 30000,
          timeoutMsg: "the panel did not show the merged file and the Unversioned File",
        });
        // Every change of the Changelists unticked. A read can draw the rows again, so each box is looked for anew.
        const tickedInChangelists = async () => {
          for (const box of await $$('[data-testid="changelist"] [data-testid="commit-tick"]')) {
            if (await box.isSelected()) {
              return box;
            }
          }
          return null;
        };
        for (let box = await tickedInChangelists(), clicks = 0; box !== null; box = await tickedInChangelists(), clicks++) {
          assert.ok(clicks < 100, "the changes of the Changelists could not be unticked");
          await box.click();
        }
        await tick(unversioned).click();
        await $('[data-testid="commit-message"]').setValue("Merge with the new file alone");

        await $('[data-testid="commit-submit"]').click();

        await browser.waitUntil(() => commitOf("HEAD") !== base, { timeout: 30000, timeoutMsg: "the merge commit was not made" });
        // The commit stages again what it left out once HEAD has moved, as the last step of its operation. Before that is
        // over, the cleanup below would take the file out of the index and off the disk, and the app would then stage it
        // again: the case after this one would find it staged, and fail to stage it once more with no file on disk.
        await browser.waitUntil(() => git("diff", "--cached", "--name-only", "--", file) === `${file}\n`, {
          timeout: 30000,
          timeoutMsg: "what the merge brought was not staged again after the commit",
        });
        assert.equal(await $('[data-testid="commit-merge-check"]').isDisplayed(), false, "the panel did not ask");
        assert.equal(git("rev-parse", "HEAD^1", "HEAD^2"), `${base}\n${brought}\n`, "the commit is the merge commit");
        assert.equal(git("diff", "--name-only", "HEAD^1", "HEAD"), `${unversioned}\n`, "the commit holds the Unversioned File alone");
      } finally {
        // The next cases start from main, whatever this one left. What the merge brought and the commit left out is staged.
        if (hasRef("MERGE_HEAD")) {
          await gitPastIndexLock("merge", "--abort");
        }
        await gitPastIndexLock("rm", "--cached", "--quiet", "--ignore-unmatch", "--", file);
        fs.rmSync(inRepository(file), { force: true });
        await endOperationAndReturnToMain("smoke/merge-into", "smoke/merge-from");
        fs.rmSync(inRepository(unversioned), { force: true });
        await stageAgain(staged);
      }
    });

    // Force Add to Git on a conflicted file stages its conflict markers as resolved (issue #443).
    it("offers no way to add a conflicted file to git, and keeps a selected range of them over a new read", async () => {
      const files = ["conflicted.txt", "conflicted too.txt"];
      const unversioned = "unversioned beside the conflicts.txt";
      const row = (file) => `[data-testid="conflicts-group"] [data-testid="change"][data-path="${file}"]`;
      const menuItems = async () => {
        await openContextMenu(row(files[0]));
        const items = [];
        for (const item of await $$('[data-testid="change-menu"] [role="menuitem"]')) {
          items.push(await item.getAttribute("data-testid"));
        }
        await browser.keys([Key.Escape]);
        return items;
      };
      // Dispatched, as a click with Shift held is not typed the same by every WebDriver.
      const clickRow = (file, shiftKey) =>
        browser.execute(
          (selector, range) => document.querySelector(selector).dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: range })),
          inTabInView(row(file)),
          shiftKey,
        );
      const selected = async () => {
        const paths = [];
        for (const item of await $$('[data-testid="change"].selected')) {
          paths.push(await item.getAttribute("data-path"));
        }
        return paths.sort();
      };
      const staged = await unstageAll();
      let inStagingMode = false;
      try {
        // On branches of their own, so main keeps its commits.
        git("switch", "--quiet", "--create", "smoke/conflict-into");
        files.forEach((file) => commitFileHolding(file, "base", `Before the conflict on ${file}`));
        git("switch", "--quiet", "--create", "smoke/conflict-from");
        files.forEach((file) => commitFileHolding(file, "theirs", `Theirs of ${file}`));
        git("switch", "--quiet", "smoke/conflict-into");
        files.forEach((file) => commitFileHolding(file, "ours", `Ours of ${file}`));
        assert.throws(() => git(...FIXTURE_IDENTITY, "merge", "--quiet", "--no-edit", "smoke/conflict-from"), /failed/, "git stops on a conflict");

        await readChangesAgain();
        // The banner of the merge comes once its operation is read. In a narrow window it takes a line, which moves the list down: a
        // click before it lands on another row.
        await $('[data-testid="operation-banner"][data-kind="merge"]').waitForDisplayed({ timeout: 30000 });
        await $(row(files[0])).waitForDisplayed({ timeout: 30000 });
        assert.deepEqual(await menuItems(), ["show-file-history"], "in Changelist mode");

        const range = [...files].sort();
        await clickRow(range[0], false);
        await clickRow(range[1], true);
        assert.deepEqual(await selected(), range, "Shift+click selects the range");
        // A new file, so that the read draws the rows again.
        fs.writeFileSync(inRepository(unversioned), "new");
        await readChangesAgain();
        await $(`[data-testid="change"][data-path="${unversioned}"]`).waitForDisplayed({ timeout: 30000 });
        assert.deepEqual(await selected(), range, "a new read keeps the selection");

        await toggleSetting("staging-mode");
        inStagingMode = true;
        await $('[data-testid="unstaged-changes"]').waitForDisplayed({ timeout: 30000 });
        await idleRefresh();
        assert.deepEqual(await menuItems(), ["show-file-history"], "in Staging mode");
      } finally {
        if (inStagingMode) {
          await toggleSetting("staging-mode");
        }
        // The next cases start from main, whatever this one left.
        if (hasRef("MERGE_HEAD")) {
          await gitPastIndexLock("merge", "--abort");
        }
        fs.rmSync(inRepository(unversioned), { force: true });
        await endOperationAndReturnToMain("smoke/conflict-into", "smoke/conflict-from");
        await stageAgain(staged);
      }
    });

    it("says why an amend from the panel is refused during a rebase stopped on a merge", async () => {
      const file = "rebased merge.txt";
      /** Whether git keeps a rebase in `rebase-merge` in the smoke test's repository, as it does for one with `--rebase-merges`. */
      const rebasing = () => fs.existsSync(path.resolve(process.env.GIKLI_E2E_REPOSITORY, git("rev-parse", "--git-path", "rebase-merge").trim()));
      const amend = $('[data-testid="commit-amend"]');
      const stopped = $('[data-testid="operation-banner"][data-kind="rebase"]');
      const staged = await unstageAll();
      try {
        // On branches of their own, so main keeps its commits: a merge resolved by hand, and a branch to rebase it onto.
        git("switch", "--quiet", "--create", "smoke/rebase-main");
        commitFileHolding(file, "base", "Before the rebased merge");
        git("switch", "--quiet", "--create", "smoke/rebase-side");
        commitFileHolding(file, "side", "The side of the rebased merge");
        git("switch", "--quiet", "smoke/rebase-main");
        commitFileHolding(file, "main", "The main of the rebased merge");
        assert.throws(() => git("merge", "--quiet", "--no-edit", "smoke/rebase-side"), /failed/, "git stops on a conflict");
        commitFileHolding(file, "both", "Merge the side");
        git("switch", "--quiet", "--create", "smoke/rebase-onto", "HEAD~2");
        commitFileHolding("rebased onto.txt", "onto", "Unrelated to the merge");
        git("switch", "--quiet", "smoke/rebase-main");
        // The cases before leave local changes, which the rebase keeps aside until it ends.
        assert.throws(
          () => git(...FIXTURE_IDENTITY, "-c", "rebase.autoStash=true", "rebase", "--quiet", "--rebase-merges", "smoke/rebase-onto"),
          /failed/,
          "git stops on the conflict of the merge",
        );
        assert.ok(rebasing() && hasRef("MERGE_HEAD"), "the rebase stopped on the merge");
        fs.writeFileSync(inRepository(file), "both");
        git("add", "--", file);
        const head = commitOf("HEAD");

        const tick = $(`[data-testid="change"][data-path="${file}"] [data-testid="commit-tick"]`);
        await readChangesAgain();
        // The status area reads again once the watcher tells of the rebase, and that draws the banner of the rebase in the
        // header, on a line of its own in a narrow window. Shown during a click on the panel, it moves the panel down under the pointer, so the click lands
        // on the row above: Unversioned File ticked in place of Amend (issue #244).
        await stopped.waitForDisplayed({ timeout: 30000 });
        await tick.waitForExist({ timeout: 30000 });
        if (!(await tick.isSelected())) {
          await tick.click();
        }
        await amend.click();
        await $('[data-testid="commit-message"]').setValue("The main, amended with the merge");
        await $('[data-testid="commit-submit"]').click();
        // Committing during a rebase asks first.
        await $('[data-testid="commit-warning"]').waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="commit-warning-proceed"]').click();

        const result = $('[data-testid="commit-result"]');
        await browser.waitUntil(async () => (await result.getProperty("textContent")) !== "", {
          timeout: 30000,
          timeoutMsg: "the panel did not say why the amend was refused",
        });
        assert.match(
          await result.getProperty("textContent"),
          /The rebase in this Repository stopped on a merge, and git does not amend the last commit until that merge is committed\./,
        );
        assert.equal(commitOf("HEAD"), head, "nothing is amended");
        assert.ok(rebasing() && hasRef("MERGE_HEAD"), "the rebase stays stopped on the merge");
      } finally {
        // The next cases start from main, with the local changes the rebase kept aside, and Amend unticked.
        if (await amend.isSelected()) {
          await amend.click().catch((error) => console.warn(`unticking Amend failed: ${error.message}`));
        }
        if (rebasing()) {
          await gitPastIndexLock("rebase", "--abort");
        }
        await endOperationAndReturnToMain("smoke/rebase-main", "smoke/rebase-side", "smoke/rebase-onto");
        await stageAgain(staged);
        // The banner goes once the status area reads again after the watcher sees the abort, which can be during
        // the next case. On a line of its own above the Project and the log, it moves them up as it goes, under the pointer of a click there:
        // on Linux, where the case after this one is skipped, a click on a branch in the log's branches pane landed on the
        // branch below it, or was pressed on one branch and released on the other, and chose none (issue #242).
        await stopped
          .waitForDisplayed({ timeout: 30000, reverse: true })
          .catch((error) => console.warn(`the banner of the rebase did not go: ${error.message}`));
      }
    });

    // One banner holds the actions of an Operation in progress: Resolve first while a file is in conflict, Commit Merge once none
    // is, and Abort, which asks first (issue #392).
    it("shows one banner for a merge half done, and asks before Abort aborts it", async () => {
      const file = "banner merge.txt";
      const banner = $('[data-testid="operation-banner"]');
      const action = (name) => $(`[data-testid="operation-banner-action"][data-action="${name}"]`);
      const offered = async () => {
        const actions = [];
        for (const button of await $$('[data-testid="operation-banner-action"]')) {
          actions.push(await button.getAttribute("data-action"));
        }
        return actions;
      };
      // Its name says all of it, whatever shows for the room there is. The changes, which have the files in conflict, are read apart.
      const untilNamed = async (name) => {
        await browser
          .waitUntil(async () => (await banner.getAttribute("aria-label")) === name, { timeout: 30000 })
          .catch(async () => assert.equal(await banner.getAttribute("aria-label"), name));
      };
      const question = $('[data-testid="abort-operation-dialog"]');
      const staged = await unstageAll();
      try {
        // On branches of their own, so main keeps its commits.
        git("switch", "--quiet", "--create", "smoke/banner-into");
        commitFileHolding(file, "base", "Before the merge of the banner");
        git("switch", "--quiet", "--create", "smoke/banner-from");
        commitFileHolding(file, "theirs", "Theirs of the banner");
        git("switch", "--quiet", "smoke/banner-into");
        commitFileHolding(file, "ours", "Ours of the banner");
        const head = commitOf("HEAD");
        assert.throws(() => git(...FIXTURE_IDENTITY, "merge", "--quiet", "--no-edit", "smoke/banner-from"), /failed/, "git stops on a conflict");

        await readChangesAgain();
        await banner.waitForDisplayed({ timeout: 30000 });
        assert.deepEqual(await offered(), ["resolve", "abort"], "Resolve first while a file is in conflict");
        assert.match(await action("resolve").getAttribute("class"), /\bbutton-primary\b/, "Resolve is the primary pill");
        assert.match(await action("abort").getAttribute("class"), /\bbutton-danger\b/, "Abort is a danger action");
        assert.equal(await banner.$('[data-testid="dismiss-notification"]').isExisting(), false, "the banner cannot be dismissed");
        assert.equal(await $('.view-header [data-testid="operation-banner"]').isExisting(), true, "the banner is in the header of the view");
        assert.equal(await $$('[data-testid="status-area"] [data-testid="operation-in-progress"]').length, 0, "the Status area does not repeat it");
        await untilNamed("Merging, smoke/banner-from into smoke/banner-into, 1 file in conflict");

        // Abort changes nothing until the question is confirmed: Cancel and Escape leave the merge as it was.
        await action("abort").click();
        await question.waitForDisplayed({ timeout: 30000 });
        assert.equal(
          await browser.execute(() => document.activeElement?.getAttribute("data-testid")),
          "abort-operation-cancel",
          "the question starts on Cancel",
        );
        await $('[data-testid="abort-operation-cancel"]').click();
        await question.waitForDisplayed({ timeout: 30000, reverse: true });
        await action("abort").click();
        await question.waitForDisplayed({ timeout: 30000 });
        await browser.keys([Key.Escape]);
        await question.waitForDisplayed({ timeout: 30000, reverse: true });
        assert.ok(hasRef("MERGE_HEAD"), "the merge is still half done");

        // Once the file is resolved the banner follows, with no refresh by the user, under the dialog its Resolve opened too.
        const conflicts = $('[data-testid="conflicts"]');
        await action("resolve").click();
        await conflicts.waitForDisplayed({ timeout: 30000 });
        fs.writeFileSync(inRepository(file), "both");
        git("add", "--", file);
        await browser.waitUntil(async () => (await offered()).join() === "commitMerge,abort", {
          timeout: 30000,
          timeoutMsg: "the banner did not offer Commit Merge once the file was resolved",
        });
        assert.match(await action("commitMerge").getAttribute("class"), /\bbutton-primary\b/, "Commit Merge is the primary pill");
        await untilNamed("Merging, smoke/banner-from into smoke/banner-into, no file in conflict");
        await $('[data-testid="conflicts-close"]').click();
        await conflicts.waitForDisplayed({ timeout: 30000, reverse: true });
        assert.equal(
          await browser.execute(() => document.activeElement?.getAttribute("data-action")),
          "commitMerge",
          "the focus goes back to the next step of the banner",
        );

        await action("abort").click();
        await question.waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="abort-operation-abort"]').click();
        await browser.waitUntil(() => !hasRef("MERGE_HEAD"), { timeout: 30000, timeoutMsg: "the merge was not aborted" });
        await banner.waitForDisplayed({ timeout: 30000, reverse: true });
        assert.equal(commitOf("HEAD"), head, "HEAD is where it was before the merge");
      } finally {
        if (hasRef("MERGE_HEAD")) {
          await gitPastIndexLock("merge", "--abort");
        }
        await endOperationAndReturnToMain("smoke/banner-into", "smoke/banner-from");
        await stageAgain(staged);
      }
    });

    // A browser drops a click whose button was taken out of the page between the press and the
    // release. The status area reads again whenever the changes watcher sees the Repository change, as just
    // after a checkout, so a click on the branch there could be lost on its way (issue #154).
    itOffLinux("opens the branch selector from the status area when it reads again during the click", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const branch = $('[data-testid="status-branch"]');
      const counts = $('[data-testid="status-counts"]');
      await browser.waitUntil(async () => (await branch.getText()) === "main", { timeout: 30000, timeoutMsg: "the status area did not show main" });
      runGit(repository, gitconfig, "branch", "smoke/upstream", "HEAD~1");

      await branch.execute((target) => target.scrollIntoView({ block: "nearest", inline: "nearest" }));
      // One pointer for the press and the release: WebdriverIO gives each action a pointer of its own unless it is named.
      const pointer = () => browser.action("pointer", { id: "status-branch-click" });
      await pointer().move({ origin: await branch }).down().perform(true);
      // Only the configuration changes, which the changes watcher sees, and the status area reads again.
      runGit(repository, gitconfig, "branch", "--set-upstream-to=smoke/upstream");
      await counts.waitForDisplayed({ timeout: 30000 });
      await pointer().up().perform();

      const selector = $('[data-testid="branch-selector"]');
      await selector.waitForDisplayed({ timeout: 30000 });
      await $('[data-testid="branch-selector-close"]').click();
      await selector.waitForDisplayed({ timeout: 30000, reverse: true });
      runGit(repository, gitconfig, "branch", "--unset-upstream");
      runGit(repository, gitconfig, "branch", "--delete", "--force", "smoke/upstream");
      await counts.waitForDisplayed({ timeout: 30000, reverse: true });
    });

    // The banner shows in every view, and so does the notice of why one of its actions failed (issue #524, issue #529).
    it("says over the view in view, whichever it is, why Abort failed", async () => {
      const file = "failed abort.txt";
      const lock = inRepository(path.join(".git", "index.lock"));
      const failures = '[data-testid="action-messages"]';
      const shown = `${failures} [data-testid="failure-explanation"]`;
      const abort = async () => {
        await $('[data-testid="operation-banner-action"][data-action="abort"]').click();
        await $('[data-testid="abort-operation-dialog"]').waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="abort-operation-abort"]').click();
      };
      const staged = await unstageAll();
      try {
        // On branches of their own, so main keeps its commits.
        git("switch", "--quiet", "--create", "smoke/abort-into");
        commitFileHolding(file, "base", "Before the merge of the failed abort");
        git("switch", "--quiet", "--create", "smoke/abort-from");
        commitFileHolding(file, "theirs", "Theirs of the failed abort");
        git("switch", "--quiet", "smoke/abort-into");
        commitFileHolding(file, "ours", "Ours of the failed abort");
        assert.throws(() => git(...FIXTURE_IDENTITY, "merge", "--quiet", "--no-edit", "smoke/abort-from"), /failed/, "git stops on a conflict");

        await readChangesAgain();
        await $('[data-testid="operation-banner"]').waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="open-log"]').click();
        await $('[data-testid="log"]').waitForDisplayed({ timeout: 30000 });
        await untilLogRead();

        fs.writeFileSync(lock, "");
        await abort();
        await $(shown).waitForDisplayed({ timeout: 30000 });
        assert.equal(await $(failures).getAttribute("role"), "alert", "the failure is in a live region");
        assert.equal(await $$('[data-testid="project"] > .message').length, 0, "nothing goes to the top of Changes");

        await browser.execute((failure) => failure.setAttribute("data-first", ""), await $(shown));
        await abort();
        await $(`${shown}:not([data-first])`).waitForDisplayed({ timeout: 30000 });
        assert.equal(await $$(failures).length, 1, "a second failure replaces the first");

        await $('[data-testid="open-stashes"]').click();
        await $(shown).waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="nav-changes"]').click();
        await $(shown).waitForDisplayed({ timeout: 30000 });
        await openDiff(file);
        await $(shown).waitForDisplayed({ timeout: 30000 });
        assert.equal(await $('[data-testid="diff"] .view-header [data-testid="operation-banner"]').isDisplayed(), true, "the banner is in the header of the diff");
        await closeDiff();

        // Resolve is an action of the banner too: one that works takes the failure away.
        await $('[data-testid="operation-banner-action"][data-action="resolve"]').click();
        await $('[data-testid="conflicts"]').waitForDisplayed({ timeout: 30000 });
        assert.equal(await $(failures).isExisting(), false, "Resolve left the failure before it");
        await $('[data-testid="conflicts-close"]').click();
        await $('[data-testid="conflicts"]').waitForDisplayed({ timeout: 30000, reverse: true });

        await $('[data-testid="open-log"]').click();
        await $('[data-testid="log"]').waitForDisplayed({ timeout: 30000 });
        await untilLogRead();
        // gikli offers Remove Lock only while no git runs in the Repository, and the reads the end of an Abort starts run while
        // the core looks for one: they wait until the lock is gone.
        const removeLock = `${shown} [data-testid="failure-action"][data-action="removeIndexLock"]`;
        const sendHeld = await holdCommands({ but: ["take_operation_action", "take_failure_action"] });
        try {
          await abort();
          await $(removeLock).waitForDisplayed({ timeout: 30000 });
          await $(removeLock).click();
          await answerQuestion("removeIndexLock", { confirm: true });
          await browser.waitUntil(() => !fs.existsSync(lock), { timeout: 30000, timeoutMsg: "Remove Lock left the lock" });
        } finally {
          await sendHeld();
        }

        // A Restore still running as Abort fails takes nothing of that failure away when it works.
        const kept = "smoke/abort-kept";
        const repository = process.env.GIKLI_E2E_REPOSITORY;
        git("branch", kept);
        await browser.execute(
          (root, names) => window.__TAURI_INTERNALS__.invoke("delete_branches", { project: root, repository: { root }, names }),
          repository,
          [kept],
        );
        const notification = $('[data-testid="notification"][data-kind="branchesDeleted"]');
        await notification.waitForDisplayed({ timeout: 30000 });
        const sendRestore = await holdCommands({ only: ["act_on_notification"] });
        try {
          await notification.$('[data-testid="notification-action"][data-action="restoreBranches"]').click();
          fs.writeFileSync(lock, "");
          await abort();
          await $(shown).waitForDisplayed({ timeout: 30000 });
        } finally {
          await sendRestore();
        }
        await notification.waitForExist({ timeout: 30000, reverse: true });
        assert.equal(await $(shown).isDisplayed(), true, "a Restore that ended late took the newer failure away");
        fs.rmSync(lock);
        git("branch", "--delete", "--force", kept);

        await abort();
        await browser.waitUntil(() => !hasRef("MERGE_HEAD"), { timeout: 30000, timeoutMsg: "the merge was not aborted" });
        await $(failures).waitForExist({ timeout: 30000, reverse: true, timeoutMsg: "an Abort that worked left the failure before it" });
      } finally {
        fs.rmSync(lock, { force: true });
        if (await $('[data-testid="diff"]').isDisplayed()) {
          await closeDiff().catch((error) => console.warn(`closing the diff failed: ${error.message}`));
        }
        await $('[data-testid="nav-changes"]')
          .click()
          .catch((error) => console.warn(`going back to Changes failed: ${error.message}`));
        if (hasRef("MERGE_HEAD")) {
          await gitPastIndexLock("merge", "--abort");
        }
        await endOperationAndReturnToMain("smoke/abort-into", "smoke/abort-from");
        await stageAgain(staged);
      }
    });

    it("renames a branch and deletes it from the branches pane, and restores it from the notification", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      runGit(repository, gitconfig, "branch", "smoke/rename", "HEAD");
      const hasBranch = (name) => runGit(repository, gitconfig, "branch", "--list", name).trim() !== "";
      const inPane = (name) => $(`[data-testid="log-branches-list"] [data-testid="branch"][data-name="${name}"]`);

      await $('[data-testid="open-log"]').click();
      await showBranchesPane();
      await inPane("smoke/rename").waitForDisplayed({ timeout: 30000 });
      await chooseInBranchesPane(inPane("smoke/rename"));
      await $('[data-testid="log-rename-branch"]').click();
      const rename = $('[data-testid="rename-branch"]');
      await rename.waitForDisplayed({ timeout: 30000 });
      await $('[data-testid="rename-branch-name"]').setValue("smoke/renamed");
      await $('[data-testid="rename-branch-rename"]').click();
      await rename.waitForDisplayed({ timeout: 30000, reverse: true });
      await inPane("smoke/renamed").waitForDisplayed({ timeout: 30000 });
      assert.equal(hasBranch("smoke/rename"), false);
      assert.equal(hasBranch("smoke/renamed"), true);

      // The log was filtered by the renamed branch, and shows every branch again.
      await chooseInBranchesPane(inPane("smoke/renamed"));
      await $('[data-testid="log-delete-branches"]').click();
      const remove = $('[data-testid="delete-branches"]');
      await remove.waitForDisplayed({ timeout: 30000 });
      const ticked = $('[data-testid="delete-branches-branch"][data-name="smoke/renamed"]');
      await ticked.waitForDisplayed({ timeout: 30000 });
      assert.equal(await ticked.isSelected(), true, "the branch chosen in the pane is ticked");
      await $('[data-testid="delete-branches-delete"]').click();
      await remove.waitForDisplayed({ timeout: 30000, reverse: true });
      const notification = $('[data-testid="notification"][data-kind="branchesDeleted"]');
      await notification.waitForDisplayed({ timeout: 30000 });
      assert.match(await notification.getText(), /smoke\/renamed/);
      assert.equal(hasBranch("smoke/renamed"), false);

      // A branch that took the name back makes Restore fail: it says why in a notice of its own, over the Log (issue #524).
      const restore = notification.$('[data-testid="notification-action"][data-action="restoreBranches"]');
      const failure = '[data-testid="action-messages"][data-tone="error"]';
      const why = $(failure);
      runGit(repository, gitconfig, "branch", "smoke/renamed", "HEAD");
      await restore.click();
      await untilDisplayedText(failure, (text) => text.includes("smoke/renamed"), "the Log did not say why Restore failed");
      runGit(repository, gitconfig, "branch", "--delete", "--force", "smoke/renamed");

      await restore.click();
      await notification.waitForDisplayed({ timeout: 30000, reverse: true });
      await why.waitForExist({ timeout: 30000, reverse: true });
      assert.equal(hasBranch("smoke/renamed"), true);
      await inPane("smoke/renamed").waitForDisplayed({ timeout: 30000 });

      await $('[data-testid="nav-changes"]').click();
      await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
      runGit(repository, gitconfig, "branch", "--delete", "--force", "smoke/renamed");
    });

    it("keeps a directory closed in the branches pane as the pane is drawn again", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      runGit(repository, gitconfig, "branch", "smoke-closed/inside", "HEAD");
      const inPane = (name) => $(`[data-testid="log-branches-list"] [data-testid="branch"][data-name="${name}"]`);
      const directory = '[data-testid="log-branches-list"] [data-testid="branch-directory"][data-path="smoke-closed"]';
      const isOpen = () => $(directory).getProperty("open");

      await $('[data-testid="open-log"]').click();
      await showBranchesPane();
      await inPane("smoke-closed/inside").waitForDisplayed({ timeout: 30000 });
      await untilLogRead();
      await $(`${directory} > summary`).click();
      await inPane("smoke-closed/inside").waitForDisplayed({ timeout: 30000, reverse: true });
      await chooseInBranchesPane(inPane("main"));
      assert.equal(await isOpen(), false, "picking a branch leaves it closed");

      // A branch in a directory of its own shows that the pane was drawn again, with that directory open.
      runGit(repository, gitconfig, "branch", "smoke-appeared/inside", "HEAD");
      await $('[data-testid="log-refresh"]').click();
      await inPane("smoke-appeared/inside").waitForDisplayed({ timeout: 30000 });
      assert.equal(await isOpen(), false, "a refresh leaves it closed");

      // Open again for the cases after this one, which share the tab.
      await untilLogRead();
      await $(`${directory} > summary`).click();
      await inPane("smoke-closed/inside").waitForDisplayed({ timeout: 30000 });
      await chooseInBranchesPane($('[data-testid="log-all-branches"]'));
      await $('[data-testid="nav-changes"]').click();
      await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
      runGit(repository, gitconfig, "branch", "--delete", "--force", "smoke-closed/inside", "smoke-appeared/inside");
    });

    it("searches the branches in the pane with the keyboard, and filters the log by the one picked while a search leaves it out", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      // A commit of its own each, which tells the log filtered by one from the log of every branch.
      const branches = ["smoke-found/picked", "smoke-found/other"];
      for (const branch of branches) {
        const commit = runGit(repository, gitconfig, ...FIXTURE_IDENTITY, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", branch).trim();
        runGit(repository, gitconfig, "branch", branch, commit);
      }
      const [picked, other] = branches;
      const pane = '[data-testid="log-branches-list"]';
      const inPane = (name) => $(`${pane} [data-testid="branch"][data-name="${name}"]`);
      const listed = () =>
        browser.execute(
          (selector) => [...document.querySelectorAll(selector)].map((branch) => branch.dataset.name),
          inTabInView(`${pane} [data-testid="branch"]`),
        );
      const search = $('[data-testid="log-branches-search"]');
      const expectListed = (names) =>
        browser.waitUntil(async () => (await listed()).join() === names.join(), {
          timeout: 30000,
          timeoutMsg: `the pane did not list ${names.join()} alone`,
        });
      const focused = () => browser.execute(() => document.activeElement?.dataset.name ?? document.activeElement?.dataset.testid ?? null);
      const expectFirst = (subject) =>
        browser.waitUntil(async () => (await $('[data-testid="log-row"] .log-subject').getProperty("textContent")) === subject, {
          timeout: 30000,
          timeoutMsg: `the log did not start at ${subject}`,
        });
      const mark = $('[data-testid="log-filter-mark"]');
      const toggle = $('[data-testid="log-branches-group"]');
      const directories = () => displayedCount(`${pane} [data-testid="branch-directory"]`);

      try {
        await $('[data-testid="open-log"]').click();
        await showBranchesPane();
        await inPane(picked).waitForDisplayed({ timeout: 30000 });
        await untilLogRead();

        await search.click();
        await browser.keys("found/picked");
        await expectListed([picked]);
        assert.equal(await $('[data-testid="log-all-branches"]').isExisting(), false, "All branches shows during a search");
        await browser.keys(Key.Enter);
        await mark.waitForDisplayed({ timeout: 30000 });
        await expectFirst(picked);
        assert.equal(await focused(), "log-branches-search", "the pick took the focus off the search");

        await search.setValue("found/other");
        await expectListed([other]);
        await untilLogRead();
        await expectFirst(picked);
        assert.match(await mark.getProperty("textContent"), /smoke-found\/picked/);
        assert.equal(await focused(), "log-branches-search");

        await browser.keys(Key.Escape);
        await inPane(picked).waitForDisplayed({ timeout: 30000 });
        assert.equal(await search.getValue(), "");
        assert.equal(await inPane(picked).getAttribute("aria-selected"), "true");
        // The list is one tab stop, at the branch picked, and Enter leaves the focus there.
        await browser.keys(Key.Tab);
        await browser.keys(Key.Tab);
        assert.equal(await focused(), picked, "Tab did not reach the list at the branch picked");
        await browser.keys(Key.ArrowUp);
        await browser.keys(Key.Enter);
        await expectFirst(other);
        assert.equal(await focused(), other, "the focus did not stay on the row as the pane was drawn again");

        assert.notEqual(await directories(), 0);
        await toggle.click();
        await browser.waitUntil(async () => (await directories()) === 0, { timeout: 30000, timeoutMsg: "the pane kept its directories" });
        assert.equal(await toggle.getAttribute("aria-pressed"), "false");
        await toggle.click();
        await browser.waitUntil(async () => (await directories()) !== 0, { timeout: 30000, timeoutMsg: "the directories did not come back" });

        await $('[data-testid="log-filter-clear"]').click();
        await mark.waitForDisplayed({ timeout: 30000, reverse: true });
        assert.equal(await $('[data-testid="log-all-branches"]').getAttribute("aria-selected"), "true");
        assert.equal(await focused(), "log-branches-search", "the focus went with the mark");
        await untilLogRead();
      } finally {
        await $('[data-testid="nav-changes"]').click();
        await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
        runGit(repository, gitconfig, "branch", "--delete", "--force", ...branches);
      }
    });

    it("searches the log with Regex, Match case and a recent search, from the end of the search field", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const branch = "smoke-search/log";
      const [capital, small] = ["Searched Needle 42", "searched needle 7"];
      let tip = "HEAD";
      for (const subject of [capital, small]) {
        tip = runGit(repository, gitconfig, ...FIXTURE_IDENTITY, "commit-tree", "HEAD^{tree}", "-p", tip, "-m", subject).trim();
      }
      runGit(repository, gitconfig, "branch", branch, tip);
      const search = $('.log-search [data-testid="log-search"]');
      const regex = $('.log-search [data-testid="log-search-regex"]');
      const matchCase = $('.log-search [data-testid="log-search-match-case"]');
      const recent = $('.log-search [data-testid="log-search-history"]');
      const subjects = () =>
        browser.execute(
          (selector) => [...document.querySelectorAll(selector)].map((subject) => subject.textContent).sort(),
          inTabInView('[data-testid="log-row"] .log-subject'),
        );
      const expectFound = (expected) =>
        browser.waitUntil(async () => (await subjects()).join() === [...expected].sort().join(), {
          timeout: 30000,
          timeoutMsg: `the search did not find ${expected.join()} alone`,
        });

      /** Empties the search with the keyboard, which tells the page as typing does, and WebDriver's clearing does not. */
      const emptySearch = async () => {
        await search.click();
        await browser.keys([Key.Ctrl, "a"]);
        await browser.keys([Key.Backspace]);
      };

      try {
        await $('[data-testid="open-log"]').click();
        await search.waitForDisplayed({ timeout: 30000 });
        await untilLogRead();

        // The date column has room for the widest date of the locale, not only for the dates it happens to show.
        const cut = await browser.execute(
          (selector) => [...document.querySelectorAll(selector)].filter((date) => date.scrollWidth > date.clientWidth).map((date) => date.textContent),
          inTabInView('[data-testid="log-row"] .log-date'),
        );
        assert.deepEqual(cut, [], "no date of a commit row is cut");

        const pattern = "needle [0-9]+";
        await search.setValue(pattern);
        await browser.keys(Key.Enter);
        await $('[data-testid="log-message"] .empty-state').waitForDisplayed({ timeout: 30000 });
        assert.equal(await regex.getAttribute("aria-pressed"), "false");
        await regex.click();
        assert.equal(await regex.getAttribute("aria-pressed"), "true");
        await expectFound([capital, small]);
        await matchCase.click();
        assert.equal(await matchCase.getAttribute("aria-pressed"), "true");
        await expectFound([small]);

        // Both off, and the search cleared: the log is as before.
        await regex.click();
        await matchCase.click();
        await emptySearch();
        await browser.waitUntil(async () => (await subjects()).length > 2, { timeout: 30000, timeoutMsg: "the log did not come back" });

        await recent.waitForEnabled({ timeout: 30000 });
        await recent.click();
        await $('[data-testid="select-list"]').waitForDisplayed({ timeout: 30000 });
        const options = [...(await $$('[data-testid="select-option"]'))];
        const labels = await Promise.all(options.map((option) => option.getProperty("textContent")));
        const picked = labels.indexOf(`${pattern} (Regex, Match case)`);
        assert.notEqual(picked, -1, `the recent searches offer the search with both options: ${labels.join(" | ")}`);
        await options[picked].click();
        await expectSelectClosed();
        await expectFound([small]);
        assert.equal(await search.getValue(), pattern);
        assert.equal(await regex.getAttribute("aria-pressed"), "true");
        assert.equal(await matchCase.getAttribute("aria-pressed"), "true");
      } finally {
        // The log keeps its options while the window runs: off for the cases after this one.
        for (const toggle of [regex, matchCase]) {
          if ((await toggle.getAttribute("aria-pressed")) === "true") {
            await toggle.click();
          }
        }
        await emptySearch();
        await untilLogRead();
        await $('[data-testid="nav-changes"]').click();
        await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
        runGit(repository, gitconfig, "branch", "--delete", "--force", branch);
      }
    });

    it("works with the index in Staging mode, and brings the Changelists back", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      const setting = await showSetting("staging-mode");
      assert.equal(await setting.isSelected(), false, "Changelist mode is the default");

      const kept = "kept in its changelist.txt";
      fs.writeFileSync(inRepository(kept), "committed\n");
      runGit(repository, gitconfig, "add", "--", kept);
      runGit(repository, gitconfig, "commit", "--quiet", "--message=Tracked", "--", kept);
      fs.writeFileSync(inRepository(kept), "changed\n");
      await (await idleRefresh()).click();
      await expectChangeIn("Moved", kept);

      const row = (group, file) => `[data-testid="${group}"] [data-testid="change"][data-path="${file}"]`;
      const expectRow = (group, file) => $(row(group, file)).waitForDisplayed({ timeout: 30000 });
      const chooseFromMenu = async (group, file, item) => {
        await idleRefresh();
        await openContextMenu(row(group, file));
        await $(`[data-testid="${item}"]`).click();
      };

      await toggleSetting("staging-mode");
      await expectRow("unstaged-changes", kept);
      await browser.waitUntil(async () => !(await $('[data-testid="new-changelist"]').isDisplayed()), {
        timeout: 30000,
        timeoutMsg: "Staging mode still offers to create a Changelist",
      });

      await chooseFromMenu("unstaged-changes", kept, "stage-files");
      await expectRow("staged-changes", kept);
      assert.equal(await $(row("staged-changes", kept)).getAttribute("data-side"), "staged");

      await doubleClickUntilDisplayed(browser, inTabInView(row("staged-changes", kept)), inTabInView('[data-testid="diff"]'));
      await expectDiffOf(kept);
      await $(".cm-merge-b .cm-content").waitForDisplayed({ timeout: 30000 });
      assert.equal(await $('[data-testid="diff-local-label"]').getText(), "Index (read-only)");
      await closeDiff();

      await chooseFromMenu("staged-changes", kept, "unstage-files");
      await expectRow("unstaged-changes", kept);

      const rolledBack = "rolled back in staging mode.txt";
      const onDisk = () => fs.readFileSync(inRepository(rolledBack), "utf8");
      const rollBack = async (group) => {
        await chooseFromMenu(group, rolledBack, "rollback-changes");
        await $(`[data-testid="rollback-file"][data-path="${rolledBack}"]`).waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="rollback-confirm"]').click();
      };
      // Without a line end, which `core.autocrlf` would change when git writes the file back.
      fs.writeFileSync(inRepository(rolledBack), "committed");
      runGit(repository, gitconfig, "add", "--", rolledBack);
      runGit(repository, gitconfig, "commit", "--quiet", "--message=To roll back", "--", rolledBack);
      fs.writeFileSync(inRepository(rolledBack), "staged");
      runGit(repository, gitconfig, "add", "--", rolledBack);
      fs.writeFileSync(inRepository(rolledBack), "on disk");
      await (await idleRefresh()).click();
      await expectRow("unstaged-changes", rolledBack);
      await expectRow("staged-changes", rolledBack);

      await rollBack("unstaged-changes");
      await $(row("unstaged-changes", rolledBack)).waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(onDisk(), "staged", "the file on disk goes back to what is staged");
      await expectRow("staged-changes", rolledBack);

      await rollBack("staged-changes");
      await $(row("staged-changes", rolledBack)).waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(onDisk(), "committed", "a file on one side goes back to the last commit");

      const committed = "committed in staging mode.txt";
      fs.writeFileSync(inRepository(committed), "new\n");
      await (await idleRefresh()).click();
      await expectRow("unversioned-files", committed);
      await chooseFromMenu("unversioned-files", committed, "add-to-git");
      await expectRow("staged-changes", committed);
      await $('[data-testid="commit-message"]').setValue("From the index");
      await $('[data-testid="commit-submit"]').click();
      await $(row("staged-changes", committed)).waitForDisplayed({ timeout: 30000, reverse: true });
      assert.equal(runGit(repository, gitconfig, "log", "-1", "--format=%s"), "From the index\n");
      const inCommit = runGit(repository, gitconfig, "show", "--format=", "--name-only", "HEAD").trim().split("\n");
      assert.ok(inCommit.includes(committed), "the commit holds what was staged");
      assert.ok(!inCommit.includes(kept), "the commit leaves out what was not staged");

      // Stage Tracked leaves itself nothing to do, and the focus it had does not move to Stage All, which would take the untracked
      // files too at the next Enter (#568).
      const untracked = "left out of the index.txt";
      fs.writeFileSync(inRepository(untracked), "new\n");
      await (await idleRefresh()).click();
      await expectRow("unversioned-files", untracked);
      const tracked = runGit(repository, gitconfig, "diff", "--name-only").trim().split("\n");
      await idleRefresh();
      // By the keyboard, as a click does not focus a button in every WebKit.
      await browser.execute(() => document.querySelector('[data-testid="stage-tracked"]').focus());
      await browser.keys([Key.Enter]);
      await expectRow("staged-changes", kept);
      await idleRefresh();
      assert.notEqual(await focusedTestId(), "stage-all");
      runGit(repository, gitconfig, "reset", "--quiet", "--", ...tracked);
      fs.rmSync(inRepository(untracked));
      await (await idleRefresh()).click();
      await expectRow("unstaged-changes", kept);

      await idleRefresh();
      await toggleSetting("staging-mode");
      await expectChangeIn("Moved", kept);
    });

    describe("in the lists of commits beside the log", () => {
      /** How many characters of a hash a commit row shows: `SHORT_HASH_LENGTH` in the UI. */
      const SHORT_HASH_LENGTH = 8;

      /** The full hash and the subject of the newest commit `git log` finds for `args`. */
      function newestCommit(...args) {
        const [hash, subject] = runGit(process.env.GIKLI_E2E_REPOSITORY, sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX), "log", "-1", "--format=%H%n%s", ...args)
          .trim()
          .split("\n");
        return { hash, subject };
      }

      /** Checks that the commit row `row` shows the short hash and the subject of `commit`. */
      async function expectCommitRow(row, commit) {
        // Not getText: WebKitWebDriver answers "" for an element with overflow: hidden, as a cell of a row is.
        assert.equal(await row.$(".log-hash").getProperty("textContent"), commit.hash.slice(0, SHORT_HASH_LENGTH));
        assert.equal(await row.$(".log-subject").getProperty("textContent"), commit.subject);
      }

      it("lists the commits a push would send in the push dialog", async () => {
        const repository = process.env.GIKLI_E2E_REPOSITORY;
        const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
        // Not fetched: with no remote-tracking branch the push makes a new branch, of every local commit.
        runGit(repository, gitconfig, "remote", "add", "smoke", process.env.GIKLI_E2E_REMOTE);
        try {
          await $('[data-testid="open-push"]').click();
          const dialog = $('[data-testid="push-dialog"]');
          await dialog.waitForDisplayed({ timeout: 30000 });
          const row = $('[data-testid="push-commit"]');
          await row.waitForDisplayed({ timeout: 30000 });
          await expectCommitRow(row, newestCommit());

          // The dialog opens on the list, which points at the commit the arrows choose.
          const first = await activeRow("push-commits");
          await browser.keys(["ArrowDown"]);
          await activeRow("push-commits", (chosen) => chosen.key !== first.key);
          await browser.keys(["ArrowUp"]);
          await activeRow("push-commits", (chosen) => chosen.key === first.key);

          await $('[data-testid="push-cancel"]').click();
          await dialog.waitForDisplayed({ timeout: 30000, reverse: true });
          await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
        } finally {
          runGit(repository, gitconfig, "remote", "remove", "smoke");
        }
      });

      it("lists the commits a deleted branch took away from its notification", async () => {
        const repository = process.env.GIKLI_E2E_REPOSITORY;
        const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
        const branch = "smoke/unmerged";
        // On HEAD's tree, so the working tree stays as it is.
        const unmerged = runGit(repository, gitconfig, ...FIXTURE_IDENTITY, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "Only on the deleted branch").trim();
        runGit(repository, gitconfig, "branch", branch, unmerged);
        const inPane = $(`[data-testid="log-branches-list"] [data-testid="branch"][data-name="${branch}"]`);
        try {
          await $('[data-testid="open-log"]').click();
          await showBranchesPane();
          await inPane.waitForDisplayed({ timeout: 30000 });
          await chooseInBranchesPane(inPane);
          await $('[data-testid="log-delete-branches"]').click();
          const deleteDialog = $('[data-testid="delete-branches"]');
          await deleteDialog.waitForDisplayed({ timeout: 30000 });
          await $(`[data-testid="delete-branches-branch"][data-name="${branch}"]`).waitForDisplayed({ timeout: 30000 });
          await $('[data-testid="delete-branches-delete"]').click();
          await deleteDialog.waitForDisplayed({ timeout: 30000, reverse: true });
          const notification = $('[data-testid="notification"][data-kind="branchesDeleted"]');
          await notification.waitForDisplayed({ timeout: 30000 });

          await notification.$('[data-testid="notification-action"][data-action="showUnmergedCommits"]').click();
          const view = $('[data-testid="unmerged-commits"]');
          await view.waitForDisplayed({ timeout: 30000 });
          const row = $('[data-testid="unmerged-commit"]');
          await row.waitForDisplayed({ timeout: 30000 });
          await expectCommitRow(row, newestCommit(unmerged));

          await $('[data-testid="unmerged-commits-close"]').click();
          await view.waitForDisplayed({ timeout: 30000, reverse: true });
          await notification.$('[data-testid="dismiss-notification"]').click();
          await notification.waitForDisplayed({ timeout: 30000, reverse: true });
          await $('[data-testid="nav-changes"]').click();
          await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
        } finally {
          if (runGit(repository, gitconfig, "branch", "--list", branch).trim() !== "") {
            runGit(repository, gitconfig, "branch", "--delete", "--force", branch);
          }
        }
      });

      it("lists the revisions of a file, with its path after the subject, in the file history", async () => {
        // Not a file of the commits from the panel: they all hold "new", and the history would follow
        // one to another as a rename.
        const file = FIRST_FILE;
        const commit = newestCommit("--", file);
        await $('[data-testid="open-log"]').click();
        const logRow = $(`[data-testid="log-row"][data-hash="${commit.hash}"]`);
        await logRow.waitForDisplayed({ timeout: 30000 });
        await untilLogDrawn();
        await logRow.click();
        const showHistory = $(`[data-testid="log-changes-content"] .change[data-path="${file}"] [data-testid="show-file-history"]`);
        await showHistory.waitForDisplayed({ timeout: 30000 });
        await showHistory.click();
        const view = $('[data-testid="file-history"]');
        await view.waitForDisplayed({ timeout: 30000 });
        const row = $('[data-testid="file-history-row"]');
        await row.waitForDisplayed({ timeout: 30000 });
        await expectCommitRow(row, commit);
        const afterSubject = row.$(".log-subject + .file-history-path");
        assert.ok(await afterSubject.isExisting(), "the path comes right after the subject");
        assert.equal(await afterSubject.getProperty("textContent"), file);

        // The history opens on the list, which points at the revision the arrows choose, the only one here.
        const chosen = await activeRow("file-history-list");
        await browser.keys(["ArrowDown", "ArrowUp"]);
        await activeRow("file-history-list", (still) => still.key === chosen.key);

        await $('[data-testid="file-history-close"]').click();
        await view.waitForDisplayed({ timeout: 30000, reverse: true });
        await $('[data-testid="nav-changes"]').click();
        await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
      });

      it("leaves the file history with Escape once the focus is out of the list, after what has the focus took it", async () => {
        const commit = newestCommit("--", FIRST_FILE);
        await $('[data-testid="open-log"]').click();
        const logRow = $(`[data-testid="log-row"][data-hash="${commit.hash}"]`);
        await logRow.waitForDisplayed({ timeout: 30000 });
        await untilLogDrawn();
        await logRow.click();
        const showHistory = $(`[data-testid="log-changes-content"] .change[data-path="${FIRST_FILE}"] [data-testid="show-file-history"]`);
        await showHistory.waitForDisplayed({ timeout: 30000 });
        await showHistory.click();
        const view = $('[data-testid="file-history"]');
        await view.waitForDisplayed({ timeout: 30000 });
        const affected = $('[data-testid="file-history-affected-file"]');
        await affected.waitForDisplayed({ timeout: 30000 });

        // The menu of the + takes the Escape that closes it, and the file history stays.
        await $('[data-testid="add-project"]').click();
        const menu = $('[data-testid="add-project-menu"]');
        await menu.waitForDisplayed({ timeout: 30000 });
        await browser.keys([Key.Escape]);
        await menu.waitForDisplayed({ timeout: 30000, reverse: true });
        await browser.pause(500);
        assert.equal(await view.isDisplayed(), true, "the Escape that closed the menu of the + left the file history");

        // A file of the commit takes no focus, so after a click on one nothing has it.
        await affected.click();
        assert.equal(await browser.execute(() => document.activeElement === document.body), true, "the focus is out of the screen");
        await browser.keys([Key.Escape]);
        await view.waitForDisplayed({ timeout: 30000, reverse: true });
        await $('[data-testid="log"]').waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="nav-changes"]').click();
        await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
      });
    });

    it("offers the stash dialog, lists a stash with its files and their diff in the stashes tab, and pops it", async () => {
      const repository = process.env.GIKLI_E2E_REPOSITORY;
      const gitconfig = sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX);
      // A stash of two new files alone, so the changes the cases after this one rely on stay where they are.
      const [file, otherFile] = ["stash smoke 1.txt", "stash smoke 2.txt"];
      fs.writeFileSync(inRepository(file), "stashed\n");
      fs.writeFileSync(inRepository(otherFile), "stashed too\n");
      runGit(repository, gitconfig, "stash", "push", "--quiet", "--include-untracked", "--message", "Smoke stash", "--", file, otherFile);
      try {
        await idleRefresh();
        await $('[data-testid="open-stash"]').click();
        const dialog = $('[data-testid="stash-dialog"]');
        await dialog.waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="stash-dialog-stash"]').waitForEnabled({ timeout: 30000 });
        assert.equal(await $('[data-testid="stash-dialog-repository"]').getValue(), "0", "the dialog is on the Repository it was opened from");
        await $('[data-testid="stash-dialog-cancel"]').click();
        await dialog.waitForDisplayed({ timeout: 30000, reverse: true });

        await $('[data-testid="open-stashes"]').click();
        const view = $('[data-testid="stashes"]');
        await view.waitForDisplayed({ timeout: 30000 });
        const row = $('[data-testid="stashes-row"]');
        await row.waitForDisplayed({ timeout: 30000 });
        // Not getText: WebKitWebDriver answers "" for an element with overflow: hidden, as a cell of a row is.
        assert.equal(await row.$(".stash-subject").getProperty("textContent"), "Smoke stash", "the message, with no branch before it");
        assert.equal(await row.$(".stash-branch").getProperty("textContent"), runGit(repository, gitconfig, "branch", "--show-current").trim());
        await $(`[data-testid="stashes-file"][data-path="${file}"]`).waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="stashes-preview"] .cm-mergeView').waitForExist({ timeout: 30000 });

        // A click puts the focus on the row of the stash; Right goes into its files, where the arrow keys choose one and Delete asks
        // nothing.
        const focused = () => browser.execute(() => document.activeElement?.dataset.path ?? document.activeElement?.dataset.testid);
        await row.click();
        assert.equal(await focused(), "stashes-row", "the focus is on the row itself");
        // The middle of the list, under the one stash and its files.
        await $('[data-testid="stashes-list"]').click();
        assert.equal(await focused(), "stashes-row", "a click off the rows leaves the focus on the stash");
        assert.doesNotMatch(await row.getComputedLabel(), /Files in the stash/, "the files a stash owns do not name it");
        await browser.keys(["ArrowRight"]);
        assert.equal(await focused(), file);
        await browser.keys(["ArrowDown"]);
        assert.equal(await focused(), otherFile);
        await browser.waitUntil(async () => (await $('[data-testid="stashes-preview-title"]').getProperty("textContent")) === otherFile, {
          timeout: 30000,
          timeoutMsg: "the diff is of the file the arrow keys chose",
        });

        // A stash made outside the app leaves the focus on the file: its row never has it, where Delete would drop the stash.
        await browser.execute(() => {
          window.stashFocus = [];
          window.recordStashFocus = () => window.stashFocus.push(document.activeElement.dataset.testid);
          document.addEventListener("focusin", window.recordStashFocus);
        });
        const parents = ["-p", "stash@{0}^1", "-p", "stash@{0}^2"];
        const copy = runGit(repository, gitconfig, ...FIXTURE_IDENTITY, "commit-tree", "stash@{0}^{tree}", ...parents, "-m", "From outside");
        runGit(repository, gitconfig, "stash", "store", "--message", "From outside", copy.trim());
        const stashes = () => $$('[data-testid="stashes-row"]').length;
        await browser.waitUntil(async () => (await stashes()) === 2, { timeout: 30000, timeoutMsg: "the stash made outside did not show" });
        await browser.waitUntil(async () => (await focused()) === otherFile, { timeout: 30000, timeoutMsg: "the focus left the file" });
        assert.ok(!(await browser.execute(() => window.stashFocus)).includes("stashes-row"), "the focus did not pass by the stash");
        await browser.execute(() => document.removeEventListener("focusin", window.recordStashFocus));
        runGit(repository, gitconfig, "stash", "drop", "--quiet");
        await browser.waitUntil(async () => (await stashes()) === 1, { timeout: 30000, timeoutMsg: "the stash dropped outside still shows" });
        await browser.waitUntil(async () => (await focused()) === otherFile, { timeout: 30000, timeoutMsg: "the focus left the file" });
        await browser.keys(["Delete"]);
        await browser.keys(["ArrowLeft"]);
        assert.equal(await focused(), "stashes-row", "Left goes back to the stash");
        assert.equal(await $('[data-testid="question-dialog"]').isDisplayed(), false, "Delete on a file asks nothing");

        // The Tab key brings the tooltip of the row, which Escape hides: that press does not leave the view.
        await browser.keys([Key.Shift, Key.Tab]);
        await browser.keys([Key.Tab]);
        const tooltip = () =>
          browser.execute(() => {
            const shown = document.getElementById("tooltip");
            return shown === null || shown.hidden ? null : shown.querySelector(".tooltip-text").textContent;
          });
        await browser.waitUntil(async () => (await tooltip())?.endsWith("Smoke stash") === true, {
          timeout: 30000,
          timeoutMsg: "no tooltip on the row the Tab key reached",
        });
        await browser.keys([Key.Escape]);
        await browser.pause(500);
        assert.equal(await tooltip(), null, "Escape hides the tooltip");
        assert.equal(await view.isDisplayed(), true, "the Escape that hid the tooltip left the Stashes");

        await $('[data-testid="stashes-unstash"]').click();
        const unstash = $('[data-testid="unstash-dialog"]');
        await unstash.waitForDisplayed({ timeout: 30000 });
        await $('[data-testid="unstash-dialog-pop"]').click();
        await unstash.waitForDisplayed({ timeout: 30000, reverse: true });
        await row.waitForExist({ timeout: 30000, reverse: true });
        // git checks the file out again, so core.autocrlf may give it CRLF line endings.
        assert.match(fs.readFileSync(inRepository(file), "utf8"), /^stashed\r?\n$/, "the pop brought the file back");
        assert.match(fs.readFileSync(inRepository(otherFile), "utf8"), /^stashed too\r?\n$/, "and the other one");
        assert.equal(runGit(repository, gitconfig, "stash", "list"), "", "the pop dropped the stash");

        await $('[data-testid="nav-changes"]').click();
        await view.waitForDisplayed({ timeout: 30000, reverse: true });
        await $('[data-testid="changes"]').waitForDisplayed({ timeout: 30000 });
      } finally {
        if (runGit(repository, gitconfig, "stash", "list") !== "") {
          runGit(repository, gitconfig, "stash", "drop", "--quiet");
        }
        fs.rmSync(inRepository(file), { force: true });
        fs.rmSync(inRepository(otherFile), { force: true });
      }
    });
  });

  // The last cases: they close the startup Project's tab.
  describe("on closing tabs", () => {
    it("saves the unsaved edits of a tab, and the tab goes away", async () => {
      await openCloneForm();
      const clone = await cloneIntoNewTab("closed clone");
      const file = await editRemoteFile(clone);

      await closeTab(clone);

      assert.match(fs.readFileSync(file, "utf8"), /^xchanged/);
      await expectTabInView(process.env.GIKLI_E2E_REPOSITORY);
    });

    /** Closes the tab of the Project at `folder`, the last one open, and waits for the welcome screen. */
    async function closeLastTab(folder) {
      await closeTab(folder);
      await $('[data-testid="welcome"]').waitForDisplayed({ timeout: 30000 });
    }

    it("shows the welcome screen alone once the last tab closes, with the focus it had on Open Folder…", async () => {
      const tab = await projectTab(process.env.GIKLI_E2E_REPOSITORY);
      await browser.execute((strip) => strip.querySelector('[data-testid="project-tab-choose"]').focus(), tab);
      await browser.keys([Key.Delete]);
      await $('[data-testid="welcome"]').waitForDisplayed({ timeout: 30000 });

      assert.deepEqual(await openTabs(), []);
      await expectNoStrip();
      await expectFocus("welcome-open-folder");
      assert.equal(await $('[data-testid="nav-changes"]').isDisplayed(), false, "no Project, so no views of one");
      await expectTitle("gikli");
      for (const action of ["welcome-open-folder", "welcome-clone", "welcome-new-repository"]) {
        assert.equal(await $(`[data-testid="${action}"]`).isDisplayed(), true, `the welcome screen offers ${action}`);
      }
      // With the strip gone, the keyboard reaches here what its + offered.
      for (const action of ["welcome-clone", "welcome-new-repository"]) {
        await browser.keys([Key.Tab]);
        await expectFocus(action);
      }
    });

    it("lists the Recent Projects on the welcome screen, the one opened last first, each by its folder name and path", async () => {
      const closedClone = path.join(process.env.GIKLI_E2E_SANDBOX, "closed clone");

      // The clone opened last comes first, before the startup Project, whose tab closed last.
      await untilFirstRecentProject("welcome-recent-projects", closedClone);

      // The cases before opened more Projects than that: the startup Project, the one opened first, is past the 10th.
      assert.equal((await listedRecentProjects("welcome-recent-projects")).length, 10);
      assert.equal((await listedRecentProjects("welcome-recent-projects")).includes(process.env.GIKLI_E2E_REPOSITORY), false);
      const entry = recentProject("welcome-recent-projects", closedClone);
      // Read as textContent: WebKitGTK's WebDriver gives no text for a span cut with an ellipsis.
      assert.equal(await entry.$(".recent-project-name").getProperty("textContent"), "closed clone");
      assert.equal(await entry.$(".recent-project-path").getProperty("textContent"), closedClone);
    });

    it("leaves Settings and the Operation Log for the welcome screen while no tab is open, with the focus on Open Folder…", async () => {
      for (const [view, title] of [
        ["settings", "Settings – gikli"],
        ["operation-log", "Operation Log – gikli"],
      ]) {
        await $(`[data-testid="toggle-${view}"]`).click();
        await $(`[data-testid="${view}"]`).waitForDisplayed({ timeout: 30000 });
        await expectTitle(title);

        await $(`[data-testid="${view}-close"]`).click();

        await $('[data-testid="welcome"]').waitForDisplayed({ timeout: 30000 });
        await expectTitle("gikli");
        await expectNoStrip();
        await expectFocus("welcome-open-folder");
      }

      // With the focus on nothing, as after a click on a blank part of the view, it lands there too.
      await $('[data-testid="toggle-settings"]').click();
      await $('[data-testid="settings"]').waitForDisplayed({ timeout: 30000 });
      await browser.execute(() => document.activeElement?.blur());
      await browser.keys(["Escape"]);
      await $('[data-testid="welcome"]').waitForDisplayed({ timeout: 30000 });
      await expectFocus("welcome-open-folder");
    });

    it("opens a folder from the welcome screen in a new tab", async () => {
      const startup = process.env.GIKLI_E2E_REPOSITORY;

      const restore = await addProjectFromWelcome("welcome-open-folder", startup);

      await expectTabInView(startup);
      await restore();
      await expectRepositoryRoot(startup);
      assert.equal(await $('[data-testid="welcome"]').isDisplayed(), false, "the tab takes the place of the welcome screen");
      assert.equal(await $('[data-testid="add-project"]').isDisplayed(), true, "the strip and its + are back with the tab");
      // Its first read of the changes, which the file system monitor of the startup Project slows, ends with its untracked file
      // marked on the tab, which moves the × (see clickCloseTab).
      await untilMarker(startup, "changes");
      await closeLastTab(startup);
    });

    it("opens a Recent Project in a new tab, and lists the others in the + menu, where one can be taken out", async () => {
      const startup = process.env.GIKLI_E2E_REPOSITORY;
      const closedClone = path.join(process.env.GIKLI_E2E_SANDBOX, "closed clone");
      // Opened again by the case before, it comes first.
      await untilFirstRecentProject("welcome-recent-projects", startup);

      await recentProject("welcome-recent-projects", closedClone).$('[data-testid="recent-project-open"]').click();

      await expectTabInView(closedClone);
      await expectRepositoryRoot(closedClone);
      await $('[data-testid="add-project"]').click();
      await $('[data-testid="recent-projects-menu"]').waitForDisplayed({ timeout: 30000 });
      await untilRecentProjectListed("recent-projects-menu", closedClone, false);
      await untilFirstRecentProject("recent-projects-menu", startup);
      // Taking one out leaves the menu open on the others.
      await recentProject("recent-projects-menu", startup).$('[data-testid="recent-project-remove"]').click();
      await untilRecentProjectListed("recent-projects-menu", startup, false);
      assert.equal(await $('[data-testid="add-project-menu"]').isDisplayed(), true, "the menu stays open");
      await browser.keys(["Escape"]);
      await $('[data-testid="add-project-menu"]').waitForDisplayed({ timeout: 30000, reverse: true });

      // Ctrl+W closes the tab in view wherever the focus is, here in the menu of the +, which goes with the strip.
      await $('[data-testid="add-project"]').click();
      await $('[data-testid="add-project-menu"]').waitForDisplayed({ timeout: 30000 });
      await browser.keys([Key.Ctrl, "w"]);
      await $('[data-testid="welcome"]').waitForDisplayed({ timeout: 30000 });
      await expectNoStrip();
      await expectFocus("welcome-open-folder");
      // Opened last, it comes first.
      await untilFirstRecentProject("welcome-recent-projects", closedClone);
      assert.equal((await listedRecentProjects("welcome-recent-projects")).includes(startup), false, "the one taken out stays out");
    });

    it("takes a Project out of the Recent Projects on the welcome screen, and opening it again brings it back", async () => {
      const startup = process.env.GIKLI_E2E_REPOSITORY;
      const closedClone = path.join(process.env.GIKLI_E2E_SANDBOX, "closed clone");

      await recentProject("welcome-recent-projects", closedClone).$('[data-testid="recent-project-remove"]').click();

      await untilRecentProjectListed("welcome-recent-projects", closedClone, false);
      const restore = await addProjectFromWelcome("welcome-open-folder", startup);
      await expectTabInView(startup);
      await restore();
      assert.equal(await $('[data-testid="add-project-menu"]').isDisplayed(), false, "the menu that went with the strip stays closed");
      // Its first read ends with its untracked file marked on the tab, which moves the × (see clickCloseTab).
      await untilMarker(startup, "changes");
      await closeLastTab(startup);
      // Opened again, it is back, first.
      await untilFirstRecentProject("welcome-recent-projects", startup);
    });

    it("creates a Repository from the welcome screen and opens it in a new tab", async () => {
      const folder = path.join(process.env.GIKLI_E2E_SANDBOX, "welcome repository");
      fs.mkdirSync(folder);

      const restore = await addProjectFromWelcome("welcome-new-repository", folder);

      await expectTabInView(folder);
      await restore();
      await expectRepositoryRoot(folder);
      assert.ok(fs.existsSync(path.join(folder, ".git")), "the Repository was created in the folder");
      await closeLastTab(folder);
    });

    it("says why a Recent Project whose folder is gone does not open, and offers to take it out", async () => {
      const folder = path.join(process.env.GIKLI_E2E_SANDBOX, "welcome repository");
      await untilRecentProjectListed("welcome-recent-projects", folder);
      // Its tab closed in the case before. On Windows the folder stays busy a while after: the watcher of its changes lets
      // it go once its thread ends, and git or an antivirus may still hold it, so the deletion tries again until it can.
      let busy;
      await browser
        .waitUntil(
          () => {
            try {
              fs.rmSync(folder, { recursive: true, force: true });
              return true;
            } catch (error) {
              busy = error;
              return false;
            }
          },
          { timeout: 30000, interval: 500 },
        )
        .catch(() => {
          throw new Error(`${folder} could not be deleted: ${busy}`);
        });

      await recentProject("welcome-recent-projects", folder).$('[data-testid="recent-project-open"]').click();

      const offer = await $('[data-testid="welcome-messages"] [data-testid="remove-failed-recent-project"]');
      await offer.waitForDisplayed({ timeout: 30000 });
      assert.match(await $('[data-testid="welcome-messages"] .message').getText(), /welcome repository/);
      assert.equal(await $('[data-testid="welcome"]').isDisplayed(), true, "no tab opens");
      await offer.click();
      await untilRecentProjectListed("welcome-recent-projects", folder, false);
      // The error gives way to a plain note of what was done.
      assert.match(await $('[data-testid="welcome-messages"] .message-note').getText(), /no longer among the Recent Projects/);
      assert.equal(await $('[data-testid="welcome-messages"] .message').isExisting(), false);
    });

    it("opens Settings from what says git cannot be used, on the path to git", async () => {
      const save = async (gitPath) => {
        const field = $('[data-testid="git-path"]');
        // WebKitWebDriver refuses to set an empty value.
        await (gitPath === "" ? field.clearValue() : field.setValue(gitPath));
        await $('[data-testid="save-git-path"]').click();
      };
      await $('[data-testid="toggle-settings"]').click();
      await $('[data-testid="settings"]').waitForDisplayed({ timeout: 30000 });
      try {
        await save(path.join(process.env.GIKLI_E2E_SANDBOX, "no git here"));
        await $('[data-testid="git-status"] .message[data-tone="warning"]').waitForDisplayed({ timeout: 30000 });
        assert.equal(await $('[data-testid="git-warning"]').isDisplayed(), false, "Settings say it themselves");
        await $('[data-testid="settings-close"]').click();

        const warning = $('[data-testid="git-warning"]');
        await warning.waitForDisplayed({ timeout: 30000 });
        assert.match(await warning.getText(), /There is no git at .*no git here/);
        await warning.$('[data-testid="git-warning-settings"]').click();

        await $('[data-testid="settings"]').waitForDisplayed({ timeout: 30000 });
        await expectFocus("git-path");
        assert.equal(await warning.isDisplayed(), false, "the message goes with the view it was over");
      } finally {
        await save("");
        await untilDisplayedText('[data-testid="git-status"]', (text) => /^git \d/.test(text), "Settings do not show the git found");
        await $('[data-testid="settings-close"]').click();
      }
      await $('[data-testid="welcome"]').waitForDisplayed({ timeout: 30000 });
      assert.equal(await $('[data-testid="git-warning"]').isDisplayed(), false, "nothing is wrong with git any more");
    });

    it("shows no strip nor + as the page loads again with no tab to open", async () => {
      await browser.refresh();
      await showInFront(false);

      await $('[data-testid="welcome"]').waitForDisplayed({ timeout: 30000 });
      await expectNoStrip();
    });

    // The tabs the three cases below open again as the page loads again.
    const startup = process.env.GIKLI_E2E_REPOSITORY;
    const closedClone = path.join(process.env.GIKLI_E2E_SANDBOX, "closed clone");
    const reopened = path.join(process.env.GIKLI_E2E_SANDBOX, "reopened repository");
    const away = path.join(process.env.GIKLI_E2E_SANDBOX, "reopened repository, moved away");

    it("opens the tabs again as the page loads again, in their order with the one in front in front, each in its default view", async () => {
      fs.mkdirSync(reopened);
      runGit(reopened, sandboxGitconfig(process.env.GIKLI_E2E_SANDBOX), "init", "--quiet");
      const restore = await addProjectFromWelcome("welcome-open-folder", startup);
      await expectTabInView(startup);
      await restore();
      for (const folder of [reopened, closedClone]) {
        const restoreMenu = await addProjectFromMenu("open-folder", folder);
        await expectTabInView(folder);
        await restoreMenu();
      }
      const log = await $('[data-testid="open-log"]');
      await log.click();
      await browser.waitUntil(async () => (await log.getAttribute("aria-current")) === "page", { timeout: 30000 });
      await chooseTab(reopened);
      await untilTabRecord([startup, reopened, closedClone], reopened);

      await loadPageAgain(3);

      assert.deepEqual(await openTabs(), [startup, reopened, closedClone]);
      await expectTabInView(reopened);
      await expectRepositoryRoot(reopened);
      await chooseTab(closedClone);
      assert.equal(await $('[data-testid="nav-changes"]').getAttribute("aria-current"), "page", "the tab left on the Log is on Changes");
    });

    it("shows why a Project that does not open did not, in its tab, and Try Again opens it there once its folder is back", async () => {
      await chooseTab(reopened);
      await renameFolder(reopened, away);

      await loadPageAgain(3);

      assert.deepEqual(await openTabs(), [startup, reopened, closedClone], "it keeps its tab, in its place");
      await expectTabInView(reopened);
      const title = await $('[data-testid="unopened-tab-title"]');
      await title.waitForDisplayed({ timeout: 30000 });
      assert.equal(await title.getText(), "Could not open reopened repository");
      assert.match(await $('[data-testid="unopened-tab-reason"]').getText(), /reopened repository/);
      assert.equal(await projectTab(reopened).$('[data-testid="project-tab-marker"]').getAttribute("data-marker"), "notOpened");
      assert.equal(await $('[data-testid="nav-changes"]').isDisplayed(), false, "no Project, so no views of one");

      await renameFolder(away, reopened);
      await $('[data-testid="unopened-tab-retry"]').click();

      await expectRepositoryRoot(reopened);
      assert.deepEqual(await openTabs(), [startup, reopened, closedClone], "it opens in its own tab");
      await expectTabInView(reopened);
    });

    it("takes a Project that does not open out of the tabs to open again once its tab closes", async () => {
      await renameFolder(reopened, away);
      await loadPageAgain(3);
      await expectTabInView(reopened);
      await $('[data-testid="unopened-tab-title"]').waitForDisplayed({ timeout: 30000 });

      await closeTab(reopened);

      await expectTabInView(closedClone);
      await untilTabRecord([startup, closedClone], closedClone);
      await renameFolder(away, reopened);
      // Each tab the page opened again marks its changes once its first read ends, which moves its × (see clickCloseTab).
      await untilMarker(closedClone, "changes");
      await closeTab(closedClone);
      await untilMarker(startup, "changes");
      await closeLastTab(startup);
    });

    it("clones from the welcome screen into a new tab", async () => {
      await $('[data-testid="welcome-clone"]').click();
      await $('[data-testid="clone"]').waitForDisplayed({ timeout: 30000 });
      const clone = await cloneIntoNewTab("welcome clone");

      await expectRepositoryRoot(clone);
      assert.equal(await $('[data-testid="welcome"]').isDisplayed(), false, "the tab takes the place of the welcome screen");
      assert.equal(await $('[data-testid="add-project"]').isDisplayed(), true, "the strip and its + are back with the tab");
    });

    it("keeps a tab open, in view, with the reason when its edits cannot be saved", async () => {
      await openCloneForm();
      const clone = await cloneIntoNewTab("kept clone");
      const file = await editRemoteFile(clone);
      fs.writeFileSync(file, "changed elsewhere\n");

      await clickCloseTab(clone);

      await expectSaveRefused();
      await expectDiffStaysOn(REMOTE_FILE);
      await expectTabInView(clone);
    });

    // The last case of all, as a window that closed would end the WebDriver session. For that reason, that the window closes once
    // every edit is saved cannot be checked here; the cases above check the save itself. The window stops at the first tab, in the
    // order of the strip, whose edits cannot be saved: the welcome clone, opened before the kept clone, which still holds its own.
    it("keeps the window open, in the tab whose edits cannot be saved, with the reason, when the window closes", async () => {
      const unsaved = path.join(process.env.GIKLI_E2E_SANDBOX, "welcome clone");
      await chooseTab(unsaved);
      const file = await editRemoteFile(unsaved);
      fs.writeFileSync(file, "changed elsewhere\n");
      await chooseTab(path.join(process.env.GIKLI_E2E_SANDBOX, "kept clone"));
      const windowsBefore = await browser.getWindowHandles();

      await requestWindowClose();

      await expectTabInView(unsaved);
      await expectSaveRefused();
      await expectDiffStaysOn(REMOTE_FILE);
      assert.deepEqual(await browser.getWindowHandles(), windowsBefore, "the window stays open");
      // The record follows the tabs again: both stayed, and the one whose edits were refused came to the front.
      await untilTabRecord([unsaved, path.join(process.env.GIKLI_E2E_SANDBOX, "kept clone")], unsaved);
    });
  });
});
