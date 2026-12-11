---
name: groom-backlog
description: Review a repo's open backlog issue by issue, link "blocked by" dependencies between issues, and keep a pinned roadmap issue with the build order up to date. Use on a schedule, after a batch of merges, or when asked to groom the backlog or map dependencies.
argument-hint: "[--full]"
---

# Groom backlog

Keep the development route readable while issues pile up. This skill works on the whole backlog: it links dependencies between issues that were filed at different times by different sessions, and it rewrites one roadmap issue that says what can be built next, what is blocked and which of the user's decisions would unblock the most work.

It **only** adds or removes dependency links, writes comments that explain them and rewrites the roadmap issue. It never changes state labels, closes issues or edits issue bodies: those findings go into the roadmap issue for the user. Never stop to wait for the user.

**Mode.** By default, review only what changed since the last run (step 2). With `--full`, review every open issue.

## 0. Read the repo's rules and find the roadmap

Read what the repo documents about its issue tracker, triage label vocabulary, zones and roadmap.

Find the roadmap issue: the open issue with the `roadmap` label. If there is none, create the label if it is missing, create an issue titled `Roadmap` with that label and pin it (`gh issue pin <number>`). Read the `Last groomed: <ISO timestamp>` line at the end of its body; if there is none, this run is `--full`.

## 1. Snapshot the backlog

Save every open issue to a working file, so later steps read the file and not the API:

```
gh issue list --state open --limit 500 --json number,id,title,labels,body,createdAt,updatedAt > backlog.json
```

For each issue, also save its open blockers, the issues it blocks and its parent:

```
gh api "repos/{owner}/{repo}/issues/<n>/dependencies/blocked_by" --jq '[.[] | select(.state=="open") | .number]'
gh api "repos/{owner}/{repo}/issues/<n>/dependencies/blocking"   --jq '[.[] | select(.state=="open") | .number]'
gh api "repos/{owner}/{repo}/issues/<n>/parent" --jq '.number'   # 404 means no parent
```

Leave the roadmap issue itself out of everything below.

## 2. Pick what to review

- With `--full`: every open issue.
- Otherwise: issues created or updated since `Last groomed`, plus issues one of whose blockers closed since then (their route may have changed).

If nothing qualifies, update the `Last groomed` line, say so in one line and stop.

## 3. Summarise every open issue

Write one line per open issue (all of them, not only those under review, since any of them can be a blocker): what it **needs** to exist first, what it **provides** (interfaces, data, screens, behaviour), and what it **touches** (modules or areas). Read the body to write it; keep the summaries in a working file.

Done when every open issue has its line.

## 4. Review one issue at a time

For each issue under review, in order of number:

1. Compare its summary with every other open issue's summary and list the candidates in either direction: issues it may be blocked by, and issues it may block.
2. For each candidate, read both bodies and decide with these rules. Issue A is blocked by issue B only when A cannot be done or verified without B's change:
   - A uses an interface, data, screen or behaviour that B introduces;
   - A changes code that B rewrites or removes, so doing A first would be wasted or conflict;
   - A's acceptance criteria assume B's behaviour.

   Being in the same area, being related, or "it would be nicer to do B first" is **not** blocking. When unsure, do not link: a false block stalls the factory, while a missing one costs at most an attempt that CI catches.
3. Check its existing links. A link whose reason no longer holds (the blocker's scope changed, or the blocked issue no longer needs it) is stale. Remove a stale link only if this skill added it (its comment carries the `<!-- groom-backlog -->` marker); a link someone else added is never removed, only listed in the roadmap issue as possibly stale.
4. Never add a link that would close a cycle. Check against the current graph, including links added earlier in this run.

Write down each decision (add, remove, or possibly stale) with a one-line reason before moving to the next issue.

## 5. Apply the links

The dependency endpoints take the blocker's **id**, not its number (the `id` field in `backlog.json`):

```
# add: <blocked> is blocked by <blocker>
gh api -X POST "repos/{owner}/{repo}/issues/<blocked>/dependencies/blocked_by" -F issue_id=<blocker-id>

# remove
gh api -X DELETE "repos/{owner}/{repo}/issues/<blocked>/dependencies/blocked_by/<blocker-id>"
```

For each link added, comment on the blocked issue so the user and later runs know why:

```markdown
<!-- groom-backlog -->
Blocked by #<blocker>: <one-line reason>.
```

For each link removed, comment with the same marker and the reason. Pause about a second between writes to avoid GitHub's secondary rate limit.

## 6. Find what needs the user

From the updated graph, collect:

- **Stalled work:** `ready-for-agent` issues blocked, directly or through a chain, by a `ready-for-human`, `needs-info` or `someday` issue. The agent will never reach them on its own.
- **Unblocking power:** for each `ready-for-human` issue, the number of open issues that depend on it, directly or through a chain.
- **Cycles** that already existed (added by someone else).
- **Possible duplicates** noticed while comparing summaries.
- **Off-route issues:** `ready-for-agent` enhancements with no parent issue, which nothing in the roadmap asks for.
- **Parked issues:** every `someday` issue, reviewed or not, since no agent picks them up and the roadmap is where the user sees them. Read its body and the code it names, and recommend one way out: **close** it (it no longer holds, it is fixed, a duplicate, or what it asks no longer serves `PRODUCT.md` or any open parent), **promote** it to `ready-for-agent` (the behaviour is now clear and the acceptance criteria checkable, as for a bug confirmed since), **ask** it as `ready-for-human` (a decision now settles it), or **keep** it parked (nothing changed, still worth confirming). Recommend only; `settle-parked` asks the user about each one and applies what they decide.

## 7. Rewrite the roadmap issue

Replace the roadmap issue's body (`gh issue edit <number> --body-file <file>`) with this, in the repo's language:

```markdown
## Next up
<unblocked `ready-for-agent` issues in build order: an order in which every blocker comes before what it blocks; group by parent issue, parents in number order>

## Waiting on you
<`ready-for-human` issues, sorted by unblocking power, each with how many issues it unblocks and its one-line question>

## Blocked
<every other open issue with open blockers, each with its blockers, `someday` issues aside>

## Parked
<every `someday` issue, oldest first: its title, the recommended way out (close, promote, ask or keep) and the reason in one line>

## Worth a look
<stalled chains, cycles, possible duplicates, possibly stale links, off-route issues; one line each with the issue numbers>

Last groomed: <ISO timestamp of this run>
```

## 8. Report

In the reply, or as a comment on the roadmap issue when no one may be reading this session: how many issues were reviewed, the links added and removed (each with its reason), how many items landed in `Worth a look`, and how many `Parked` issues it recommends closing, promoting or asking.
