# A read that overlaps an operation hiding local changes from git does not move them

Some operations of gikli hide local changes from git for a moment while they run: a commit of a selection takes staged new files left out of it out of the index (ADR-0010), and an operation over Saved local changes puts them in a stash, checks out or merges, and applies the stash again. A read of the changes in that moment, as the changes watcher makes, finds those files unchanged, so the Changelists would take them out of their Changelist, and the commit panel would untick them as they leave the Active changelist and tick them again when they come back. When the read applies what git reported after the operation already put the files back, a file of another Changelist even ends in the Active changelist, ticked for the next commit or amend. A read that overlaps such an operation therefore shows what the last read that none overlapped saw, and the Changelists do not follow it; the first read after the operation does.

## Considered Options

- **Show what git reports, but keep the Changelists and the ticks of the commit panel as they were**: the view would show the changes gone while gikli remembers where they belong, which needs a memory of its own in the core and in the UI for a state that lasts seconds.
- **Show what git reports and let the Changelists follow it, putting the files back afterwards**: what gikli did before. The user's unticks are lost, and a read whose follow lands after the files were put back moves them for good.

## Consequences

- A user action during the operation, such as moving a change or choosing the Active changelist, applies to the Changelists as they were before it.
- A merge over Saved local changes that stops half done, on a conflict, a hook or a cancel, ends the overlap there: the Repository is then really in another state, which the user needs to see, and the Changelists follow it. The saved files leave their Changelists until the merge is over, then go back to them, and an untick of one of them is lost. Restoring them once the merge is over overlaps reads again until the files are back in their Changelists. When another operation hiding local changes overlaps the restore's own read, as a commit of the merge from the commit panel does, that read cannot put them back: gikli keeps, in memory, the Changelist each one goes back to, and the first read that follows git puts them there.
- A checkout by rebase that stops on a conflict also ends the overlap: its saved changes wait in the stash list for the user to restore them, and gikli does not put them back in their Changelists.
