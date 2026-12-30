---
name: ui-visual-review
description: Visual review of UI changes (capture, compare, critique, fix). Use after implementing any change under ui/ and before running code-review; with --full, only when the user asks to review the whole UI.
argument-hint: "[--full]"
---

# UI visual review

With `--full` in the arguments, follow [`FULL.md`](FULL.md) instead of the steps below.

Without it, this is the **ticket review**: run it after the code for a UI change works and before code-review. It checks that the change draws and does what the ticket asks and makes nothing it touches worse. It does not implement, review code or commit: those stay with the skill that called it.

Its **scope** is the diff: the scenes the change touches, and the behaviour and lines it changes. A finding is in scope when the change caused it: a touched scene that does not show what the ticket or `DESIGN.md` says, or that is worse than the same scene on `main`. What a touched scene already showed before the change ends with this review, by the "Review findings" rule in `CLAUDE.md`.

1. **Choose the scenes.** List every scene in `e2e/screenshots/scenes.js` that draws something the diff changes, with its launch. A state the change touches that no scene reaches gets a scene there first. When the diff changes a token, or a style or component that several views share, the touched scenes are the whole set.
2. **Capture.** Run `npm run screenshots -- docs/design/after --only=<launch>` once for each launch with a touched scene, with `--no-build` from the second on, or without `--only` for the whole set. `docs/design/after/README.md` describes the command. Compare the captures of the other scenes with git's too: one that differs in more than paths, times and animations is a touched scene. Keep the captures of the touched scenes and restore the rest.
3. **Compare.** Put each touched scene's new capture, light and dark, beside the same capture on `main` (`git show main:docs/design/after/<file>`), and check it against the ticket and `DESIGN.md`.
4. **Critique.** Spawn one subagent as the design reviewer. Give it the ticket, the diff, the touched captures with their pairs on `main`, `DESIGN.md` and the scope above, and point it at "Assessment A: Design Review" in `.claude/skills/impeccable/reference/critique.md` for what to evaluate, leaving out its scores and personas. Ask it above all for the states the captures do not show: the least window size, long and empty content, the focus and the keyboard, and what closes, reopens, fails or changes while the user is in the middle. It drives the debug build to try those that reading the code does not settle, and returns only findings in scope, each with its evidence. This one reviewer is the whole critique here: impeccable's `critique` command, with its detector, belongs to the full review.
5. **Fix.** Fix every finding in scope from steps 3 and 4. A finding that contradicts `DESIGN.md` stays unfixed: hand it back as a conflict for the user.
6. **Check the fixes.** When step 5 changed anything, capture and compare the scenes the fixes touch again, and have the same reviewer check each of its findings and what the fixes changed. Fix what it finds still wrong. Done when every finding is confirmed fixed or is left to hand back; the critique does not start over.
7. **Hand back.** Show the final captures of the touched scenes and the findings in scope left open, then return to the calling skill so it continues with code-review.
