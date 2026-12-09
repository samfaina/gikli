//! The integration engine's cherry-pick: commits the user selected in the log, brought onto the
//! current branch in order.

use std::fs;
use std::io;
use std::path::Path;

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
        .run(
            &repository.root,
            &["merge-base", "--is-ancestor", commit, "HEAD"],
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

/// What is left of a cherry-pick once gikli forgot the commit git made for it, as
/// [`forget_made`] tells.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Forgotten {
    /// Nothing: the cherry-pick is over.
    Over,
    /// git's sequencer, with the commits it has left after the one it made, if any: the
    /// cherry-pick is in progress, and going on picks them.
    Sequence,
    /// Nothing is forgotten: git picked the commit alone, with no sequencer, so forgetting it
    /// would end the cherry-pick. It stays in progress, and going on must forget the commit first.
    NotYet,
}

/// Forgets the commit the cherry-pick in progress in `repository` is on, which git made before the
/// user cancelled it, as [`made_before_cancel`] tells, as git does once that commit's `post-commit`
/// ran. When it was the last commit git's sequencer had to pick, if git picks several, and nothing
/// `more_waits` after it, as the runs gikli has left to pick, the cherry-pick is over. Otherwise
/// the sequencer stays, as git leaves it when the user made the commit it stopped on, so the
/// actions on the cherry-pick go on with what is left, or abort it.
pub(crate) fn forget_made(
    runner: &GitRunner,
    repository: &Repository,
    more_waits: bool,
) -> Result<Forgotten, Failure> {
    let git_dir = in_progress::git_dir(runner, repository)?;
    let commands = in_progress::sequence_commands(&git_dir);
    // The sequencer lists the commit it is on first.
    let sequence_goes_on = commands.as_ref().is_some_and(|commands| commands.len() > 1);
    if !sequence_goes_on && !more_waits {
        quit(runner, repository)?;
        return Ok(Forgotten::Over);
    }
    if commands.is_none() {
        return Ok(Forgotten::NotYet);
    }
    forget_in_sequence(runner, repository, &git_dir)?;
    Ok(Forgotten::Sequence)
}

/// Forgets the commit git's sequencer is on in `repository`, whose git directory is `git_dir`, as
/// git does once it made it: it forgets `CHERRY_PICK_HEAD` and the message it prepared, and
/// records HEAD as the commit the cherry-pick may be aborted from, which it compares HEAD with to
/// tell whether the user moved it since.
fn forget_in_sequence(
    runner: &GitRunner,
    repository: &Repository,
    git_dir: &Path,
) -> Result<(), Failure> {
    let root = &repository.root;
    let failed = || Failure::CherryPickFailed {
        folder: root.clone(),
    };
    let deleted = runner
        .run(root, &["update-ref", "-d", "CHERRY_PICK_HEAD"])
        .map_err(git_failed_to_start)?;
    if !deleted.success {
        return Err(failure_of(runner, root, &deleted, failed()));
    }
    let head = in_progress::head(runner, repository)?.ok_or_else(failed)?;
    let forgotten = remove_if_there(&git_dir.join("MERGE_MSG")).and_then(|()| {
        fs::write(
            in_progress::sequencer_dir(git_dir).join("abort-safety"),
            format!("{head}\n"),
        )
    });
    forgotten.map_err(|_| failed())
}

/// Removes the file at `path`, which may be gone already.
fn remove_if_there(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Quits the cherry-pick in progress in `repository`, keeping what it picked: git forgets the
/// commit it is on, the message it prepared, and the commits its sequencer had left, if any.
fn quit(runner: &GitRunner, repository: &Repository) -> Result<(), Failure> {
    let root = &repository.root;
    let quit = runner
        .run(root, &["cherry-pick", "--quit"])
        .map_err(git_failed_to_start)?;
    if !quit.success {
        let failed = Failure::CherryPickFailed {
            folder: root.clone(),
        };
        return Err(failure_of(runner, root, &quit, failed));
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
