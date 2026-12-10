---
name: implement-ui
description: Implement a UI ticket or spec, with a visual review loop before code review and follow-up issues filed at the end. Adapted from Matt Pocock's implement skill (MIT).
argument-hint: "<ticket or spec> [--confirm-follow-ups]"
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

Read `DESIGN.md` before writing any UI code.

Call the Skill tool with "tdd" where possible, at pre-agreed seams.

Run typechecking regularly, single test files regularly, and the full test suite once at the end.

Once the code works, call the Skill tool with "ui-visual-review".

Then call the Skill tool with "code-review" to review the work, visual fixes included.

Commit your work to the current branch.

Then call the Skill tool with "file-follow-ups", passing the ticket number as its argument, plus `--confirm` only if the arguments contain `--confirm-follow-ups`.
