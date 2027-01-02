//! Operations in progress: a merge, rebase, revert or cherry-pick that git stopped half done, as
//! git keeps it in the git directory of the worktree, whoever started it.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::git::GitRunner;
use crate::operation_route::{self, Route};
use crate::{Failure, Repository, git_failed_to_start};

/// A merge, rebase, revert or cherry-pick that is half done in a Repository, with what it is about,
/// how far it got and what the user can do about it. What cannot be told, as git does not keep it
/// and gikli does not know it, is None.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationInProgress {
    pub kind: OperationKind,
    /// What the user can do about it, in the order to offer it: the next step first, which is
    /// resolving while files are in conflict, and going on once none is.
    pub actions: Vec<OperationAction>,
    /// What goes onto or into `target`: the branch a rebase takes, what a merge brings in, or the
    /// commit a revert or a cherry-pick is on. A branch goes by its short name, as `main` or
    /// `origin/main`. The commit of a revert or a cherry-pick, a detached HEAD, and a commit that
    /// no branch or several are on go by their short hash. None for a merge of several branches at
    /// once.
    pub source: Option<String>,
    /// Where it goes: what a rebase goes onto, or the current branch for the others, named as
    /// `source` is.
    pub target: Option<String>,
    /// The commit it is on among those it goes through. None for a merge, and for a revert or a
    /// cherry-pick of a single commit.
    pub step: Option<OperationStep>,
}

/// How far an operation that goes through several commits got.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationStep {
    /// The commit it is on, counted from 1.
    pub number: usize,
    /// How many commits it goes through.
    pub total: usize,
}

impl OperationStep {
    /// The step on the commit `number` of `total`. None when there is no such commit, as before
    /// the first one or after the last.
    pub(crate) fn checked(number: usize, total: usize) -> Option<Self> {
        (1..=total)
            .contains(&number)
            .then_some(Self { number, total })
    }
}

impl OperationInProgress {
    /// The operation of `kind`, half done in `repository`, where files are in conflict or not.
    /// Only its kind and its actions are sure to be there: whatever [`operation_route::read`]
    /// cannot read is None.
    pub(crate) fn read(
        runner: &GitRunner,
        repository: &Repository,
        kind: OperationKind,
        in_conflict: bool,
    ) -> Self {
        let Route {
            source,
            target,
            step,
        } = operation_route::read(runner, repository, kind);
        Self {
            kind,
            actions: kind.actions(in_conflict),
            source,
            target,
            step,
        }
    }
}

/// Which operation is half done.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OperationKind {
    Merge,
    Rebase,
    Revert,
    CherryPick,
}

impl OperationKind {
    /// What the user can do about an operation of this kind, in the order to offer it, while files
    /// are in conflict or not. The step that goes on with it is not offered over conflicts:
    /// resolving them comes first.
    fn actions(self, in_conflict: bool) -> Vec<OperationAction> {
        let next = match (in_conflict, self) {
            (true, _) => OperationAction::Resolve,
            (false, Self::Merge) => OperationAction::CommitMerge,
            (false, _) => OperationAction::Continue,
        };
        // A commit the resolution left empty cannot be continued, only skipped.
        let skip = (self != Self::Merge).then_some(OperationAction::Skip);
        [Some(next), skip, Some(OperationAction::Abort)]
            .into_iter()
            .flatten()
            .collect()
    }

    /// Whether git can take `action` on an operation of this kind, with files in conflict or not:
    /// the files can change between what the user saw and the action.
    pub(crate) fn takes(self, action: OperationAction) -> bool {
        match action {
            OperationAction::Resolve => false,
            OperationAction::Continue | OperationAction::Skip => self != Self::Merge,
            OperationAction::CommitMerge => self == Self::Merge,
            OperationAction::Abort => true,
        }
    }

    /// The git command that started it, which continues and aborts it too.
    fn command(self) -> &'static str {
        match self {
            Self::Merge => "merge",
            Self::Rebase => "rebase",
            Self::Revert => "revert",
            Self::CherryPick => "cherry-pick",
        }
    }
}

/// The names git gives the commit a cherry-pick or a revert stopped on.
const STOPPED_ON: [(&str, OperationKind); 2] = [
    ("CHERRY_PICK_HEAD", OperationKind::CherryPick),
    ("REVERT_HEAD", OperationKind::Revert),
];

/// What the user can do about an operation in progress.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OperationAction {
    /// Opens the conflicts dialog, to resolve the files still in conflict, which the operation
    /// cannot go on over. It is the next step while any is, and git takes no action for it:
    /// [`crate::Gikli::take_operation_action`] refuses it.
    Resolve,
    /// Goes on with the operation once the user resolved the conflicts it stopped on, or did what
    /// it stopped for.
    Continue,
    /// Leaves out the commit a rebase, revert or cherry-pick stopped on, and goes on with the next
    /// one.
    Skip,
    /// Finishes a merge with a commit, with the message git prepared for it.
    CommitMerge,
    /// Gives up the operation, and brings back what HEAD and the files were before it started.
    Abort,
}

/// The kind of the operation in progress in `repository`, if one is.
pub(crate) fn kind(
    runner: &GitRunner,
    repository: &Repository,
) -> Result<Option<OperationKind>, Failure> {
    let git_dir = git_dir(runner, repository)?;
    operation_kind(runner, repository, &git_dir)
}

/// The kind of the operation half done in `repository`, whose git directory is `git_dir`, if one
/// is.
fn operation_kind(
    runner: &GitRunner,
    repository: &Repository,
    git_dir: &Path,
) -> Result<Option<OperationKind>, Failure> {
    // A rebase that stops on a merge leaves what the merge left too, so it is looked for first.
    if is_rebasing(git_dir) {
        Ok(Some(OperationKind::Rebase))
    } else if is_merging(git_dir) {
        Ok(Some(OperationKind::Merge))
    } else {
        picking(runner, repository, git_dir)
    }
}

/// The operation half done in `repository` in the middle of which git does not amend the last
/// commit, if one is: a merge, a cherry-pick stopped on a commit, or a rebase that stopped on a
/// merge, which reads as a rebase, as [`read`] reads it. git does amend during every other stop of
/// a rebase, and in the middle of a cherry-pick of several once the user committed the one it
/// stopped on, which takes its `CHERRY_PICK_HEAD` away.
pub(crate) fn operation_refusing_amend(
    runner: &GitRunner,
    repository: &Repository,
) -> Result<Option<OperationKind>, Failure> {
    let git_dir = git_dir(runner, repository)?;
    let kind = operation_kind(runner, repository, &git_dir)?;
    let refusing = match kind {
        Some(OperationKind::Merge) => kind,
        Some(OperationKind::Rebase) if is_merging(&git_dir) => kind,
        Some(OperationKind::CherryPick)
            if commit_named(runner, repository, "CHERRY_PICK_HEAD")?.is_some() =>
        {
            kind
        }
        _ => None,
    };
    Ok(refusing)
}

/// The git directory of the worktree `repository` is, where git keeps what it has half done there.
pub(crate) fn git_dir(runner: &GitRunner, repository: &Repository) -> Result<PathBuf, Failure> {
    runner
        .git_dir(&repository.root)
        .map_err(git_failed_to_start)?
        .ok_or_else(|| Failure::ChangesUnreadable {
            folder: repository.root.clone(),
        })
}

/// The arguments of the git that takes `action` on an operation of `kind`.
pub(crate) fn action_args(kind: OperationKind, action: OperationAction) -> [&'static str; 2] {
    let option = match action {
        OperationAction::Continue | OperationAction::CommitMerge => "--continue",
        OperationAction::Skip => "--skip",
        OperationAction::Abort => "--abort",
        OperationAction::Resolve => unreachable!("git takes no action to resolve"),
    };
    [kind.command(), option]
}

/// Where git stopped the operation in progress in a Repository, which tells gikli one operation
/// from another: its kind, the commit it stopped on and the commit HEAD was on then. Another one
/// that stops on the same commit with the same HEAD counts as the same one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OperationStop {
    pub kind: OperationKind,
    /// The commit a cherry-pick or a revert stopped on, by its full hash, as git names it
    /// `CHERRY_PICK_HEAD` or `REVERT_HEAD`, if it names one.
    pub stopped_on: Option<String>,
    /// The commit HEAD is on, by its full hash, if it is on one.
    pub head: Option<String>,
}

/// Where git stopped the operation of `kind` in progress in `repository`.
pub(crate) fn stop(
    runner: &GitRunner,
    repository: &Repository,
    kind: OperationKind,
) -> Result<OperationStop, Failure> {
    let name = STOPPED_ON.iter().find(|(_, named)| *named == kind);
    let stopped_on = match name {
        Some((name, _)) => commit_named(runner, repository, name)?,
        None => None,
    };
    Ok(OperationStop {
        kind,
        stopped_on,
        head: head(runner, repository)?,
    })
}

/// The commit HEAD of `repository` is on, if it is on one.
pub(crate) fn head(runner: &GitRunner, repository: &Repository) -> Result<Option<String>, Failure> {
    commit_named(runner, repository, "HEAD")
}

/// The commit `name` names in `repository`, by its full hash, if it names one.
pub(crate) fn commit_named(
    runner: &GitRunner,
    repository: &Repository,
    name: &str,
) -> Result<Option<String>, Failure> {
    let named = runner
        .ask(
            &repository.root,
            &["rev-parse", "--quiet", "--verify", name],
            &[1],
        )
        .map_err(git_failed_to_start)?;
    Ok(named
        .success
        .then(|| named.stdout_text().trim_end().to_owned()))
}

/// The revert or cherry-pick half done in `repository`, whose git directory is `git_dir`, if one
/// is. git names the commit it stopped on `REVERT_HEAD` or `CHERRY_PICK_HEAD`, which the refs of
/// the Repository may keep outside the git directory. A commit the user makes in the middle of a
/// sequence of several takes that name away, and the sequencer of git still holds the commits
/// left to pick or revert.
fn picking(
    runner: &GitRunner,
    repository: &Repository,
    git_dir: &Path,
) -> Result<Option<OperationKind>, Failure> {
    for (name, kind) in STOPPED_ON {
        if commit_named(runner, repository, name)?.is_some() {
            return Ok(Some(kind));
        }
    }
    Ok(sequence_left(git_dir))
}

/// The folder in the git directory `git_dir` where git's sequencer keeps a cherry-pick or a revert
/// of several commits while it is half done.
fn sequencer_dir(git_dir: &Path) -> PathBuf {
    git_dir.join("sequencer")
}

/// The commit, by its full hash, that HEAD was on as the sequencer in the git directory `git_dir`
/// started, which aborting brings it back to, if it has one.
pub(crate) fn sequence_start(git_dir: &Path) -> Option<String> {
    let head = fs::read_to_string(sequencer_dir(git_dir).join("head")).ok()?;
    Some(head.trim().to_owned()).filter(|head| !head.is_empty())
}

/// The commands of the list the sequencer in the git directory `git_dir` still has to go through,
/// the one it is on first, or None when it holds no list.
pub(crate) fn sequence_commands(git_dir: &Path) -> Option<Vec<String>> {
    let todo = fs::read_to_string(sequencer_dir(git_dir).join("todo")).ok()?;
    Some(
        todo.lines()
            .map(str::trim)
            .filter(|line| !line.is_empty() && !line.starts_with('#'))
            .map(str::to_owned)
            .collect(),
    )
}

/// What the sequencer in the git directory `git_dir` still has to do, as the first command of its
/// list says, if it has anything.
fn sequence_left(git_dir: &Path) -> Option<OperationKind> {
    let commands = sequence_commands(git_dir)?;
    let command = commands.first()?.split_whitespace().next()?;
    match command {
        "pick" | "p" => Some(OperationKind::CherryPick),
        "revert" => Some(OperationKind::Revert),
        _ => None,
    }
}

/// Whether the git directory `git_dir` holds a merge in progress.
pub(crate) fn is_merging(git_dir: &Path) -> bool {
    git_dir.join("MERGE_HEAD").is_file()
}

/// Whether the git directory `git_dir` holds a rebase in progress. `git am` keeps its state in
/// `rebase-apply` too, and marks it with a file of its own.
pub(crate) fn is_rebasing(git_dir: &Path) -> bool {
    let applying_patches = git_dir.join("rebase-apply");
    git_dir.join("rebase-merge").is_dir()
        || (applying_patches.is_dir() && !applying_patches.join("applying").exists())
}

/// The branch the rebase in progress in the git directory `git_dir` takes, by its whole reference,
/// as git keeps it in `head-name`. None when it keeps none, as for a rebase of a detached HEAD,
/// which git names `detached HEAD`.
pub(crate) fn rebase_head_name(git_dir: &Path) -> Option<String> {
    rebase_state(git_dir, "head-name").filter(|name| name.starts_with("refs/"))
}

/// What the file `name` holds in the state git keeps of the rebase in progress in the git directory
/// `git_dir`, with either of its backends. None when there is no such file.
pub(crate) fn rebase_state(git_dir: &Path, name: &str) -> Option<String> {
    ["rebase-merge", "rebase-apply"]
        .into_iter()
        .find_map(|state| fs::read_to_string(git_dir.join(state).join(name)).ok())
        .map(|held| held.trim().to_owned())
}

/// Whether the rebase in progress in the git directory `git_dir` has other branches left to move
/// onto the commits it made, as `--update-refs` and `rebase.updateRefs` have it do once it moved
/// the branch it takes. git lists them in `update-refs`, and keeps no such file when it has none.
pub(crate) fn rebase_refs_left_to_update(git_dir: &Path) -> bool {
    fs::read_to_string(git_dir.join("rebase-merge").join("update-refs"))
        .is_ok_and(|listed| !listed.trim().is_empty())
}

/// Whether the rebase in progress in the git directory `git_dir` put local changes aside, as
/// `--autostash` and `rebase.autoStash` have it do, and has not brought them back yet. git keeps
/// them in `autostash` in its state of the rebase, and brings them back once the rebase is over,
/// after `post-rewrite`, before it forgets the rebase.
pub(crate) fn rebase_autostash_waiting(git_dir: &Path) -> bool {
    ["rebase-merge", "rebase-apply"]
        .into_iter()
        .any(|state| git_dir.join(state).join("autostash").is_file())
}
