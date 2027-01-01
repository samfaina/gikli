# One Long operation at a time per Repository, refused in the core

git's own locks do not keep two operations of gikli apart: a checkout waiting on its `post-checkout` hook holds no lock, so a second checkout, with the local changes saved and restored around it, runs through, and both end as if they had succeeded, the first saying it checked out a branch HEAD is no longer on (#312). gikli also composes actions of several git commands, such as saving local changes, checking out and restoring them, with moments between them that no lock covers. So the core runs one Long operation at a time in a Repository: an action that would start one while another runs there is refused before it changes anything, with a failure that names the running operation and says to wait for it, and nothing is recorded in the Operation Log, as no git ran.

## Considered Options

- **Queue the second operation until the first ends**: it would run on a HEAD and a working tree the user no longer saw when they asked for it.
- **Refuse only in the UI, by disabling the actions**: every view that starts an operation would have to remember to check, and a view that forgot would let it through. Disabling the actions in advance can come on top of the refusal, not instead of it.
- **A table of which operations can run together**, as a fetch beside a checkout: it would need revisiting with every new operation, for little gain.

## Consequences

- No exceptions: a fetch waits for a commit's hook as a checkout does. An exception, if one is wanted, is a decision of its own.
- The whole action the user started holds the Repository, from its first step to its last, not each Long operation it runs: the steps of one action do not refuse each other, and a refusal comes before the first step, so it never leaves local changes saved or files discarded.
- The Repository is free once the operation ends, not once it is asked to cancel: a cancelled git can still be writing the index.
- A Repository is told by its root, so two linked worktrees of one repository each run one. What they share, the refs and the lock of where the history is cut, git's own locks still guard, as the failure explainer tells.
- Short git commands, as renaming or deleting a branch, and reads, as of the changes or the log, are not Long operations and are not refused. Neither is a clone, which has no Repository yet.
- Taking a Repository out of its Project is not a Long operation either, but it is refused while one runs there, as the Project would no longer show how that one goes (#580). It holds nothing: nothing changes in the Repository.
- One read has a Long operation to run: the read of the operation in progress restores the local changes saved around a merge that is over. While the Repository is held it is not refused: it leaves them waiting, and once the Repository is free the core sends `FilesChanged` for the views to read it again. A commit that concludes such a merge restores them itself before it lets the Repository go, so that no restore is left to refuse the push of Commit and push.
