---
name: ui-visual-review
description: Visual review loop for UI changes (capture, compare, critique, fix, polish). Use after implementing any change under ui/ and before running code-review.
---

# UI visual review

Run this after the code for a UI change works and before code-review. It checks that the change draws what the ticket asks and makes nothing it touches worse. It does not implement, review code or commit: those stay with the skill that called it.

The review's **scope** is the diff: the scenes the change touches, and the behaviour and lines it changes. A finding is in scope when the change caused it: a touched scene that does not show what the ticket or `DESIGN.md` says, or that is worse than the same scene on `main`. What a touched scene already showed before the change ends with this review, by the "Review findings" rule in `CLAUDE.md`.

1. **Capture.** Run `npm run screenshots` (Windows only), as `docs/design/after/README.md` describes, into `docs/design/after`: it drives the debug build against the real core, with no mock mode, and captures every scene in light and dark. A state the change touches that no scene reaches gets a scene in `e2e/screenshots/scenes.js` first. Write down the touched scenes.
2. **Compare.** Put each touched scene's new capture, light and dark, beside the same capture on `main` (`git show main:docs/design/after/<file>`), and check it against the ticket and `DESIGN.md`.
3. **Critique.** Run the `impeccable` skill's `critique` command on the touched scenes and the changed files, and give its assessments the scope above in their prompts, so each one reports findings in scope only.
4. **Fix.** Fix the findings in scope. A finding that contradicts `DESIGN.md` stays unfixed: hand it back as a conflict for the user.
5. **Loop.** Repeat steps 1–4 until no finding in scope is left, up to 3 rounds.
6. **Polish.** When the change touches styles (CSS, tokens, or the markup a style hangs on), run the `impeccable` skill's `polish` command, then `audit` on the changed files, and act on the findings on changed lines.
7. **Hand back.** Show the final captures of the touched scenes and the findings in scope left open, then return to the calling skill so it continues with code-review.
