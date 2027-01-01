// Tests of the parts of the text of a tooltip (#576), given the text and what its element carries: every kind of the list in
// #486, a name or what something does, a whole text, a path or a branch, a shortcut, a mark or a count, and a mark of the graph.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { tooltipParts, type Carried, type Line, type Run } from "./tooltip-parts.ts";

const nothing: Carried = { shortcut: false, pressed: false, status: null, path: null, named: null, written: false };

const text = (value: string): Run => ({ kind: "text", text: value });
const chip = (keys: string): Run => ({ kind: "chip", text: keys });
const on: Run = { kind: "on", text: "on" };
const path = (folders: string, name: string): Run => ({ kind: "path", folders, name });
const line = (...runs: Run[]): Line => ({ muted: false, runs });
const muted = (...runs: Run[]): Line => ({ muted: true, runs });
const lines = (...all: Line[]) => ({ form: "lines" as const, lines: all });

const parts = (value: string, carried: Partial<Carried> = {}) => tooltipParts(value, { ...nothing, ...carried });

describe("a name, what something does, a whole text, a mark or a count", () => {
  it("is its text, line by line", () => {
    for (const value of ["Push…", "Merge commit", "Conflicted", "40 more refs", "08973f1bb48543e5de051ce6256b7074f669556f"]) {
      assert.deepEqual(parts(value), lines(line(text(value))), value);
    }
    assert.deepEqual(parts("Show the count\n\nThe copy comes from design."), lines(line(text("Show the count")), line(), line(text("The copy comes from design."))));
  });

  it("keeps a date as it is, which has separators and no name", () => {
    assert.deepEqual(parts("16/1/26, 12:40"), lines(line(text("16/1/26, 12:40"))));
  });

  it("mutes a first line that only introduces the rest", () => {
    assert.deepEqual(
      parts("The commit message starts from this comment:\nShow the count."),
      lines(muted(text("The commit message starts from this comment:")), line(text("Show the count."))),
    );
    assert.deepEqual(parts("Only this:"), lines(line(text("Only this:"))));
  });
});

describe("a shortcut", () => {
  const shortcut = { shortcut: true };

  it("is a chip without its brackets, on an element that says its keys", () => {
    assert.deepEqual(parts("Back (Esc)", shortcut), lines(line(text("Back "), chip("Esc"))));
    assert.deepEqual(parts("Next Difference (F7)", shortcut), lines(line(text("Next Difference "), chip("F7"))));
    assert.deepEqual(parts("Previous Difference (Shift+F7)", shortcut), lines(line(text("Previous Difference "), chip("Shift+F7"))));
    assert.deepEqual(parts("Next File (Ctrl+Alt+Right)", shortcut), lines(line(text("Next File "), chip("Ctrl+Alt+Right"))));
    assert.deepEqual(parts("Show these lines (Ctrl+=)", shortcut), lines(line(text("Show these lines "), chip("Ctrl+="))));
    assert.deepEqual(parts("Show these lines (⌘=)", shortcut), lines(line(text("Show these lines "), chip("⌘="))));
  });

  it("is a chip in the middle of a line too, and on each line", () => {
    assert.deepEqual(
      parts("Indent (Ctrl+]) or outdent (Ctrl+[)\nShow the unchanged lines next to the cursor (Cmd+=)", shortcut),
      lines(
        line(text("Indent "), chip("Ctrl+]"), text(" or outdent "), chip("Ctrl+[")),
        line(text("Show the unchanged lines next to the cursor "), chip("Cmd+=")),
      ),
    );
  });

  it("is the chip alone where the tooltip is only a shortcut", () => {
    assert.deepEqual(parts("Ctrl+Enter", shortcut), lines(line(chip("Ctrl+Enter"))));
    assert.deepEqual(parts("⌘↩", shortcut), lines(line(chip("⌘↩"))));
  });

  it("is left as written on an element that says no keys", () => {
    assert.deepEqual(parts("Back (Esc)"), lines(line(text("Back (Esc)"))));
    assert.deepEqual(parts("Ctrl+Enter"), lines(line(text("Ctrl+Enter"))));
  });

  it("is not a bracket that holds no keys, as in a folder's name", () => {
    assert.deepEqual(parts("Delete the branch (merged)", shortcut), lines(line(text("Delete the branch (merged)"))));
    const folder = "C:\\Program Files (x86)\\acme";
    assert.deepEqual(parts(folder, { shortcut: true, path: folder }), {
      form: "lone-path",
      lines: [line(path("C:\\Program Files (x86)\\", "acme"))],
      subject: { name: "acme", folders: "C:\\Program Files (x86)", file: null, lines: [] },
    });
  });
});

describe("a toggle that is on", () => {
  it('says "on" without its brackets', () => {
    assert.deepEqual(parts("Group by folder (on)", { pressed: true }), lines(line(text("Group by folder "), on)));
  });

  it("is left as written on an element that is not pressed", () => {
    assert.deepEqual(parts("Group by folder (on)"), lines(line(text("Group by folder (on)"))));
    assert.deepEqual(parts("Group by folder", { pressed: true }), lines(line(text("Group by folder"))));
  });
});

describe("a path or the name of a branch inside a text", () => {
  it("has its folders and its name apart", () => {
    assert.deepEqual(
      parts("Show the history of src/components/price-tag.ts"),
      lines(line(text("Show the history of "), path("src/components/", "price-tag.ts"))),
    );
    assert.deepEqual(
      parts("0 incoming and 0 outgoing commits against origin/release/january"),
      lines(line(text("0 incoming and 0 outgoing commits against "), path("origin/release/", "january"))),
    );
    assert.deepEqual(parts("feature/shipping: open the branches"), lines(line(path("feature/", "shipping"), text(": open the branches"))));
    assert.deepEqual(parts("History of /home/laura/acme/cart.ts."), lines(line(text("History of "), path("/home/laura/acme/", "cart.ts"), text("."))));
  });

  it("is one path when its element carries it, spaces and all", () => {
    assert.deepEqual(
      parts("C:\\my work\\acme is registered in this Project but is no longer a valid git repository.", { path: "C:\\my work\\acme" }),
      lines(line(path("C:\\my work\\", "acme"), text(" is registered in this Project but is no longer a valid git repository."))),
    );
  });

  it("takes the name of a branch alone, whose name never takes the form of a subject", () => {
    assert.deepEqual(parts("feature/checkout-redesign"), lines(line(path("feature/", "checkout-redesign"))));
    // A branch inside a directory of a tree of branches carries the path of the directory, which is not its text.
    assert.deepEqual(parts("feature/ui/dark", { path: "feature/ui" }), lines(line(path("feature/ui/", "dark"))));
  });

  it("leaves a name with no folders as text", () => {
    assert.deepEqual(parts("C:\\"), lines(line(text("C:\\"))));
    assert.deepEqual(parts("Indent with tab / spaces"), lines(line(text("Indent with tab / spaces"))));
  });
});

describe("the path of a file with its status", () => {
  it("is the subject, whatever its length: its name, its folders, and its status at the foot", () => {
    assert.deepEqual(parts("Untracked: services/gateway/failover.ts", { status: "untracked", path: "services/gateway/failover.ts" }), {
      form: "subject",
      subject: {
        name: "failover.ts",
        folders: "services/gateway",
        file: { status: "untracked", word: "Untracked", detail: null },
        lines: [],
      },
    });
  });

  it("keeps the detail of a status apart, as where a renamed file came from", () => {
    assert.deepEqual(parts("Renamed: src/components/badge.ts from src/ui/badge.ts", { status: "renamed", path: "src/components/badge.ts" }), {
      form: "subject",
      subject: {
        name: "badge.ts",
        folders: "src/components",
        file: { status: "renamed", word: "Renamed", detail: "from src/ui/badge.ts" },
        lines: [],
      },
    });
  });

  it("has no folders for a file at the root, and keeps the separator of a folder git ignores whole with its name", () => {
    assert.deepEqual(parts("Added: .gitignore", { status: "added", path: ".gitignore" }), {
      form: "subject",
      subject: { name: ".gitignore", folders: "", file: { status: "added", word: "Added", detail: null }, lines: [] },
    });
    assert.deepEqual(parts("Ignored: web/dist/", { status: "ignored", path: "web/dist/" }), {
      form: "subject",
      subject: { name: "dist/", folders: "web", file: { status: "ignored", word: "Ignored", detail: null }, lines: [] },
    });
  });
});

describe("a path that is the subject of its tooltip", () => {
  it("has more lines under it, as that of a Project tab: they go at the foot", () => {
    const folder = "L:\\work\\projects\\acme-web";
    assert.deepEqual(parts(`${folder}\nUncommitted changes`, { path: folder }), {
      form: "subject",
      subject: { name: "acme-web", folders: "L:\\work\\projects", file: null, lines: ["Uncommitted changes"] },
    });
  });

  it("alone is one line that takes the form of a subject where it does not fit, carried or absolute", () => {
    const relative = "src/components/recommendations";
    assert.deepEqual(parts(relative, { path: relative }), {
      form: "lone-path",
      lines: [line(path("src/components/", "recommendations"))],
      subject: { name: "recommendations", folders: "src/components", file: null, lines: [] },
    });
    for (const [value, folders, shownFolders, name] of [
      ["L:\\work\\acme-web", "L:\\work\\", "L:\\work", "acme-web"],
      ["\\\\wsl$\\Ubuntu\\home\\acme", "\\\\wsl$\\Ubuntu\\home\\", "\\\\wsl$\\Ubuntu\\home", "acme"],
      ["/home/laura/acme", "/home/laura/", "/home/laura", "acme"],
      ["C:\\acme", "C:\\", "C:\\", "acme"],
      ["/acme", "/", "/", "acme"],
    ] as const) {
      assert.deepEqual(
        parts(value),
        { form: "lone-path", lines: [line(path(folders, name))], subject: { name, folders: shownFolders, file: null, lines: [] } },
        value,
      );
    }
  });
});

describe("a title that is a whole path with spaces, on an element that carries none", () => {
  it("is one path, as the folder of a repository over a dialog", () => {
    assert.deepEqual(parts("C:\\Users\\Ana Gil\\repos\\acme"), {
      form: "lone-path",
      lines: [line(path("C:\\Users\\Ana Gil\\repos\\", "acme"))],
      subject: { name: "acme", folders: "C:\\Users\\Ana Gil\\repos", file: null, lines: [] },
    });
  });
});

describe("a name with spaces inside a sentence, which the element says", () => {
  it("stays whole, as the Project of a close button", () => {
    assert.deepEqual(parts("Close My Projects\\acme web", { named: "My Projects\\acme web" }), lines(line(text("Close "), path("My Projects\\", "acme web"))));
    assert.deepEqual(parts("Close acme web", { named: "acme web" }), lines(line(text("Close acme web"))));
  });
});

describe("what the user wrote, as a commit's subject or a stash's message", () => {
  const written = { written: true };

  it("is its text, where a word with a slash is no path", () => {
    const subject = "Support TCP/IP and read/write access, and/or keep I/O async";
    assert.deepEqual(parts(subject, written), lines(line(text(subject))));
  });

  it("is never the path of a subject, though it starts as one", () => {
    const subject = "/api/v2 answers with the new shape";
    assert.deepEqual(parts(subject, written), lines(line(text(subject))));
  });

  it("is still told apart where it is a single word, as a name", () => {
    assert.deepEqual(parts("release/january", written), lines(line(path("release/", "january"))));
  });
});

describe("the path a file came from", () => {
  const original = "design docs/Release Plans 2027/roadmap for mobile.md";

  it("is one path, spaces and all", () => {
    assert.deepEqual(
      parts(`from ${original}`, { path: "docs/roadmap.md", named: original }),
      lines(line(text("from "), path("design docs/Release Plans 2027/", "roadmap for mobile.md"))),
    );
  });

  it("is told apart from the path it came to, both whole", () => {
    assert.deepEqual(
      parts(`docs/new plan.md \u2190 ${original}`, { path: "docs/new plan.md", named: original }),
      lines(line(path("docs/", "new plan.md"), text(" \u2190 "), path("design docs/Release Plans 2027/", "roadmap for mobile.md"))),
    );
  });
});
