//! The Backup engine: before a history rewrite, gikli saves the state of the branch as a ref in a
//! private namespace (ADR-0003), from which the rewrite can be undone.

use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::git::GitRunner;
use crate::{Failure, Repository, details, failure_of, git_failed_to_start, sync};

/// Where Backups live. Neither the log nor the branch lists show what is there, and a normal push
/// does not send it.
const NAMESPACE: &str = "refs/gikli/backups/";

/// How long a Backup is kept, in seconds: 30 days.
const KEPT_FOR: u64 = 30 * 24 * 60 * 60;

/// The state of a branch gikli saved before a history rewrite, so the rewrite can be undone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    /// The ref that holds it, under `refs/gikli/backups/`, as
    /// `refs/gikli/backups/<seconds since the epoch>/<branch>`, with `HEAD` for a detached HEAD.
    pub reference: String,
    /// The local branch it saved, or None for a detached HEAD.
    pub branch: Option<String>,
    /// The full hash of the commit the branch was on before the rewrite.
    pub commit: String,
}

/// A history rewrite gikli saved a Backup before.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Rewrite {
    /// Undo commit took the last commit off the branch.
    UndoCommit,
    /// Amend replaced the last commit with another.
    Amend,
    /// Checking out a remote branch moved the local branch of the same name to it, and dropped the
    /// commits the remote branch did not have.
    DropLocalCommits,
}

/// Saves `commit`, which `branch` is on, or a detached HEAD when there is no branch, as a Backup of
/// `repository`, and returns it. The Backups saved more than 30 days ago go.
pub(crate) fn save(
    runner: &GitRunner,
    repository: &Repository,
    branch: Option<&str>,
    commit: &str,
) -> Result<Backup, Failure> {
    let root = &repository.root;
    let backups = list(runner, repository)?;
    let now = now();
    // One Backup a second: a rewrite in the same second as another takes the next second free,
    // so no name is taken twice, and none holds another.
    let saved_at = (now..)
        .find(|second| {
            !backups
                .iter()
                .any(|backup| saved_at(backup) == Some(*second))
        })
        .unwrap_or(now);
    let reference = format!("{NAMESPACE}{saved_at}/{}", branch.unwrap_or("HEAD"));
    // An empty old value makes git refuse to write over a Backup there.
    let saved = runner
        .run(
            root,
            &["update-ref", "-m", "gikli: backup", &reference, commit, ""],
        )
        .map_err(git_failed_to_start)?;
    if !saved.success {
        return Err(failure_of(
            runner,
            root,
            &saved,
            Failure::BackupNotSaved {
                folder: root.clone(),
            },
        ));
    }
    delete_expired_of(runner, repository, &backups, now);
    Ok(Backup {
        reference,
        branch: branch.map(str::to_owned),
        commit: commit.to_owned(),
    })
}

/// Deletes `backup`, saved for a rewrite that did not happen. The deletion is best-effort: when it
/// fails, the Backup stays until it expires, and the operation log says why.
pub(crate) fn forget(runner: &GitRunner, repository: &Repository, backup: &Backup) {
    let args = ["update-ref", "-d", &backup.reference, &backup.commit];
    let _ = runner.run(&repository.root, &args);
}

/// Whether the branch `backup` saved, or HEAD when it saved a detached HEAD, is no longer on the
/// commit it holds, so the rewrite it was saved for happened. True when where the branch is cannot
/// be read: keeping a Backup too many is safe, and losing one is not.
pub(crate) fn branch_left(runner: &GitRunner, repository: &Repository, backup: &Backup) -> bool {
    let reference = backup.branch.as_ref().map_or_else(
        || "HEAD".to_owned(),
        |branch| format!("refs/heads/{branch}"),
    );
    details::commit_if_any(runner, repository, &reference).map_or(true, |commit| {
        commit.as_deref() != Some(backup.commit.as_str())
    })
}

/// The Backups of `repository`, by reference. When git cannot list them, no Backup can be saved,
/// and this returns why, with [`Failure::BackupNotSaved`] otherwise.
fn list(runner: &GitRunner, repository: &Repository) -> Result<Vec<String>, Failure> {
    let root = &repository.root;
    let listed = runner
        .run(root, &["for-each-ref", "--format=%(refname)", NAMESPACE])
        .map_err(git_failed_to_start)?;
    if !listed.success {
        return Err(failure_of(
            runner,
            root,
            &listed,
            Failure::BackupNotSaved {
                folder: root.clone(),
            },
        ));
    }
    Ok(listed.stdout_text().lines().map(str::to_owned).collect())
}

/// Deletes the Backups of `repository` saved more than 30 days ago, as [`delete_expired_of`] does.
/// When git cannot list them, they stay until the next time.
pub(crate) fn delete_expired(runner: &GitRunner, repository: &Repository) {
    if let Ok(backups) = list(runner, repository) {
        delete_expired_of(runner, repository, &backups, now());
    }
}

/// Deletes those of `backups`, the Backups of `repository`, saved more than 30 days before `now`. A
/// ref there whose name gikli did not write stays. The deletion is best-effort: one that fails
/// leaves the Backup for the next time, and the operation log says why, as it stands in the way of
/// nothing the user asked for.
fn delete_expired_of(runner: &GitRunner, repository: &Repository, backups: &[String], now: u64) {
    let expired = backups.iter().filter(|backup| {
        saved_at(backup).is_some_and(|saved_at| saved_at.saturating_add(KEPT_FOR) < now)
    });
    for backup in expired {
        let _ = runner.run(&repository.root, &["update-ref", "-d", backup]);
    }
}

/// When the Backup at `reference` was saved, in seconds since the epoch, as its name says.
fn saved_at(reference: &str) -> Option<u64> {
    let (seconds, _branch) = reference.strip_prefix(NAMESPACE)?.split_once('/')?;
    seconds.parse().ok()
}

/// Brings the branch `backup` saved back to the commit it holds, from `head`, the commit the
/// `rewrite` left it on, or no commit. What the rewrite changed in the files stays as it is,
/// uncommitted, as it is the work of an undone or amended commit. Dropped local commits are no
/// work of the user's since: their files come back with them, and the user's local changes stay,
/// as `git reset --keep` keeps them, or nothing changes when one is in the way. When the branch is
/// no longer on `head`, nothing changes and this returns [`Failure::BranchMovedSinceRewrite`], as
/// what was done since would go.
pub(crate) fn restore(
    runner: &GitRunner,
    repository: &Repository,
    rewrite: Rewrite,
    backup: &Backup,
    head: Option<&str>,
) -> Result<(), Failure> {
    let moved = || Failure::BranchMovedSinceRewrite {
        branch: backup.branch.clone(),
    };
    let on_head = sync::head_branch(runner, repository)? == backup.branch;
    let reference = match &backup.branch {
        _ if on_head => "HEAD".to_owned(),
        Some(branch) => format!("refs/heads/{branch}"),
        // HEAD was detached, and is on a branch by now.
        None => return Err(moved()),
    };
    if details::commit_if_any(runner, repository, &reference)?.as_deref() != head {
        return Err(moved());
    }
    let root = &repository.root;
    let restored = if on_head {
        // Moves the branch with HEAD. `--soft` keeps the index and the files as they are, and
        // `--keep` brings back the files of the commits, keeping the local changes.
        let mode = match rewrite {
            Rewrite::UndoCommit | Rewrite::Amend => "--soft",
            Rewrite::DropLocalCommits => "--keep",
        };
        // No `--end-of-options`: before git 2.44, `git reset` takes it for a revision. The commit
        // is a full hash, which no option starts like, and `--` ends the revision.
        runner.run(root, &["reset", mode, &backup.commit, "--"])
    } else {
        let message = "gikli: restore backup";
        let old_value = head.unwrap_or_default();
        let args = [
            "update-ref",
            "-m",
            message,
            &reference,
            &backup.commit,
            old_value,
        ];
        runner.run(root, &args)
    }
    .map_err(git_failed_to_start)?;
    if !restored.success {
        return Err(failure_of(
            runner,
            root,
            &restored,
            Failure::BackupNotRestored {
                folder: root.clone(),
            },
        ));
    }
    Ok(())
}

/// The seconds since the epoch.
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs())
}
