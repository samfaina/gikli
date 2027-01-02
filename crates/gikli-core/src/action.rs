//! What the operation log says of an action: one thing the user asked for, whatever git it ran.
//! It is said in parts and not in a sentence, as the words are for the UI.

use std::path::PathBuf;

use serde::Serialize;

use crate::url_passwords::hide_url_passwords;
use crate::{CheckoutTarget, OperationAction, OperationKind, Rewrite, UpdateMethod};

/// An action as the operation log shows it, on each of the commands it ran.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoggedAction {
    /// Grows with each action, whether or not it runs any git.
    pub id: u64,
    /// The folder of its Repository, when it has one.
    pub folder: Option<PathBuf>,
    #[serde(flatten)]
    pub kind: ActionKind,
    /// Whether it is done, however it ended.
    pub ended: bool,
}

/// What an action is, and what it is about. A password in a URL shows as `***`. A part that gikli
/// only knows once git told it is None until then.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ActionKind {
    /// Cloning the repository at `url` into the folder of the action.
    Clone { url: String },
    /// Creating a Repository in the folder of the action.
    CreateRepository,
    /// Saving the Commit identity, for every Repository if `everywhere`.
    SetCommitIdentity { everywhere: bool },
    /// Committing, with `amend` in place of the last commit.
    Commit { subject: String, amend: bool },
    /// Undoing the commit `commit`.
    UndoCommit { commit: String },
    /// Adding `files` files, ignored ones or not, to the index.
    AddFiles { files: usize },
    /// Staging every change, new files included.
    StageAll,
    /// Staging every change to a tracked file.
    StageTracked,
    /// Unstaging `files` files.
    UnstageFiles { files: usize },
    /// Rolling back `files` files.
    RollbackFiles { files: usize },
    /// Getting the file at `path` as it was in `revision`.
    GetFileVersion { path: String, revision: String },
    /// Fetching every remote.
    FetchAll,
    /// Fetching the branch `branch` alone, from `remote`.
    FetchBranch {
        branch: String,
        remote: Option<String>,
    },
    /// Fetching the rest of a history that is cut, from `remote`.
    FetchRestOfHistory { remote: Option<String> },
    /// Defining the remote `remote` at `url` and fetching it.
    AddRemote { remote: String, url: String },
    /// Pushing the branch `branch` to the branch `remote_branch` of `remote`.
    Push {
        branch: Option<String>,
        remote: String,
        remote_branch: String,
    },
    /// Integrating the branch `remote_branch` of `remote` into the branch `branch` with `method`,
    /// and pushing it there.
    UpdateAndPush {
        branch: Option<String>,
        remote: String,
        remote_branch: String,
        method: UpdateMethod,
    },
    /// Pulling the branch `remote_branch` of `remote`.
    Pull {
        remote: String,
        remote_branch: String,
    },
    /// Deleting the branch `branch` of `remote`.
    DeleteRemoteBranch { remote: String, branch: String },
    /// Creating the branch `name` at `base`, and checking it out if `check_out`.
    CreateBranch {
        name: String,
        base: String,
        check_out: bool,
    },
    /// Renaming the branch `name` to `new_name`.
    RenameBranch { name: String, new_name: String },
    /// Deleting local branches.
    DeleteBranches { branches: Vec<String> },
    /// Creating deleted branches again.
    RestoreBranches { branches: Vec<String> },
    /// Bringing `branch`, or a detached HEAD, back to what it was before `rewrite`.
    RestoreBackup {
        branch: Option<String>,
        rewrite: Rewrite,
    },
    /// Checking out `target`, a branch, a tag or a commit.
    CheckOut { target: String },
    /// Merging `branch` into the current branch.
    Merge { branch: String },
    /// Cherry-picking `commits` commits.
    CherryPick { commits: usize },
    /// Reverting `commits` commits.
    Revert { commits: usize },
    /// Taking `action` on the `operation` half done.
    TakeOperationAction {
        operation: Option<OperationKind>,
        action: OperationAction,
    },
    /// Resolving `files` files in conflict.
    ResolveConflicts { files: usize },
    /// Stashing the local changes with `message`, empty for the one git writes.
    Stash { message: String },
    /// Dropping the stash `stash`, by the hash of its commit.
    DropStash { stash: String },
    /// Dropping every one of `stashes` stashes.
    ClearStashes { stashes: usize },
    /// Applying the stash `stash`, and dropping it after if `pop`.
    ApplyStash { stash: String, pop: bool },
    /// Creating the branch `branch` from the stash `stash`.
    StashBranch { stash: String, branch: String },
    /// Marking the folder `trusted` as safe for git.
    TrustFolder { trusted: String },
    /// Removing a lock of the index that git left behind.
    RemoveIndexLock,
    /// Removing a lock of where the history is cut that git left behind.
    RemoveShallowLock,
    /// Test git: checking the git at `path`.
    TestGit { path: String },
}

impl ActionKind {
    /// A commit with `message`, by its subject.
    pub(crate) fn commit(message: &str, amend: bool) -> Self {
        let subject = message.lines().map(str::trim).find(|line| !line.is_empty());
        Self::Commit {
            subject: hide_url_passwords(subject.unwrap_or_default()),
            amend,
        }
    }

    /// A checkout of `target`. One of a new branch creates it.
    pub(crate) fn checking_out(target: &CheckoutTarget) -> Self {
        match target {
            CheckoutTarget::NewBranch { name, base } => Self::CreateBranch {
                name: name.clone(),
                base: base.shown_name(),
                check_out: true,
            },
            _ => Self::CheckOut {
                target: target.name().to_owned(),
            },
        }
    }

    /// Says the local branch a push sends.
    pub(crate) fn pushing(&mut self, sent: &str) {
        if let Self::Push { branch, .. } | Self::UpdateAndPush { branch, .. } = self {
            *branch = Some(sent.to_owned());
        }
    }

    /// Says the remote a fetch fetches from.
    pub(crate) fn fetching_from(&mut self, fetched: &str) {
        if let Self::FetchBranch { remote, .. } | Self::FetchRestOfHistory { remote } = self {
            *remote = Some(fetched.to_owned());
        }
    }

    /// Says the operation an action is taken on.
    pub(crate) fn taking_on(&mut self, half_done: OperationKind) {
        if let Self::TakeOperationAction { operation, .. } = self {
            *operation = Some(half_done);
        }
    }
}
