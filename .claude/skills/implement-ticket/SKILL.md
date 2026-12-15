---
name: implement-ticket
description: Implement a gikli ticket or spec: test-first, the visual review when it changes ui/, code review, commit, and the few findings that carry forward filed at the end. Adapted from Matt Pocock's implement skill (MIT).
argument-hint: "<ticket or spec> [--confirm-follow-ups | --no-follow-ups]"
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

The ticket's acceptance criteria are the finish line: the work is done when each of them holds and nothing that worked before is broken.

When the change touches `ui/`, read `DESIGN.md` before writing UI code.

Call the Skill tool with "tdd" where possible, at pre-agreed seams.

Run typechecking regularly, single test files regularly, and the full test suite once at the end.

Once the code works, and if it changes `ui/`, call the Skill tool with "ui-visual-review".

Then call the Skill tool with "code-review" to review the work, visual fixes included. From its report, fix every acceptance criterion it finds unmet and every bug the diff causes, test-first. Take or leave each smell it raises on this branch. Every other finding ends here, by the "Review findings" rule in `CLAUDE.md`.

Commit your work to the current branch.

Then, if a finding carries forward under that rule, call the Skill tool with "file-follow-ups", passing the ticket number as its argument, plus `--confirm` only if the arguments contain `--confirm-follow-ups`. If the arguments contain `--no-follow-ups`, file nothing and list those findings instead, so the user can file them by hand.

End with the summary that rule describes: what changed, how it was verified, and the findings that carried forward, each with its issue number.
