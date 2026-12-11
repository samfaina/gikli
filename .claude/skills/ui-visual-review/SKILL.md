---
name: ui-visual-review
description: Visual review loop for UI changes (capture, critique, fix, polish, audit). Use after implementing any change under ui/ and before running code-review.
---

# UI visual review

Run this after the code for a UI change works and before code-review. It does not implement, review code or commit: those stay with the skill that called it.

1. **Capture.** Run `npm run screenshots` (Windows only), as `docs/design/after/README.md` describes, into `docs/design/after`: it drives the debug build against the real core, with no mock mode, and captures every scene in light and dark. A state the change touches that no scene reaches gets a scene in `e2e/screenshots/scenes.js` first.
2. **Critique.** Run the `impeccable` skill's `critique` command on the captures and the changed files.
3. **Fix.** Fix the findings that go against `DESIGN.md` or the ticket. If a finding contradicts `DESIGN.md`, don't fix it: list it for the user.
4. **Loop.** Repeat steps 1–3 until the critique has nothing relevant left, up to 3 rounds.
5. **Polish.** Run the `impeccable` skill's `polish` command, then `audit` on the changed files.
6. **Hand back.** Show the final captures and any findings left open, then return to the calling skill so it continues with code-review.
