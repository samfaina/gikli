//! The integration engine's merge into current: the merge of a branch into the one HEAD is on, as
//! the branch selector offers it, and what blocks one: the files that keep git from merging, told
//! from what the Repository holds rather than from git's translated sentences, as the failure
//! explainer does.

use std::collections::BTreeSet;
use std::path::PathBuf;

use crate::checkout::{
    changed_paths, local_changes_in_the_way, moved_and_staged, untracked_in_the_way,
};
use crate::explainer::{ExplainedMessage, Explanation, NextStep};
use crate::git::GitRunner;
use crate::{
    Failure, RefLabel, Repository, details, explainer, failure_of, git_failed_to_start, in_progress,
};

/// A merge, ready to run.
pub(crate) struct Planned {
    /// The commit the merge brings in, by its full hash.
    pub commit: String,
    /// The arguments after `git` of the merge.
    pub args: Vec<String>,
}

/// The merge of `branch` into the current branch of `repository`, once the branch is known to be
/// there. One that is not returns [`Failure::RevisionNotFound`] with its name.
pub(crate) fn plan(
    runner: &GitRunner,
    repository: &Repository,
    branch: &RefLabel,
) -> Result<Planned, Failure> {
    let full_name = branch.full_name();
    let commit = details::resolve_known_as(runner, repository, &full_name, &branch.name)?;
    let named = given_name(runner, repository, branch, &full_name)?;
    Ok(Planned {
        commit,
        args: ["merge", "--no-edit", "--end-of-options", &named]
            .map(str::to_owned)
            .into(),
    })
}

/// The name to give git for `branch` of `repository`, whose whole reference is `full_name`: the
/// name the user knows when git takes it for that reference, so the message git writes names the
/// branch as the user knows it, as `Merge branch 'feature'`, and the whole reference when another
/// one of that name, such as a tag, would get in the way.
fn given_name(
    runner: &GitRunner,
    repository: &Repository,
    branch: &RefLabel,
    full_name: &str,
) -> Result<String, Failure> {
    // git would take a name that starts with `-` for an option.
    if branch.name.starts_with('-') {
        return Ok(full_name.to_owned());
    }
    let taken = runner
        // git fails with 128 for a name it takes for nothing.
        .ask(
            &repository.root,
            &["rev-parse", "--symbolic-full-name", &branch.name],
            &[128],
        )
        .map_err(git_failed_to_start)?;
    let unambiguous = taken.success && taken.stdout_text().trim() == full_name;
    Ok(if unambiguous {
        branch.name.clone()
    } else {
        full_name.to_owned()
    })
}

/// The failure of `planned`, a merge in `repository`, when files block it. None when none does,
/// and git, when it refused, failed for another reason.
///
/// A merge that fast-forwards, as `merge.ff` lets it, checks the commit out, which the same files block as a checkout. Any
/// other merge combines what both sides changed since their merge base, and git starts none while
/// a change is staged, or while a file it would change has changes on disk. A file deleted on disk
/// only does not count, as nothing on disk would be lost. A file git does not track blocks either
/// way where the commit brings a file in at its path, a folder above it or under it.
pub(crate) fn blocked(
    runner: &GitRunner,
    repository: &Repository,
    planned: &Planned,
) -> Result<Option<Failure>, Failure> {
    let commit = planned.commit.as_str();
    let fast_forward = fast_forward(runner, repository)?;
    // The merge base a merge that does not fast-forward combines both sides from.
    let combined_from = match merge_base(runner, repository, commit)? {
        // With no commit yet, the merge checks the commit out.
        None if !details::exists(runner, repository, "HEAD")? => None,
        // Histories that share no commit git merges with none of these.
        None => return Ok(None),
        Some(base) if base == commit => return Ok(None),
        Some(base)
            if fast_forward != FastForward::Never
                && base == details::resolve(runner, repository, "HEAD")? =>
        {
            None
        }
        Some(base) => Some(base),
    };
    // A merge that may only fast-forward and cannot fails for that, whatever the files hold.
    if combined_from.is_some() && fast_forward == FastForward::Only {
        return Ok(None);
    }
    let (moved, local_changes) = match combined_from {
        None => {
            let (moved, staged) = moved_and_staged(runner, repository, commit)?;
            let local = local_changes_in_the_way(runner, repository, commit, &moved, &staged)?;
            (moved, local)
        }
        Some(base) => {
            let moved = changed_paths(runner, repository, &["diff-tree", "-r"], &[&base, commit])?;
            let mut local =
                changed_paths(runner, repository, &["diff-index", "--cached"], &["HEAD"])?;
            let unstaged = changed_paths(runner, repository, &["diff", "--diff-filter=d"], &[])?;
            local.extend(unstaged.intersection(&moved).cloned());
            (moved, local.into_iter().collect())
        }
    };
    let untracked_files = untracked_in_the_way(runner, repository, &moved, &local_changes)?;
    let blocks = !local_changes.is_empty() || !untracked_files.is_empty();
    Ok(blocks.then(|| Failure::MergeBlocked {
        folder: repository.root.clone(),
        local_changes,
        untracked_files,
    }))
}

/// Quits the merge git was making in `repository`, once it made it: git runs `post-merge` before
/// it forgets it, and a cancel while that hook runs leaves it behind as a merge in progress, which
/// git would make a second merge commit of.
pub(crate) fn quit_made(runner: &GitRunner, repository: &Repository) -> Result<(), Failure> {
    let root = &repository.root;
    let quit = runner
        .run(root, &["merge", "--quit"])
        .map_err(git_failed_to_start)?;
    if !quit.success {
        let failed = Failure::MergeFailed {
            folder: root.clone(),
        };
        return Err(failure_of(runner, root, &quit, failed));
    }
    Ok(())
}

/// Whether git put the local changes of `repository` aside for a merge, as `--autostash` and
/// `merge.autostash` do, and has not brought them back yet. It brings them back once the merge is
/// over, after `post-merge`, so a cancel just before that leaves them aside.
pub(crate) fn autostash_waiting(
    runner: &GitRunner,
    repository: &Repository,
) -> Result<bool, Failure> {
    let named = runner
        .ask(
            &repository.root,
            &["rev-parse", "--quiet", "--verify", "MERGE_AUTOSTASH"],
            &[1],
        )
        .map_err(git_failed_to_start)?;
    Ok(named.success)
}

/// The best common ancestor of HEAD of `repository` and `commit`, by its full hash, or None when
/// they have none, as when HEAD has no commit yet.
fn merge_base(
    runner: &GitRunner,
    repository: &Repository,
    commit: &str,
) -> Result<Option<String>, Failure> {
    let base = runner
        // With no common ancestor git fails with 1, and with 128 while HEAD has no commit.
        .ask_when(
            &repository.root,
            &["merge-base", "HEAD", commit],
            |code, _, stderr| code == 1 || (code == 128 && stderr.contains("HEAD")),
        )
        .map_err(git_failed_to_start)?;
    Ok(base.success.then(|| base.stdout_text().trim().to_owned()))
}

/// Whether git fast-forwards a merge, as `merge.ff` says.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum FastForward {
    /// When it can, as by default.
    Allowed,
    /// Never: every merge makes a merge commit.
    Never,
    /// Only: a merge that cannot fast-forward fails.
    Only,
}

/// How git fast-forwards a merge in `repository`, as `merge.ff` says.
pub(crate) fn fast_forward(
    runner: &GitRunner,
    repository: &Repository,
) -> Result<FastForward, Failure> {
    Ok(fast_forward_configured(runner, repository, "merge.ff")?.unwrap_or(FastForward::Allowed))
}

/// How git fast-forwards the merge of a pull in `repository` that merges, which `no_ff` says, as
/// `--no-ff` does, or else `pull.ff`, or else `merge.ff`, as git reads them. A pull that may only
/// fast-forward has no merge to undo, so it is not asked about.
pub(crate) fn fast_forward_of_pull(
    runner: &GitRunner,
    repository: &Repository,
    no_ff: bool,
) -> Result<FastForward, Failure> {
    if no_ff {
        return Ok(FastForward::Never);
    }
    match fast_forward_configured(runner, repository, "pull.ff")? {
        Some(configured) => Ok(configured),
        None => fast_forward(runner, repository),
    }
}

/// What the setting `key` says of how git fast-forwards, if it is set.
fn fast_forward_configured(
    runner: &GitRunner,
    repository: &Repository,
    key: &str,
) -> Result<Option<FastForward>, Failure> {
    let config = runner
        .ask(&repository.root, &["config", "--get", key], &[1])
        .map_err(git_failed_to_start)?;
    let value = config.stdout_text().trim().to_lowercase();
    Ok(match value.as_str() {
        "" => None,
        "only" => Some(FastForward::Only),
        "false" | "no" | "off" | "0" => Some(FastForward::Never),
        _ => Some(FastForward::Allowed),
    })
}

/// What a merge in a Repository was like before git ran it, which undoing it needs once the user
/// cancels it.
pub(crate) struct Before {
    /// The commit HEAD was on, or None when it had none yet.
    head: Option<String>,
    /// Whether the index held nothing but what HEAD does.
    nothing_staged: bool,
}

impl Before {
    /// What `repository` is like now.
    pub(crate) fn take(runner: &GitRunner, repository: &Repository) -> Result<Self, Failure> {
        let head = in_progress::head(runner, repository)?;
        let nothing_staged = match head {
            Some(_) => staged_paths(runner, repository)?.is_empty(),
            None => false,
        };
        Ok(Self {
            head,
            nothing_staged,
        })
    }
}

/// The commit a merge brings in, and how git fast-forwards it.
pub(crate) struct Incoming {
    /// The commit, by its full hash, or None when git fetched it and it is what `FETCH_HEAD` names.
    pub commit: Option<String>,
    pub fast_forward: FastForward,
}

/// What became of a merge the user cancelled, once gikli looked at what it left.
pub(crate) enum Cancelled {
    /// The merge left nothing that gikli undoes: it was not a merge that makes a commit, or it
    /// ended anywhere but before git recorded it.
    NothingToUndo,
    /// The incoming changes are no longer staged: git undid the merge. `autostash` is the stash
    /// that holds the local changes git put aside for it, now in the stash list, if it put any.
    Undone { autostash: Option<String> },
    /// The incoming changes are still staged. `autostash_in_stash_list` says that the local changes
    /// git put aside for the merge wait in the stash list.
    Refused { autostash_in_stash_list: bool },
}

/// Undoes the merge `before` was taken for, cancelled in `repository`, when it was cancelled after
/// git staged its result and before git recorded the merge, as while `pre-merge-commit` runs: git
/// writes `MERGE_HEAD` only after that hook, so the cancel leaves the incoming changes staged, with
/// no merge in progress to abort. `git reset --merge` puts the index and the files the merge wrote
/// back to HEAD, and keeps unstaged changes to other files. When git refuses it, because the user
/// changed a file the merge wrote, nothing is forced.
///
/// Only a merge that makes a merge commit is undone: git refuses one while anything is staged, so
/// nothing staged before it is the user's. A fast-forward can start with unrelated files staged,
/// and the state it leaves when cancelled before HEAD moves looks the same, so it is left as it
/// is. So is a merge that left anything the user may have staged since: the undo goes on only when
/// everything staged is a path the incoming commit changed.
pub(crate) fn undo_unrecorded(
    runner: &GitRunner,
    repository: &Repository,
    before: &Before,
    incoming: &Incoming,
) -> Result<Cancelled, Failure> {
    let Some(head) = &before.head else {
        return Ok(Cancelled::NothingToUndo);
    };
    if in_progress::head(runner, repository)?.as_ref() != Some(head)
        || in_progress::kind(runner, repository)?.is_some()
        || explainer::left_behind_by_cancelled_run(runner, &repository.root).is_some()
    {
        return Ok(Cancelled::NothingToUndo);
    }
    let autostash = autostash_stash(runner, repository)?;
    let staged = staged_paths(runner, repository)?;
    // What git staged is its own when the index held nothing before, or when git put every local
    // change aside, as it does for an autostash, before it merged.
    if staged.is_empty() || !(before.nothing_staged || autostash.is_some()) {
        return Ok(Cancelled::NothingToUndo);
    }
    let commit = match &incoming.commit {
        Some(commit) => Some(commit.clone()),
        None => fetched_commit(runner, repository)?,
    };
    let Some(commit) = commit else {
        return Ok(Cancelled::NothingToUndo);
    };
    let Some(base) = merge_commit_base(runner, repository, head, &commit, incoming.fast_forward)?
    else {
        return Ok(Cancelled::NothingToUndo);
    };
    let merge = Merge {
        head,
        base: &base,
        commit: &commit,
    };
    if merge.left_only_staged(runner, repository, &staged)? && reset_merge(runner, repository)? {
        return Ok(Cancelled::Undone { autostash });
    }
    // git moves what it put aside for the merge to the stash list when it forgets the merge, as it
    // does when it undoes it.
    let in_stash_list = autostash.is_some() && quit_with_autostash(runner, repository)?;
    Ok(Cancelled::Refused {
        autostash_in_stash_list: in_stash_list,
    })
}

/// The cancel that tells the incoming changes of a merge are still staged, and that local changes
/// put aside for it wait in the stash list when `local_changes_in_stash` says so.
pub(crate) fn left_staged(local_changes_in_stash: bool) -> Failure {
    Failure::OperationCancelled {
        left_behind: Some(Explanation {
            message: ExplainedMessage::MergeNotUndone {
                local_changes_in_stash,
            },
            next_step: NextStep::ReviewStagedMerge,
            actions: Vec::new(),
        }),
    }
}

/// Whether `failure` is the cancel [`left_staged`] makes.
pub(crate) fn is_left_staged(failure: &Failure) -> bool {
    matches!(
        failure,
        Failure::OperationCancelled {
            left_behind: Some(Explanation {
                message: ExplainedMessage::MergeNotUndone { .. },
                ..
            })
        }
    )
}

/// `failure`, a cancel [`left_staged`] made, as it tells that the local changes of the user wait in
/// the stash list when `local_changes_in_stash` says so, in addition to what it told before.
pub(crate) fn left_staged_with_stash(failure: Failure, local_changes_in_stash: bool) -> Failure {
    match failure {
        Failure::OperationCancelled {
            left_behind:
                Some(Explanation {
                    message:
                        ExplainedMessage::MergeNotUndone {
                            local_changes_in_stash: already,
                        },
                    ..
                }),
        } => left_staged(already || local_changes_in_stash),
        other => other,
    }
}

/// A merge that makes a merge commit of `commit` into `head`, from their merge base `base`.
struct Merge<'a> {
    head: &'a str,
    base: &'a str,
    commit: &'a str,
}

impl Merge<'_> {
    /// Whether what is staged in `repository`, the paths `staged`, is what the merge staged and
    /// nothing else: undoing the merge then loses nothing of the user's. A path only the incoming
    /// commit changed holds what that commit holds. A path both sides changed holds what git merged
    /// them into, which only a git that can merge without a working tree tells (`git merge-tree
    /// --write-tree`, 2.38): with an older one the merge is not undone. A path the user staged since,
    /// as an edit of a file the merge wrote, matches none of these, and the undo would take it away,
    /// as git does not tell it apart from the merge's own.
    fn left_only_staged(
        &self,
        runner: &GitRunner,
        repository: &Repository,
        staged: &BTreeSet<PathBuf>,
    ) -> Result<bool, Failure> {
        let (base, commit) = (self.base, self.commit);
        let brought = changed_paths(runner, repository, &["diff-tree", "-r"], &[base, commit])?;
        if !staged.is_subset(&brought) {
            return Ok(false);
        }
        let ours = changed_paths(runner, repository, &["diff-tree", "-r"], &[base, self.head])?;
        let differs_from_theirs =
            changed_paths(runner, repository, &["diff-index", "--cached"], &[commit])?;
        let (both, only_theirs): (Vec<_>, Vec<_>) =
            staged.iter().partition(|path| ours.contains(*path));
        if only_theirs
            .iter()
            .any(|path| differs_from_theirs.contains(*path))
        {
            return Ok(false);
        }
        if both.is_empty() {
            return Ok(true);
        }
        let Some(merged) = self.merged_tree(runner, repository)? else {
            return Ok(false);
        };
        let differs_from_merged =
            changed_paths(runner, repository, &["diff-index", "--cached"], &[&merged])?;
        Ok(both.iter().all(|path| !differs_from_merged.contains(*path)))
    }

    /// The tree git merges the two sides into, by its hash, when it can tell without a working
    /// tree and the merge has no conflict.
    fn merged_tree(
        &self,
        runner: &GitRunner,
        repository: &Repository,
    ) -> Result<Option<String>, Failure> {
        let merged = runner
            // git says there are conflicts with 1, and a git before 2.38, which has no such
            // merge, refuses the options with 129.
            .ask(
                &repository.root,
                &[
                    "merge-tree",
                    "--write-tree",
                    "--no-messages",
                    self.head,
                    self.commit,
                ],
                &[1, 129],
            )
            .map_err(git_failed_to_start)?;
        Ok(merged
            .success
            .then(|| {
                merged
                    .stdout_text()
                    .lines()
                    .next()
                    .unwrap_or("")
                    .trim()
                    .to_owned()
            })
            .filter(|tree| !tree.is_empty()))
    }
}

/// The commit `git pull` fetched last in `repository`, which `FETCH_HEAD` names, if it names one.
fn fetched_commit(runner: &GitRunner, repository: &Repository) -> Result<Option<String>, Failure> {
    let named = runner
        .ask(
            &repository.root,
            &["rev-parse", "--quiet", "--verify", "FETCH_HEAD^{commit}"],
            &[1],
        )
        .map_err(git_failed_to_start)?;
    Ok(named.success.then(|| named.stdout_text().trim().to_owned()))
}

/// The paths whose index entry differs from HEAD in `repository`, by path.
fn staged_paths(runner: &GitRunner, repository: &Repository) -> Result<BTreeSet<PathBuf>, Failure> {
    changed_paths(runner, repository, &["diff-index", "--cached"], &["HEAD"])
}

/// The merge base of `head` and `commit` when git makes a merge commit of `commit` into `head`
/// with `fast_forward`, which a merge does unless the commit is merged already or git
/// fast-forwards, or fails because it may only fast-forward.
fn merge_commit_base(
    runner: &GitRunner,
    repository: &Repository,
    head: &str,
    commit: &str,
    fast_forward: FastForward,
) -> Result<Option<String>, Failure> {
    if fast_forward == FastForward::Only {
        return Ok(None);
    }
    let base = merge_base(runner, repository, commit)?;
    Ok(base.filter(|base| {
        base != commit && (fast_forward == FastForward::Never || base.as_str() != head)
    }))
}

/// Runs `git reset --merge` in `repository`, and returns whether git did it. git refuses when a
/// file the merge wrote has changes that are not staged, and changes nothing then.
fn reset_merge(runner: &GitRunner, repository: &Repository) -> Result<bool, Failure> {
    let reset = runner
        .run(&repository.root, &["reset", "--quiet", "--merge"])
        .map_err(git_failed_to_start)?;
    Ok(reset.success)
}

/// The stash git put the local changes of `repository` aside in for a merge, by its full hash, if
/// it did and has not brought them back.
fn autostash_stash(runner: &GitRunner, repository: &Repository) -> Result<Option<String>, Failure> {
    let named = runner
        .ask(
            &repository.root,
            &["rev-parse", "--quiet", "--verify", "MERGE_AUTOSTASH"],
            &[1],
        )
        .map_err(git_failed_to_start)?;
    Ok(named.success.then(|| named.stdout_text().trim().to_owned()))
}

/// Has git forget the merge it was making in `repository`, which moves the stash it put local
/// changes aside in to the stash list, and returns whether it did. `MERGE_HEAD` is not there yet,
/// so this is all it ends.
fn quit_with_autostash(runner: &GitRunner, repository: &Repository) -> Result<bool, Failure> {
    let quit = runner
        .run(&repository.root, &["merge", "--quit"])
        .map_err(git_failed_to_start)?;
    Ok(quit.success)
}
