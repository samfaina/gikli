---
name: settle-parked
description: Go through the open `someday` issues with the maintainer one at a time, propose for each whether to close, promote, ask or keep it and why, and apply what the maintainer decides. Use when the daily parked-issues run starts, or when asked to settle the parked issues.
---

# Settle parked issues

A `someday` issue waits on the maintainer and no agent picks it up (`docs/agents/triage-labels.md`). This skill is the maintainer's **conversation** about them: one issue at a time, a proposal with its reason, their decision, then the change on GitHub. The maintainer decides every issue; nothing changes on GitHub before their answer to that issue.

Talk to the maintainer in Spanish. Write everything that goes to GitHub in English.

## 1. Read the rules

Read `docs/agents/triage-labels.md`, `docs/agents/issue-tracker.md`, the classification table and body templates of `.claude/skills/file-follow-ups/SKILL.md` (the bar for `ready-for-agent` and the shape of a decision card), `PRODUCT.md`, and the ADRs and `DESIGN.md` sections an issue names. Read code and docs from `origin/main` (`git fetch origin`, then `git show origin/main:<path>`), never from whatever branch the checkout is on.

## 2. List what to settle

```
gh issue list --state open --label someday --limit 200 --json number,title,body,createdAt,comments
```

An issue whose latest comment carries `<!-- settle-parked -->` was kept by the maintainer: skip it unless that comment is more than 30 days old, or a comment without the marker came after it. Order the rest oldest first. Read the `Parked` section of the roadmap issue (the open issue labelled `roadmap`) for the recommendation `groom-backlog` left; it is a starting point, not a verdict.

Say in one line how many issues there are to settle, then start.

## 3. Prepare one proposal

For the next issue, check before proposing:

- whether what it describes still holds on `origin/main` (read the code it names; for a bug, whether it still happens);
- whether an open or closed issue already tracks it (`gh issue list --state all --search "<terms>"`);
- whether it serves `PRODUCT.md` or an open parent issue;
- whether it changes code that an open ticket's branch rewrites and has not merged.

Then pick one proposal:

| Proposal | When |
|---|---|
| **Close** | It no longer holds, it is fixed, another issue tracks it, or nothing in `PRODUCT.md` or an open parent asks for it. |
| **Promote** to `ready-for-agent` | It meets the `ready-for-agent` bar of `file-follow-ups`: clear behaviour, checkable acceptance criteria, agrees with `DESIGN.md` and the ADRs, no outside access. The queue cap does not apply here: the maintainer is deciding. |
| **Ask** as `ready-for-human` | A decision settles it, or it needs manual work only the maintainer can do (a screen reader run, a device). |
| **Keep** | Nothing has changed and it is still worth confirming later. |

## 4. Ask the maintainer

Post one message for this issue and wait for the answer. Never ask about two issues in one message.

```markdown
**#<n> <title>** (<link>)

<what the issue says, in one or two lines>

**Lo que he comprobado:** <what you read in the code, the tracker or the docs, with paths>

**Propuesta:** <Cerrar | Promover a ready-for-agent | Preguntar como ready-for-human | Mantener>
**Por qué:** <the reason, in two or three lines>
**Lo que cambiaría en GitHub:** <labels, links, body, comment or close, exactly>

¿Lo aplico? (sí / otra opción / mantener / saltar / parar)
```

For **Promote**, show the acceptance criteria and the "Where it is tested" line you would add. For **Ask**, show the one question and the options of the decision card.

## 5. Apply the answer

Apply exactly what the maintainer chose. When they choose another option or add instructions, apply theirs; if what they asked for is unclear, ask once more about this issue before applying.

- **Close:** `gh issue close <n> --reason "not planned" --comment <file>` with the reason, ending with the marker line.
- **Promote:** rewrite the body as a `ready-for-agent` brief (the template in `file-follow-ups`), keeping its `Found while` line, what it saw, and its `Generation:` line. Swap `someday` for `ready-for-agent`. Link it as blocked by any open ticket whose unmerged branch rewrites the code it changes (`gh api -X POST "repos/{owner}/{repo}/issues/<n>/dependencies/blocked_by" -F issue_id=<blocker id>`). Comment the change.
- **Ask:** put a decision card (`## Decision needed`, `## Options`, `## Recommendation`) at the top of the body, with the issue's earlier text under `## Background`, and swap `someday` for `ready-for-human`. Comment the change.
- **Keep:** comment why it stays, in the maintainer's words when they gave any.
- **Skip:** change nothing; it comes up again on the next run.
- **Stop:** change nothing more and go to step 6.

Every comment this skill writes ends with this line, so later runs know the maintainer saw the issue:

```
<!-- settle-parked -->
```

Confirm in one line what changed, with the issue's link, then go back to step 3 for the next issue.

## 6. Report

When every issue is settled, or the maintainer stops, post a summary: what was closed, promoted, asked, kept and skipped, each with its number, and how many are left for the next run. If any were promoted or asked, say that the roadmap shows them after the next `groom-backlog` run.
