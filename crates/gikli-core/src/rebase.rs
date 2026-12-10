//! A rebase git still keeps as in progress once it is complete. git, with the merge backend it
//! rebases with by default, moves the branch the rebase takes onto the commits it made and puts
//! HEAD back on it, then runs `post-rewrite`, its last hook, and only after that moves the other
//! branches it updates, brings back the local changes it put aside, and forgets the rebase. A
//! cancel while that hook runs leaves the rebase complete, but in progress, whether gikli ran
//! `git rebase` itself or through a pull or an action that ran it. With the apply backend
//! (`rebase.backend`), git runs `post-rewrite` before it puts HEAD back on the branch, so a
//! cancel there leaves a rebase that is not complete.

use std::path::Path;

use crate::git::GitRunner;
use crate::{Failure, Repository, failure_of, git_failed_to_start, in_progress, sync};

/// Whether git keeps a rebase as in progress in `repository` that is complete, as
/// [`kept_complete`] tells of its git directory and the branch HEAD is on.
pub(crate) fn kept_once_complete(
    runner: &GitRunner,
    repository: &Repository,
) -> Result<bool, Failure> {
    let git_dir = in_progress::git_dir(runner, repository)?;
    let on = sync::head_branch(runner, repository)?;
    Ok(kept_complete(&git_dir, on.as_deref()))
}

/// Whether the git directory `git_dir`, with HEAD on the local branch `on`, keeps a rebase as in
/// progress that is complete, as when a cancel stopped it in `post-rewrite`: HEAD is on the branch
/// the rebase takes, as git keeps it in `head-name`, with no other branch left to move onto the
/// commits it made, as git moves those after the hook. False when git keeps no rebase, and when
/// the rebase takes no branch, as one of a detached HEAD. Local changes git put aside for the
/// rebase and has not brought back are left waiting for the user, which
/// [`in_progress::rebase_autostash_waiting`] tells.
pub(crate) fn kept_complete(git_dir: &Path, on: Option<&str>) -> bool {
    let (Some(branch), Some(takes)) = (on, in_progress::rebase_head_name(git_dir)) else {
        return false;
    };
    in_progress::is_rebasing(git_dir)
        && !in_progress::rebase_refs_left_to_update(git_dir)
        && takes == format!("refs/heads/{branch}")
}

/// Quits the rebase git keeps as in progress in `repository` once it is complete, as
/// [`kept_once_complete`] tells, if git still keeps it: git forgets it, as it does itself after
/// `post-rewrite`, and moves neither HEAD nor any branch. When git fails to, this returns the
/// failure `failed` gives, explained.
pub(crate) fn quit_complete(
    runner: &GitRunner,
    repository: &Repository,
    failed: impl FnOnce() -> Failure,
) -> Result<(), Failure> {
    // git refuses to quit a rebase it forgot already.
    if !in_progress::is_rebasing(&in_progress::git_dir(runner, repository)?) {
        return Ok(());
    }
    let root = &repository.root;
    let quit = runner
        .run(root, &["rebase", "--quit"])
        .map_err(git_failed_to_start)?;
    if !quit.success {
        return Err(failure_of(runner, root, &quit, failed()));
    }
    Ok(())
}
