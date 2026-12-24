//! What a cherry-pick or a revert from gikli left to do after the commit git stopped on, with all
//! the commits it goes through, kept in the git directory of the worktree together with where git
//! stopped the operation that left it, so that only going on with that same operation from gikli
//! does it, and only that one says how far it got.

use std::path::{Path, PathBuf};
use std::{fs, io};

use serde::{Deserialize, Serialize};

use crate::cherry_pick::Run;
use crate::git::GitRunner;
use crate::in_progress::{self, OperationStep, OperationStop};
use crate::project::{take_once, write_at_once};
use crate::{Failure, OperationKind, Repository};

/// What waits for the operation in progress to be over.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Left {
    /// The runs of a cherry-pick after the one git stopped on, to pick in order.
    ToPick(Vec<Run>),
    /// The runs of a cherry-pick, if any, after the commit git is on, which it made before the user
    /// cancelled it but had not forgotten yet: going on skips that commit, as it is made, and
    /// aborting brings HEAD back to where git started, as git's own abort no longer does then.
    AfterMadeCommit(Vec<Run>),
    /// The commits of a revert after the one in progress, by their full hashes, to revert in
    /// order.
    ToRevert(Vec<String>),
}

impl Left {
    /// The failure of keeping this in `file`, as `message` says.
    fn not_kept(&self, file: PathBuf, message: String) -> Failure {
        match self {
            Self::ToPick(_) | Self::AfterMadeCommit(_) => {
                Failure::CommitsToPickNotKept { file, message }
            }
            Self::ToRevert(_) => Failure::CommitsToRevertNotKept { file, message },
        }
    }
}

/// A cherry-pick or a revert from gikli that is half done.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct Sequence {
    /// What waits for the commit in progress to be over, if anything does.
    pub left: Option<Left>,
    /// Every commit it goes through, by their full hashes, in order, those done included, which
    /// git keeps nowhere. Empty when gikli does not know them.
    pub commits: Vec<String>,
}

/// Keeps `sequence` in the git directory of `repository`, for the operation of `kind` in progress
/// there, which is the one it tells of, as git stopped it now, in place of what waited before.
/// With nothing left waiting, the commits only say how far the operation got, and fail nothing when
/// they cannot be written. A single commit with nothing left waiting says nothing, and is not kept.
pub(crate) fn keep(
    runner: &GitRunner,
    repository: &Repository,
    kind: OperationKind,
    sequence: Sequence,
) -> Result<(), Failure> {
    if sequence.left.is_none() && sequence.commits.len() < 2 {
        return Ok(());
    }
    let stop = in_progress::stop(runner, repository, kind)?;
    LeftWaiting::of(runner, repository)?.keep(sequence, stop)
}

/// Takes what waits in the git directory of `repository` when the operation of `kind` in progress
/// there is the one that left it, and gives it up otherwise.
pub(crate) fn take(
    runner: &GitRunner,
    repository: &Repository,
    kind: OperationKind,
) -> Result<Option<Sequence>, Failure> {
    let stop = in_progress::stop(runner, repository, kind)?;
    Ok(LeftWaiting::of(runner, repository)?.take(&stop))
}

/// The step that the operation in progress in the git directory `git_dir`, stopped at `stop`, is on
/// at `commit`, by its full hash, when it is one of several commits gikli started, and git stopped
/// it where gikli last knew of it.
pub(crate) fn step(git_dir: &Path, stop: &OperationStop, commit: &str) -> Option<OperationStep> {
    let commits = LeftWaiting::in_git_dir(git_dir).commits(stop)?;
    if commits.len() < 2 {
        return None;
    }
    let done = commits.iter().position(|listed| listed == commit)?;
    OperationStep::checked(done + 1, commits.len())
}

/// What the store holds: the sequence half done, and where git stopped it.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Kept {
    operation: OperationStop,
    #[serde(flatten)]
    sequence: Sequence,
}

/// Where what a cherry-pick or a revert from gikli left waits, in the git directory of the
/// worktree.
pub(crate) struct LeftWaiting {
    file: PathBuf,
}

impl LeftWaiting {
    /// The store in the git directory of the worktree `repository` is.
    pub fn of(runner: &GitRunner, repository: &Repository) -> Result<Self, Failure> {
        let git_dir = in_progress::git_dir(runner, repository)?;
        Ok(Self::in_git_dir(&git_dir))
    }

    /// The store in the git directory `git_dir`.
    fn in_git_dir(git_dir: &Path) -> Self {
        Self {
            file: git_dir.join("gikli").join("left-waiting.json"),
        }
    }

    /// Keeps `sequence`, of the operation in progress, stopped at `operation`, in place of what
    /// waited before.
    fn keep(&self, sequence: Sequence, operation: OperationStop) -> Result<(), Failure> {
        let kept = Kept {
            operation,
            sequence,
        };
        let json = serde_json::to_vec_pretty(&kept).map_err(io::Error::other);
        let written = json.and_then(|json| write_at_once(&self.file, &json));
        match (written, &kept.sequence.left) {
            (Err(error), Some(left)) => Err(left.not_kept(self.file.clone(), error.to_string())),
            _ => Ok(()),
        }
    }

    /// The commits of the sequence kept, which stays there, when the operation in progress, stopped
    /// at `operation`, is the one it tells of.
    fn commits(&self, operation: &OperationStop) -> Option<Vec<String>> {
        let kept: Kept = serde_json::from_slice(&fs::read(&self.file).ok()?).ok()?;
        (kept.operation == *operation).then_some(kept.sequence.commits)
    }

    /// Takes what waits, so that one taker alone does it, when the operation in progress, stopped
    /// at `operation`, is the one that left it. What another operation left is given up. Nothing
    /// waits when nothing can be read.
    fn take(&self, operation: &OperationStop) -> Option<Sequence> {
        let kept: Kept =
            take_once(&self.file).and_then(|json| serde_json::from_slice(&json).ok())?;
        (kept.operation == *operation).then_some(kept.sequence)
    }

    /// Gives up what waits, as when the operation that left it is over.
    pub fn give_up(&self) {
        take_once(&self.file);
    }
}
