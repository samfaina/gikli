// What a Project tab does with what its actions, its dialogs, its branch selector and its events end with, as it closes, stays or
// opens again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { dialogOpenings, modalShowing, stripHolder, tabLifecycle } from "./tab-lifecycle.ts";

/** A tab whose close is under way, its operations being cancelled, until `answer` ends it. */
function closingTab() {
  const tab = tabLifecycle();
  let answer: (closes: boolean) => void = () => {};
  const asked = new Promise<boolean>((resolve) => (answer = resolve));
  let cancelling = true;
  const closed = tab.requestClose({
    ready: async () => true,
    running: () => (cancelling ? [{ id: 1, cancellable: true }] : []),
    ask: async () => true,
    leave: () => {},
    cancel: async () => {
      cancelling = !(await asked);
      if (cancelling) {
        throw new Error("the cancel failed");
      }
    },
    failed: () => {},
    remove: () => tab.closed(),
  });
  return {
    tab,
    /** Ends the close: the tab closes, or stays as its cancel failed. */
    async end(closes: boolean): Promise<boolean> {
      answer(closes);
      return closed;
    },
  };
}

/** Lets a close go on as far as it can without an answer. */
const idle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe("what an action ends with", () => {
  it("applies at once while the tab is open, with no wait in which the tab could close", () => {
    const tab = tabLifecycle();
    const done: string[] = [];

    tab.whenOpen(() => done.push("applied"));
    done.push("after");

    assert.deepEqual(done, ["applied", "after"]);
  });

  it("is dropped once the tab closed", () => {
    const tab = tabLifecycle();
    tab.closed();
    const done: string[] = [];

    tab.whenOpen(
      () => done.push("applied"),
      () => done.push("dropped"),
    );

    assert.deepEqual(done, ["dropped"]);
    assert.equal(tab.isClosed(), true);
  });

  it("waits while the tab is closing, and applies in the order it ended once the tab stays", async () => {
    const { tab, end } = closingTab();
    await idle();
    const done: string[] = [];
    tab.whenOpen(() => done.push("first"));
    tab.whenOpen(() => done.push("second"));
    assert.deepEqual(done, []);

    assert.equal(await end(false), false);

    assert.deepEqual(done, ["first", "second"]);
  });

  it("waits while the tab is closing, and is dropped when it closes", async () => {
    const { tab, end } = closingTab();
    await idle();
    const done: string[] = [];
    tab.whenOpen(
      () => done.push("applied"),
      () => done.push("dropped"),
    );

    assert.equal(await end(true), true);

    assert.deepEqual(done, ["dropped"]);
  });

  it("applies while the close saves the edits or asks, as no operation is being cancelled yet", async () => {
    const tab = tabLifecycle();
    const done: string[] = [];
    void tab.requestClose({
      ready: async () => true,
      running: () => [{ id: 1, cancellable: true }],
      ask: () => new Promise<boolean>(() => {}),
      leave: () => {},
      cancel: async () => {},
      failed: () => {},
      remove: () => {},
    });
    tab.whenOpen(() => done.push("while saving"));
    await idle();

    tab.whenOpen(() => done.push("while asking"));

    assert.deepEqual(done, ["while saving", "while asking"]);
  });
});

describe("the reads of a tab", () => {
  it("run at once while the tab is open, each time asked", () => {
    const tab = tabLifecycle();
    let reads = 0;

    tab.read("api", "status", () => (reads += 1));
    tab.read("api", "status", () => (reads += 1));

    assert.equal(reads, 2);
  });

  it("asked while closing run once per Repository and view when the tab stays, after the results in the order they ended", async () => {
    const { tab, end } = closingTab();
    await idle();
    const done: string[] = [];
    const read = (root: string, view: "changes" | "status") => tab.read(root, view, () => done.push(`${view} of ${root}`));
    // A build writes many files, a dialog's action ends, more files change.
    read("api", "changes");
    read("api", "status");
    read("api", "changes");
    tab.whenOpen(() => {
      done.push("first result");
      read("api", "status");
    });
    read("web", "changes");
    tab.whenOpen(() => done.push("second result"));
    assert.deepEqual(done, []);

    await end(false);

    assert.deepEqual(done, ["first result", "second result", "changes of api", "status of api", "changes of web"]);
  });

  it("asked while closing never run when the tab closes", async () => {
    const { tab, end } = closingTab();
    await idle();
    let reads = 0;
    tab.read("api", "changes", () => (reads += 1));

    await end(true);
    tab.read("api", "changes", () => (reads += 1));

    assert.equal(reads, 0);
  });
});

/**
 * A window with one tab and the long operations running in it, whose question on closing the tab and whose cancels the case
 * answers one by one.
 */
function closeable() {
  const tab = tabLifecycle();
  const operations: { id: number; cancellable: boolean }[] = [];
  const questions: ((close: boolean) => void)[] = [];
  const cancels: (() => void)[] = [];
  const left: number[] = [];
  let removed = 0;
  return {
    tab,
    operations,
    questions,
    left,
    removed: () => removed,
    /** Answers the question asked last, and lets the close go on. */
    async answer(close: boolean): Promise<void> {
      questions.at(-1)!(close);
      await idle();
    },
    /** Lets every cancel sent return, and the close go on. */
    async cancelReturns(): Promise<void> {
      cancels.splice(0).forEach((done) => done());
      await idle();
    },
    close: () =>
      tab.requestClose({
        ready: async () => true,
        running: () => [...operations],
        ask: () => new Promise<boolean>((resolve) => questions.push(resolve)),
        leave: (operation) => left.push(operation.id),
        cancel: (operation) =>
          new Promise<void>((resolve) =>
            cancels.push(() => {
              operations.splice(operations.indexOf(operation), 1);
              resolve();
            }),
          ),
        failed: () => {},
        remove: () => {
          removed += 1;
          tab.closed();
        },
      }),
  };
}

describe("closing a tab", () => {
  it("takes the tab out at once when nothing runs, asking nothing", async () => {
    const window = closeable();

    assert.equal(await window.close(), true);

    assert.equal(window.removed(), 1);
    assert.equal(window.questions.length, 0);
  });

  it("keeps a tab that could not be readied", async () => {
    const tab = tabLifecycle();

    const closed = await tab.requestClose({
      ready: async () => false,
      running: () => [],
      ask: async () => true,
      leave: () => {},
      cancel: async () => {},
      failed: () => {},
      remove: () => assert.fail("the tab was taken out"),
    });

    assert.equal(closed, false);
  });

  it("asks again about an operation that started while the user answered, and leaves the ones that cannot be cancelled", async () => {
    const window = closeable();
    window.operations.push({ id: 1, cancellable: true }, { id: 2, cancellable: false });
    const closed = window.close();
    await idle();
    await window.answer(true);
    assert.deepEqual(window.left, [2]);
    window.operations.push({ id: 3, cancellable: true });

    await window.cancelReturns();
    assert.equal(window.questions.length, 2);
    await window.answer(true);
    await window.cancelReturns();

    assert.equal(await closed, true);
    assert.equal(window.removed(), 1);
  });

  it("joins the close under way when asked again", async () => {
    const window = closeable();
    window.operations.push({ id: 1, cancellable: true });
    const first = window.close();
    await idle();

    const second = window.close();
    await window.answer(false);

    assert.deepEqual([await first, await second], [false, false]);
    assert.equal(window.questions.length, 1);
  });

  it("does not ask again once its Project opened again, though another operation started before the cancel returned", async () => {
    const window = closeable();
    window.operations.push({ id: 1, cancellable: true });
    const closed = window.close();
    await idle();
    await window.answer(true);
    const done: string[] = [];
    window.tab.whenOpen(() => done.push("cancelled checkout"));
    window.operations.push({ id: 2, cancellable: true });

    window.tab.keep();
    assert.deepEqual(done, ["cancelled checkout"], "what was held applies as the Project opens again");
    await window.cancelReturns();

    assert.equal(await closed, false);
    assert.equal(window.questions.length, 1);
    assert.equal(window.removed(), 0);
  });

  it("starts a new close after its Project opened again, which asks and cancels as any close does", async () => {
    const window = closeable();
    window.operations.push({ id: 1, cancellable: true });
    const first = window.close();
    await idle();
    await window.answer(true);
    window.tab.keep();
    window.operations.push({ id: 2, cancellable: true });

    const second = window.close();
    await idle();
    assert.equal(window.questions.length, 2);
    await window.answer(true);
    const done: string[] = [];
    // The first close ends while the second is cancelling, and leaves it closing.
    window.tab.whenOpen(
      () => done.push("applied"),
      () => done.push("dropped"),
    );
    await window.cancelReturns();

    assert.deepEqual([await first, await second], [false, true]);
    assert.deepEqual(done, ["dropped"]);
    assert.equal(window.removed(), 1);
  });

  it("keeps the tab, and applies what was held, when a cancel fails", async () => {
    const { tab, end } = closingTab();
    await idle();
    const done: string[] = [];
    tab.whenOpen(() => done.push("applied"));

    assert.equal(await end(false), false);

    assert.deepEqual(done, ["applied"]);
  });

  it("says closed when another tab took its place while the question was open", async () => {
    const window = closeable();
    window.operations.push({ id: 1, cancellable: true });
    const closed = window.close();
    await idle();

    window.tab.closed();
    await window.answer(false);

    assert.equal(await closed, true);
    assert.equal(await window.close(), true);
    assert.equal(window.removed(), 0);
  });
});

describe("a dialog closed and opened again while its action runs", () => {
  it("is not the dialog of the earlier action, also on the same Repository", () => {
    const openings = dialogOpenings();
    openings.renew();
    const pull = openings.start();
    assert.equal(pull.inDialog(), true);

    openings.renew(); // Closed.
    openings.renew(); // Opened again.

    assert.equal(pull.inDialog(), false);
    assert.equal(openings.start().inDialog(), true);
  });

  it("does not take the answer of what it showed before", () => {
    const openings = dialogOpenings();
    openings.renew();
    const stillChosen = openings.current();
    assert.equal(stillChosen(), true);

    openings.renew(); // Another Repository chosen.

    assert.equal(stillChosen(), false);
  });

  it("has nothing running once the earlier action ended, so its button is enabled as far as what it shows allows", () => {
    const openings = dialogOpenings();
    openings.renew();
    const stash = openings.start();
    openings.renew();
    assert.equal(openings.running(), true, "while the earlier stash runs, no other one starts");

    stash.end();
    stash.end();

    assert.equal(openings.running(), false);
  });
});

describe("a modal dialog of a tab", () => {
  it("opened while its tab is out of view waits, and shows on its starting control once the tab is back", () => {
    const dialog = modalShowing<string>();

    assert.equal(dialog.opens("cancel", true), "wait");
    assert.equal(dialog.waits(), true);

    assert.deepEqual(dialog.comesBack(), { start: "cancel" });
    assert.equal(dialog.waits(), false);
    assert.equal(dialog.comesBack(), null);
  });

  it("set aside keeps its focus, which takes it again once the tab is back", () => {
    const dialog = modalShowing<string>();
    assert.equal(dialog.opens("cancel", false), "show");

    assert.equal(dialog.leavesView(true, "name field"), true, "it is taken off the screen");
    assert.equal(dialog.leavesView(false, null), false, "once");

    assert.deepEqual(dialog.comesBack(), { focused: "name field" });
  });

  it("is not closed by the close event of its being set aside, even one that comes once it shows again", () => {
    const dialog = modalShowing<string>();
    dialog.opens("cancel", false);
    dialog.leavesView(true, "name field");
    dialog.comesBack();

    assert.equal(dialog.closeEvent(true, true), "ignore");
  });

  it("closed by the browser while its action runs does its safest action, and shows again when that keeps it open", () => {
    const dialog = modalShowing<string>();
    dialog.opens("cancel", false);

    assert.equal(dialog.closeEvent(false, true), "dismiss");

    assert.equal(dialog.reshows(false), true, "the safest action left it open, as while its action runs");
  });

  it("closed by the browser stays closed when its safest action closes it", () => {
    const dialog = modalShowing<string>();
    dialog.opens("cancel", false);
    assert.equal(dialog.closeEvent(false, true), "dismiss");

    assert.equal(dialog.closes(), true);

    assert.equal(dialog.reshows(false), false);
    assert.equal(dialog.closes(), false, "closed once");
  });

  it("ignores the close event once the page closed it, or once it left the page", () => {
    const dialog = modalShowing<string>();
    dialog.opens("cancel", false);
    assert.equal(dialog.closeEvent(false, false), "ignore");
    dialog.closes();
    assert.equal(dialog.closeEvent(false, true), "ignore");
    assert.equal(dialog.isOpen(), false);
  });

  it("asked to open while open takes the focus again, or starts elsewhere once its tab is back", () => {
    const dialog = modalShowing<string>();
    dialog.opens("cancel", false);
    assert.equal(dialog.opens("save", false), "focus");

    dialog.leavesView(true, "name field");
    assert.equal(dialog.opens("save", true), "wait");

    assert.deepEqual(dialog.comesBack(), { start: "save" });
  });
});

describe("the Operation strip of a tab", () => {
  it("follows the topmost open dialog of the tab, and goes back home when none is open", () => {
    const strip = stripHolder<string>();
    assert.equal(strip.holder(), null);

    strip.changed("push", true);
    strip.changed("rejected push", true);
    assert.equal(strip.holder(), "rejected push");

    strip.changed("push", false);
    assert.equal(strip.holder(), "rejected push", "one under it closed");

    // Set aside and shown again, a dialog goes on top.
    strip.changed("push", true);
    strip.changed("rejected push", false);
    strip.changed("rejected push", true);
    assert.equal(strip.holder(), "rejected push");

    strip.changed("rejected push", false);
    strip.changed("push", false);
    assert.equal(strip.holder(), null);
  });
});
