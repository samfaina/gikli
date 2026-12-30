## Language

- Everything in the project is written in English: code, comments, identifiers, UI text, commit messages, issues, pull requests and all documentation (`DESIGN.md`, `GLOSSARY.md`, ADRs, briefs, specs).
- The conversation with me is in Spanish: questions, explanations and summaries. Write to files and GitHub in English even when we discuss them in Spanish.

## Agent skills

### Issue tracker

Issues are managed in GitHub Issues (`samfaina/gikli`) with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical default labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) plus `someday`, and who acts next on each: see `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.

## Review findings

A review finding carries forward past its ticket only when it is one of these: a bug this branch caused that it cannot fix here, a bug that puts the user's work at risk (data lost, or written where the user did not mean to), or a conflict between the ticket and a documented rule. `file-follow-ups` files those. Every other finding (an idea, a smell, a problem the code already had) ends with the review that raised it, so the closing summary reports what changed, how it was verified, and the findings that carry forward.

The full visual review (`/ui-visual-review --full`) belongs to no ticket, so this rule does not limit it: it fixes or files the bugs and the departures from `DESIGN.md` it finds, whoever caused them.

## UI design

- Before any UI work (views, dialogs or styles in `ui/`), read `DESIGN.md` at the root. It holds the visual direction and the inventory of tokens and components, and it takes precedence over whatever the current CSS looks like. `DESIGN.md` is a compact map: its frontmatter carries every token and component, and its body a summary of the rules. The full text of each section lives in `.impeccable/design-full.md`; read the sections the task touches there.
- Use design tokens for every color, radius, spacing and shadow. No literal values outside the tokens file (its location is in `DESIGN.md`).
- When a task adds or changes a token or component, update in the same change both `DESIGN.md` (its frontmatter, and the summary when a rule changes) and the section of `.impeccable/design-full.md` that describes it, so the map and the full text never disagree.
- Every change to `ui/` gets the ticket review of `ui-visual-review` before code-review, every step of it, also when it changes only behaviour (what shows when) and no style. Tickets are implemented with `/implement-ticket`, which runs it when the change touches `ui/`; work done another way runs it all the same. Work that leaves `ui/` alone (the core, tests, docs) needs none.
- The whole UI is reviewed with `/ui-visual-review --full`, which I start after a batch of UI tickets and before a release. It takes the whole screenshot set and looks for what a ticket review cannot see: views that disagree with each other, and drift from `DESIGN.md`.
- The review counts as done only once every step ran. When a step cannot run, stop, tell the user which one and why, and ask how to go on.
- `ui-visual-review` captures with `npm run screenshots` (Windows only): the UI always runs against the real core, with no mock mode, and that script drives the debug build with Playwright over CDP, light and dark. A state the change touches that no scene reaches gets a scene in `e2e/screenshots/scenes.js`. How to run it is in `docs/design/after/README.md`, which holds the screenshots it keeps up to date.

## UI tests

There are no unit tests against the DOM. Where a behaviour of the UI is tested depends on what decides it (ADR-0014):

- A rule about git or the domain (what can move where, which actions apply, when an operation is allowed) goes in the core and is tested there, even when only the UI uses it.
- View logic with many cases, or that depends on the order of asynchronous events (the selection of changes, a tab that closes while a dialog waits), goes in a DOM-free module in `ui/src` that imports only types, with a `*.test.ts` beside it run by `node --test`. Extract it when a change touches it or a bug is found in it, test first; do not extract code the change leaves alone.
- Everything else is covered by the smoke test (`e2e/smoke.e2e.js`) and `ui-visual-review`. A smoke test case that plays many combinations of one rule means the rule belongs in one of the two places above.
- An issue that changes `ui/` names in its body where its behaviour is tested: the core, a DOM-free module, the smoke test or the visual review.

## Linux smoke test

The PR gate runs on Windows only, so a change that fails only on Linux first fails on `main`: a WebKitGTK difference in the UI, or one in the core, as `std::path::absolute` keeping `..` on Unix (#289). The smoke test drives the core through the app, so it catches both. Before opening or updating a PR that changes `crates/`, `src-tauri/`, `ui/` or `e2e/`, run `npm run test:e2e:linux` (in WSL with Docker on Windows; `-- --help` lists its options) until it is green, and give its result in the PR's Testing section. If it cannot run, say so there.
