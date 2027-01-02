// Tests of whether the signal of a read shows, what it says, whether the commits are old and what a screen reader is told, as
// reads start, overtake one another and end in any order (#584). The times are those of the tokens, 400 and 600 ms.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { askedOfLog, createReadSignal, type Asked } from "./read-signal.ts";

const signal = () => createReadSignal({ reveal: 400, hold: 600 });

const LOG: Asked = { question: "every branch", words: { kind: "log" } };

/** A signal over the commits of {@link LOG}, which a read brought long before 10 000. */
function overCommits() {
  const read = signal();
  read.ended(read.reading(LOG, 0), LOG.question, 100);
  read.at(100);
  return read;
}

const NOTHING = { band: null, sign: null, middle: null, old: false };

/** What `read` shows at `at`, without what it says. */
function seen(read: ReturnType<typeof signal>, at: number) {
  const { band, sign, middle, old } = read.at(at);
  return { band, sign, middle, old };
}

describe("a read that ends at once", () => {
  it("shows nothing and says nothing, while the list is busy from its start to its end", () => {
    const read = overCommits();

    const ticket = read.reading(LOG, 10_000);
    assert.equal(read.at(10_000).busy, true);
    assert.deepEqual(seen(read, 10_399), NOTHING);
    read.ended(ticket, LOG.question, 10_399);

    assert.equal(read.at(10_399).busy, false);
    assert.deepEqual(seen(read, 10_400), NOTHING);
    assert.equal(read.at(10_400).said, null);
  });
});

describe("a read that takes long", () => {
  it("shows the band and the sign after 400 ms, and says the words of the sign", () => {
    const read = overCommits();

    read.reading(LOG, 10_000);
    const shown = read.at(10_400);

    assert.equal(shown.band, "running");
    assert.deepEqual(shown.sign, { words: { kind: "log" }, old: false });
    assert.deepEqual(shown.said, { words: { kind: "log" }, old: false });
  });

  it("says that it is up to date for what is left of the 600 ms when it ends within them", () => {
    const read = overCommits();
    const ticket = read.reading(LOG, 10_000);
    read.at(10_400);

    read.ended(ticket, LOG.question, 10_500);

    assert.deepEqual(seen(read, 10_500), { band: "full", sign: "upToDate", middle: null, old: false });
    assert.equal(read.at(10_500).said, "upToDate");
    assert.equal(read.at(10_500).busy, false);
    assert.equal(read.at(10_999).sign, "upToDate");
    assert.deepEqual(seen(read, 11_000), NOTHING);
  });

  it("shows nothing when it ends after the 400 ms before anything was drawn", () => {
    const read = overCommits();
    const ticket = read.reading(LOG, 10_000);

    // The timer that would have drawn the signal was held up by the drawing of the commits.
    read.ended(ticket, LOG.question, 10_420);

    assert.deepEqual(seen(read, 10_420), NOTHING);
    assert.equal(read.at(10_420).said, null);
  });

  it("goes at once when it ends after them, and still says that it is up to date", () => {
    const read = overCommits();
    const ticket = read.reading(LOG, 10_000);
    read.at(10_400);

    read.ended(ticket, LOG.question, 11_200);

    assert.deepEqual(seen(read, 11_200), NOTHING);
    assert.equal(read.at(11_200).said, "upToDate");
  });

  it("tells when what it shows changes by itself", () => {
    const read = overCommits();
    assert.equal(read.at(9_000).nextChange, null);

    const ticket = read.reading(LOG, 10_000);
    assert.equal(read.at(10_100).nextChange, 300);
    assert.equal(read.at(10_400).nextChange, null);

    read.ended(ticket, LOG.question, 10_500);
    assert.equal(read.at(10_500).nextChange, 500);
  });
});

const SEARCH: Asked = { question: "coupon", words: { kind: "search", search: "coupon" } };

describe("a read that overtakes another", () => {
  it("keeps the signal when it shows, and changes its words without saying them again", () => {
    const read = overCommits();
    const first = read.reading(LOG, 10_000);
    read.at(10_400);

    read.reading(SEARCH, 10_450);

    assert.equal(read.at(10_450).band, "running");
    assert.deepEqual(read.at(10_450).sign, { words: SEARCH.words, old: true });
    assert.deepEqual(read.at(10_450).said, { words: LOG.words, old: false });
    read.ended(first, LOG.question, 10_460);
    assert.equal(read.at(10_460).busy, true, "the read overtaken ends nothing");
  });

  it("counts the time from the first, before the signal shows", () => {
    const read = overCommits();
    read.reading(LOG, 10_000);

    read.reading(LOG, 10_300);

    assert.equal(read.at(10_400).band, "running");
  });

  it("keeps the signal of a read that ended and is still held, and says its words", () => {
    const read = overCommits();
    const first = read.reading(LOG, 10_000);
    read.at(10_400);
    read.ended(first, LOG.question, 10_500);
    read.at(10_500);

    const second = read.reading(SEARCH, 10_600);

    assert.equal(read.at(10_600).band, "running");
    assert.deepEqual(read.at(10_600).said, { words: SEARCH.words, old: true });
    read.ended(second, SEARCH.question, 10_700);
    assert.equal(read.at(10_999).sign, "upToDate", "the 600 ms count from when the signal first showed");
    assert.equal(read.at(11_000).sign, null);
  });
});

describe("the commits of before", () => {
  it("are old only while the signal of a read of another question shows", () => {
    const read = overCommits();

    const ticket = read.reading(SEARCH, 10_000);
    assert.equal(read.at(10_399).old, false);
    assert.equal(read.at(10_400).old, true);
    assert.deepEqual(read.at(10_400).said, { words: SEARCH.words, old: true });

    read.ended(ticket, SEARCH.question, 10_500);
    assert.equal(read.at(10_500).old, false);
  });

  it("are not old for a read of the question they answer, though another was asked meanwhile", () => {
    const read = overCommits();
    read.reading(SEARCH, 10_000);
    read.at(10_400);

    read.reading(LOG, 10_500);

    assert.equal(read.at(10_500).old, false);
  });

  it("stay old for a read again of the question that overtook theirs", () => {
    const read = overCommits();
    read.reading(SEARCH, 10_000);

    read.reading(SEARCH, 10_100);

    assert.equal(read.at(10_400).old, true);
  });
});

describe("a read that ends with nothing to say it is up to date", () => {
  it("goes at once with no match, and says nothing at the end", () => {
    const read = overCommits();
    const ticket = read.reading(SEARCH, 10_000);
    read.at(10_400);

    read.ended(ticket, null, 10_500);

    assert.deepEqual(seen(read, 10_500), NOTHING);
    assert.equal(read.at(10_500).said, null);
    assert.equal(read.at(10_500).busy, false);
  });

  it("goes at once when it fails, and says nothing at the end", () => {
    const read = overCommits();
    const ticket = read.reading(LOG, 10_000);
    read.at(10_400);

    read.failed(ticket, 10_500);

    assert.deepEqual(seen(read, 10_500), NOTHING);
    assert.equal(read.at(10_500).said, null);
    assert.equal(read.at(10_500).busy, false);
  });

  it("keeps the commits of before as old to the next read after it failed", () => {
    const read = overCommits();
    read.failed(read.reading(SEARCH, 10_000), 10_100);

    read.reading(SEARCH, 20_000);

    assert.equal(read.at(20_400).old, true);
  });
});

describe("with no commits on screen", () => {
  it("has the band and the words in the middle, and no sign", () => {
    const read = signal();

    read.reading(SEARCH, 0);

    assert.deepEqual(seen(read, 399), NOTHING);
    assert.deepEqual(seen(read, 400), { band: "running", sign: null, middle: "log", old: false });
    assert.equal(read.at(400).said, "log");
  });

  it("says that it reads the history of a file", () => {
    const read = signal();

    read.reading({ question: "", words: { kind: "history" } }, 0);

    assert.equal(read.at(400).middle, "history");
  });

  it("says that a search found nothing so far, while it goes on", () => {
    const read = overCommits();
    const ticket = read.reading(SEARCH, 10_000);

    read.searching(ticket);

    assert.deepEqual(seen(read, 10_399), NOTHING);
    assert.deepEqual(seen(read, 10_400), { band: "running", sign: null, middle: "noMatchYet", old: false });
    assert.equal(read.at(10_400).busy, true);
  });

  it("says that it is up to date on the sign once its commits came, when it had said that it reads", () => {
    const read = signal();
    const ticket = read.reading(SEARCH, 0);
    read.at(400);

    read.ended(ticket, SEARCH.question, 500);

    assert.deepEqual(seen(read, 500), { band: "full", sign: "upToDate", middle: null, old: false });
    assert.equal(read.at(500).said, "upToDate");
  });
});

describe("what is read before the commits", () => {
  const COLLAPSED: Asked = { question: "every branch, merges collapsed", words: { kind: "log" } };

  it("counts the time from the user's action", () => {
    const read = overCommits();
    const before = read.preparing(COLLAPSED, 10_000);

    assert.equal(read.at(10_000).busy, true);
    assert.equal(read.at(10_400).old, true);

    const commits = read.reading(COLLAPSED, 11_000);
    read.dropped(before, 11_000);
    assert.equal(read.at(11_000).band, "running");

    read.ended(commits, COLLAPSED.question, 11_100);
    assert.equal(read.at(11_100).said, "upToDate");
    assert.equal(read.at(11_100).busy, false);
  });

  it("goes with nothing to say when no commits are read after all", () => {
    const read = overCommits();
    const before = read.preparing(COLLAPSED, 10_000);
    read.at(10_400);

    read.dropped(before, 10_500);

    assert.deepEqual(seen(read, 10_500), NOTHING);
    assert.equal(read.at(10_500).said, null);
    assert.equal(read.at(10_500).busy, false);
  });

  it("goes at once when it fails", () => {
    const read = overCommits();
    const before = read.preparing(COLLAPSED, 10_000);
    read.at(10_400);

    read.failed(before, 10_500);

    assert.deepEqual(seen(read, 10_500), NOTHING);
    assert.equal(read.at(10_500).busy, false);
  });

  it("keeps the signal while it goes on, once the read under way before it ended", () => {
    const read = overCommits();
    const commits = read.reading(LOG, 10_000);
    read.preparing(COLLAPSED, 10_100);
    read.at(10_400);

    read.ended(commits, LOG.question, 10_500);

    assert.equal(read.at(10_500).busy, true);
    assert.deepEqual(read.at(10_500).sign, { words: COLLAPSED.words, old: true });
  });

  it("leaves the read under way to say how it ended when it is dropped", () => {
    const read = overCommits();
    const commits = read.reading(LOG, 10_000);
    const before = read.preparing(COLLAPSED, 10_100);
    read.at(10_400);

    read.dropped(before, 10_450);
    assert.equal(read.at(10_450).busy, true);

    read.ended(commits, LOG.question, 10_500);
    assert.equal(read.at(10_500).said, "upToDate");
  });
});

describe("a signal cleared", () => {
  it("shows and says nothing, and takes no commits to be on screen", () => {
    const read = overCommits();
    const ticket = read.reading(LOG, 10_000);
    read.at(10_400);

    read.clear();

    assert.deepEqual(seen(read, 10_400), NOTHING);
    assert.equal(read.at(10_400).said, null);
    assert.equal(read.at(10_400).busy, false);
    read.ended(ticket, LOG.question, 10_500);
    read.reading(LOG, 10_600);
    assert.equal(read.at(11_000).middle, "log");
  });
});

describe("what a read of the log asks", () => {
  const main = { kind: "local" as const, name: "main" };
  const coupon = { text: "coupon", regex: false, matchCase: false };
  const none = { all: false, collapsed: [], expanded: [] };
  const all = { all: true, collapsed: [], expanded: [] };
  const filter = { branches: [], text: null, collapsed: none };

  it("says the search, over the picked branch, over the log", () => {
    assert.deepEqual(askedOfLog(filter).words, { kind: "log" });
    assert.deepEqual(askedOfLog({ ...filter, branches: [main] }).words, { kind: "branch", branch: "main" });
    assert.deepEqual(askedOfLog({ ...filter, branches: [main], text: coupon }).words, { kind: "search", search: "coupon" });
  });

  it("is another question for a search, its options, a picked branch or merges collapsed, and the same read again", () => {
    const questions = [
      filter,
      { ...filter, text: coupon },
      { ...filter, text: { ...coupon, regex: true } },
      { ...filter, text: { ...coupon, matchCase: true } },
      { ...filter, branches: [main] },
      { ...filter, collapsed: all },
    ].map((asked) => askedOfLog(asked).question);

    assert.equal(new Set(questions).size, questions.length);
    assert.equal(askedOfLog({ ...filter }).question, questions[0]);
  });

  it("is the same question for a search however the merges are, as a search ignores them", () => {
    assert.equal(askedOfLog({ ...filter, text: coupon, collapsed: all }).question, askedOfLog({ ...filter, text: coupon }).question);
  });
});
