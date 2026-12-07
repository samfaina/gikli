## Language

- Everything in the project is written in English: code, comments, identifiers, UI text, commit messages, issues, pull requests and all documentation (`DESIGN.md`, `GLOSSARY.md`, ADRs, briefs, specs).
- The conversation with me is in Spanish: questions, explanations and summaries. Write to files and GitHub in English even when we discuss them in Spanish.

## Agent skills

### Issue tracker

Issues are managed in GitHub Issues (`samfaina/gikli`) with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.

## UI design

- Before any UI work (views, dialogs or styles in `ui/`), read `DESIGN.md` at the root. It holds the visual direction and the inventory of tokens and components, and it takes precedence over whatever the current CSS looks like.
- Use design tokens for every color, radius, spacing and shadow. No literal values outside the tokens file (its location is in `DESIGN.md`).
- When a task adds or changes a token or component, update `DESIGN.md` in the same change.
- Every change to `ui/` gets a whole `ui-visual-review` before code-review, every step of it, also when it changes only behaviour (what shows when) and no style. Tickets that change `ui/` are implemented with `/implement-ui`, which runs it; work done another way runs it all the same. Work that leaves `ui/` alone (the core, tests, docs) needs none.
- The review counts as done only once every step ran. When a step cannot run, stop, tell the user which one and why, and ask how to go on.
- `ui-visual-review` captures with `npm run screenshots` (Windows only): the UI always runs against the real core, with no mock mode, and that script drives the debug build with Playwright over CDP, light and dark. A state the change touches that no scene reaches gets a scene in `e2e/screenshots/scenes.js`. How to run it is in `docs/design/current/README.md`.

## Linux smoke test

The PR gate runs on Windows only, so a change that fails only on Linux first fails on `main`: a WebKitGTK difference in the UI, or one in the core, as `std::path::absolute` keeping `..` on Unix (#289). The smoke test drives the core through the app, so it catches both. Before opening or updating a PR that changes `crates/`, `src-tauri/`, `ui/` or `e2e/`, run `npm run test:e2e:linux` (in WSL with Docker on Windows; `-- --help` lists its options) until it is green, and give its result in the PR's Testing section. If it cannot run, say so there.
