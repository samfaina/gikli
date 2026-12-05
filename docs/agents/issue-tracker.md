# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` (database id, as in **Blocking** below). Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close <number> --comment "..."`

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number> --comments` and `gh pr diff <number>` for the diff.
- **List external PRs for triage**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Flaky smoke cases

A flaky smoke case is a case of the smoke test (`e2e/smoke.e2e.js`) that fails now and then on the same commit. When triage writes or reviews an issue about one, the issue asks for this evidence that a fix works:

- **A test that reproduces the flake, when its cause is in the product.** The issue asks for a test below the smoke test that reproduces the flake every time: red before the fix, green after. #240's `a_read_during_a_commit_shows_a_staged_new_file_left_out_where_it_was` is one: it holds the commit in a `pre-commit` hook, so the race it fixed happens on every run. This test is the evidence.
- **Then 10 smoke runs that confirm it.** The issue asks for a measuring run (below) of 10 smoke runs, only on the job or jobs where the flake was seen, filtered to the case. They confirm that the case still passes. They are not statistical proof: at one failure in 60 runs, as #240 failed before its fix, 60 green runs after a fix that changed nothing still happen about 36% of the time ((59/60)^60 ≈ 0.36).
- **More runs only when no such test can be written.** Then the issue asks for as many as the flake's rate calls for, on the same jobs, and says why no test can reproduce it.

### Asking for a measuring run

A run of the CI workflow by hand with more than one smoke run is a measuring run. Its chosen jobs build the app and run only the smoke test, the number of times asked for, in a row. They run no core tests, no typecheck, no design token check and no helper tests, and macOS does not run. Each job's summary says how many runs failed.

```sh
gh workflow run ci.yml --ref <branch> -f smoke-runs=10 -f smoke-jobs="Windows" -f smoke-filter="<filter>"
```

- `smoke-jobs`: `all` (every Windows and Linux job, the default), `Windows jobs`, `Linux jobs`, or one job's name: `Windows`, `Windows (minimum git)`, `Linux (latest git)` or `Linux (minimum git)`.
- `smoke-filter`: a regular expression that Mocha's grep matches against each case's full title: `gikli`, the title of each `describe` the case is in, and the case's own title, joined by spaces. Empty, the default, runs every case. A filter that matches no case fails the run.

**The filter has to take every case the case builds on.** The smoke test's cases share one app and one repository, and many need what the cases before them did. The cases of `with a Changelist the user created` build on one another: the amend case needs the commits made before it. That block also needs the first commit, which the `before` of `in the diff of tracked files` makes, and a `before` runs only when one case of its block does. So the filter takes the case, every case before it in its block, and one case of each earlier block whose setup it needs. Spell each case out far enough to name only it: `renames` alone also takes "renames a branch" at the end of the block. Try the filter on your machine first, where a run of a few cases takes about a minute:

```sh
GIKLI_E2E_FILTER='<filter>' npm run test:e2e
```

In PowerShell: `$env:GIKLI_E2E_FILTER = '<filter>'; npm run test:e2e`, then `Remove-Item Env:GIKLI_E2E_FILTER`.

For a case seen on Linux, try the filter and the fix in the Linux CI image, from Windows too (through WSL), before you ask for a measuring run: `npm run test:e2e:linux -- --filter '<filter>' --runs 3`.

The filter for #240's amend case, "amends the last commit from the panel, starting from its message":

```text
in the diff of tracked files goes to the next difference with F7|with a Changelist the user created (creates a Changelist|renames a Changelist|moves a selected change|moves a change to another Changelist|keeps a comment|adds an Unversioned File|commits the Active changelist|keeps the message after a commit|amends the last commit)
```

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Where sub-issues aren't enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: GitHub's **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). GitHub reports `issue_dependencies_summary.blocked_by` (open blockers only, the live gate). Where dependencies aren't available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Frontier query**: list the map's open children (`gh issue list --state open`, scoped to the map's sub-issues / task list), drop any with an open blocker (`issue_dependencies_summary.blocked_by > 0`, or an open issue in the `Blocked by` line) or an assignee; first in map order wins.
- **Claim**: `gh issue edit <n> --add-assignee @me`, the session's first write.
- **Resolve**: `gh issue comment <n> --body "<answer>"`, then `gh issue close <n>`, then append a context pointer (gist + link) to the map's Decisions-so-far.
