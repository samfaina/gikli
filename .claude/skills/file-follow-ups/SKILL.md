---
name: file-follow-ups
description: File the work left open after implementing a ticket (unfixed review findings, deferred or out-of-scope items, bugs found on the way) so that each one is born with a final state, its "blocked by" dependencies and its place in the roadmap, and never needs triage. Use at the end of an implement skill, or when asked to file follow-ups.
argument-hint: "[#ticket] [--confirm]"
---

# File follow-ups

Turn what an implementation left open into settled outcomes, so nothing waits on the user to ask and nothing waits on the user to triage. Every candidate leaves this skill in exactly one of these outcomes: **fixed here**, **filed with a final state** (`ready-for-agent` or `ready-for-human`), **parked** as `someday` (unconfirmed bugs only), or **dropped** and listed in the report. Every issue filed also leaves with its dependencies linked and its place in the roadmap set, so the development route stays readable as follow-ups pile up.

**Never file `needs-triage`.** That state is for issues that come from outside. You hold the full context of this session; deciding later costs more than deciding now.

**Mode.** Without `--confirm`, never stop to wait for the user, except for unfinished work of the ticket (step 2): decide by the rules below and report. With `--confirm`, show the plan and wait for approval before creating anything (step 8), and ask in place when step 2 says so.

## 0. Read the repo's rules

Read what the repo documents about: the issue tracker and its triage label vocabulary; where each kind of behaviour is tested; zones or protected paths (for example `.github/agent-protected-paths.txt`, or zones named in `AGENTS.md`/`CLAUDE.md`); `DESIGN.md`; the ADRs; and any product principles doc. Use them throughout.

Make sure the `someday` label exists. Create it only if it is missing, so an existing one keeps its colour and description:

```
gh label list --search someday --json name --jq '.[].name' | grep -qx someday \
  || gh label create someday --description "Parked: waits on the maintainer to promote or close it; no agent picks it up"
```

Work out three things:

- **Generation of this work.** Read the ticket's body. If it has a `Generation: N` line, this work is generation N; if not, it is generation 0. Every issue you file is generation N+1.
- **Open follow-up count.** `gh issue list --state open --label ready-for-agent --search '"Found while" in:body' --json number`. The cap is 15 unless the repo documents another.
- **The route.** The ticket's parent issue, usually the spec it was sliced from: `gh api "repos/{owner}/{repo}/issues/<ticket>/parent" --jq '.number'`. A 404 means the ticket has no parent. If it has one, read the parent's goal and list its open sub-issues: `gh api "repos/{owner}/{repo}/issues/<parent>/sub_issues" --jq '.[] | select(.state=="open") | .number'`.

Done when you know the labels, the zones, the generation, whether the queue is at its cap, and the route (a parent and its open sub-issues, or none).

## 1. Gather candidates

A **candidate** is anything this session left undone that someone may still want done:

- findings `ui-visual-review` handed back open, including those that contradict `DESIGN.md`;
- `code-review` findings not fixed: missing or partial requirements, standards findings left alone, pre-existing bugs it surfaced;
- bugs you noticed outside the ticket's scope;
- work you deferred or ruled out of scope while implementing.

Done when every source above has been read back from this session and each candidate is written down in one line.

## 2. Filter and settle

**Unfinished work of the ticket** is a candidate that a step of the calling skill, `CLAUDE.md` or the ticket's acceptance criteria required within this ticket, such as a scene for a state the change touches or `DESIGN.md` updated for a changed token. It is never a follow-up, whatever its size: do it on this branch now. If it cannot be done here, stop and tell the user which step and why.

**Drop** a candidate this branch did not cause, one that was already so before the ticket, unless it is a bug (step 3 tries to reproduce it) or puts the user's work at risk (data lost, or written where the user did not mean to). A redesign redraws a view; the problems the view already had are not its follow-ups.

**Drop** a candidate when it is already fixed on this branch, too small to be worth an issue, or already tracked. Search the tracker for open and closed issues on the same concept (`gh issue list --state all --search "<terms>"`) before keeping it. When an open issue already tracks it and this session found new evidence, add that evidence as a comment on the existing issue, then drop the candidate.

**Fix it here** when all of these hold: the fix is in the same module or area this branch already changes, outside any protected path or red zone, about 30 lines or fewer including its test, and waits on no product or design decision. Fix it test-first, run its test file, commit it to this branch, and drop the candidate.

**Contradiction with a documented rule** (the ticket's brief against a skill, `DESIGN.md`, an ADR or a rules doc):

- Without `--confirm`: follow the documented rule on this branch, finish the ticket, and carry the candidate forward as a decision for `ready-for-human` (step 5). The written rule wins until the user says otherwise.
- With `--confirm`: quote both lines, recommend one, and wait. When the user picks a side, fix it here; file it only when they defer it.

If nothing survives, say so in one line and stop.

## 3. Reproduce bugs

For each surviving bug, make one focused attempt to reproduce it with a test that fails for the reason described.

- **Reproduced:** keep the test's code for the issue body. Do not commit a failing test to this branch.
- **Not reproduced:** the bug is unconfirmed. Note what was seen and what you tried.

Done when every bug candidate is marked reproduced or unconfirmed.

## 4. Settle fuzzy scope

For each candidate whose scope is unclear, write the concrete scope you would build: the behaviour, its limits and what is out of scope. If choosing that scope needs a product or design decision that the docs don't settle, it becomes a decision for `ready-for-human`. If not, the candidate is now clear and goes on to classification with that scope.

## 5. Classify

Give each survivor one category label (`bug` or `enhancement`), any area label the tracker already has that fits (such as `ui`), and one outcome from this table. Apply the first row that matches.

| Outcome | When |
|---|---|
| **`ready-for-human`** | A decision is pending (a contradiction from step 2, a product or design choice from step 4); **or** the work needs outside access, real devices, credentials or hands-on judgement; **or** it touches a protected path or red zone; **or** it is a reproduced bug at generation 2 or later. |
| **`someday`** | An unconfirmed bug. |
| **dropped** | An enhancement with no decision pending and no urgency; an enhancement that does not serve the route's goal (step 6); **or** anything not covered above that is generation 2 or later, or that would push the open follow-up count past the cap. |
| **`ready-for-agent`** | All of these hold: the behaviour is clear, acceptance criteria can be written that an agent can check (unit, e2e or visual checks through `ui-visual-review` count), it agrees with `DESIGN.md` and the ADRs, it needs no outside access, and none of the rows above matched. |

Reproduced bugs at generation 1 are exempt from the queue cap.

The cap limits what is filed: a candidate past it is dropped, never parked. The report's dropped list is where the user rescues one.

**When torn, drop an enhancement and park a bug as `someday`; never `needs-triage`.** Pick `ready-for-human` only when there is a real decision or a real manual task for the user.

## 6. Plan dependencies and placement

Decide this for every survivor except `someday` ones, which get no links. Write the plan down before creating anything.

**Placement in the route.** If the ticket has a parent (step 0) and the survivor serves the parent's goal, plan to add it as a sub-issue of that parent. If it does not serve that goal, it is off-route: an off-route enhancement is dropped (go back to step 5); an off-route bug keeps its state and gets no parent.

**Blocked by.** Issue A is blocked by issue B only when A cannot be done or verified without B's change:

- A uses an interface, data, screen or behaviour that B introduces;
- A changes code that B rewrites or removes, so doing A first would be wasted or conflict;
- A's acceptance criteria assume B's behaviour.

Being in the same area, being related, or "it would be nicer to do B first" is **not** blocking. When unsure, do not link: a false block stalls the factory, while a missing one costs at most an attempt that CI catches.

Check each survivor against:

1. **The ticket itself.** If the branch is not merged yet and the survivor builds on code this branch adds or changes, it is blocked by the ticket. This keeps the loop from picking it up before the code it needs exists on `main`.
2. **The other survivors of this run.**
3. **The route's open sub-issues** (step 0), and any open issue that step 2's searches surfaced on the same concept.

Also check the other direction: if a survivor must land before an existing open issue can be done, plan that the existing issue is blocked by the survivor.

Never plan a link that would close a cycle. If one would, leave it out and mention it in the report.

## 7. Write the bodies

One issue per survivor, in the repo's language. Every body starts with the origin line and ends with the generation line:

```markdown
Found while implementing #<ticket>.

<body for its state, below>

Generation: <N+1>
```

Without a ticket number, write `Found while working on <branch>.` and treat the work as generation 0.

**`ready-for-agent`**: an agent brief, durable (behaviour and interfaces, no file paths or line numbers):

```markdown
## What to do
<the behaviour wanted, from the user's side>

## Why
<what was seen, and why it was left out of #<ticket>>

## Acceptance criteria
- [ ] <checkable criterion>

## Where it is tested
<the seam that checks the behaviour, chosen by the repo's testing rules (for example the core's interface, a module without UI, an end-to-end test or a visual review), and why there>

## Reproduction (bugs only)
<the failing test from step 3>

## Out of scope
<what not to touch>
```

**`ready-for-human`, decision**: a decision card. The user should be able to choose without investigating:

```markdown
## Decision needed
<one question>

## Options
1. <option>: <what it means for the app>
2. <option>: <what it means for the app>

## Recommendation
<which option and why, in two lines at most>

## Meanwhile
<what the agent did on the branch while waiting, such as "followed DESIGN.md">
```

**`ready-for-human`, manual work**: what exactly the user has to do, why an agent can't, and how to check that it's done.

**`someday`**: what was seen, what you tried in step 3 to reproduce it, and what would confirm it.

## 8. Confirm (only with `--confirm`)

Show the plan as a table: title, labels, one line on why that state label, its parent if any, and its planned "blocked by" links with the reason for each. Wait for the user. Apply their corrections, then go on.

## 9. Create and link

Create each one as a standalone issue: the origin line links it to the ticket without tying their lifecycles.

Then apply step 6's plan. The dependency and sub-issue endpoints take the issue's **id**, not its number:

```
id_of() { gh api "repos/{owner}/{repo}/issues/$1" --jq '.id'; }

# <blocked> is blocked by <blocker>
gh api -X POST "repos/{owner}/{repo}/issues/<blocked>/dependencies/blocked_by" -F issue_id="$(id_of <blocker>)"

# <child> becomes a sub-issue of <parent>
gh api -X POST "repos/{owner}/{repo}/issues/<parent>/sub_issues" -F sub_issue_id="$(id_of <child>)"
```

Pause about a second between writes to avoid GitHub's secondary rate limit. If a link fails, add a `Blocked by #<blocker>` or `Parent: #<parent>` line to the issue's body instead, and flag it in the report.

If the branch already has an open PR (`gh pr view --json number,body`), append a `Follow-ups` list with the new issue numbers to its body.

## 10. Report

Write the report as a table of every issue created: number, title, labels, parent, "blocked by" links, and the one-line reason for its state label. Then list the links added to existing issues, the links left out because they would close a cycle, the candidates fixed here (each with its commit), and every candidate dropped in step 2 or step 5 (each with what was seen and its reason, in a line or two), so the user can rescue one.

Post the report where it outlives this session, since no one may be reading it: as a PR comment if the branch has an open PR (`gh pr comment <number> --body-file <file>`), otherwise as a comment on the ticket (`gh issue comment <ticket> --body-file <file>`). Give it in the reply too.
