# Full review

The review of the whole UI, for work that is already merged. Ticket reviews look at one diff each; this one looks for what none of them can see: views that no longer agree with each other, drift from `DESIGN.md` that built up over several tickets, and scenes that changed without anyone meaning to.

Its **scope** is every scene and all of `ui/`, whoever caused what it finds. Its **base** is the last commit on `main` whose subject is `Full visual review of the UI`; without one, all of `ui/` counts as changed.

1. **Branch.** Start a branch from an up-to-date `main`.
2. **Capture.** Run `npm run screenshots -- docs/design/after` for the whole set, light and dark.
3. **Compare.** Compare every capture with the committed one, pixel by pixel, and set aside those that differ only in paths, times and animations. For each other one, find the ticket that meant the change; a change no ticket meant is a finding. Then put the scenes of the different views side by side and check that the same thing looks and behaves the same in each, and as `DESIGN.md` says.
4. **Critique.** Run the `impeccable` skill's `critique` command, both assessments, on the views changed since the base, with the scope above in their prompts.
5. **Settle.** Give every finding one outcome:
   - **Fixed here**, test-first when it is behaviour: a bug or a departure from `DESIGN.md` whose fix needs no product or design decision.
   - **Filed**, as `docs/agents/issue-tracker.md` describes: a bug or a departure from `DESIGN.md` too large for this branch (`ready-for-agent`), or one that waits on a decision (`ready-for-human`). Search the tracker first; an open issue on the same thing gets the evidence as a comment.
   - **Dropped**: ideas and matters of taste.
6. **Loop.** Capture the scenes the fixes touch again and repeat steps 3–5 on them until nothing is left to settle, up to 3 rounds.
7. **Polish.** Run the `impeccable` skill's `polish` command, then `audit`, on the files of `ui/` changed since the base, and settle what they find as in step 5. Capture again the scenes these fixes touch.
8. **Finish.** Call the Skill tool with "code-review" on the branch and fix the bugs it finds. Commit with the subject `Full visual review of the UI`, the new captures included, also when nothing needed a fix: it is the base of the next one. Open a pull request, with the checks `CLAUDE.md` asks for before it.
9. **Report.** Give the user what was fixed, the issues filed, what was dropped (a line each), and the findings still open after the last round.
