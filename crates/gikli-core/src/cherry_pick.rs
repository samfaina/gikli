//! The integration engine's cherry-pick: commits the user selected in the log, brought onto the
//! current branch in order.

use serde::{Deserialize, Serialize};

use crate::git::GitRunner;
use crate::in_progress::{self, OperationKind};
use crate::{Failure, Repository, details, failure_of, git_failed_to_start, revert, undo_commit};

/// The commits `revisions` of `repository` name, by their full hashes, in the same order, once
/// none of them is on the current branch already. One that is returns
/// [`Failure::CommitOnCurrentBranch`], and one that names no commit
/// [`Failure::RevisionNotFound`].
pub(crate) fn commits_to_pick(
    runner: &GitRunner,
    repository: &Repository,
    revisions: &[String],
) -> Result<Vec<String>, Failure> {
    let mut commits = Vec::with_capacity(revisions.len());
    for revision in revisions {
        let commit = details::resolve(runner, repository, revision)?;
        if on_current_branch(runner, repository, &commit)? {
            return Err(Failure::CommitOnCurrentBranch { commit });
        }
        commits.push(commit);
    }
    Ok(commits)
}

/// Whether HEAD of `repository` reaches `commit`, so the current branch holds it.
pub(crate) fn on_current_branch(
    runner: &GitRunner,
    repository: &Repository,
    commit: &str,
) -> Result<bool, Failure> {
    let reached = runner
        .ask(
            &repository.root,
            &["merge-base", "--is-ancestor", commit, "HEAD"],
            &[1],
        )
        .map_err(git_failed_to_start)?;
    Ok(reached.success)
}

/// Commits that one git cherry-pick picks in a row, all with where they came from added to their
/// message or all without.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Run {
    /// Whether git adds `(cherry picked from commit <hash>)` to the message of each commit.
    pub adds_picked_from: bool,
    /// The commits, by their full hashes, in the order to pick them.
    pub commits: Vec<String>,
}

impl Run {
    /// The arguments after `git` of the cherry-pick of the run.
    pub fn args(&self) -> Vec<String> {
        let mut args = vec!["cherry-pick".to_owned()];
        if self.adds_picked_from {
            args.push("-x".to_owned());
        }
        args.push("--end-of-options".to_owned());
        args.extend(self.commits.iter().cloned());
        args
    }
}

/// Whether git made the commit the cherry-pick in `repository` is on before the user cancelled it,
/// as while that commit's `post-commit` runs. git's sequencer makes each commit in its own process
/// and forgets the commit it picked, which it names `CHERRY_PICK_HEAD`, only after that hook. Once
/// it made it, HEAD moved from `head_before`, where it was as git started, and nothing is left
/// staged; before that, git staged what it picked.
pub(crate) fn made_before_cancel(
    runner: &GitRunner,
    repository: &Repository,
    head_before: &Option<String>,
) -> Result<bool, Failure> {
    let stop = in_progress::stop(runner, repository, OperationKind::CherryPick)?;
    Ok(stop.stopped_on.is_some()
        && stop.head != *head_before
        && revert::staged_paths(runner, repository)?.is_empty())
}

/// Whether the commit git made before a cancel, as [`made_before_cancel`] tells, was the last one
/// of the cherry-pick in progress in `repository`: git picked it alone, with no sequencer, or its
/// sequencer, which lists the commit it is on first, lists none after it.
pub(crate) fn made_the_last(runner: &GitRunner, repository: &Repository) -> Result<bool, Failure> {
    let git_dir = in_progress::git_dir(runner, repository)?;
    let commands = in_progress::sequence_commands(&git_dir).unwrap_or_default();
    Ok(commands.len() <= 1)
}

/// Quits the cherry-pick in progress in `repository`, keeping what it picked: git forgets the
/// commit it is on and the message it prepared, as it does itself once it made that commit, and
/// the commits its sequencer had left, if any.
pub(crate) fn quit(runner: &GitRunner, repository: &Repository) -> Result<(), Failure> {
    run_git(runner, repository, &["cherry-pick", "--quit"])
}

/// Aborts the cherry-pick in progress in `repository`, whose commit git made before the user
/// cancelled it, as [`made_before_cancel`] tells: HEAD and the files go back to what they were
/// before git started, the commit before the one it picked alone, or where its sequencer started.
/// git's own abort keeps them where they are, as HEAD moved since it last recorded where it may
/// abort from, which it does only once that commit's `post-commit` ran.
pub(crate) fn abort_made(runner: &GitRunner, repository: &Repository) -> Result<(), Failure> {
    let git_dir = in_progress::git_dir(runner, repository)?;
    let start = in_progress::sequence_start(&git_dir).unwrap_or_else(|| "HEAD~1".to_owned());
    run_git(runner, repository, &["reset", "--quiet", "--merge", &start])?;
    quit(runner, repository)
}

/// Runs git with `args` in `repository`, and fails with what failed, explained, or
/// [`Failure::CherryPickFailed`].
fn run_git(runner: &GitRunner, repository: &Repository, args: &[&str]) -> Result<(), Failure> {
    let root = &repository.root;
    let run = runner.run(root, args).map_err(git_failed_to_start)?;
    if !run.success {
        let failed = Failure::CherryPickFailed {
            folder: root.clone(),
        };
        return Err(failure_of(runner, root, &run, failed));
    }
    Ok(())
}

/// `commits` of `repository`, in order, as the runs git picks them in: with `adds_picked_from`, each commit
/// that a protected branch of a remote holds has where it came from added to its message, and
/// the others do not, so a run ends where that changes.
pub(crate) fn runs(
    runner: &GitRunner,
    repository: &Repository,
    commits: &[String],
    adds_picked_from: bool,
) -> Result<Vec<Run>, Failure> {
    let mut runs: Vec<Run> = Vec::new();
    for commit in commits {
        let adds = adds_picked_from
            && undo_commit::protected_branch_holding(runner, repository, commit)?.is_some();
        match runs.last_mut() {
            Some(run) if run.adds_picked_from == adds => run.commits.push(commit.clone()),
            _ => runs.push(Run {
                adds_picked_from: adds,
                commits: vec![commit.clone()],
            }),
        }
    }
    Ok(runs)
}
