// The screenshots of the UI, and how to bring the app to each. docs/design/after/README.md says
// what each one shows.
//
// The app is launched once for each Project, and several times for acme-web, in LAUNCHES. Each launch
// takes its screenshots in order: a step starts where the one before it left the app. A step brings
// the app to what its screenshot shows with `run`, and `after` puts back what the steps after it
// count on.
//
// The steps reach elements by their data-testid, which the redesign keeps (docs/design/BRIEF.md).
// When a change of the UI moves a control, only the way to reach it here changes.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { ASK_IN_POST_CHECKOUT, BLOCK_POST_CHECKOUT, installHoldingPreCommit } from "../post-checkout.js";
import { heldMarker, installHoldingPreMergeCommit } from "../pre-merge-commit.js";
import { ASK_FOR_PASSWORD, CATALOG_LONG_FILE, commitFirstOfNewApp, createWslDocs, DEEP_FILES_BRANCH, HOLD_CHECKOUT, HOLD_WSL_CHECKOUT, ORDERS_FILE, ORDERS_LOCALES, PLATFORM_FILE, PLATFORM_ONTO, remakeAcmeWeb, stashOnceMore, switchToDeepFilesBranch, WIDE_REPOSITORY } from "./sample-repositories.js";

/** The themes of a screenshot, in the order taken, as the suffix of its file. */
export const THEMES = ["light", "dark"];

/**
 * The files a step writes: one for each theme, or one alone for a step that says so. A step with `forcedColors` is taken with Windows'
 * forced-colors mode emulated (DESIGN.md, Forced colors), in each theme, since the palette of the mode follows it.
 */
export function stepFiles(step) {
  if (step.forcedColors) {
    return THEMES.map((theme) => `${step.shot}.forced-colors-${theme}.png`);
  }
  return step.oneTheme === undefined ? THEMES.map((theme) => `${step.shot}.${theme}.png`) : [`${step.shot}.png`];
}

/** Every file the script writes, in the order it writes them. */
export function screenshotFiles() {
  return LAUNCHES.flatMap((launch) => launch.steps.filter((step) => step.shot !== undefined).flatMap(stepFiles));
}

/** The size of the window in the screenshots, in CSS pixels at 1×. */
export const VIEWPORT = { width: 1440, height: 900 };

/** A remote branch whose name is longer than the room a button's label usually takes. */
const LONG_REMOTE_BRANCH = "feature/remember-the-shipping-address-between-visits-to-the-checkout";

/** A local branch whose name is wider than the bullet of the Status area, which ends it in an ellipsis. */
const LONG_LOCAL_BRANCH = "feature/remember-the-shipping-address-between-visits";

/** A window 860 px wide, where the Branches pane of the Log is beside the graph and the commit details float over it. */
const NARROW_VIEWPORT = { width: 860, height: 900 };

/** The window's least size (src-tauri/tauri.conf.json), which every view is laid out to fit (#560, #562). */
const LEAST_VIEWPORT = { width: 800, height: 520 };

/** The files in the sandbox that hold the merge of the rejected push, and have its hook refuse it. */
const HOLD_MERGE = "hold-merge";
const REFUSE_MERGE = "refuse-merge";

/** The file in the sandbox that holds a commit in its `pre-commit` hook. */
const HOLD_COMMIT = "hold-commit";

/** Waits until the file at `file` exists, as a hook writes it once git runs it. */
async function untilExists(page, file) {
  const until = Date.now() + 30000;
  while (!fs.existsSync(file)) {
    if (Date.now() > until) {
      throw new Error(`${file} did not appear`);
    }
    await page.waitForTimeout(100);
  }
}

/** The CSS selector of the element with this data-testid. */
const byTestId = (id) => `[data-testid="${id}"]`;

/** The element with this data-testid. */
const testId = (page, id) => page.locator(byTestId(id));

/** Waits until gikli asks about `about` before it acts, with the pointer away from the question. */
async function untilAsked(page, about) {
  await page.locator(`${byTestId("question-dialog")}[data-about="${about}"]`).waitFor();
  await page.mouse.move(0, 0);
}

/** Cancels the question open, which changes nothing. */
async function cancelQuestion(page) {
  await testId(page, "question-cancel").click();
  await testId(page, "question-dialog").waitFor({ state: "detached" });
}

/** Presses the toggle with this data-testid, and waits for it to say `on` in aria-pressed: it is disabled while its setting is saved. */
async function pressToggle(page, id, on) {
  await testId(page, id).click();
  await page.waitForFunction(
    ([selector, pressed]) => {
      const toggle = document.querySelector(selector);
      return toggle !== null && !toggle.matches(":disabled, [aria-disabled]") && toggle.getAttribute("aria-pressed") === String(pressed);
    },
    [byTestId(id), on],
  );
}

/** The Changelist the steps make with a change of acme-web, beside the Active changelist. */
const CART_HEADING = '[data-testid="changelist"][data-name="Cart heading"]';

/** Gives that Changelist a comment, and presses its Delete button, which asks first. */
async function askToDeleteCommented(page) {
  await saveChangelistComment(page, CHANGELIST_COMMENT, CART_HEADING);
  await page.locator(`${CART_HEADING} ${byTestId("changelist-comment")}`).waitFor();
  await untilChangesRead(page);
  await page.locator(`${CART_HEADING} ${byTestId("delete-changelist")}`).click();
  await untilAsked(page, "deleteChangelist");
}

/** Cancels the question, and takes the comment away again, as the steps that follow found the Changelist. */
async function keepCommented(page) {
  await cancelQuestion(page);
  await saveChangelistComment(page, "", CART_HEADING);
  await page.locator(`${CART_HEADING} ${byTestId("changelist-comment")}`).waitFor({ state: "hidden" });
  await untilChangesRead(page);
}

/** The row of the change at `file`, in the group or Changelist `within` if given. */
const changeRow = (page, file, within) => page.locator(`${within ?? ""} [data-testid="change"][data-path="${file}"]`.trim());

/** The branch called `name` in the group `group` of the branch selector: recent, local, remote or tags. */
const selectorBranch = (page, group, name) => page.locator(`[data-testid="branch-group-${group}"] [data-testid="branch"][data-name="${name}"]`);

/** The row of the log whose subject is `subject`. */
const logRow = (page, subject) => testId(page, "log-row").filter({ has: page.locator(".log-subject", { hasText: subject }) });

/**
 * Selects several commits of acme-web with Ctrl+click: five next to each other, the lead, clicked last, in their middle, and one
 * apart. The focus then leaves the list, so that no row shows it.
 */
async function selectSeveralCommits(page) {
  await selectCommit(page, "Add the base styles");
  for (const subject of [
    "Bump the version to 0.3.0",
    "Add a debounce helper for the search box",
    "Follow the system's dark mode",
    "Merge branch 'feature/checkout'",
    "Keep a long title inside the header",
  ]) {
    await logRow(page, subject).click({ modifiers: ["Control"] });
  }
  await untilCount(page, `${byTestId("log-row")}.selected`, 6);
  await untilLeadDetailsShown(page);
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(0, 0);
}

/** Waits until the details of the Log are those of its lead. */
const untilLeadDetailsShown = (page) =>
  page.waitForFunction(() => {
    const lead = document.querySelector('[data-testid="log-row"].lead');
    return lead !== null && document.querySelector('[data-testid="log-details"] .log-hash-value')?.textContent === lead.dataset.hash;
  });

/** Selects several changes of acme-web: a range from Shift+click, and a row added with Ctrl+click past the one it leaves out. */
async function selectSeveralChanges(page) {
  await changeRow(page, CONTRIBUTING).click();
  await changeRow(page, CART).click({ modifiers: ["Shift"] });
  await changeRow(page, GITIGNORE).click({ modifiers: ["Control"] });
  await untilCount(page, SELECTED_CHANGES, 3);
  await page.mouse.move(0, 0);
}

/** The rows of the selected changes. */
const SELECTED_CHANGES = '[data-testid="change"].selected';

/** Empties the selection of changes, as Ctrl+click on the only selected row does. */
async function selectNoChange(page) {
  await changeRow(page, CART).click();
  await changeRow(page, CART).click({ modifiers: ["Control"] });
  await untilCount(page, SELECTED_CHANGES, 0);
}

/** Waits until the diff of the file selected in the push dialog is drawn. */
const untilPushDiffDrawn = (page) => page.locator('[data-testid="push-dialog"] .cm-merge-b .cm-lineNumbers .cm-gutterElement').nth(1).waitFor();

/** Closes the push dialog with its Cancel. */
async function closePushDialog(page) {
  await testId(page, "push-cancel").click();
  await testId(page, "push-dialog").waitFor({ state: "hidden" });
}

/** Waits until no read of the changes is under way: the Refresh button is disabled during one. */
async function untilChangesRead(page) {
  // The Repositories out of view, in a Project of several, have theirs hidden.
  const refresh = testId(page, "refresh-changes").filter({ visible: true }).first();
  await refresh.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="refresh-changes"]')].every((button) => !button.disabled));
}

/** Waits until the log is read: during a read its list is busy, and after an error its message says so. */
async function untilLogRead(page) {
  await testId(page, "log").waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="log-list"]')?.getAttribute("aria-busy") !== "true" &&
      document.querySelector('[data-testid="log-message"]')?.textContent === "",
  );
}

/** As {@link untilLogRead}, of the log in view, in a Project of several Repositories, which draws a log for each. */
async function untilShownLogRead(page) {
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="log-list"][aria-busy="true"]:not(.project-tab-part[hidden] *)') === null &&
      [...document.querySelectorAll('[data-testid="log-message"]:not(.project-tab-part[hidden] *)')].every((message) => message.textContent === ""),
  );
}

/** Waits until a read that is held shows: its sign over the commits, or its words in the middle of a card with none. */
const untilReadShows = (page, id = "read-sign") => testId(page, id).filter({ visible: true }).first().waitFor();

/** Waits until the history of the file is read. */
const untilHistoryRead = (page) =>
  page.waitForFunction(() => document.querySelector('[data-testid="file-history-list"]')?.getAttribute("aria-busy") !== "true");

/**
 * Has the next search of the log find nothing in its first page, with more of the history left, and keeps the next page from
 * coming: the search stays with no match yet, which the samples are too small to show by themselves.
 */
function answerNoMatchYet(page, root) {
  return page.evaluate((root) => {
    const realFetch = window.fetch;
    let answered = false;
    window.fetch = (input, init) => {
      if (!String(input).endsWith("/read_log")) {
        return realFetch(input, init);
      }
      if (answered) {
        window.fetch = realFetch;
        return new Promise(() => {});
      }
      answered = true;
      const body = JSON.stringify({ repository: { root }, rows: [], next: "more", historyCut: false });
      return Promise.resolve(new Response(body, { headers: { "content-type": "application/json", "Tauri-Response": "ok" } }));
    };
  }, root);
}

/** Selects a commit and searches the log for `text`, the read of the search held until its sign shows. */
async function searchHeld(page, text) {
  await selectCommit(page, "Follow the system's dark mode");
  await holdCall(page, "read_log");
  await testId(page, "log-search").fill(text);
  await testId(page, "log-search").press("Enter");
  await untilReadShows(page);
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(0, 0);
}

/** Lets the read of a search held by {@link searchHeld} come, then clears the search. */
async function endSearchHeld(page) {
  await page.evaluate(() => window.__screenshotsSendHeld());
  await untilSearchOver(page);
  await testId(page, "log-search").fill("");
  await untilCount(page, byTestId("log-row"), 15);
  await untilLogRead(page);
}

/** Waits until the search under way is over, whether it found commits or none. */
const untilSearchOver = (page) =>
  page.waitForFunction(() => document.querySelector('[data-testid="log-list"]')?.getAttribute("aria-busy") !== "true");

/** Waits until `selector` finds `count` elements. */
async function untilCount(page, selector, count) {
  await page.waitForFunction(([css, expected]) => document.querySelectorAll(css).length === expected, [selector, count]);
}

/** The row of the file at `file` in the stash open in the Stashes. */
function stashFile(page, file) {
  return page.locator(`${byTestId("stashes-file")}[data-path="${file}"]`);
}

/** Waits until the Stashes show the diff of the file at `file`. */
async function untilStashDiff(page, file) {
  await page.locator(byTestId("stashes-preview-title"), { hasText: file }).waitFor();
  await page.locator(`${byTestId("stashes-preview")} .cm-mergeView`).waitFor();
}

/** Opens the context menu of `target` and waits for the menu `menuTestId`. */
async function openContextMenu(page, target, menuTestId) {
  await target.click({ button: "right" });
  await testId(page, menuTestId).waitFor();
}

/** Closes the open menu `menuTestId` with Escape. */
async function closeMenu(page, menuTestId) {
  await page.keyboard.press("Escape");
  await testId(page, menuTestId).waitFor({ state: "hidden" });
}

/** Opens the diff of the change at `file` with a double-click, and waits for its two sides. */
async function openDiff(page, file, within) {
  await untilChangesRead(page);
  await changeRow(page, file, within).dblclick();
  await page.waitForFunction((title) => document.querySelector('[data-testid="diff-title"]')?.textContent === title, file);
  await page.locator(".cm-merge-b .cm-content").waitFor();
}

/** Closes the diff, and waits for the changes. */
async function closeDiff(page) {
  await testId(page, "diff-close").click();
  await testId(page, "diff").waitFor({ state: "hidden" });
  await testId(page, "changes").first().waitFor();
}

/** Opens the branch selector from the status area, with nothing searched. */
async function openBranchSelector(page) {
  const selector = testId(page, "branch-selector");
  if (!(await selector.isVisible())) {
    await testId(page, "status-branch").first().click();
    await selector.waitFor();
  }
  await testId(page, "branch-selector-search").fill("");
  await testId(page, "branch-group-local").waitFor();
}

/** Closes the branch selector if it is open. */
async function closeBranchSelector(page) {
  const selector = testId(page, "branch-selector");
  if (await selector.isVisible()) {
    await testId(page, "branch-selector-close").click();
    await selector.waitFor({ state: "hidden" });
  }
}

/** Moves the row in focus of the branch selector down, from its search, until it is on a row `selector` matches. */
async function focusSelectorRow(page, selector) {
  await testId(page, "branch-selector-search").focus();
  for (let pressed = 0; pressed < 40; pressed += 1) {
    await page.keyboard.press("ArrowDown");
    if ((await page.locator(`${byTestId("branch-selector-groups")} ${selector}`).count()) === 1) {
      return;
    }
  }
  throw new Error(`no row of the branch selector matches ${selector}`);
}

/**
 * Makes up a checkout that runs in the Repository at `root` (see {@link startMadeUpOperation}), and opens the branch selector over
 * the view in front, which lists its branches dimmed until the checkout ends.
 */
async function openBranchSelectorDuringCheckout(page, root) {
  const operation = { kind: "checkOut", repository: { root }, target: "feature/dark-mode" };
  await startMadeUpOperation(page, { id: MADE_UP_OPERATION, root, operation, percent: 40, phase: "Updating files" });
  await openBranchSelector(page);
  await testId(page, "branch-selector-running").waitFor();
  await page.mouse.move(0, 0);
}

/** Closes the branch selector and ends the checkout {@link openBranchSelectorDuringCheckout} made up. */
async function closeBranchSelectorDuringCheckout(page) {
  await closeBranchSelector(page);
  await emitCoreEvent(page, "operationFinished", { id: MADE_UP_OPERATION });
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="operation"]').length === 0);
}

/** A comment of a Changelist, of more lines than the field of its form shows. */
const CHANGELIST_COMMENT = "Show the item count in the cart heading.\nThe copy comes from design.\nCheck the empty cart before the commit.";

/** Saves `comment` as the comment of the only Changelist, or of the one `within` selects, in the form of Comment on a Changelist. */
async function saveChangelistComment(page, comment, within = "") {
  await page.locator(`${within} ${byTestId("comment-changelist")}`.trim()).click();
  await testId(page, "changelist-form-comment").fill(comment);
  await testId(page, "changelist-form-submit").click();
  await testId(page, "changelist-form").waitFor({ state: "hidden" });
}

/** The marker in the sandbox that makes the next pack of a clone through a `file://` URL wait: see {@link holdNextClone}. */
const BLOCK_PACK_OBJECTS = "block-pack-objects";

/**
 * Makes the next clone of a `file://` URL wait, before git has anything to check out, until the step cancels it: the pack the
 * remote sends goes through a hook of the global configuration that sleeps while {@link BLOCK_PACK_OBJECTS} exists in the sandbox,
 * and passes every other run through. A clone of a plain path copies the remote without asking it for a pack, so it is no use here.
 */
function holdNextClone(samples) {
  const hook = path.join(samples.sandbox, "pack-objects-hook.sh");
  const marker = path.join(samples.sandbox, BLOCK_PACK_OBJECTS).replaceAll("\\", "/");
  fs.writeFileSync(hook, `#!/bin/sh\nif [ -e '${marker}' ]; then\n  rm '${marker}'\n  sleep 300\nfi\nexec "$@"\n`, { mode: 0o755 });
  execFileSync("git", ["config", "--file", samples.gitconfig, "uploadpack.packObjectsHook", hook.replaceAll("\\", "/")]);
  fs.writeFileSync(path.join(samples.sandbox, BLOCK_PACK_OBJECTS), "");
}

/** Closes the Project tab named `name`, which holds nothing that asks first, and waits for it to go. */
async function closeProjectTab(page, name) {
  const tab = testId(page, "project-tab").filter({ has: page.locator(".project-tab-name", { hasText: new RegExp(`^${name}$`) }) });
  // Its × shows only on the tab in view or under the pointer.
  await tab.locator(byTestId("project-tab-close")).dispatchEvent("click");
  await tab.waitFor({ state: "detached" });
}

/** The folder a Project's folder is in, with a name too long for the tab that names the Project by it. */
const LONG_PARENT_FOLDER = "a-parent-folder-whose-name-is-far-too-long-for-its-tab";

/** The Projects that open after the ones the steps before them left, so the tabs do not fit the row of the least window. */
const MORE_PROJECTS = ["orchard", "pier", "quarry", "reef", "silo", "tannery", "umbrella", "vineyard"];

/** Turns the row of Project tabs, as the wheel does, until the tab at `place` is its first: 0 is its start. */
async function scrollTabRow(page, place) {
  await page.evaluate((index) => {
    const row = document.querySelector('[data-testid="project-tabs"]');
    const tab = row.querySelectorAll('[data-testid="project-tab"]')[index];
    row.scrollLeft = index === 0 ? 0 : row.scrollLeft + tab.getBoundingClientRect().left - (row.getBoundingClientRect().left + row.clientLeft);
  }, place);
}

/** The entry named `name` among the Recent Projects in `place`, the menu of the + or the welcome screen. */
function recentProject(page, place, name) {
  return page
    .locator(`${byTestId(place)} ${byTestId("recent-project")}`)
    .filter({ has: page.locator(".recent-project-name", { hasText: new RegExp(`^${name}$`) }) });
}

/**
 * Narrows the Operation Log to the Project whose option in the filter ends with `ending`, or to every Project with null. The option
 * says the Project's folder name, or its whole path while another open Project shares the name.
 */
async function chooseLogProject(page, ending) {
  await testId(page, "operation-log-filter").click();
  const wanted =
    ending === null
      ? page.locator(`${byTestId("select-option")}[data-value=""]`)
      : testId(page, "select-option").filter({ hasText: new RegExp(`${ending.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) });
  await wanted.click();
  await testId(page, "select-list").waitFor({ state: "detached" });
  await page.mouse.move(0, 0);
}

/** Opens the list of the select `id` with a click. */
async function openSelectList(page, id) {
  await testId(page, id).click();
  await testId(page, "select-list").waitFor();
  await page.mouse.move(0, 0);
}

/** Closes the list of the select that is open, as Escape does. */
async function closeSelectList(page) {
  await page.keyboard.press("Escape");
  await testId(page, "select-list").waitFor({ state: "detached" });
}

/** Opens the + of the strip above the views, and chooses `item` in its menu: open-folder, toggle-clone or new-repository. */
async function chooseToAddProject(page, item) {
  await testId(page, "add-project").click();
  await testId(page, item).click();
}

/** Brings the Project tab of the Project at `folder` into view. */
async function chooseProjectTab(page, folder) {
  await page.locator(`[data-testid="project-tab"][data-folder="${folder.replaceAll("\\", "\\\\")}"] [data-testid="project-tab-choose"]`).click();
}

/** Goes to the Changes view from the Navigation bar, and waits for the changes. */
async function showChanges(page) {
  await testId(page, "nav-changes").click();
  await testId(page, "changes").first().waitFor();
}

/** Opens the Settings view from the Navigation bar, or with `open` false goes back to the Changes view. */
async function toggleSettings(page, open) {
  if (open) {
    await testId(page, "toggle-settings").click();
    await testId(page, "settings").waitFor();
  } else {
    await showChanges(page);
    await testId(page, "settings").waitFor({ state: "hidden" });
  }
}

/** The size of the window before a step narrowed it, to give it back after. */
let wideViewport = null;

/** The object of a stashed file that a step took away, to give it back after. */
let stashedBlob = null;

/** The git on the PATH of the machine that takes the screenshots, as a path to test in Settings. */
function gitOnPath() {
  return execFileSync("where", ["git"], { encoding: "utf8" }).split(/\r?\n/)[0].trim();
}

/** Types `text` as the path to git in Settings, tests it, and waits for the result in the tone `tone`. */
async function testGitPath(page, text, tone) {
  await testId(page, "git-path").fill(text);
  await testId(page, "test-git").click();
  await page.locator(`${byTestId("git-test-result")} .message[data-tone="${tone}"]`).waitFor();
}

/**
 * Waits for what is read apart from the log's commits: for the Status area to show HEAD on `branch`, and for the Branches pane
 * to list {@link BRANCH_OF_MANY_REFS} when that is `branch`, or to list it no longer otherwise.
 */
async function untilHeadShown(page, branch) {
  await page.waitForFunction((name) => document.querySelector('[data-testid="status-branch"]')?.textContent === name, branch);
  const added = page.locator(`${byTestId("log-branches-list")} ${byTestId("branch")}[data-name="${BRANCH_OF_MANY_REFS}"]`);
  await added.waitFor({ state: branch === BRANCH_OF_MANY_REFS ? "attached" : "detached" });
}

/** The subjects of the commits {@link addLongSubjects} writes, each longer than its column at every width the Log is taken at. */
const LONG_SUBJECT = "Merge the shipping address remembered between visits to the checkout into main, ready for the next release";
const MANY_REFS_SUBJECT = "Prepare the January release of the storefront, with its notes and the translated texts of the checkout";

/** The branch HEAD is on while the commits with long subjects are there. */
const BRANCH_OF_MANY_REFS = "release/january";

/** The tag {@link addLongSubjects} adds beside one acme-web has, so that a commit has tags alone. */
const TAG_OF_TAGS_ALONE = "refs/tags/v0.3.0-rc.1";

/** The refs {@link addLongSubjects} adds, on the commit with few refs and on the one with many. */
const FEW_REFS = ["refs/tags/v1"];
const MANY_REFS = [
  `refs/heads/${BRANCH_OF_MANY_REFS}`,
  `refs/remotes/origin/${BRANCH_OF_MANY_REFS}`,
  "refs/heads/hotfix/cart-totals",
  "refs/remotes/origin/hotfix/cart-totals",
  "refs/heads/feature/wishlist",
  "refs/tags/v0.4.0-rc.1",
  "refs/tags/v0.4.0",
];

/** The refs the scenes of the cards of a row add (#554): branches, one of a long name, and the tags of the packages of a release. */
const CARD_BRANCHES = ["refs/heads/feature/orders-export", "refs/heads/feature/stock-alerts"];
const LONG_BRANCH = "refs/heads/feature/PLAT-4821-move-the-session-store-out-of-the-gateway";
const PACKAGE_TAGS = Array.from({ length: 39 }, (_, at) => `refs/tags/@acme/package-${at + 1}@1.0.0`);
/** Those on the first commit, the last row of the log. */
const FIRST_COMMIT_TAGS = ["refs/tags/first-release", "refs/tags/first-demo", "refs/tags/first-build"];

/**
 * Adds the refs `refs` in acme-web on the commit `commit`, reads the log again, and waits for the row of `subject` to count
 * `left` refs out.
 */
async function addRefsOnRow(page, samples, git, refs, commit, subject, left) {
  for (const ref of refs) {
    await git(samples.acmeWeb, "update-ref", ref, commit);
  }
  await testId(page, "log-refresh").click();
  await logRow(page, subject).getByTestId("log-ref-count").filter({ hasText: `+${left}` }).waitFor();
  await untilLogRead(page);
}

/**
 * Brings the card of `target`, a part of a row of the log, with the pointer on it, and checks that it shows whole inside the
 * window, below `target` or above it and never over it (#554).
 */
async function showCard(page, target) {
  const nextFrames = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  // Past the frame in which the log draws its rows again after a resize, which would take the row from under the scroll.
  await nextFrames();
  // Scrolled into view first, as a scroll takes the card away.
  await target.scrollIntoViewIfNeeded();
  await nextFrames();
  await target.hover();
  const card = page.locator(".tooltip-card");
  await card.waitFor();
  const [anchor, box, window] = [await target.boundingBox(), await card.boundingBox(), page.viewportSize()];
  const outside = box.x < 0 || box.y < 0 || box.x + box.width > window.width || box.y + box.height > window.height;
  if (outside || (box.y < anchor.y + anchor.height && box.y + box.height > anchor.y)) {
    throw new Error(`the card is ${outside ? "not inside the window" : "over what it is for"}: ${JSON.stringify({ anchor, box, window })}`);
  }
}

/** Writes in acme-web a commit of Marc's on `parents`, with the tree of the first, at `date`, and returns its hash. */
async function writeCommit(samples, git, parents, date, subject) {
  const tree = (await git(samples.acmeWeb, "rev-parse", `${parents[0]}^{tree}`)).trim();
  const who = `Marc Soler <marc@example.com> ${new Date(date).getTime() / 1000} +0000`;
  const file = path.join(samples.sandbox, "commit-to-write");
  const lines = [`tree ${tree}`, ...parents.map((parent) => `parent ${parent}`), `author ${who}`, `committer ${who}`, "", subject, ""];
  fs.writeFileSync(file, lines.join("\n"));
  const hash = (await git(samples.acmeWeb, "hash-object", "-t", "commit", "-w", file)).trim();
  fs.rmSync(file);
  return hash;
}

/**
 * Adds two commits with long subjects over main, which moves to the first with origin/main. HEAD
 * moves to a branch of the second, which follows its remote one: neither has another tree than main, so no file and no change
 * of acme-web moves. Where acme-web has the tag v0.3.0, a candidate of it joins it.
 */
async function addLongSubjects(samples, git) {
  const at = async (ref) => (await git(samples.acmeWeb, "rev-parse", ref)).trim();
  const parents = [await at("refs/heads/main"), await at("refs/remotes/origin/main")];
  const few = await writeCommit(samples, git, parents, "2026-01-09T20:00:00", LONG_SUBJECT);
  const many = await writeCommit(samples, git, [few], "2026-01-09T21:00:00", MANY_REFS_SUBJECT);
  for (const ref of ["refs/heads/main", "refs/remotes/origin/main", ...FEW_REFS]) {
    await git(samples.acmeWeb, "update-ref", ref, few);
  }
  for (const ref of MANY_REFS) {
    await git(samples.acmeWeb, "update-ref", ref, many);
  }
  await git(samples.acmeWeb, "update-ref", TAG_OF_TAGS_ALONE, await at("v0.3.0^{commit}"));
  await git(samples.acmeWeb, "config", `branch.${BRANCH_OF_MANY_REFS}.remote`, "origin");
  await git(samples.acmeWeb, "config", `branch.${BRANCH_OF_MANY_REFS}.merge`, `refs/heads/${BRANCH_OF_MANY_REFS}`);
  await git(samples.acmeWeb, "symbolic-ref", "HEAD", `refs/heads/${BRANCH_OF_MANY_REFS}`);
}

/** Opens the log from the Navigation bar, and waits for it to be read. */
async function openLog(page) {
  await testId(page, "open-log").click();
  await untilLogRead(page);
  // The Branches pane is read apart from the commits, and may come after them. In a narrow window it starts put away (#561).
  await page.locator(`${byTestId("log-branches-list")} ${byTestId("branch")}`).first().waitFor({ state: "attached" });
}

/** Brings the side pane whose button has this data-testid, or puts it away with `shown` false, if it is not so already (#561). */
async function showPane(page, id, shown = true) {
  if ((await testId(page, id).getAttribute("aria-pressed")) !== String(shown)) {
    await pressToggle(page, id, shown);
  }
}

/** Waits until the view with the message `message` says that it has nothing to list, in the words `fact`. */
const untilEmpty = (page, message, fact) => page.locator(`${byTestId(message)} .empty-state-fact`, { hasText: fact }).waitFor();

/** Leaves the log for the Changes view. The log stays as it is, for when a step comes back to it. */
async function leaveLog(page) {
  await showChanges(page);
  await testId(page, "log").waitFor({ state: "hidden" });
}

/** Chooses the branch `name` in the log's branches pane, and waits for the log to be read again. */
async function chooseInBranchesPane(page, name) {
  await untilLogRead(page);
  await page.locator(`[data-testid="log-branches-list"] [data-testid="branch"][data-name="${name}"]`).click();
  await untilLogRead(page);
}

/** Types `text` in the search of the log's branches pane, and waits for its first match to be in focus. */
async function searchBranches(page, text) {
  // Emptied first: the mark of an earlier search stays until this one is answered.
  await testId(page, "log-branches-search").fill("");
  await testId(page, "log-branches-search").fill(text);
  await page.locator(`${byTestId("log-branches-list")} [data-active]`).first().waitFor();
}

/** The name of the directory at `path` among the local branches of the log's branches pane, which opens and closes it. */
const localDirectoryName = (page, path) =>
  page.locator(`[data-testid="log-branch-group-local"] [data-testid="branch-directory"][data-path="${path}"] > summary`);

/** What the log's branches pane says of the upstream of the local branch `name`. */
const upstreamMark = (page, name) => page.locator(`[data-testid="log-branches-list"] [data-testid="branch"][data-name="${name}"] [data-testid="branch-marks"]`);

/**
 * Shows the tooltip of the button before the one with the data-testid `next`, by the keyboard, as switching the theme between
 * the two screenshots can take the hover, and the tooltip with it, away.
 */
async function tooltipBefore(page, next) {
  await testId(page, next).filter({ visible: true }).first().focus();
  await page.keyboard.press("Shift+Tab");
  await page.locator("#tooltip").waitFor({ state: "visible" });
}

/** Brings the tooltip of the element that follows `previous` in the order of the Tab key, by focusing it with Tab. */
async function tooltipAfter(page, previous) {
  // The pointer a click left on a button holds its title aside, and no tooltip comes for the focus until it is gone.
  await page.mouse.move(0, 0);
  await testId(page, previous).filter({ visible: true }).first().focus();
  await page.keyboard.press("Tab");
  await page.locator("#tooltip").waitFor({ state: "visible" });
}

/** Chooses `name` in the Branch select of the file history, and waits for the history to be read again. */
async function chooseHistoryBranch(page, name) {
  await testId(page, "file-history-branch").click();
  await testId(page, "select-option").filter({ hasText: name }).click();
  await testId(page, "select-list").waitFor({ state: "detached" });
  await page.mouse.move(0, 0);
  await testId(page, "file-history-row").first().waitFor();
  await page.locator('[data-testid="file-history-preview"] .cm-mergeView').waitFor();
}

/**
 * Puts the pointer on `over` and waits for its tooltip: for one the keyboard does not reach, or whose place the pointer is
 * what tells.
 */
async function hoverTooltip(page, over) {
  await page.mouse.move(0, 0);
  await over.hover();
  await page.locator("#tooltip").waitFor({ state: "visible" });
}

/** Takes the pointer off what {@link hoverTooltip} put it on, and with it the tooltip. */
async function leaveTooltip(page) {
  await page.mouse.move(0, 0);
  await page.locator("#tooltip").waitFor({ state: "hidden" });
}

/** A comment of thirty lines, more than a tooltip shows. */
const THIRTY_LINES = [
  "Rework the cart heading and its totals.",
  ...Array.from({ length: 29 }, (_, line) => `${line + 1}. Check that the count of items in the heading matches the rows below it.`),
].join("\n");

/** Takes the tooltip away with Escape. */
async function dismissTooltip(page) {
  await page.keyboard.press("Escape");
  await page.locator("#tooltip").waitFor({ state: "hidden" });
}

/** Selects the commit of the log whose subject is `subject`, and waits for its details. */
async function selectCommit(page, subject) {
  await logRow(page, subject).click();
  await page.waitForFunction((text) => document.querySelector('[data-testid="log-details-message"]')?.textContent?.startsWith(text), subject);
}

/** Collapses the merge of the log whose subject is `subject` from its commit menu, and waits for the log to be read again. */
async function collapseMergeFromMenu(page, subject) {
  await openContextMenu(page, logRow(page, subject), "commit-menu");
  await testId(page, "commit-collapse").click();
  // The pair of the header waits while the change of the merges is under way, and a merge that hides nothing is drawn as before.
  await testId(page, "log-collapse-all").and(page.locator(":not([aria-disabled])")).waitFor();
  // With a merge collapsed, Expand all merges is no longer pressed.
  await testId(page, "log-expand-all").and(page.locator('[aria-pressed="false"]')).waitFor();
  await untilLogRead(page);
  await page.mouse.move(0, 0);
}

/** Presses `key` on the list of the log, and waits for the merge whose subject is `subject` to come to hide its commits or not. */
async function pressMergeKey(page, key, subject, hides) {
  await page.keyboard.press(key);
  await logRow(page, subject).locator(".log-collapsed-mark").waitFor({ state: hides ? "attached" : "detached" });
  // The keys do nothing while the change is under way, which the pair of the header waits out too.
  await testId(page, "log-collapse-all").and(page.locator(":not([aria-disabled])")).waitFor();
  await untilLogRead(page);
  await page.mouse.move(0, 0);
}

/** Puts the pointer on the station of the merge of the log whose subject is `subject`, and waits for its tooltip. */
async function hoverMerge(page, subject) {
  await page.mouse.move(0, 0);
  await logRow(page, subject).locator(".log-merge-target").hover();
  await page.locator("#tooltip").waitFor({ state: "visible" });
}

/** The view of the Repository whose root ends with `name`, in a Project of several: what holds its root. */
const repositoryView = (page, name) => page.locator("section.repository", { has: page.locator('[data-testid="repository-root"]', { hasText: name }) });

/** The identity a step commits as, for a Repository whose own configuration has none. */
const WHO = ["-c", "user.name=Anna Vidal", "-c", "user.email=anna@example.com"];

/** The element with this data-testid that shows: only the Project tab in view shows its Repository selector. */
const shownTestId = (page, id) => testId(page, id).filter({ visible: true });

/** Closes the open list of the Repository selector with Escape, and takes the focus, and the tooltip it brings, from its button. */
async function closeRepositorySelector({ page }) {
  await page.keyboard.press("Escape");
  await testId(page, "repository-selector-menu").filter({ visible: true }).waitFor({ state: "detached" });
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
}

/** Waits until the button of the Repository selector shows the marker `marker` for the Repositories out of view. */
async function selectorSummary(page, marker) {
  await shownTestId(page, "repository-selector-summary").and(page.locator(`[data-marker="${marker}"]`)).waitFor();
}

/** Opens the Repository selector of the Project tab in view. */
async function openRepositorySelector(page) {
  await testId(page, "repository-selector-button").filter({ visible: true }).click();
  await testId(page, "repository-selector-menu").filter({ visible: true }).waitFor();
}

/** Adds the Repository `name`, found in the Project's folder and not added yet, from the Repository selector: it comes into view. */
async function addRepository(page, name) {
  await addFoundRepository(page, name);
  await repositoryView(page, name).waitFor();
}

/** Adds the found Repository `name` from the Repository selector, in whichever view is in view, and closes its list. */
async function addFoundRepository(page, name) {
  await openRepositorySelector(page);
  await testId(page, "found-repository").filter({ hasText: name }).locator('[data-testid="add-repository"]').click();
  await testId(page, "repository-option").filter({ hasText: name, visible: true }).waitFor();
  await closeRepositorySelector({ page });
}

/** Makes the Repository `name` the one in view, from the Repository selector. */
async function chooseRepository(page, name) {
  await openRepositorySelector(page);
  await testId(page, "repository-option").filter({ hasText: name }).click();
  await repositoryView(page, name).waitFor();
}

/** The size of the window before a step made it narrower, to give it back. */
let shownSize = null;

/** The id of the operation the steps of acme-wsl make up, which no real operation has: see {@link emitCoreEvent}. */
const MADE_UP_OPERATION = 9001;

/**
 * Sends the page an event as the core does. Only for the state no real Repository reaches: a Project's git runs all inside WSL or
 * all on this machine, so no Project has an operation that can be cancelled beside one that cannot.
 */
function emitCoreEvent(page, event, payload) {
  return page.evaluate(
    (sent) => window.__TAURI_INTERNALS__.invoke("plugin:event|emit", { event: "gikli://event", payload: sent }),
    { event, payload },
  );
}

/** The operations the progress scenes make up (see {@link emitCoreEvent}): the ids they share, and where each runs. */
const PROGRESS_OPERATIONS = { first: 9101, second: 9102, third: 9103, fourth: 9104, ended: 9105, window: 9106, folded: 9107 };

/** Makes up a long operation that starts in the Repository at `root`, as the core tells the page, and waits until its row shows. */
async function startMadeUpOperation(page, { id, root, cancellable = true, operation, percent, phase = "Receiving objects", hook }) {
  await emitCoreEvent(page, "operationStarted", {
    id,
    operation: operation ?? { kind: "fetchAll", repository: { root } },
    cancellable,
  });
  if (percent !== undefined) {
    await emitCoreEvent(page, "operationProgress", { id, progress: { phase, percent } });
  }
  if (hook !== undefined) {
    await emitCoreEvent(page, "operationHook", { id, hook });
  }
}

/** What `id` is in the progress at the right of the Status area's row of the foot, not in the line of a dialog. */
const footProgress = (page, id) => page.locator(`[data-testid="progress-slot"] ${byTestId(id)}`);

/** Waits until the progress at the right of the Status area's row shows `count` operations: their rows, or a count of several. */
async function untilShown(page, count) {
  if (count === 0) {
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="operation"]').length === 0);
  } else if (count === 1) {
    await page.locator('[data-testid="progress-slot"] [data-testid="operation"]').waitFor();
  } else {
    await page.waitForFunction((text) => [...document.querySelectorAll('[data-testid="operations-summary"]')].some((summary) => summary.textContent === text), `${count} operations running`);
  }
}

/** Asks the window to close, as its close button does, without waiting for it to: the question that comes first holds it. */
function closeWindow(page) {
  return page.evaluate(() => {
    void window.__TAURI_INTERNALS__.invoke("plugin:window|close", { label: window.__TAURI_INTERNALS__.metadata.currentWindow.label });
  });
}

/** The paths in acme-web the steps use. */
const CART = "src/components/cart.ts";
const STYLES = "styles/main.css";
const CONTRIBUTING = "docs/CONTRIBUTING.md";
const PRODUCT = "src/pages/product.ts";
/** A file git does not track, whose path is longer than the header of its diff is wide at the window's least size. */
const DEEP_FILE = "src/components/checkout/payment-methods/payment-method-selector.ts";
const ENV_EXAMPLE = ".env.example";
const GITIGNORE = ".gitignore";

/** A pre-commit hook that writes more lines than the block of its output shows, and fails. */
const FAILING_PRE_COMMIT = `#!/bin/sh
i=1
while [ "$i" -le 40 ]; do
  echo "src/components/cart.ts:$i  warning  Unexpected console statement  no-console"
  i=$((i + 1))
done
echo "40 problems (0 errors, 40 warnings)"
exit 1
`;

/** What `.git/info/exclude` held before a step added to it, for that step to put back. */
let keptExclude = "";

/** acme-web, open on the changes, read. */
async function acmeWebOpen({ page }) {
  await page.locator('[data-testid="repository-root"]').waitFor();
  await changeRow(page, CART).waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="status-branch"]')?.textContent === "main");
  await untilChangesRead(page);
}

/**
 * Holds the answer of each `cancel_operation` the page sends from now on, until {@link releaseCancels}, and counts the answers of
 * the command `noted`. The core cancels at once and its answer says nothing more, so while it is held the cancelled call ends and
 * its answer reaches the page first. As the smoke test does, it leans on how Tauri 2 sends a command: by `fetch`, to a URL that
 * ends with the command's name.
 */
function holdCancels(page, noted) {
  return page.evaluate((command) => {
    const realFetch = window.__screenshotsRealFetch ?? window.fetch;
    window.__screenshotsRealFetch = realFetch;
    window.__screenshotsCancelsSent = 0;
    window.__screenshotsHeldCancels = [];
    window.__screenshotsNotedAnswers = 0;
    window.fetch = (input, init) => {
      const url = String(input);
      const answer = realFetch(input, init);
      if (url.endsWith("/cancel_operation")) {
        window.__screenshotsCancelsSent += 1;
        return new Promise((resolve, reject) => window.__screenshotsHeldCancels.push(() => answer.then(resolve, reject)));
      }
      if (url.endsWith(`/${command}`)) {
        const count = () => (window.__screenshotsNotedAnswers += 1);
        answer.then(count, count);
      }
      return answer;
    };
  }, noted);
}

/** Lets the answers {@link holdCancels} held reach the page, and puts the real `fetch` back. */
function releaseCancels(page) {
  return page.evaluate(() => {
    window.fetch = window.__screenshotsRealFetch ?? window.fetch;
    for (const release of window.__screenshotsHeldCancels ?? []) {
      release();
    }
    window.__screenshotsHeldCancels = [];
  });
}

/**
 * Keeps the page's next call of `command` from reaching the core, until the step sends it with `window.__screenshotsSendHeld`,
 * which is null while no call is held.
 */
function holdCall(page, command) {
  return page.evaluate((command) => {
    const realFetch = window.fetch;
    window.__screenshotsSendHeld = null;
    window.fetch = (input, init) => {
      if (!String(input).endsWith(`/${command}`)) {
        return realFetch(input, init);
      }
      window.fetch = realFetch;
      return new Promise((resolve, reject) => {
        window.__screenshotsSendHeld = () => void realFetch(input, init).then(resolve, reject);
      });
    };
  }, command);
}

/** Has the page's next call of `command` fail with `failure`, without reaching the core. */
function failCall(page, command, failure) {
  return page.evaluate(
    ([command, failure]) => {
      const realFetch = window.fetch;
      window.fetch = (input, init) => {
        if (!String(input).endsWith(`/${command}`)) {
          return realFetch(input, init);
        }
        window.fetch = realFetch;
        const headers = { "content-type": "application/json", "Tauri-Response": "error" };
        return Promise.resolve(new Response(JSON.stringify(failure), { headers }));
      };
    },
    [command, failure],
  );
}

/** Asks Go to for a revision the Repository lacks, and leaves the field without its suggestions. */
async function goToNothing(page) {
  await testId(page, "log-go-to").fill("no-such-branch");
  await testId(page, "log-go-to").press("Enter");
  await page.locator(`${byTestId("log-message")} > .message`).first().waitFor();
  await testId(page, "log-go-to").blur();
  await page.mouse.move(0, 0);
}

/**
 * Keeps every command the page sends from now on from reaching the core, but `passed`, until the step calls
 * `window.__screenshotsSendHeld`: for what the core does only while nothing else reads the Repository.
 */
function holdCommandsBut(page, passed) {
  return page.evaluate((passed) => {
    const realFetch = window.fetch;
    const held = [];
    window.fetch = (input, init) => {
      if (passed.includes(decodeURIComponent(String(input).split("/").pop()))) {
        return realFetch(input, init);
      }
      return new Promise((resolve, reject) => held.push(() => realFetch(input, init).then(resolve, reject)));
    };
    window.__screenshotsSendHeld = () => {
      window.fetch = realFetch;
      for (const send of held.splice(0)) {
        send();
      }
    };
  }, passed);
}

/**
 * How long a step waits, in milliseconds, for what the page would do with an answer it just had: a dialog shows an error or reads
 * the status area again within a few milliseconds.
 */
const QUIET = 2000;

/** Has the page take the window as in front, or not, whatever it is: news folds into the count of the foot only in front. */
function showInFront(page, front) {
  return page.evaluate((front) => {
    document.hasFocus = () => front;
    window.dispatchEvent(new Event(front ? "focus" : "blur"));
  }, front);
}

/** Lets the news in view fold until the count says `count`. */
async function foldNews(page, count) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.activeElement?.blur());
  await showInFront(page, true);
  await testId(page, "notifications-count").filter({ hasText: count, visible: true }).waitFor();
  await showInFront(page, false);
}

/** Deletes the branches `names` of `repository`, as another window of gikli does, each made first on `tip`, a commit HEAD does not have. */
async function deleteBranchesOn(page, git, repository, tip, names) {
  for (const name of names) {
    await git(repository, "branch", name, tip);
  }
  await page.evaluate(
    ([root, names]) => window.__TAURI_INTERNALS__.invoke("delete_branches", { project: root, repository: { root }, names }),
    [repository, names],
  );
}

/** acme-web, open on the changes, with the change at `file` selected by a click, which shows behind what the steps open. */
async function acmeWebSelected({ page }, file) {
  await acmeWebOpen({ page });
  await changeRow(page, file).click();
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(0, 0);
}

/** acme-web, open on the Log of every branch, read. */
async function acmeWebLog({ page }) {
  await acmeWebOpen({ page });
  await openLog(page);
  await untilCount(page, byTestId("log-row"), 15);
  await untilLogRead(page);
}

/** Reads the Changes again `times` times, with their button: the Operation Log then ends in those reads. */
async function readChangesAgain(page, times) {
  for (let read = 0; read < times; read++) {
    await testId(page, "refresh-changes").click();
    await untilChangesRead(page);
  }
}

/** Searches the Log once and clears the search, so that the button of the recent searches has one to list. */
async function searchLogOnce(page) {
  await testId(page, "log-search").fill("search");
  await testId(page, "log-search").press("Enter");
  await untilCount(page, byTestId("log-row"), 3);
  await testId(page, "log-search").fill("");
  await untilCount(page, byTestId("log-row"), 15);
  await untilLogRead(page);
}

/** Moves the change of the cart to a new Changelist, Cart heading, and selects it there. */
async function moveCartToItsChangelist(page) {
  await openContextMenu(page, changeRow(page, CART), "change-menu");
  await testId(page, "move-to-another-changelist").click();
  await testId(page, "move-form-name").fill("Cart heading");
  await testId(page, "move-form-submit").click();
  const moved = changeRow(page, CART, '[data-testid="changelist"][data-name="Cart heading"]');
  await moved.waitFor();
  await untilChangesRead(page);
  await moved.click();
}

/** Commits, with the cart ticked, over a `pre-commit` hook that fails: the commit panel shows what it wrote. */
async function failCommit({ page, samples, git }) {
  const hooks = path.join(samples.sandbox, "failing-pre-commit");
  fs.mkdirSync(hooks, { recursive: true });
  fs.writeFileSync(path.join(hooks, "pre-commit"), FAILING_PRE_COMMIT, { mode: 0o755 });
  await git(samples.acmeWeb, "config", "core.hooksPath", hooks.replaceAll("\\", "/"));
  await changeRow(page, CART).locator(byTestId("commit-tick")).check();
  await testId(page, "commit-message").fill("Show the item count in the cart heading");
  await testId(page, "commit-submit").click();
  await page.locator('[data-testid="commit-result"] [data-testid="hook-output"]').waitFor();
  // Off Commit, so that its tooltip goes.
  await page.mouse.move(0, VIEWPORT.height - 1);
  await page.locator("#tooltip").waitFor({ state: "hidden" });
}

/** Reaches what the hook of {@link failCommit} wrote with Tab from the message, and scrolls it with Page Down. */
async function scrollHookOutput(page) {
  await testId(page, "commit-message").focus();
  await page.keyboard.press("Tab");
  await page.waitForFunction(() => document.activeElement?.dataset.testid === "hook-output");
  await page.keyboard.press("PageDown");
  await page.waitForFunction(() => document.activeElement.scrollTop > 0);
}

/** What every launch on acme-web shares: it makes acme-web again first, so that no launch before it shows in it. */
const ON_ACME_WEB = {
  project: (samples) => samples.acmeWeb,
  prepare: ({ samples }) => remakeAcmeWeb(samples),
};

/**
 * The launches of the app, each with the Project it opens (from the sample repositories) and its
 * steps, what `prepare`, if given, writes in its settings folder before it starts, and `env`, if given, what it adds to the environment of gikli. A step with
 * `shot` writes that screenshot once its `run` has ended, before its `after`.
 */
export const LAUNCHES = [
  {
    name: "no Project",
    project: () => undefined,
    steps: [
      {
        shot: "00-no-project",
        run: async ({ page }) => {
          await page.waitForFunction(() => /^git \d/.test(document.querySelector('[data-testid="git-status"]')?.textContent ?? ""));
          await testId(page, "welcome").waitFor();
        },
      },
      {
        // No tab open: the row of the foot stays, with only its right part, which shows an operation no tab shows, as the clone of a
        // tab that closed. It is made up, so it reports a percent (see emitCoreEvent).
        shot: "86-progress-no-tab",
        run: async ({ page, samples }) => {
          await startMadeUpOperation(page, {
            id: PROGRESS_OPERATIONS.window,
            root: path.join(samples.clones, "acme-web"),
            percent: 62,
            phase: "Receiving objects",
          });
          await untilShown(page, 1);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await emitCoreEvent(page, "operationFinished", { id: PROGRESS_OPERATIONS.window });
          await untilShown(page, 0);
        },
      },
      {
        shot: "09-clone-form-empty",
        run: async ({ page }) => {
          await testId(page, "welcome-clone").click();
          await testId(page, "clone-url").focus();
        },
        after: async ({ page }) => {
          await testId(page, "cancel-clone").click();
          await testId(page, "clone-dialog").waitFor({ state: "hidden" });
        },
      },
      { shot: "11-settings-no-project", run: ({ page }) => toggleSettings(page, true) },
      {
        // A setting that cannot be saved, as gikli's settings file is read-only: why shows under the header of Settings.
        shot: "11-settings-save-failed",
        run: async ({ page, config }) => {
          const file = path.join(config, "settings.json");
          if (!fs.existsSync(file)) {
            fs.mkdirSync(config, { recursive: true });
            fs.writeFileSync(file, "{}");
          }
          fs.chmodSync(file, 0o444);
          await testId(page, "use-credential-helper").click();
          await page.locator(`${byTestId("settings-messages")} .message`).waitFor();
        },
        after: async ({ page, config }) => {
          fs.chmodSync(path.join(config, "settings.json"), 0o644);
          // Saved this time, which takes the error away; and once more, so the setting ends as it started.
          const setting = testId(page, "use-credential-helper");
          const checked = await setting.isChecked();
          await setting.click();
          await page.locator(`${byTestId("settings-messages")} .message`).waitFor({ state: "detached" });
          await page.waitForFunction((was) => document.querySelector('[data-testid="use-credential-helper"]')?.checked === !was, checked);
          await setting.click();
          await page.waitForFunction((was) => document.querySelector('[data-testid="use-credential-helper"]')?.checked === was, checked);
        },
      },
      {
        // A message of each tone, with forced colors emulated: a setting not saved, a git that cannot be used and one that can. Each
        // keeps an edge, on the ground of the window as in the card, and its icon (#530).
        shot: "11-settings-message-tones",
        forcedColors: true,
        run: async ({ page, config }) => {
          await testId(page, "git-path").fill("C:\\no-git-here\\git.exe");
          await testId(page, "save-git-path").click();
          await page.locator(`${byTestId("git-status")} .message[data-tone="warning"]`).waitFor();
          await testGitPath(page, gitOnPath(), "info");
          fs.chmodSync(path.join(config, "settings.json"), 0o444);
          await testId(page, "use-credential-helper").click();
          await page.locator(`${byTestId("settings-messages")} .message[data-tone="error"]`).waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page, config }) => {
          fs.chmodSync(path.join(config, "settings.json"), 0o644);
          await testId(page, "git-path").fill("");
          await testId(page, "save-git-path").click();
          await page.waitForFunction(() => /^git \d/.test(document.querySelector('[data-testid="git-status"]')?.textContent ?? ""));
        },
      },
      {
        shot: "12-operation-log-no-project",
        run: async ({ page }) => {
          await testId(page, "toggle-operation-log").click();
          await testId(page, "operation-log").waitFor();
        },
        after: async ({ page }) => {
          await page.keyboard.press("Escape");
          await testId(page, "welcome").waitFor();
        },
      },
      {
        // The warning that git cannot be used on the welcome screen, where with no strip it is the first thing in the window.
        shot: "00-no-project-git-missing",
        run: async ({ page }) => {
          await toggleSettings(page, true);
          await testId(page, "git-path").fill("C:\\no-git-here\\git.exe");
          await testId(page, "save-git-path").click();
          await testId(page, "settings-close").click();
          await testId(page, "git-warning").waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await toggleSettings(page, true);
          await testId(page, "git-path").fill("");
          await testId(page, "save-git-path").click();
          await page.waitForFunction(() => /^git \d/.test(document.querySelector('[data-testid="git-status"]')?.textContent ?? ""));
          await testId(page, "settings-close").click();
          await testId(page, "welcome").waitFor();
        },
      },
      {
        // gikli launched again with a folder that is gone, while the Operation Log shows: the Operation Log gives way, and why the
        // folder does not open shows on the welcome screen, as for Open Folder….
        shot: "98-project-handed-over-not-opened",
        run: async ({ page, samples, launchAgain }) => {
          await testId(page, "toggle-operation-log").click();
          await testId(page, "operation-log").waitFor();
          await launchAgain([path.join(samples.sandbox, "gone")]);
          await testId(page, "welcome").waitFor();
          await page.locator(`${byTestId("welcome-messages")} .message`).waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // gikli launched again with a folder, on the same config folder: the running window opens it in a tab, as Open Folder…
        // does, and the later launch exits.
        shot: "98-project-handed-over",
        run: async ({ page, samples, launchAgain }) => {
          await launchAgain([samples.longHistory]);
          await untilCount(page, byTestId("project-tab"), 1);
          await untilChangesRead(page);
          await page.mouse.move(0, 0);
        },
      },
    ],
  },
  {
    // acme-web takes a launch for each part of the UI, so that a late screenshot of one runs the steps of that part alone. Each
    // starts with what it needs to show what its screenshots show.
    ...ON_ACME_WEB,
    name: "acme-web-changes",
    steps: [
      { shot: "01-changes", run: acmeWebOpen },
      {
        // The tooltip of Fetch all remotes, in the header of Changes.
        shot: "01-changes-fetch-tooltip",
        run: ({ page }) => tooltipBefore(page, "open-pull"),
        after: ({ page }) => dismissTooltip(page),
      },
      {
        // The icons of a view header and their tooltip: Push…, with no word on the button.
        shot: "01-changes-push-tooltip",
        run: ({ page }) => tooltipBefore(page, "open-stash"),
        after: ({ page }) => dismissTooltip(page),
      },
      {
        // The header of Changes in the window's least size: its three capsules stay on one line, right-aligned.
        shot: "01-changes-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await page.evaluate(() => document.activeElement?.blur());
        },
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // HEAD on no branch: the Status area shows a bullet filled with ink, as the Log draws it, that reads Detached HEAD at the short
        // hash.
        shot: "01-changes-status-detached",
        run: async ({ page, samples, git }) => {
          // Fetch kept the focus from the tooltip step before: its ring is no part of these scenes.
          await page.evaluate(() => document.activeElement?.blur());
          await git(samples.acmeWeb, "switch", "--quiet", "--detach");
          await page.waitForFunction(() => document.querySelector('[data-testid="status-branch"]')?.textContent?.startsWith("Detached HEAD at "));
          await page.mouse.move(0, 0);
        },
        after: async ({ page, samples, git }) => {
          await git(samples.acmeWeb, "switch", "--quiet", "main");
          await page.waitForFunction(() => document.querySelector('[data-testid="status-branch"]')?.textContent === "main");
        },
      },
      {
        // A branch with a name too long for the bullet: it ends in an ellipsis. Its tooltip says the whole name.
        shot: "01-changes-status-long-branch",
        run: async ({ page, samples, git }) => {
          await git(samples.acmeWeb, "switch", "--quiet", "--create", LONG_LOCAL_BRANCH);
          await page.waitForFunction((name) => document.querySelector('[data-testid="status-branch"]')?.textContent === name, LONG_LOCAL_BRANCH);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The bullet hovered, which fills it one step darker, and its tooltip, which names the branch whole.
        shot: "01-changes-status-hover",
        run: async ({ page }) => {
          await testId(page, "status-branch").filter({ visible: true }).first().hover();
          await page.locator("#tooltip").waitFor({ state: "visible" });
        },
        after: async ({ page }) => {
          await page.mouse.move(0, 0);
          await page.locator("#tooltip").waitFor({ state: "hidden" });
        },
      },
      {
        // The bullet focused by the keyboard: the global focus ring around it, and the same tooltip.
        shot: "01-changes-status-focus",
        run: async ({ page }) => {
          await page.keyboard.press("Shift");
          await testId(page, "status-branch").filter({ visible: true }).first().focus();
          await page.locator("#tooltip").waitFor({ state: "visible" });
        },
        after: async ({ page, samples, git }) => {
          await dismissTooltip(page);
          await git(samples.acmeWeb, "switch", "--quiet", "main");
          await git(samples.acmeWeb, "branch", "--quiet", "--delete", LONG_LOCAL_BRANCH);
          await page.waitForFunction(() => document.querySelector('[data-testid="status-branch"]')?.textContent === "main");
          await page.evaluate(() => document.activeElement?.blur());
        },
      },
      {
        // One file of the Active changelist unticked: its band says how many of its files the commit takes (#568).
        shot: "01-changes-partly-ticked",
        run: async ({ page }) => {
          await changeRow(page, STYLES).locator(byTestId("commit-tick")).uncheck();
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => changeRow(page, STYLES).locator(byTestId("commit-tick")).check(),
      },
      {
        // Forced colors emulated, with one file of the active Changelist unticked and the keyboard's focus on the box of a ticked
        // one: the ticked boxes, the empty ones and the indeterminate one of the Changelist can be told apart (#519).
        shot: "01-changes-ticked",
        forcedColors: true,
        run: async ({ page }) => {
          await changeRow(page, STYLES).locator(byTestId("commit-tick")).uncheck();
          await page.keyboard.press("Shift");
          await changeRow(page, CART).locator(byTestId("commit-tick")).focus();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await changeRow(page, STYLES).locator(byTestId("commit-tick")).check();
          await page.evaluate(() => document.activeElement?.blur());
        },
      },
      {
        shot: "02-changes-flat",
        run: async ({ page }) => {
          await testId(page, "group-by-folder").click();
          await untilCount(page, byTestId("change-folder"), 0);
        },
        after: async ({ page }) => {
          await testId(page, "group-by-folder").click();
          await testId(page, "change-folder").first().waitFor();
        },
      },
      {
        shot: "02-changes-multiple-selection",
        run: ({ page }) => selectSeveralChanges(page),
        after: ({ page }) => selectNoChange(page),
      },
      {
        // The same with forced colors emulated: the selected rows are filled with Highlight, and the lead has a line inside (#520).
        shot: "02-changes-multiple-selection",
        forcedColors: true,
        run: ({ page }) => selectSeveralChanges(page),
        after: ({ page }) => selectNoChange(page),
      },
      {
        // Two files next to each other, the last of a folder and the one after the folder: one block, though their rows are in
        // different lists (#520).
        shot: "02-changes-block-across-folders",
        run: async ({ page }) => {
          await changeRow(page, GITIGNORE).click();
          await changeRow(page, STYLES).click({ modifiers: ["Shift"] });
          await untilCount(page, SELECTED_CHANGES, 2);
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => selectNoChange(page),
      },
      {
        shot: "03-change-context-menu",
        run: ({ page }) => openContextMenu(page, changeRow(page, CART), "change-menu"),
        after: ({ page }) => closeMenu(page, "change-menu"),
      },
      {
        // The menu of a change at the window's least size: whole inside the window (#471).
        shot: "03-change-context-menu-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          const row = changeRow(page, CART);
          await row.scrollIntoViewIfNeeded();
          await openContextMenu(page, row, "change-menu");
        },
        after: async ({ page }) => {
          await closeMenu(page, "change-menu");
          await page.locator(".window-body").evaluate((body) => body.scrollTo(0, 0));
          await page.setViewportSize(VIEWPORT);
        },
      },
      {
        shot: "04-move-to-changelist-form",
        run: async ({ page }) => {
          await openContextMenu(page, changeRow(page, CART), "change-menu");
          await testId(page, "move-to-another-changelist").click();
          await testId(page, "move-form").waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "move-form-cancel").click();
          await testId(page, "move-form").waitFor({ state: "hidden" });
        },
      },
      {
        shot: "05-rollback-form",
        run: async ({ page }) => {
          await openContextMenu(page, changeRow(page, CART), "change-menu");
          await testId(page, "rollback-changes").click();
          await testId(page, "rollback-form").waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "rollback-cancel").click();
          await testId(page, "rollback-form").waitFor({ state: "hidden" });
        },
      },
      {
        shot: "06-unversioned-context-menu",
        run: ({ page }) => openContextMenu(page, changeRow(page, ENV_EXAMPLE), "change-menu"),
        after: ({ page }) => closeMenu(page, "change-menu"),
      },
      {
        shot: "07-new-changelist-form",
        run: async ({ page }) => {
          await testId(page, "new-changelist").click();
          await testId(page, "changelist-form").waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "changelist-form-cancel").click();
          await testId(page, "changelist-form").waitFor({ state: "hidden" });
        },
      },
      {
        shot: "07-new-changelist-form-shortcut",
        run: async ({ page }) => {
          await testId(page, "new-changelist").click();
          await testId(page, "changelist-form-name").fill("Checkout");
          // By the keyboard, as switching the theme between the two screenshots can take the hover, and the tooltip with it, away.
          await testId(page, "changelist-form-description").focus();
          await page.keyboard.press("Tab");
          await page.keyboard.press("Tab");
          await page.locator("#tooltip").waitFor({ state: "visible" });
        },
        after: async ({ page }) => {
          await testId(page, "changelist-form-cancel").click();
          await testId(page, "changelist-form").waitFor({ state: "hidden" });
        },
      },
      {
        // Rename Changelist, which opens on Name with all its text selected.
        shot: "07-rename-changelist-form",
        run: async ({ page }) => {
          await testId(page, "rename-changelist").click();
          await testId(page, "changelist-form").waitFor();
          await page.waitForFunction(() => {
            const field = document.querySelector('[data-testid="changelist-form-name"]');
            const { selectionStart, selectionEnd, value } = field;
            return document.activeElement === field && value !== "" && selectionStart === 0 && selectionEnd === value.length;
          });
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "changelist-form-cancel").click();
          await testId(page, "changelist-form").waitFor({ state: "hidden" });
        },
      },
      {
        // Comment on a Changelist that has a comment, of more lines than the field shows: nothing selected, the caret at the end.
        shot: "07-comment-changelist-form",
        run: async ({ page }) => {
          await saveChangelistComment(page, CHANGELIST_COMMENT);
          await testId(page, "changelist-comment").waitFor();
          await testId(page, "comment-changelist").click();
          await testId(page, "changelist-form").waitFor();
          await page.waitForFunction(() => {
            const field = document.querySelector('[data-testid="changelist-form-comment"]');
            const { selectionStart, selectionEnd, value, scrollTop, scrollHeight, clientHeight } = field;
            const atEnd = selectionStart === value.length && selectionEnd === value.length;
            return document.activeElement === field && atEnd && scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 1;
          });
          await page.mouse.move(0, 0);
        },
        // With no comment again, as the steps that follow found the Changelist.
        after: async ({ page }) => {
          await testId(page, "changelist-form-cancel").click();
          await testId(page, "changelist-form").waitFor({ state: "hidden" });
          await saveChangelistComment(page, "");
          await testId(page, "changelist-comment").waitFor({ state: "hidden" });
          await page.waitForFunction(() => document.querySelector('[data-testid="commit-message"]')?.value === "");
        },
      },
      {
        shot: "08-changes-ignored-files",
        run: async ({ page }) => {
          await testId(page, "show-ignored-files").click();
          await testId(page, "ignored-files").waitFor();
        },
      },
      {
        // A toggle pressed: the accent icon on accent-wash, and its tooltip says its name and that it is on.
        shot: "08-changes-toggle-pressed-tooltip",
        run: ({ page }) => tooltipAfter(page, "group-by-folder"),
        after: async ({ page }) => {
          await dismissTooltip(page);
          await testId(page, "show-ignored-files").click();
          await testId(page, "ignored-files").waitFor({ state: "hidden" });
          await page.mouse.move(0, 0);
        },
      },
      {
        // A comment of thirty lines at the least size: its first lines, and how many are left out, clear of its element.
        shot: "08-changes-comment-tooltip-least-size",
        run: async ({ page }) => {
          await saveChangelistComment(page, THIRTY_LINES);
          await page.setViewportSize(LEAST_VIEWPORT);
          await hoverTooltip(page, testId(page, "changelist-comment"));
        },
      },
    ],
  },
  {
    // What belongs to the window: the tab of the Project, Clone, Settings and the Operation Log.
    ...ON_ACME_WEB,
    name: "acme-web-window",
    steps: [
      {
        run: async (context) => {
          await acmeWebOpen(context);
          await readChangesAgain(context.page, 5);
          await acmeWebSelected(context, ENV_EXAMPLE);
        },
      },
      {
        // The tab of a Project: its name, its folders under it, and its state at the foot.
        shot: "08-project-tab-tooltip",
        run: ({ page }) => hoverTooltip(page, testId(page, "project-tab-choose").first()),
        after: ({ page }) => leaveTooltip(page),
      },
      {
        shot: "10-clone-form",
        run: async ({ page }) => {
          await chooseToAddProject(page, "toggle-clone");
          await testId(page, "clone-url").fill("https://github.com/acme/acme-web.git");
          await page.waitForFunction(() => !document.querySelector('[data-testid="clone-url-https"]')?.disabled);
        },
        after: async ({ page }) => {
          await testId(page, "clone-url").fill("");
          await testId(page, "cancel-clone").click();
          await testId(page, "clone").waitFor({ state: "hidden" });
        },
      },
      {
        // Forced colors emulated: a setting ticked and disabled, since the one it depends on is off, shows its edge and its check
        // in GrayText, under an empty box (#519).
        shot: "11-settings-disabled-tick",
        forcedColors: true,
        run: async ({ page }) => {
          await toggleSettings(page, true);
          await testId(page, "show-push-dialog-only-for-protected-branches").check();
          await testId(page, "show-push-dialog-for-commit-and-push").uncheck();
          await page.locator(`${byTestId("show-push-dialog-only-for-protected-branches")}:disabled:checked`).waitFor();
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "show-push-dialog-for-commit-and-push").check();
          await testId(page, "show-push-dialog-only-for-protected-branches").uncheck();
          await toggleSettings(page, false);
        },
      },
      { shot: "11-settings", run: ({ page }) => toggleSettings(page, true) },
      {
        shot: "11-settings-least-size",
        run: ({ page }) => page.setViewportSize(LEAST_VIEWPORT),
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // Escape hid the tooltip of the back button of Settings, which the keyboard brought: Settings stay, the focus on the button.
        shot: "11-settings-tooltip-dismissed",
        run: async ({ page }) => {
          await tooltipBefore(page, "git-path");
          await dismissTooltip(page);
          await testId(page, "settings").waitFor();
        },
        // With no tooltip showing, Escape leaves Settings, which the steps that follow open again.
        after: async ({ page }) => {
          await page.keyboard.press("Escape");
          await testId(page, "settings").waitFor({ state: "hidden" });
          await toggleSettings(page, true);
        },
      },
      {
        // The git on the PATH, tested: gikli can use it.
        shot: "11-settings-git-tested",
        run: ({ page }) => testGitPath(page, gitOnPath(), "info"),
      },
      {
        // A path where there is no git, tested: a warning says so.
        shot: "11-settings-git-missing",
        run: ({ page }) => testGitPath(page, "C:\\no-git-here\\git.exe", "warning"),
      },
      {
        // The path typed and not saved stays when the user leaves Settings and comes back, and Settings say it is not saved.
        shot: "11-settings-git-path-unsaved",
        run: async ({ page }) => {
          await page.keyboard.press("Escape");
          await testId(page, "settings").waitFor({ state: "hidden" });
          await toggleSettings(page, true);
          await page.locator(`${byTestId("git-test-result")} .message[data-tone="warning"]`).waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "git-path").fill("");
          await toggleSettings(page, false);
        },
      },
      {
        shot: "12-operation-log",
        run: async ({ page }) => {
          await testId(page, "toggle-operation-log").click();
          await testId(page, "log-entry").first().waitFor();
        },
      },
      {
        // The Operation Log's header at the least size: the capsules and the Project filter, on one line.
        shot: "12-operation-log-least-size",
        run: ({ page }) => page.setViewportSize(LEAST_VIEWPORT),
      },
    ],
  },
  {
    // The branch selector, and why a checkout from it failed.
    ...ON_ACME_WEB,
    name: "acme-web-branch-selector",
    steps: [
      { run: (context) => acmeWebSelected(context, ENV_EXAMPLE) },
      {
        shot: "13-branch-selector",
        run: async ({ page }) => {
          await openBranchSelector(page);
          await testId(page, "branch-group-recent").waitFor();
        },
      },
      {
        shot: "14-branch-selector-menu",
        run: ({ page }) => openContextMenu(page, selectorBranch(page, "recent", "feature/dark-mode"), "branch-menu"),
        after: ({ page }) => closeMenu(page, "branch-menu"),
      },
      {
        shot: "14-branch-selector-options-menu",
        run: async ({ page }) => {
          await testId(page, "branch-selector-options").click();
          await testId(page, "branch-selector-show-tags").waitFor();
        },
        after: async ({ page }) => {
          await page.keyboard.press("Escape");
          await testId(page, "branch-selector-show-tags").waitFor({ state: "hidden" });
        },
      },
      {
        // The arrow keys on a branch inside a directory, with the focus still in the search.
        shot: "15-branch-selector-row-focused",
        run: async ({ page }) => {
          await openBranchSelector(page);
          await focusSelectorRow(page, '[data-testid="branch-group-local"] [data-active][data-name="feature/checkout"]');
          await page.mouse.move(0, 0);
        },
      },
      {
        shot: "15-branch-selector-search",
        run: async ({ page }) => {
          await openBranchSelector(page);
          await testId(page, "branch-selector-search").fill("feat");
          await untilCount(page, '[data-testid="branch-selector-groups"] [data-testid="branch"][data-name="main"]', 0);
        },
      },
      {
        shot: "15-branch-selector-search-row-focused",
        run: async ({ page }) => {
          await focusSelectorRow(page, '[data-active][data-testid="branch"]');
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same with forced colors emulated: the edges of the bands and of the search field, and the row in focus (#544).
        shot: "15-branch-selector-search-row-focused",
        forcedColors: true,
        run: async () => {},
        after: async ({ page }) => {
          await testId(page, "branch-selector-search").fill("");
          await closeBranchSelector(page);
        },
      },
      {
        // A search that finds no branch and no tag: it says which, and how to see them all (#526).
        shot: "15-branch-selector-no-match",
        run: async ({ page }) => {
          await openBranchSelector(page);
          await testId(page, "branch-selector-search").fill("payments");
          await untilEmpty(page, "branch-selector-groups", "No branches or tags match");
        },
        after: async ({ page }) => {
          await testId(page, "branch-selector-search").fill("");
          await closeBranchSelector(page);
        },
      },
      {
        // Opened before the branches are read, which the step keeps from the core: the list says that it reads them.
        shot: "15-branch-selector-reading",
        run: async ({ page }) => {
          await holdCall(page, "branches");
          await testId(page, "status-branch").first().click();
          await page.locator(`${byTestId("branch-selector-groups")} .branch-selector-note`).waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.evaluate(() => window.__screenshotsSendHeld());
          await testId(page, "branch-group-local").waitFor();
          await closeBranchSelector(page);
        },
      },
      {
        // A branch whose name does not fit, found by a search: it ends in an ellipsis, with its tooltip under the pointer.
        shot: "15-branch-selector-long-name",
        run: async ({ page, git, samples }) => {
          await git(samples.acmeWeb, "branch", "--quiet", LONG_REMOTE_BRANCH, "main");
          await openBranchSelector(page);
          await testId(page, "branch-selector-search").fill("remember");
          // The pointer goes on the row once the search is drawn, which moves it.
          await untilCount(page, `${byTestId("branch-selector-groups")} ${byTestId("branch")}`, 1);
          await selectorBranch(page, "local", LONG_REMOTE_BRANCH).hover();
          await page.locator("#tooltip").waitFor({ state: "visible" });
        },
        after: async ({ page, git, samples }) => {
          await testId(page, "branch-selector-search").fill("");
          await closeBranchSelector(page);
          await git(samples.acmeWeb, "branch", "--quiet", "--delete", LONG_REMOTE_BRANCH);
        },
      },
      {
        shot: "15-branch-selector-960",
        run: async ({ page }) => {
          await page.mouse.move(0, 0);
          await page.setViewportSize({ width: 960, height: 640 });
          await openBranchSelector(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The list scrolled: the title of the group stays at its top, with no row showing behind the corners of its band.
        shot: "15-branch-selector-scrolled",
        run: async ({ page }) => {
          await testId(page, "branch-selector-groups").evaluate((groups) => {
            const row = groups.querySelectorAll('[data-testid="branch-group-local"] li')[1];
            groups.scrollTop += row.getBoundingClientRect().top - groups.getBoundingClientRect().top - row.clientHeight / 2;
          });
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => closeBranchSelector(page),
      },
      {
        shot: "15-branch-selector-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await openBranchSelector(page);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await closeBranchSelector(page);
          await page.setViewportSize(VIEWPORT);
        },
      },
      {
        // While an operation runs in the Repository: its branches dimmed, under the line that says what runs.
        shot: "15-branch-selector-operation",
        run: ({ page, samples }) => openBranchSelectorDuringCheckout(page, samples.acmeWeb),
        after: ({ page }) => closeBranchSelectorDuringCheckout(page),
      },
      {
        shot: "15-branch-selector-over-log",
        run: async ({ page }) => {
          await testId(page, "open-log").click();
          await untilLogRead(page);
          await openBranchSelector(page);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await closeBranchSelector(page);
          await showChanges(page);
        },
      },
      {
        // A checkout from the selector that fails, as git's lock is left behind: the selector has closed, and a notice says why.
        shot: "15-branch-selector-checkout-failed",
        run: async ({ page, samples }) => {
          fs.writeFileSync(path.join(samples.acmeWeb, ".git", "index.lock"), "");
          await openBranchSelector(page);
          await selectorBranch(page, "local", "bugfix/header-overflow").click();
          await page.locator(`${byTestId("action-messages")}[data-tone="error"]`).waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // Opened again, the selector goes over the notice, which stays where it is.
        shot: "15-branch-selector-over-notice",
        run: async ({ page }) => {
          await openBranchSelector(page);
          await page.mouse.move(0, 0);
        },
      },
    ],
  },
  {
    // The diff of a change.
    ...ON_ACME_WEB,
    name: "acme-web-diff",
    steps: [
      { run: acmeWebOpen },
      { shot: "20-diff-modified-file", run: ({ page }) => openDiff(page, CART) },
      // The keyboard going through the diff, which opened with the focus in the local side: each editor takes the focus ring.
      { shot: "20-diff-keyboard-head", run: ({ page }) => page.keyboard.press("Shift+Tab") },
      {
        // Back in the local side, where Tab brings the tooltip that names the indent shortcut.
        shot: "20-diff-keyboard-local",
        run: async ({ page }) => {
          await page.keyboard.press("Tab");
          await page.locator("#tooltip").waitFor({ state: "visible" });
        },
      },
      {
        // Out of the editors and into the header: the ring leaves them.
        shot: "20-diff-keyboard-header",
        run: async ({ page }) => {
          await page.keyboard.press("Shift+Tab");
          await page.keyboard.press("Shift+Tab");
          await page.locator("#tooltip").waitFor({ state: "visible" });
        },
      },
      {
        // The pointer resting on a row in place of unchanged lines: its tooltip names the key that brings them back.
        shot: "20-diff-folded-row-tooltip",
        run: async ({ page }) => {
          // Drawn again, without the focus the keyboard left in the header.
          await closeDiff(page);
          await openDiff(page, CART);
          await page.locator('.cm-merge-b [data-testid="diff-collapsed-lines"]').hover();
          await page.locator("#tooltip").waitFor({ state: "visible" });
        },
      },
      {
        // Ctrl+= with the cursor on the line below the folded row: the line stays where it was, and the lines come above it.
        shot: "20-diff-lines-shown-by-key",
        run: async ({ page }) => {
          await page.mouse.move(0, 0);
          await page.locator(".cm-merge-b .cm-content").focus();
          // From the first difference, the first line, down past the row to the line under it.
          for (let press = 0; press < 6; press++) {
            await page.keyboard.press("ArrowDown");
          }
          await page.keyboard.press("Control+=");
          await untilCount(page, byTestId("diff-collapsed-lines"), 0);
        },
        // Drawn again, with its row folded.
        after: async ({ page }) => {
          await closeDiff(page);
          await openDiff(page, CART);
        },
      },
      {
        // Expand Unchanged Lines: every line shows, the button is disabled and the focus is in the local side.
        shot: "20-diff-lines-expanded",
        run: async ({ page }) => {
          await testId(page, "diff-expand-unchanged").click();
          await page.mouse.move(0, 0);
          await untilCount(page, byTestId("diff-collapsed-lines"), 0);
        },
        after: async ({ page }) => {
          await closeDiff(page);
          await openDiff(page, CART);
        },
      },
      {
        shot: "21-diff-with-unsaved-edit",
        run: async ({ page }) => {
          // The second line of the local side, empty in the sample.
          await page.locator(".cm-merge-b .cm-line").nth(1).click();
          await page.keyboard.type("// edited ");
          await page.waitForFunction(() => document.querySelector('[data-testid="diff"]')?.getAttribute("data-edited") === "true");
        },
        // Undone, so that moving to the next file has nothing to save and the sample stays as it was.
        after: async ({ page }) => {
          const diff = testId(page, "diff");
          for (let undo = 0; undo < 20 && (await diff.getAttribute("data-edited")) === "true"; undo++) {
            await page.keyboard.press("Control+Z");
          }
          await page.waitForFunction(() => document.querySelector('[data-testid="diff"]')?.getAttribute("data-edited") !== "true");
        },
      },
      {
        shot: "22-diff-next-file",
        run: async ({ page }) => {
          await testId(page, "diff-next-file").click();
          await page.waitForFunction((title) => document.querySelector('[data-testid="diff-title"]')?.textContent === title, STYLES);
          await page.locator(".cm-merge-b .cm-content").waitFor();
        },
        after: ({ page }) => closeDiff(page),
      },
      { shot: "23-diff-new-file", run: ({ page }) => openDiff(page, PRODUCT), after: ({ page }) => closeDiff(page) },
      { shot: "24-diff-deleted-file", run: ({ page }) => openDiff(page, CONTRIBUTING), after: ({ page }) => closeDiff(page) },
      {
        // A long path: the title keeps to one line, its folders cut from their start.
        shot: "24-diff-long-path-800",
        run: async ({ page, samples }) => {
          const file = path.join(samples.acmeWeb, DEEP_FILE);
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, 'export const selectors = ["card", "transfer"];\n');
          await openDiff(page, DEEP_FILE);
          await page.setViewportSize(LEAST_VIEWPORT);
        },
      },
      {
        // The back arrow reached by the keyboard in that header: its focus ring shows whole, and its tooltip names Esc.
        shot: "24-diff-back-focused-least-size",
        run: ({ page }) => tooltipBefore(page, "diff-previous-difference"),
        // The file removed, so that the sample stays as it was.
        after: async ({ page, samples }) => {
          await page.setViewportSize(VIEWPORT);
          await closeDiff(page);
          fs.rmSync(path.join(samples.acmeWeb, path.dirname(path.dirname(DEEP_FILE))), { recursive: true });
          await changeRow(page, DEEP_FILE).waitFor({ state: "detached" });
          await untilChangesRead(page);
        },
      },
      {
        // The file changed on disk after the diff read it, so the edits cannot be saved: the error, and the way out of them.
        shot: "26-diff-save-failed",
        run: async ({ page, samples }) => {
          await openDiff(page, CART);
          await page.locator(".cm-merge-b .cm-line").nth(1).click();
          await page.keyboard.type("// edited ");
          await page.waitForFunction(() => document.querySelector('[data-testid="diff"]')?.getAttribute("data-edited") === "true");
          const file = path.join(samples.acmeWeb, CART);
          fs.appendFileSync(file, "// changed elsewhere\n");
          await page.keyboard.press("Control+S");
          await testId(page, "diff-discard-edits").waitFor();
        },
      },
      {
        // The question Discard My Edits… asks first.
        shot: "26-discard-edits-question",
        run: async ({ page }) => {
          await testId(page, "diff-discard-edits").click();
          await untilAsked(page, "discardEdits");
        },
      },
    ],
  },
  {
    // The Log: its layout at each width, the selection, and merges collapsed.
    ...ON_ACME_WEB,
    name: "acme-web-log",
    steps: [
      { run: acmeWebOpen },
      {
        // The first read of the log, held: the band, and the words in the middle of the card (#584).
        shot: "98-log-first-read",
        run: async ({ page }) => {
          await holdCall(page, "read_log");
          await testId(page, "open-log").click();
          await untilReadShows(page, "read-words");
          await page.locator(`${byTestId("log-branches-list")} ${byTestId("branch")}`).first().waitFor({ state: "attached" });
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.evaluate(() => window.__screenshotsSendHeld());
          await untilLogRead(page);
        },
      },
      {
        shot: "30-log",
        run: async ({ page }) => {
          await openLog(page);
          await untilCount(page, byTestId("log-row"), 15);
        },
      },
      {
        // The tooltip of Fetch all remotes, in the header of the Log, with no branch picked.
        shot: "30-log-fetch-tooltip",
        run: ({ page }) => tooltipBefore(page, "log-refresh"),
        after: ({ page }) => dismissTooltip(page),
      },
      {
        // The filters of the Log keep to one line, with the buttons of the search at the end of its field.
        shot: "30-log-800",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await page.evaluate(() => document.activeElement?.blur());
        },
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // At 800 px both side panes float over the graph: the details open with the commit clicked, the branches with their button (#561).
        shot: "30-log-800-panes-open",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await selectCommit(page, "Add the header and the cart");
          await showPane(page, "log-branches-pane");
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same with forced colors emulated: a floating pane keeps an edge.
        shot: "30-log-800-panes-open",
        forcedColors: true,
        run: async () => {},
      },
      {
        // At 960 px the details are beside the graph and the branches put away (#561).
        shot: "30-log-960",
        run: async ({ page }) => {
          // Brought over the graph at 800 px, the branches would stay so.
          await showPane(page, "log-branches-pane", false);
          await page.setViewportSize({ width: 960, height: 640 });
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // The branches brought over the graph, under the filters.
        shot: "30-log-960-branches-over",
        run: async ({ page }) => {
          await showPane(page, "log-branches-pane");
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => showPane(page, "log-branches-pane", false),
      },
      {
        // With the details put away, the branches fit beside the graph.
        shot: "30-log-960-details-away",
        run: async ({ page }) => {
          await showPane(page, "log-details-pane", false);
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => showPane(page, "log-details-pane"),
      },
      {
        // The narrowest graph card beside the details, with text in both fields of the filters.
        shot: "30-log-952-filters",
        run: async ({ page }) => {
          await page.setViewportSize({ width: 952, height: 640 });
          await testId(page, "log-search").fill("header");
          await testId(page, "log-go-to").fill("main");
          await testId(page, "select-list").waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "log-go-to").fill("");
          await testId(page, "log-go-to").blur();
          await testId(page, "select-list").waitFor({ state: "detached" });
          await testId(page, "log-search").fill("");
        },
      },
      {
        // From 1180 px both panes are beside the graph.
        shot: "30-log-1200",
        run: async ({ page }) => {
          await page.setViewportSize({ width: 1200, height: 760 });
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // Both put away: the graph takes the view, and each button says so.
        shot: "30-log-1200-panes-away",
        run: async ({ page }) => {
          await showPane(page, "log-branches-pane", false);
          await showPane(page, "log-details-pane", false);
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        shot: "30-log-panes-away",
        run: ({ page }) => page.setViewportSize(VIEWPORT),
        after: async ({ page }) => {
          await showPane(page, "log-branches-pane");
          await showPane(page, "log-details-pane");
          await page.evaluate(() => document.activeElement?.blur());
        },
      },
      { shot: "31-log-merge-commit-selected", run: ({ page }) => selectCommit(page, "Merge branch 'feature/checkout'") },
      {
        // Several commits selected, next to each other and apart: one block, with the lead in it as a plate of its own (#520).
        shot: "32-log-several-selected",
        run: ({ page }) => selectSeveralCommits(page),
      },
      {
        // The same with forced colors emulated: every selected row is filled with Highlight, and the lead has a line inside.
        shot: "32-log-several-selected",
        forcedColors: true,
        run: async () => {},
      },
      {
        // The keyboard's focus in the Log, with a range selected: one ring, on the lead (#520).
        shot: "32-log-lead-focused",
        run: async ({ page }) => {
          await selectCommit(page, "Follow the system's dark mode");
          await page.keyboard.press("ArrowUp");
          await page.keyboard.press("ArrowDown");
          await logRow(page, "Bump the version to 0.3.0").click({ modifiers: ["Shift"] });
          await untilCount(page, `${byTestId("log-row")}.selected`, 4);
          await untilLeadDetailsShown(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The pointer on a commit HEAD reaches, whose hover shows over its tint (#520).
        shot: "32-log-row-hover",
        run: async ({ page }) => {
          await selectCommit(page, "Follow the system's dark mode");
          await logRow(page, "Add the contributing guide").hover();
        },
      },
      { shot: "32-log-commit-selected", run: ({ page }) => selectCommit(page, "Add the header and the cart") },
      {
        shot: "33-log-commit-changes-flat",
        run: async ({ page }) => {
          await testId(page, "log-changes-grouping").click();
          await untilCount(page, '[data-testid="log-changes-content"] .folder-name', 0);
        },
        after: async ({ page }) => {
          await testId(page, "log-changes-grouping").click();
          await page.locator('[data-testid="log-changes-content"] .folder-name').first().waitFor();
        },
      },
      {
        shot: "34-log-commit-menu",
        run: ({ page }) => openContextMenu(page, logRow(page, "Follow the system's dark mode"), "commit-menu"),
        after: ({ page }) => closeMenu(page, "commit-menu"),
      },
      {
        // The same with forced colors emulated: the active item is filled with Highlight, as the selected commit under the menu is.
        shot: "34-log-commit-menu",
        forcedColors: true,
        run: async ({ page }) => {
          await openContextMenu(page, logRow(page, "Follow the system's dark mode"), "commit-menu");
          await page.keyboard.press("ArrowDown");
        },
        after: ({ page }) => closeMenu(page, "commit-menu"),
      },
      {
        // The menu of a commit at the window's least size: whole inside the window, moved up from the pointer (#471).
        shot: "34-log-commit-menu-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          const row = logRow(page, "Follow the system's dark mode");
          await row.scrollIntoViewIfNeeded();
          await openContextMenu(page, row, "commit-menu");
        },
        after: async ({ page }) => {
          await closeMenu(page, "commit-menu");
          await page.setViewportSize(VIEWPORT);
        },
      },
      {
        shot: "35-log-long-edges",
        run: async ({ page }) => {
          await pressToggle(page, "log-long-edges", true);
          await untilLogRead(page);
        },
        after: async ({ page }) => {
          await pressToggle(page, "log-long-edges", false);
          await untilLogRead(page);
        },
      },
      {
        // The menu of a merge commit offers Collapse.
        shot: "98-log-merge-menu",
        run: async ({ page }) => {
          await openContextMenu(page, logRow(page, "Merge branch 'feature/checkout'"), "commit-menu");
          // The right-click selects the merge: its details come after the menu.
          await page.waitForFunction(() =>
            document.querySelector('[data-testid="log-details-message"]')?.textContent?.startsWith("Merge branch 'feature/checkout'"),
          );
        },
        after: ({ page }) => closeMenu(page, "commit-menu"),
      },
      {
        // The same menu while the log is read again, the read held: it goes by the commits still on screen, and offers Collapse (#545).
        shot: "98-log-merge-menu-reading",
        run: async ({ page }) => {
          await holdCall(page, "read_log");
          await testId(page, "log-long-edges").click();
          await page.waitForFunction(() => window.__screenshotsSendHeld !== null);
          await openContextMenu(page, logRow(page, "Merge branch 'feature/checkout'"), "commit-menu");
          await testId(page, "commit-collapse").waitFor();
          await untilReadShows(page);
        },
        after: async ({ page }) => {
          await closeMenu(page, "commit-menu");
          await page.evaluate(() => window.__screenshotsSendHeld());
          await untilLogRead(page);
          await pressToggle(page, "log-long-edges", false);
          await untilLogRead(page);
        },
      },
      {
        // Collapse chosen in the menu of a merge once the log, read again meanwhile, leaves it out: the log says so (#545).
        shot: "98-log-merge-not-shown",
        run: async ({ page }) => {
          await openContextMenu(page, logRow(page, "Merge branch 'feature/checkout'"), "commit-menu");
          // The branch lacks the merge. Picked in the page, as a press of the pointer outside the menu closes it.
          await page.evaluate(() =>
            document.querySelector('[data-testid="log-branches-list"] [data-testid="branch"][data-name="feature/checkout"]').click(),
          );
          await logRow(page, "Merge branch 'feature/checkout'").waitFor({ state: "detached" });
          await untilLogRead(page);
          await testId(page, "commit-collapse").click();
          await page.waitForFunction(() => document.querySelector('[data-testid="log-message"]')?.textContent?.includes("is not among the commits"));
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "log-all-branches").click();
          await untilCount(page, byTestId("log-row"), 15);
          await untilLogRead(page);
        },
      },
      {
        // The log read again, the read held once the branches answered: the commits stay, and a click selects one at once (#583).
        shot: "98-log-reading-again",
        run: async ({ page }) => {
          await page.evaluate(() => {
            const realFetch = window.fetch;
            window.__screenshotsBranchesAnswered = false;
            window.fetch = (input, init) => {
              const answer = realFetch(input, init);
              if (String(input).endsWith("/branches")) {
                void answer.finally(() => (window.__screenshotsBranchesAnswered = true));
              }
              return answer;
            };
          });
          await holdCall(page, "read_log");
          await testId(page, "log-refresh").click();
          await page.waitForFunction(() => window.__screenshotsSendHeld !== null && window.__screenshotsBranchesAnswered);
          await selectCommit(page, "Add the header and the cart");
          await untilReadShows(page);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.evaluate(() => window.__screenshotsSendHeld());
          await untilLogRead(page);
        },
      },
      {
        // Enter on Show long edges, the read held: the button waits and keeps the focus, over the commits still there (#583).
        shot: "98-log-long-edges-waiting",
        run: async ({ page }) => {
          await holdCall(page, "read_log");
          await testId(page, "log-long-edges").focus();
          await page.keyboard.press("Enter");
          await page.waitForFunction(() => window.__screenshotsSendHeld !== null);
          await untilReadShows(page);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.evaluate(() => window.__screenshotsSendHeld());
          await untilLogRead(page);
          await pressToggle(page, "log-long-edges", false);
          await untilLogRead(page);
        },
      },
      {
        // A read that fails: why, over the commits of the read before, which stay (#583).
        shot: "98-log-read-failed",
        run: async ({ page, samples }) => {
          await failCall(page, "read_log", { kind: "logUnreadable", folder: samples.acmeWeb });
          await testId(page, "log-refresh").click();
          await page.locator(`${byTestId("log-message")} .message`).waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // Then a Go to that finds nothing: why it failed, over why the read did, which stays until a read ends well (#583).
        shot: "98-log-two-errors",
        run: async ({ page }) => {
          await goToNothing(page);
          await untilCount(page, `${byTestId("log-message")} > .message`, 2);
        },
        after: ({ page }) => testId(page, "log-go-to").fill(""),
      },
      {
        // Read again after that, the read held: the error of the one that failed stays, and the sign says that it reads (#583).
        shot: "98-log-read-again-after-failure",
        run: async ({ page }) => {
          await holdCall(page, "read_log");
          await testId(page, "log-refresh").click();
          await page.waitForFunction(() => window.__screenshotsSendHeld !== null);
          await untilReadShows(page);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.evaluate(() => window.__screenshotsSendHeld());
          await untilLogRead(page);
        },
      },
      {
        // feature/checkout deleted here and on the remote, its merge collapsed from its menu: the commit it brought in leaves the
        // graph, and the merge's station is a square with a plus.
        shot: "98-log-merge-collapsed",
        run: async ({ page, samples, git }) => {
          await git(samples.acmeWeb, "update-ref", "-d", "refs/heads/feature/checkout");
          await git(samples.acmeWeb, "update-ref", "-d", "refs/remotes/origin/feature/checkout");
          await testId(page, "log-refresh").click();
          await untilLogRead(page);
          await openContextMenu(page, logRow(page, "Merge branch 'feature/checkout'"), "commit-menu");
          await testId(page, "commit-collapse").click();
          await testId(page, "log-collapsed-mark").waitFor();
          await logRow(page, "Validate the shipping address").waitFor({ state: "detached" });
          await selectCommit(page, "Merge branch 'feature/checkout'");
          await untilLogRead(page);
        },
      },
      {
        // Collapse all merges: every merge collapsed, and Collapse all merges, not Expand all merges, the one of the pair pressed.
        shot: "99-log-collapse-all",
        run: async ({ page }) => {
          await testId(page, "log-collapse-all").click();
          await page.waitForFunction(() => document.querySelector('[data-testid="log-collapse-all"]')?.getAttribute("aria-pressed") === "true");
          await untilLogRead(page);
        },
      },
    ],
  },
  {
    // What narrows the Log: the Branches pane, the search and Go to.
    ...ON_ACME_WEB,
    name: "acme-web-log-filters",
    steps: [
      {
        run: async (context) => {
          await acmeWebLog(context);
          await selectCommit(context.page, "Follow the system's dark mode");
        },
      },
      {
        // The local directory feature closed, then main picked, which draws the Branches pane again: it stays closed, and
        // the remote branches stay as they were (#487).
        shot: "36-log-branch-directory-closed",
        run: async ({ page }) => {
          await untilLogRead(page);
          await localDirectoryName(page, "feature").click();
          await chooseInBranchesPane(page, "main");
          await page.locator('[data-testid="log-branches-list"] [data-testid="branch"][data-name="feature/dark-mode"]').waitFor({ state: "hidden" });
          await page.mouse.move(0, 0);
        },
        // Open again, on every branch, for the steps after this one.
        after: async ({ page }) => {
          await localDirectoryName(page, "feature").click();
          await testId(page, "log-all-branches").click();
          await untilLogRead(page);
        },
      },
      {
        shot: "36-log-filtered-by-branch",
        run: async ({ page }) => {
          await chooseInBranchesPane(page, "feature/dark-mode");
          await untilCount(page, byTestId("log-row"), 9);
        },
      },
      {
        // The same with forced colors emulated and the pointer on New Branch: its edge, which the other icon buttons lack (#523).
        shot: "36-log-filtered-by-branch",
        forcedColors: true,
        run: async ({ page }) => {
          await testId(page, "log-new-branch").hover();
          // Its tooltip would cover the pane, and show in one theme alone.
          await page.locator("#tooltip").waitFor({ state: "visible" });
          await dismissTooltip(page);
        },
      },
      {
        // The keyboard on the branch above the one chosen: its tooltip, over the plate of ink, keeps its ground and edge (#520).
        shot: "36-log-tooltip-over-lead",
        run: async ({ page }) => {
          await page.mouse.move(0, 0);
          await page.locator('[data-testid="log-branches-list"] [data-testid="branch"].lead').focus();
          await page.keyboard.press("ArrowUp");
          await page.locator("#tooltip").waitFor({ state: "visible" });
        },
        after: ({ page }) => dismissTooltip(page),
      },
      {
        // Fetch names the local branch picked, and its tooltip says it fetches that branch alone, from its upstream, which it names.
        shot: "36-log-fetch-branch-tooltip",
        run: ({ page }) => tooltipBefore(page, "log-refresh"),
        after: ({ page }) => dismissTooltip(page),
      },
      {
        // A local branch with no upstream picked: its tooltip says there is nothing to fetch for it alone.
        shot: "36-log-fetch-no-upstream-tooltip",
        run: async ({ page }) => {
          await chooseInBranchesPane(page, "bugfix/header-overflow");
          await tooltipBefore(page, "log-refresh");
        },
        after: ({ page }) => dismissTooltip(page),
      },
      {
        // The same branch once it follows main, a local branch: there is nothing to fetch for it alone either.
        shot: "36-log-fetch-local-upstream-tooltip",
        run: async ({ page, samples, git }) => {
          await git(samples.acmeWeb, "branch", "--set-upstream-to=main", "bugfix/header-overflow");
          await testId(page, "log-refresh").click();
          // The branches pane says how far the branch is from main once it has read the new upstream.
          await upstreamMark(page, "bugfix/header-overflow").filter({ hasText: /\d/ }).waitFor();
          await untilLogRead(page);
          // The pointer left on Refresh would show it hovered.
          await page.mouse.move(0, 0);
          await tooltipBefore(page, "log-refresh");
        },
        after: ({ page }) => dismissTooltip(page),
      },
      {
        // The same branch once it follows a branch of origin that is not there: its tooltip says the upstream is gone.
        shot: "36-log-fetch-gone-upstream-tooltip",
        run: async ({ page, samples, git }) => {
          await git(samples.acmeWeb, "config", "branch.bugfix/header-overflow.remote", "origin");
          await git(samples.acmeWeb, "config", "branch.bugfix/header-overflow.merge", "refs/heads/bugfix/header-overflow");
          await testId(page, "log-refresh").click();
          await upstreamMark(page, "bugfix/header-overflow").filter({ hasText: "gone" }).waitFor();
          await untilLogRead(page);
          // The pointer left on Refresh would show it hovered.
          await page.mouse.move(0, 0);
          await tooltipBefore(page, "log-refresh");
        },
        // The branch without an upstream again.
        after: async ({ page, samples, git }) => {
          await dismissTooltip(page);
          await git(samples.acmeWeb, "branch", "--unset-upstream", "bugfix/header-overflow");
          await testId(page, "log-refresh").click();
          await upstreamMark(page, "bugfix/header-overflow").waitFor({ state: "detached" });
          await untilLogRead(page);
        },
      },
      {
        // A remote branch with a long name picked: Fetch ends it in an ellipsis, and its tooltip names it whole and says it fetches it
        // alone, from its remote.
        shot: "36-log-fetch-long-remote-branch",
        run: async ({ page, samples, git }) => {
          await git(samples.acmeWeb, "update-ref", `refs/remotes/origin/${LONG_REMOTE_BRANCH}`, "feature/dark-mode");
          await testId(page, "log-refresh").click();
          await untilLogRead(page);
          await chooseInBranchesPane(page, `origin/${LONG_REMOTE_BRANCH}`);
          await tooltipBefore(page, "log-refresh");
        },
        // Every branch shown again, and the long branch gone from the remote.
        after: async ({ page, samples, git }) => {
          await dismissTooltip(page);
          await testId(page, "log-all-branches").click();
          await untilLogRead(page);
          await git(samples.acmeWeb, "update-ref", "-d", `refs/remotes/origin/${LONG_REMOTE_BRANCH}`);
          await testId(page, "log-refresh").click();
          await untilCount(page, byTestId("log-row"), 15);
          await untilLogRead(page);
        },
      },
      {
        // The Branches pane searched: the first branch found is in focus, with the sign of Enter, and All branches does not show
        // (#548).
        shot: "36-log-branches-search",
        run: async ({ page }) => {
          await testId(page, "log-all-branches").click();
          await untilLogRead(page);
          await searchBranches(page, "fea");
          await page.mouse.move(0, 0);
        },
      },
      {
        // The arrows walk the rows found from the search, which keeps the focus: the row in focus has a ring (#548).
        shot: "36-log-branches-search-walked",
        run: async ({ page }) => {
          await testId(page, "log-branches-search").press("ArrowDown");
        },
      },
      {
        // The same with forced colors emulated: the row in focus keeps an edge (#548).
        shot: "36-log-branches-search-walked",
        forcedColors: true,
        run: async () => {},
      },
      {
        // The same search with the branches not grouped: whole names, their folders told apart, and the toggle off (#548).
        shot: "36-log-branches-search-flat",
        run: async ({ page }) => {
          await pressToggle(page, "log-branches-group", false);
          // The text stays, and the list is drawn again once read as the branches are grouped now.
          await untilCount(page, `${byTestId("log-branches-list")} ${byTestId("branch-directory")}`, 0);
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => pressToggle(page, "log-branches-group", true),
      },
      {
        // A search that finds no branch: the pane says so under it, and the log stays as it was (#548).
        shot: "36-log-branches-no-match",
        run: async ({ page }) => {
          await testId(page, "log-branches-search").fill("payments");
          await page.locator(`${byTestId("log-branches-list")} .empty-state-fact`).waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // A branch picked that the search then leaves out stays picked: the mark beside the title of the log names it (#548).
        shot: "36-log-branches-picked-left-out",
        run: async ({ page }) => {
          await searchBranches(page, "dark-mode");
          await testId(page, "log-branches-search").press("Enter");
          await untilCount(page, byTestId("log-row"), 9);
          await searchBranches(page, "bugfix");
          await untilLogRead(page);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "log-branches-search").press("Escape");
          await testId(page, "log-filter-clear").click();
          await untilCount(page, byTestId("log-row"), 15);
          await untilLogRead(page);
          await page.evaluate(() => document.activeElement?.blur());
        },
      },
      {
        // A branch with a long name picked from a search with the branches not grouped: its row and the mark give up its folders
        // first (#548).
        shot: "36-log-branches-long-name",
        run: async ({ page, samples, git }) => {
          await git(samples.acmeWeb, "update-ref", `refs/remotes/origin/${LONG_REMOTE_BRANCH}`, "feature/dark-mode");
          await testId(page, "log-refresh").click();
          await untilLogRead(page);
          await pressToggle(page, "log-branches-group", false);
          await searchBranches(page, "remember");
          await testId(page, "log-branches-search").press("Enter");
          await testId(page, "log-filter-mark").waitFor();
          await untilLogRead(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same at 960 px, where the Branches pane floats over the graph (#561).
        shot: "36-log-branches-long-name-960",
        run: async ({ page }) => {
          await page.setViewportSize({ width: 960, height: 640 });
          await showPane(page, "log-branches-pane");
          await page.mouse.move(0, 0);
        },
      },
      {
        // The window at its least size.
        shot: "36-log-branches-long-name-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await showPane(page, "log-branches-pane");
          await testId(page, "log-branches-search").scrollIntoViewIfNeeded();
          await searchBranches(page, "remember");
          await page.mouse.move(0, 0);
        },
        // Every branch shown again, grouped, and the long branch gone from the remote.
        after: async ({ page, samples, git }) => {
          await page.setViewportSize(VIEWPORT);
          await testId(page, "log-branches-search").press("Escape");
          await testId(page, "log-filter-clear").click();
          await pressToggle(page, "log-branches-group", true);
          await git(samples.acmeWeb, "update-ref", "-d", `refs/remotes/origin/${LONG_REMOTE_BRANCH}`);
          await testId(page, "log-refresh").click();
          // The rows were there before the read: the card says the branch is gone once it has come, and the next step starts another.
          await testId(page, "log-details").getByText(LONG_REMOTE_BRANCH).first().waitFor({ state: "detached" });
          await untilLogRead(page);
          await page.evaluate(() => document.activeElement?.blur());
        },
      },
      {
        shot: "37-log-text-search",
        run: async ({ page }) => {
          await testId(page, "log-all-branches").click();
          await untilLogRead(page);
          await testId(page, "log-search").fill("search");
          await testId(page, "log-search").press("Enter");
          await untilCount(page, byTestId("log-row"), 3);
          await untilLogRead(page);
        },
        after: async ({ page }) => {
          await testId(page, "log-search").fill("");
          await untilCount(page, byTestId("log-row"), 15);
          await untilLogRead(page);
        },
      },
      {
        // A search over the commits of before, its read held: they turn grey but for the plate of the lead, under the band and
        // the sign (#584).
        shot: "98-log-reading-search",
        run: ({ page }) => searchHeld(page, "search"),
        after: ({ page }) => endSearchHeld(page),
      },
      {
        // The same with forced colors emulated: the sign has an edge, and the band shows in system colors (#584).
        shot: "98-log-reading-search",
        forcedColors: true,
        run: ({ page }) => searchHeld(page, "search"),
        after: ({ page }) => endSearchHeld(page),
      },
      {
        // A search with nothing found so far: the band, and the words in the middle of the card (#584).
        shot: "98-log-no-match-yet",
        run: async ({ page, samples }) => {
          await answerNoMatchYet(page, samples.acmeWeb);
          await testId(page, "log-search").fill("coupon");
          await testId(page, "log-search").press("Enter");
          await page.locator(byTestId("read-words"), { hasText: "No match yet" }).waitFor();
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "log-search").fill("");
          await untilCount(page, byTestId("log-row"), 15);
          await untilLogRead(page);
        },
      },
      {
        // A search with Regex and Match case on, at 800 px: both toggles look pressed at the end of the field.
        shot: "37-log-search-options",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await testId(page, "log-search").fill("[Ss]earch");
          await testId(page, "log-search-regex").click();
          await testId(page, "log-search-match-case").click();
          await testId(page, "log-search").press("Enter");
          await untilCount(page, byTestId("log-row"), 3);
          await untilLogRead(page);
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // The recent searches, listed from their button in the field.
        shot: "37-log-recent-searches",
        run: async ({ page }) => {
          await testId(page, "log-search-history").click();
          await testId(page, "select-list").waitFor();
        },
        after: async ({ page }) => {
          await page.keyboard.press("Escape");
          await testId(page, "select-list").waitFor({ state: "detached" });
          await testId(page, "log-search-regex").click();
          await testId(page, "log-search-match-case").click();
          await testId(page, "log-search").fill("");
          await page.setViewportSize(VIEWPORT);
          await untilCount(page, byTestId("log-row"), 15);
          await untilLogRead(page);
        },
      },
      {
        // A search too long for the sign, at 800 px: it is cut with an ellipsis, and the rest of the words stay whole (#584).
        shot: "98-log-reading-search-long-800",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await searchHeld(page, "remember the shipping address between visits to the checkout and show it in the order summary");
          // At this width the details of the selected commit float over the sign: Escape puts them away.
          await page.keyboard.press("Escape");
          await testId(page, "log-side").waitFor({ state: "hidden" });
        },
        after: async ({ page }) => {
          await endSearchHeld(page);
          await page.setViewportSize(VIEWPORT);
        },
      },
      {
        // A search that finds no commit: the Log says which, and how to see them all, and keeps its three cards (#526).
        shot: "37-log-no-match",
        run: async ({ page }) => {
          await testId(page, "log-search").fill("payments");
          await testId(page, "log-search").press("Enter");
          await untilEmpty(page, "log-message", "No commits match");
        },
      },
      {
        // Then a Go to that finds nothing: why it failed, over what the search found (#583).
        shot: "37-log-no-match-error",
        run: async ({ page }) => {
          await goToNothing(page);
        },
        after: async ({ page }) => {
          await testId(page, "log-go-to").fill("");
        },
      },
      {
        // The same search in a branch picked: the branch may be what leaves the commits out, so it names it (#526).
        shot: "37-log-no-match-in-branch",
        run: async ({ page }) => {
          await page.locator(`${byTestId("log-branches-list")} ${byTestId("branch")}[data-name="feature/checkout"]`).first().click();
          await untilEmpty(page, "log-message", "No commits of feature/checkout match");
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "log-all-branches").click();
          await untilEmpty(page, "log-message", "No commits match");
          await testId(page, "log-search").fill("");
          await untilCount(page, byTestId("log-row"), 15);
          await untilLogRead(page);
        },
      },
      {
        // The list of the suggestions under Go to, with one in focus by the keyboard (#470).
        shot: "38-log-go-to",
        run: async ({ page }) => {
          await testId(page, "log-go-to").click();
          await page.keyboard.type("v0.");
          await testId(page, "select-list").waitFor();
          await page.keyboard.press("ArrowDown");
        },
      },
    ],
  },
  {
    // The refs of a commit in the Log, with long subjects and names.
    ...ON_ACME_WEB,
    name: "acme-web-log-refs",
    steps: [
      {
        run: async (context) => {
          await acmeWebLog(context);
          await searchLogOnce(context.page);
        },
      },
      {
        shot: "39-log-narrow",
        run: async ({ page }) => {
          await page.setViewportSize(NARROW_VIEWPORT);
          await selectCommit(page, "Merge branch 'feature/checkout'");
        },
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // Commits whose subjects are longer than their column (#473): a merge with a local branch, its remote one and a short tag, and
        // over it HEAD's, with branches, remote ones and tags. Each row draws one bullet and the count of the rest, and HEAD's its
        // first tag too (#553).
        shot: "39-log-long-subject",
        run: async ({ page, samples, git }) => {
          await addLongSubjects(samples, git);
          await testId(page, "log-refresh").click();
          await page.locator(".log-label-on-head", { hasText: BRANCH_OF_MANY_REFS }).waitFor();
          await untilHeadShown(page, BRANCH_OF_MANY_REFS);
          await untilLogRead(page);
        },
      },
      { shot: "39-log-long-subject-narrow", run: ({ page }) => page.setViewportSize(NARROW_VIEWPORT) },
      {
        // A window 960 px wide, the details beside the graph, where the column of the bullets and subject is at its narrowest (#553).
        shot: "39-log-long-subject-960",
        run: ({ page }) => page.setViewportSize({ width: 960, height: 640 }),
      },
      {
        // The window at its least width (src-tauri/tauri.conf.json), where the column of the hash is gone.
        shot: "39-log-long-subject-least-width",
        run: ({ page }) => page.setViewportSize({ width: LEAST_VIEWPORT.width, height: VIEWPORT.height }),
      },
      {
        // A commit with a tag selected: its bullet and count on the plate of the lead, and every ref of it in Refs (#553).
        shot: "39-log-tag-selected",
        run: async ({ page }) => {
          await page.setViewportSize(VIEWPORT);
          await selectCommit(page, LONG_SUBJECT);
          await testId(page, "log-details-refs").waitFor();
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same with forced colors emulated: the count has an edge, on a row and on the selected one (#553).
        shot: "39-log-tag-selected",
        forcedColors: true,
        run: async () => {},
      },
      {
        // More refs than show at first, in the order of the row, their names whole, over the branches that contain the commit
        // (#553).
        shot: "39-log-refs-of-head",
        run: async ({ page }) => {
          await selectCommit(page, MANY_REFS_SUBJECT);
          await testId(page, "log-details-show-all-refs").waitFor();
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // The card of the count: the refs left out as bullets, grouped as they are of several kinds (#554).
        shot: "39-log-card-kinds",
        run: ({ page }) => showCard(page, logRow(page, MANY_REFS_SUBJECT).getByTestId("log-ref-count")),
      },
      {
        // The same with forced colors emulated: the card has an edge (#554).
        shot: "39-log-card-kinds",
        forcedColors: true,
        run: async () => {},
        after: ({ page }) => page.mouse.move(0, 0),
      },
      {
        // The card of a bullet: the bullet with its whole name, and what it is (#554).
        shot: "39-log-card-bullet",
        run: ({ page }) => showCard(page, logRow(page, MANY_REFS_SUBJECT).locator(".log-label-on-head")),
        after: ({ page }) => page.mouse.move(0, 0),
      },
      {
        // Refs of one kind: the title names it, and there are no groups (#554).
        shot: "39-log-card-one-kind",
        run: async ({ page, samples, git }) => {
          const commit = (await git(samples.acmeWeb, "rev-parse", "refs/heads/main")).trim();
          await addRefsOnRow(page, samples, git, CARD_BRANCHES, commit, LONG_SUBJECT, 3);
          await showCard(page, logRow(page, LONG_SUBJECT).getByTestId("log-ref-count"));
        },
        after: ({ page }) => page.mouse.move(0, 0),
      },
      {
        // A name longer than the card breaks into lines inside its bullet (#554).
        shot: "39-log-card-long-name",
        run: async ({ page, samples, git }) => {
          const commit = (await git(samples.acmeWeb, "rev-parse", "refs/heads/main")).trim();
          await addRefsOnRow(page, samples, git, [LONG_BRANCH], commit, LONG_SUBJECT, 4);
          await showCard(page, logRow(page, LONG_SUBJECT).getByTestId("log-ref-count"));
        },
        after: ({ page }) => page.mouse.move(0, 0),
      },
      {
        // More refs than the card lists: 12, then how many more there are (#554).
        shot: "39-log-card-many",
        run: async ({ page, samples, git }) => {
          const commit = (await git(samples.acmeWeb, "rev-parse", "v0.3.0^{commit}")).trim();
          await addRefsOnRow(page, samples, git, PACKAGE_TAGS, commit, "Bump the version to 0.3.0", 40);
          await showCard(page, logRow(page, "Bump the version to 0.3.0").getByTestId("log-ref-count"));
        },
        after: ({ page }) => page.mouse.move(0, 0),
      },
      {
        // The window at its least size, which has no room for the 12: the card lists what fits, inside the window (#554).
        shot: "39-log-card-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await showCard(page, logRow(page, "Bump the version to 0.3.0").getByTestId("log-ref-count"));
        },
        after: ({ page }) => page.mouse.move(0, 0),
      },
      {
        // The card of the last row in view goes above it (#554).
        shot: "39-log-card-last-row",
        run: async ({ page, samples, git }) => {
          await page.setViewportSize(VIEWPORT);
          const first = (await git(samples.acmeWeb, "rev-list", "--max-parents=0", "HEAD")).trim();
          const subject = (await git(samples.acmeWeb, "log", "-1", "--format=%s", first)).trim();
          // Read in the whole window, where the row of the first commit shows.
          await addRefsOnRow(page, samples, git, FIRST_COMMIT_TAGS, first, subject, 2);
          await page.setViewportSize({ width: VIEWPORT.width, height: LEAST_VIEWPORT.height });
          // To the end of the list, where the first commit is, once the list has the height of the smaller window.
          await page.waitForFunction(() => {
            const list = document.querySelector('[data-testid="log-list"]');
            list.scrollTop = list.scrollHeight;
            return list.scrollTop > 0;
          });
          await logRow(page, subject).waitFor();
          await untilLogRead(page);
          await showCard(page, logRow(page, subject).getByTestId("log-ref-count"));
        },
        after: async ({ page, samples, git }) => {
          await page.mouse.move(0, 0);
          await page.setViewportSize(VIEWPORT);
          for (const ref of [...CARD_BRANCHES, LONG_BRANCH, ...PACKAGE_TAGS, ...FIRST_COMMIT_TAGS]) {
            await git(samples.acmeWeb, "update-ref", "-d", ref);
          }
          await testId(page, "log-refresh").click();
          await logRow(page, LONG_SUBJECT).getByTestId("log-ref-count").filter({ hasText: "+1" }).waitFor();
          await untilLogRead(page);
        },
      },
      {
        // A commit with tags alone, the higher version first (#553).
        shot: "39-log-tags-alone",
        run: async ({ page }) => {
          await selectCommit(page, "Bump the version to 0.3.0");
          await testId(page, "log-details-refs").waitFor();
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // HEAD detached on the commit of many refs: a bullet of its own in ink, with the tag beside it (#553).
        shot: "39-log-detached-head",
        run: async ({ page, samples, git }) => {
          const hash = (await git(samples.acmeWeb, "rev-parse", "HEAD")).trim();
          await git(samples.acmeWeb, "update-ref", "--no-deref", "HEAD", hash);
          await testId(page, "log-refresh").click();
          await logRow(page, MANY_REFS_SUBJECT).locator(".log-label-head").waitFor();
          await selectCommit(page, MANY_REFS_SUBJECT);
          await untilLeadDetailsShown(page);
          await untilLogRead(page);
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
    ],
  },
  {
    // Creating, renaming and deleting branches, and the notifications of it.
    ...ON_ACME_WEB,
    name: "acme-web-branch-actions",
    steps: [
      {
        run: async (context) => {
          // The change selected shows behind the notifications, over Changes.
          await acmeWebSelected(context, CART);
          await acmeWebLog(context);
          await searchLogOnce(context.page);
          await selectCommit(context.page, "Merge branch 'feature/checkout'");
        },
      },
      {
        shot: "40-new-branch-dialog",
        run: async ({ page }) => {
          await testId(page, "log-new-branch").click();
          await testId(page, "new-branch").waitFor();
          await testId(page, "new-branch-name").fill("feature/wishlist");
        },
        after: async ({ page }) => {
          await testId(page, "new-branch-cancel").click();
          await testId(page, "new-branch").waitFor({ state: "hidden" });
        },
      },
      {
        // The prefixes a new branch's name suggests, listed inside the dialog, which does not cut them off (#470).
        shot: "40-new-branch-suggestions",
        run: async ({ page }) => {
          await testId(page, "log-new-branch").click();
          await testId(page, "new-branch").waitFor();
          await testId(page, "new-branch-name").press("ArrowDown");
          await testId(page, "select-list").waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "new-branch-cancel").click();
          await testId(page, "new-branch").waitFor({ state: "hidden" });
        },
      },
      {
        shot: "41-rename-branch-dialog",
        run: async ({ page }) => {
          await chooseInBranchesPane(page, "bugfix/header-overflow");
          await testId(page, "log-rename-branch").click();
          await testId(page, "rename-branch").waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "rename-branch-cancel").click();
          await testId(page, "rename-branch").waitFor({ state: "hidden" });
        },
      },
      {
        shot: "42-delete-branches-dialog",
        run: async ({ page }) => {
          await testId(page, "log-delete-branches").click();
          await page.locator('[data-testid="delete-branches-branch"][data-name="bugfix/header-overflow"]').waitFor();
        },
      },
      {
        shot: "43-branch-deleted-notification",
        run: async ({ page }) => {
          await testId(page, "delete-branches-delete").click();
          await testId(page, "delete-branches").waitFor({ state: "hidden" });
          await page.locator('[data-testid="notification"][data-kind="branchesDeleted"]').waitFor();
          await untilLogRead(page);
        },
      },
      {
        // An action of a notification that fails says why in a notice of its own: here Restore, once another branch took the name back.
        shot: "43-branch-restore-failed",
        run: async ({ page, samples, git }) => {
          await git(samples.acmeWeb, "branch", "bugfix/header-overflow");
          await page.locator('[data-testid="notification"][data-kind="branchesDeleted"] [data-testid="notification-action"][data-action="restoreBranches"]').click();
          await page.locator(`${byTestId("action-messages")}[data-tone="error"]`).waitFor();
          await untilLogRead(page);
        },
        // The name is free again for the Restore of the step after the next, which takes the error away.
        after: async ({ samples, git }) => {
          await git(samples.acmeWeb, "branch", "--delete", "--force", "bugfix/header-overflow");
        },
      },
      {
        shot: "44-unmerged-commits-dialog",
        run: async ({ page }) => {
          await page.locator('[data-testid="notification"][data-kind="branchesDeleted"] [data-testid="notification-action"][data-action="showUnmergedCommits"]').click();
          await testId(page, "unmerged-commit").first().waitFor();
        },
        // The branch comes back, as the samples have it.
        after: async ({ page }) => {
          await testId(page, "unmerged-commits-close").click();
          await testId(page, "unmerged-commits").waitFor({ state: "hidden" });
          const deleted = page.locator('[data-testid="notification"][data-kind="branchesDeleted"]');
          await deleted.locator('[data-testid="notification-action"][data-action="restoreBranches"]').click();
          await deleted.waitFor({ state: "hidden" });
          await page.locator('[data-testid="log-branches-list"] [data-testid="branch"][data-name="bugfix/header-overflow"]').waitFor();
          await untilLogRead(page);
        },
      },
      {
        // Several unmerged branches deleted at once offer their commits in one action, and the cards stay where they are (#529).
        shot: "43-branches-deleted-together",
        run: async ({ page, samples, git }) => {
          await deleteBranchesOn(page, git, samples.acmeWeb, "bugfix/header-overflow", ["feature/login-form", "spike/endpoints", "fix/session-timeout"]);
          await page.locator('[data-testid="notification"][data-kind="branchesDeleted"]').waitFor();
          await untilLogRead(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // At 960 px, in Changes: clear of the commit panel (#529).
        shot: "43-branches-deleted-together-narrow",
        run: async ({ page }) => {
          await showChanges(page);
          await page.setViewportSize({ width: 960, height: 640 });
        },
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // The commits of each branch, under its name (#529).
        shot: "44-unmerged-commits-several-dialog",
        run: async ({ page }) => {
          await page.locator('[data-testid="notification-action"][data-action="showUnmergedCommits"]').click();
          await testId(page, "unmerged-commit").first().waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "unmerged-commits-close").click();
          await testId(page, "unmerged-commits").waitFor({ state: "hidden" });
        },
      },
      {
        // News folded into the count in the foot, after what HEAD is on (#529).
        shot: "43-notifications-folded",
        run: async ({ page, samples, git }) => {
          await deleteBranchesOn(page, git, samples.acmeWeb, "bugfix/header-overflow", ["spike/search"]);
          await untilCount(page, byTestId("notification"), 2);
          await foldNews(page, "2 notifications");
          await untilChangesRead(page);
        },
      },
      {
        // The list the count opens, in the place of the notices (#529).
        shot: "43-notifications-list",
        run: async ({ page }) => {
          await testId(page, "notifications-count").click();
          await testId(page, "folded-notifications").waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same with forced colors emulated: the list has an edge (#529).
        shot: "43-notifications-list",
        forcedColors: true,
        run: async () => {},
      },
      {
        // At the window's least size the list scrolls, under a strip of the view (#529).
        shot: "43-notifications-list-least-size",
        run: ({ page }) => page.setViewportSize(LEAST_VIEWPORT),
      },
      {
        // Restore that failed, taken from that list: why comes over it, and into view (#529).
        shot: "43-notifications-list-restore-failed",
        run: async ({ page, samples, git }) => {
          await git(samples.acmeWeb, "branch", "spike/search", "bugfix/header-overflow");
          await page.locator(`${byTestId("folded-notifications")} [data-action="restoreBranches"]`).last().click();
          await page.locator(`${byTestId("action-messages")}[data-tone="error"]`).waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page, samples, git }) => {
          await git(samples.acmeWeb, "branch", "--delete", "--force", "spike/search");
          await page.locator(`${byTestId("action-messages")} ${byTestId("dismiss-notification")}`).click();
          await page.keyboard.press("Escape");
          await testId(page, "folded-notifications").waitFor({ state: "hidden" });
        },
      },
      {
        // The count beside a running operation at that size: Cancel stays in the window (#529).
        shot: "43-notifications-folded-operation-least-size",
        run: async ({ page, samples }) => {
          await startMadeUpOperation(page, { id: PROGRESS_OPERATIONS.folded, root: samples.acmeWeb, percent: 34 });
          await untilShown(page, 1);
        },
      },
    ],
  },
  {
    // The history of a file.
    ...ON_ACME_WEB,
    name: "acme-web-file-history",
    steps: [
      { run: acmeWebLog },
      {
        // The first read of a file history, held: the band at the top of the card, and the words in its middle (#584).
        shot: "98-file-history-first-read",
        run: async ({ page }) => {
          await selectCommit(page, "Show the search box under the header");
          await holdCall(page, "file_history");
          await page.locator('[data-testid="log-changes-content"] .change[data-path="src/main.ts"] [data-testid="show-file-history"]').click();
          await untilReadShows(page, "read-words");
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.evaluate(() => window.__screenshotsSendHeld());
          await untilCount(page, byTestId("file-history-row"), 2);
          await testId(page, "file-history-close").click();
          await testId(page, "file-history").waitFor({ state: "hidden" });
        },
      },
      {
        shot: "45-file-history",
        run: async ({ page }) => {
          await selectCommit(page, "Show the search box under the header");
          await page.locator('[data-testid="log-changes-content"] .change[data-path="src/main.ts"] [data-testid="show-file-history"]').click();
          await untilCount(page, byTestId("file-history-row"), 2);
          await testId(page, "file-history-row").first().click();
          await page.locator('[data-testid="file-history-preview"] .cm-mergeView').waitFor();
        },
      },
      {
        // Refresh, its read held: the revisions keep their colours, under the band and the sign (#584).
        shot: "98-file-history-reading",
        run: async ({ page }) => {
          await holdCall(page, "file_history");
          await testId(page, "file-history-refresh").click();
          await untilReadShows(page);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.evaluate(() => window.__screenshotsSendHeld());
          await untilHistoryRead(page);
        },
      },
      {
        // Another branch, its read held: the revisions of before turn grey but for the plate of the lead (#584).
        shot: "98-file-history-reading-branch",
        run: async ({ page }) => {
          await holdCall(page, "file_history");
          await chooseHistoryBranch(page, "origin/feature/checkout");
          await untilReadShows(page);
        },
        after: async ({ page }) => {
          await page.evaluate(() => window.__screenshotsSendHeld());
          await untilHistoryRead(page);
          await chooseHistoryBranch(page, "Current branch");
          await untilHistoryRead(page);
          // The other branch left its only revision selected.
          await testId(page, "file-history-row").first().click();
          await page.locator('[data-testid="file-history-preview"] .cm-mergeView').waitFor();
        },
      },
      {
        // The question Get… asks first.
        shot: "45-get-version-question",
        run: async ({ page }) => {
          await testId(page, "file-history-get").click();
          await untilAsked(page, "getVersion");
        },
        after: ({ page }) => cancelQuestion(page),
      },
      {
        shot: "46-file-history-first-revision",
        run: async ({ page }) => {
          await testId(page, "file-history-row").nth(1).click();
          await page.waitForFunction(() => document.querySelectorAll('[data-testid="file-history-affected-file"]').length === 3);
        },
      },
      {
        // A branch whose name is longer than the Branch select gets: capped, it ends in an ellipsis.
        shot: "46-file-history-long-branch",
        run: async ({ page, samples, git }) => {
          await git(samples.acmeWeb, "branch", "--quiet", LONG_LOCAL_BRANCH, "main");
          await testId(page, "file-history-refresh").click();
          await chooseHistoryBranch(page, LONG_LOCAL_BRANCH);
          await untilHistoryRead(page);
        },
        after: async ({ page, samples, git }) => {
          await chooseHistoryBranch(page, "Current branch");
          await untilHistoryRead(page);
          await git(samples.acmeWeb, "branch", "--quiet", "--delete", "--force", LONG_LOCAL_BRANCH);
        },
      },
      {
        // The history of a file with a longer path: the title keeps to one line, and the controls lose their visible labels.
        shot: "46-file-history-long-path-800",
        run: async ({ page }) => {
          await testId(page, "file-history-close").click();
          await testId(page, "file-history").waitFor({ state: "hidden" });
          await selectCommit(page, "Add the header and the cart");
          await page.locator('[data-testid="log-changes-content"] .change[data-path="src/components/cart.ts"] [data-testid="show-file-history"]').click();
          await testId(page, "file-history-row").first().waitFor();
          await page.locator('[data-testid="file-history-preview"] .cm-mergeView').waitFor();
          await testId(page, "file-history-affected-file").first().waitFor();
          await page.setViewportSize(LEAST_VIEWPORT);
        },
      },
      {
        // Under 1280 px the revisions are above the selected one.
        shot: "47-file-history-1200",
        run: async ({ page }) => {
          await page.setViewportSize({ width: 1200, height: 760 });
          await testId(page, "file-history-row").first().click();
          await page.locator('[data-testid="file-history-preview"] .cm-mergeView').waitFor();
        },
      },
      {
        // At 800 px the files of the commit are still beside the diff.
        shot: "47-file-history-narrow",
        run: ({ page }) => page.setViewportSize(LEAST_VIEWPORT),
      },
    ],
  },
  {
    // Stashing, and the Stashes.
    ...ON_ACME_WEB,
    name: "acme-web-stashes",
    steps: [
      { run: acmeWebOpen },
      {
        shot: "50-stash-dialog",
        run: async ({ page }) => {
          await untilChangesRead(page);
          await changeRow(page, CONTRIBUTING).click();
          await testId(page, "open-stash").first().click();
          await testId(page, "stash-dialog").waitFor();
          await testId(page, "stash-dialog-message").fill("Cart heading and new brand colour");
        },
        after: async ({ page }) => {
          await testId(page, "stash-dialog-cancel").click();
          await testId(page, "stash-dialog").waitFor({ state: "hidden" });
        },
      },
      {
        shot: "51-stashes",
        run: async ({ page }) => {
          await testId(page, "open-stashes").click();
          await testId(page, "stashes-row").first().click();
          await page.locator(`[data-testid="stashes-file"][data-path="${STYLES}"]`).click();
          await page.locator('[data-testid="stashes-preview"] .cm-mergeView').waitFor();
        },
      },
      {
        // The stashes beside the diff at 800 px, 250 px wide (#561).
        shot: "51-stashes-800",
        run: ({ page }) => page.setViewportSize(LEAST_VIEWPORT),
      },
      {
        // Put away: the diff takes the view, and the button says so.
        shot: "51-stashes-800-pane-away",
        run: async ({ page }) => {
          await showPane(page, "stashes-pane", false);
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      { shot: "51-stashes-960-pane-away", run: ({ page }) => page.setViewportSize({ width: 960, height: 640 }) },
      {
        shot: "51-stashes-960",
        run: async ({ page }) => {
          await showPane(page, "stashes-pane");
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      { shot: "51-stashes-1200", run: ({ page }) => page.setViewportSize({ width: 1200, height: 760 }) },
      {
        shot: "51-stashes-1200-pane-away",
        run: async ({ page }) => {
          await showPane(page, "stashes-pane", false);
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        shot: "51-stashes-pane-away",
        run: ({ page }) => page.setViewportSize(VIEWPORT),
        after: async ({ page }) => {
          await showPane(page, "stashes-pane");
          await page.evaluate(() => document.activeElement?.blur());
        },
      },
      {
        shot: "15-branch-selector-over-stashes",
        run: async ({ page }) => {
          await openBranchSelector(page);
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => closeBranchSelector(page),
      },
      {
        // The question Drop asks first, about the stash selected.
        shot: "51-drop-stash-question",
        run: async ({ page }) => {
          await testId(page, "stashes-drop").click();
          await untilAsked(page, "dropStash");
        },
        after: ({ page }) => cancelQuestion(page),
      },
      {
        // The question Clear… asks first lists every stash that goes: here two.
        shot: "51-clear-stashes-question",
        run: async ({ page, samples }) => {
          stashOnceMore(samples.acmeWeb, samples.gitconfig);
          await testId(page, "stashes-refresh").click();
          await untilCount(page, byTestId("stashes-row"), 2);
          await testId(page, "stashes-file").first().waitFor();
          // The diff of the file, drawn behind the question.
          await page.locator('[data-testid="stashes-preview"] .cm-mergeView').waitFor();
          await testId(page, "stashes-clear").click();
          await untilAsked(page, "clearStashes");
        },
        after: async ({ page, samples, git }) => {
          await cancelQuestion(page);
          await git(samples.acmeWeb, "stash", "drop", "--quiet", "stash@{0}");
          await testId(page, "stashes-refresh").click();
          await untilCount(page, byTestId("stashes-row"), 1);
          await testId(page, "stashes-row").first().click();
          await page.locator(`[data-testid="stashes-file"][data-path="${STYLES}"]`).click();
          await page.locator('[data-testid="stashes-preview"] .cm-mergeView').waitFor();
        },
      },
      {
        // In a window 860 px wide the stashes stay beside the diff (#561).
        shot: "51-stashes-narrow",
        run: async ({ page }) => {
          wideViewport = page.viewportSize();
          await page.setViewportSize({ width: 860, height: wideViewport.height });
        },
        after: async ({ page }) => {
          await page.setViewportSize(wideViewport);
        },
      },
      {
        // The Stashes' header at the least size: its four capsules and Compare with, on one line.
        shot: "51-stashes-least-size",
        run: ({ page }) => page.setViewportSize(LEAST_VIEWPORT),
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // A file of the stash whose diff cannot be read, as its object is gone from the Repository: why, in place of the diff (#530).
        shot: "51-stashes-diff-failed",
        run: async ({ page, samples, git }) => {
          const blob = (await git(samples.acmeWeb, "rev-parse", `stash@{0}:${STYLES}`)).trim();
          stashedBlob = path.join(samples.acmeWeb, ".git", "objects", blob.slice(0, 2), blob.slice(2));
          await page.locator(`[data-testid="stashes-file"][data-path="docs/NOTES.md"]`).click();
          await page.locator('[data-testid="stashes-preview"] .cm-mergeView').waitFor();
          fs.renameSync(stashedBlob, `${stashedBlob}.away`);
          await page.locator(`[data-testid="stashes-file"][data-path="${STYLES}"]`).click();
          await page.locator('[data-testid="stashes-preview"] .message').waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          fs.renameSync(`${stashedBlob}.away`, stashedBlob);
          await page.locator(`[data-testid="stashes-file"][data-path="docs/NOTES.md"]`).click();
          await page.locator('[data-testid="stashes-preview"] .cm-mergeView').waitFor();
          await page.locator(`[data-testid="stashes-file"][data-path="${STYLES}"]`).click();
          await page.locator('[data-testid="stashes-preview-title"]', { hasText: STYLES }).waitFor();
          await page.locator('[data-testid="stashes-preview"] .cm-mergeView').waitFor();
        },
      },
      {
        shot: "52-unstash-dialog",
        run: async ({ page }) => {
          await testId(page, "stashes-unstash").click();
          await testId(page, "unstash-dialog").waitFor();
          // The warning about the uncommitted changes of acme-web comes once the dialog has read them.
          await testId(page, "unstash-dialog-warning").waitFor();
        },
      },
    ],
  },
  {
    // Pull, Push, and the dialogs of a checkout that local changes or commits stand in the way of.
    ...ON_ACME_WEB,
    name: "acme-web-pull-push-checkout",
    steps: [
      { run: (context) => acmeWebSelected(context, CONTRIBUTING) },
      {
        shot: "53-pull-dialog",
        run: async ({ page }) => {
          await testId(page, "open-pull").first().click();
          await testId(page, "pull-dialog").waitFor();
          await page.waitForFunction(() => !document.querySelector('[data-testid="pull-start"]')?.disabled);
        },
        after: async ({ page }) => {
          await testId(page, "pull-cancel").click();
          await testId(page, "pull-dialog").waitFor({ state: "hidden" });
        },
      },
      {
        // An option of Pull hovered: its tooltip goes under all the options, and hides none.
        shot: "53-pull-option-tooltip",
        run: async ({ page }) => {
          await testId(page, "open-pull").first().click();
          await testId(page, "pull-dialog").waitFor();
          await page.waitForFunction(() => !document.querySelector('[data-testid="pull-start"]')?.disabled);
          await hoverTooltip(page, testId(page, "pull-options").locator(".pull-option").first());
        },
        after: async ({ page }) => {
          await leaveTooltip(page);
          await testId(page, "pull-cancel").click();
          await testId(page, "pull-dialog").waitFor({ state: "hidden" });
        },
      },
      {
        // The branches of the remote, all of them, as the chevron of Pull's Branch opens them (#470).
        shot: "53-pull-suggestions",
        run: async ({ page }) => {
          await testId(page, "open-pull").first().click();
          await testId(page, "pull-dialog").waitFor();
          await page.waitForFunction(() => !document.querySelector('[data-testid="pull-start"]')?.disabled);
          await page.locator(`${byTestId("pull-branch")} + ${byTestId("field-chevron")}`).click();
          await testId(page, "select-list").waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "pull-cancel").click();
          await testId(page, "pull-dialog").waitFor({ state: "hidden" });
        },
      },
      {
        shot: "54-push-dialog",
        run: async ({ page }) => {
          await testId(page, "open-push").first().click();
          await untilCount(page, byTestId("push-commit"), 2);
          await testId(page, "push-file").first().waitFor();
          await untilPushDiffDrawn(page);
        },
      },
      {
        shot: "55-rejected-push-dialog",
        run: async ({ page }) => {
          await testId(page, "push-start").click();
          await testId(page, "rejected-push-dialog").waitFor();
        },
      },
      {
        // The same merge, cancelled while the hook holds it, after the file the merge brought in was edited: git would not undo it, so
        // the incoming changes stay staged and the failure under the dialog says so (#447).
        shot: "56-rejected-push-merge-not-undone",
        run: async ({ page, samples, git }) => {
          const hold = path.join(samples.sandbox, HOLD_MERGE);
          const refusal = path.join(samples.sandbox, REFUSE_MERGE);
          await git(samples.acmeWeb, "reset", "--quiet");
          installHoldingPreMergeCommit(samples.acmeWeb, samples.gitconfig, hold, refusal);
          fs.writeFileSync(hold, "");
          await testId(page, "rejected-push-merge").click();
          await untilExists(page, heldMarker(hold));
          await changeRow(page, "docs/DEPLOY.md").waitFor();
          fs.appendFileSync(path.join(samples.acmeWeb, "docs", "DEPLOY.md"), "Run the smoke test first.\n");
          await page.locator('[data-testid="operation"] [data-testid="cancel-operation"]').click();
          await page
            .locator('[data-testid="rejected-push-message"] [data-testid="failure-explanation"][data-message="mergeNotUndone"]')
            .waitFor();
        },
        after: async ({ samples, git }) => {
          // The file the merge brought in goes, and acme-web is as the next scene finds it, with the dialog still open.
          const hold = path.join(samples.sandbox, HOLD_MERGE);
          fs.rmSync(hold, { force: true });
          fs.rmSync(heldMarker(hold), { force: true });
          await git(samples.acmeWeb, "rm", "--quiet", "--force", "--", "docs/DEPLOY.md");
        },
      },
      {
        // Merge, held by a pre-merge-commit hook: the dialog stays, its actions and Cancel disabled, over the Cancel of the pull.
        shot: "56-rejected-push-dialog-merging",
        run: async ({ page, samples, git }) => {
          const hold = path.join(samples.sandbox, HOLD_MERGE);
          const refusal = path.join(samples.sandbox, REFUSE_MERGE);
          // git merges only onto an index that matches HEAD, so what is staged in acme-web waits in the working tree.
          await git(samples.acmeWeb, "reset", "--quiet");
          installHoldingPreMergeCommit(samples.acmeWeb, samples.gitconfig, hold, refusal);
          fs.writeFileSync(hold, "");
          fs.writeFileSync(refusal, "");
          await testId(page, "rejected-push-merge").click();
          await untilExists(page, heldMarker(hold));
          // The changes behind the dialog are read once the merge brought its file in, so that they show the same each time.
          await changeRow(page, "docs/DEPLOY.md").waitFor();
        },
        after: async ({ page, samples, git }) => {
          // The hook refuses once it goes on, so nothing is merged or pushed, and acme-web goes back to what it was.
          fs.rmSync(path.join(samples.sandbox, HOLD_MERGE));
          await page.locator('[data-testid="rejected-push-message"] .message').waitFor();
          await testId(page, "rejected-push-cancel").click();
          await testId(page, "rejected-push-dialog").waitFor({ state: "hidden" });
          await closePushDialog(page);
          await git(samples.acmeWeb, "merge", "--abort");
          await git(samples.acmeWeb, "config", "--unset", "core.hooksPath");
          await git(samples.acmeWeb, "rm", "--quiet", "--cached", "--", CONTRIBUTING);
          await git(samples.acmeWeb, "add", "--", GITIGNORE);
          await untilChangesRead(page);
        },
      },
      {
        shot: "60-blocked-checkout-dialog",
        run: async ({ page }) => {
          await openBranchSelector(page);
          await selectorBranch(page, "local", "feature/dark-mode").click();
          await testId(page, "blocked-checkout-dialog").waitFor();
        },
      },
      {
        // The same with forced colors emulated: each button has an edge, and the filled one a fill in Highlight (#523).
        shot: "60-blocked-checkout-dialog",
        forcedColors: true,
        run: async () => {},
      },
      {
        // The question Discard and Check Out… asks first, over the dialog it is in.
        shot: "60-discard-and-check-out-question",
        run: async ({ page }) => {
          await testId(page, "blocked-checkout-discard").click();
          await untilAsked(page, "discardAndCheckOut");
        },
        after: async ({ page }) => {
          await cancelQuestion(page);
          await testId(page, "blocked-checkout-cancel").click();
          await testId(page, "blocked-checkout-dialog").waitFor({ state: "hidden" });
          await closeBranchSelector(page);
        },
      },
      {
        shot: "61-local-commits-dialog",
        run: async ({ page }) => {
          await openBranchSelector(page);
          await selectorBranch(page, "remote", "origin/main").click();
          await testId(page, "local-commits-dialog").waitFor();
        },
      },
    ],
  },
  {
    // The commit panel, staging mode and Changelists.
    ...ON_ACME_WEB,
    name: "acme-web-commit",
    steps: [
      {
        run: async (context) => {
          await acmeWebSelected(context, CONTRIBUTING);
          // The pointer rests on a row.
          await changeRow(context.page, ENV_EXAMPLE).hover();
        },
      },
      {
        shot: "62-commit-panel-message",
        run: async ({ page }) => {
          await testId(page, "commit-message").fill(
            "Show the item count in the cart heading\n\nThe heading reads Cart (n), so the user sees at a glance how many items it holds.",
          );
        },
      },
      {
        shot: "62-commit-panel-shortcut",
        // By the keyboard, as switching the theme between the two screenshots takes the hover, and the tooltip with it, away.
        run: async ({ page }) => {
          await testId(page, "commit-message").focus();
          await page.keyboard.press("Tab");
          await page.locator("#tooltip").waitFor({ state: "visible" });
        },
        after: ({ page }) => testId(page, "commit-message").focus(),
      },
      {
        shot: "63-commit-panel-amend",
        run: ({ page }) => testId(page, "commit-amend").check(),
        after: async ({ page }) => {
          await testId(page, "commit-amend").uncheck();
          await testId(page, "commit-message").fill("");
        },
      },
      {
        // At 960 px the commit panel takes its narrower width.
        shot: "69-changes-narrow",
        run: async ({ page }) => {
          shownSize = page.viewportSize();
          await page.setViewportSize({ width: 960, height: 640 });
        },
      },
      {
        // The window at its least size: the commit panel beside the changes, with Commit in sight.
        shot: "69-changes-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await testId(page, "commit-panel").scrollIntoViewIfNeeded();
        },
        after: async ({ page }) => {
          await page.setViewportSize(shownSize);
          await page.locator(".window-body").evaluate((body) => body.scrollTo(0, 0));
        },
      },
      {
        // The previous messages open at the least size: the list stays inside the window, and scrolls (#469).
        shot: "69-select-list-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await testId(page, "commit-previous-messages").scrollIntoViewIfNeeded();
          await openSelectList(page, "commit-previous-messages");
        },
        after: async ({ page }) => {
          await closeSelectList(page);
          await page.setViewportSize(shownSize);
          await page.locator(".window-body").evaluate((body) => body.scrollTo(0, 0));
        },
      },
      {
        // The first item of the Navigation bar at the least size, reached by the keyboard: its focus ring and tooltip show whole.
        shot: "69-navigation-first-item-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await testId(page, "nav-changes").focus();
          // Away and back, so that the keyboard is what moved the focus there: Home on the item that already has it does nothing.
          await page.keyboard.press("End");
          await page.keyboard.press("Home");
          await page.locator("#tooltip", { hasText: "Changes" }).waitFor({ state: "visible" });
        },
      },
      {
        // The last one, in the foot capsule.
        shot: "69-navigation-last-item-least-size",
        run: async ({ page }) => {
          await page.keyboard.press("End");
          await page.locator("#tooltip", { hasText: "Settings" }).waitFor({ state: "visible" });
        },
        after: async ({ page }) => {
          await page.evaluate(() => document.activeElement.blur());
          await page.setViewportSize(shownSize);
        },
      },
      {
        shot: "64-staging-mode",
        run: async ({ page }) => {
          await toggleSettings(page, true);
          await testId(page, "staging-mode").check();
          await toggleSettings(page, false);
          await testId(page, "staged-changes").waitFor();
          await untilChangesRead(page);
        },
      },
      {
        shot: "65-staging-mode-staged-menu",
        run: ({ page }) => openContextMenu(page, changeRow(page, CONTRIBUTING, '[data-testid="staged-changes"]'), "change-menu"),
        after: ({ page }) => closeMenu(page, "change-menu"),
      },
      {
        shot: "66-staging-mode-unstaged-menu",
        run: ({ page }) => openContextMenu(page, changeRow(page, CART, '[data-testid="unstaged-changes"]'), "change-menu"),
        after: async ({ page }) => {
          await closeMenu(page, "change-menu");
          await toggleSettings(page, true);
          await testId(page, "staging-mode").uncheck();
          await toggleSettings(page, false);
          await testId(page, "changelist").first().waitFor();
          await untilChangesRead(page);
        },
      },
      {
        shot: "67-two-changelists",
        run: ({ page }) => moveCartToItsChangelist(page),
      },
      {
        // The target of Move to Changelist open by the keyboard, inside the dialog, which does not cut it off: the Changelist
        // chosen has the check, and the option in focus the ring (#469).
        shot: "67-move-to-changelist-list",
        run: async ({ page }) => {
          await openContextMenu(page, changeRow(page, CONTRIBUTING), "change-menu");
          await testId(page, "move-to-another-changelist").click();
          await testId(page, "move-form").waitFor();
          await testId(page, "move-form-target").press("ArrowDown");
          await testId(page, "select-list").waitFor();
        },
        after: async ({ page }) => {
          await closeSelectList(page);
          await testId(page, "move-form-cancel").click();
          await testId(page, "move-form").waitFor({ state: "hidden" });
        },
      },
      {
        // The same with forced colors emulated (#469).
        shot: "67-move-to-changelist-list",
        forcedColors: true,
        run: async ({ page }) => {
          await openContextMenu(page, changeRow(page, CONTRIBUTING), "change-menu");
          await testId(page, "move-to-another-changelist").click();
          await testId(page, "move-form").waitFor();
          await testId(page, "move-form-target").press("ArrowDown");
          await testId(page, "select-list").waitFor();
        },
        after: async ({ page }) => {
          await closeSelectList(page);
          await testId(page, "move-form-cancel").click();
          await testId(page, "move-form").waitFor({ state: "hidden" });
        },
      },
      {
        // Delete on a Changelist that has a comment asks first: what is lost, where its changes go, and a plain primary (#564).
        shot: "67-delete-changelist-question",
        run: ({ page }) => askToDeleteCommented(page),
        after: ({ page }) => keepCommented(page),
      },
      {
        // The comment changed while the question was open, as from another gikli on the Repository: it shows again with what the
        // Changelist is now, and says that it changed (#564).
        shot: "67-delete-changelist-question-changed",
        run: async ({ page, samples }) => {
          await askToDeleteCommented(page);
          const id = await page.locator(CART_HEADING).getAttribute("data-id");
          await page.evaluate(
            ([root, id, comment]) => window.__TAURI_INTERNALS__.invoke("set_changelist_comment", { repository: { root }, id, comment }),
            [samples.acmeWeb, id, "Show the item count once the cart has loaded."],
          );
          await testId(page, "question-confirm").click();
          await page.locator(byTestId("question-dialog"), { hasText: "It has changed since it was shown." }).waitFor();
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => keepCommented(page),
      },
      {
        shot: "68-blocked-merge-dialog",
        run: async ({ page }) => {
          await openBranchSelector(page);
          await openContextMenu(page, selectorBranch(page, "local", "feature/dark-mode"), "branch-menu");
          await testId(page, "branch-menu-merge").click();
          await testId(page, "blocked-merge-dialog").waitFor();
          await closeBranchSelector(page);
        },
        after: async ({ page }) => {
          await testId(page, "blocked-merge-cancel").click();
          await testId(page, "blocked-merge-dialog").waitFor({ state: "hidden" });
        },
      },
      {
        // A pre-commit hook that writes more than the block of its output shows, and fails.
        shot: "63-commit-hook-failed",
        run: failCommit,
      },
      {
        // The same block reached with Tab from the message, with its focus ring, and scrolled with Page Down.
        shot: "63-commit-hook-failed-focused",
        run: ({ page }) => scrollHookOutput(page),
      },
    ],
  },
  {
    // The progress of operations, in the row of the foot.
    ...ON_ACME_WEB,
    name: "acme-web-progress",
    steps: [
      {
        // Behind it: two Changelists, and in the commit panel what a hook that failed wrote, scrolled.
        run: async (context) => {
          const { page } = context;
          await acmeWebOpen(context);
          await moveCartToItsChangelist(page);
          await changeRow(page, CONTRIBUTING).click();
          await failCommit(context);
          await scrollHookOutput(page);
        },
      },
      {
        // One operation with a percent, a phase and a long name, at the right end of the Status area's row: the words end in an
        // ellipsis, and the percent, the bar and Cancel keep their places. It is made up (see emitCoreEvent).
        shot: "86-progress-one-percent",
        run: async ({ page, samples }) => {
          await showChanges(page);
          await startMadeUpOperation(page, {
            id: PROGRESS_OPERATIONS.first,
            root: samples.acmeWeb,
            operation: {
              kind: "fetchBranch",
              repository: { root: samples.acmeWeb },
              remote: "origin",
              branch: "feature/a-branch-whose-name-is-so-long-that-the-words-of-the-operation-cannot-show-it-whole",
            },
            percent: 34,
          });
          await untilShown(page, 1);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same operation waiting on a hook: the hook is part of the words' button.
        shot: "86-progress-hook",
        run: async ({ page }) => {
          await emitCoreEvent(page, "operationHook", { id: PROGRESS_OPERATIONS.first, hook: "reference-transaction" });
          await page.locator('[data-testid="progress-slot"] [data-testid="operation-hook"]').waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // At the window's least size the hook takes the place of the words.
        shot: "86-progress-hook-least-size",
        run: async ({ page }) => {
          shownSize = page.viewportSize();
          await page.setViewportSize(LEAST_VIEWPORT);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.setViewportSize(shownSize);
          await emitCoreEvent(page, "operationFinished", { id: PROGRESS_OPERATIONS.first });
          await untilShown(page, 0);
        },
      },
      {
        // An operation that cannot be cancelled, as one inside WSL: no Cancel.
        shot: "86-progress-not-cancellable",
        run: async ({ page, samples }) => {
          await startMadeUpOperation(page, { id: PROGRESS_OPERATIONS.second, root: samples.acmeWeb, cancellable: false, percent: 58, phase: "Updating files" });
          await untilShown(page, 1);
          await page.mouse.move(0, 0);
        },
      },
      {
        // Several together: a count and one bar, and the list they open over the views, with one row for each. One waits on a hook
        // and one cannot be cancelled, to see that their bars form a column.
        shot: "86-progress-several-list",
        run: async ({ page, samples }) => {
          await startMadeUpOperation(page, { id: PROGRESS_OPERATIONS.third, root: samples.acmeWeb, percent: 20, phase: "Resolving deltas", hook: "post-checkout" });
          await startMadeUpOperation(page, { id: PROGRESS_OPERATIONS.fourth, root: path.join(samples.clones, "acme-web"), percent: 81, phase: "Receiving objects" });
          await untilShown(page, 3);
          await footProgress(page, "operations-summary").click();
          await footProgress(page, "operations-list").waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.keyboard.press("Escape");
          await footProgress(page, "operations-list").waitFor({ state: "hidden" });
          for (const id of [PROGRESS_OPERATIONS.second, PROGRESS_OPERATIONS.third, PROGRESS_OPERATIONS.fourth]) {
            await emitCoreEvent(page, "operationFinished", { id });
          }
          await untilShown(page, 0);
        },
      },
      {
        // An operation that ended within its least time: the progress says so, its bar standing still and with no Cancel. The least
        // time is made longer for this one, so that both themes are taken before it leaves.
        shot: "86-progress-ended-held",
        run: async ({ page, samples }) => {
          await page.addStyleTag({ content: ":root { --duration-progress-min: 5s; }", id: "progress-min" });
          await startMadeUpOperation(page, { id: PROGRESS_OPERATIONS.ended, root: samples.acmeWeb, percent: 74, phase: "Updating files" });
          await untilShown(page, 1);
          await emitCoreEvent(page, "operationFinished", { id: PROGRESS_OPERATIONS.ended });
          await page.waitForFunction(() => /: ended$/.test(document.querySelector('[data-testid="progress-slot"] .operation-text')?.textContent ?? ""));
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await untilShown(page, 0);
          await page.evaluate(() => document.getElementById("progress-min")?.remove());
        },
      },
      {
        // Over Settings the row stays, with only its right part, which shows the window's own operations: one in a Repository no
        // tab shows. Settings' card is 32 px shorter than it was.
        shot: "86-progress-over-settings",
        run: async ({ page, samples }) => {
          await startMadeUpOperation(page, {
            id: PROGRESS_OPERATIONS.window,
            root: path.join(samples.clones, "acme-web"),
            cancellable: false,
            percent: 45,
            phase: "Receiving objects",
          });
          await toggleSettings(page, true);
          await untilShown(page, 1);
          await page.mouse.move(0, 0);
        },
      },
    ],
  },
  {
    name: "conflict-demo",
    project: (samples) => samples.conflictDemo,
    steps: [
      {
        shot: "70-clean-repository",
        run: async ({ page }) => {
          await page.locator('[data-testid="repository-root"]').waitFor();
          await testId(page, "commit-panel").waitFor();
          await page.waitForFunction(() => document.querySelector('[data-testid="status-branch"]')?.textContent === "main");
          await untilChangesRead(page);
        },
      },
      {
        // With no changes, every empty Changelist keeps its band and its actions, and says No files; what says there are no
        // changes is in the middle of the room under them (#568).
        shot: "70-clean-empty-changelists",
        run: async ({ page }) => {
          for (const [name, description] of [["Returns page", "What a customer reads before a return"], ["Glossary", ""]]) {
            await testId(page, "new-changelist").click();
            await testId(page, "changelist-form-name").fill(name);
            await testId(page, "changelist-form-description").fill(description);
            await testId(page, "changelist-form-submit").click();
            await page.locator(`[data-testid="changelist"][data-name="${name}"]`).waitFor();
          }
          await untilChangesRead(page);
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          for (const name of ["Returns page", "Glossary"]) {
            const list = page.locator(`[data-testid="changelist"][data-name="${name}"]`);
            await list.locator(byTestId("delete-changelist")).click();
            // One with a description asks first.
            if (name === "Returns page") {
              await testId(page, "question-confirm").click();
            }
            await list.waitFor({ state: "detached" });
          }
          await page.evaluate(() => document.activeElement?.blur());
        },
      },
      {
        // With no changes and the ignored files shown, what says there are none stays, over their group (#568).
        shot: "70-clean-ignored-files",
        run: async ({ page, samples }) => {
          const exclude = path.join(samples.conflictDemo, ".git", "info", "exclude");
          keptExclude = fs.existsSync(exclude) ? fs.readFileSync(exclude, "utf8") : "";
          fs.mkdirSync(path.dirname(exclude), { recursive: true });
          fs.writeFileSync(exclude, `${keptExclude}.env\ndist/\n`);
          fs.writeFileSync(path.join(samples.conflictDemo, ".env"), "PORT=8080\n");
          fs.mkdirSync(path.join(samples.conflictDemo, "dist"));
          fs.writeFileSync(path.join(samples.conflictDemo, "dist", "server.js"), "\n");
          await pressToggle(page, "show-ignored-files", true);
          await testId(page, "ignored-files").waitFor();
          await untilChangesRead(page);
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
        after: async ({ page, samples }) => {
          await pressToggle(page, "show-ignored-files", false);
          await testId(page, "ignored-files").waitFor({ state: "hidden" });
          fs.rmSync(path.join(samples.conflictDemo, ".env"));
          fs.rmSync(path.join(samples.conflictDemo, "dist"), { recursive: true });
          fs.writeFileSync(path.join(samples.conflictDemo, ".git", "info", "exclude"), keptExclude);
          await page.evaluate(() => document.activeElement?.blur());
        },
      },
      {
        // Inside a long Changelist with a comment, scrolled: its band stays at the top of the card (#568).
        shot: "70-long-changelist-scrolled",
        run: async ({ page, samples, git }) => {
          fs.mkdirSync(path.join(samples.conflictDemo, "icons"));
          for (let number = 1; number <= 40; number++) {
            fs.writeFileSync(path.join(samples.conflictDemo, "icons", `icon-${String(number).padStart(2, "0")}.ts`), "export {};\n");
          }
          await git(samples.conflictDemo, "add", "--", "icons");
          await changeRow(page, "icons/icon-40.ts").waitFor();
          await untilChangesRead(page);
          await saveChangelistComment(page, "Draw the icons again");
          await testId(page, "changelist-comment").waitFor();
          await untilChangesRead(page);
          await page.locator(".changes-scroll").filter({ visible: true }).evaluate((scroll) => scroll.scrollTo(0, 420));
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // Shift+Tab from the first row under the band: the row it reaches, scrolled past, comes into view under it (#568).
        shot: "70-long-changelist-row-focused",
        run: async ({ page }) => {
          await page.evaluate(() => {
            const under = document.querySelector('[data-testid="changelist"] .change-group-header').getBoundingClientRect().bottom;
            const rows = [...document.querySelectorAll('[data-testid="change"]')];
            rows.find((row) => row.getBoundingClientRect().top >= under).focus({ preventScroll: true });
          });
          await page.keyboard.press("Shift+Tab");
          await page.waitForFunction(() => {
            const under = document.querySelector('[data-testid="changelist"] .change-group-header').getBoundingClientRect().bottom;
            return document.activeElement?.dataset.testid === "change" && document.activeElement.getBoundingClientRect().top >= under - 1;
          });
          await page.mouse.move(0, 0);
        },
        after: async ({ page, samples, git }) => {
          await page.evaluate(() => document.activeElement?.blur());
          await saveChangelistComment(page, "");
          await testId(page, "changelist-comment").waitFor({ state: "hidden" });
          await git(samples.conflictDemo, "reset", "--quiet", "--", "icons");
          fs.rmSync(path.join(samples.conflictDemo, "icons"), { recursive: true });
          await untilCount(page, byTestId("change"), 0);
          await untilChangesRead(page);
          await page.waitForFunction(() => document.querySelector('[data-testid="commit-message"]')?.value === "");
          await page.evaluate(() => document.activeElement?.blur());
        },
      },
      {
        // A Repository with no stashes: the list says so, and how to make one.
        shot: "51-stashes-empty",
        run: async ({ page }) => {
          await testId(page, "open-stashes").click();
          await page.locator(`${byTestId("stashes")}[data-empty] .empty-state`).waitFor();
        },
        after: async ({ page }) => {
          await showChanges(page);
          await testId(page, "stashes").waitFor({ state: "hidden" });
        },
      },
      {
        shot: "71-merge-conflicts-dialog",
        run: async ({ page }) => {
          await openBranchSelector(page);
          await openContextMenu(page, selectorBranch(page, "local", "feature/tls"), "branch-menu");
          await testId(page, "branch-menu-merge").click();
          await testId(page, "conflict").first().waitFor();
          // The selector closes as the merge starts (see merge() in branch-selector.ts).
          await testId(page, "branch-selector").waitFor({ state: "hidden" });
          await testId(page, "operation-banner").waitFor();
          await untilChangesRead(page);
        },
      },
      {
        shot: "72-merge-in-progress",
        run: async ({ page }) => {
          await testId(page, "conflicts-close").click();
          await testId(page, "conflicts").waitFor({ state: "hidden" });
          await testId(page, "operation-banner").waitFor();
          await untilChangesRead(page);
        },
      },
      {
        // Abort asks first, naming what is lost, with the focus on Cancel.
        shot: "72-abort-question",
        run: async ({ page }) => {
          await page.locator('[data-testid="operation-banner-action"][data-action="abort"]').click();
          await testId(page, "abort-operation-dialog").waitFor();
        },
      },
      {
        // The same with forced colors emulated and the keyboard's focus on Abort: its fill, and the ring around it (#523).
        shot: "72-abort-question",
        forcedColors: true,
        run: ({ page }) => page.keyboard.press("Tab"),
        after: async ({ page }) => {
          await page.keyboard.press("Escape");
          await testId(page, "abort-operation-dialog").waitFor({ state: "hidden" });
        },
      },
      {
        // A file in conflict offers no way to add it to git.
        shot: "72-conflict-context-menu",
        run: ({ page }) => openContextMenu(page, changeRow(page, "config.yml", '[data-testid="conflicts-group"]'), "change-menu"),
        after: ({ page }) => closeMenu(page, "change-menu"),
      },
      {
        shot: "73-diff-conflicted-file",
        run: ({ page }) => openDiff(page, "config.yml", '[data-testid="conflicts-group"]'),
      },
      {
        // The keyboard on the Conflict tag, which shows its ring and its tooltip.
        shot: "73-diff-conflict-tag-focused",
        run: async ({ page }) => {
          const onTag = () => page.evaluate(() => document.activeElement?.getAttribute("data-testid") === "diff-conflict");
          for (let press = 0; press < 12 && !(await onTag()); press++) {
            await page.keyboard.press("Shift+Tab");
          }
          await page.locator("#tooltip").filter({ hasText: "conflict markers" }).waitFor({ state: "visible" });
        },
        after: ({ page }) => closeDiff(page),
      },
      {
        shot: "74-log-during-merge",
        run: async ({ page }) => {
          await openLog(page);
          await untilCount(page, byTestId("log-row"), 3);
        },
        after: ({ page }) => leaveLog(page),
      },
      {
        // The mark of the branch picked beside what says that a merge is in progress (#548).
        shot: "74-log-during-merge-filtered",
        run: async ({ page }) => {
          await openLog(page);
          await chooseInBranchesPane(page, "feature/tls");
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same at the least size: the mark gives up room before the header wraps (#548).
        shot: "74-log-during-merge-filtered-least-size",
        run: ({ page }) => page.setViewportSize(LEAST_VIEWPORT),
        after: async ({ page }) => {
          await page.setViewportSize(VIEWPORT);
          await testId(page, "log-filter-clear").click();
          await untilLogRead(page);
          await leaveLog(page);
        },
      },
      {
        // Every file resolved: the banner offers Commit Merge as its primary pill, with no refresh by the user.
        shot: "74-merge-resolved",
        run: async ({ page, samples, git }) => {
          const repository = samples.conflictDemo;
          await git(repository, "checkout", "--theirs", "--", "config.yml");
          await git(repository, "add", "--", "config.yml");
          await page.locator('[data-testid="operation-banner-action"][data-action="commitMerge"]').waitFor();
          await untilChangesRead(page);
        },
      },
      {
        shot: "75-rebase-stopped",
        run: async ({ page, samples, git }) => {
          const repository = samples.conflictDemo;
          await git(repository, "merge", "--abort");
          await git(repository, "switch", "--quiet", "feature/tls");
          await git.expectingFailure(repository, "rebase", "main");
          await testId(page, "refresh-changes").click();
          await page.locator('[data-testid="operation-banner"][data-kind="rebase"]').waitFor();
          await changeRow(page, "config.yml").waitFor();
          await untilChangesRead(page);
          await changeRow(page, "config.yml").click();
        },
      },
      {
        // The question for a sequence of commits also says that the commits already applied are lost.
        shot: "75-rebase-abort-question",
        run: async ({ page }) => {
          await page.locator('[data-testid="operation-banner-action"][data-action="abort"]').click();
          await testId(page, "abort-operation-dialog").waitFor();
        },
        after: async ({ page }) => {
          await page.keyboard.press("Escape");
          await testId(page, "abort-operation-dialog").waitFor({ state: "hidden" });
        },
      },
      {
        // An Abort that fails says why in a notice over the view in view: here the Log, with a lock another git left behind.
        shot: "76-log-abort-failed",
        run: async ({ page, samples }) => {
          await openLog(page);
          fs.writeFileSync(path.join(samples.conflictDemo, ".git", "index.lock"), "");
          await page.locator('[data-testid="operation-banner-action"][data-action="abort"]').click();
          await testId(page, "abort-operation-dialog").waitFor();
          // gikli calls a lock stale only while no git runs in the Repository: the reads the lock starts end first, and
          // those that would start while the core looks for one wait.
          await page.waitForTimeout(QUIET);
          await holdCommandsBut(page, ["take_operation_action"]);
          await testId(page, "abort-operation-abort").click();
          await page.locator(`${byTestId("action-messages")} ${byTestId("failure-explanation")}`).waitFor();
          await page.evaluate(() => window.__screenshotsSendHeld());
          // The end of an action reads the log again.
          await untilLogRead(page);
        },
      },
      {
        // At the window's least size the notice scrolls, with nothing of it cut off.
        shot: "76-log-abort-failed-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await page.evaluate(() => document.activeElement?.blur());
        },
        after: async ({ page, samples }) => {
          await page.setViewportSize(VIEWPORT);
          fs.rmSync(path.join(samples.conflictDemo, ".git", "index.lock"));
          await leaveLog(page);
        },
      },
    ],
  },
  {
    // A rebase with long names stopped at the 87th of 240 commits: what the capsule of the operation shows for the room there is (#528).
    name: "acme-platform",
    project: (samples) => samples.acmePlatform,
    steps: [
      {
        // The names cut short and the route in the room of 12 stations, with the stretches it leaves out dashed.
        shot: "77-long-rebase",
        run: async ({ page, samples, git }) => {
          await untilChangesRead(page);
          await git.expectingFailure(samples.acmePlatform, "rebase", PLATFORM_ONTO);
          await page.locator('[data-testid="operation-banner"][data-kind="rebase"]').waitFor();
          await changeRow(page, PLATFORM_FILE).waitFor();
          await untilChangesRead(page);
        },
      },
      {
        // The same with forced colors emulated: the bullet keeps its edge, and the station it stopped at is larger, in Highlight.
        shot: "77-long-rebase",
        forcedColors: true,
        run: async () => {},
      },
      {
        // At 960 px: the capsule in short, beside the title.
        shot: "77-long-rebase-960",
        run: ({ page }) => page.setViewportSize({ width: 960, height: 640 }),
      },
      {
        shot: "77-long-rebase-log-960",
        run: async ({ page }) => {
          await openLog(page);
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => leaveLog(page),
      },
      {
        // The window at its least size: the capsule on a line of its own, its actions beside its words.
        shot: "77-long-rebase-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // Over the diff of a file with a long path, which leaves the capsule a line of its own.
        shot: "77-long-rebase-diff",
        run: async ({ page }) => {
          await openDiff(page, PLATFORM_FILE);
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => closeDiff(page),
      },
      {
        // In a Project of several, whose selector is in its tab, so the banner has the header's room.
        shot: "77-long-rebase-several-repositories",
        run: async ({ page, samples, git, launchAgain }) => {
          const scripts = path.join(samples.acmePlatform, "tools", "deploy-scripts");
          fs.appendFileSync(path.join(samples.acmePlatform, ".git", "info", "exclude"), "tools/\n");
          fs.mkdirSync(scripts, { recursive: true });
          await git(scripts, "init", "--quiet");
          await launchAgain([samples.acmePlatform]);
          await shownTestId(page, "repository-selector-count").waitFor();
          await addRepository(page, "deploy-scripts");
          // The first of the list, by its place: its root is the start of the other's.
          await openRepositorySelector(page);
          await testId(page, "repository-option").first().click();
          await shownTestId(page, "operation-banner").waitFor();
          await untilChangesRead(page);
          await page.mouse.move(0, 0);
        },
      },
    ],
  },
  {
    name: "workspace",
    project: (samples) => samples.workspace,
    steps: [
      {
        shot: "80-project-repositories-not-added",
        run: async ({ page }) => {
          await openRepositorySelector(page);
          await untilCount(page, byTestId("found-repository"), 3);
        },
        after: async ({ page }) => {
          await page.keyboard.press("Escape");
          await testId(page, "repository-selector-menu").filter({ visible: true }).waitFor({ state: "detached" });
        },
      },
      {
        // The list of the Repository selector at the window's least size: under its button, whole inside the window (#471).
        shot: "80-repository-selector-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await openRepositorySelector(page);
          await untilCount(page, byTestId("found-repository"), 3);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await closeRepositorySelector({ page });
          await page.setViewportSize(VIEWPORT);
        },
      },
      {
        // The Log of a Project with no Repository added: its header over a card that says so, and the Repository selector of the
        // tab, which adds one (#526).
        shot: "80-log-no-repository",
        run: async ({ page }) => {
          await testId(page, "open-log").click();
          await page.locator(byTestId("no-repository")).filter({ visible: true }).waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // The Stashes of the same Project (#526).
        shot: "80-stashes-no-repository",
        run: async ({ page }) => {
          await testId(page, "open-stashes").click();
          await page.locator(byTestId("no-repository")).filter({ visible: true }).waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // The first Repository added from there: the Stashes open on it, in the place of the card (#526).
        shot: "81-stashes-one-added",
        run: async ({ page }) => {
          await addFoundRepository(page, "mobile-app");
          await untilEmpty(page, "stashes-list-message", "No stashes.");
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => testId(page, "nav-changes").click(),
      },
      {
        shot: "81-project-one-added",
        run: ({ page }) => untilChangesRead(page),
      },
      {
        shot: "82-project-several-repositories",
        run: async ({ page }) => {
          await addRepository(page, "api");
          await addRepository(page, "shared-ui");
          await chooseRepository(page, "api");
          await repositoryView(page, "api").locator(`[data-testid="change"][data-path="README.md"]`).waitFor();
          await untilChangesRead(page);
        },
      },
      { shot: "82-project-several-repositories-full", oneTheme: "light", fullPage: true, run: async () => {} },
      {
        // The mark of the branch picked beside the title of a Log, in a Project of several Repositories (#548).
        shot: "82-project-log-filtered",
        run: async ({ page }) => {
          await testId(page, "open-log").click();
          await testId(page, "log-branches-list").filter({ visible: true }).locator(byTestId("branch")).first().click();
          await testId(page, "log-filter-mark").filter({ visible: true }).waitFor();
          await untilShownLogRead(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same at 960 px.
        shot: "82-project-log-filtered-960",
        run: ({ page }) => page.setViewportSize({ width: 960, height: 640 }),
        after: async ({ page }) => {
          await page.setViewportSize(VIEWPORT);
          await testId(page, "log-filter-clear").filter({ visible: true }).click();
          await untilShownLogRead(page);
          await showChanges(page);
          await untilChangesRead(page);
        },
      },
      {
        // Another Repository, of a longer name, comes into view: the tab widens with it and the header stays as it was.
        shot: "82-project-other-repository",
        run: async ({ page }) => {
          await chooseRepository(page, "shared-ui");
          await untilChangesRead(page);
        },
        after: async ({ page }) => {
          await chooseRepository(page, "api");
          await untilChangesRead(page);
        },
      },
      {
        // A notification in a Project of several Repositories names its Repository by its path in the Project's folder.
        shot: "82-project-notification",
        run: async ({ page, samples, git }) => {
          const api = path.join(samples.workspace, "api");
          await git(api, "branch", "spike/endpoints");
          // A branch the core takes away, as when another window of gikli does.
          await page.evaluate(
            ([project, root]) =>
              window.__TAURI_INTERNALS__.invoke("delete_branches", { project, repository: { root }, names: ["spike/endpoints"] }),
            [samples.workspace, api],
          );
          await page.locator('[data-testid="notification"][data-kind="branchesDeleted"]').waitFor();
          await untilChangesRead(page);
        },
        after: async ({ page }) => {
          await page.locator('[data-testid="notification"] [data-testid="dismiss-notification"]').click();
          await untilCount(page, byTestId("notification"), 0);
        },
      },
      {
        // A moved file, whose title says where it came from, in a Project of several.
        shot: "25-diff-moved-file",
        run: async ({ page, samples, git }) => {
          await git(path.join(samples.workspace, "api"), "mv", "README.md", "OVERVIEW.md");
          await testId(page, "refresh-changes").filter({ visible: true }).click();
          await untilChangesRead(page);
          await repositoryView(page, "api").locator('[data-testid="change"][data-path="OVERVIEW.md"]').dblclick();
          await page.waitForFunction(() => document.querySelector('[data-testid="diff-title"]')?.textContent === "OVERVIEW.md (from README.md)");
          await page.locator(".cm-merge-b .cm-content").waitFor();
        },
      },
      {
        // The same at the window's least size: the title follows the back arrow.
        shot: "25-diff-moved-file-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await page.mouse.move(0, 0);
        },
        after: async ({ page, samples, git }) => {
          await page.setViewportSize(VIEWPORT);
          await closeDiff(page);
          await git(path.join(samples.workspace, "api"), "mv", "OVERVIEW.md", "README.md");
          await testId(page, "refresh-changes").filter({ visible: true }).click();
          await repositoryView(page, "api").locator('[data-testid="change"][data-path="README.md"]').waitFor();
          await untilChangesRead(page);
        },
      },
      {
        shot: "83-git-prompt",
        run: async ({ page, samples }) => {
          await untilChangesRead(page);
          // The watcher reads once more a moment after the `git mv` of the step before; that read would ask before the click does.
          await page.waitForTimeout(1000);
          await untilChangesRead(page);
          fs.writeFileSync(path.join(samples.sandbox, ASK_FOR_PASSWORD), "");
          // The header of Changes holds the actions of the Repository in view, api.
          await testId(page, "refresh-changes").filter({ visible: true }).click();
          await testId(page, "prompt").waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "prompt-cancel").click();
          await untilCount(page, byTestId("prompt"), 0);
          await untilChangesRead(page);
        },
      },
      {
        shot: "84-commit-identity-form",
        run: async ({ page }) => {
          const api = repositoryView(page, "api");
          await api.locator('[data-testid="commit-message"]').fill("Document the endpoints");
          await api.locator('[data-testid="commit-submit"]').click();
          await api.locator('[data-testid="commit-identity-name"]').waitFor();
        },
        after: async ({ page }) => {
          const api = repositoryView(page, "api");
          await api.locator('[data-testid="commit-identity-cancel"]').click();
          await api.locator('[data-testid="commit-identity-dialog"]').waitFor({ state: "hidden" });
        },
      },
      {
        // A long operation in shared-ui, an Operation in progress in mobile-app and uncommitted changes in api, the Repository in
        // view: the closed button shows the spinner of the first of those out of view, and says nothing of api's own changes.
        shot: "82-repository-selector-summary",
        run: async ({ page, samples, git }) => {
          const sharedUi = path.join(samples.workspace, "shared-ui");
          const mobileApp = path.join(samples.workspace, "mobile-app");
          await git(mobileApp, "switch", "--quiet", "--create", "topic");
          fs.writeFileSync(path.join(mobileApp, "CHANGELOG.md"), "# Changelog\n\n- The first release.\n");
          await git(mobileApp, "add", "CHANGELOG.md");
          await git(mobileApp, ...WHO, "commit", "--quiet", "--message", "Start the changelog");
          await git(mobileApp, "switch", "--quiet", "main");
          await git(mobileApp, ...WHO, "merge", "--quiet", "--no-commit", "--no-ff", "topic");
          fs.appendFileSync(path.join(sharedUi, "README.md"), "\nThe buttons come first.\n");
          await git(sharedUi, "branch", "topic");
          fs.writeFileSync(path.join(samples.sandbox, BLOCK_POST_CHECKOUT), "");
          await page.evaluate(
            ([project, root]) => {
              void window.__TAURI_INTERNALS__.invoke("check_out_branch", { project, repository: { root }, name: "topic" }).catch(() => {});
            },
            [samples.workspace, sharedUi],
          );
          await page.locator('[data-testid="operation"] [data-testid="operation-hook"]').waitFor();
          await selectorSummary(page, "running");
          await page.mouse.move(0, 0);
        },
      },
      {
        // A Repository found and not added, and one no longer valid, beside the markers: the two pills, the same height, the second
        // with its warning sign, after the spinner.
        shot: "82-repository-selector-counts",
        run: async ({ page, samples, git, launchAgain }) => {
          const found = path.join(samples.workspace, "legacy-tools");
          const docs = path.join(samples.workspace, "docs-site");
          for (const folder of [found, docs]) {
            fs.mkdirSync(folder);
            await git(folder, "init", "--quiet");
          }
          await git(docs, ...WHO, "commit", "--quiet", "--allow-empty", "--message", "Start the docs site");
          await launchAgain([samples.workspace]);
          await shownTestId(page, "repository-selector-count").waitFor();
          await addRepository(page, "docs-site");
          await chooseRepository(page, "api");
          fs.rmSync(path.join(docs, ".git"), { recursive: true, force: true });
          await launchAgain([samples.workspace]);
          await shownTestId(page, "repository-selector-invalid-count").waitFor();
          await selectorSummary(page, "running");
          await page.mouse.move(0, 0);
        },
      },
      {
        // The list: each Repository ends with the marker it would give a tab, api's ring included, and the groups under them.
        shot: "82-repository-selector-markers",
        run: async ({ page }) => {
          await openRepositorySelector(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same with forced colors: the x that waits for the operation has the color of what is disabled (#580).
        shot: "82-repository-selector-markers",
        forcedColors: true,
        run: ({ page }) => page.mouse.move(0, 0),
        after: closeRepositorySelector,
      },
      {
        // The same list while it is open and the operation ends: its marker and the button's change as they happen.
        shot: "82-repository-selector-markers-updated",
        run: async ({ page }) => {
          await openRepositorySelector(page);
          // Cancelled from the core, not from the strip: a click there would take the focus from the list, which closes it.
          await page.evaluate(async () => {
            const [running] = await window.__TAURI_INTERNALS__.invoke("running_operations");
            await window.__TAURI_INTERNALS__.invoke("cancel_operation", { id: running.id });
          });
          await untilCount(page, byTestId("operation"), 0);
          await selectorSummary(page, "operationInProgress");
          await page.mouse.move(0, 0);
        },
        after: closeRepositorySelector,
      },
      {
        // Every group of the list, with the focus on the button that offers an ignored Repository again (#580).
        shot: "82-repository-selector-groups",
        run: async ({ page, samples, git, launchAgain }) => {
          const sandbox = path.join(samples.workspace, "sandbox");
          fs.mkdirSync(sandbox);
          await git(sandbox, "init", "--quiet");
          await launchAgain([samples.workspace]);
          await selectorSummary(page, "operationInProgress");
          await untilChangesRead(page);
          await openRepositorySelector(page);
          await testId(page, "found-repository").filter({ hasText: "sandbox" }).locator('[data-testid="ignore-repository"]').click();
          await testId(page, "ignored-repository").filter({ visible: true }).waitFor();
          // Each choice reads the Status area again.
          await testId(page, "status-branch").filter({ visible: true, hasText: "main" }).waitFor();
          await page.keyboard.press("End");
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same with forced colors: the default buttons have an edge, and the active item its fill.
        shot: "82-repository-selector-groups",
        forcedColors: true,
        run: ({ page }) => page.mouse.move(0, 0),
        after: async ({ page, samples }) => {
          await closeRepositorySelector({ page });
          fs.rmSync(path.join(samples.workspace, "sandbox"), { recursive: true, force: true });
        },
      },
      {
        // The Operation in progress, the first of those out of view once the operation ends: a dot.
        shot: "82-repository-selector-operation",
        run: async ({ page }) => {
          await selectorSummary(page, "operationInProgress");
          await page.mouse.move(0, 0);
        },
      },
      {
        // Only uncommitted changes out of view, in shared-ui: a ring. The Repositories found and no longer valid stay.
        shot: "82-repository-selector-changes",
        run: async ({ page, samples, git }) => {
          await git(path.join(samples.workspace, "mobile-app"), "merge", "--abort");
          await selectorSummary(page, "changes");
          await page.mouse.move(0, 0);
        },
        after: async ({ page, samples, git, launchAgain }) => {
          // Back to what the steps after it count on: api alone with changes, and nothing found or no longer valid.
          const sharedUi = path.join(samples.workspace, "shared-ui");
          // The notification of the hook the cancel ended.
          const dismissSelector = '[data-testid="notification"] [data-testid="dismiss-notification"]';
          const dismiss = page.locator(dismissSelector);
          for (let shown = await dismiss.count(); shown > 0; shown = await dismiss.count()) {
            await dismiss.first().click();
            // The core takes the notification away after the click: counting again at once could still find it.
            await untilCount(page, dismissSelector, shown - 1);
          }
          await git(sharedUi, "checkout", "--", "README.md");
          await git(sharedUi, "switch", "--quiet", "main");
          await git(path.join(samples.workspace, "mobile-app"), "switch", "--quiet", "main");
          await openRepositorySelector(page);
          await testId(page, "invalid-repository").locator('[data-testid="remove-repository"]').click();
          await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="repository-selector-invalid-count"]')].every((count) => !count.checkVisibility()));
          await closeRepositorySelector({ page });
          fs.rmSync(path.join(samples.workspace, "docs-site"), { recursive: true, force: true });
          fs.rmSync(path.join(samples.workspace, "legacy-tools"), { recursive: true, force: true });
          await launchAgain([samples.workspace]);
          await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="repository-selector-count"]')].every((count) => !count.checkVisibility()));
          await untilChangesRead(page);
        },
      },
      {
        shot: "85-clone-running",
        run: async ({ page, samples }) => {
          await chooseToAddProject(page, "toggle-clone");
          await testId(page, "clone-url").fill(samples.remote);
          await testId(page, "clone-folder").fill(path.join(samples.clones, "acme-web"));
          fs.writeFileSync(path.join(samples.sandbox, BLOCK_POST_CHECKOUT), "");
          await testId(page, "start-clone").click();
          await page.locator('[data-testid="operation"] [data-testid="operation-hook"]').waitFor();
        },
        after: async ({ page, samples }) => {
          await page.locator('[data-testid="operation"] [data-testid="cancel-operation"]').click();
          await untilCount(page, byTestId("operation"), 0);
          fs.rmSync(path.join(samples.sandbox, BLOCK_POST_CHECKOUT), { force: true });
        },
      },
      {
        // A Prompt from a clone, whose title names the folder the clone goes into, over its tab.
        shot: "85-clone-prompt",
        run: async ({ page, samples }) => {
          await chooseToAddProject(page, "toggle-clone");
          await testId(page, "clone-url").fill(samples.remote);
          await testId(page, "clone-folder").fill(path.join(samples.clones, "acme-api"));
          fs.writeFileSync(path.join(samples.sandbox, ASK_IN_POST_CHECKOUT), "");
          await testId(page, "start-clone").click();
          await testId(page, "prompt").waitFor();
        },
        after: async ({ page, samples }) => {
          await testId(page, "prompt-cancel").click();
          await untilCount(page, byTestId("prompt"), 0);
          // The hook goes on whatever the answer, and the clone ends as the Project.
          await untilCount(page, byTestId("operation"), 0);
          fs.rmSync(path.join(samples.sandbox, ASK_IN_POST_CHECKOUT), { force: true });
        },
      },
      {
        // The tab of a clone that failed: why, then Close Tab and the filled Edit and Try Again, which has the focus.
        shot: "85-clone-failed",
        run: async ({ page, samples }) => {
          await chooseToAddProject(page, "toggle-clone");
          await testId(page, "clone-url").fill(pathToFileURL(path.join(samples.sandbox, "no-remote.git")).href);
          await testId(page, "clone-folder").fill(path.join(samples.clones, "acme-missing"));
          await testId(page, "start-clone").click();
          await testId(page, "clone-tab-edit").waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same tab in a window of the least size: the Folder and the URL break only after a separator, each line ending on a whole
        // folder name (#287).
        shot: "85-clone-failed-narrow",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await page.waitForTimeout(QUIET);
        },
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // Edit and Try Again: the clone form, filled with the URL and the folder of the failed clone, over its tab.
        shot: "85-clone-edit-form",
        run: async ({ page }) => {
          await testId(page, "clone-tab-edit").click();
          await testId(page, "clone-dialog").waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "cancel-clone").click();
          await testId(page, "clone-dialog").waitFor({ state: "hidden" });
          await closeProjectTab(page, "acme-missing");
        },
      },
      {
        // The tab of a clone the user cancelled before git had anything to check out: no error to explain, the same two actions.
        shot: "85-clone-cancelled",
        run: async ({ page, samples }) => {
          holdNextClone(samples);
          await chooseToAddProject(page, "toggle-clone");
          await testId(page, "clone-url").fill(pathToFileURL(samples.remote).href);
          await testId(page, "clone-folder").fill(path.join(samples.clones, "acme-stopped"));
          await testId(page, "start-clone").click();
          await page.locator('[data-testid="clone-tab"] [data-testid="cancel-operation"]').click();
          await testId(page, "clone-tab-edit").waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page, samples }) => {
          await closeProjectTab(page, "acme-stopped");
          execFileSync("git", ["config", "--file", samples.gitconfig, "--unset", "uploadpack.packObjectsHook"]);
          fs.rmSync(path.join(samples.sandbox, BLOCK_PACK_OBJECTS), { force: true });
        },
      },
      {
        // Three Project tabs, the last clone in view, with no changes: workspace is marked for its uncommitted changes (a ring).
        // The first clone, cancelled in its post-checkout hook once git had cloned, ended as a Project too.
        shot: "92-project-tabs",
        run: async ({ page }) => {
          await untilCount(page, byTestId("project-tab"), 3);
          await untilCount(page, '[data-testid="project-tab-marker"][data-marker="changes"]', 1);
          await untilChangesRead(page);
        },
      },
      {
        // The same with forced colors emulated: the cards, the capsule of the Navigation bar and the tab in view keep an edge, the
        // Changes item is filled with Highlight and the tab in view outlined in it, since the mode drops shadows and fills (#424).
        shot: "92-project-tabs",
        forcedColors: true,
        run: async ({ page }) => {
          await untilChangesRead(page);
        },
      },
      {
        // The Log of the same Project with forced colors emulated: its three cards keep their edge and the Log item of the
        // Navigation bar is the one filled (#424).
        shot: "92-project-log",
        forcedColors: true,
        run: async ({ page }) => {
          // A Project of several Repositories draws a log for each, of which one shows.
          await testId(page, "open-log").click();
          await testId(page, "log-row").filter({ visible: true }).first().waitFor();
          await testId(page, "log-branches-list").filter({ visible: true }).locator(byTestId("branch")).first().waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "nav-changes").click();
          await untilChangesRead(page);
        },
      },
      {
        // The + at the end of the tabs, open: the three ways to open a Project in a new tab.
        shot: "92-add-project-menu",
        run: async ({ page }) => {
          await testId(page, "add-project").click();
          await testId(page, "add-project-menu").waitFor();
        },
        after: ({ page }) => closeMenu(page, "add-project-menu"),
      },
      {
        // The two clones, whose tabs closed, among the Recent Projects of the +, newest first, above the three ways to open a
        // Project; workspace, open in its tab, is not among them.
        shot: "93-add-project-menu-recent",
        run: async ({ page }) => {
          await closeProjectTab(page, "acme-web");
          await closeProjectTab(page, "acme-api");
          await testId(page, "add-project").click();
          await testId(page, "add-project-menu").waitFor();
          await untilCount(page, `${byTestId("recent-projects-menu")} ${byTestId("recent-project")}`, 2);
        },
        after: ({ page }) => closeMenu(page, "add-project-menu"),
      },
      {
        // A Recent Project hovered: its path goes beside the whole menu.
        shot: "93-add-project-menu-recent-tooltip",
        run: async ({ page }) => {
          await testId(page, "add-project").click();
          await testId(page, "add-project-menu").waitFor();
          await untilCount(page, `${byTestId("recent-projects-menu")} ${byTestId("recent-project")}`, 2);
          await hoverTooltip(page, testId(page, "recent-project-open").first());
        },
        after: async ({ page }) => {
          await leaveTooltip(page);
          await closeMenu(page, "add-project-menu");
        },
      },
      {
        // The same at the least size, with no room at either side of the menu: under the whole menu.
        shot: "93-add-project-menu-least-size-tooltip",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await testId(page, "add-project").click();
          await testId(page, "add-project-menu").waitFor();
          await untilCount(page, `${byTestId("recent-projects-menu")} ${byTestId("recent-project")}`, 2);
          await hoverTooltip(page, testId(page, "recent-project-open").first());
        },
        after: async ({ page }) => {
          await leaveTooltip(page);
          await closeMenu(page, "add-project-menu");
          await page.setViewportSize(VIEWPORT);
        },
      },
      {
        // The menu of the + with its Recent Projects at the window's least size: under the +, whole inside the window (#471).
        shot: "93-add-project-menu-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await testId(page, "add-project").click();
          await testId(page, "add-project-menu").waitFor();
          await untilCount(page, `${byTestId("recent-projects-menu")} ${byTestId("recent-project")}`, 2);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await closeMenu(page, "add-project-menu");
          await page.setViewportSize(VIEWPORT);
        },
      },
      {
        // Once the last tab closed: the Recent Projects on the welcome screen, above the three ways to open a Project.
        shot: "94-welcome-recent-projects",
        run: async ({ page }) => {
          await closeProjectTab(page, "workspace");
          await testId(page, "welcome").waitFor();
          await untilCount(page, `${byTestId("welcome-recent-projects")} ${byTestId("recent-project")}`, 3);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The welcome screen in a window of the least size: its three cards side by side.
        shot: "94-welcome-least-size",
        run: ({ page }) => page.setViewportSize(LEAST_VIEWPORT),
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // A Recent Project whose folder was deleted: why it does not open, with the offer to take it out of the Recent Projects.
        shot: "95-recent-project-gone",
        run: async ({ page, samples }) => {
          fs.rmSync(path.join(samples.clones, "acme-web"), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
          await recentProject(page, "welcome-recent-projects", "acme-web").locator(byTestId("recent-project-open")).click();
          await page.locator(`${byTestId("welcome-messages")} ${byTestId("remove-failed-recent-project")}`).waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // Taken out from the failure: a plain note in its place, and the entry gone from the list.
        shot: "96-recent-project-removed",
        run: async ({ page }) => {
          await page.locator(`${byTestId("welcome-messages")} ${byTestId("remove-failed-recent-project")}`).click();
          await page.locator(`${byTestId("welcome-messages")} .message-note`).waitFor();
          await untilCount(page, `${byTestId("welcome-recent-projects")} ${byTestId("recent-project")}`, 2);
          await page.mouse.move(0, 0);
        },
      },
      {
        // Once the Recent Projects are done with, three Projects open from the welcome screen, two of them in folders named
        // acme-web: both tabs show their parent folder, and conflict-demo keeps its folder name alone.
        shot: "99-project-tabs-same-name",
        run: async ({ page, samples, git, launchAgain }) => {
          const mirror = path.join(samples.demo, "mirror", "acme-web");
          fs.mkdirSync(mirror, { recursive: true });
          await git(mirror, "init", "--quiet");
          for (const folder of [samples.conflictDemo, samples.acmeWeb, mirror]) {
            await launchAgain([folder]);
          }
          await untilCount(page, byTestId("project-tab"), 3);
          await untilCount(page, `${byTestId("project-tab-name")}:has(.project-tab-name-parent)`, 2);
          await untilChangesRead(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The Operation Log over the three Projects, narrowed to conflict-demo: only its commands show, the select (funnel in the
        // accent, accent-wash fill) says which Project, and Clear reads Clear All.
        shot: "12-operation-log-filtered",
        run: async ({ page }) => {
          await testId(page, "toggle-operation-log").click();
          await testId(page, "operation-log").waitFor();
          await chooseLogProject(page, "conflict-demo");
          await testId(page, "log-entry").first().waitFor();
        },
      },
      {
        // The same with the Project that shares its name with another open one: the select names it by its whole path.
        shot: "12-operation-log-filtered-same-name",
        run: async ({ page, samples }) => {
          await chooseLogProject(page, path.join("projects", "acme-web"));
          await testId(page, "log-entry").first().waitFor();
          const label = await testId(page, "operation-log-filter").textContent();
          if (!label.includes(path.sep)) {
            throw new Error(`the option of ${samples.acmeWeb} should say its whole path, and says ${label}`);
          }
        },
      },
      {
        // The list of the filter open under it, drawn by gikli as its menus are: the Project chosen has the check and strong type,
        // and a path longer than the list ends in an ellipsis (#469).
        shot: "12-operation-log-filter-list",
        run: async ({ page }) => {
          await openSelectList(page, "operation-log-filter");
        },
        after: ({ page }) => closeSelectList(page),
      },
      {
        // The same with forced colors emulated: the list keeps an edge, and the option in focus is filled with Highlight (#469).
        shot: "12-operation-log-filter-list",
        forcedColors: true,
        run: async ({ page }) => {
          await openSelectList(page, "operation-log-filter");
        },
        after: ({ page }) => closeSelectList(page),
      },
      {
        // Clear All, with the Project still chosen, empties the whole log: the list says there is no command of that Project yet.
        shot: "12-operation-log-filtered-empty",
        run: async ({ page }) => {
          await testId(page, "clear-operation-log").click();
          await testId(page, "operation-log-empty").waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await chooseLogProject(page, null);
          await page.keyboard.press("Escape");
          await testId(page, "operation-log").waitFor({ state: "hidden" });
        },
      },
      {
        // A third acme-web, under a parent folder whose name is too long for its tab: its parent folders narrow with an ellipsis,
        // and its folder name stays whole and in view.
        shot: "99-project-tabs-long-name",
        run: async ({ page, samples, git, launchAgain }) => {
          const folder = path.join(samples.demo, LONG_PARENT_FOLDER, "acme-web");
          fs.mkdirSync(folder, { recursive: true });
          await git(folder, "init", "--quiet");
          await launchAgain([folder]);
          await untilCount(page, byTestId("project-tab"), 4);
          await untilCount(page, `${byTestId("project-tab-name")}:has(.project-tab-name-parent)`, 3);
          await untilChangesRead(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // More Projects than fit in a window of the least size, scrolled to the start of the row: it fades at its end, where it cuts tabs off,
        // and the button before the + says how many it hides, with no dot since none of them needs attention.
        shot: "99-project-tabs-overflow",
        run: async ({ page, samples, git, launchAgain }) => {
          for (const name of MORE_PROJECTS) {
            const folder = path.join(samples.demo, "more", name);
            fs.mkdirSync(folder, { recursive: true });
            await git(folder, "init", "--quiet");
            await launchAgain([folder]);
          }
          await untilCount(page, byTestId("project-tab"), 4 + MORE_PROJECTS.length);
          await untilChangesRead(page);
          shownSize = page.viewportSize();
          await page.setViewportSize(LEAST_VIEWPORT);
          await testId(page, "tab-overflow").waitFor();
          await scrollTabRow(page, 0);
          await page.waitForFunction(() => document.querySelector('[data-testid="project-tabs"]').dataset.fade === "end");
          await page.mouse.move(0, 0);
        },
      },
      {
        // The row scrolled between its ends, which hides conflict-demo, whose merge is in progress: it fades at both edges, and the
        // button carries the dot of the tab it hides.
        shot: "99-project-tabs-overflow-attention",
        run: async ({ page }) => {
          await scrollTabRow(page, 2);
          await page.waitForFunction(() => document.querySelector('[data-testid="project-tabs"]').dataset.fade === "start end");
          await testId(page, "tab-overflow-dot").waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // The menu of every open Project, opened from that button: the tab in view checked and strong, each with its marker.
        shot: "99-tab-overflow-menu",
        run: async ({ page }) => {
          await testId(page, "tab-overflow").click();
          await testId(page, "tab-overflow-menu").waitFor();
          await untilCount(page, byTestId("tab-overflow-item"), 4 + MORE_PROJECTS.length);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await closeMenu(page, "tab-overflow-menu");
          await page.setViewportSize(shownSize);
        },
      },
    ],
  },
  {
    name: "acme-docs",
    project: (samples) => samples.acmeDocs,
    steps: [
      {
        // The blocked checkout dialog while its checkout runs, held in its post-checkout hook: the operation's progress, the hook
        // and Cancel show in the dialog, which holds the window. Escape, twice, leaves it as it was, the focus where it was.
        shot: "86-dialog-checkout-held",
        run: async ({ page, samples }) => {
          await page.locator('[data-testid="repository-root"]').waitFor();
          await page.waitForFunction(() => document.querySelector('[data-testid="status-branch"]')?.textContent === "main");
          await untilChangesRead(page);
          await openBranchSelector(page);
          await selectorBranch(page, "local", "feature/faq").click();
          await testId(page, "blocked-checkout-dialog").waitFor();
          fs.writeFileSync(path.join(samples.sandbox, HOLD_CHECKOUT), "");
          await holdCancels(page, "check_out_over_local_changes");
          await testId(page, "blocked-checkout-save").click();
          await page.locator('[data-testid="blocked-checkout-dialog"] [data-testid="operations"] [data-testid="operation-hook"]').waitFor();
          await page.keyboard.press("Escape");
          await page.keyboard.press("Escape");
          await page.waitForTimeout(QUIET);
        },
      },
      {
        // A fetch beside the held checkout, in the line the dialog keeps above its actions: a count and one bar, and the list they
        // open in the dialog, one row for each, with the fetch's percent, which no real operation of this sample reports: the
        // step sends the page the events of a second operation (see emitCoreEvent).
        shot: "86-progress-dialog-list",
        run: async ({ page, samples }) => {
          await startMadeUpOperation(page, { id: MADE_UP_OPERATION, root: samples.acmeDocs, percent: 34 });
          const dialog = page.locator('[data-testid="blocked-checkout-dialog"]');
          await dialog.locator(byTestId("operations-summary")).waitFor();
          await dialog.locator(byTestId("operations-summary")).click();
          await dialog.locator(byTestId("operations-list")).waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // The fetch's Cancel in the list, pressed with the keyboard: it looks disabled while it waits, and keeps the focus. The core
        // knows no such operation, so nothing ends it.
        shot: "86-operation-strip-cancelling",
        run: async ({ page }) => {
          const cancel = page.locator('[data-testid="blocked-checkout-dialog"] [data-testid="operations-list"] [data-testid="cancel-operation"]').nth(1);
          await cancel.focus();
          await page.keyboard.press("Enter");
          await page.locator('[data-testid="cancel-operation"][aria-disabled="true"]').waitFor();
          await page.waitForTimeout(QUIET);
        },
        after: async ({ page }) => {
          await emitCoreEvent(page, "operationFinished", { id: MADE_UP_OPERATION });
          await page.waitForFunction(() => document.querySelectorAll('[data-testid="operations-list"] [data-testid="operation"]').length === 1);
          await page.keyboard.press("Escape");
          await page.locator(`[data-testid="blocked-checkout-dialog"] ${byTestId("operations-list")}`).waitFor({ state: "hidden" });
        },
      },
      {
        // The question on closing a tab while its checkout runs: cancel the operation and close, or keep the tab.
        shot: "86-close-tab-question",
        run: async ({ page }) => {
          // The dialog holds the window while its action runs: the user closes the window, which closes the tab, and the steps
          // click the tab's × behind the dialog instead, as closing the window would end the session.
          await testId(page, "project-tab-close").dispatchEvent("click");
          await testId(page, "close-tab-dialog").waitFor();
        },
      },
      {
        // The blocked checkout dialog's checkout, cancelled in its post-checkout hook as its tab closes, ended while the cancel's
        // answer was held: the dialog still says that it runs.
        shot: "86-closing-tab-checkout-held",
        run: async ({ page }) => {
          await testId(page, "close-tab-cancel-operations").click();
          await testId(page, "close-tab-dialog").waitFor({ state: "hidden" });
          await page.waitForFunction(() => window.__screenshotsCancelsSent > 0 && window.__screenshotsNotedAnswers > 0);
          await page.waitForTimeout(QUIET);
        },
      },
      {
        // Another checkout started in the closing tab, so the question comes back once the cancel answers. It starts behind the
        // dialog that holds the window.
        shot: "87-close-tab-question-again",
        run: async ({ page }) => {
          await testId(page, "status-branch").first().dispatchEvent("click");
          await testId(page, "branch-group-local").waitFor();
          await selectorBranch(page, "local", "review/faq").dispatchEvent("click");
          await untilCount(page, '[data-testid="operations"] [data-testid="operation-hook"]', 1);
          await releaseCancels(page);
          await testId(page, "close-tab-dialog").waitFor();
          await page.waitForTimeout(QUIET);
        },
      },
      {
        // The user kept the tab: its checkout, cancelled once git moved HEAD, is done, the dialog closed, and a notification
        // says that the hook did not finish.
        shot: "88-kept-tab-checkout-cancelled",
        run: async ({ page }) => {
          await testId(page, "close-tab-keep").click();
          await testId(page, "close-tab-dialog").waitFor({ state: "hidden" });
          await testId(page, "blocked-checkout-dialog").waitFor({ state: "hidden" });
          await page.locator('[data-testid="notification"][data-kind="hookNotFinished"]').waitFor();
          // The status area and the changes are read again.
          await page.waitForTimeout(QUIET);
        },
      },
      {
        // The other checkout's post-checkout hook fails once the hold goes: the checkout is done, and a notification shows what
        // git and the hook wrote.
        shot: "89-hook-failed-notification",
        run: async ({ page, samples }) => {
          fs.rmSync(path.join(samples.sandbox, HOLD_CHECKOUT), { force: true });
          await untilCount(page, '[data-testid="operations"] [data-testid="operation"]', 0);
          await page.locator('[data-testid="notification"][data-kind="hookFailed"]').waitFor();
          await page.waitForTimeout(QUIET);
        },
      },
      {
        // The block of what git and the hook wrote, reached with Tab from what comes before it, with its focus ring.
        shot: "89-hook-failed-notification-focused",
        run: async ({ page }) => {
          await page.locator('[data-testid="notification"][data-kind="hookFailed"] [data-testid="notification-hook-output"]').evaluate((block) => {
            const stops = [...document.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")].filter(
              (found) => found.tabIndex >= 0 && !found.disabled && found.getClientRects().length > 0,
            );
            stops[stops.indexOf(block) - 1].focus();
          });
          await page.keyboard.press("Tab");
          await page.waitForFunction(() => document.activeElement?.dataset.testid === "notification-hook-output");
        },
      },
      {
        // Two warnings at the window's least size: the stack scrolls, the newest in view, and leaves a strip of the view (#529).
        shot: "89-notices-least-size",
        run: async ({ page }) => {
          await page.evaluate(() => document.activeElement?.blur());
          await page.setViewportSize(LEAST_VIEWPORT);
        },
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // The blocked checkout dialog's action while a checkout from the branch selector waits on its hook in the same
        // Repository: it is refused, and the dialog says which operation runs (#312). The local change blocks main, and the
        // other checkout, of the twin of the branch HEAD is on, starts behind the dialog that holds the window.
        shot: "89-blocked-checkout-refused",
        run: async ({ page, samples }) => {
          await openBranchSelector(page);
          await selectorBranch(page, "local", "main").click();
          await testId(page, "blocked-checkout-dialog").waitFor();
          fs.writeFileSync(path.join(samples.sandbox, HOLD_CHECKOUT), "");
          await testId(page, "status-branch").first().dispatchEvent("click");
          await testId(page, "branch-group-local").waitFor();
          await selectorBranch(page, "local", "feature/faq").dispatchEvent("click");
          await page.locator('[data-testid="blocked-checkout-dialog"] [data-testid="operations"] [data-testid="operation-hook"]').waitFor();
          await testId(page, "blocked-checkout-save").click();
          await page.locator('[data-testid="blocked-checkout-message"] .message').waitFor();
          await page.mouse.move(0, 0);
          await page.waitForTimeout(QUIET);
        },
        after: async ({ page, samples }) => {
          fs.rmSync(path.join(samples.sandbox, HOLD_CHECKOUT), { force: true });
          await untilCount(page, '[data-testid="operations"] [data-testid="operation"]', 0);
          await testId(page, "blocked-checkout-cancel").click();
          await testId(page, "blocked-checkout-dialog").waitFor({ state: "hidden" });
        },
      },
      {
        // Commit and Push refused at its push: a checkout takes the Repository between the two, and waits on its hook. The commit
        // panel says the commit is made, and why the push was not started (#312). The step keeps the push's call from the core
        // until the checkout runs.
        shot: "89-commit-push-refused",
        run: async ({ page, samples }) => {
          await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("set_show_push_dialog_for_commit_and_push", { show: false }));
          await holdCall(page, "push_after_commit");
          await testId(page, "commit-message").fill("Retitle the FAQ");
          await testId(page, "commit-and-push-submit").click();
          await page.waitForFunction(() => window.__screenshotsSendHeld !== null);
          fs.writeFileSync(path.join(samples.sandbox, HOLD_CHECKOUT), "");
          await openBranchSelector(page);
          await selectorBranch(page, "local", "review/faq").click();
          await page.locator('[data-testid="operations"] [data-testid="operation-hook"]').waitFor();
          await page.evaluate(() => window.__screenshotsSendHeld());
          await testId(page, "commit-result").getByText("Committed, but not pushed.").waitFor();
          await page.mouse.move(0, 0);
          await page.waitForTimeout(QUIET);
        },
        after: async ({ page, samples }) => {
          fs.rmSync(path.join(samples.sandbox, HOLD_CHECKOUT), { force: true });
          await untilCount(page, '[data-testid="operations"] [data-testid="operation"]', 0);
          await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("set_show_push_dialog_for_commit_and_push", { show: true }));
        },
      },
      {
        // A tab closing with a commit from its commit panel under way: cancelled in its pre-commit hook, the commit ended while
        // the cancel's answer was held, so the panel shows no error yet and still says that it commits (#307). The tab closes
        // once the answer arrives, which ends the launch on the welcome screen.
        shot: "89-closing-tab-commit-held",
        run: async ({ page, samples }) => {
          fs.appendFileSync(path.join(samples.acmeDocs, "README.md"), "Ask the support team.\n");
          await changeRow(page, "README.md").waitFor();
          installHoldingPreCommit(samples.acmeDocs, path.join(samples.sandbox, HOLD_COMMIT));
          fs.writeFileSync(path.join(samples.sandbox, HOLD_COMMIT), "");
          await testId(page, "commit-message").fill("Say who to ask");
          await holdCancels(page, "commit_files");
          await testId(page, "commit-submit").click();
          await page.locator('[data-testid="operations"] [data-testid="operation-hook"]').waitFor();
          await testId(page, "project-tab-close").click();
          await testId(page, "close-tab-cancel-operations").click();
          await testId(page, "close-tab-dialog").waitFor({ state: "hidden" });
          await page.waitForFunction(() => window.__screenshotsCancelsSent > 0 && window.__screenshotsNotedAnswers > 0);
          await page.mouse.move(0, 0);
          await page.waitForTimeout(QUIET);
        },
        after: async ({ page, samples }) => {
          await releaseCancels(page);
          await testId(page, "project-tab").waitFor({ state: "detached" });
          fs.rmSync(path.join(samples.sandbox, HOLD_COMMIT), { force: true });
        },
      },
    ],
  },
  {
    // A Repository inside WSL, whose post-checkout hook waits on a file: gikli cannot cancel its checkout, which runs until the
    // steps let the hook go. The steps leave gikli with it still running, as the user can.
    name: "acme-wsl",
    project: (samples) => samples.wslDocs,
    // Made just before the launch, as WSL may stop while the earlier launches run, and take /tmp with it. It stops the run, saying
    // why, on a machine with no WSL with git.
    prepare: ({ samples }) => {
      samples.wslDocs = createWslDocs(samples.sandbox);
    },
    steps: [
      {
        // The question on closing a tab while a checkout that cannot be cancelled runs: keep the tab, or close it and leave the
        // checkout running.
        shot: "86-close-tab-question-wsl",
        run: async ({ page, samples }) => {
          await page.locator('[data-testid="repository-root"]').waitFor();
          await page.waitForFunction(() => document.querySelector('[data-testid="status-branch"]')?.textContent === "main");
          await untilChangesRead(page);
          fs.writeFileSync(path.join(samples.sandbox, HOLD_WSL_CHECKOUT), "");
          await openBranchSelector(page);
          await selectorBranch(page, "local", "feature/faq").click();
          await untilCount(page, '[data-testid="operations"] [data-testid="operation"]', 1);
          await testId(page, "project-tab-close").click();
          await testId(page, "close-tab-dialog").waitFor();
        },
      },
      {
        // An operation that can be cancelled beside it, which no real Project has (see emitCoreEvent): closing cancels that one
        // and leaves the checkout running.
        shot: "86-close-tab-question-wsl-mixed",
        run: async ({ page, samples }) => {
          await emitCoreEvent(page, "operationStarted", {
            id: MADE_UP_OPERATION,
            operation: { kind: "fetchAll", repository: { root: samples.wslDocs } },
            cancellable: true,
          });
          await untilCount(page, byTestId("close-tab-operation"), 2);
        },
        after: async ({ page }) => {
          await emitCoreEvent(page, "operationFinished", { id: MADE_UP_OPERATION });
          await untilCount(page, byTestId("close-tab-operation"), 1);
        },
      },
      {
        // The window closing asks about the same tab, with the same actions: the checkout goes on inside WSL after gikli closes.
        shot: "86-close-window-question-wsl",
        run: async ({ page }) => {
          await testId(page, "close-tab-keep").click();
          await testId(page, "close-tab-dialog").waitFor({ state: "hidden" });
          await closeWindow(page);
          await testId(page, "close-tab-dialog").waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "close-tab-keep").click();
          await testId(page, "close-tab-dialog").waitFor({ state: "hidden" });
        },
      },
      {
        // Close Tab: the tab is gone, the welcome screen shows, and the checkout, still running, shows in the window's own
        // Operation strip, with no Cancel, naming its Repository by its whole path.
        shot: "86-progress-wsl-checkout-left",
        run: async ({ page }) => {
          await testId(page, "project-tab-close").click();
          await testId(page, "close-tab-dialog").waitFor();
          await testId(page, "close-tab-cancel-operations").click();
          await testId(page, "close-tab-dialog").waitFor({ state: "hidden" });
          await testId(page, "welcome").waitFor();
          await untilCount(page, '[data-testid="window-operations"] [data-testid="operation"]', 1);
        },
      },
      {
        // The window's own operations in a window of the least size, with an operation in a Repository under a long path, which they name by
        // their whole path: the list they open breaks it only after a separator (#287). The operation is made up (see emitCoreEvent).
        shot: "86-progress-window-list-narrow",
        run: async ({ page, samples }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await emitCoreEvent(page, "operationStarted", {
            id: MADE_UP_OPERATION,
            operation: { kind: "fetchAll", repository: { root: path.join(samples.clones, "acme-web") } },
            cancellable: false,
          });
          await untilShown(page, 2);
          await footProgress(page, "operations-summary").click();
          await footProgress(page, "operations-list").waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.keyboard.press("Escape");
          await footProgress(page, "operations-list").waitFor({ state: "hidden" });
        },
      },
      {
        // The question on closing the window, in the same window, which lists the operations of the window's own strip
        // by their whole paths: each breaks only after a separator (#287).
        shot: "86-close-gikli-question-narrow",
        run: async ({ page }) => {
          await closeWindow(page);
          await testId(page, "close-tab-dialog").waitFor();
          await untilCount(page, byTestId("close-tab-operation"), 2);
          await page.waitForTimeout(QUIET);
        },
        after: async ({ page }) => {
          await testId(page, "close-tab-keep").click();
          await testId(page, "close-tab-dialog").waitFor({ state: "hidden" });
          await emitCoreEvent(page, "operationFinished", { id: MADE_UP_OPERATION });
          await untilShown(page, 1);
          await page.setViewportSize(VIEWPORT);
        },
      },
      {
        // The window closing, with no tab left and the checkout in the window's own strip: one last question before gikli closes.
        shot: "86-close-gikli-question",
        run: async ({ page }) => {
          await closeWindow(page);
          await testId(page, "close-tab-dialog").waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "close-tab-keep").click();
          await testId(page, "close-tab-dialog").waitFor({ state: "hidden" });
          await testId(page, "welcome").waitFor();
        },
      },
      {
        // Leaving gikli with the checkout still running, with nothing from outside: Close gikli closes the window.
        run: async ({ page, samples }) => {
          await closeWindow(page);
          await testId(page, "close-tab-dialog").waitFor();
          const closed = page.waitForEvent("close");
          await testId(page, "close-tab-cancel-operations").click();
          await closed;
          // Nothing holds the hook once gikli is gone.
          fs.rmSync(path.join(samples.sandbox, HOLD_WSL_CHECKOUT), { force: true });
        },
      },
    ],
  },
  {
    name: "long-history",
    project: (samples) => samples.longHistory,
    steps: [
      {
        // feature/archive forked from the second commit of a long main: its edge, longer than the log draws whole, is cut short
        // with an arrow at each end.
        shot: "90-log-long-edge-cut",
        run: async ({ page }) => {
          await page.locator('[data-testid="repository-root"]').waitFor();
          await openLog(page);
          await page.locator(`${byTestId("log-rows")} .log-arrow`).first().waitFor();
        },
      },
      {
        // The arrow of a cut edge hovered: gikli's tooltip says where it goes, not the system's.
        shot: "90-log-arrow-tooltip",
        run: async ({ page }) => {
          // The arrow is a stroke with no fill, with nothing at the centre of its box: the pointer goes to the tip of its head.
          const tip = await page.locator(`${byTestId("log-rows")} .log-arrow polyline`).first().evaluate((head) => {
            const { x, y } = head.points.getItem(1).matrixTransform(head.getScreenCTM());
            return { x, y };
          });
          await page.mouse.move(0, 0);
          await page.mouse.move(tip.x, tip.y);
          await page.locator("#tooltip").waitFor({ state: "visible" });
        },
        after: ({ page }) => leaveTooltip(page),
      },
      {
        // The other end of the same edge, at the bottom of the log: its arrow comes down into the commit it forked from.
        shot: "90-log-long-edge-cut-end",
        run: async ({ page }) => {
          await testId(page, "log-list").evaluate((list) => {
            list.scrollTop = list.scrollHeight;
          });
          await logRow(page, "Write the notes of 2026-02-01").waitFor();
          // The rows drawn are those in view and a few around them: the arrow to wait for is any but the one of feature/archive's tip.
          await page.waitForFunction(() =>
            [...document.querySelectorAll('[data-testid="log-row"]')].some(
              (row) => row.querySelector(".log-arrow") !== null && !row.textContent.includes("Archive the first notes"),
            ),
          );
        },
        after: async ({ page }) => {
          await testId(page, "log-list").evaluate((list) => {
            list.scrollTop = 0;
          });
        },
      },
      {
        // The last commit of a scrolled log, selected by the arrow key: the card does not cut its plate (#520).
        shot: "90-log-last-row-selected",
        run: async ({ page }) => {
          await testId(page, "log-list").evaluate((list) => {
            list.scrollTop = list.scrollHeight;
          });
          await selectCommit(page, "Write the notes of 2026-02-02");
          await page.keyboard.press("ArrowDown");
          await page.waitForFunction(() => document.querySelector('[data-testid="log-row"].lead')?.textContent.includes("Write the notes of 2026-02-01"));
          await untilLeadDetailsShown(page);
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "log-list").evaluate((list) => {
            list.scrollTop = 0;
          });
        },
      },
      {
        // Push with more commits than their third of the box holds: they scroll, over the files and the diff of the one selected.
        // The remote-tracking branch is moved back, as though the remote lacked the last twenty commits.
        shot: "57-push-dialog-many-commits",
        run: async ({ page, samples, git }) => {
          await git(samples.longHistory, "update-ref", "refs/remotes/origin/main", "main~20");
          await showChanges(page);
          await testId(page, "open-push").first().click();
          await untilCount(page, byTestId("push-commit"), 20);
          await testId(page, "push-file").first().waitFor();
          await untilPushDiffDrawn(page);
        },
        after: async ({ page, samples, git }) => {
          await closePushDialog(page);
          await git(samples.longHistory, "update-ref", "refs/remotes/origin/main", "main");
        },
      },
      {
        // Push with nothing to send: what says so takes the box of the commits, the files and the diff, and the dialog is as high
        // as it needs (#526).
        shot: "58-push-dialog-nothing-to-push",
        run: async ({ page }) => {
          await testId(page, "open-push").first().click();
          await untilEmpty(page, "push-nothing", "Nothing to push.");
        },
        after: ({ page }) => closePushDialog(page),
      },
      {
        // Push of a branch the remote does not have, with no commits of its own: the push creates it all the same (#526).
        shot: "58-push-dialog-new-branch-nothing-to-push",
        run: async ({ page, samples, git }) => {
          await git(samples.longHistory, "switch", "--quiet", "--create", "feature/index");
          await page.waitForFunction(() => document.querySelector('[data-testid="status-branch"]')?.textContent === "feature/index");
          await testId(page, "open-push").first().click();
          await untilEmpty(page, "push-nothing", "No new commits to push.");
        },
        after: async ({ page, samples, git }) => {
          await closePushDialog(page);
          await git(samples.longHistory, "switch", "--quiet", "main");
          await git(samples.longHistory, "branch", "--quiet", "--delete", "feature/index");
          await openLog(page);
        },
      },
      {
        // Push with files whose paths are longer than their column is wide: each wraps after a separator, its name in view.
        shot: "59-push-dialog-long-paths",
        run: async ({ page, samples }) => {
          switchToDeepFilesBranch(samples.longHistory, samples.gitconfig);
          await showChanges(page);
          await testId(page, "open-push").first().click();
          await untilCount(page, byTestId("push-commit"), 1);
          await untilCount(page, byTestId("push-file"), 2);
          await untilPushDiffDrawn(page);
        },
        after: async ({ page, samples, git }) => {
          await closePushDialog(page);
          await git(samples.longHistory, "switch", "--quiet", "main");
          await git(samples.longHistory, "branch", "--quiet", "--delete", "--force", DEEP_FILES_BRANCH);
          await openLog(page);
        },
      },
      {
        // A shallow Repository: the log marks where its history is cut, and offers to fetch the rest.
        shot: "91-log-history-cut",
        run: async ({ page, samples, git }) => {
          await git(samples.longHistory, "fetch", "--quiet", "--depth", "10", "origin");
          await testId(page, "log-refresh").click();
          await testId(page, "log-history-cut").waitFor();
          await testId(page, "log-history-cut-mark").first().waitFor();
          await untilLogRead(page);
        },
      },
      {
        // The mark of the cut hovered: what it says, in gikli's tooltip.
        shot: "91-log-history-cut-mark-tooltip",
        run: ({ page }) => hoverTooltip(page, testId(page, "log-history-cut-mark").first()),
        after: ({ page }) => leaveTooltip(page),
      },
      {
        // A search that nothing matches in that part of the history: the offer to fetch the rest stays over what the log says (#526).
        shot: "91-log-history-cut-no-match",
        run: async ({ page }) => {
          await testId(page, "log-search").fill("payments");
          await testId(page, "log-search").press("Enter");
          await untilEmpty(page, "log-message", "No commits match");
          await testId(page, "log-history-cut").waitFor();
        },
      },
    ],
  },
  {
    // A start with no folder given, after a close with two tabs open: the second, in front, is a Project whose folder is gone.
    name: "reopened tabs",
    project: () => undefined,
    prepare: ({ samples, config }) => {
      const tabs = [samples.acmeWeb, path.join(samples.clones, "acme-archive")];
      fs.mkdirSync(config, { recursive: true });
      fs.writeFileSync(path.join(config, "open-tabs.json"), JSON.stringify({ tabs, front: tabs[1] }));
    },
    steps: [
      {
        // The tab of a reopened Project that did not open, in its place after the other tab, acme-web, which opened at once and
        // marks its changes: why it did not open, and Try Again.
        shot: "97-project-not-opened",
        run: async ({ page }) => {
          await untilCount(page, byTestId("project-tab"), 2);
          await page.locator(`${byTestId("unopened-tab-reason")} .message`).filter({ visible: true }).waitFor();
          await untilCount(page, '[data-testid="project-tab-marker"][data-marker="notOpened"]', 1);
          // acme-web opened at once, out of view: its tab marks its uncommitted changes.
          await untilCount(page, '[data-testid="project-tab-marker"][data-marker="changes"]', 1);
          await page.mouse.move(0, 0);
        },
      },
      {
        // A start that takes long, as one whose Projects are on a WSL distribution that is off: with no tab yet, the welcome
        // screen shows, so the user can open a Project meanwhile. The page loads again with the opening of every Project held until
        // a step releases it.
        shot: "97-start-waiting",
        run: async ({ page }) => {
          await page.addInitScript(() => {
            const real = window.fetch;
            const held = [];
            window.isOpeningHeld = (folder) => held.some((each) => each.body.includes(folder));
            window.releaseOpening = (folder) => held.find((each) => each.body.includes(folder)).release();
            window.fetch = (input, init) => {
              if (!String(input).endsWith("/open_project")) {
                return real(input, init);
              }
              return new Promise((resolve) => held.push({ body: String(init.body), release: () => resolve(real(input, init)) }));
            };
          });
          await page.reload();
          await testId(page, "welcome").waitFor();
          await page.locator("#project-strip").waitFor({ state: "hidden" });
          await untilCount(page, byTestId("project-tab"), 0);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The tab that was not in front arrives first: it shows in the strip, and the welcome screen stays until the one in front
        // does, with why a folder the user opened meanwhile did not. That one then comes into view while Clone... is open: it
        // takes the reason with it, and closing the form leaves the focus on its tab.
        shot: "97-start-waiting-tab",
        run: async ({ page }) => {
          // The folder picker answers with a folder that does not exist, as if the user chose it.
          await page.evaluate(() => {
            const held = window.fetch;
            const headers = { "content-type": "application/json", "Tauri-Response": "ok" };
            window.fetch = (input, init) =>
              /dialog(%7C|\|)open$/i.test(String(input))
                ? Promise.resolve(new Response(JSON.stringify("C:\\gikli-no-such-folder"), { headers }))
                : held(input, init);
          });
          await testId(page, "welcome-open-folder").click();
          await page.waitForFunction(() => window.isOpeningHeld("gikli-no-such-folder"));
          await page.evaluate(() => window.releaseOpening("gikli-no-such-folder"));
          await page.locator("#welcome-messages .message").waitFor();
          await page.evaluate(() => window.releaseOpening("acme-web"));
          await untilCount(page, byTestId("project-tab"), 1);
          await page.locator("#project-strip").waitFor();
          await testId(page, "welcome").waitFor();
          await page.locator("#welcome-messages .message").waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "welcome-clone").press("Enter");
          await testId(page, "clone-url").waitFor();
          await page.evaluate(() => window.releaseOpening("acme-archive"));
          await untilCount(page, byTestId("project-tab"), 2);
          await testId(page, "welcome").waitFor({ state: "hidden" });
          await page.locator(".message", { hasText: "gikli-no-such-folder" }).filter({ visible: true }).waitFor();
          await page.keyboard.press("Escape");
          await testId(page, "clone-url").waitFor({ state: "hidden" });
          await page.waitForFunction(() => document.activeElement?.getAttribute("aria-selected") === "true");
        },
      },
    ],
  },
  {
    // The buttons gikli answers with: in a warning, in a failure and in a notification. Each step leaves what the next one needs.
    name: "acme-shop",
    project: (samples) => samples.acmeShop,
    steps: [
      {
        // A commit that fails for a reason gikli explains and acts on, in the commit panel: what went wrong, what to do next and
        // Remove the Lock… under them (#530).
        // The error stays in the panel until the next commit, which the next scene starts.
        shot: "63-commit-index-locked",
        run: async ({ page, samples }) => {
          await page.locator('[data-testid="repository-root"]').waitFor();
          await changeRow(page, "src/cart.ts").waitFor();
          await changeRow(page, "src/cart.ts").locator(byTestId("commit-tick")).check();
          await testId(page, "commit-message").fill("Add the total of the cart");
          fs.writeFileSync(path.join(samples.acmeShop, ".git", "index.lock"), "");
          await page.waitForTimeout(QUIET);
          await holdCommandsBut(page, ["commit_warning", "commit_files"]);
          await testId(page, "commit-submit").click();
          await page.locator(`${byTestId("commit-result")} ${byTestId("failure-action")}[data-action="removeIndexLock"]`).waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page, samples }) => {
          await page.evaluate(() => window.__screenshotsSendHeld());
          fs.rmSync(path.join(samples.acmeShop, ".git", "index.lock"));
          await testId(page, "commit-message").fill("");
          await changeRow(page, "src/cart.ts").locator(byTestId("commit-tick")).uncheck();
          await testId(page, "refresh-changes").click();
          await untilChangesRead(page);
        },
      },
      {
        // Committing on a detached HEAD warns first, with Cancel and Commit Anyway in one row.
        shot: "62-commit-warning-detached",
        run: async ({ page, samples, git }) => {
          await git(samples.acmeShop, "switch", "--quiet", "--detach");
          await page.waitForFunction(() => document.querySelector('[data-testid="status-branch"]')?.textContent?.startsWith("Detached HEAD at "));
          await changeRow(page, "src/cart.ts").locator(byTestId("commit-tick")).check();
          await testId(page, "commit-message").fill("Add the total of the cart");
          await testId(page, "commit-submit").click();
          await testId(page, "commit-warning").waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page, samples, git }) => {
          await testId(page, "commit-warning-cancel").click();
          await testId(page, "commit-warning").waitFor({ state: "hidden" });
          await testId(page, "commit-message").fill("");
          await changeRow(page, "src/cart.ts").locator(byTestId("commit-tick")).uncheck();
          await git(samples.acmeShop, "switch", "--quiet", "main");
          await page.waitForFunction(() => document.querySelector('[data-testid="status-branch"]')?.textContent === "main");
          await untilChangesRead(page);
        },
      },
      {
        // Only an untracked file is in the way of the checkout: the dialog has nothing to offer but to close.
        shot: "60-blocked-checkout-untracked",
        run: async ({ page }) => {
          await openBranchSelector(page);
          await selectorBranch(page, "local", "feature/receipts").click();
          await testId(page, "blocked-checkout-dialog").waitFor();
        },
        after: async ({ page }) => {
          await testId(page, "blocked-checkout-cancel").click();
          await testId(page, "blocked-checkout-dialog").waitFor({ state: "hidden" });
          await closeBranchSelector(page);
        },
      },
      {
        // A failure gikli can explain and act on: the lock a git left behind, with Remove Lock under why.
        shot: "06-add-failed-index-lock",
        run: async ({ page, samples }) => {
          await untilChangesRead(page);
          fs.writeFileSync(path.join(samples.acmeShop, ".git", "index.lock"), "");
          // gikli offers to remove the lock only while no git runs in the Repository: the reads the lock starts end first, and
          // those that would start while the core looks for one wait.
          await page.waitForTimeout(QUIET);
          await openContextMenu(page, changeRow(page, "docs/receipts.md"), "change-menu");
          await holdCommandsBut(page, ["add_files"]);
          await testId(page, "add-to-git").click();
          await page.locator('[data-testid="failure-action"][data-action="removeIndexLock"]').waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // The question Remove the Lock… asks first: it loses nothing, so its action is no danger.
        shot: "06-remove-lock-question",
        run: async ({ page }) => {
          await page.locator('[data-testid="failure-action"][data-action="removeIndexLock"]').click();
          await untilAsked(page, "removeIndexLock");
        },
        after: async ({ page, samples }) => {
          await cancelQuestion(page);
          await page.evaluate(() => window.__screenshotsSendHeld());
          fs.rmSync(path.join(samples.acmeShop, ".git", "index.lock"));
          await testId(page, "refresh-changes").click();
          await untilChangesRead(page);
          // A read of the changes leaves the error where it is.
          await page.locator(`${byTestId("action-messages")} ${byTestId("dismiss-notification")}`).click();
        },
      },
      {
        // Deleting a branch that follows a remote one offers to delete that one too: a loss, so its button is red.
        shot: "43-branch-deleted-remote-offer",
        run: async ({ page }) => {
          await openLog(page);
          await testId(page, "log-delete-branches").click();
          await page.locator('[data-testid="delete-branches-branch"][data-name="fix/typo"]').check();
          await testId(page, "delete-branches-delete").click();
          await testId(page, "delete-branches").waitFor({ state: "hidden" });
          await page.locator('[data-testid="notification-action"][data-action="deleteRemoteBranch"]').waitFor();
          await untilLogRead(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same with forced colors emulated: both actions have an edge, and the × none (#523).
        shot: "43-branch-deleted-remote-offer",
        forcedColors: true,
        run: async () => {},
      },
      {
        // The question the notification asks before it deletes the remote branch.
        shot: "43-delete-remote-branch-question",
        run: async ({ page }) => {
          await page.locator('[data-testid="notification-action"][data-action="deleteRemoteBranch"]').click();
          await untilAsked(page, "deleteRemoteBranch");
        },
        after: async ({ page }) => {
          await cancelQuestion(page);
          await testId(page, "dismiss-notification").click();
          await untilCount(page, byTestId("notification"), 0);
          await leaveLog(page);
        },
      },
      {
        // A popped stash that stops on a conflict is kept, and its notification offers to drop it: a loss, so its button is red.
        shot: "52-stash-kept-notification",
        run: async ({ page }) => {
          await testId(page, "open-stashes").click();
          await testId(page, "stashes-unstash").click();
          await testId(page, "unstash-dialog-pop").click();
          await testId(page, "conflicts-close").click();
          await testId(page, "conflicts").waitFor({ state: "hidden" });
          await showChanges(page);
          await page.locator('[data-testid="notification"][data-kind="stashKept"]').waitFor();
          await untilChangesRead(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The question Drop Stash… asks first, as Drop in the Stashes.
        shot: "52-drop-kept-stash-question",
        run: async ({ page }) => {
          await page.locator('[data-testid="notification-action"][data-action="dropStash"]').click();
          await untilAsked(page, "dropStash");
        },
        after: ({ page }) => cancelQuestion(page),
      },
    ],
  },
  {
    // Files with every status, in every list that shows them with its sign (#521).
    name: "acme-catalog",
    project: (samples) => samples.acmeCatalog,
    steps: [
      {
        // Every status at once, a moved and a copied file with where they came from.
        shot: "01-changes-every-status",
        run: async ({ page }) => {
          await page.locator('[data-testid="repository-root"]').waitFor();
          await untilChangesRead(page);
          await pressToggle(page, "show-ignored-files", true);
          await testId(page, "ignored-files").waitFor();
          await untilChangesRead(page);
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same with forced colors emulated: the signs in the colour of the text, told apart by their shapes.
        shot: "01-changes-every-status",
        forcedColors: true,
        run: async () => {},
      },
      {
        // A long path with its status: its name, its folders under it, and its status at the foot.
        shot: "01-changes-long-path-tooltip",
        run: ({ page }) => hoverTooltip(page, changeRow(page, CATALOG_LONG_FILE).locator(".change-path")),
      },
      {
        // The same with forced colors emulated: the tooltip keeps an edge.
        shot: "01-changes-long-path-tooltip",
        forcedColors: true,
        run: async () => {},
        after: ({ page }) => leaveTooltip(page),
      },
      {
        // A renamed file: where it came from, after its status.
        shot: "01-changes-renamed-tooltip",
        run: ({ page }) => hoverTooltip(page, page.locator('[data-testid="change"][data-status="renamed"] .change-path').first()),
        after: ({ page }) => leaveTooltip(page),
      },
      {
        // A moved file as the lead, and a deleted one selected with it: their signs, paths and details in the colour of each plate.
        shot: "01-changes-lead-moved",
        run: async ({ page }) => {
          await changeRow(page, "src/legacy/coupon.ts").click();
          await changeRow(page, "docs/contributing-guide.md").click({ modifiers: ["Control"] });
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same with forced colors emulated: what the selected rows hold in HighlightText, signs included.
        shot: "01-changes-lead-moved",
        forcedColors: true,
        run: async () => {},
      },
      {
        // A deleted file as the lead: struck through, in the colour of the card.
        shot: "01-changes-lead-deleted",
        run: async ({ page }) => {
          await changeRow(page, "src/legacy/coupon.ts").click();
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // A file in conflict as the lead: its path at 600, in the colour of the card like any other.
        shot: "01-changes-conflict-selected",
        run: async ({ page }) => {
          await changeRow(page, "config.yml").click();
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // Not grouped by folder: the folders of each path in the muted ink, its name in ink, and both in the colour of the card on the
        // lead, a deleted file.
        shot: "02-changes-every-status-flat",
        run: async ({ page }) => {
          await pressToggle(page, "group-by-folder", false);
          await untilChangesRead(page);
          await untilCount(page, `${byTestId("changes")} .folder-name`, 0);
          await changeRow(page, "src/legacy/coupon.ts").click();
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(0, 0);
        },
      },
      {
        // At the least size: the details go first, then the folders from their start, and the name last.
        shot: "02-changes-every-status-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await changeRow(page, CATALOG_LONG_FILE).evaluate((row) => row.scrollIntoView({ block: "center" }));
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.setViewportSize(VIEWPORT);
          await pressToggle(page, "group-by-folder", true);
          await untilChangesRead(page);
        },
      },
      {
        // Rollback of files of several statuses: each path whole, wrapping after a separator, its details after it.
        shot: "05-rollback-form-every-status",
        run: async ({ page }) => {
          await changeRow(page, ".gitignore").click();
          for (const file of [
            "docs/contributing-guide.md",
            "src/components/card.ts",
            "src/components/product-card.ts",
            CATALOG_LONG_FILE,
            "src/components/recommendations/recommended-product-discount-badge.ts",
            "src/legacy/coupon.ts",
          ]) {
            await changeRow(page, file).click({ modifiers: ["Control"] });
          }
          await openContextMenu(page, changeRow(page, ".gitignore"), "change-menu");
          await testId(page, "rollback-changes").click();
          await testId(page, "rollback-file").first().waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "rollback-cancel").click();
          await testId(page, "rollback-form").waitFor({ state: "hidden" });
        },
      },
      {
        // The conflicts dialog with a long path, whose last name is on the line of its buttons or over it.
        shot: "71-conflicts-dialog-long-path",
        run: async ({ page }) => {
          await testId(page, "resolve-conflicts").click();
          await untilCount(page, byTestId("conflict"), 2);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same at the least width of the window.
        shot: "71-conflicts-dialog-narrow",
        run: async ({ page }) => {
          await page.setViewportSize({ width: LEAST_VIEWPORT.width, height: VIEWPORT.height });
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await page.setViewportSize(VIEWPORT);
          await testId(page, "conflicts-close").click();
          await testId(page, "conflicts").waitFor({ state: "hidden" });
        },
      },
      {
        // The files a merge commit would leave out, once its conflicts are resolved: with their signs, a moved one among them.
        shot: "62-commit-merge-leaves-out",
        run: async ({ page, samples, git }) => {
          await git(samples.acmeCatalog, "add", "--", "config.yml", "src/components/recommendations/recommended-products-request.ts");
          await testId(page, "conflicts-group").waitFor({ state: "detached" });
          await untilChangesRead(page);
          for (const file of ["docs/contributing-guide.md", "src/legacy/coupon.ts", CATALOG_LONG_FILE]) {
            await changeRow(page, file).locator(byTestId("commit-tick")).uncheck();
          }
          await testId(page, "commit-message").fill("Merge branch 'feature/tls'");
          await testId(page, "commit-submit").click();
          await testId(page, "commit-merge-check-file").first().waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "commit-merge-check-cancel").click();
          await testId(page, "commit-merge-check").waitFor({ state: "hidden" });
        },
      },
      {
        // The files of a commit that moves one, as a tree.
        shot: "33-log-commit-moved-file",
        run: async ({ page }) => {
          await openLog(page);
          await selectCommit(page, "Move the price tag beside the cart");
          await page.locator('[data-testid="log-changes-content"] .change[data-status="renamed"]').waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same as a list: a path too long for the card keeps its name, and loses the start of its folders.
        shot: "33-log-commit-moved-file-flat",
        run: async ({ page }) => {
          await testId(page, "log-changes-grouping").click();
          await untilCount(page, '[data-testid="log-changes-content"] .folder-name', 0);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The history of that file: it at 600 among the files of the commit, with where it came from.
        shot: "46-file-history-moved-file",
        run: async ({ page }) => {
          await page.locator('[data-testid="log-changes-content"] .change[data-status="renamed"] [data-testid="show-file-history"]').click();
          await untilCount(page, byTestId("file-history-affected-file"), 5);
          await page.locator('[data-testid="file-history-preview"] .cm-mergeView').waitFor();
          await page.mouse.move(0, 0);
        },
        after: async ({ page }) => {
          await testId(page, "file-history-close").click();
          await testId(page, "file-history").waitFor({ state: "hidden" });
          await testId(page, "log-changes-grouping").click();
          await page.locator('[data-testid="log-changes-content"] .folder-name').first().waitFor();
        },
      },
      {
        // The files of a stash that moves one, in their narrow column, with that one as the lead.
        shot: "51-stashes-moved-file",
        run: async ({ page }) => {
          await testId(page, "open-stashes").click();
          await page.locator('[data-testid="stashes-file"][data-status="renamed"]').click();
          await page.locator('[data-testid="stashes-preview"] .cm-mergeView').waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // Push of the commit that moves a file: each path whole in its narrow column, its lines lined up after the sign.
        shot: "54-push-dialog-moved-file",
        run: async ({ page }) => {
          await showChanges(page);
          await testId(page, "open-push").first().click();
          await untilCount(page, byTestId("push-file"), 5);
          await untilPushDiffDrawn(page);
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => closePushDialog(page),
      },
    ],
  },
  {
    name: "acme-orders",
    project: (samples) => samples.acmeOrders,
    steps: [
      {
        // Many stashes, the first open with its files under it and the diff of the one selected, under the name of the stash.
        shot: "51-stashes-many",
        run: async ({ page }) => {
          await testId(page, "open-stashes").click();
          await stashFile(page, ORDERS_FILE).click();
          await untilStashDiff(page, ORDERS_FILE);
          await page.mouse.move(0, 0);
        },
      },
      {
        // A stash of many files, scrolled: its row stays at the top of the list.
        shot: "51-stashes-many-files",
        run: async ({ page }) => {
          await testId(page, "stashes-row").nth(2).click();
          await untilCount(page, byTestId("stashes-file"), ORDERS_LOCALES + 1);
          await page.locator('[data-testid="stashes-preview"] .cm-mergeView').waitFor();
          await testId(page, "stashes-list").hover();
          await page.mouse.wheel(0, 600);
          await page.mouse.move(0, 0);
        },
      },
      {
        // A message past the three lines of the head, on a branch with a long name, and a long path: each cut with an ellipsis.
        shot: "51-stashes-long-message",
        run: async ({ page }) => {
          await testId(page, "stashes-list").evaluate((list) => (list.scrollTop = 0));
          await testId(page, "stashes-row").nth(3).click();
          await untilCount(page, byTestId("stashes-file"), 2);
          await page.locator('[data-testid="stashes-preview"] .cm-mergeView').waitFor();
          await page.mouse.move(0, 0);
        },
      },
      {
        // The list scrolled to its end, the last stash, which has no message, open there.
        shot: "51-stashes-list-scrolled",
        run: async ({ page }) => {
          await testId(page, "stashes-row").last().click();
          await untilCount(page, byTestId("stashes-file"), 1);
          await page.locator('[data-testid="stashes-preview"] .cm-mergeView').waitFor();
          await testId(page, "stashes-list").evaluate((list) => (list.scrollTop = list.scrollHeight));
          await page.mouse.move(0, 0);
        },
      },
      {
        // An action that failed, as git cannot take the lock of the stashes: why, on the ground, above both cards.
        shot: "51-stashes-action-failed",
        run: async ({ page, samples }) => {
          await testId(page, "stashes-list").evaluate((list) => (list.scrollTop = 0));
          await testId(page, "stashes-row").first().click();
          await stashFile(page, ORDERS_FILE).click();
          await untilStashDiff(page, ORDERS_FILE);
          fs.writeFileSync(path.join(samples.acmeOrders, ".git", "refs", "stash.lock"), "");
          await testId(page, "stashes-drop").click();
          await untilAsked(page, "dropStash");
          await testId(page, "question-confirm").click();
          await page.locator(`${byTestId("stashes-message")} .message`).waitFor();
          await untilStashDiff(page, ORDERS_FILE);
          await page.mouse.move(0, 0);
        },
        after: async ({ page, samples }) => {
          fs.rmSync(path.join(samples.acmeOrders, ".git", "refs", "stash.lock"));
          await testId(page, "stashes-refresh").click();
          await page.locator(`${byTestId("stashes-message")} .message`).waitFor({ state: "detached" });
          await untilStashDiff(page, ORDERS_FILE);
        },
      },
      {
        // The keyboard's focus on the row of a stash.
        shot: "51-stashes-focus-stash",
        run: async ({ page }) => {
          await testId(page, "stashes-row").first().click();
          await page.keyboard.press("ArrowDown");
          await page.keyboard.press("ArrowUp");
          // A stash chosen again shows its first file, which git did not track.
          await untilStashDiff(page, "src/api/cache.ts");
          await page.mouse.move(0, 0);
        },
      },
      {
        // The keyboard's focus on a file of it, which Right and then Down went to.
        shot: "51-stashes-focus-file",
        run: async ({ page }) => {
          await page.keyboard.press("ArrowRight");
          await page.keyboard.press("ArrowDown");
          await untilStashDiff(page, "src/api/orders.ts");
          await page.mouse.move(0, 0);
        },
      },
      {
        // The same with Windows' forced-colors mode emulated: the lead, the open stash, its line and the focus keep their marks.
        shot: "51-stashes-many",
        forcedColors: true,
        run: ({ page }) => page.mouse.move(0, 0),
      },
    ],
  },
  {
    // Merges of every kind the graph of the Log draws (#547).
    name: "acme-releases",
    project: (samples) => samples.acmeReleases,
    steps: [
      {
        // Merges as dots, HEAD on one as a ring around a dot, one of three parents, and two on neighbouring lanes.
        shot: "98-log-merge-stations",
        run: async ({ page }) => {
          await page.locator('[data-testid="repository-root"]').waitFor();
          await openLog(page);
          await untilCount(page, byTestId("log-row"), 16);
          await page.mouse.move(0, 0);
        },
      },
      {
        // The pointer on the station of a merge: its tooltip says what it is.
        shot: "98-log-merge-tooltip",
        run: ({ page }) => hoverMerge(page, "Merge branch 'release/2.0'"),
        after: ({ page }) => page.mouse.move(0, 0),
      },
      {
        // The pointer on the button of a merge that hides commits: the ground behind it, and what a click does.
        shot: "98-log-merge-button-hover",
        run: async ({ page }) => {
          await collapseMergeFromMenu(page, "Merge branch 'feature/login'");
          await hoverMerge(page, "Merge branch 'feature/login'");
        },
      },
      {
        // The same with forced colors emulated: a line around the button in place of its ground. The tooltip, which would show in one
        // theme alone, is dismissed.
        shot: "98-log-merge-button-hover",
        forcedColors: true,
        run: async ({ page }) => {
          await hoverMerge(page, "Merge branch 'feature/login'");
          await dismissTooltip(page);
        },
      },
      {
        // A collapsed merge whose branch is kept hides nothing: it is drawn as any other merge, with no button.
        shot: "98-log-merge-hides-nothing",
        run: ({ page }) => collapseMergeFromMenu(page, "Merge branch 'release/2.0'"),
      },
      {
        // HEAD on a merge that hides commits: the square filled in its lane, beside one with no HEAD.
        shot: "98-log-merge-head-collapsed",
        run: ({ page }) => collapseMergeFromMenu(page, "Merge branch 'feature/coupons'"),
      },
      {
        // Every merge collapsed: a square on those with a parent the log does not show, the one of three parents among them.
        shot: "98-log-merges-all-collapsed",
        run: async ({ page }) => {
          await testId(page, "log-collapse-all").click();
          await page.waitForFunction(() => document.querySelector('[data-testid="log-collapse-all"]')?.getAttribute("aria-pressed") === "true");
          await untilLogRead(page);
          await page.mouse.move(0, 0);
        },
      },
      { shot: "98-log-merges-all-collapsed", forcedColors: true, run: async () => {} },
      {
        // A text search draws no lines and ignores collapsed merges: each merge a dot, or the ring and dot where HEAD is.
        shot: "98-log-merges-search",
        run: async ({ page }) => {
          await testId(page, "log-search").fill("Merge");
          await testId(page, "log-search").press("Enter");
          await untilCount(page, byTestId("log-row"), 5);
          await untilLogRead(page);
        },
      },
      {
        // - on the merge selected collapses it as its menu does: it stays selected, and the list keeps the focus (#546).
        shot: "98-log-merge-key-collapsed",
        run: async ({ page }) => {
          await testId(page, "log-search").fill("");
          await testId(page, "log-expand-all").and(page.locator(":not([aria-disabled])")).click();
          await untilLogRead(page);
          await selectCommit(page, "Merge branch 'feature/login'");
          await pressMergeKey(page, "-", "Merge branch 'feature/login'", true);
        },
      },
      {
        // + on it then expands it, and its commits come back.
        shot: "98-log-merge-key-expanded",
        run: ({ page }) => pressMergeKey(page, "+", "Merge branch 'feature/login'", false),
      },
    ],
  },
  {
    // A Repository just made, with no commits (#526).
    name: "new-app",
    project: (samples) => samples.newApp,
    steps: [
      {
        shot: "13-branch-selector-no-branches",
        run: async ({ page }) => {
          await page.locator('[data-testid="repository-root"]').waitFor();
          await untilChangesRead(page);
          await testId(page, "status-branch").first().click();
          await untilEmpty(page, "branch-selector-groups", "No branches yet.");
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => closeBranchSelector(page),
      },
      {
        shot: "53-pull-dialog-no-remote",
        run: async ({ page }) => {
          await testId(page, "open-pull").first().click();
          await untilEmpty(page, "pull-message", "No remote to pull from.");
        },
        after: async ({ page }) => {
          await testId(page, "pull-cancel").click();
          await testId(page, "pull-dialog").waitFor({ state: "hidden" });
        },
      },
      {
        shot: "30-log-no-commits",
        run: async ({ page }) => {
          await testId(page, "open-log").click();
          await untilEmpty(page, "log-message", "No commits yet.");
          await page.mouse.move(0, 0);
        },
      },
      {
        shot: "51-stashes-no-commits",
        run: async ({ page }) => {
          await testId(page, "open-stashes").click();
          await untilEmpty(page, "stashes-list-message", "This Repository cannot stash yet.");
          await page.mouse.move(0, 0);
        },
      },
      {
        // Delete Branches with the current branch alone, once it has its first commit.
        shot: "42-delete-branches-none",
        run: async ({ page, samples }) => {
          commitFirstOfNewApp(samples);
          await openLog(page);
          await testId(page, "log-delete-branches").click();
          await untilEmpty(page, "delete-branches-message", "No other local branch to delete.");
        },
        after: async ({ page }) => {
          await testId(page, "delete-branches-cancel").click();
          await testId(page, "delete-branches").waitFor({ state: "hidden" });
        },
      },
      {
        // The history of a file no commit of the current branch holds: the card of the revision goes, and the list takes the width.
        shot: "45-file-history-no-commits",
        run: async ({ page, samples, git }) => {
          fs.writeFileSync(path.join(samples.newApp, "new.ts"), "export {};\n");
          await git(samples.newApp, "add", "new.ts");
          await showChanges(page);
          await openContextMenu(page, changeRow(page, "new.ts"), "change-menu");
          await testId(page, "show-file-history").filter({ visible: true }).first().click();
          await untilEmpty(page, "file-history-message", "No commit of the current branch changed this file.");
          await page.mouse.move(0, 0);
        },
      },
    ],
  },
  {
    // A Project whose folder belongs to someone else, as git is told it does: git refuses it until the user trusts it.
    name: "untrusted folder",
    project: (samples) => samples.acmeShop,
    env: { GIT_TEST_ASSUME_DIFFERENT_OWNER: "1" },
    steps: [
      {
        // The question Trust This Folder… asks first: it loses nothing, so its action is no danger.
        shot: "08-trust-folder-question",
        run: async ({ page }) => {
          await page.locator('[data-testid="failure-action"][data-action="trustFolder"]').first().click();
          await untilAsked(page, "trustFolder");
        },
        after: ({ page }) => cancelQuestion(page),
      },
    ],
  },
  {
    // The Repository selector in the Project tab, with names longer than it shows (#559).
    name: "wide names",
    project: (samples) => samples.wideNames,
    steps: [
      {
        // One tab, one Repository added and one found: both names cut, with the count of the one found.
        shot: "99-repository-tab-found",
        run: async ({ page }) => {
          await addRepository(page, WIDE_REPOSITORY);
          await untilChangesRead(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // Both added, the one of the long name in view: the tooltip of the selector says it whole.
        shot: "99-repository-tab-tooltip",
        run: async ({ page }) => {
          await addRepository(page, "checkout");
          await chooseRepository(page, WIDE_REPOSITORY);
          await untilChangesRead(page);
          await shownTestId(page, "repository-selector-button").hover();
          await page.locator(".tooltip-card, .tooltip").filter({ hasText: WIDE_REPOSITORY }).waitFor();
        },
        after: ({ page }) => page.mouse.move(0, 0),
      },
      {
        // A long path at 800 px: its folders are cut from their start and the name of the Repository shows whole (#568).
        shot: "69-changes-long-path-800",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // The keyboard's focus on the selector, a stop after the tab: its ring whole in the row.
        shot: "99-repository-tab-focused",
        run: async ({ page }) => {
          await page.locator('[data-testid="project-tab-choose"][aria-selected="true"]').focus();
          await page.keyboard.press("Tab");
        },
      },
      {
        // The same with forced colors: the hairline before the selector stays.
        shot: "99-repository-tab-focused",
        forcedColors: true,
        run: async () => {},
        after: ({ page }) => page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur()),
      },
      {
        // A merge half done, stopped on a conflict, at 800 x 520: the banner fits beside the title, which no selector pushes.
        shot: "99-repository-tab-merge",
        run: async ({ page, samples, git }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          // The merge fails on its conflict, which is what leaves it half done.
          await git(path.join(samples.wideNames, WIDE_REPOSITORY), "merge", "--no-commit", "--no-ff", "topic").catch(() => {});
          await shownTestId(page, "operation-banner").waitFor();
          await untilChangesRead(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        shot: "99-repository-tab-merge-log",
        run: async ({ page }) => {
          await testId(page, "open-log").click();
          await testId(page, "log-row").filter({ visible: true }).first().waitFor();
          await untilShownLogRead(page);
          await page.mouse.move(0, 0);
        },
        after: async ({ page, samples, git }) => {
          await git(path.join(samples.wideNames, WIDE_REPOSITORY), "merge", "--abort");
          // The first Repository of the list is out of view, and its changes hidden.
          await testId(page, "nav-changes").click();
          await untilCount(page, byTestId("operation-banner"), 0);
          await untilChangesRead(page);
          await page.setViewportSize(VIEWPORT);
        },
      },
      {
        // One tab in the window at its least size: it takes the row, both names cut, the selector and close button whole.
        shot: "99-repository-tab-least-size",
        run: async ({ page }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // The row full at 800 px: the tab in view whole at the end, the others narrowed, and the button of those hidden.
        shot: "99-repository-tab-row-full",
        run: async ({ page, samples, launchAgain }) => {
          // Opened one at a time, so that each takes its tab before the next one is asked for.
          let tabs = 1;
          for (const folder of [samples.acmeWeb, samples.conflictDemo, samples.newApp, samples.acmeReleases]) {
            await launchAgain([folder]);
            tabs += 1;
            await untilCount(page, byTestId("project-tab"), tabs);
          }
          await page.setViewportSize(LEAST_VIEWPORT);
          await chooseProjectTab(page, samples.wideNames);
          await shownTestId(page, "tab-overflow").waitFor();
          await untilChangesRead(page);
          await page.mouse.move(0, 0);
        },
      },
      {
        // Another tab in view: the one with the selector gives it up and shows its Project alone, so the row holds them all again.
        shot: "99-repository-tab-other-in-view",
        run: async ({ page, samples }) => {
          await page.setViewportSize(LEAST_VIEWPORT);
          await chooseProjectTab(page, samples.acmeReleases);
          await untilChangesRead(page);
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
      {
        // The least room the names get: the row full at the least size, with a count of each kind in the selector.
        shot: "99-repository-tab-counts-least-size",
        run: async ({ page, samples, git, launchAgain }) => {
          const found = path.join(samples.wideNames, "reports");
          const gone = path.join(samples.wideNames, "search");
          for (const folder of [found, gone]) {
            fs.mkdirSync(folder);
            await git(folder, "init", "--quiet");
          }
          await git(gone, ...WHO, "commit", "--quiet", "--allow-empty", "--message", "Start the search");
          await launchAgain([samples.wideNames]);
          await shownTestId(page, "repository-selector-count").waitFor();
          await addRepository(page, "search");
          await chooseRepository(page, WIDE_REPOSITORY);
          fs.rmSync(path.join(gone, ".git"), { recursive: true, force: true });
          await launchAgain([samples.wideNames]);
          await shownTestId(page, "repository-selector-invalid-count").waitFor();
          await page.setViewportSize(LEAST_VIEWPORT);
          await untilChangesRead(page);
          await page.mouse.move(0, 0);
        },
        after: ({ page }) => page.setViewportSize(VIEWPORT),
      },
    ],
  },
];
