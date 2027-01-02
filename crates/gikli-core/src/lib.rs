//! gikli's core.
//!
//! The core owns all behavior. [`Gikli`] is its application interface: the commands the UI sends
//! and the events it listens to. The UI and the tests use this same interface.

mod action;
mod backups;
mod branches;
mod capability;
mod changelists;
mod checkout;
mod cherry_pick;
mod clone_url;
mod commit;
mod conflicts;
mod delete_branches;
mod details;
mod diff;
mod events;
mod explainer;
mod file_history;
mod git;
mod hidden_changes;
mod host;
mod in_progress;
mod left_waiting;
mod listed_commit;
mod log;
mod merge;
mod new_branch;
mod notifications;
mod operation_log;
mod operation_route;
mod operations;
mod process_tree;
mod processes;
mod project;
mod prompts;
mod pull;
mod push;
mod rebase;
mod rename_branch;
mod revert;
mod rollback;
mod saved_local_changes;
mod search_history;
mod settings;
mod shallow;
mod stash;
mod status;
mod sync;
mod tabs;
mod trace;
mod undo_commit;
mod url_passwords;
mod version;
mod watch;
mod window;
mod wsl;

use std::collections::{BTreeMap, HashMap};
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex, MutexGuard};

use serde::{Deserialize, Serialize};

use left_waiting::{Left, LeftWaiting, Sequence};

pub use action::{ActionKind, LoggedAction};
pub use backups::{Backup, Rewrite};
pub use branches::{Branch, BranchNode, Branches};
pub use capability::{Capability, CapabilityState};
pub use changelists::MoveTarget;
pub use checkout::{CheckoutTarget, LocalCommits, OverLocalChanges};
pub use clone_url::CloneUrlForms;
pub use commit::CommitWarning;
pub use conflicts::{ConflictSide, ConflictedFile, SideChange};
pub use delete_branches::{DeletedBranch, RemoteBranch};
pub use details::{CommitChanges, CommitDetails, MessagePart};
pub use diff::{
    DiffContent, Difference, FileDiff, LineRange, LocalReadOnly, RevisionFileDiff, TextDiff,
    UnchangedRegion,
};
pub use events::Event;
pub use explainer::{ExplainedMessage, Explanation, FailureAction, NextStep};
pub use file_history::{FileHistory, FileRevision};
pub use host::HostEnvironment;
pub use in_progress::{OperationAction, OperationInProgress, OperationKind, OperationStep};
pub use listed_commit::ListedCommit;
pub use log::{
    CollapsedMerges, GraphArrow, GraphLine, GraphRow, LOG_SEARCH_BATCH, LONG_EDGE, LogCursor,
    LogFilter, LogPage, LogRow, RefKind, RefLabel, TextSearch,
};
pub use new_branch::NewBranchBase;
pub use notifications::{
    Notification, NotificationAction, NotificationKind, NotificationOutcome, UnmergedBranch,
};
pub use operation_log::OperationLogEntry;
pub use operations::{LongOperation, Progress, RunningOperation};
pub use prompts::{Prompt, PromptKind, PromptSource, answer_askpass_request};
pub use pull::{PullOptions, PullPlan, PullRemote, PullSource};
pub use push::{PushAfterCommit, PushPlan, PushTags, PushTarget, UpdateMethod};
pub use revert::PreparedRevert;
pub use rollback::RollbackPlan;
use saved_local_changes::AwaitingMergeStore;
pub use saved_local_changes::{RestoredLocalChanges, SavedLocalChanges};
pub use settings::{Settings, SidePane};
pub use stash::{
    Stash, StashDiffBase, StashFileDiff, StashOptions, StashUnavailable, Stashes, UnstashOptions,
    UnstashPlan, Unstashed,
};
pub use status::{
    Change, ChangeGroup, ChangeGrouping, ChangeNode, ChangeSet, ChangeStatus, Changelist,
    ConflictKind, StagingArea, StagingSide, SubmoduleState,
};
pub use sync::{CurrentBranch, IncomingOutgoing, LocalBranch, Upstream};
pub use tabs::{OpenTab, ProjectTab, StartupTabs};
pub use version::GitVersion;
pub use window::{
    Desktop, Monitor, WindowBounds, WindowGeometry, WindowPlacement, WindowState, WorkArea,
};

use changelists::{ChangelistStore, Changelists};
use events::EventBus;
use git::{GitProgram, GitRunner, Invocation, UnfinishedHook};
use hidden_changes::{HiddenChanges, Hiding};
use notifications::{Deletion, Notifications, Rewritten};
use operation_log::{OperationLog, outside_any_action};
use operations::{Claim, LongOperations};
use project::{ProjectRegistry, RememberedProject};
use prompts::PromptBridge;
use search_history::SearchHistory;
use tabs::ProjectTabs;
use url_passwords::hide_url_passwords;
use watch::ChangesWatcher;
use window::WindowRecord;
use wsl::WslShare;

/// The application interface of gikli's core.
pub struct Gikli {
    host: HostEnvironment,
    settings_file: PathBuf,
    settings: Mutex<Settings>,
    projects_file: PathBuf,
    /// The Repositories registered in each Project gikli opened.
    projects: Mutex<ProjectRegistry>,
    /// Held while the Changelists of a Repository are read, changed and saved, so one change does
    /// not write over another.
    changelists: Mutex<()>,
    /// The operations hiding local changes of each Repository from git (ADR-0012): a read of the
    /// changes that overlaps one shows what the last read none overlapped saw, and the Changelists
    /// do not follow it.
    hidden_changes: HiddenChanges,
    /// The Project each open window shows.
    tabs: Mutex<ProjectTabs>,
    /// The record of the window's size and position, for the next start.
    window: WindowRecord,
    /// The result of looking for git, once gikli has looked.
    git: Mutex<Option<GitCheck>>,
    /// The git of each WSL distribution that holds a folder gikli opened, once gikli has looked.
    wsl_git: Mutex<HashMap<WslShare, GitCheck>>,
    /// The watcher of each Repository whose changes gikli watches, by root.
    watchers: Mutex<HashMap<PathBuf, ChangesWatcher>>,
    /// The reads of the log gikli holds for the pages to come.
    log_reads: log::LogReads,
    /// The searches of the log the user ran.
    log_searches: SearchHistory,
    events: Arc<EventBus>,
    log: Arc<OperationLog>,
    notifications: Notifications,
    operations: LongOperations,
    /// What brings prompts to the user, once [`Self::bring_prompts_through`] has started it.
    prompts: Option<PromptBridge>,
}

/// How many Recent Projects gikli offers at most.
const RECENT_PROJECTS: usize = 10;

/// The oldest git gikli works with.
pub const MINIMUM_GIT_VERSION: GitVersion = GitVersion::new(2, 34, 0);

/// What gikli found when it looked for git.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum GitCheck {
    /// A git gikli can use.
    #[serde(rename_all = "camelCase")]
    Ready {
        executable: PathBuf,
        source: GitSource,
        version: GitVersion,
    },
    /// A git older than [`MINIMUM_GIT_VERSION`]. gikli warns and runs no operations.
    #[serde(rename_all = "camelCase")]
    TooOld {
        executable: PathBuf,
        source: GitSource,
        version: GitVersion,
        minimum: GitVersion,
    },
    /// A git that does not report a version gikli can read.
    #[serde(rename_all = "camelCase")]
    Unrecognized {
        executable: PathBuf,
        source: GitSource,
    },
    /// No file at the path to git in the settings.
    #[serde(rename_all = "camelCase")]
    Missing { executable: PathBuf },
    /// No git anywhere gikli looks.
    NotFound { minimum: GitVersion },
}

/// Where gikli found the git it checked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum GitSource {
    /// The path to git in the settings.
    Configured,
    /// The folders of PATH.
    Path,
    /// The git inside WSL, on Windows when neither of the others has one. The executable is
    /// `wsl.exe`.
    Wsl,
}

/// A folder opened in gikli, holding one or more Repositories (ADR-0004).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub folder: PathBuf,
    /// The Repositories registered in the Project that are valid repositories, ordered by root.
    pub repositories: Vec<Repository>,
    /// The Repositories registered in the Project whose root is no longer a valid repository,
    /// because it was moved, deleted or broken, ordered by root.
    pub invalid_repositories: Vec<Repository>,
    /// The Repositories gikli found at or inside the folder that are neither registered nor
    /// ignored, ordered by root. gikli offers to add or ignore each one.
    pub unregistered_repositories: Vec<Repository>,
    /// The Repositories gikli found at or inside the folder that the user chose to ignore,
    /// ordered by root. They can still be added.
    pub ignored_repositories: Vec<Repository>,
}

/// One git repository inside a Project, identified by its root folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Repository {
    pub root: PathBuf,
}

/// Why a command could not be carried out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Failure {
    /// git failed for a reason gikli knows, and can say in plain words what to do about it.
    Explained {
        explanation: Explanation,
    },
    /// The user cancelled the operation, so git and every process it started ended. Not a failure
    /// of the run: nothing went wrong. `left_behind` is what the run left in the user's way, with
    /// what to do about it, when it left anything: the lock of the index, or the incoming changes of
    /// a merge cancelled before git recorded it that git would not let gikli undo.
    #[serde(rename_all = "camelCase")]
    OperationCancelled {
        left_behind: Option<Explanation>,
    },
    GitNotFound,
    GitTooOld {
        version: GitVersion,
        minimum: GitVersion,
    },
    GitUnrecognized,
    /// git could not be started.
    GitFailedToStart {
        message: String,
    },
    /// There is no folder at that path.
    #[serde(rename_all = "camelCase")]
    FolderNotFound {
        folder: PathBuf,
    },
    /// git found no repository at or above the folder, so there is no Project to open.
    #[serde(rename_all = "camelCase")]
    NotInRepository {
        folder: PathBuf,
    },
    /// `folder` is a bare repository or inside a git directory. gikli opens working trees.
    #[serde(rename_all = "camelCase")]
    NotAWorkingTree {
        folder: PathBuf,
    },
    /// git could not open `folder`, for a reason gikli does not know. The operation log holds git's
    /// output.
    #[serde(rename_all = "camelCase")]
    ProjectNotOpened {
        folder: PathBuf,
    },
    /// The settings could not be written to disk, so they were not changed.
    SettingsNotSaved {
        message: String,
    },
    /// The Repositories of a Project could not be written to disk, so they were not changed.
    ProjectNotSaved {
        message: String,
    },
    /// The folder could not be created.
    #[serde(rename_all = "camelCase")]
    FolderNotCreated {
        folder: PathBuf,
        message: String,
    },
    /// `folder` is already the root of a repository, so no new one is created there.
    #[serde(rename_all = "camelCase")]
    RepositoryExists {
        folder: PathBuf,
    },
    /// git could not create a repository in `folder`. The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    RepositoryNotCreated {
        folder: PathBuf,
    },
    /// The repository at `folder` is neither inside the Project's folder nor the Repository the
    /// folder is in, so it cannot be a Repository of the Project.
    #[serde(rename_all = "camelCase")]
    RepositoryOutsideProject {
        folder: PathBuf,
    },
    /// git could not clone `url`, its password hidden, into `folder`. The operation log holds git's
    /// output.
    #[serde(rename_all = "camelCase")]
    CloneFailed {
        url: String,
        folder: PathBuf,
    },
    /// The user cancelled the clone into `folder`, and gikli could not remove what it had created
    /// there.
    #[serde(rename_all = "camelCase")]
    CancelledCloneNotRemoved {
        folder: PathBuf,
        message: String,
    },
    /// The notification is gone: the user already acted on it or dismissed it, or what it said
    /// no longer holds.
    NotificationGone {
        id: u64,
    },
    /// The notification `id` does not offer the action asked for.
    NotificationActionNotOffered {
        id: u64,
    },
    /// The prompt is gone: the user already answered or cancelled it, or what asked went away.
    PromptGone {
        id: u64,
    },
    /// `folder` is not the root of a repository, so it cannot be a Repository of a Project.
    #[serde(rename_all = "camelCase")]
    NotARepositoryRoot {
        folder: PathBuf,
    },
    /// git could not add the files to the Repository at `folder`. The operation log holds git's
    /// output.
    #[serde(rename_all = "camelCase")]
    FilesNotAdded {
        folder: PathBuf,
    },
    /// git could not unstage the files in the Repository at `folder`. The operation log holds
    /// git's output.
    #[serde(rename_all = "camelCase")]
    FilesNotUnstaged {
        folder: PathBuf,
    },
    /// git could not roll back the files in the Repository at `folder`. The operation log holds
    /// git's output.
    #[serde(rename_all = "camelCase")]
    FilesNotRolledBack {
        folder: PathBuf,
    },
    /// The files changed after gikli listed what a rollback would discard, so nothing was rolled
    /// back. The user has to confirm the list as it is now.
    RollbackListOutdated,
    /// A commit needs a message, so nothing was committed.
    CommitMessageEmpty,
    /// Nothing the user selected is a change any more, so nothing was committed.
    NothingToCommit,
    /// The Repository has no commit yet, so there is nothing to amend.
    NothingToAmend,
    /// `operation`, a merge, a cherry-pick stopped on a commit, or a rebase that stopped on a merge,
    /// is half done in the Repository, and git does not amend the last commit in the middle of one.
    /// A rebase is refused only when it stopped on a merge: git amends during its other stops.
    /// Nothing changed.
    AmendDuringOperation {
        operation: OperationKind,
    },
    /// git could not commit in the Repository at `folder`. The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    CommitFailed {
        folder: PathBuf,
    },
    /// Undo commit takes only the last commit of the current branch, and `commit`, by its full
    /// hash, is not that one, or HEAD is on no branch. Nothing changed.
    NotLastCommit {
        commit: String,
    },
    /// Undo commit does not rewrite shared history, and `commit` is on `branch`, the remote branch
    /// of a protected branch, such as `origin/main`. Nothing changed.
    CommitPushedToProtectedBranch {
        commit: String,
        branch: String,
    },
    /// git could not save a Backup in the Repository at `folder`, so the history rewrite it was
    /// for did not happen. The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    BackupNotSaved {
        folder: PathBuf,
    },
    /// Undo of a history rewrite brings back only the branch the rewrite left, and `branch`, or
    /// the detached HEAD when there is none, has moved since. Nothing changed.
    BranchMovedSinceRewrite {
        branch: Option<String>,
    },
    /// git could not bring the branch back to a Backup in the Repository at `folder`. The
    /// operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    BackupNotRestored {
        folder: PathBuf,
    },
    /// git could not undo the last commit in the Repository at `folder`. The operation log holds
    /// git's output.
    #[serde(rename_all = "camelCase")]
    CommitNotUndone {
        folder: PathBuf,
    },
    /// gikli could not write what git reads for a commit in the Repository at `folder`, so nothing
    /// was committed.
    #[serde(rename_all = "camelCase")]
    CommitInputNotWritten {
        folder: PathBuf,
        message: String,
    },
    /// git has no `user.name` or no `user.email` to write in a commit, so nothing was committed. The
    /// user has to say what they are: see [`Gikli::set_commit_identity`].
    #[serde(rename_all = "camelCase")]
    CommitIdentityMissing {
        name_missing: bool,
        email_missing: bool,
    },
    /// A name or email for commits has to have some text, so nothing was saved.
    CommitIdentityEmpty,
    /// git could not save the name or email for commits in the Repository at `folder`. The
    /// operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    CommitIdentityNotSaved {
        folder: PathBuf,
    },
    /// git could not read the previous commit messages of the Repository at `folder`. The operation
    /// log holds git's output.
    #[serde(rename_all = "camelCase")]
    CommitMessagesUnreadable {
        folder: PathBuf,
    },
    /// git could not read the log of the Repository at `folder`. The operation log holds git's
    /// output.
    #[serde(rename_all = "camelCase")]
    LogUnreadable {
        folder: PathBuf,
    },
    /// The history changed since the page of the log before this one, so this one would not follow
    /// from it. The log starts over from the first page.
    LogChanged,
    /// The Repository at `folder` has no remote to fetch from.
    #[serde(rename_all = "camelCase")]
    NoRemoteToFetchFrom {
        folder: PathBuf,
    },
    /// git could not fetch the rest of the history of the Repository at `folder` from `remote`.
    /// The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    HistoryNotFetched {
        folder: PathBuf,
        remote: String,
    },
    /// The local `branch` has no upstream on a remote, so there is nothing to fetch for it alone.
    NoUpstream {
        branch: String,
    },
    /// git could not fetch into the Repository at `folder`. The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    FetchFailed {
        folder: PathBuf,
    },
    /// The Repository has no remote called `remote`.
    RemoteNotFound {
        remote: String,
    },
    /// `name` is no name git takes for a branch.
    BranchNameInvalid {
        name: String,
    },
    /// Another branch of the Repository is already called `name`, so no branch was created.
    BranchNameTaken {
        name: String,
    },
    /// Another remote of the Repository is already called `name`, so no remote was defined.
    RemoteNameTaken {
        name: String,
    },
    /// `name` is no name git takes for a remote, so no remote was defined.
    RemoteNameInvalid {
        name: String,
    },
    /// A remote needs a URL, so no remote was defined.
    RemoteUrlEmpty,
    /// git could not define the remote `name` of the Repository at `folder`. The operation log
    /// holds git's output.
    #[serde(rename_all = "camelCase")]
    RemoteNotAdded {
        folder: PathBuf,
        name: String,
    },
    /// HEAD is detached, so there is no current branch to push.
    DetachedHeadNotPushed,
    /// The current `branch` has no commit yet, so there is nothing to push.
    BranchWithoutCommits {
        branch: String,
    },
    /// git could not push from the Repository at `folder`. The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    PushFailed {
        folder: PathBuf,
    },
    /// The upstream of the current branch, the branch `branch` of `remote`, rejected the push from
    /// the Repository at `folder`, as it has incoming commits, and the settings say to ask
    /// the user how to integrate them before pushing again.
    #[serde(rename_all = "camelCase")]
    PushRejected {
        folder: PathBuf,
        remote: String,
        branch: String,
    },
    /// Integrating the upstream that rejected a push from the Repository at `folder` stopped on a
    /// conflict, so nothing was pushed. The user resolves it and pushes again.
    #[serde(rename_all = "camelCase")]
    UpdateStoppedOnConflicts {
        folder: PathBuf,
    },
    /// HEAD is detached, so there is no current branch to pull into.
    DetachedHeadNotPulled,
    /// git could not pull into the Repository at `folder`. The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    PullFailed {
        folder: PathBuf,
    },
    /// Files of the Repository at `folder` keep git from merging a branch into the current branch,
    /// and nothing changed. `local_changes` are files with uncommitted changes the merge would
    /// overwrite, which the user can save and restore around the merge with
    /// [`Gikli::merge_over_local_changes`]. `untracked_files` are files git does not track that
    /// the merge would overwrite, which the user moves or commits. Both by path, relative to the
    /// Repository root.
    #[serde(rename_all = "camelCase")]
    MergeBlocked {
        folder: PathBuf,
        local_changes: Vec<PathBuf>,
        untracked_files: Vec<PathBuf>,
    },
    /// git could not merge a branch into the current branch of the Repository at `folder`. The
    /// operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    MergeFailed {
        folder: PathBuf,
    },
    /// Cherry-pick brings only commits the current branch does not hold, and it holds `commit`, by
    /// its full hash. Nothing changed.
    CommitOnCurrentBranch {
        commit: String,
    },
    /// `operation` is half done in the Repository, so another one does not start until the user
    /// continues or aborts it. Nothing changed.
    OperationAlreadyInProgress {
        operation: OperationKind,
    },
    /// The commits of a cherry-pick that git stopped half done, left to pick once it goes on,
    /// could not be kept in `file`, as `message` says, so continuing it from gikli does not pick
    /// them.
    CommitsToPickNotKept {
        file: PathBuf,
        message: String,
    },
    /// git could not cherry-pick commits onto the current branch of the Repository at `folder`.
    /// The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    CherryPickFailed {
        folder: PathBuf,
    },
    /// Revert undoes only commits the current branch holds, and it does not hold `commit`, by its
    /// full hash. Nothing changed.
    CommitNotOnCurrentBranch {
        commit: String,
    },
    /// The commits of a revert from gikli left to revert once the one in progress is over could
    /// not be kept in `file`, as `message` says, so going on with it from gikli does not revert
    /// them.
    CommitsToRevertNotKept {
        file: PathBuf,
        message: String,
    },
    /// Files at `paths` of the Repository at `folder` have changes staged, which aborting a revert
    /// would lose, as it takes the index back to HEAD, so the revert does not start. Nothing
    /// changed.
    StagedChangesBlockRevert {
        folder: PathBuf,
        paths: Vec<String>,
    },
    /// The commit that ended a revert from gikli went through, and the revert of `commit`, by its
    /// full hash, the next one waiting, could not start after it, as `failure` says. Neither it
    /// nor the commits `left` after it are reverted.
    NextRevertFailed {
        commit: String,
        left: Vec<String>,
        failure: Box<Failure>,
    },
    /// git could not revert a commit of the current branch of the Repository at `folder`. The
    /// operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    RevertFailed {
        folder: PathBuf,
    },
    /// The pull options `first` and `second`, as git names them, contradict each other, so the
    /// pull did not start.
    PullOptionsIncompatible {
        first: String,
        second: String,
    },
    /// git could not create the branch `name` in the Repository at `folder`. The operation log holds
    /// git's output.
    #[serde(rename_all = "camelCase")]
    BranchNotCreated {
        folder: PathBuf,
        name: String,
    },
    /// git could not rename the branch `name` in the Repository at `folder`. The operation log holds
    /// git's output.
    #[serde(rename_all = "camelCase")]
    BranchNotRenamed {
        folder: PathBuf,
        name: String,
    },
    /// git renamed the branch to `name` in the Repository at `folder`, and could not unset its
    /// upstream. The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    UpstreamNotUnset {
        folder: PathBuf,
        name: String,
    },
    /// HEAD is on the branch `name`, which git does not delete, so no branch was deleted.
    CurrentBranchNotDeleted {
        name: String,
    },
    /// git could not delete the branch `name` in the Repository at `folder`. The operation log holds
    /// git's output.
    #[serde(rename_all = "camelCase")]
    BranchNotDeleted {
        folder: PathBuf,
        name: String,
    },
    /// git could not delete the branch `branch` of `remote` from the Repository at `folder`. The
    /// operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    RemoteBranchNotDeleted {
        folder: PathBuf,
        remote: String,
        branch: String,
    },
    /// git could not check out a branch, a tag or a commit in the Repository at `folder`. The
    /// operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    CheckoutFailed {
        folder: PathBuf,
    },
    /// Files of the Repository at `folder` keep git from checking out a branch, a tag or a commit,
    /// and nothing changed. `local_changes` are files with uncommitted changes the checkout would
    /// overwrite, which the user can discard or save and restore around the checkout with
    /// [`Gikli::check_out_over_local_changes`]. `untracked_files` are files git does not track
    /// that the checkout would overwrite or remove, which the user moves or commits. Both by path,
    /// relative to the Repository root.
    #[serde(rename_all = "camelCase")]
    CheckoutBlocked {
        folder: PathBuf,
        local_changes: Vec<PathBuf>,
        untracked_files: Vec<PathBuf>,
    },
    /// Checking out the remote branch `remote_branch` would move the local branch `branch` of the
    /// same name to it, and lose `commits`, the number of its commits the remote branch does not
    /// have. Nothing changed. The user drops them, with a Backup, or rebases them onto the remote
    /// branch, with [`Gikli::check_out_remote_branch`].
    #[serde(rename_all = "camelCase")]
    LocalCommitsWouldBeLost {
        branch: String,
        remote_branch: String,
        commits: usize,
    },
    /// git could not read the branches of the Repository at `folder`, or how far they are from
    /// their upstreams. The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    BranchesUnreadable {
        folder: PathBuf,
    },
    /// No commit of the Repository goes by `revision`, as a hash, a branch, a tag or any other
    /// name git knows.
    #[serde(rename_all = "camelCase")]
    RevisionNotFound {
        revision: String,
    },
    /// git could not bring the file at `path` back to its version in a commit. The operation log
    /// holds git's output.
    #[serde(rename_all = "camelCase")]
    FileVersionNotRestored {
        path: PathBuf,
    },
    /// The text of a search of the log is no regular expression gikli can read, as `message`
    /// explains.
    #[serde(rename_all = "camelCase")]
    SearchPatternInvalid {
        message: String,
    },
    /// A lock git left behind, of the index or of where the history is cut, could not be removed.
    #[serde(rename_all = "camelCase")]
    LockNotRemoved {
        lock: PathBuf,
        message: String,
    },
    /// git could not add `folder` to the folders the user trusts. The operation log holds git's
    /// output.
    FolderNotTrusted {
        folder: String,
    },
    /// git could not read the changes of the Repository at `folder`, for example because it is
    /// no longer a repository. The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    ChangesUnreadable {
        folder: PathBuf,
    },
    /// git could not compare the file at `path` with HEAD. The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    DiffUnreadable {
        path: PathBuf,
    },
    /// gikli could not read the file at `path` from disk.
    #[serde(rename_all = "camelCase")]
    LocalFileUnreadable {
        path: PathBuf,
        message: String,
    },
    /// The user cannot edit the file at `path`, as its [`TextDiff::local_read_only`] says.
    #[serde(rename_all = "camelCase")]
    LocalSideNotEditable {
        path: PathBuf,
    },
    /// The file at `path` is no longer what the user saw when they started editing it, so gikli did
    /// not write over it.
    #[serde(rename_all = "camelCase")]
    LocalFileChanged {
        path: PathBuf,
    },
    /// gikli could not write the file at `path`.
    #[serde(rename_all = "camelCase")]
    LocalFileNotSaved {
        path: PathBuf,
        message: String,
    },
    /// The Changelist is gone, for example because another window deleted it.
    ChangelistGone {
        id: String,
    },
    /// A Changelist needs a name, so nothing changed.
    ChangelistNameEmpty,
    /// Another Changelist of the Repository is already called `name`, so nothing changed.
    ChangelistNameTaken {
        name: String,
    },
    /// The Active changelist cannot be deleted: another one has to become active first.
    ActiveChangelistNotDeletable,
    /// gikli could not read the Changelists in `file`, and left it as it is.
    #[serde(rename_all = "camelCase")]
    ChangelistsUnreadable {
        file: PathBuf,
        message: String,
    },
    /// The Changelists in `file` have no Active changelist, so new changes would have nowhere to go.
    /// gikli left the file as it is.
    #[serde(rename_all = "camelCase")]
    ActiveChangelistMissing {
        file: PathBuf,
    },
    /// A newer gikli saved the Changelists in `file`, in a `version` of the format this one does not
    /// know, so it left it as it is.
    #[serde(rename_all = "camelCase")]
    ChangelistsFromNewerGikli {
        file: PathBuf,
        version: u32,
    },
    /// The Changelists could not be written to `file`, so they were not changed.
    #[serde(rename_all = "camelCase")]
    ChangelistsNotSaved {
        file: PathBuf,
        message: String,
    },
    /// No merge, rebase, revert or cherry-pick is half done in the Repository, so there is nothing
    /// to continue or abort.
    NoOperationInProgress,
    /// The operation half done in the Repository does not offer `action`.
    OperationActionNotOffered {
        action: OperationAction,
    },
    /// Files still have conflicts, so the operation in progress cannot go on. The user resolves
    /// them first.
    ConflictsNotResolved,
    /// The file at `path` is not in conflict, so there is nothing to resolve.
    FileNotInConflict {
        path: PathBuf,
    },
    /// git could not resolve the conflicts of the files in the Repository at `folder`. The
    /// operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    FilesNotResolved {
        folder: PathBuf,
    },
    /// git could not take `action` on the `operation` half done in the Repository at `folder`. The
    /// operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    OperationActionFailed {
        folder: PathBuf,
        operation: OperationKind,
        action: OperationAction,
    },
    /// The Repository at `folder` cannot stash, for `reason`, so its stash actions are
    /// unavailable.
    #[serde(rename_all = "camelCase")]
    StashUnavailable {
        folder: PathBuf,
        reason: StashUnavailable,
    },
    /// The local changes of the Repository at `folder` cannot be saved for `reason`, as they are
    /// saved in a stash, so an operation that saves them first is unavailable.
    #[serde(rename_all = "camelCase")]
    LocalChangesNotSavable {
        folder: PathBuf,
        reason: StashUnavailable,
    },
    /// gikli could not write `file`, where it keeps the local changes it saved around a merge that
    /// stopped half done until the merge is over, for `message`, the reason the system gives in the
    /// user's language. The changes wait in the stash list, for the user to apply once the merge is
    /// over.
    #[serde(rename_all = "camelCase")]
    LocalChangesNotKeptForMerge {
        file: PathBuf,
        message: String,
    },
    /// The Repository has no stash whose commit is `hash`: it was dropped, or `hash` is no stash.
    StashNotFound {
        hash: String,
    },
    /// The Repository at `folder` has no uncommitted change a stash would take, so git made no
    /// stash. Files git does not track count only when the stash includes them.
    #[serde(rename_all = "camelCase")]
    NothingToStash {
        folder: PathBuf,
    },
    /// git could not stash the changes of the Repository at `folder`. The operation log holds
    /// git's output.
    #[serde(rename_all = "camelCase")]
    NotStashed {
        folder: PathBuf,
    },
    /// git could not drop the stash of the Repository at `folder`. The operation log holds git's
    /// output.
    #[serde(rename_all = "camelCase")]
    StashNotDropped {
        folder: PathBuf,
    },
    /// The stashes of the Repository at `folder` are no longer the ones the user saw, so none was
    /// cleared. The user looks at them again first.
    #[serde(rename_all = "camelCase")]
    StashesChanged {
        folder: PathBuf,
    },
    /// git could not apply all of the stash to the Repository at `folder`, and left no file in
    /// conflict: it would have overwritten local changes, or files the stash holds that git did
    /// not track are on disk already. What git applied stays, and so does a branch it created
    /// from the stash. The stash is kept. The operation log holds git's output.
    #[serde(rename_all = "camelCase")]
    StashNotApplied {
        folder: PathBuf,
    },
    /// git could not clear the stashes of the Repository at `folder`. The operation log holds
    /// git's output.
    #[serde(rename_all = "camelCase")]
    StashesNotCleared {
        folder: PathBuf,
    },
    /// git could not list the stashes of the Repository at `folder`. The operation log holds git's
    /// output.
    #[serde(rename_all = "camelCase")]
    StashesUnreadable {
        folder: PathBuf,
    },
    /// gikli could not watch the Repository at `folder` for changes made outside it. Its changes
    /// still refresh on request.
    #[serde(rename_all = "camelCase")]
    ChangesNotWatched {
        folder: PathBuf,
        message: String,
    },
    /// Another action holds the Repository, as `operation`, its Long operation, is running or was
    /// the last it ran: a Repository runs one at a time, so this action did not start, and nothing
    /// changed (ADR-0013).
    OperationRunning {
        operation: LongOperation,
    },
}

impl Gikli {
    /// The core, running in `host`, keeping its application settings and the Repositories of
    /// each Project in `config_folder`.
    pub fn new(host: HostEnvironment, config_folder: &Path) -> Self {
        let settings_file = config_folder.join("settings.json");
        let projects_file = config_folder.join("projects.json");
        let events = Arc::<EventBus>::default();
        Self {
            host,
            settings: Mutex::new(Settings::load(&settings_file)),
            settings_file,
            projects: Mutex::new(ProjectRegistry::load(&projects_file)),
            projects_file,
            changelists: Mutex::default(),
            hidden_changes: HiddenChanges::default(),
            tabs: Mutex::new(ProjectTabs::load(&config_folder.join("open-tabs.json"))),
            window: WindowRecord::load(&config_folder.join("window.json")),
            git: Mutex::default(),
            wsl_git: Mutex::default(),
            watchers: Mutex::default(),
            log_reads: log::LogReads::default(),
            log_searches: SearchHistory::load(&config_folder.join("log-searches.json")),
            log: Arc::new(OperationLog::new(events.clone())),
            notifications: Notifications::new(events.clone()),
            operations: LongOperations::new(events.clone()),
            prompts: None,
            events,
        }
    }

    /// Brings what git and ssh ask the user to the user, as [`Event::PromptRaised`]: credentials,
    /// passphrases of keys and host keys. They ask through the program `askpass`, which must call
    /// [`answer_askpass_request`] first thing. Without this, what needs an answer fails.
    pub fn bring_prompts_through(&mut self, askpass: PathBuf) -> std::io::Result<()> {
        self.prompts = Some(PromptBridge::start(askpass, self.events.clone())?);
        Ok(())
    }

    /// The prompts waiting for the user, oldest first, for a window that opens while they wait.
    /// Each new one arrives as [`Event::PromptRaised`].
    pub fn pending_prompts(&self) -> Vec<Prompt> {
        self.prompts
            .as_ref()
            .map(PromptBridge::pending)
            .unwrap_or_default()
    }

    /// Gives what asked the prompt `id` the user's `answer`, which gikli does not keep. The prompt
    /// closes with [`Event::PromptClosed`].
    pub fn answer_prompt(&self, id: u64, answer: &str) -> Result<(), Failure> {
        self.respond_to_prompt(id, Some(answer))
    }

    /// Tells what asked the prompt `id` that the user declined to answer, which usually fails the
    /// operation. The prompt closes with [`Event::PromptClosed`].
    pub fn cancel_prompt(&self, id: u64) -> Result<(), Failure> {
        self.respond_to_prompt(id, None)
    }

    fn respond_to_prompt(&self, id: u64, answer: Option<&str>) -> Result<(), Failure> {
        self.prompts
            .as_ref()
            .ok_or(Failure::PromptGone { id })?
            .respond(id, answer)
    }

    /// Starts listening to the core's events. Each listener receives every event sent after it
    /// subscribed.
    pub fn subscribe(&self) -> Receiver<Event> {
        self.events.subscribe()
    }

    /// The git commands gikli ran, oldest first, with their raw output, passwords in URLs hidden:
    /// the last thousand reads and, apart from them, the last thousand of the others, a read that
    /// failed among these. Each new one also arrives as [`Event::OperationLogged`], and an action
    /// of theirs that changes as [`Event::OperationLogActionChanged`].
    pub fn operation_log(&self) -> Vec<OperationLogEntry> {
        self.log.entries()
    }

    /// Empties the operation log. Every listener receives [`Event::OperationLogCleared`].
    pub fn clear_operation_log(&self) {
        self.log.clear();
    }

    /// Looks for git and checks that gikli can use it.
    pub fn check_git(&self) -> GitCheck {
        let mut git = lock(&self.git);
        git.get_or_insert_with(|| {
            let configured = lock(&self.settings).git_path.clone();
            // git's version is gikli's own business, whichever action first needs it.
            outside_any_action(|| git::check(configured, &self.host, &self.log))
        })
        .clone()
    }

    /// Sets the path to git, or clears it so gikli looks for git itself, and looks for git again.
    pub fn set_git_path(&self, path: Option<PathBuf>) -> Result<GitCheck, Failure> {
        self.change_settings(|settings| settings.git_path = path)?;
        lock(&self.git).take();
        Ok(self.check_git())
    }

    /// Turns the listing of ignored files in the changes view on or off.
    pub fn set_show_ignored_files(&self, show: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.show_ignored_files = show)
    }

    /// Groups the changes view by folder or shows it as a flat list.
    pub fn set_change_grouping(&self, grouping: ChangeGrouping) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.change_grouping = grouping)
    }

    /// Turns on or off drawing long edges of the log whole. It applies from the next first page of
    /// the log.
    pub fn set_show_long_edges(&self, show: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.show_long_edges = show)
    }

    /// Shows the side pane `pane` of the log or the stashes tab, or puts it away, for every
    /// Project.
    pub fn set_side_pane_shown(&self, pane: SidePane, shown: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| {
            let kept = match pane {
                SidePane::Branches => &mut settings.show_branches_pane,
                SidePane::CommitDetails => &mut settings.show_commit_details_pane,
                SidePane::Stashes => &mut settings.show_stashes_pane,
            };
            *kept = shown;
        })
    }

    /// Arranges the files a commit changed, in the log, as a tree of folders or as a flat list.
    pub fn set_commit_changes_grouping(
        &self,
        grouping: ChangeGrouping,
    ) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.commit_changes_grouping = grouping)
    }

    /// Sets the most revisions a file history lists, newest first. A limit below 1 is 1.
    pub fn set_file_history_row_limit(&self, limit: usize) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.file_history_row_limit = limit.max(1))
    }

    /// Groups the branches the branch selector and the branches pane list, such as
    /// `feature/login`, under their directory, or lists them by their whole name.
    pub fn set_group_branches_by_directory(&self, group: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.group_branches_by_directory = group)
    }

    /// Shows or hides Recent, the local branches checked out last, in the branch selector.
    pub fn set_show_recent_branches(&self, show: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.show_recent_branches = show)
    }

    /// Shows or hides the tags in the branch selector.
    pub fn set_show_tags_in_branch_selector(&self, show: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.show_tags_in_branch_selector = show)
    }

    /// Turns soft wrap of the operation log on or off.
    pub fn set_operation_log_soft_wrap(&self, soft_wrap: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.operation_log_soft_wrap = soft_wrap)
    }

    /// Leaves credentials to the user's credential helpers, or turns them off so git asks the user
    /// every time and nothing saves the answers.
    pub fn set_use_credential_helper(&self, use_helper: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.use_credential_helper = use_helper)
    }

    /// Makes a clone also clone the submodules of the repository, and theirs, or leave them out.
    pub fn set_clone_submodules_recursively(&self, recursively: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.clone_submodules_recursively = recursively)
    }

    /// Lets the user edit and save the local side of a diff, or turns that off.
    pub fn set_diff_local_side_editable(&self, editable: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.diff_local_side_editable = editable)
    }

    /// Makes moving on from the last difference of a file go to the next file, or stay.
    pub fn set_go_to_next_file_after_last_change(
        &self,
        go_to_next_file: bool,
    ) -> Result<Settings, Failure> {
        self.change_settings(|settings| {
            settings.go_to_next_file_after_last_change = go_to_next_file;
        })
    }

    /// Makes a commit in detached HEAD or during a rebase warn the user, or stops that.
    pub fn set_warn_on_unusual_commit_state(&self, warn: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.warn_on_unusual_commit_state = warn)
    }

    /// Makes the commit message empty once a commit went through, or keeps it.
    pub fn set_clear_commit_message_after_commit(&self, clear: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.clear_commit_message_after_commit = clear)
    }

    /// Makes Commit and push open the push dialog once the commit went through, or push at once.
    pub fn set_show_push_dialog_for_commit_and_push(
        &self,
        show: bool,
    ) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.show_push_dialog_for_commit_and_push = show)
    }

    /// Makes Commit and push open the push dialog only when the push goes to a protected branch,
    /// or whatever branch it goes to.
    pub fn set_show_push_dialog_only_for_protected_branches(
        &self,
        only_protected: bool,
    ) -> Result<Settings, Failure> {
        self.change_settings(|settings| {
            settings.show_push_dialog_only_for_protected_branches = only_protected;
        })
    }

    /// Makes a push of the current branch that its upstream rejects integrate the commits the
    /// branch lacks and push again without asking, with the method the user last chose to
    /// remember, or merge, or ask the user how first.
    pub fn set_auto_update_if_push_rejected(&self, auto_update: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.auto_update_if_push_rejected = auto_update)
    }

    /// Makes a cherry-pick of a commit that a protected branch of a remote holds add where it came
    /// from to its message, or pick it with its message as it is.
    pub fn set_add_cherry_picked_from_for_protected_branches(
        &self,
        add: bool,
    ) -> Result<Settings, Failure> {
        self.change_settings(|settings| {
            settings.add_cherry_picked_from_for_protected_branches = add;
        })
    }

    /// Makes the diff of a file in a stash compare it with the file on disk or with the file in
    /// the commit the stash was made on.
    pub fn set_stash_diff_against(&self, against: StashDiffBase) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.stash_diff_against = against)
    }

    /// Switches between Changelist mode and Staging mode. The Changelists stay as they are.
    pub fn set_staging_mode(&self, enabled: bool) -> Result<Settings, Failure> {
        self.change_settings(|settings| settings.staging_mode = enabled)
    }

    /// The application settings.
    pub fn settings(&self) -> Settings {
        lock(&self.settings).clone()
    }

    /// Applies `change` to the settings and saves them. When they cannot be saved, nothing
    /// changes.
    fn change_settings(&self, change: impl FnOnce(&mut Settings)) -> Result<Settings, Failure> {
        let mut settings = lock(&self.settings);
        let mut changed = settings.clone();
        change(&mut changed);
        changed
            .save(&self.settings_file)
            .map_err(|error| Failure::SettingsNotSaved {
                message: error.to_string(),
            })?;
        *settings = changed.clone();
        Ok(changed)
    }

    /// Checks the git at `executable` without using it: the test button of the git path setting.
    pub fn test_git(&self, executable: &Path) -> GitCheck {
        let _action = self.log.begin(
            None,
            ActionKind::TestGit {
                path: hide_url_passwords(&executable.display().to_string()),
            },
        );
        git::check_executable(
            executable.to_path_buf(),
            GitSource::Configured,
            &self.host,
            &self.log,
        )
    }

    /// Opens `folder` as a Project. The first time, gikli registers the Repository the folder is
    /// in. Every time, it offers the Repositories it finds at or inside the folder that are
    /// neither registered nor ignored, deletes the Backups of its Repositories saved more than
    /// 30 days ago, and puts the Project first among the Recent Projects. A Project tab that shows
    /// `folder`, as one reopened from a record that spells it otherwise, shows the Project under
    /// [`Project::folder`] from now on.
    pub fn open_project(&self, folder: &Path) -> Result<Project, Failure> {
        let place = self.project_folder(folder)?;
        place.ensure_can_open()?;
        let remembered = lock(&self.projects).remembered(&place.folder).cloned();
        let opened_before = remembered.is_some();
        let remembered = remembered
            .unwrap_or_else(|| RememberedProject::first_open(place.toplevel.as_ref().ok()));
        let project = place.project(&remembered)?;
        // A folder opened before keeps opening, even when the user ignored all it holds.
        if !opened_before && project.holds_nothing() {
            return Err(place.nothing_to_open());
        }
        {
            let mut projects = lock(&self.projects);
            projects.opened(place.folder.clone(), remembered, now_in_milliseconds());
            // Remembered on a best-effort basis: when the registry cannot be saved, the Project
            // opens all the same, and the next start registers the same Repository again.
            let _ = projects.save(&self.projects_file);
        }
        lock(&self.tabs).opened(folder, &place.folder);
        for repository in &project.repositories {
            // Best-effort: a Repository whose git cannot run keeps its Backups until next time.
            // gikli's own upkeep, also when a clone opens the Project, so its runner is made
            // outside the action, whose git it would run for otherwise.
            outside_any_action(|| {
                if let Ok(runner) = self.runner(&repository.root) {
                    backups::delete_expired(&runner, repository);
                }
            });
        }
        Ok(project)
    }

    /// The notifications raised and not yet acted on or dismissed, oldest first. Each new one also
    /// arrives as [`Event::NotificationRaised`].
    pub fn notifications(&self) -> Vec<Notification> {
        self.notifications.raised()
    }

    /// Takes `action`, one of the actions of the notification `id`. Once taken, the notification
    /// goes away with [`Event::NotificationRemoved`]; when the action fails, it stays.
    pub fn act_on_notification(
        &self,
        id: u64,
        action: &NotificationAction,
    ) -> Result<NotificationOutcome, Failure> {
        let notification = self.notifications.offering(id, action)?;
        match action {
            NotificationAction::RestoreBranches => self.restore_branches(&notification),
            NotificationAction::ShowUnmergedCommits => self.unmerged_commits(&notification),
            NotificationAction::DeleteRemoteBranch { upstream } => {
                self.delete_remote_branch(&notification, action, upstream)
            }
            NotificationAction::ResolveConflicts => {
                let repository = notification.unresolved_conflicts()?;
                self.notifications.withdraw(notification.id);
                Ok(NotificationOutcome::ResolveConflicts(repository.clone()))
            }
            NotificationAction::RestoreBackup => self.restore_backup(&notification),
            NotificationAction::DropStash => self.drop_kept_stash(&notification),
        }
    }

    /// Drops the stash `notification` tells was kept after it conflicted, and removes the
    /// notification. One dropped since, as from the stashes tab, is gone already.
    fn drop_kept_stash(&self, notification: &Notification) -> Result<NotificationOutcome, Failure> {
        let (repository, stash) = notification.kept_stash()?;
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::DropStash {
                stash: stash.hash.clone(),
            },
        );
        stash::drop_if_there(&self.runner(&repository.root)?, repository, &stash.hash)?;
        self.notifications.withdraw(notification.id);
        Ok(NotificationOutcome::StashesChanged(repository.clone()))
    }

    /// Creates the branches `notification` tells were deleted again, each on the commit it was on,
    /// and removes the notification. When a branch has one of their names by now, none is created
    /// and this returns [`Failure::BranchNameTaken`].
    fn restore_branches(
        &self,
        notification: &Notification,
    ) -> Result<NotificationOutcome, Failure> {
        let Deletion {
            repository,
            branches,
            ..
        } = notification.deletion()?;
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::RestoreBranches {
                branches: branches.iter().map(|branch| branch.name.clone()).collect(),
            },
        );
        delete_branches::restore(&self.runner(&repository.root)?, repository, branches)?;
        self.notifications.dismiss(notification.id);
        Ok(NotificationOutcome::BranchesChanged(repository.clone()))
    }

    /// The commits of each unmerged branch that `notification` tells was deleted, which HEAD did
    /// not have when they went. The notification stays.
    fn unmerged_commits(
        &self,
        notification: &Notification,
    ) -> Result<NotificationOutcome, Failure> {
        let Deletion {
            repository,
            branches,
            head,
        } = notification.deletion()?;
        let runner = self.runner(&repository.root)?;
        let unmerged = branches
            .iter()
            .filter(|branch| branch.unmerged)
            .map(|branch| {
                let commit = &branch.commit;
                Ok(UnmergedBranch {
                    branch: branch.name.clone(),
                    commits: delete_branches::unmerged_commits(
                        &runner, repository, commit, head, None,
                    )?,
                })
            })
            .collect::<Result<_, Failure>>()?;
        Ok(NotificationOutcome::UnmergedCommits(unmerged))
    }

    /// Deletes `upstream` on its remote, the remote branch a branch `notification` tells was
    /// deleted followed, as `action` of the notification asks. The push runs as a
    /// [`LongOperation`] that reports its progress and that the user can cancel. The notification
    /// stays, without the action.
    fn delete_remote_branch(
        &self,
        notification: &Notification,
        action: &NotificationAction,
        upstream: &RemoteBranch,
    ) -> Result<NotificationOutcome, Failure> {
        let repository = notification.deletion()?.repository;
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::DeleteRemoteBranch {
                remote: upstream.remote.clone(),
                branch: upstream.branch.clone(),
            },
        );
        let runner = self.runner(&repository.root)?;
        let root = &repository.root;
        let operation = LongOperation::DeleteRemoteBranch {
            repository: repository.clone(),
            remote: upstream.remote.clone(),
            branch: upstream.branch.clone(),
        };
        let _claim = self.operations.claim(repository, operation.clone())?;
        let args = delete_branches::delete_remote_branch_args(upstream);
        let invocation = self.run_operation(&runner, operation, root, &as_args(&args))?;
        if !invocation.success {
            return Err(failure_of_contacting_remotes(
                &runner,
                root,
                &invocation,
                std::slice::from_ref(&upstream.remote),
                Failure::RemoteBranchNotDeleted {
                    folder: root.clone(),
                    remote: upstream.remote.clone(),
                    branch: upstream.branch.clone(),
                },
            ));
        }
        self.notifications.withdraw_action(notification.id, action);
        Ok(NotificationOutcome::BranchesChanged(repository.clone()))
    }

    /// Brings the branch the history rewrite `notification` tells of back to its Backup, and
    /// removes the notification. When the branch moved since the rewrite, nothing changes, the
    /// notification stays, and this returns [`Failure::BranchMovedSinceRewrite`].
    fn restore_backup(&self, notification: &Notification) -> Result<NotificationOutcome, Failure> {
        let Rewritten {
            repository,
            rewrite,
            backup,
            head,
        } = notification.history_rewrite()?;
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::RestoreBackup {
                branch: backup.branch.clone(),
                rewrite,
            },
        );
        let runner = self.runner(&repository.root)?;
        backups::restore(&runner, repository, rewrite, backup, head)?;
        self.notifications.dismiss(notification.id);
        Ok(NotificationOutcome::HeadMoved(repository.clone()))
    }

    /// Takes `action`, one of the actions of an [`Explanation`]. The UI asks the user to confirm
    /// first: explaining a failure never changes anything by itself.
    pub fn take_failure_action(&self, action: &FailureAction) -> Result<(), Failure> {
        let (repository, kind) = match action {
            FailureAction::TrustFolder { repository, folder } => (
                repository,
                ActionKind::TrustFolder {
                    trusted: hide_url_passwords(folder),
                },
            ),
            FailureAction::RemoveIndexLock { repository } => {
                (repository, ActionKind::RemoveIndexLock)
            }
            FailureAction::RemoveShallowLock { repository } => {
                (repository, ActionKind::RemoveShallowLock)
            }
        };
        let _action = self.log.begin(Some(&repository.root), kind);
        match action {
            FailureAction::TrustFolder { repository, folder } => {
                let runner = self.runner(&repository.root)?;
                let invocation = runner
                    .run(
                        &repository.root,
                        &["config", "--global", "--add", "safe.directory", folder],
                    )
                    .map_err(git_failed_to_start)?;
                if !invocation.success {
                    return Err(failure_of(
                        &runner,
                        &repository.root,
                        &invocation,
                        Failure::FolderNotTrusted {
                            folder: folder.clone(),
                        },
                    ));
                }
                Ok(())
            }
            FailureAction::RemoveIndexLock { repository } => {
                explainer::remove_stale_index_lock(&self.runner(&repository.root)?, repository)
            }
            FailureAction::RemoveShallowLock { repository } => {
                explainer::remove_stale_shallow_lock(&self.runner(&repository.root)?, repository)
            }
        }
    }

    /// Removes the notification `id` without acting on it. Nothing happens when it is already
    /// gone.
    pub fn dismiss_notification(&self, id: u64) {
        self.notifications.dismiss(id);
    }

    /// Registers `repository`, found at or inside the Project's folder, in the Project at
    /// `folder`, and returns the Project. An ignored Repository is no longer ignored.
    pub fn add_repository(
        &self,
        folder: &Path,
        repository: &Repository,
    ) -> Result<Project, Failure> {
        let place = self.project_folder(folder)?;
        let root = place.repository_root(repository)?;
        if !place.holds(&root) {
            return Err(Failure::RepositoryOutsideProject { folder: root });
        }
        self.change_project(place, |remembered| {
            remembered.ignored.remove(&root);
            remembered.repositories.insert(root);
        })
    }

    /// Stops offering `repository` to the Project at `folder`, and returns the Project.
    pub fn ignore_repository(
        &self,
        folder: &Path,
        repository: &Repository,
    ) -> Result<Project, Failure> {
        let place = self.project_folder(folder)?;
        let root = place.repository_root(repository)?;
        self.change_project(place, |remembered| {
            remembered.repositories.remove(&root);
            remembered.ignored.insert(root);
        })
    }

    /// Offers `repository`, which the user chose to ignore, to the Project at `folder` again, and
    /// returns the Project.
    pub fn stop_ignoring_repository(
        &self,
        folder: &Path,
        repository: &Repository,
    ) -> Result<Project, Failure> {
        let place = self.project_folder(folder)?;
        self.change_project(place, |remembered| {
            remembered.ignored.remove(&repository.root);
        })
    }

    /// Unregisters `repository` from the Project at `folder`, valid or not, and returns the
    /// Project. A valid one is offered again. Refused while an action holds the Repository, whose
    /// Long operation the Project would no longer show. It claims nothing, as it changes nothing in
    /// the Repository: it looks right before it saves, once the git that finds the Project is done.
    pub fn remove_repository(
        &self,
        folder: &Path,
        repository: &Repository,
    ) -> Result<Project, Failure> {
        let place = self.project_folder(folder)?;
        self.operations.check_free(repository)?;
        self.change_project(place, |remembered| {
            remembered.repositories.remove(&repository.root);
        })
    }

    /// Applies `change` to what gikli remembers about the Project at `place`, and saves it.
    /// When it cannot be saved, nothing changes.
    fn change_project(
        &self,
        place: ProjectFolder,
        change: impl FnOnce(&mut RememberedProject),
    ) -> Result<Project, Failure> {
        let remembered = {
            let mut projects = lock(&self.projects);
            let mut remembered = projects
                .remembered(&place.folder)
                .cloned()
                .unwrap_or_else(|| RememberedProject::first_open(place.toplevel.as_ref().ok()));
            change(&mut remembered);
            // A choice of the user's makes the Project's next opening no longer its first.
            remembered.awaits_registration = false;
            let mut changed = projects.clone();
            changed.remember(place.folder.clone(), remembered.clone());
            changed
                .save(&self.projects_file)
                .map_err(|error| Failure::ProjectNotSaved {
                    message: error.to_string(),
                })?;
            *projects = changed;
            remembered
        };
        place.project(&remembered)
    }

    /// The folders of the Recent Projects, the one opened last first, up to 10: the Projects that
    /// opened in a tab, except those open in one now and those the user took out. No folder is
    /// looked at, so one that is gone, or on a drive that is not there, is listed all the same.
    pub fn recent_projects(&self) -> Vec<PathBuf> {
        let recent = lock(&self.projects).recent();
        let tabs = lock(&self.tabs);
        recent
            .into_iter()
            .filter(|folder| !tabs.shows(folder))
            .take(RECENT_PROJECTS)
            .collect()
    }

    /// Takes the Project at `folder`, as [`Self::recent_projects`] lists it, out of the Recent
    /// Projects, until it opens again. gikli keeps its registered and ignored Repositories, and
    /// does not look at the folder, so one that is gone can be taken out too. When it cannot be
    /// saved, nothing changes.
    pub fn remove_recent_project(&self, folder: &Path) -> Result<(), Failure> {
        let mut projects = lock(&self.projects);
        let mut changed = projects.clone();
        if !changed.take_out_of_recent(folder) {
            return Ok(());
        }
        changed
            .save(&self.projects_file)
            .map_err(|error| Failure::ProjectNotSaved {
                message: error.to_string(),
            })?;
        *projects = changed;
        Ok(())
    }

    /// What the window opens as it starts: the folder `given` at startup, if any, and nothing else;
    /// or else the Project tabs open when gikli last closed, in their order, with the one that was
    /// in front, each one a tab the window creates and opens its Project in. Asked again, as when
    /// the page loads again, it gives the tabs open now. The record of the tabs is kept in the
    /// config folder, and a missing or unreadable one means no tabs.
    pub fn startup_tabs(&self, given: Option<PathBuf>) -> StartupTabs {
        lock(&self.tabs).startup(given)
    }

    /// Which Project tab shows the Project at `folder`, as [`Project::folder`] gives it: the tab
    /// that already shows it, or else a new tab, after the others.
    pub fn tab_for_project(&self, folder: &Path) -> ProjectTab {
        lock(&self.tabs).tab_for(folder, None)
    }

    /// As [`Self::tab_for_project`], with a new tab going before the tab `before`, as the tab of a
    /// clone that becomes its Project keeps its place among the others.
    pub fn tab_for_project_before(&self, folder: &Path, before: u64) -> ProjectTab {
        lock(&self.tabs).tab_for(folder, Some(before))
    }

    /// Takes the Project tab `tab` as the one in front, which the next start brings to the front.
    pub fn tab_in_front(&self, tab: u64) {
        lock(&self.tabs).in_front(tab);
    }

    /// Forgets the Project tab `tab`, which closed, so its Project opens in a new tab next time and
    /// the next start does not open it, unless the window is closing.
    pub fn tab_closed(&self, tab: u64) {
        lock(&self.tabs).closed(tab);
    }

    /// The window is closing, and closes each tab in turn: the next start opens the tabs open now.
    pub fn window_closing(&self) {
        lock(&self.tabs).window_closing();
    }

    /// The window stays open after all, as a tab stayed while it closed: the next start opens the
    /// tabs open from now on, without those that closed meanwhile.
    pub fn window_stays(&self) {
        lock(&self.tabs).window_stays();
    }

    /// The record of the window as gikli last kept it: its normal size and position, and whether
    /// it was maximized. None when there is none, or it cannot be read, so the window opens at
    /// its default size.
    pub fn window_geometry(&self) -> Option<WindowGeometry> {
        self.window.geometry()
    }

    /// The window changed to `state`, as it moved, was resized, maximized or restored. The record
    /// follows it.
    pub fn window_changed(&self, state: WindowState) {
        self.window.changed(state);
    }

    /// The window closed: the record keeps the window as it last changed.
    pub fn window_closed(&self) {
        self.window.save_now();
    }

    /// Creates a new Repository in `folder` with `git init`, creating the folder when it does not
    /// exist. A folder inside another Repository gets a Repository of its own.
    pub fn create_repository(&self, folder: &Path) -> Result<Repository, Failure> {
        let _action = self.log.begin(
            Some(clone_destination(folder).as_deref().unwrap_or(folder)),
            ActionKind::CreateRepository,
        );
        let runner = self.runner(folder)?;
        std::fs::create_dir_all(folder).map_err(|error| Failure::FolderNotCreated {
            folder: folder.to_path_buf(),
            message: error.to_string(),
        })?;
        let folder = absolute_folder(folder)?;
        if is_repository_root(&runner, &folder)? {
            return Err(Failure::RepositoryExists { folder });
        }
        let invocation = runner
            .run(&folder, &["init"])
            .map_err(git_failed_to_start)?;
        if !invocation.success {
            let fallback = Failure::RepositoryNotCreated {
                folder: folder.clone(),
            };
            return Err(failure_of(&runner, &folder, &invocation, fallback));
        }
        Ok(Repository { root: folder })
    }

    /// The long operations running, with the last progress of each, for a view that opens while
    /// they run. Their progress then arrives as events.
    pub fn running_operations(&self) -> Vec<RunningOperation> {
        self.operations.running()
    }

    /// Cancels the long operation `id`: git and every process it started end, and the command that
    /// started the operation returns [`Failure::OperationCancelled`]. One whose git work was done,
    /// with only a hook that runs after it left, as a clone that is complete, a checkout (one that
    /// rebases the local commits included), a commit, a merge or a cherry-pick, returns as it does
    /// on success instead, with [`NotificationKind::HookNotFinished`] raised. A pull that merged
    /// or whose rebase is complete, and an action on an operation in progress that ended it or
    /// completed its rebase, return as on success too, with nothing raised, as [`Self::pull`] and
    /// [`Self::take_operation_action`] tell. This does not wait for that. Nothing happens when the
    /// operation already ended, or does not offer it, as its [`RunningOperation::cancellable`]
    /// says.
    pub fn cancel_operation(&self, id: u64) {
        self.operations.cancel(id);
    }

    /// The HTTPS and SSH forms of `url`, for the user to choose between before they clone, when it
    /// has them. Nothing reaches git or the operation log.
    pub fn clone_url_forms(&self, url: &str) -> Option<CloneUrlForms> {
        clone_url::forms_of(url)
    }

    /// Clones the repository at `url` into `folder`, which must not exist or be empty, and opens
    /// it as a Project. The clone runs as a [`LongOperation`] that reports its progress; the
    /// rest of the core keeps answering meanwhile. A password in `url` goes to git and shows
    /// nowhere else.
    ///
    /// Its submodules, and theirs, are cloned too, unless
    /// [`Settings::clone_submodules_recursively`] says otherwise.
    ///
    /// When the user cancels it during a hook that runs after the checkout, with no submodules left
    /// to clone, the clone is complete: it opens as a Project, with
    /// [`NotificationKind::HookNotFinished`] raised. When they cancel it earlier, or while there are
    /// submodules left, it returns [`Failure::OperationCancelled`] and leaves `folder` as it found
    /// it.
    pub fn clone_repository(&self, url: &str, folder: &Path) -> Result<Project, Failure> {
        let target = clone_destination(folder);
        let _action = self.log.begin(
            Some(target.as_deref().unwrap_or(folder)),
            ActionKind::Clone {
                url: hide_url_passwords(url),
            },
        );
        // A git gikli cannot use is said before a folder it cannot resolve.
        let source = PromptSource::Clone {
            folder: target.as_deref().unwrap_or(folder).to_path_buf(),
        };
        let runner = self.runner_for(folder, source)?;
        let target = target.map_err(|_| Failure::FolderNotFound {
            folder: folder.to_path_buf(),
        })?;
        // Only git gets the URL as the user gave it.
        let shown_url = hide_url_passwords(url);
        let (Some(parent), Some(name)) = (target.parent(), target.file_name()) else {
            return Err(Failure::CloneFailed {
                url: shown_url,
                folder: target,
            });
        };
        std::fs::create_dir_all(parent).map_err(|error| Failure::FolderNotCreated {
            folder: parent.to_path_buf(),
            message: error.to_string(),
        })?;
        let destination = CloneTarget {
            folder: target.clone(),
            found: FoundFolder::at(&target),
            with_submodules: self.settings().clone_submodules_recursively,
        };
        // The folder goes by its name inside its parent, a path git inside WSL reads too.
        let name = name.to_string_lossy();
        let operation = LongOperation::Clone {
            url: shown_url.clone(),
            folder: target.clone(),
        };
        let mut args = vec!["clone", "--progress"];
        if destination.with_submodules {
            args.push("--recurse-submodules");
        }
        args.extend(["--", url, &name]);
        let invocation = self.run_operation(&runner, operation, parent, &args)?;
        if invocation.cancelled {
            return self.end_cancelled_clone(&destination, invocation);
        }
        if !invocation.success {
            let explanation =
                explainer::explain_failed_clone(&runner, parent, &destination, url, &invocation);
            return Err(match explanation {
                Some(explanation) => Failure::Explained { explanation },
                None => Failure::CloneFailed {
                    url: shown_url,
                    folder: target,
                },
            });
        }
        self.open_project(&target)
    }

    /// Runs git with `args` in `folder` as `operation`, which the user can cancel unless git runs
    /// inside WSL.
    fn run_operation(
        &self,
        runner: &GitRunner,
        operation: LongOperation,
        folder: &Path,
        args: &[&str],
    ) -> Result<Invocation, Failure> {
        self.operations
            .run(operation, runner.runs_natively(), |run| {
                runner.run_operation(folder, args, run)
            })
            .map_err(git_failed_to_start)
    }

    /// What is left to do about `clone`, a clone into `target`, that the user cancelled.
    fn end_cancelled_clone(
        &self,
        target: &CloneTarget,
        clone: Invocation,
    ) -> Result<Project, Failure> {
        let checked_out = clone
            .last_hook
            .is_some_and(|hook| HOOKS_AFTER_CLONE.contains(&hook.as_str()));
        // git goes on to the submodules after those hooks, so these did not get to all it had to do.
        let complete = checked_out && !target.has_submodules_to_clone();
        if !complete {
            return match target.found.restore(&target.folder) {
                Ok(()) => Err(Failure::OperationCancelled { left_behind: None }),
                Err(error) => Err(Failure::CancelledCloneNotRemoved {
                    folder: target.folder.clone(),
                    message: error.to_string(),
                }),
            };
        };
        let project = self.open_project(&target.folder)?;
        // Unless the cancel came just as the hook ended, which leaves nothing to tell.
        if let Some(hook) = clone.interrupted_hook {
            // A clone is the Repository at the root of the Project it opens as.
            let repository = Repository {
                root: project.folder.clone(),
            };
            self.notifications.raise(
                &project.folder,
                NotificationKind::HookNotFinished { repository, hook },
                vec![],
            );
        }
        Ok(project)
    }

    /// The Project folder `folder`, in its absolute form, with the runner for it.
    fn project_folder(&self, folder: &Path) -> Result<ProjectFolder, Failure> {
        let runner = self.runner(folder)?;
        let folder = absolute_folder(folder)?;
        if !folder.is_dir() {
            return Err(Failure::FolderNotFound { folder });
        }
        let toplevel = runner
            .toplevel(&folder)
            .map_err(git_failed_to_start)?
            .map(|root| canonicalize(&root).unwrap_or(root));
        Ok(ProjectFolder {
            runner,
            folder,
            toplevel,
        })
    }

    /// Adds `paths`, relative to the root of `repository` and taken literally, to the git index.
    pub fn add_files(&self, repository: &Repository, paths: &[String]) -> Result<(), Failure> {
        self.add(repository, &["add"], paths)
    }

    /// Adds `paths`, relative to the root of `repository` and taken literally, to the git index,
    /// even when git ignores them. A folder git ignores as a whole is added with what it holds.
    pub fn force_add_files(
        &self,
        repository: &Repository,
        paths: &[String],
    ) -> Result<(), Failure> {
        self.add(repository, &["add", "--force"], paths)
    }

    /// Runs `command`, a form of `git add`, on `paths`.
    fn add(
        &self,
        repository: &Repository,
        command: &[&str],
        paths: &[String],
    ) -> Result<(), Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::AddFiles { files: paths.len() },
        );
        if paths.is_empty() {
            return Ok(());
        }
        let mut args = vec!["--literal-pathspecs"];
        args.extend(command);
        args.push("--");
        args.extend(paths.iter().map(String::as_str));
        self.run_add(repository, &args)
    }

    /// Stages every change of `repository`, new files included.
    pub fn stage_all(&self, repository: &Repository) -> Result<(), Failure> {
        let _action = self.log.begin(Some(&repository.root), ActionKind::StageAll);
        self.run_add(repository, &["add", "--all"])
    }

    /// Stages every change to a file git tracks in `repository`, leaving new files out.
    pub fn stage_tracked(&self, repository: &Repository) -> Result<(), Failure> {
        let _action = self
            .log
            .begin(Some(&repository.root), ActionKind::StageTracked);
        self.run_add(repository, &["add", "--update"])
    }

    /// Runs `args`, the arguments after `git` of a command that adds to the index of `repository`.
    fn run_add(&self, repository: &Repository, args: &[&str]) -> Result<(), Failure> {
        let runner = self.runner(&repository.root)?;
        let operation = LongOperation::AddFiles {
            repository: repository.clone(),
        };
        let _claim = self.operations.claim(repository, operation.clone())?;
        let invocation = self.run_operation(&runner, operation, &repository.root, args)?;
        if !invocation.success {
            return Err(failure_of(
                &runner,
                &repository.root,
                &invocation,
                Failure::FilesNotAdded {
                    folder: repository.root.clone(),
                },
            ));
        }
        Ok(())
    }

    /// Takes what is staged at `paths`, relative to the root of `repository`, out of the index. The
    /// working tree stays as it is. A path with nothing staged is left alone, and unstaging a move
    /// unstages both of its paths.
    pub fn unstage_files(&self, repository: &Repository, paths: &[String]) -> Result<(), Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::UnstageFiles { files: paths.len() },
        );
        let runner = self.runner(&repository.root)?;
        let operation = LongOperation::UnstageFiles {
            repository: repository.clone(),
        };
        let _claim = self.operations.claim(repository, operation.clone())?;
        let status = read_status(&runner, repository, false)?;
        let staged = status.staged_paths(paths);
        if staged.is_empty() {
            return Ok(());
        }
        let root = &repository.root;
        let not_unstaged = || Failure::FilesNotUnstaged {
            folder: root.clone(),
        };
        let has_commits = commit::has_commits(&runner, root)?;
        let git_dir = runner
            .relative_git_dir(root)
            .map_err(git_failed_to_start)?
            .ok_or_else(not_unstaged)?;
        let selection = commit::Selection {
            committed: staged,
            ..commit::Selection::default()
        };
        let input = commit::CommitInput::write(root, &git_dir, &selection, "")
            .map_err(|_| not_unstaged())?;
        let command = input.unstage_command(has_commits);
        let invocation = self.run_operation(&runner, operation, root, &as_args(&command))?;
        if !invocation.success {
            return Err(failure_of(&runner, root, &invocation, not_unstaged()));
        }
        Ok(())
    }

    /// Reads the uncommitted changes of `repository`, sorted into its Changelists, which follow
    /// what the read finds. Reading again refreshes them.
    pub fn read_changes(&self, repository: &Repository) -> Result<ChangeSet, Failure> {
        self.read_changes_with_choice(repository, |_| Ok(()))
    }

    /// Makes the Changelist `id` of `repository` the Active changelist, the one new changes go into
    /// from here on, and returns the changes after that. A change made before this stays in the
    /// Active changelist of its time, even when gikli had not read it yet.
    pub fn set_active_changelist(
        &self,
        repository: &Repository,
        id: &str,
    ) -> Result<ChangeSet, Failure> {
        self.read_changes_with_choice(repository, |lists| lists.set_active(id))
    }

    /// Adds a Changelist called `name`, with an optional `description`, to `repository`, and returns
    /// the changes after that.
    pub fn create_changelist(
        &self,
        repository: &Repository,
        name: &str,
        description: Option<&str>,
    ) -> Result<ChangeSet, Failure> {
        self.read_changes_with_choice(repository, |lists| lists.create(name, description))
    }

    /// Calls the Changelist `id` of `repository` `name` from here on, and returns the changes after
    /// that.
    pub fn rename_changelist(
        &self,
        repository: &Repository,
        id: &str,
        name: &str,
    ) -> Result<ChangeSet, Failure> {
        self.read_changes_with_choice(repository, |lists| lists.rename(id, name))
    }

    /// Deletes the Changelist `id` of `repository`, whose changes go to the Active changelist, and
    /// returns the changes after that. The Active changelist cannot be deleted, so at least one
    /// Changelist always exists.
    ///
    /// What the user wrote goes with it, so `description` and `comment` are those they saw. When
    /// the Changelist holds others by now, it is kept, and the changes returned show it as it is.
    pub fn delete_changelist(
        &self,
        repository: &Repository,
        id: &str,
        description: Option<&str>,
        comment: Option<&str>,
    ) -> Result<ChangeSet, Failure> {
        self.read_changes_with_choice(repository, |lists| lists.delete(id, description, comment))
    }

    /// Gives the Changelist `id` of `repository` the comment `comment`, stored with it, or takes it
    /// away when there is no text, and returns the changes after that.
    pub fn set_changelist_comment(
        &self,
        repository: &Repository,
        id: &str,
        comment: Option<&str>,
    ) -> Result<ChangeSet, Failure> {
        self.read_changes_with_choice(repository, |lists| lists.set_comment(id, comment))
    }

    /// Moves the changes at `paths`, relative to the root of `repository`, to `target`, which becomes
    /// the Active changelist if `make_active`, and returns the changes after that. It is one step:
    /// when any of it cannot be done, nothing changes.
    pub fn move_changes(
        &self,
        repository: &Repository,
        paths: &[String],
        target: &MoveTarget,
        make_active: bool,
    ) -> Result<ChangeSet, Failure> {
        self.read_changes_with_choice(repository, |lists| {
            lists.move_changes(paths, target, make_active)
        })
    }

    /// What rolling back the changes at `paths`, relative to the root of `repository`, would
    /// discard, for the user to confirm before anything goes. It changes nothing.
    pub fn rollback_plan(
        &self,
        repository: &Repository,
        paths: &[String],
    ) -> Result<RollbackPlan, Failure> {
        let runner = self.runner(&repository.root)?;
        let status = read_status(&runner, repository, true)?;
        Ok(rollback::plan(&status, paths, None))
    }

    /// What rolling back the changes at `paths`, relative to the root of `repository`, on `side` of
    /// the index would discard, for the user to confirm before anything goes. It changes nothing.
    pub fn staging_rollback_plan(
        &self,
        repository: &Repository,
        paths: &[String],
        side: StagingSide,
    ) -> Result<RollbackPlan, Failure> {
        let runner = self.runner(&repository.root)?;
        let status = read_status(&runner, repository, true)?;
        Ok(rollback::plan(&status, paths, Some(side)))
    }

    /// Discards the changes on `plan`, which the user confirmed, and returns the changes after that.
    /// An added file leaves git, and its local copy goes too if `delete_added_files`. When the plan
    /// no longer says what a rollback would discard, nothing goes and this returns
    /// [`Failure::RollbackListOutdated`].
    pub fn rollback_files(
        &self,
        repository: &Repository,
        plan: &RollbackPlan,
        delete_added_files: bool,
    ) -> Result<ChangeSet, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::RollbackFiles {
                files: plan.files.len(),
            },
        );
        let runner = self.runner(&repository.root)?;
        let operation = LongOperation::RollbackFiles {
            repository: repository.clone(),
        };
        let _claim = self.operations.claim(repository, operation.clone())?;
        let status = read_status(&runner, repository, true)?;
        let paths = plan.paths();
        if rollback::plan(&status, &paths, plan.side) != *plan {
            return Err(Failure::RollbackListOutdated);
        }
        let commands = rollback::commands(&status, &paths, plan.side, delete_added_files);
        if commands.is_empty() {
            return self.read_changes(repository);
        }
        let failed = self
            .operations
            .run(operation, runner.runs_natively(), |run| {
                for command in &commands {
                    let invocation =
                        runner.run_operation(&repository.root, &as_args(command), run)?;
                    if !invocation.success {
                        return Ok(Some(invocation));
                    }
                }
                Ok(None)
            })
            .map_err(git_failed_to_start)?;
        if let Some(invocation) = failed {
            return Err(failure_of(
                &runner,
                &repository.root,
                &invocation,
                Failure::FilesNotRolledBack {
                    folder: repository.root.clone(),
                },
            ));
        }
        self.read_changes(repository)
    }

    /// Commits the changes at `paths`, relative to the root of `repository`, a Repository of the
    /// Project at `project`, as they are in the working tree, with `message` as written, and
    /// returns the changes after that. The commit goes through the index, so it works the same
    /// during a merge or a cherry-pick, which it concludes: what is staged at any other path is
    /// taken out of the index for it and staged again after it, so it stays out of the commit, even
    /// a change the operation brought. Unversioned Files among them are added in the same step.
    /// When the commit fails, the index goes back to what it was, and those files to being
    /// unversioned, unless a cancelled run left the lock of the index in the way. Hooks run as the
    /// user configured them.
    ///
    /// git makes the commit before it runs `post-commit`, and `post-rewrite` after an amend, so a
    /// commit the user cancels while one of them runs is done: it returns as one that succeeded,
    /// and raises [`NotificationKind::HookNotFinished`] about the Project.
    ///
    /// Without a `user.name` and a `user.email` this returns [`Failure::CommitIdentityMissing`], and
    /// nothing happens until [`Self::set_commit_identity`] has the answer. With a Conflict left in
    /// the Repository it returns [`Failure::ConflictsNotResolved`] before git runs.
    pub fn commit_files(
        &self,
        project: &Path,
        repository: &Repository,
        paths: &[String],
        message: &str,
    ) -> Result<ChangeSet, Failure> {
        let kind = commit::CommitKind::New;
        self.commit_selection(project, repository, paths, message, kind)
    }

    /// Replaces the last commit of `repository` with one that also holds the changes at `paths`, as
    /// they are in the working tree, and has `message` as written, and returns the changes after
    /// that. It saves a Backup of the commit it replaces first, and raises a notification about the
    /// Project at `project` that offers to undo the amend. In the middle of a merge, of a
    /// cherry-pick stopped on a commit, or of a rebase stopped on a merge, which git does not amend
    /// in, it returns [`Failure::AmendDuringOperation`] before reading the changes, and nothing
    /// changes. Everything else works as in [`Self::commit_files`].
    pub fn amend_last_commit(
        &self,
        project: &Path,
        repository: &Repository,
        paths: &[String],
        message: &str,
    ) -> Result<ChangeSet, Failure> {
        let kind = commit::CommitKind::Amend;
        self.commit_selection(project, repository, paths, message, kind)
    }

    /// Commits what is staged in `repository`, a Repository of the Project at `project`, with
    /// `message` as written, and returns the changes after that. What is not staged stays as it is,
    /// even in a file with another version staged. Hooks run as the user configured them, and a
    /// cancel during a hook after the commit is made ends as in [`Self::commit_files`]. With
    /// nothing staged and no merge to conclude this returns [`Failure::NothingToCommit`], and
    /// without a `user.name` and a `user.email` [`Failure::CommitIdentityMissing`].
    pub fn commit_staged(
        &self,
        project: &Path,
        repository: &Repository,
        message: &str,
    ) -> Result<ChangeSet, Failure> {
        self.commit_index(project, repository, message, commit::CommitKind::New)
    }

    /// Replaces the last commit of `repository` with one that also holds what is staged, and has
    /// `message` as written, and returns the changes after that. It saves a Backup and raises a
    /// notification as [`Self::amend_last_commit`] does. In the middle of a merge, of a cherry-pick
    /// stopped on a commit, or of a rebase stopped on a merge it returns
    /// [`Failure::AmendDuringOperation`], as that does, even with nothing staged. Everything else
    /// works as in [`Self::commit_staged`].
    pub fn amend_with_staged(
        &self,
        project: &Path,
        repository: &Repository,
        message: &str,
    ) -> Result<ChangeSet, Failure> {
        self.commit_index(project, repository, message, commit::CommitKind::Amend)
    }

    /// Commits the changes at `paths`. Its notifications are about the Project at `project`.
    fn commit_selection(
        &self,
        project: &Path,
        repository: &Repository,
        paths: &[String],
        message: &str,
        kind: commit::CommitKind,
    ) -> Result<ChangeSet, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::commit(message, kind == commit::CommitKind::Amend),
        );
        let _claim = self.claim_commit(repository)?;
        let runner = self.commit_runner(repository, message, kind)?;
        let status = read_status(&runner, repository, true)?;
        // git commits no index with a Conflict left in it.
        if status.has_conflicts() {
            return Err(Failure::ConflictsNotResolved);
        }
        let selection = commit::Selection::of(&status, paths);
        if selection.committed.is_empty() {
            return Err(Failure::NothingToCommit);
        }
        let commit = commit::Commit {
            selection: &selection,
            message,
            scope: commit::CommitScope::Selection,
            kind,
        };
        self.run_commit(&runner, project, repository, commit)
    }

    /// Commits what is staged. Its notifications are about the Project at `project`.
    fn commit_index(
        &self,
        project: &Path,
        repository: &Repository,
        message: &str,
        kind: commit::CommitKind,
    ) -> Result<ChangeSet, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::commit(message, kind == commit::CommitKind::Amend),
        );
        let _claim = self.claim_commit(repository)?;
        let runner = self.commit_runner(repository, message, kind)?;
        let git_dir = runner
            .git_dir(&repository.root)
            .map_err(git_failed_to_start)?
            .ok_or_else(|| Failure::ChangesUnreadable {
                folder: repository.root.clone(),
            })?;
        let status = read_status(&runner, repository, false)?;
        // A merge resolved to what HEAD already has stages nothing, and still has to be concluded.
        if status.staged.is_empty() && !in_progress::is_merging(&git_dir) {
            return Err(Failure::NothingToCommit);
        }
        let selection = commit::Selection::default();
        let commit = commit::Commit {
            selection: &selection,
            message,
            scope: commit::CommitScope::Index,
            kind,
        };
        self.run_commit(&runner, project, repository, commit)
    }

    /// The runner for a commit in `repository` with `message`, once what can be told before reading
    /// the changes says it can go ahead. An amend needs a commit to amend, and no operation in
    /// progress that git does not amend in.
    fn commit_runner(
        &self,
        repository: &Repository,
        message: &str,
        kind: commit::CommitKind,
    ) -> Result<GitRunner, Failure> {
        if message.trim().is_empty() {
            return Err(Failure::CommitMessageEmpty);
        }
        let runner = self.runner(&repository.root)?;
        if kind == commit::CommitKind::Amend {
            if !commit::has_commits(&runner, &repository.root)? {
                return Err(Failure::NothingToAmend);
            }
            if let Some(operation) = in_progress::operation_refusing_amend(&runner, repository)? {
                return Err(Failure::AmendDuringOperation { operation });
            }
        }
        Ok(runner)
    }

    /// Claims `repository` for a commit, with the revert it may go on with.
    fn claim_commit(&self, repository: &Repository) -> Result<Claim<'_>, Failure> {
        let operation = LongOperation::CommitFiles {
            repository: repository.clone(),
        };
        self.operations.claim(repository, operation)
    }

    /// Makes `commit`, once it is known to have something to record, as [`Self::make_commit`]
    /// does, and returns the changes after that. A commit that ends a revert from gikli with
    /// commits left after it reverts the next one, for the commit panel to commit next, and when
    /// that one cannot start, returns [`Failure::NextRevertFailed`], with the commit made. A commit
    /// in the middle of a cherry-pick from gikli keeps the runs left after it waiting for the
    /// cherry-pick to go on, and one that ends it gives them up, as gikli picks them only once the
    /// user continues or skips.
    fn run_commit(
        &self,
        runner: &GitRunner,
        project: &Path,
        repository: &Repository,
        commit: commit::Commit<'_>,
    ) -> Result<ChangeSet, Failure> {
        let (made, sequence) = Self::with_left_taken(runner, repository, |_| {
            self.make_commit(runner, project, repository, commit)
        })?;
        made?;
        if let Some(Left::ToRevert(waiting)) = sequence.left {
            self.revert_next(runner, repository, waiting, sequence.commits)?;
        }
        // The commit may have concluded a merge local changes wait for. They come back before the
        // action lets the Repository go, so that no restore is left to refuse what follows it, as
        // the push of Commit and push.
        self.restore_saved_if_merge_over(project, runner, repository)?;
        self.read_changes(repository)
    }

    /// Makes `commit`, once it is known to have something to record. An amend saves a Backup of the
    /// commit it replaces first, and once it went through, raises a notification about the Project
    /// at `project` that offers to undo it. A commit cancelled in a hook that runs after it was
    /// made went through, as [`Self::tell_of_unfinished_hook`] tells the user.
    fn make_commit(
        &self,
        runner: &GitRunner,
        project: &Path,
        repository: &Repository,
        commit: commit::Commit<'_>,
    ) -> Result<(), Failure> {
        let commit::Commit {
            selection,
            message,
            scope,
            kind,
        } = commit;
        commit::ensure_identity(runner, &repository.root)?;
        let operation = LongOperation::CommitFiles {
            repository: repository.clone(),
        };
        let root = &repository.root;
        let git_dir = runner
            .relative_git_dir(root)
            .map_err(git_failed_to_start)?
            .ok_or_else(|| Failure::ChangesUnreadable {
                folder: root.clone(),
            })?;
        let input =
            commit::CommitInput::write(root, &git_dir, selection, message).map_err(|error| {
                Failure::CommitInputNotWritten {
                    folder: root.clone(),
                    message: error.to_string(),
                }
            })?;
        let backup = match kind {
            commit::CommitKind::Amend => Some(self.back_up_head(runner, repository)?),
            commit::CommitKind::New => None,
        };
        let _hiding =
            (scope == commit::CommitScope::Selection).then(|| self.hidden_changes.begin(root));
        let ran = self
            .operations
            .run(operation, runner.runs_natively(), |run| {
                let git = |command: &[String]| runner.run_operation(root, &as_args(command), run);
                if scope == commit::CommitScope::Index {
                    let committed = git(&input.commit_command(kind))?;
                    return Ok(committed.done_despite_hooks(HOOKS_AFTER_COMMIT));
                }
                let written = git(&commit::CommitInput::index_tree_command())?;
                if !written.success {
                    return Ok(written);
                }
                let index_before = written.stdout_text().trim().to_owned();
                let outcome = commit_through_index(&input, kind, git);
                let restoring = match &outcome {
                    Ok(last) if last.success => input
                        .stage_again_command(&index_before)
                        .into_iter()
                        .collect(),
                    _ => input.put_back_commands(&index_before),
                };
                for command in restoring {
                    // Not as part of the operation: a cancelled one would end this at once. When
                    // it fails, as when a cancelled run left the lock of the index, the index stays
                    // as the commit left it, and the operation log says why.
                    let _ = runner.run(root, &as_args(&command));
                }
                outcome
            })
            .map_err(git_failed_to_start);
        let failure = match ran {
            Ok(invocation) if invocation.success => {
                self.tell_of_unfinished_hook(project, repository, &invocation);
                None
            }
            Ok(invocation) => Some(failure_of(
                runner,
                root,
                &invocation,
                Failure::CommitFailed {
                    folder: root.clone(),
                },
            )),
            Err(failure) => Some(failure),
        };
        if let Some(failure) = failure {
            if let Some(backup) = &backup {
                // Nothing was rewritten, so there is nothing to undo.
                backups::forget(runner, repository, backup);
            }
            return Err(failure);
        }
        if let Some(backup) = backup {
            self.raise_history_rewritten(runner, project, repository, Rewrite::Amend, backup)?;
        }
        Ok(())
    }

    /// Raises a notification about the Project at `project` that tells of the hook that
    /// `invocation`, a run in `repository` taken as done, left unfinished, if it left one, as
    /// [`Invocation::done_despite_hooks`] tells.
    fn tell_of_unfinished_hook(
        &self,
        project: &Path,
        repository: &Repository,
        invocation: &Invocation,
    ) {
        let repository = repository.clone();
        let kind = match invocation.unfinished_hook.clone() {
            None => return,
            Some(UnfinishedHook::Cancelled { hook }) => {
                NotificationKind::HookNotFinished { repository, hook }
            }
            Some(UnfinishedHook::Failed { hook, output }) => NotificationKind::HookFailed {
                repository,
                hook,
                output,
            },
        };
        self.notifications.raise(project, kind, vec![]);
    }

    /// Saves a Backup of the commit HEAD of `repository` is on, with the branch it is on, if any.
    fn back_up_head(&self, runner: &GitRunner, repository: &Repository) -> Result<Backup, Failure> {
        let branch = sync::head_branch(runner, repository)?;
        let head = details::resolve(runner, repository, "HEAD")?;
        backups::save(runner, repository, branch.as_deref(), &head)
    }

    /// Raises a notification about the Project at `project` that tells of `rewrite`, the history
    /// rewrite in `repository` that `backup` was saved for, and offers to undo it.
    fn raise_history_rewritten(
        &self,
        runner: &GitRunner,
        project: &Path,
        repository: &Repository,
        rewrite: Rewrite,
        backup: Backup,
    ) -> Result<(), Failure> {
        let head = details::commit_if_any(runner, repository, "HEAD")?;
        self.notifications.raise(
            project,
            NotificationKind::HistoryRewritten {
                repository: repository.clone(),
                rewrite,
                backup,
                head,
            },
            vec![NotificationAction::RestoreBackup],
        );
        Ok(())
    }

    /// Undoes `commit`, the last commit of the current branch of `repository`: the branch goes
    /// back to the commit before it, and its changes stay, uncommitted, in the Active changelist.
    /// Returns the changes after that.
    pub fn undo_commit(
        &self,
        project: &Path,
        repository: &Repository,
        commit: &str,
    ) -> Result<ChangeSet, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::UndoCommit {
                commit: commit.to_owned(),
            },
        );
        let runner = self.runner(&repository.root)?;
        let commit = details::resolve(&runner, repository, commit)?;
        let branch = sync::head_branch(&runner, repository)?;
        let head = details::commit_if_any(&runner, repository, "HEAD")?;
        let Some(branch) = branch.filter(|_| head.as_ref() == Some(&commit)) else {
            return Err(Failure::NotLastCommit { commit });
        };
        if let Some(branch) = undo_commit::protected_branch_holding(&runner, repository, &commit)? {
            return Err(Failure::CommitPushedToProtectedBranch { commit, branch });
        }
        let backup = backups::save(&runner, repository, Some(&branch), &commit)?;
        if let Err(failure) = undo_commit::undo(&runner, repository, &branch, &commit) {
            backups::forget(&runner, repository, &backup);
            return Err(failure);
        }
        self.raise_history_rewritten(&runner, project, repository, Rewrite::UndoCommit, backup)?;
        self.read_changes(repository)
    }

    /// The messages the user can reuse for a commit in `repository`, newest first.
    pub fn previous_commit_messages(
        &self,
        repository: &Repository,
    ) -> Result<Vec<String>, Failure> {
        commit::previous_messages(&self.runner(&repository.root)?, &repository.root)
    }

    /// The message of the last commit of `repository`, which an amend starts from. None when it has
    /// no commit yet.
    pub fn last_commit_message(&self, repository: &Repository) -> Result<Option<String>, Failure> {
        commit::last_message(&self.runner(&repository.root)?, &repository.root)
    }

    /// What the message of a commit of the changes at `paths`, relative to the root of `repository`,
    /// starts as: the comment of the Changelist they are in, when they are all in one that has a
    /// comment, or else the text of `commit.template`, as it is in its file.
    pub fn prefilled_commit_message(
        &self,
        repository: &Repository,
        paths: &[String],
    ) -> Result<Option<String>, Failure> {
        // The inverse commit of a revert in progress has a message of its own.
        if let Some(prepared) = self.prepared_revert(repository)? {
            return Ok(Some(prepared.message));
        }
        let changes = self.read_changes(repository)?;
        if let Some(comment) = commit::comment_of_selection(&changes, paths) {
            return Ok(Some(comment));
        }
        commit::template(&self.runner(&repository.root)?, &repository.root)
    }

    /// What the user should hear before committing in `repository`, when it is somewhere a commit
    /// may not be meant to go and the setting for this warning is on.
    pub fn commit_warning(
        &self,
        repository: &Repository,
    ) -> Result<Option<CommitWarning>, Failure> {
        if !self.settings().warn_on_unusual_commit_state {
            return Ok(None);
        }
        commit::warning(&self.runner(&repository.root)?, &repository.root)
    }

    /// Saves the answer to [`Failure::CommitIdentityMissing`] in git's configuration: for every
    /// Repository of the user if `everywhere`, and for `repository` alone otherwise, without the
    /// spaces around it. A value that is None stays as it is. A value without text saves nothing.
    pub fn set_commit_identity(
        &self,
        repository: &Repository,
        name: Option<&str>,
        email: Option<&str>,
        everywhere: bool,
    ) -> Result<(), Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::SetCommitIdentity { everywhere },
        );
        let answers = [("user.name", name), ("user.email", email)];
        let answers = answers.map(|(key, value)| (key, value.map(str::trim)));
        if answers.iter().any(|(_, value)| *value == Some("")) {
            return Err(Failure::CommitIdentityEmpty);
        }
        let runner = self.runner(&repository.root)?;
        let scope = if everywhere { "--global" } else { "--local" };
        for (key, value) in answers {
            let Some(value) = value else { continue };
            let invocation = runner
                .run(&repository.root, &["config", scope, "--", key, value])
                .map_err(git_failed_to_start)?;
            if !invocation.success {
                return Err(failure_of(
                    &runner,
                    &repository.root,
                    &invocation,
                    Failure::CommitIdentityNotSaved {
                        folder: repository.root.clone(),
                    },
                ));
            }
        }
        Ok(())
    }

    /// Reads the changes of `repository`, makes its Changelists follow them, and applies `choice`,
    /// something the user chose. When a choice cannot be saved, this fails and nothing changes.
    /// What the read found alone is worked out again on the next read, so it does not stop the user
    /// seeing their changes when it cannot be saved.
    fn read_changes_with_choice(
        &self,
        repository: &Repository,
        choice: impl FnOnce(&mut Changelists) -> Result<(), Failure>,
    ) -> Result<ChangeSet, Failure> {
        self.read_changes_hidden_by(repository, None, choice)
    }

    /// Reads the changes of `repository` as [`Self::read_changes_with_choice`] does, while `by`,
    /// when given, is the operation that hid local changes from git and put them back: what it hid
    /// does not keep this read from following git. Once the Changelists followed git, the restored
    /// Saved local changes waiting to go back to their Changelists go back there (ADR-0012).
    fn read_changes_hidden_by(
        &self,
        repository: &Repository,
        by: Option<&Hiding>,
        choice: impl FnOnce(&mut Changelists) -> Result<(), Failure>,
    ) -> Result<ChangeSet, Failure> {
        let runner = self.runner(&repository.root)?;
        let settings = self.settings();
        let hidden_before = self.hidden_changes.now(&repository.root);
        let status = read_status(&runner, repository, settings.show_ignored_files)?;
        let git_dir = runner
            .git_dir(&repository.root)
            .map_err(git_failed_to_start)?
            .ok_or_else(|| Failure::ChangesUnreadable {
                folder: repository.root.clone(),
            })?;
        let store = ChangelistStore::in_git_dir(&git_dir);
        let (lists, status) = {
            let _only_one_at_a_time = lock(&self.changelists);
            // An operation hiding local changes meanwhile, as a commit preparing the index or a
            // stash holding Saved local changes, can have shown them gone: the read shows what the
            // last read none overlapped saw, and the Changelists keep what they had until a read
            // after it, which also puts the changes restored meanwhile back in their Changelists.
            let settled = self
                .hidden_changes
                .settled(&repository.root, hidden_before, status, by);
            let found = store.load()?;
            let mut followed = found.clone();
            if settled.read_now {
                followed.follow(&settled.status, &runner, &repository.root);
                followed.put_back(&settled.changelist_of_path);
            }
            let mut chosen = followed.clone();
            choice(&mut chosen)?;
            let saved = if chosen == found {
                Ok(())
            } else {
                store.save(&chosen)
            };
            if saved.is_ok() {
                self.hidden_changes
                    .put_back_done(&repository.root, &settled.changelist_of_path);
            }
            if chosen != followed {
                saved.map_err(|error| store.not_saved(&error))?;
            }
            (chosen, settled.status)
        };
        let staging = settings.staging_mode.then(|| {
            StagingArea::new(
                status.staged,
                status.unstaged,
                in_progress::is_merging(&git_dir),
                settings.change_grouping,
            )
        });
        Ok(ChangeSet::new(
            repository.clone(),
            status.changes,
            &lists,
            staging,
            settings.change_grouping,
        ))
    }

    /// The diff of the file at `path`, relative to the root of `repository`, against HEAD.
    pub fn read_diff(&self, repository: &Repository, path: &str) -> Result<FileDiff, Failure> {
        let changes = self.read_changes(repository)?;
        diff::read(
            &self.runner(&repository.root)?,
            &changes,
            path,
            &self.settings(),
        )
    }

    /// The diff of the file at `path`, relative to the root of `repository`, on `side` of the index:
    /// the index against HEAD for [`StagingSide::Staged`], and the file on disk against the index
    /// for [`StagingSide::Unstaged`].
    pub fn read_staging_diff(
        &self,
        repository: &Repository,
        path: &str,
        side: StagingSide,
    ) -> Result<FileDiff, Failure> {
        let changes = self.read_changes(repository)?;
        diff::read_side(
            &self.runner(&repository.root)?,
            &changes,
            path,
            side,
            &self.settings(),
        )
    }

    /// Saves `text` as the file at `path`, as [`Self::save_local_file`] does, and returns its diff
    /// against the index after that. The index stays as it is.
    pub fn save_unstaged_file(
        &self,
        repository: &Repository,
        path: &str,
        text: &str,
        version: &str,
    ) -> Result<FileDiff, Failure> {
        let editable = self.settings().diff_local_side_editable;
        diff::save(&repository.root, path, text, version, editable)?;
        self.read_staging_diff(repository, path, StagingSide::Unstaged)
    }

    /// Saves `text`, with `\n` between lines, as the local side of the diff of the file at `path`,
    /// and returns the diff after that. The lines keep the line endings they have in the file.
    ///
    /// `version` is the [`TextDiff::local_version`] of the diff the user edited. When the file no
    /// longer is what they saw, nothing is written and this returns [`Failure::LocalFileChanged`]:
    /// neither version gets lost without them knowing.
    pub fn save_local_file(
        &self,
        repository: &Repository,
        path: &str,
        text: &str,
        version: &str,
    ) -> Result<FileDiff, Failure> {
        let editable = self.settings().diff_local_side_editable;
        diff::save(&repository.root, path, text, version, editable)?;
        self.read_diff(repository, path)
    }

    /// A page of the log of `repository`: its commits on every branch, remote branch and tag and
    /// on HEAD, newest commit date first, at most `count` to a page, each with its row of the graph.
    /// The first page comes with no `after`, and each later one with the [`LogPage::next`] of the
    /// page before it. A Repository with no commits has an empty page. Unless the user shows long
    /// edges, an edge that spans more than [`LONG_EDGE`] rows is drawn as two arrows that lead to
    /// each other; later pages keep to what the first one did.
    ///
    /// When the history changed since the page before, this returns [`Failure::LogChanged`], and
    /// the log has to start over from the first page.
    pub fn read_log(
        &self,
        repository: &Repository,
        after: Option<&LogCursor>,
        count: usize,
    ) -> Result<LogPage, Failure> {
        self.read_filtered_log(repository, &LogFilter::default(), after, count)
    }

    /// A page of the log of `repository` as [`Self::read_log`] reads it, with only the commits
    /// `filter` shows. A later page keeps to the filter of the first. Filtered by branch, the log
    /// shows the commits those branches hold, with their graph, and a branch that no longer exists
    /// shows nothing. A search shows the commits whose message, author or hash match its text,
    /// without their graph, and the first page of one puts it first in
    /// [`Self::log_search_history`].
    pub fn read_filtered_log(
        &self,
        repository: &Repository,
        filter: &LogFilter,
        after: Option<&LogCursor>,
        count: usize,
    ) -> Result<LogPage, Failure> {
        let show_long_edges = self.settings().show_long_edges;
        let runner = self.runner(&repository.root)?;
        let page = log::read(
            &runner,
            &self.log_reads,
            repository,
            filter,
            after,
            count,
            show_long_edges,
        )?;
        if after.is_none()
            && let Some(search) = &filter.text
        {
            self.log_searches.remember(search);
        }
        Ok(page)
    }

    /// The searches of the log the user ran, newest first, each once, the last 20 of them, each
    /// with its regex and match-case options. The same text with other options is another search.
    /// They are kept from one start of gikli to the next.
    pub fn log_search_history(&self) -> Vec<TextSearch> {
        self.log_searches.searches()
    }

    /// Fetches the rest of the history of `repository`, whose history is cut, as in a shallow clone,
    /// so that the log shows it whole, as [`LogPage::history_cut`] offers. It fetches from the
    /// remote the current branch fetches from, or `origin`, or the first remote git lists. A remote
    /// that tracks single branches, as `git clone --depth` leaves it, first tracks every branch, as
    /// `git remote set-branches <remote> '*'` does, so every remote branch comes and later fetches
    /// keep them up to date; one that names its branches with a pattern keeps its configuration.
    /// The fetch runs as a [`LongOperation`] that reports its progress and that the user can
    /// cancel.
    pub fn fetch_rest_of_history(&self, repository: &Repository) -> Result<(), Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::FetchRestOfHistory { remote: None },
        );
        self.operations.check_free(repository)?;
        let runner = self.runner(&repository.root)?;
        let root = &repository.root;
        let remote = shallow::remote_to_fetch_from(&runner, repository)?.ok_or_else(|| {
            Failure::NoRemoteToFetchFrom {
                folder: root.clone(),
            }
        })?;
        self.log.describe(|kind| kind.fetching_from(&remote));
        let operation = LongOperation::FetchRestOfHistory {
            repository: repository.clone(),
            remote: remote.clone(),
        };
        let _claim = self.operations.claim(repository, operation.clone())?;
        let fallback = Failure::HistoryNotFetched {
            folder: root.clone(),
            remote: remote.clone(),
        };
        if let Some(failed) = shallow::track_every_branch(&runner, repository, &remote)? {
            return Err(failure_of(&runner, root, &failed, fallback));
        }
        // A lock already there, or one gikli cannot find, is not this fetch's to remove.
        let unlocked = shallow::cut_lock(&runner, repository)
            .ok()
            .filter(|lock| !lock.exists());
        let args = shallow::fetch_rest_args(&remote);
        // The failure is explained before the operation finishes: the UI reads the Repository
        // again once it has, and the gits of those reads would make a stale lock look held.
        self.operations
            .run(operation, runner.runs_natively(), |run| {
                let invocation = runner
                    .run_operation(root, &args, run)
                    .map_err(git_failed_to_start)?;
                if invocation.success {
                    return Ok(());
                }
                if invocation.cancelled
                    && let Some(lock) = &unlocked
                {
                    // No other git can take the lock while the cancelled one holds it, or after,
                    // while it stays. A git that took it first makes this fetch fail at once,
                    // before a cancel can reach it. A lock that cannot be removed fails the next
                    // fetch of the rest, which explains its failure as any other.
                    let _ = std::fs::remove_file(lock);
                }
                Err(failure_of_contacting_remotes(
                    &runner,
                    root,
                    &invocation,
                    std::slice::from_ref(&remote),
                    fallback,
                ))
            })
    }

    /// Fetches every remote of `repository`, and prunes the remote branches that are gone from
    /// them. The fetch runs as a [`LongOperation`] that reports its progress and that the user can
    /// cancel. A Repository without a remote returns [`Failure::NoRemoteToFetchFrom`].
    pub fn fetch_all(&self, repository: &Repository) -> Result<(), Failure> {
        let _action = self.log.begin(Some(&repository.root), ActionKind::FetchAll);
        let runner = self.runner(&repository.root)?;
        let operation = LongOperation::FetchAll {
            repository: repository.clone(),
        };
        let _claim = self.operations.claim(repository, operation.clone())?;
        let remotes = sync::remotes(&runner, repository)?;
        if remotes.is_empty() {
            return Err(Failure::NoRemoteToFetchFrom {
                folder: repository.root.clone(),
            });
        }
        self.fetch(
            &runner,
            repository,
            operation,
            &sync::fetch_all_args(&remotes),
            &remotes,
        )
    }

    /// Fetches `branch` of `repository` alone: a local branch from the remote branch its upstream
    /// is, a remote branch from its remote. Only the remote branch it updates changes. The fetch
    /// runs as a [`LongOperation`] that reports its progress and that the user can cancel. A local
    /// branch without an upstream on a remote returns [`Failure::NoUpstream`], and a remote branch
    /// no remote fetches into [`Failure::NoRemoteToFetchFrom`].
    pub fn fetch_branch(&self, repository: &Repository, branch: &RefLabel) -> Result<(), Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::FetchBranch {
                branch: branch.name.clone(),
                remote: None,
            },
        );
        self.operations.check_free(repository)?;
        let runner = self.runner(&repository.root)?;
        let source = sync::branch_source(&runner, repository, branch)?;
        self.log.describe(|kind| kind.fetching_from(&source.remote));
        let operation = LongOperation::FetchBranch {
            repository: repository.clone(),
            remote: source.remote.clone(),
            branch: branch.name.clone(),
        };
        let _claim = self.operations.claim(repository, operation.clone())?;
        let remotes = [source.remote.clone()];
        self.fetch(
            &runner,
            repository,
            operation,
            &source.fetch_args(),
            &remotes,
        )
    }

    /// Runs git with `args`, a fetch from `remotes`, in `repository` as `operation`, and explains
    /// its failure.
    fn fetch(
        &self,
        runner: &GitRunner,
        repository: &Repository,
        operation: LongOperation,
        args: &[&str],
        remotes: &[String],
    ) -> Result<(), Failure> {
        let root = &repository.root;
        let invocation = self.run_operation(runner, operation, root, args)?;
        if invocation.success {
            return Ok(());
        }
        let fallback = Failure::FetchFailed {
            folder: root.clone(),
        };
        Err(failure_of_contacting_remotes(
            runner,
            root,
            &invocation,
            remotes,
            fallback,
        ))
    }

    /// What the push dialog shows for `repository`: its current branch, which is the one pushed,
    /// where it goes and the commits it would send there. The target is `target` when the user
    /// chose one, and otherwise the upstream of the branch when that is on a remote.
    pub fn push_plan(
        &self,
        repository: &Repository,
        target: Option<&PushTarget>,
    ) -> Result<PushPlan, Failure> {
        push::plan(&self.runner(&repository.root)?, repository, target)
    }

    /// Pushes the current branch of `repository` to `target`, with the tags `tags` asks for. The
    /// push runs as a [`LongOperation`] that reports its progress and that the user can cancel.
    /// When `target` is the upstream of the branch and rejects the push, as it has incoming
    /// commits, the push returns [`Failure::PushRejected`], so the user chooses how to
    /// integrate them, unless [`Settings::auto_update_if_push_rejected`] is on: then it integrates
    /// them with [`Settings::push_rejected_update_method`] and pushes again, as
    /// [`Gikli::update_and_push`] does.
    pub fn push(
        &self,
        repository: &Repository,
        target: &PushTarget,
        tags: PushTags,
    ) -> Result<(), Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::Push {
                branch: None,
                remote: target.remote.clone(),
                remote_branch: target.branch.clone(),
            },
        );
        let operation = LongOperation::Push {
            repository: repository.clone(),
            remote: target.remote.clone(),
            branch: target.branch.clone(),
        };
        let _claim = self.operations.claim(repository, operation)?;
        match self.push_once(repository, target, tags) {
            Err(rejected @ Failure::PushRejected { .. }) => {
                let settings = self.settings();
                if !settings.auto_update_if_push_rejected {
                    return Err(rejected);
                }
                let method = settings.push_rejected_update_method;
                self.integrate_upstream_then_push(repository, target, tags, method)
            }
            pushed => pushed,
        }
    }

    /// Integrates `target`, the upstream of the current branch of `repository` that rejected its
    /// push, into the branch with `method`, and pushes the branch there again with the tags `tags`
    /// asks for, as the user chose after [`Failure::PushRejected`]. With `remember`, a rejected
    /// push integrates with `method` without asking from then on, as
    /// [`Settings::auto_update_if_push_rejected`] says. The update runs as a pull, a
    /// [`LongOperation`] of its own. An update that stops on a conflict says so with
    /// [`Event::ConflictsLeft`] and returns [`Failure::UpdateStoppedOnConflicts`], with nothing
    /// pushed.
    pub fn update_and_push(
        &self,
        repository: &Repository,
        target: &PushTarget,
        tags: PushTags,
        method: UpdateMethod,
        remember: bool,
    ) -> Result<(), Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::UpdateAndPush {
                branch: None,
                remote: target.remote.clone(),
                remote_branch: target.branch.clone(),
                method,
            },
        );
        let operation = LongOperation::Pull {
            repository: repository.clone(),
            remote: target.remote.clone(),
            branch: target.branch.clone(),
        };
        let _claim = self.operations.claim(repository, operation)?;
        if remember {
            self.change_settings(|settings| {
                settings.auto_update_if_push_rejected = true;
                settings.push_rejected_update_method = method;
            })?;
        }
        self.integrate_upstream_then_push(repository, target, tags, method)
    }

    /// Integrates `target` into the current branch of `repository` with `method` and pushes the
    /// branch there again, once.
    fn integrate_upstream_then_push(
        &self,
        repository: &Repository,
        target: &PushTarget,
        tags: PushTags,
        method: UpdateMethod,
    ) -> Result<(), Failure> {
        let runner = self.runner(&repository.root)?.accepting_prepared_messages();
        let branch = push::current_branch(&runner, repository)?;
        self.log.describe(|kind| kind.pushing(&branch));
        push::check(
            &runner,
            repository,
            target,
            &sync::remotes(&runner, repository)?,
        )?;
        let source = PullSource {
            remote: target.remote.clone(),
            branch: target.branch.clone(),
        };
        let options = PullOptions {
            rebase: method == UpdateMethod::Rebase,
            ..PullOptions::default()
        };
        if self.pull_into(&runner, None, repository, &source, options)? {
            return Err(Failure::UpdateStoppedOnConflicts {
                folder: repository.root.clone(),
            });
        }
        self.push_once(repository, target, tags)
    }

    /// Pushes the current branch of `repository` to `target` once, as [`Gikli::push`] does
    /// without updating.
    fn push_once(
        &self,
        repository: &Repository,
        target: &PushTarget,
        tags: PushTags,
    ) -> Result<(), Failure> {
        let runner = self.runner(&repository.root)?;
        let root = &repository.root;
        let branch = push::current_branch(&runner, repository)?;
        self.log.describe(|kind| kind.pushing(&branch));
        push::check(
            &runner,
            repository,
            target,
            &sync::remotes(&runner, repository)?,
        )?;
        let operation = LongOperation::Push {
            repository: repository.clone(),
            remote: target.remote.clone(),
            branch: target.branch.clone(),
        };
        let set_upstream = push::sets_upstream(&runner, repository, &branch, target)?;
        let args = push::push_args(&branch, target, tags, set_upstream);
        let invocation = self.run_operation(&runner, operation, root, &as_args(&args))?;
        // What git says of the branch, not only how it ended, tells whether it went. A cancelled
        // push is cancelled, whatever git wrote before it ended.
        let rejected = !invocation.cancelled
            && push::rejected_for_commits_it_lacks(&invocation.stdout, &branch, target);
        if invocation.success && !rejected {
            return Ok(());
        }
        if rejected && push::upstream(&runner, repository, &branch)?.as_ref() == Some(target) {
            return Err(Failure::PushRejected {
                folder: root.clone(),
                remote: target.remote.clone(),
                branch: target.branch.clone(),
            });
        }
        Err(failure_of_contacting_remotes(
            &runner,
            root,
            &invocation,
            std::slice::from_ref(&target.remote),
            Failure::PushFailed {
                folder: root.clone(),
            },
        ))
    }

    /// What follows a commit the user made with Commit and push in `repository`, once it went
    /// through. The push dialog opens, with what a push of the current branch would send, unless
    /// the settings suppress it: then the branch goes at once, without tags, to the target the
    /// dialog would start from. The dialog is suppressed when it is off for Commit and push, or
    /// when it shows only for protected branches and the target is not one. A Repository without
    /// a remote has no target, so the dialog opens to offer to define one.
    pub fn push_after_commit(&self, repository: &Repository) -> Result<PushAfterCommit, Failure> {
        // With no dialog ever to open, what follows is a push, so a refused one runs no git.
        if !self.settings().show_push_dialog_for_commit_and_push {
            self.operations.check_free(repository)?;
        }
        let plan = self.push_plan(repository, None)?;
        let settings = self.settings();
        match plan.target {
            Some(target) if !settings.shows_push_dialog_after_commit_for(&target) => {
                self.push(repository, &target, PushTags::None)?;
                Ok(PushAfterCommit::Pushed { target })
            }
            _ => Ok(PushAfterCommit::Dialog { plan }),
        }
    }

    /// What the pull dialog shows for `repository`: its current branch, which the pull integrates
    /// into, its remotes with the branches each had when it was last fetched, and the remote and
    /// branch the dialog starts from.
    pub fn pull_plan(&self, repository: &Repository) -> Result<PullPlan, Failure> {
        pull::plan(&self.runner(&repository.root)?, repository)
    }

    /// Pulls `source` into the current branch of `repository`, a Repository of the Project at
    /// `project`, integrating it as `options` say, and returns the operation in progress after
    /// that. A pull that stops on a conflict says so with [`Event::ConflictsLeft`], so the
    /// conflicts dialog opens, and a rebase or a merge that stops is in progress. The pull runs as
    /// a [`LongOperation`] that reports its progress and that the user can cancel. A pull that
    /// merges and is cancelled once its merge is made, as while `post-merge` runs, is done: it
    /// returns as one that succeeded, with no merge left in progress, and tells nothing of the
    /// hook, as git's trace does not show it, unless git left something waiting for the user, as
    /// the lock of the index or local changes it put aside for the merge. So is a pull that rebases
    /// cancelled once its rebase is complete, as while `post-rewrite` runs, with HEAD back on the
    /// branch: gikli forgets the rebase, as git would have, so none is left in progress, unless
    /// git left the local changes it put aside for the rebase to bring back. A cancel before that
    /// leaves the rebase in progress. A pull that rebases a branch with no commits of its own
    /// fast-forwards it by a merge instead, and is done as one that merges. A pull that merges and
    /// is cancelled after git staged the result and before it recorded the merge is undone, as
    /// [`Self::merge_into_current`] says, so is the update before a rejected push, and the Repository
    /// is as it was. A detached HEAD returns [`Failure::DetachedHeadNotPulled`].
    pub fn pull(
        &self,
        project: &Path,
        repository: &Repository,
        source: &PullSource,
        options: PullOptions,
    ) -> Result<Option<OperationInProgress>, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::Pull {
                remote: source.remote.clone(),
                remote_branch: source.branch.clone(),
            },
        );
        let runner = self.runner(&repository.root)?.accepting_prepared_messages();
        let operation = LongOperation::Pull {
            repository: repository.clone(),
            remote: source.remote.clone(),
            branch: source.branch.clone(),
        };
        let claim = self.operations.claim(repository, operation)?;
        let branch = pull::current_branch(&runner, repository)?;
        options.check()?;
        push::check_remote_branch(
            &runner,
            repository,
            &source.remote,
            &source.branch,
            &sync::remotes(&runner, repository)?,
        )?;
        let head_before = in_progress::head(&runner, repository)?;
        match self.pull_into(&runner, Some(project), repository, source, options) {
            Err(Failure::OperationCancelled { .. })
                if merge_made_despite_cancel(
                    &runner,
                    repository,
                    options.rebase,
                    &branch,
                    &head_before,
                )? =>
            {
                merge::quit_made(&runner, repository)?;
            }
            Err(Failure::OperationCancelled { .. })
                if options.rebase && rebase_complete_despite_cancel(&runner, repository)? =>
            {
                rebase::quit_complete(&runner, repository, || Failure::PullFailed {
                    folder: repository.root.clone(),
                })?;
            }
            pulled => {
                pulled?;
            }
        }
        // Only a source the pull got to integrate is remembered, so a mistyped branch is not.
        pull::remember(&runner, repository, &branch, source)?;
        self.read_operation_in_progress(project, repository, Some(&claim))
    }

    /// Merges `branch` into the current branch of `repository`, a Repository of the Project at
    /// `project`, as Merge into current does from the branch selector, and returns the operation in
    /// progress after that. git writes the message of the merge commit as it would on its own. A
    /// merge that stops on a conflict says so with [`Event::ConflictsLeft`], so the conflicts
    /// dialog opens, and is in progress. The merge runs as a [`LongOperation`] that reports the
    /// hook it waits on and that the user can cancel. One cancelled after git staged its result and
    /// before it recorded the merge, as while `pre-merge-commit` runs, is undone through git, and
    /// returns [`Failure::OperationCancelled`] with the Repository as it was; when git would not
    /// undo it, the failure's `left_behind` tells that the incoming changes are still staged. A
    /// branch that no longer exists returns [`Failure::RevisionNotFound`] with its name.
    pub fn merge_into_current(
        &self,
        project: &Path,
        repository: &Repository,
        branch: &RefLabel,
    ) -> Result<Option<OperationInProgress>, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::Merge {
                branch: branch.name.clone(),
            },
        );
        let runner = self.runner(&repository.root)?.accepting_prepared_messages();
        let claim = self.claim_merge(repository, branch)?;
        let planned = merge::plan(&runner, repository, branch)?;
        self.run_merge(&runner, project, repository, branch, &planned)?;
        self.read_operation_in_progress(project, repository, Some(&claim))
    }

    /// Merges `branch` into the current branch of `repository`, a Repository of the Project at
    /// `project`, once the local changes that blocked it, as [`Failure::MergeBlocked`] told, are put
    /// aside as Saved local changes, and returns the operation in progress after that, as
    /// [`Self::merge_into_current`] does.
    ///
    /// The changes come back in their Changelists, as [`Self::save_local_changes`] and
    /// [`Self::restore_local_changes`] do, once the merge is over, also when it fails. A merge
    /// that stops half done, on a conflict, on a hook or cancelled, keeps them saved in the git
    /// directory of the worktree, and they come back once gikli reads that the merge is over, as
    /// [`Self::operation_in_progress`] does after the user aborts it or commits it, from gikli or
    /// not. Files git does not track are not saved, so those that block the merge still do.
    pub fn merge_over_local_changes(
        &self,
        project: &Path,
        repository: &Repository,
        branch: &RefLabel,
    ) -> Result<Option<OperationInProgress>, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::Merge {
                branch: branch.name.clone(),
            },
        );
        let runner = self.runner(&repository.root)?.accepting_prepared_messages();
        let claim = self.claim_merge(repository, branch)?;
        let planned = merge::plan(&runner, repository, branch)?;
        let store = AwaitingMergeStore::in_git_dir(&in_progress::git_dir(&runner, repository)?);
        let saved = self.save_local_changes(repository)?;
        let merged = self.run_merge(&runner, project, repository, branch, &planned);
        // The changes cannot come back onto a merge git would not let gikli undo, which is not in
        // progress either: they stay in the stash list, and the user is told so.
        if let Err(staged) = &merged
            && merge::is_left_staged(staged)
        {
            let in_stash_list = saved.stash.is_some();
            let told = merge::left_staged_with_stash(staged.clone(), in_stash_list);
            drop(saved);
            return Err(told);
        }
        // A merge half done holds what the changes cannot come back onto: they wait for it to be
        // over. They are kept only once it stopped, so a read of the operation in progress while
        // the merge runs does not take them for those of a merge that is over.
        let half_done = in_progress::kind(&runner, repository)? == Some(OperationKind::Merge);
        if half_done && saved.stash.is_some() {
            // The merge stopped, so the reads show the state the Repository is really in, saved
            // changes gone, until the changes come back once it is over (ADR-0012).
            let kept = store.keep(&saved);
            drop(saved);
            kept?;
        } else {
            self.restore_saved(project, saved)?;
        }
        merged?;
        self.read_operation_in_progress(project, repository, Some(&claim))
    }

    /// Undoes the merge `before` was taken for, which the user cancelled in `repository`, as
    /// [`merge::undo_unrecorded`] tells, and brings back the local changes git put aside for it once
    /// the files are as they were: they never come back onto the merge. Returns the cancel to end
    /// with when git would not undo the merge, which tells that the incoming changes are still
    /// staged and, when local changes wait in the stash list, that they do. When there was nothing
    /// to undo, or it is undone, returns nothing, and the cancel ends as any other.
    ///
    /// The local changes come back as a stash applied and dropped. When applying them leaves files
    /// in conflict, the stash is kept, and a notification about the Project at `project` offers to
    /// drop it, if there is a Project to tell it to.
    fn undo_cancelled_merge(
        &self,
        runner: &GitRunner,
        project: Option<&Path>,
        repository: &Repository,
        before: &merge::Before,
        incoming: &merge::Incoming,
    ) -> Result<Option<Failure>, Failure> {
        match merge::undo_unrecorded(runner, repository, before, incoming)? {
            merge::Cancelled::NothingToUndo => Ok(None),
            merge::Cancelled::Undone { autostash } => {
                if let Some(hash) = autostash {
                    let args = ["stash", "apply", "--quiet", hash.as_str()];
                    let applied = self.start_bringing_back(runner, repository, &hash, &args)?;
                    match project {
                        Some(project) => {
                            self.finish_bringing_back(runner, project, repository, applied, true)?;
                        }
                        None if !applied.conflicts_left => {
                            stash::drop_if_there(runner, repository, &applied.stash.hash)?;
                        }
                        None => {}
                    }
                }
                Ok(None)
            }
            merge::Cancelled::Refused {
                autostash_in_stash_list,
            } => Ok(Some(merge::left_staged(autostash_in_stash_list))),
        }
    }

    /// Claims `repository` for a merge of `branch`, with the steps around it.
    fn claim_merge(
        &self,
        repository: &Repository,
        branch: &RefLabel,
    ) -> Result<Claim<'_>, Failure> {
        let operation = LongOperation::Merge {
            repository: repository.clone(),
            branch: branch.name.clone(),
        };
        self.operations.claim(repository, operation)
    }

    /// Cherry-picks `commits` of `repository`, a Repository of the Project at `project`, onto its
    /// current branch, in the order given, as the log gives the commits the user selected, oldest
    /// first, and returns the operation in progress after that. git keeps the message of each
    /// commit, and adds where it came from to it when a protected branch of a remote holds it, as
    /// [`Settings::add_cherry_picked_from_for_protected_branches`] says by default.
    ///
    /// A cherry-pick that stops on a conflict says so with [`Event::ConflictsLeft`], so the
    /// conflicts dialog opens, and is in progress, as is one that stops on a commit whose changes
    /// the branch has already, for the user to skip. One that git leaves half done because the
    /// program that signs a commit or a hook of it failed returns that failure, explained, and is
    /// in progress too, for the user to fix it and continue. The commits picked with where they
    /// came from and the others go in runs of their own, and those of the runs after the one git
    /// stopped on are picked once the user continues it from gikli, and given up when they abort
    /// it. Each run goes as a [`LongOperation`] that reports the hook it waits on and that the
    /// user can cancel. One the user cancels while the `post-commit` of its last commit runs, with
    /// no run left after it, is done: it returns as one that succeeded, with no cherry-pick left in
    /// progress, and raises [`NotificationKind::HookNotFinished`]. A cancel in the `post-commit` of
    /// another commit returns [`Failure::OperationCancelled`], with the cherry-pick in progress
    /// and the commit made kept, for the user to go on with or abort. A commit the current branch
    /// holds already
    /// returns [`Failure::CommitOnCurrentBranch`], and an operation half done in the Repository
    /// [`Failure::OperationAlreadyInProgress`]: nothing is picked.
    pub fn cherry_pick(
        &self,
        project: &Path,
        repository: &Repository,
        commits: &[String],
    ) -> Result<Option<OperationInProgress>, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::CherryPick {
                commits: commits.len(),
            },
        );
        let runner = self.runner(&repository.root)?.accepting_prepared_messages();
        let operation = LongOperation::CherryPick {
            repository: repository.clone(),
            commits: commits.len(),
        };
        let claim = self.operations.claim(repository, operation)?;
        let commits = cherry_pick::commits_to_pick(&runner, repository, commits)?;
        if let Some(kind) = in_progress::kind(&runner, repository)? {
            return Err(Failure::OperationAlreadyInProgress { operation: kind });
        }
        let adds_picked_from = self
            .settings()
            .add_cherry_picked_from_for_protected_branches;
        let runs = cherry_pick::runs(&runner, repository, &commits, adds_picked_from)?;
        if let Some(done) = self.pick(&runner, repository, runs, commits)? {
            self.tell_of_unfinished_hook(project, repository, &done);
        }
        self.read_operation_in_progress(project, repository, Some(&claim))
    }

    /// Cherry-picks `runs`, the last ones of a cherry-pick of `commits`, onto the current branch of
    /// `repository` through `runner`, which takes the messages git prepared as they are, one after
    /// the other. When git stops half done, on a conflict, on a commit left empty, or because a
    /// commit's signing or hook failed, the runs after it wait in the git directory, for
    /// [`Self::take_operation_action`] to pick once the user continues. A failed signing or hook,
    /// and any other failure of git's, is the one explained, or [`Failure::CherryPickFailed`].
    ///
    /// A run the user cancels once git made its last commit, as while that commit's `post-commit`
    /// runs, with no run left after it, is done, as [`end_cherry_pick_once_made`] tells, and this
    /// returns the run taken as done, for the caller to tell of its hook. One the user cancels once
    /// git made another commit is in progress, with that commit kept, and the runs after it wait
    /// as [`Left::AfterMadeCommit`], so going on and aborting from gikli know that commit is made.
    fn pick(
        &self,
        runner: &GitRunner,
        repository: &Repository,
        runs: Vec<cherry_pick::Run>,
        commits: Vec<String>,
    ) -> Result<Option<Invocation>, Failure> {
        let root = &repository.root;
        let mut runs = runs.into_iter();
        while let Some(run) = runs.next() {
            let operation = LongOperation::CherryPick {
                repository: repository.clone(),
                commits: run.commits.len(),
            };
            let args = run.args();
            let head_before = in_progress::head(runner, repository)?;
            let (invocation, stopped_on_conflict) =
                self.run_stopping_on_conflicts(runner, repository, operation, &as_args(&args))?;
            if invocation.success {
                continue;
            }
            let left: Vec<_> = runs.collect();
            let made = invocation.cancelled
                && cherry_pick::made_before_cancel(runner, repository, &head_before)?;
            if made && end_cherry_pick_once_made(runner, repository, !left.is_empty())? {
                return Ok(Some(invocation.done_despite_hooks(HOOKS_AFTER_COMMIT)));
            }
            // Half done, as when git stopped or was cancelled in the middle, the cherry-pick goes
            // on from gikli, and the runs after it wait for that.
            let half_done = in_progress::kind(runner, repository)?.is_some();
            if half_done {
                let left = if made {
                    Some(Left::AfterMadeCommit(left))
                } else {
                    (!left.is_empty()).then_some(Left::ToPick(left))
                };
                let sequence = Sequence { left, commits };
                left_waiting::keep(runner, repository, OperationKind::CherryPick, sequence)?;
            }
            // git stops on a conflict, or on a commit whose changes the branch has already, which
            // is left empty, for the user to skip. A commit whose signing or hook failed is left
            // half done in the same way, and its failure is explained, for the user to fix it and
            // continue.
            let stopped_empty =
                half_done && !invocation.cancelled && !invocation.signing_or_hook_failed();
            if stopped_on_conflict || stopped_empty {
                return Ok(None);
            }
            return Err(failure_of(
                runner,
                root,
                &invocation,
                Failure::CherryPickFailed {
                    folder: root.clone(),
                },
            ));
        }
        Ok(None)
    }

    /// Reverts `commits` of `repository`, each with an inverse commit of its own that the user
    /// reviews in the commit panel, in the order given, as the log gives the commits the user
    /// selected, newest first. git brings the inverse of the first one into the working tree and
    /// the index, without committing it, and this returns it, with the automatic message and the
    /// files to tick. The revert is in progress until the user commits it, with any of its files
    /// unticked, or skips or aborts it. What the user left out of an inverse commit stays on disk,
    /// unstaged once the next revert starts, so aborting that one keeps it.
    ///
    /// A revert that stops on a conflict says so with [`Event::ConflictsLeft`], so the conflicts
    /// dialog opens, and the user commits it once the conflicts are resolved. The commits after
    /// the first wait in the git directory, and gikli reverts the next one once the user committed
    /// or skipped the one before from gikli, and gives them up when the user aborts it. git runs as
    /// a [`LongOperation`] that the user can cancel. A commit the current branch does not hold
    /// returns [`Failure::CommitNotOnCurrentBranch`], an operation half done in the Repository
    /// [`Failure::OperationAlreadyInProgress`], and changes staged, which aborting would lose,
    /// [`Failure::StagedChangesBlockRevert`]: nothing is reverted. When the next revert cannot
    /// start after the one before was committed, the commit returns [`Failure::NextRevertFailed`].
    pub fn revert_commits(
        &self,
        repository: &Repository,
        commits: &[String],
    ) -> Result<PreparedRevert, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::Revert {
                commits: commits.len(),
            },
        );
        let runner = self.runner(&repository.root)?;
        let operation = LongOperation::Revert {
            repository: repository.clone(),
            commit: commits.first().cloned().unwrap_or_default(),
        };
        let _claim = self.operations.claim(repository, operation)?;
        let commits = revert::commits_to_revert(&runner, repository, commits)?;
        if let Some(kind) = in_progress::kind(&runner, repository)? {
            return Err(Failure::OperationAlreadyInProgress { operation: kind });
        }
        // Aborting a revert takes the index back to HEAD, and the staged changes with it.
        let staged = revert::staged_paths(&runner, repository)?;
        if !staged.is_empty() {
            return Err(Failure::StagedChangesBlockRevert {
                folder: repository.root.clone(),
                paths: staged,
            });
        }
        self.revert_in_turn(&runner, repository, commits.clone(), commits)?;
        self.prepared_revert(repository)?
            .ok_or_else(|| Failure::RevertFailed {
                folder: repository.root.clone(),
            })
    }

    /// Brings the inverse of the first of `waiting`, the last ones of a revert of `commits`, into
    /// `repository` through `runner`, as [`Self::prepare_revert`] does, and once that revert is in
    /// progress, keeps the others in the git directory, for gikli to revert one after the other as
    /// each one before is over.
    fn revert_in_turn(
        &self,
        runner: &GitRunner,
        repository: &Repository,
        waiting: Vec<String>,
        commits: Vec<String>,
    ) -> Result<(), Failure> {
        let Some((first, rest)) = waiting.split_first() else {
            return Ok(());
        };
        let reverted = self.prepare_revert(runner, repository, first);
        // Kept once the revert is in progress, so a read of the operation in progress meanwhile,
        // which gives them up when there is none, keeps them.
        if in_progress::kind(runner, repository)?.is_some() {
            let left = (!rest.is_empty()).then(|| Left::ToRevert(rest.to_vec()));
            let sequence = Sequence { left, commits };
            left_waiting::keep(runner, repository, OperationKind::Revert, sequence)?;
        }
        reverted
    }

    /// Runs `step`, which may end the operation half done in `repository`, through `runner`, with
    /// what a cherry-pick or a revert from gikli left waiting after it taken first, so a read of
    /// the operation in progress while git goes on keeps it, and given to the step, which may
    /// change it. While the operation is still half done after the step, as when it failed or git
    /// stopped again, what was left keeps waiting, for it as git stopped it now. Once it is over,
    /// this returns what was left, with all the commits of the operation, for the caller to go on
    /// with, next to what the step returned. What another operation left, as when the user aborted
    /// gikli's outside gikli and started another one, is given up, and the step goes on as for an
    /// operation gikli did not start.
    fn with_left_taken<T>(
        runner: &GitRunner,
        repository: &Repository,
        step: impl FnOnce(&mut Option<Left>) -> Result<T, Failure>,
    ) -> Result<(Result<T, Failure>, Sequence), Failure> {
        let kept = match in_progress::kind(runner, repository)? {
            Some(kind) => left_waiting::take(runner, repository, kind)?,
            None => None,
        };
        let mut sequence = kept.unwrap_or_default();
        let taken = step(&mut sequence.left);
        if sequence == Sequence::default() {
            return Ok((taken, sequence));
        }
        if let Some(kind) = in_progress::kind(runner, repository)? {
            left_waiting::keep(runner, repository, kind, sequence)?;
            return Ok((taken, Sequence::default()));
        }
        Ok((taken, sequence))
    }

    /// Reverts the first of `waiting`, the commits of a revert of `commits` left once the one before
    /// them is over, and keeps the others, as [`Self::revert_in_turn`] does. What the user left out
    /// of the inverse commit before stays staged, and aborting this revert would take it back to
    /// HEAD, so it is unstaged first, and stays on disk. When the revert cannot start, the failure
    /// says so, with the commits that were left, as nothing reverts them any longer.
    fn revert_next(
        &self,
        runner: &GitRunner,
        repository: &Repository,
        waiting: Vec<String>,
        commits: Vec<String>,
    ) -> Result<(), Failure> {
        let Some((next, after)) = waiting.split_first() else {
            return Ok(());
        };
        let (next, after) = (next.clone(), after.to_vec());
        let reverted = revert::unstage_all(runner, repository)
            .and_then(|()| self.revert_in_turn(runner, repository, waiting, commits));
        match reverted {
            Err(failure) if in_progress::kind(runner, repository)?.is_none() => {
                Err(Failure::NextRevertFailed {
                    commit: next,
                    left: after,
                    failure: Box::new(failure),
                })
            }
            reverted => reverted,
        }
    }

    /// The revert of a commit half done in `repository`, for the commit panel to start from, if
    /// one is: one that [`Self::revert_commits`] prepared, or one git stopped on, whoever started
    /// it.
    pub fn prepared_revert(
        &self,
        repository: &Repository,
    ) -> Result<Option<PreparedRevert>, Failure> {
        revert::prepared(&self.runner(&repository.root)?, repository)
    }

    /// Brings the inverse of `commit` into the working tree and the index of `repository` through
    /// `runner`, without committing it. A revert that stops on a conflict is in progress, and says
    /// so with [`Event::ConflictsLeft`]. Any other failure of git's is the one git's output
    /// explains, or [`Failure::RevertFailed`].
    fn prepare_revert(
        &self,
        runner: &GitRunner,
        repository: &Repository,
        commit: &str,
    ) -> Result<(), Failure> {
        let root = &repository.root;
        let operation = LongOperation::Revert {
            repository: repository.clone(),
            commit: commit.to_owned(),
        };
        let (invocation, stopped_on_conflict) = self.run_stopping_on_conflicts(
            runner,
            repository,
            operation,
            &revert::prepare_args(commit),
        )?;
        if invocation.success || stopped_on_conflict {
            return Ok(());
        }
        Err(failure_of(
            runner,
            root,
            &invocation,
            Failure::RevertFailed {
                folder: root.clone(),
            },
        ))
    }

    /// Runs `planned`, the merge of `branch` into the current branch of `repository`, a Repository
    /// of the Project at `project`, through `runner`, which takes the messages git prepared as they
    /// are, and returns whether git stopped on a conflict, which it says with
    /// [`Event::ConflictsLeft`]. git runs `post-merge` once the merge is made, so a merge cancelled
    /// while that hook runs is done, as [`Self::tell_of_unfinished_hook`] tells the user, and what
    /// git would have forgotten of it after the hook goes. Any other failure of git's is the one
    /// git's output explains, or [`Failure::MergeFailed`].
    ///
    /// A merge cancelled after git staged its result and before it recorded the merge, as while
    /// `pre-merge-commit` runs, is undone, as [`Self::undo_cancelled_merge`] says.
    fn run_merge(
        &self,
        runner: &GitRunner,
        project: &Path,
        repository: &Repository,
        branch: &RefLabel,
        planned: &merge::Planned,
    ) -> Result<bool, Failure> {
        let root = &repository.root;
        let operation = LongOperation::Merge {
            repository: repository.clone(),
            branch: branch.name.clone(),
        };
        let before = merge::Before::take(runner, repository)?;
        let (invocation, stopped_on_conflict) =
            self.run_stopping_on_conflicts(runner, repository, operation, &as_args(&planned.args))?;
        let cancelled = invocation.cancelled;
        let invocation = invocation.done_despite_hooks(HOOKS_AFTER_MERGE);
        if cancelled && invocation.success {
            merge::quit_made(runner, repository)?;
        }
        if invocation.cancelled {
            let incoming = merge::Incoming {
                commit: Some(planned.commit.clone()),
                fast_forward: merge::fast_forward(runner, repository)?,
            };
            if let Some(staged) =
                self.undo_cancelled_merge(runner, Some(project), repository, &before, &incoming)?
            {
                return Err(staged);
            }
        }
        self.tell_of_unfinished_hook(project, repository, &invocation);
        if !invocation.success && !stopped_on_conflict {
            // What blocks it cannot be told when the Repository cannot be read, which says why in
            // the operation log: the merge failure stays the one to tell.
            let otherwise = merge::blocked(runner, repository, planned)
                .ok()
                .flatten()
                .unwrap_or(Failure::MergeFailed {
                    folder: root.clone(),
                });
            return Err(failure_of(runner, root, &invocation, otherwise));
        }
        Ok(stopped_on_conflict)
    }

    /// Pulls `source` into the current branch of `repository` with `options`, through `runner`,
    /// which takes the messages git prepared as they are, and returns whether git stopped on a
    /// conflict, which it says with [`Event::ConflictsLeft`]. Any other failure of git's is
    /// [`Failure::PullFailed`], unless it is one of contacting the remote.
    fn pull_into(
        &self,
        runner: &GitRunner,
        project: Option<&Path>,
        repository: &Repository,
        source: &PullSource,
        options: PullOptions,
    ) -> Result<bool, Failure> {
        let root = &repository.root;
        // Only a pull that merges has a merge to undo when the user cancels it.
        let before = if options.rebase || options.squash || options.ff_only {
            None
        } else {
            Some(merge::Before::take(runner, repository)?)
        };
        let operation = LongOperation::Pull {
            repository: repository.clone(),
            remote: source.remote.clone(),
            branch: source.branch.clone(),
        };
        let args = pull::pull_args(source, options);
        // A merge or a rebase that stops on a conflict waits for the user to resolve it, and so
        // does a squash, with no operation to go on with.
        let (invocation, stopped_on_conflict) =
            self.run_stopping_on_conflicts(runner, repository, operation, &as_args(&args))?;
        if let (true, Some(before)) = (invocation.cancelled, &before) {
            let incoming = merge::Incoming {
                commit: None,
                fast_forward: merge::fast_forward_of_pull(runner, repository, options.no_ff)?,
            };
            if let Some(staged) =
                self.undo_cancelled_merge(runner, project, repository, before, &incoming)?
            {
                return Err(staged);
            }
        }
        if !invocation.success && !stopped_on_conflict {
            return Err(failure_of_contacting_remotes(
                runner,
                root,
                &invocation,
                std::slice::from_ref(&source.remote),
                Failure::PullFailed {
                    folder: root.clone(),
                },
            ));
        }
        Ok(stopped_on_conflict)
    }

    /// Defines the remote `name` of `repository` at `url`, as the push dialog offers when there is
    /// none, and fetches it at once, as a [`LongOperation`] that reports its progress and that the
    /// user can cancel. A remote that cannot be fetched is not kept, so the user can correct its
    /// URL and define it again. A name another remote has returns [`Failure::RemoteNameTaken`],
    /// one git does not take for a remote [`Failure::RemoteNameInvalid`], and an empty URL
    /// [`Failure::RemoteUrlEmpty`].
    pub fn add_remote(
        &self,
        repository: &Repository,
        name: &str,
        url: &str,
    ) -> Result<(), Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::AddRemote {
                remote: name.to_owned(),
                url: hide_url_passwords(url.trim()),
            },
        );
        let runner = self.runner(&repository.root)?;
        let root = &repository.root;
        let url = url.trim();
        let operation = LongOperation::FetchRemote {
            repository: repository.clone(),
            remote: name.to_owned(),
        };
        let _claim = self.operations.claim(repository, operation.clone())?;
        if sync::remotes(&runner, repository)?
            .iter()
            .any(|remote| remote == name)
        {
            return Err(Failure::RemoteNameTaken {
                name: name.to_owned(),
            });
        }
        // git takes a name for a remote when its remote branches would have valid names.
        let remote_branches = format!("refs/remotes/{name}/branch");
        if !push::is_reference_name(&runner, repository, &remote_branches)? {
            return Err(Failure::RemoteNameInvalid {
                name: name.to_owned(),
            });
        }
        if url.is_empty() {
            return Err(Failure::RemoteUrlEmpty);
        }
        let added = runner
            .run(root, &["remote", "add", "--", name, url])
            .map_err(git_failed_to_start)?;
        if !added.success {
            return Err(failure_of(
                &runner,
                root,
                &added,
                Failure::RemoteNotAdded {
                    folder: root.clone(),
                    name: name.to_owned(),
                },
            ));
        }
        let remotes = [name.to_owned()];
        let fetched = self.fetch(
            &runner,
            repository,
            operation,
            &["fetch", "--progress", "--end-of-options", name],
            &remotes,
        );
        if fetched.is_err() {
            // Once the failure is explained, which reads the remote's URL. When this fails, the
            // remote stays, and the operation log says why. git before 2.38 takes the name of
            // `remote remove` as it is, so `--` would be the name, and later git takes a name that
            // starts with `-` for an option unless `--` comes first.
            // Such a git says so with 129, which gikli answers with `--` and shows no error for.
            let option: &[i32] = if name.starts_with('-') { &[129] } else { &[] };
            let removed = runner.ask(root, &["remote", "remove", name], option);
            if name.starts_with('-') && !removed.is_ok_and(|removed| removed.success) {
                let _ = runner.run(root, &["remote", "remove", "--", name]);
            }
        }
        fetched
    }

    /// The local branches of `repository`, by name, each with how far it is from its upstream.
    pub fn local_branches(&self, repository: &Repository) -> Result<Vec<LocalBranch>, Failure> {
        sync::local_branches(&self.runner(&repository.root)?, repository)
    }

    /// What HEAD of `repository` is on, as the status area shows it at all times: the current
    /// branch with how far it is from its upstream, or the commit of a detached HEAD.
    pub fn current_branch(&self, repository: &Repository) -> Result<CurrentBranch, Failure> {
        sync::current_branch(&self.runner(&repository.root)?, repository)
    }

    /// The branches of `repository` as the branch selector lists them: what HEAD is on, then the
    /// local branches, the remote branches and the tags.
    pub fn branches(&self, repository: &Repository, search: &str) -> Result<Branches, Failure> {
        let settings = self.settings();
        branches::list(
            &self.runner(&repository.root)?,
            repository,
            &settings,
            search,
        )
    }

    /// `name`, as the user types it for a new branch, with each character git takes in no branch
    /// name replaced by `-`, so that it keeps its length. What else git rejects is left for
    /// [`Self::create_branch`] to reject.
    pub fn clean_branch_name(&self, name: &str) -> String {
        new_branch::clean_name(name)
    }

    /// The prefixes the name field of a new branch in `repository` suggests once the user has typed
    /// `typed`: the directories of its local and remote branches, such as `feature/`, that start
    /// with it, ignoring case, by name.
    pub fn new_branch_prefixes(
        &self,
        repository: &Repository,
        typed: &str,
    ) -> Result<Vec<String>, Failure> {
        new_branch::prefixes(&self.runner(&repository.root)?, repository, typed)
    }

    /// Creates the branch `name` of `repository`, a Repository of the Project at `project`, at the
    /// commit `base` names, and checks it out when `check_out` says so, as
    /// [`Self::check_out_branch`] does. Returns what HEAD is on after that.
    pub fn create_branch(
        &self,
        project: &Path,
        repository: &Repository,
        name: &str,
        base: &NewBranchBase,
        check_out: bool,
    ) -> Result<CurrentBranch, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::CreateBranch {
                name: name.to_owned(),
                base: base.shown_name(),
                check_out,
            },
        );
        let runner = self.runner(&repository.root)?;
        if check_out {
            let target = CheckoutTarget::NewBranch {
                name: name.to_owned(),
                base: base.clone(),
            };
            return self.check_out(&runner, project, repository, &target);
        }
        new_branch::check_name(&runner, repository, name)?;
        let start = new_branch::start_point(&runner, repository, base)?;
        new_branch::create(&runner, repository, name, &start)?;
        sync::current_branch(&runner, repository)
    }

    /// Renames the local branch `name` of `repository` to `new_name`, which takes it as a new
    /// branch's name would, and with `unset_upstream` leaves it following nothing. HEAD moves along
    /// when it is on the branch. Returns what HEAD is on after that.
    pub fn rename_branch(
        &self,
        repository: &Repository,
        name: &str,
        new_name: &str,
        unset_upstream: bool,
    ) -> Result<CurrentBranch, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::RenameBranch {
                name: name.to_owned(),
                new_name: new_name.to_owned(),
            },
        );
        let runner = self.runner(&repository.root)?;
        rename_branch::rename(&runner, repository, name, new_name, unset_upstream)?;
        sync::current_branch(&runner, repository)
    }

    /// Deletes the local branches `names` of `repository`, merged or not, as `git branch -D`, and
    /// raises a notification about the Project at `project` that tells of them. It offers to
    /// restore them, to show the commits that HEAD did not have, and to delete the remote
    /// branch each followed that the Repository knows of. When one of them does not exist, this
    /// returns [`Failure::RevisionNotFound`], and when HEAD is on one,
    /// [`Failure::CurrentBranchNotDeleted`], and none goes. When git cannot delete one, the ones
    /// before it are gone, the notification tells of those, and this returns why.
    pub fn delete_branches(
        &self,
        project: &Path,
        repository: &Repository,
        names: &[String],
    ) -> Result<(), Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::DeleteBranches {
                branches: names.to_vec(),
            },
        );
        let runner = self.runner(&repository.root)?;
        delete_branches::check_deletable(&runner, repository, names)?;
        let head = delete_branches::head_commit(&runner, repository)?;
        let mut deleted = Vec::new();
        let mut outcome = Ok(());
        for name in names {
            match delete_branches::delete(&runner, repository, name, head.as_deref()) {
                Ok(branch) => deleted.push(branch),
                Err(failure) => {
                    outcome = Err(failure);
                    break;
                }
            }
        }
        if !deleted.is_empty() {
            let mut actions = vec![NotificationAction::RestoreBranches];
            if deleted.iter().any(|branch| branch.unmerged) {
                actions.push(NotificationAction::ShowUnmergedCommits);
            }
            for upstream in deleted.iter().filter_map(|branch| branch.upstream.as_ref()) {
                let action = NotificationAction::DeleteRemoteBranch {
                    upstream: upstream.clone(),
                };
                // Several branches can follow the same remote branch, which goes once.
                if !actions.contains(&action)
                    && delete_branches::has_remote_branch(&runner, repository, upstream)?
                {
                    actions.push(action);
                }
            }
            self.notifications.raise(
                project,
                NotificationKind::BranchesDeleted {
                    repository: repository.clone(),
                    branches: deleted,
                    head,
                },
                actions,
            );
        }
        outcome
    }

    /// Checks out the local branch `name` of `repository`, a Repository of the Project at
    /// `project`, which HEAD then is on, and returns what HEAD is on after that. The checkout runs
    /// as a [`LongOperation`] that reports the hook it waits on and that the user can cancel. A
    /// branch that no longer exists returns [`Failure::RevisionNotFound`] with its name. Files that
    /// block it return [`Failure::CheckoutBlocked`], with nothing changed.
    ///
    /// git moves HEAD before it runs `post-checkout`, so a checkout the user cancels while that
    /// hook runs, or whose hook fails, is done: it returns as one that succeeded, and raises a
    /// notification about the Project that tells of the hook, [`NotificationKind::HookNotFinished`]
    /// or [`NotificationKind::HookFailed`].
    pub fn check_out_branch(
        &self,
        project: &Path,
        repository: &Repository,
        name: &str,
    ) -> Result<CurrentBranch, Failure> {
        let target = CheckoutTarget::Branch {
            name: name.to_owned(),
        };
        let _action = self
            .log
            .begin(Some(&repository.root), ActionKind::checking_out(&target));
        let runner = self.runner(&repository.root)?;
        self.check_out(&runner, project, repository, &target)
    }

    /// Checks out the tag `name` of `repository`, a Repository of the Project at `project`, which
    /// leaves a detached HEAD on the commit it points at, and returns what HEAD is on after that.
    /// The tag goes by its whole reference, so a branch with the same name does not get in the
    /// way. The checkout runs as in [`Self::check_out_branch`]. A tag that no longer exists returns
    /// [`Failure::RevisionNotFound`] with its name.
    pub fn check_out_tag(
        &self,
        project: &Path,
        repository: &Repository,
        name: &str,
    ) -> Result<CurrentBranch, Failure> {
        let target = CheckoutTarget::Tag {
            name: name.to_owned(),
        };
        let _action = self
            .log
            .begin(Some(&repository.root), ActionKind::checking_out(&target));
        let runner = self.runner(&repository.root)?;
        self.check_out(&runner, project, repository, &target)
    }

    /// Checks out the commit `revision` names in `repository`, a Repository of the Project at
    /// `project`, as the commit menu of the log does, which leaves a detached HEAD on it, and
    /// returns what HEAD is on after that. The checkout runs as in [`Self::check_out_branch`]. A
    /// revision that names no commit returns [`Failure::RevisionNotFound`].
    pub fn check_out_revision(
        &self,
        project: &Path,
        repository: &Repository,
        revision: &str,
    ) -> Result<CurrentBranch, Failure> {
        let target = CheckoutTarget::Revision {
            revision: revision.to_owned(),
        };
        let _action = self
            .log
            .begin(Some(&repository.root), ActionKind::checking_out(&target));
        let runner = self.runner(&repository.root)?;
        self.check_out(&runner, project, repository, &target)
    }

    /// Checks out the remote branch `name` of `repository`, a Repository of the Project at
    /// `project`, such as `origin/main`, as a local branch that follows it, and returns what HEAD is
    /// on after that. The local branch is the branch of the remote, as its fetch configuration
    /// maps it. The checkout runs as in [`Self::check_out_branch`]. A remote branch that no longer
    /// exists returns [`Failure::RevisionNotFound`] with its name.
    ///
    /// A local branch of that name moves to the remote branch when none of its commits would be
    /// lost. Otherwise, with no `local_commits` chosen, nothing changes and this returns
    /// [`Failure::LocalCommitsWouldBeLost`]. [`LocalCommits::Drop`] saves a Backup of the local
    /// branch first and raises a notification about the Project that offers to undo it.
    /// [`LocalCommits::Rebase`] rebases its commits onto the remote branch, which every local change
    /// blocks, as [`Failure::CheckoutBlocked`] tells. A rebase that stops on a conflict says so with
    /// [`Event::ConflictsLeft`] and is in progress. One cancelled in `post-rewrite`, its last hook,
    /// once HEAD is back on the branch, is done, with no rebase left in progress, and raises
    /// [`NotificationKind::HookNotFinished`]; a cancel before that leaves the rebase in progress.
    pub fn check_out_remote_branch(
        &self,
        project: &Path,
        repository: &Repository,
        name: &str,
        local_commits: Option<LocalCommits>,
    ) -> Result<CurrentBranch, Failure> {
        let target = CheckoutTarget::RemoteBranch {
            name: name.to_owned(),
            local_commits,
        };
        let _action = self
            .log
            .begin(Some(&repository.root), ActionKind::checking_out(&target));
        let runner = self.runner(&repository.root)?;
        self.check_out(&runner, project, repository, &target)
    }

    /// Checks out `target` of `repository`, a Repository of the Project at `project`, once the
    /// local changes that blocked it, as [`Failure::CheckoutBlocked`] told, have gone as `over`
    /// says, and returns what HEAD is on after that.
    ///
    /// Discarding goes only when the files the user confirmed are still the ones whose local
    /// changes block the checkout: otherwise nothing goes and this returns
    /// [`Failure::CheckoutBlocked`] with the files that block it now.
    ///
    /// Saving puts the local changes aside as Saved local changes, checks out, and restores them in
    /// their Changelists, as [`Self::save_local_changes`] and [`Self::restore_local_changes`] do,
    /// also when the checkout fails. A restore that conflicts keeps the saved changes and says so
    /// with [`Event::ConflictsLeft`], so conflict resolution opens. Files git does not track are
    /// not saved, so those that block the checkout still do.
    pub fn check_out_over_local_changes(
        &self,
        project: &Path,
        repository: &Repository,
        target: &CheckoutTarget,
        over: &OverLocalChanges,
    ) -> Result<CurrentBranch, Failure> {
        let _action = self
            .log
            .begin(Some(&repository.root), ActionKind::checking_out(target));
        let runner = self.runner(&repository.root)?;
        let _claim = self.claim_checkout(repository, target)?;
        let planned = checkout::plan(&runner, repository, target)?;
        match over {
            OverLocalChanges::Discard { files } => {
                let files = checkout::to_discard(&runner, repository, &planned, files)?;
                self.discard_local_changes(&runner, repository, &files)?;
                self.run_checkout(&runner, project, repository, planned)
            }
            OverLocalChanges::SaveAndRestore => {
                let rebases = matches!(planned.how, checkout::How::Rebase { .. });
                let saved = self.save_local_changes(repository)?;
                let checked_out = self.run_checkout(&runner, project, repository, planned);
                // A rebase that stopped holds files in conflict, which the changes cannot come
                // back onto: they wait in the stash list for the user to restore once it is over.
                let stopped = rebases
                    && in_progress::kind(&runner, repository)? == Some(OperationKind::Rebase);
                // Otherwise the changes come back whether the checkout went or not, onto whatever
                // HEAD is on by then. Changes that cannot come back are what the user needs to
                // hear of.
                if stopped {
                    // The reads follow git again from here on, as the rebase stopped (ADR-0012).
                    drop(saved);
                } else {
                    self.restore_saved(project, saved)?;
                }
                checked_out
            }
        }
    }

    /// Discards the uncommitted changes to `files` of `repository`, staged or not, the Rollback
    /// of files the user confirmed, as a [`LongOperation`], bringing them back to HEAD. A file HEAD
    /// does not hold goes.
    fn discard_local_changes(
        &self,
        runner: &GitRunner,
        repository: &Repository,
        files: &[PathBuf],
    ) -> Result<(), Failure> {
        if files.is_empty() {
            return Ok(());
        }
        let mut args: Vec<String> = [
            "--literal-pathspecs",
            "restore",
            "--source=HEAD",
            "--staged",
            "--worktree",
            "--",
        ]
        .map(str::to_owned)
        .into();
        args.extend(files.iter().map(|file| file.to_string_lossy().into_owned()));
        let operation = LongOperation::RollbackFiles {
            repository: repository.clone(),
        };
        let root = &repository.root;
        let invocation = self.run_operation(runner, operation, root, &as_args(&args))?;
        if !invocation.success {
            let failed = Failure::FilesNotRolledBack {
                folder: root.clone(),
            };
            return Err(failure_of(runner, root, &invocation, failed));
        }
        Ok(())
    }

    /// Checks out `target` of `repository`, a Repository of the Project at `project`, as
    /// [`checkout::plan`] plans it.
    fn check_out(
        &self,
        runner: &GitRunner,
        project: &Path,
        repository: &Repository,
        target: &CheckoutTarget,
    ) -> Result<CurrentBranch, Failure> {
        let _claim = self.claim_checkout(repository, target)?;
        let planned = checkout::plan(runner, repository, target)?;
        self.run_checkout(runner, project, repository, planned)
    }

    /// Claims `repository` for a checkout of `target`, with the steps around it.
    fn claim_checkout(
        &self,
        repository: &Repository,
        target: &CheckoutTarget,
    ) -> Result<Claim<'_>, Failure> {
        let operation = LongOperation::CheckOut {
            repository: repository.clone(),
            target: target.name().to_owned(),
        };
        self.operations.claim(repository, operation)
    }

    /// Runs `planned`, a checkout in `repository`, a Repository of the Project at `project`, as a
    /// [`LongOperation`], and returns what HEAD is on after it. When it fails, this returns the
    /// failure that git's output explains, then [`Failure::CheckoutBlocked`] when files block it,
    /// or the planned fallback when nothing does. git moves HEAD before `post-checkout` runs, so
    /// one cancelled while that hook runs, or whose hook fails, is done, as
    /// [`Self::tell_of_unfinished_hook`] tells the user. A checkout that drops local commits keeps
    /// their Backup, and tells of it with [`NotificationKind::HistoryRewritten`], once git moved
    /// the branch, even when it then fails.
    fn run_checkout(
        &self,
        runner: &GitRunner,
        project: &Path,
        repository: &Repository,
        planned: checkout::Planned,
    ) -> Result<CurrentBranch, Failure> {
        let backup = match &planned.how {
            checkout::How::Rebase { branch } => {
                let branch = branch.clone();
                return self.run_rebasing_checkout(runner, project, repository, &branch, planned);
            }
            checkout::How::SwitchDropping { branch, commit } => {
                Some(backups::save(runner, repository, Some(branch), commit)?)
            }
            checkout::How::Switch => None,
        };
        let operation = LongOperation::CheckOut {
            repository: repository.clone(),
            target: planned.label.clone(),
        };
        let root = &repository.root;
        let invocation = self
            .run_operation(runner, operation, root, &as_args(&planned.args))?
            .done_despite_hooks(HOOKS_AFTER_CHECKOUT);
        self.tell_of_unfinished_hook(project, repository, &invocation);
        // A run that failed may have failed after git moved the branch all the same: where the
        // branch is says whether the commits went.
        let backup = match backup {
            Some(backup)
                if !invocation.success && !backups::branch_left(runner, repository, &backup) =>
            {
                // Nothing was dropped, so there is nothing to undo.
                backups::forget(runner, repository, &backup);
                None
            }
            backup => backup,
        };
        if let Some(backup) = backup {
            let rewrite = Rewrite::DropLocalCommits;
            let raised = self.raise_history_rewritten(runner, project, repository, rewrite, backup);
            // The failure of a checkout that failed stays the one to tell.
            if invocation.success {
                raised?;
            }
        }
        if !invocation.success {
            // What blocks it cannot be told when the Repository cannot be read, which says why
            // in the operation log: the checkout failure stays the one to tell.
            let otherwise = checkout::blocked(runner, repository, &planned)
                .ok()
                .flatten()
                .unwrap_or(planned.fallback);
            return Err(failure_of(runner, root, &invocation, otherwise));
        }
        sync::current_branch(runner, repository)
    }

    /// Runs `planned`, a checkout in `repository`, a Repository of the Project at `project`, that
    /// rebases the local branch `branch` onto the remote branch it then follows, as a
    /// [`LongOperation`], and returns what HEAD is on after it. Files that block it return
    /// [`Failure::CheckoutBlocked`] before git runs, as git rebases nothing while a tracked file
    /// has uncommitted changes. A rebase that stops on a conflict says so with
    /// [`Event::ConflictsLeft`], so the conflicts dialog opens, and is in progress, with the branch
    /// following the remote branch already.
    ///
    /// git puts HEAD back on the branch before `post-rewrite`, the last hook of the rebase, and
    /// forgets the rebase only after it. So one cancelled while that hook runs, once the rebase is
    /// complete, as [`checkout::rebase_complete`] tells, is done, as
    /// [`Self::tell_of_unfinished_hook`] tells the user: gikli forgets the rebase, as git would
    /// have. A cancel before that, as in the `post-checkout` it starts with or the `post-commit` of
    /// a commit it picks, or with other branches left for git to move, leaves the rebase in
    /// progress.
    fn run_rebasing_checkout(
        &self,
        runner: &GitRunner,
        project: &Path,
        repository: &Repository,
        branch: &str,
        planned: checkout::Planned,
    ) -> Result<CurrentBranch, Failure> {
        if let Some(blocked) = checkout::blocked(runner, repository, &planned)? {
            return Err(blocked);
        }
        let runner = &runner.accepting_prepared_messages();
        let operation = LongOperation::CheckOut {
            repository: repository.clone(),
            target: planned.label.clone(),
        };
        let args = as_args(&planned.args);
        let (invocation, stopped_on_conflict) =
            self.run_stopping_on_conflicts(runner, repository, operation, &args)?;
        let complete =
            invocation.cancelled && checkout::rebase_complete(runner, repository, branch)?;
        let invocation = if complete {
            invocation.done_despite_hooks(HOOKS_AFTER_REBASE)
        } else {
            invocation
        };
        if complete && invocation.success {
            rebase::quit_complete(runner, repository, || Failure::CheckoutFailed {
                folder: repository.root.clone(),
            })?;
        }
        self.tell_of_unfinished_hook(project, repository, &invocation);
        if !invocation.success && !stopped_on_conflict {
            return Err(failure_of(
                runner,
                &repository.root,
                &invocation,
                planned.fallback,
            ));
        }
        checkout::follow(runner, repository, branch, &planned.revision)?;
        sync::current_branch(runner, repository)
    }

    /// The merge, rebase, revert or cherry-pick half done in `repository`, a Repository of the
    /// Project at `project`, whoever started it, as the status area and the branch selector show
    /// it. None when there is none. It is the one of the worktree the Repository is, not of
    /// another worktree of the same repository.
    ///
    /// What it offers depends on the files in conflict: while any is, resolving them is the next
    /// step and going on is not offered; once none is, going on is. The notification about files
    /// left in conflict goes once none is, however they were resolved.
    pub fn operation_in_progress(
        &self,
        project: &Path,
        repository: &Repository,
    ) -> Result<Option<OperationInProgress>, Failure> {
        self.read_operation_in_progress(project, repository, None)
    }

    /// Reads as [`Self::operation_in_progress`] does, for an action that holds `repository` with
    /// `claim`, or for the read alone, which claims it only to restore the local changes saved
    /// around a merge, and leaves them waiting for a later read while another action holds it.
    fn read_operation_in_progress(
        &self,
        project: &Path,
        repository: &Repository,
        claim: Option<&Claim<'_>>,
    ) -> Result<Option<OperationInProgress>, Failure> {
        let runner = self.runner(&repository.root)?;
        let in_conflict = conflicts::any(&runner, repository)?;
        if !in_conflict {
            self.settle_conflicts_unresolved(project, repository);
        }
        let operation = in_progress::kind(&runner, repository)?;
        if operation.is_none() {
            // The cherry-pick or revert they waited for is over without gikli going on with it.
            LeftWaiting::of(&runner, repository)?.give_up();
        }
        if operation.is_none() && !in_conflict {
            if claim.is_some() {
                self.restore_saved_for_merge(project, &runner, repository)?;
            } else {
                self.restore_saved_for_merge_if_free(project, &runner, repository)?;
            }
        }
        Ok(operation.map(|kind| OperationInProgress::read(&runner, repository, kind, in_conflict)))
    }

    /// Restores as [`Self::restore_saved_for_merge`] does, when some wait and no action holds
    /// `repository`.
    fn restore_saved_for_merge_if_free(
        &self,
        project: &Path,
        runner: &GitRunner,
        repository: &Repository,
    ) -> Result<(), Failure> {
        // Claimed only when there is something to restore, so that a read refuses no action.
        if !Self::saved_waits_for_merge(runner, repository)? {
            return Ok(());
        }
        let operation = LongOperation::ApplyStash {
            repository: repository.clone(),
        };
        let Some(_claim) = self.operations.claim_or_read_later(repository, operation) else {
            return Ok(());
        };
        // Read again, as another action may have started a merge before this one claimed.
        self.restore_saved_if_merge_over(project, runner, repository)
    }

    /// Restores as [`Self::restore_saved_for_merge`] does, when some wait and the merge is over,
    /// for an action that holds `repository`.
    fn restore_saved_if_merge_over(
        &self,
        project: &Path,
        runner: &GitRunner,
        repository: &Repository,
    ) -> Result<(), Failure> {
        if !Self::saved_waits_for_merge(runner, repository)?
            || in_progress::kind(runner, repository)?.is_some()
            || conflicts::any(runner, repository)?
        {
            return Ok(());
        }
        self.restore_saved_for_merge(project, runner, repository)
    }

    /// Whether local changes saved around a merge of `repository` wait to be restored.
    fn saved_waits_for_merge(runner: &GitRunner, repository: &Repository) -> Result<bool, Failure> {
        let git_dir = in_progress::git_dir(runner, repository)?;
        Ok(AwaitingMergeStore::in_git_dir(&git_dir).holds_any())
    }

    /// Restores the local changes saved around a merge of `repository`, a Repository of the Project
    /// at `project`, that stopped half done, as [`Self::merge_over_local_changes`] saved them, once
    /// the merge is over, if any wait. They come back once: whoever takes them restores them, and a
    /// stash the user dropped meanwhile brings nothing back. When they cannot come back, the
    /// failure says why and the stash stays in the stash list.
    fn restore_saved_for_merge(
        &self,
        project: &Path,
        runner: &GitRunner,
        repository: &Repository,
    ) -> Result<(), Failure> {
        let store = AwaitingMergeStore::in_git_dir(&in_progress::git_dir(runner, repository)?);
        let Some(saved) = store.take() else {
            return Ok(());
        };
        match self.restore_saved(project, saved) {
            Ok(_) | Err(Failure::StashNotFound { .. }) => Ok(()),
            Err(failure) => Err(failure),
        }
    }

    /// The files in conflict in `repository`, a Repository of the Project at `project`, ordered by
    /// path, as the conflicts dialog lists them. Each one tells what each side did to the file from
    /// the user's side: during a rebase, "yours" is what git calls `--theirs`.
    pub fn conflicts(
        &self,
        project: &Path,
        repository: &Repository,
    ) -> Result<Vec<ConflictedFile>, Failure> {
        let files = conflicts::read(&self.runner(&repository.root)?, repository)?;
        if files.is_empty() {
            self.settle_conflicts_unresolved(project, repository);
        }
        Ok(files)
    }

    /// Removes the notification about the files of `repository` left in conflict, as none is.
    fn settle_conflicts_unresolved(&self, project: &Path, repository: &Repository) {
        self.notifications
            .settle(project, &conflicts_unresolved(repository));
    }

    /// Closes the conflicts dialog on `repository`, a Repository of the Project at `project`. The
    /// files still in conflict stay so, as a group in the changes view, and a notification about
    /// the Project offers to resolve them, unless an operation is in progress: its banner says so,
    /// with Resolve as its next step. The notification is raised once while they stay in conflict,
    /// and goes once none is.
    pub fn close_conflicts(&self, project: &Path, repository: &Repository) -> Result<(), Failure> {
        let runner = self.runner(&repository.root)?;
        if !conflicts::any(&runner, repository)? {
            self.settle_conflicts_unresolved(project, repository);
            return Ok(());
        }
        // An operation in progress says so itself, with Resolve as its next step.
        if in_progress::kind(&runner, repository)?.is_none() {
            self.notifications.raise(
                project,
                conflicts_unresolved(repository),
                vec![NotificationAction::ResolveConflicts],
            );
        }
        Ok(())
    }

    /// Resolves the files at `paths`, relative to the root of `repository` and in conflict there,
    /// with the version of `side`, and returns the files still in conflict. A side that deleted
    /// the file deletes it. "Yours" stays the user's side during a rebase too, where git calls it
    /// `--theirs`. A path that is not in conflict returns [`Failure::FileNotInConflict`], and
    /// nothing is resolved.
    pub fn accept_side(
        &self,
        project: &Path,
        repository: &Repository,
        paths: &[String],
        side: ConflictSide,
    ) -> Result<Vec<ConflictedFile>, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::ResolveConflicts { files: paths.len() },
        );
        let runner = self.runner(&repository.root)?;
        let _claim = self.claim_resolving(repository)?;
        let commands = conflicts::taking_side(&runner, repository, paths, side)?;
        self.resolve_conflicts(&runner, repository, &commands)?;
        self.conflicts(project, repository)
    }

    /// Marks the files at `paths`, relative to the root of `repository` and in conflict there,
    /// resolved as the user edited them by hand, and returns the files still in conflict. A file
    /// the user deleted leaves git. A path that is not in conflict returns
    /// [`Failure::FileNotInConflict`], and nothing is marked.
    pub fn mark_resolved(
        &self,
        project: &Path,
        repository: &Repository,
        paths: &[String],
    ) -> Result<Vec<ConflictedFile>, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::ResolveConflicts { files: paths.len() },
        );
        let runner = self.runner(&repository.root)?;
        let _claim = self.claim_resolving(repository)?;
        let command = conflicts::marking_resolved(&runner, repository, paths)?;
        self.resolve_conflicts(&runner, repository, &[command])?;
        self.conflicts(project, repository)
    }

    /// Claims `repository` for resolving its conflicts.
    fn claim_resolving(&self, repository: &Repository) -> Result<Claim<'_>, Failure> {
        let operation = LongOperation::ResolveConflicts {
            repository: repository.clone(),
        };
        self.operations.claim(repository, operation)
    }

    /// Runs `commands`, the arguments after `git` that resolve conflicts in `repository`, in
    /// order, as a [`LongOperation`]: a filter can take as long as a hook.
    fn resolve_conflicts(
        &self,
        runner: &GitRunner,
        repository: &Repository,
        commands: &[Vec<String>],
    ) -> Result<(), Failure> {
        let root = &repository.root;
        for command in commands {
            let operation = LongOperation::ResolveConflicts {
                repository: repository.clone(),
            };
            let invocation = self.run_operation(runner, operation, root, &as_args(command))?;
            if !invocation.success {
                return Err(failure_of(
                    runner,
                    root,
                    &invocation,
                    Failure::FilesNotResolved {
                        folder: root.clone(),
                    },
                ));
            }
        }
        Ok(())
    }

    /// Takes `action` on the operation half done in `repository`, a Repository of the Project at
    /// `project`, and returns the operation in progress after that. A rebase, revert or
    /// cherry-pick that goes on and stops at a later commit, on a conflict or on one the
    /// resolution left empty, is still in progress. So is one that git leaves half done at a
    /// commit whose signing or hook failed, and this returns that failure, explained. A
    /// cherry-pick from gikli that is over once the user continued or skipped picks the commits
    /// left after it, as [`Self::cherry_pick`] tells, and a revert from gikli reverts the next
    /// one, as [`Self::revert_commits`] tells.
    /// git runs as a [`LongOperation`] that reports the hook it waits on and that the user can
    /// cancel, and takes the messages it prepared for the commits it makes as they are. One the
    /// user cancels once the operation is over, as while the `post-commit` of the commit that
    /// ended it runs, is done: it returns as one that succeeded, and tells nothing of the hook, as
    /// git's trace does not show it, unless git left something waiting for the user, as the lock
    /// of the index or local changes a merge or a rebase put aside. So is a cherry-pick of several
    /// commits cancelled while the `post-commit` of its last one runs, which git ends only after
    /// that hook, as [`Self::cherry_pick`] tells. The commits gikli left waiting after it are not
    /// picked or reverted then, and this returns [`Failure::OperationCancelled`]. A rebase that
    /// Continue or Skip cancelled once it is complete, as while `post-rewrite` runs, with HEAD
    /// back on the branch it takes, is done too, though git forgets it only after that hook: gikli
    /// forgets it, as git would have. With nothing half done this returns
    /// [`Failure::NoOperationInProgress`], with an action the operation does not offer
    /// [`Failure::OperationActionNotOffered`], and when going on while files still have conflicts
    /// [`Failure::ConflictsNotResolved`].
    pub fn take_operation_action(
        &self,
        project: &Path,
        repository: &Repository,
        action: OperationAction,
    ) -> Result<Option<OperationInProgress>, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::TakeOperationAction {
                operation: None,
                action,
            },
        );
        let claim = self.claim_operation_action(repository, action)?;
        self.run_operation_action_going_on(repository, action)?;
        self.read_operation_in_progress(project, repository, Some(&claim))
    }

    /// Claims `repository` for taking `action` on the operation half done in it, with the commits
    /// it goes on with. With nothing half done this returns [`Failure::NoOperationInProgress`].
    fn claim_operation_action(
        &self,
        repository: &Repository,
        action: OperationAction,
    ) -> Result<Claim<'_>, Failure> {
        self.operations.check_free(repository)?;
        let runner = self.runner(&repository.root)?;
        let kind = in_progress::kind(&runner, repository)?.ok_or(Failure::NoOperationInProgress)?;
        self.log.describe(|described| described.taking_on(kind));
        let operation = LongOperation::TakeOperationAction {
            repository: repository.clone(),
            operation: kind,
            action,
        };
        self.operations.claim(repository, operation)
    }

    /// Takes `action` on the operation half done in `repository`, as [`Self::run_operation_action`]
    /// does, and when it is a cherry-pick or a revert from gikli with commits left after it, goes
    /// on with them once it is over, unless the user aborted it: picks them, or reverts the next
    /// one, as [`Self::revert_next`] tells. While it is still half done, as when the action failed
    /// or git stopped again, they keep waiting, as [`Self::with_left_taken`] tells, which also
    /// gives up what another operation left. When the user cancelled the action once it was over,
    /// they do not start, and this returns [`Failure::OperationCancelled`].
    fn run_operation_action_going_on(
        &self,
        repository: &Repository,
        action: OperationAction,
    ) -> Result<(), Failure> {
        let runner = self.runner(&repository.root)?.accepting_prepared_messages();
        let (taken, sequence) = Self::with_left_taken(&runner, repository, |left| {
            self.run_operation_action(repository, action, left)
        })?;
        let cancelled_once_over = taken?;
        let Sequence { left, commits } = sequence;
        match left {
            _ if action == OperationAction::Abort => Ok(()),
            Some(_) if cancelled_once_over => {
                Err(Failure::OperationCancelled { left_behind: None })
            }
            Some(Left::ToPick(runs) | Left::AfterMadeCommit(runs)) => {
                self.pick(&runner, repository, runs, commits).map(|_| ())
            }
            Some(Left::ToRevert(waiting)) => {
                self.revert_next(&runner, repository, waiting, commits)
            }
            None => Ok(()),
        }
    }

    /// Takes `action` on the operation half done in `repository`, with `left` waiting after it, as
    /// [`Self::take_operation_action`] tells, and returns whether the user cancelled it once the
    /// operation was over, which leaves the action done. What waits after a cherry-pick tells
    /// whether git made the commit it is on before a cancel, as [`Left::AfterMadeCommit`] says,
    /// and this leaves it saying so after the action.
    fn run_operation_action(
        &self,
        repository: &Repository,
        action: OperationAction,
        left: &mut Option<Left>,
    ) -> Result<bool, Failure> {
        let runner = self.runner(&repository.root)?;
        let kind = in_progress::kind(&runner, repository)?.ok_or(Failure::NoOperationInProgress)?;
        if !kind.takes(action) {
            return Err(Failure::OperationActionNotOffered { action });
        }
        // Skipping leaves the conflicts of the commit out with it.
        let resolved_first = matches!(
            action,
            OperationAction::Continue | OperationAction::CommitMerge
        );
        if resolved_first && conflicts::any(&runner, repository)? {
            return Err(Failure::ConflictsNotResolved);
        }
        let runner = runner.accepting_prepared_messages();
        let made = matches!(left, Some(Left::AfterMadeCommit(_)));
        if made && action == OperationAction::Abort {
            cherry_pick::abort_made(&runner, repository)?;
            return Ok(false);
        }
        // git made the commit it is on, and has nothing to commit: going on skips it, which keeps
        // it, as it is made, and goes on with the commits after it, as git does once that commit's
        // `post-commit` ran.
        let action_taken = if made && action == OperationAction::Continue {
            OperationAction::Skip
        } else {
            action
        };
        if made && let Some(Left::AfterMadeCommit(runs)) = left.take() {
            *left = (!runs.is_empty()).then_some(Left::ToPick(runs));
        }
        let root = &repository.root;
        let head_before = in_progress::head(&runner, repository)?;
        let long = LongOperation::TakeOperationAction {
            repository: repository.clone(),
            operation: kind,
            action,
        };
        let args = in_progress::action_args(kind, action_taken);
        let invocation = self.run_operation(&runner, long, root, &args)?;
        if invocation.success {
            return Ok(false);
        }
        // Going on with a cherry-pick of several commits picks those after the one it stopped on as
        // it does when it starts, so a cancel once git made one leaves it as [`Self::pick`] tells.
        if invocation.cancelled
            && kind == OperationKind::CherryPick
            && action != OperationAction::Abort
            && cherry_pick::made_before_cancel(&runner, repository, &head_before)?
        {
            if end_cherry_pick_once_made(&runner, repository, left.is_some())? {
                return Ok(true);
            }
            let runs = match left.take() {
                Some(Left::ToPick(runs) | Left::AfterMadeCommit(runs)) => runs,
                _ => Vec::new(),
            };
            *left = Some(Left::AfterMadeCommit(runs));
        }
        // Going on with a rebase or skipping in it puts HEAD back on the branch the rebase takes
        // once it is complete, then runs `post-rewrite`, and forgets the rebase only after that
        // hook: one complete then is done, and gikli forgets it, as git would have. Nothing tells
        // of the hook, as for the other actions.
        if invocation.cancelled
            && kind == OperationKind::Rebase
            && action != OperationAction::Abort
            && rebase_complete_despite_cancel(&runner, repository)?
        {
            rebase::quit_complete(&runner, repository, || Failure::OperationActionFailed {
                folder: root.clone(),
                operation: kind,
                action,
            })?;
            return Ok(true);
        }
        // Going on makes the commit the operation stopped on in a git of its own, whose hooks
        // git's trace does not show, and that git ends the operation before `post-commit` runs:
        // an operation that is over says its work is done, also when the user cancelled it after
        // that. Nothing tells of the hook.
        if invocation.cancelled
            && in_progress::kind(&runner, repository)?.is_none()
            && left_nothing_waiting(&runner, repository)?
        {
            return Ok(true);
        }
        // git went on and stopped at a later commit, which the user resolves or skips next: on a
        // conflict, or after committing what it could, on one the resolution left empty. One whose
        // signing or hook failed is left half done in the same way, and its failure is explained.
        if action != OperationAction::Abort
            && !invocation.cancelled
            && in_progress::kind(&runner, repository)?.is_some()
        {
            if conflicts::any(&runner, repository)? {
                self.events.send(Event::ConflictsLeft {
                    repository: repository.clone(),
                });
                return Ok(false);
            }
            if !invocation.signing_or_hook_failed()
                && in_progress::head(&runner, repository)? != head_before
            {
                return Ok(false);
            }
        }
        Err(failure_of(
            &runner,
            root,
            &invocation,
            Failure::OperationActionFailed {
                folder: root.clone(),
                operation: kind,
                action,
            },
        ))
    }

    /// Lets go of what gikli holds to read the page after `cursor` quickly, once the log no longer
    /// needs it, as when the user closes it or it starts over. That page can still be read, only
    /// more slowly.
    pub fn end_log_read(&self, cursor: &LogCursor) {
        self.log_reads.end(cursor);
    }

    /// The details of the commit `revision` names in `repository`: its whole message, hash, author
    /// with email and dates. A revision that names no commit returns [`Failure::RevisionNotFound`].
    pub fn commit_details(
        &self,
        repository: &Repository,
        revision: &str,
    ) -> Result<CommitDetails, Failure> {
        details::read(&self.runner(&repository.root)?, repository, revision)
    }

    /// The full hash of the commit the user goes to in the log of `repository`, which `revision`
    /// names: a hash, whole or abbreviated, of 40 or 64 characters, a branch, a remote branch, a
    /// tag or any other revision git knows. When it names no commit, this returns
    /// [`Failure::RevisionNotFound`].
    pub fn go_to(&self, repository: &Repository, revision: &str) -> Result<String, Failure> {
        details::resolve(&self.runner(&repository.root)?, repository, revision)
    }

    /// The full hash of the latest commit of `branch` in `repository`, as the branches pane goes
    /// to it: the commit a local branch, a remote branch or a tag points at, even when a reference
    /// of another kind has the same name. A branch that no longer exists returns
    /// [`Failure::RevisionNotFound`] with its name.
    pub fn go_to_branch(
        &self,
        repository: &Repository,
        branch: &RefLabel,
    ) -> Result<String, Failure> {
        details::resolve_known_as(
            &self.runner(&repository.root)?,
            repository,
            &branch.full_name(),
            &branch.name,
        )
    }

    /// Whether the log of `repository` filtered by `filter` reaches the commit `hash`, which
    /// [`Self::go_to`] returned: whether its search, if any, matches the commit as the pages of the
    /// log would, and any of the branches the log is filtered by holds it, or, filtered by none, a
    /// branch, a tag or HEAD does. When it does not, the log does not show the commit, and going to it can say so
    /// without reading the pages of the log. A regular expression gikli cannot read returns
    /// [`Failure::SearchPatternInvalid`], as [`Self::read_filtered_log`] does, and the search is
    /// not kept in [`Self::log_search_history`].
    pub fn filtered_log_reaches(
        &self,
        repository: &Repository,
        filter: &LogFilter,
        hash: &str,
    ) -> Result<bool, Failure> {
        log::filtered_log_reaches(&self.runner(&repository.root)?, repository, filter, hash)
    }

    /// The Collapsed merges of `filter` that hide the commit `hash` from the log of `repository`
    /// filtered by it, newest first, so that going to the commit expands them and then shows it.
    /// The first one is shown, and holds the commit in its branch. The list is empty when the log
    /// shows the commit, does not reach it, or is a search, which ignores collapsed merges. It
    /// reads the history down to the commit, as the log reads its pages to show it.
    pub fn merges_hiding(
        &self,
        repository: &Repository,
        filter: &LogFilter,
        hash: &str,
    ) -> Result<Vec<String>, Failure> {
        log::merges_hiding(&self.runner(&repository.root)?, repository, filter, hash)
    }

    /// The local branches, remote branches and tags of `repository` that the user can go to when
    /// they have typed `text`: those whose name holds it, ignoring case. The names that start with
    /// it come first, then the others, each local branches first, then remote branches and tags,
    /// each kind by name.
    pub fn go_to_suggestions(
        &self,
        repository: &Repository,
        text: &str,
    ) -> Result<Vec<RefLabel>, Failure> {
        log::suggestions(&self.runner(&repository.root)?, repository, text)
    }

    /// The local and remote branches of `repository`, local ones first, each kind by name: those
    /// the user can filter the log by.
    pub fn log_branches(&self, repository: &Repository) -> Result<Vec<RefLabel>, Failure> {
        log::branches(&self.runner(&repository.root)?, repository)
    }

    /// The files the commit `revision` names in `repository` changed, against each of its parents,
    /// the first parent first, and against nothing for a commit with none. They are arranged as the
    /// user chose with [`Self::set_commit_changes_grouping`]. A revision that names no commit
    /// returns [`Failure::RevisionNotFound`].
    pub fn commit_changes(
        &self,
        repository: &Repository,
        revision: &str,
    ) -> Result<Vec<CommitChanges>, Failure> {
        let grouping = self.settings().commit_changes_grouping;
        details::changes(
            &self.runner(&repository.root)?,
            repository,
            revision,
            grouping,
        )
    }

    /// The history of the file at `path`, relative to the root of `repository`: the commits that
    /// changed it, newest first, followed through its renames, each with the path the file has in
    /// it. It reads the history of HEAD, or of `branches` when the user filters it by branch, and
    /// lists at most the row limit set with [`Self::set_file_history_row_limit`].
    pub fn file_history(
        &self,
        repository: &Repository,
        path: &str,
        branches: &[RefLabel],
    ) -> Result<FileHistory, Failure> {
        let limit = self.settings().file_history_row_limit;
        file_history::read(
            &self.runner(&repository.root)?,
            repository,
            path,
            branches,
            limit,
        )
    }

    /// Get a file version: brings the file at `path`, relative to the root of `repository`, back to
    /// what it was in the commit `revision` names, where it was at `revision_path`, which differs
    /// from `path` before a rename. Only that file changes, on disk alone: the index and every
    /// other file stay as they are. When the commit has no such file, the file is deleted. A
    /// revision that names no commit returns [`Failure::RevisionNotFound`].
    pub fn get_file_version(
        &self,
        repository: &Repository,
        revision: &str,
        revision_path: &str,
        path: &str,
    ) -> Result<(), Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::GetFileVersion {
                path: hide_url_passwords(path),
                revision: revision.to_owned(),
            },
        );
        file_history::get_version(
            &self.runner(&repository.root)?,
            repository,
            revision,
            revision_path,
            path,
        )
    }

    /// What the commit `revision` names in `repository` changed in the file at `path`, its path in
    /// that commit: the file in its first parent, at the path it had there, against the file in the
    /// commit, as the preview of a file history shows it. A revision that names no commit returns
    /// [`Failure::RevisionNotFound`].
    pub fn revision_file_diff(
        &self,
        repository: &Repository,
        revision: &str,
        path: &str,
    ) -> Result<RevisionFileDiff, Failure> {
        diff::read_revision(&self.runner(&repository.root)?, repository, revision, path)
    }

    /// Puts the uncommitted changes of `repository` aside in a stash, with the message, keeping
    /// the index and including the files git does not track as `options` say. Returns the stashes
    /// after that, the new one first.
    pub fn stash(
        &self,
        repository: &Repository,
        options: &StashOptions,
    ) -> Result<Stashes, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::Stash {
                message: hide_url_passwords(&options.message),
            },
        );
        let runner = self.runner(&repository.root)?;
        stash::push(&runner, repository, options)?;
        stash::list(&runner, repository)
    }

    /// The stashes of `repository`, newest first, with why it cannot stash, when it cannot.
    pub fn stashes(&self, repository: &Repository) -> Result<Stashes, Failure> {
        stash::list(&self.runner(&repository.root)?, repository)
    }

    /// Drops the stash whose commit is `hash` from `repository`, wherever it is in the list now,
    /// once the user confirmed it. Returns the stashes after that.
    pub fn drop_stash(&self, repository: &Repository, hash: &str) -> Result<Stashes, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::DropStash {
                stash: hash.to_owned(),
            },
        );
        let runner = self.runner(&repository.root)?;
        stash::drop(&runner, repository, hash)?;
        stash::list(&runner, repository)
    }

    /// Drops every stash of `repository`, once the user confirmed it, when they are still `seen`,
    /// the hashes of the stashes the user was shown, newest first. When they are not,
    /// [`Failure::StashesChanged`] says so and none goes. Returns the stashes after that.
    pub fn clear_stashes(
        &self,
        repository: &Repository,
        seen: &[String],
    ) -> Result<Stashes, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::ClearStashes {
                stashes: seen.len(),
            },
        );
        let runner = self.runner(&repository.root)?;
        stash::clear(&runner, repository, seen)?;
        stash::list(&runner, repository)
    }

    /// What the unstash dialog shows for the stash whose commit is `hash` in `repository`: the
    /// stash, whether tracked files have uncommitted changes, and the files the stash holds that
    /// git did not track and that are on disk already. It warns of them without blocking.
    pub fn unstash_plan(
        &self,
        repository: &Repository,
        hash: &str,
    ) -> Result<UnstashPlan, Failure> {
        stash::unstash_plan(&self.runner(&repository.root)?, repository, hash)
    }

    /// Applies the stash whose commit is `hash` to `repository`, a Repository of the Project at
    /// `project`, restoring what was staged when `options` say so, and drops it after when they
    /// say to pop it. Returns the stashes after that, and whether applying left files in conflict.
    /// A stash that left files in conflict says so with [`Event::ConflictsLeft`], so conflict
    /// resolution opens, and is kept even when popped. Uncommitted changes do not stop it: git
    /// fails, with [`Failure::StashNotApplied`], only on what it would overwrite. A stash that is
    /// gone returns [`Failure::StashNotFound`].
    pub fn apply_stash(
        &self,
        project: &Path,
        repository: &Repository,
        hash: &str,
        options: UnstashOptions,
    ) -> Result<Unstashed, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::ApplyStash {
                stash: hash.to_owned(),
                pop: options.pop,
            },
        );
        let runner = self.runner(&repository.root)?;
        let _claim = self.claim_applying_stash(repository)?;
        let mut args = vec!["stash", "apply", "--quiet"];
        if options.restore_index {
            args.splice(0..0, stash::RESTORING_THE_INDEX);
            args.push("--index");
        }
        args.push(hash);
        self.bring_back(&runner, project, repository, hash, &args, options.pop)
    }

    /// Creates the branch `name` of `repository`, a Repository of the Project at `project`, at the
    /// commit the stash whose commit is `hash` was made on, checks it out, applies the stash there
    /// with what it staged staged again, and drops it, as `git stash branch`. The name is taken as
    /// a new branch's name is. A stash that left files in conflict says so with
    /// [`Event::ConflictsLeft`], and is kept, as a pop that conflicts is.
    pub fn stash_branch(
        &self,
        project: &Path,
        repository: &Repository,
        hash: &str,
        name: &str,
    ) -> Result<Unstashed, Failure> {
        let _action = self.log.begin(
            Some(&repository.root),
            ActionKind::StashBranch {
                stash: hash.to_owned(),
                branch: name.to_owned(),
            },
        );
        let runner = self.runner(&repository.root)?;
        let _claim = self.claim_applying_stash(repository)?;
        new_branch::check_name(&runner, repository, name)?;
        // Given the stash's commit and not its place in the list, git drops nothing itself.
        let [option, setting] = stash::RESTORING_THE_INDEX;
        let args = [option, setting, "stash", "branch", name, hash];
        self.bring_back(&runner, project, repository, hash, &args, true)
    }

    /// Claims `repository` for applying a stash to it.
    fn claim_applying_stash(&self, repository: &Repository) -> Result<Claim<'_>, Failure> {
        let operation = LongOperation::ApplyStash {
            repository: repository.clone(),
        };
        self.operations.claim(repository, operation)
    }

    /// Brings the stash `hash` back into `repository` with `args`, the arguments after `git` that
    /// apply it, and drops it after when `drops` says so. A stash that left files in conflict is
    /// kept, and a notification about the Project at `project` offers to drop it, once the user
    /// confirms it. [`Self::start_bringing_back`] and [`Self::finish_bringing_back`] do it in two
    /// steps.
    fn bring_back(
        &self,
        runner: &GitRunner,
        project: &Path,
        repository: &Repository,
        hash: &str,
        args: &[&str],
        drops: bool,
    ) -> Result<Unstashed, Failure> {
        let applied = self.start_bringing_back(runner, repository, hash, args)?;
        self.finish_bringing_back(runner, project, repository, applied, drops)
    }

    /// Applies the stash `hash` to `repository` with `args`, the arguments after `git` that apply
    /// it. When git applied nothing, this fails with [`Failure::StashNotApplied`], and the stash
    /// stays as it was.
    fn start_bringing_back(
        &self,
        runner: &GitRunner,
        repository: &Repository,
        hash: &str,
        args: &[&str],
    ) -> Result<AppliedStash, Failure> {
        let stash = stash::available_stash(runner, repository, hash)?;
        let operation = LongOperation::ApplyStash {
            repository: repository.clone(),
        };
        let root = &repository.root;
        let (invocation, conflicts_left) =
            self.run_stopping_on_conflicts(runner, repository, operation, args)?;
        if !invocation.success && !conflicts_left {
            return Err(failure_of(
                runner,
                root,
                &invocation,
                Failure::StashNotApplied {
                    folder: root.clone(),
                },
            ));
        }
        Ok(AppliedStash {
            stash,
            conflicts_left,
        })
    }

    /// Goes on bringing back `applied`, a stash git applied to `repository`, and drops it when
    /// `drops` says so. A stash that left files in conflict is kept, and a notification about the
    /// Project at `project` offers to drop it, once the user confirms it. One dropped elsewhere
    /// since it applied is gone already.
    fn finish_bringing_back(
        &self,
        runner: &GitRunner,
        project: &Path,
        repository: &Repository,
        applied: AppliedStash,
        drops: bool,
    ) -> Result<Unstashed, Failure> {
        let AppliedStash {
            stash,
            conflicts_left,
        } = applied;
        if drops && conflicts_left {
            self.notifications.raise(
                project,
                NotificationKind::StashKept {
                    repository: repository.clone(),
                    stash,
                },
                vec![NotificationAction::DropStash],
            );
        } else if drops {
            stash::drop_if_there(runner, repository, &stash.hash)?;
        }
        Ok(Unstashed {
            stashes: stash::list(runner, repository)?,
            conflicts_left,
        })
    }

    /// Runs `operation`, git with `args` in `repository`, and returns how it ran and whether it
    /// stopped on a conflict, which it says with [`Event::ConflictsLeft`], so the conflicts dialog
    /// opens. Files already in conflict return [`Failure::ConflictsNotResolved`] before git runs,
    /// as git goes on with none of these over them, so a conflict after it is one it left.
    fn run_stopping_on_conflicts(
        &self,
        runner: &GitRunner,
        repository: &Repository,
        operation: LongOperation,
        args: &[&str],
    ) -> Result<(Invocation, bool), Failure> {
        if conflicts::any(runner, repository)? {
            return Err(Failure::ConflictsNotResolved);
        }
        let invocation = self.run_operation(runner, operation, &repository.root, args)?;
        let stopped_on_conflict =
            !invocation.success && !invocation.cancelled && conflicts::any(runner, repository)?;
        if stopped_on_conflict {
            self.events.send(Event::ConflictsLeft {
                repository: repository.clone(),
            });
        }
        Ok((invocation, stopped_on_conflict))
    }

    /// Puts the uncommitted changes to tracked files of `repository` aside in a stash, before an
    /// operation that needs a clean working tree, as Saved local changes. Files git does not track
    /// stay, as git's `--autostash` leaves them. When there is nothing to save, nothing is put
    /// aside, and restoring what this returns restores nothing.
    ///
    /// From the moment they go in the stash until [`Self::restore_local_changes`] puts them back in
    /// their Changelists, or what this returns is dropped, a read of the changes shows them where
    /// they were, and the Changelists do not follow it (ADR-0012).
    pub fn save_local_changes(
        &self,
        repository: &Repository,
    ) -> Result<SavedLocalChanges, Failure> {
        let runner = self.runner(&repository.root)?;
        let mut followed = None;
        let change_set = self.read_changes_with_choice(repository, |lists| {
            followed = Some(lists.clone());
            Ok(())
        })?;
        // Ends here when nothing is saved or saving fails.
        let hiding = self.hidden_changes.begin(&repository.root);
        let options = StashOptions {
            message: saved_local_changes::STASH_MESSAGE.to_owned(),
            keep_index: false,
            include_untracked: false,
        };
        let stash = match stash::push(&runner, repository, &options) {
            Ok(hash) => hash,
            Err(Failure::NothingToStash { .. }) => {
                return Ok(SavedLocalChanges {
                    repository: repository.clone(),
                    stash: None,
                    changelist_of_path: BTreeMap::new(),
                    hiding: None,
                });
            }
            Err(Failure::StashUnavailable { folder, reason }) => {
                return Err(Failure::LocalChangesNotSavable { folder, reason });
            }
            Err(failure) => return Err(failure),
        };
        Ok(SavedLocalChanges {
            repository: repository.clone(),
            stash: Some(stash),
            changelist_of_path: followed
                .map(|lists| lists.changelist_of_path(&change_set.changes))
                .unwrap_or_default(),
            hiding: Some(hiding),
        })
    }

    /// Restores `saved`, the local changes [`Self::save_local_changes`] put aside, in its
    /// Repository of the Project at `project`, and drops the stash that held them. Only that stash
    /// is restored, and nothing when nothing was saved. When restoring leaves files in conflict,
    /// it says so with [`Event::ConflictsLeft`], so conflict resolution opens, and the stash is
    /// kept, as a pop that conflicts keeps it.
    ///
    /// Until the changes are back in their Changelists, a read of the changes shows them where the
    /// last read before saving or restoring them saw them, and the Changelists do not follow it
    /// (ADR-0012). That holds also for changes kept to restore later, which hid nothing from the
    /// reads while they waited.
    pub fn restore_local_changes(
        &self,
        project: &Path,
        saved: SavedLocalChanges,
    ) -> Result<RestoredLocalChanges, Failure> {
        // Refused, the changes stay in the stash list.
        let _claim = match saved.stash {
            Some(_) => Some(self.claim_applying_stash(&saved.repository)?),
            None => None,
        };
        self.restore_saved(project, saved)
    }

    /// Restores `saved` as [`Self::restore_local_changes`] does, for an action that holds its
    /// Repository already.
    fn restore_saved(
        &self,
        project: &Path,
        mut saved: SavedLocalChanges,
    ) -> Result<RestoredLocalChanges, Failure> {
        let Some(hash) = &saved.stash else {
            return Ok(RestoredLocalChanges {
                conflicts_left: false,
            });
        };
        let repository = &saved.repository;
        let hiding = saved
            .hiding
            .take()
            .unwrap_or_else(|| self.hidden_changes.begin(&repository.root));
        let runner = self.runner(&repository.root)?;
        let args = ["stash", "apply", "--quiet", hash.as_str()];
        // When git fails and the check for files in conflict after it fails too, there is no
        // telling whether git applied anything, so nothing waits to go back, as when it refused:
        // the stash stays in the stash list.
        let applied = self.start_bringing_back(&runner, repository, hash, &args)?;
        // The stash is dropped next, so whatever fails from here on, the changes wait to go back to
        // their Changelists until a read follows git: this restore's own, or the first after it.
        self.hidden_changes
            .wait_to_put_back(&repository.root, &saved.changelist_of_path);
        let unstashed = self.finish_bringing_back(&runner, project, repository, applied, true)?;
        // The Changelists follow what git holds now first, so a file committed since leaves its
        // Changelist before the restored changes go back to theirs.
        self.read_changes_hidden_by(repository, Some(&hiding), |_| Ok(()))?;
        drop(hiding);
        Ok(RestoredLocalChanges {
            conflicts_left: unstashed.conflicts_left,
        })
    }

    /// The files the stash whose commit is `hash` holds in `repository`, by path: each change to a
    /// tracked file against the commit it was made on, and the files git did not track when the
    /// stash includes them, as [`ChangeStatus::Untracked`]. They are arranged as the log arranges
    /// the files of a commit, set with [`Self::set_commit_changes_grouping`].
    pub fn stash_files(&self, repository: &Repository, hash: &str) -> Result<ChangeGroup, Failure> {
        let runner = self.runner(&repository.root)?;
        let files =
            stash::StashCommits::of(&runner, repository, hash)?.files(&runner, repository)?;
        Ok(ChangeGroup::new(
            files,
            self.settings().commit_changes_grouping,
        ))
    }

    /// The diff of the file at `path` in the stash whose commit is `hash` in `repository`: against
    /// the file on disk, or against the file in the commit the stash was made on, as the user chose
    /// with [`Self::set_stash_diff_against`]. Neither side can be edited.
    pub fn stash_file_diff(
        &self,
        repository: &Repository,
        hash: &str,
        path: &str,
    ) -> Result<StashFileDiff, Failure> {
        let against = self.settings().stash_diff_against;
        stash::file_diff(
            &self.runner(&repository.root)?,
            repository,
            hash,
            path,
            against,
        )
    }

    /// Starts watching `repository` for changes made outside gikli: after each burst of changes
    /// to its working tree, its git directory, or the common git directory that holds its refs,
    /// gikli sends [`Event::FilesChanged`]. Watching it again changes nothing.
    pub fn watch_changes(&self, repository: &Repository) -> Result<(), Failure> {
        if lock(&self.watchers).contains_key(&repository.root) {
            return Ok(());
        }
        let runner = self.runner(&repository.root)?;
        let canonical = |path: PathBuf| canonicalize(&path).unwrap_or(path);
        let git_dir = runner
            .git_dir(&repository.root)
            .map_err(git_failed_to_start)?
            .map(canonical);
        let common_git_dir = runner
            .common_git_dir(&repository.root)
            .map_err(git_failed_to_start)?
            .map(canonical);
        let watcher = ChangesWatcher::start(
            repository.clone(),
            git_dir,
            common_git_dir,
            self.events.clone(),
        )
        .map_err(|error| Failure::ChangesNotWatched {
            folder: repository.root.clone(),
            message: error.to_string(),
        })?;
        // Two calls at once may both start a watcher; the first one kept wins.
        lock(&self.watchers)
            .entry(repository.root.clone())
            .or_insert(watcher);
        Ok(())
    }

    /// Stops watching `repository` for changes made outside gikli, when gikli watches it.
    pub fn unwatch_changes(&self, repository: &Repository) {
        lock(&self.watchers).remove(&repository.root);
    }

    /// What the git that runs in `repository` can do beyond the minimum gikli needs. A feature
    /// whose capability is unavailable is shown disabled, with the version it needs.
    pub fn capabilities(&self, repository: &Repository) -> Result<Vec<CapabilityState>, Failure> {
        let (_, version) = self.git_for(&repository.root)?;
        Ok(capability::of(version))
    }

    /// The runner for an operation in the Repository at `folder`, available only with a usable git.
    /// What git asks there names that Repository: a folder that is not one yet, as one opened as a
    /// Project or one `git init` is about to make one, is named as if it were, though git asks
    /// nothing there.
    fn runner(&self, folder: &Path) -> Result<GitRunner, Failure> {
        let repository = Repository {
            root: folder.to_path_buf(),
        };
        self.runner_for(folder, PromptSource::Repository { repository })
    }

    /// The runner for an operation in `folder`, available only with a usable git, whose prompts
    /// come from `source`.
    fn runner_for(&self, folder: &Path, source: PromptSource) -> Result<GitRunner, Failure> {
        let (program, _) = self.git_for(folder)?;
        let mut host = self.host.clone();
        if let Some(prompts) = &self.prompts {
            prompts.expose_to(&mut host, source);
        }
        let runner = GitRunner::new(program, host, self.log.clone());
        Ok(if lock(&self.settings).use_credential_helper {
            runner
        } else {
            runner.without_credential_helpers()
        })
    }

    /// The git that runs in `folder`, with its version: the git of the WSL distribution for a
    /// folder under `\\wsl$`, and the git gikli found otherwise.
    fn git_for(&self, folder: &Path) -> Result<(GitProgram, GitVersion), Failure> {
        Ok(match WslShare::of(folder) {
            Some((share, _)) => {
                let (wsl, _, version) = usable(self.check_wsl_git(&share))?;
                let program = GitProgram::Wsl {
                    wsl,
                    share: Some(share),
                };
                (program, version)
            }
            None => {
                let (executable, source, version) = usable(self.check_git())?;
                (GitProgram::found(executable, source), version)
            }
        })
    }

    /// Looks for the git inside the WSL distribution of `share`.
    fn check_wsl_git(&self, share: &WslShare) -> GitCheck {
        lock(&self.wsl_git)
            .entry(share.clone())
            // As in [`Self::check_git`], no action's business.
            .or_insert_with(|| outside_any_action(|| git::check_wsl(share, &self.host, &self.log)))
            .clone()
    }
}

/// Whether the merge of a pull into the branch `branch` of `repository` was made, though the user
/// cancelled the pull: the pull makes it in a git of its own, whose hooks git's trace does not
/// show, so where HEAD is tells instead. git moves HEAD from `head_before` once the merge is made,
/// and only `post-merge` and what git does after it are left then, unless the merge left something
/// waiting for the user, as [`left_nothing_waiting`] tells. A pull that `rebases` merges only to
/// fast-forward a branch with no commits of its own, and otherwise moves HEAD off the branch as
/// its rebase starts: its merge is made only once git keeps no rebase, with HEAD on the branch.
/// [`rebase_complete_despite_cancel`] tells of its rebase.
fn merge_made_despite_cancel(
    runner: &GitRunner,
    repository: &Repository,
    rebases: bool,
    branch: &str,
    head_before: &Option<String>,
) -> Result<bool, Failure> {
    if rebases
        && (in_progress::is_rebasing(&in_progress::git_dir(runner, repository)?)
            || sync::head_branch(runner, repository)?.as_deref() != Some(branch))
    {
        return Ok(false);
    }
    Ok(in_progress::head(runner, repository)? != *head_before
        && left_nothing_waiting(runner, repository)?)
}

/// Whether the rebase that a pull, Continue or Skip ran in `repository` is complete, though the
/// user cancelled it: they run `git rebase` in a git of their own, whose hooks git's trace does not
/// show, so the rebase git keeps tells instead, as [`rebase::kept_once_complete`] does. Only
/// `post-rewrite` and what git does after it are left then, unless the rebase left something
/// waiting for the user, as [`left_nothing_waiting`] tells.
fn rebase_complete_despite_cancel(
    runner: &GitRunner,
    repository: &Repository,
) -> Result<bool, Failure> {
    Ok(
        rebase::kept_once_complete(runner, repository)?
            && left_nothing_waiting(runner, repository)?,
    )
}

/// Ends the cherry-pick in progress in `repository` when git made its last commit before the user
/// cancelled it, as [`cherry_pick::made_before_cancel`] tells, and nothing `more_waits` after it,
/// as the runs gikli has left to pick, and returns whether it did. git forgets that commit only
/// after its `post-commit`, and its sequencer once nothing is left to pick: gikli quits it for git.
/// A cancel that left something waiting for the user, as [`left_nothing_waiting`] tells, does not
/// end it.
fn end_cherry_pick_once_made(
    runner: &GitRunner,
    repository: &Repository,
    more_waits: bool,
) -> Result<bool, Failure> {
    if more_waits
        || !cherry_pick::made_the_last(runner, repository)?
        || !left_nothing_waiting(runner, repository)?
    {
        return Ok(false);
    }
    cherry_pick::quit(runner, repository)?;
    Ok(true)
}

/// Whether a run cancelled in `repository` once its work was done left nothing waiting for the
/// user: no lock of the index, and no local changes a merge or a rebase put aside, which git
/// brings back only once its hooks ran, as [`merge::autostash_waiting`] and
/// [`in_progress::rebase_autostash_waiting`] tell.
fn left_nothing_waiting(runner: &GitRunner, repository: &Repository) -> Result<bool, Failure> {
    Ok(
        explainer::left_behind_by_cancelled_run(runner, &repository.root).is_none()
            && !merge::autostash_waiting(runner, repository)?
            && !in_progress::rebase_autostash_waiting(&in_progress::git_dir(runner, repository)?),
    )
}

/// The hooks git runs on a clone once it has checked out the files, when all that is left of the
/// clone is running them.
const HOOKS_AFTER_CLONE: &[&str] = &["post-index-change", "post-checkout"];

/// The hook `git switch` and `git checkout` run once they moved HEAD, the last of their work. The
/// index changes before HEAD moves, so `post-index-change` is not one, unlike on a clone.
const HOOKS_AFTER_CHECKOUT: &[&str] = &["post-checkout"];

/// The hooks `git commit` runs once it made the commit and ended the operation it concluded, if
/// any: `post-rewrite` only after an amend, after `post-commit`.
const HOOKS_AFTER_COMMIT: &[&str] = &["post-commit", "post-rewrite"];

/// The hook `git merge` runs once it made the merge, by a commit or a fast-forward. It forgets the
/// merge it was making only after that hook.
const HOOKS_AFTER_MERGE: &[&str] = &["post-merge"];

/// The hook `git rebase` runs once it moved the branch onto the commits it made and put HEAD back
/// on it, the last of its work, and only when it rewrote commits. It forgets the rebase only after
/// that hook. `post-commit` runs after each commit it makes, between two steps of its work, so it
/// is not one.
const HOOKS_AFTER_REBASE: &[&str] = &["post-rewrite"];

/// A stash git applied, cleanly or leaving files in conflict, which bringing it back goes on with.
struct AppliedStash {
    /// The stash, as the stash list showed it before git applied it.
    stash: Stash,
    /// Whether applying it left files in conflict.
    conflicts_left: bool,
}

/// Where a clone goes, and what it has to do there.
struct CloneTarget {
    folder: PathBuf,
    /// What the folder held before the clone started.
    found: FoundFolder,
    /// Whether the clone also clones submodules.
    with_submodules: bool,
}

impl CloneTarget {
    /// Whether the folder held something git refuses to clone into.
    fn was_in_use(&self) -> bool {
        matches!(self.found, FoundFolder::Contents)
    }

    /// Whether the files of the clone name submodules that git goes on to clone.
    fn has_submodules_to_clone(&self) -> bool {
        self.with_submodules && self.folder.join(".gitmodules").is_file()
    }
}

/// What the target of a clone held before the clone started.
#[derive(Clone, Copy)]
enum FoundFolder {
    /// There was no folder.
    Nothing,
    /// There was a folder with nothing in it.
    Empty,
    /// There was something gikli must leave alone: a folder with something in it, which git refuses
    /// to clone into, or anything it cannot tell is empty.
    Contents,
}

impl FoundFolder {
    fn at(target: &Path) -> Self {
        match std::fs::read_dir(target).map(|mut entries| entries.next().is_none()) {
            Ok(true) => Self::Empty,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Self::Nothing,
            Ok(false) | Err(_) => Self::Contents,
        }
    }

    /// Leaves `target`, where a cancelled clone worked, as it was before. The processes of the clone
    /// have just ended, and on Windows what they held open can take a moment to close, or to be
    /// let go by whatever scans new files.
    fn restore(self, target: &Path) -> std::io::Result<()> {
        const ATTEMPTS: u32 = 20;
        for _ in 1..ATTEMPTS {
            if self.remove_what_the_clone_created(target).is_ok() {
                return Ok(());
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        self.remove_what_the_clone_created(target)
    }

    fn remove_what_the_clone_created(self, target: &Path) -> std::io::Result<()> {
        match self {
            Self::Contents => Ok(()),
            Self::Nothing if !target.exists() => Ok(()),
            Self::Nothing => std::fs::remove_dir_all(target),
            Self::Empty => {
                for entry in std::fs::read_dir(target)? {
                    let entry = entry?;
                    if entry.file_type()?.is_dir() {
                        std::fs::remove_dir_all(entry.path())?;
                    } else {
                        std::fs::remove_file(entry.path())?;
                    }
                }
                Ok(())
            }
        }
    }
}

/// The folder of a Project, with what git says about it.
struct ProjectFolder {
    /// The runner for operations in the folder.
    runner: GitRunner,
    /// The folder, in its absolute form.
    folder: PathBuf,
    /// The root of the Repository the folder is in, or the run of git that could not give one.
    toplevel: Result<PathBuf, Invocation>,
}

impl ProjectFolder {
    /// The Project in this folder, whose remembered Repositories are `remembered`.
    fn project(&self, remembered: &RememberedProject) -> Result<Project, Failure> {
        let mut repositories = Vec::new();
        let mut invalid_repositories = Vec::new();
        for root in &remembered.repositories {
            let repository = Repository { root: root.clone() };
            if is_repository_root(&self.runner, root)? {
                repositories.push(repository);
            } else {
                invalid_repositories.push(repository);
            }
        }
        let mut found: Vec<PathBuf> = self.toplevel.iter().cloned().collect();
        for candidate in project::nested_candidates(&self.folder) {
            if is_repository_root(&self.runner, &candidate)? {
                found.push(candidate);
            }
        }
        found.sort();
        found.dedup();
        let (ignored, unregistered): (Vec<_>, Vec<_>) = found
            .into_iter()
            .filter(|root| !remembered.repositories.contains(root))
            .map(|root| Repository { root })
            .partition(|repository| remembered.ignored.contains(&repository.root));
        Ok(Project {
            folder: self.folder.clone(),
            repositories,
            invalid_repositories,
            unregistered_repositories: unregistered,
            ignored_repositories: ignored,
        })
    }

    /// The root of `repository` in its absolute form, when it is the root of a repository.
    fn repository_root(&self, repository: &Repository) -> Result<PathBuf, Failure> {
        let root = canonicalize(&repository.root).unwrap_or_else(|_| repository.root.clone());
        if !is_repository_root(&self.runner, &root)? {
            return Err(Failure::NotARepositoryRoot { folder: root });
        }
        Ok(root)
    }

    /// Whether the repository at `root` belongs in this Project: it is at or inside the folder,
    /// or it is the Repository the folder is in.
    fn holds(&self, root: &Path) -> bool {
        root.starts_with(&self.folder)
            || self
                .toplevel
                .as_ref()
                .is_ok_and(|toplevel| toplevel == root)
    }

    /// Fails when this folder cannot open as a Project, whatever it holds: when the failure explainer
    /// knows why git could not look at it, as a Repository git refuses is not a broken one and the
    /// user can do something about it, and in a git directory that knows its working tree, where git
    /// gives a root that does not hold the folder.
    fn ensure_can_open(&self) -> Result<(), Failure> {
        match &self.toplevel {
            Err(failed) => match explainer::explain(&self.runner, &self.folder, failed) {
                Some(explanation) => Err(Failure::Explained { explanation }),
                None => Ok(()),
            },
            Ok(root) if !self.folder.starts_with(root) && self.is_outside_work_tree()? => {
                Err(Failure::NotAWorkingTree {
                    folder: self.folder.clone(),
                })
            }
            Ok(_) => Ok(()),
        }
    }

    /// Why this folder, which shows no Repository at all, cannot open as a Project.
    fn nothing_to_open(&self) -> Failure {
        let folder = self.folder.clone();
        if self
            .toplevel
            .as_ref()
            .is_err_and(explainer::found_no_repository)
        {
            return Failure::NotInRepository { folder };
        }
        if self
            .toplevel
            .as_ref()
            .is_err_and(explainer::refused_bare_repository)
        {
            return Failure::NotAWorkingTree { folder };
        }
        match self.is_outside_work_tree() {
            Ok(true) => Failure::NotAWorkingTree { folder },
            Ok(false) => Failure::ProjectNotOpened { folder },
            Err(failure) => failure,
        }
    }

    fn is_outside_work_tree(&self) -> Result<bool, Failure> {
        self.runner
            .is_outside_work_tree(&self.folder)
            .map_err(git_failed_to_start)
    }
}

impl Project {
    /// Whether the Project shows no Repository at all.
    fn holds_nothing(&self) -> bool {
        self.repositories.is_empty()
            && self.invalid_repositories.is_empty()
            && self.unregistered_repositories.is_empty()
            && self.ignored_repositories.is_empty()
    }
}

/// Whether `folder` is the root of a repository, as git reports it.
fn is_repository_root(runner: &GitRunner, folder: &Path) -> Result<bool, Failure> {
    if !folder.is_dir() {
        return Ok(false);
    }
    let toplevel = runner.toplevel(folder).map_err(git_failed_to_start)?;
    Ok(toplevel.is_ok_and(|root| canonicalize(&root).unwrap_or(root) == folder))
}

/// The folder a clone into `folder` goes into, as its long operation names it: `folder` in its
/// absolute form, with `.` and `..` resolved, whether or not it exists yet.
///
/// A `..` takes away the name before it, as Windows resolves it, on every platform:
/// `std::path::absolute` keeps it on Unix, where the folder would then have two names.
pub fn clone_destination(folder: &Path) -> std::io::Result<PathBuf> {
    let mut destination = PathBuf::new();
    for component in std::path::absolute(folder)?.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                destination.pop();
            }
            other => destination.push(other),
        }
    }
    Ok(destination)
}

/// The absolute form of `folder`, which must exist.
fn absolute_folder(folder: &Path) -> Result<PathBuf, Failure> {
    canonicalize(folder).map_err(|_| Failure::FolderNotFound {
        folder: folder.to_path_buf(),
    })
}

/// The executable, source and version of a git gikli can run operations with.
fn usable(check: GitCheck) -> Result<(PathBuf, GitSource, GitVersion), Failure> {
    match check {
        GitCheck::Ready {
            executable,
            source,
            version,
        } => Ok((executable, source, version)),
        GitCheck::TooOld {
            version, minimum, ..
        } => Err(Failure::GitTooOld { version, minimum }),
        GitCheck::Unrecognized { .. } => Err(Failure::GitUnrecognized),
        GitCheck::Missing { .. } | GitCheck::NotFound { .. } => Err(Failure::GitNotFound),
    }
}

/// The milliseconds since the Unix epoch, by the system's clock.
fn now_in_milliseconds() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |since| {
            u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
        })
}

/// The absolute form of `path`, with links resolved. A folder under `\\wsl$` keeps that form
/// instead of becoming `\\?\UNC\wsl$`.
fn canonicalize(path: &Path) -> std::io::Result<PathBuf> {
    let canonical = dunce::canonicalize(path)?;
    Ok(match WslShare::of(&canonical) {
        Some((share, linux_path)) => share.windows_path(&linux_path),
        None => canonical,
    })
}

/// Locks `mutex`, even when a thread panicked while holding it, so one failed command does not
/// stop every later one.
pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// What git reports about the working tree of `repository` now, with the ignored files when
/// `show_ignored` is set.
fn read_status(
    runner: &GitRunner,
    repository: &Repository,
    show_ignored: bool,
) -> Result<status::Status, Failure> {
    let invocation = runner
        .run(&repository.root, &status::status_args(show_ignored))
        .map_err(git_failed_to_start)?;
    if !invocation.success {
        return Err(failure_of(
            runner,
            &repository.root,
            &invocation,
            Failure::ChangesUnreadable {
                folder: repository.root.clone(),
            },
        ));
    }
    Ok(status::Status::parse(&invocation.stdout))
}

/// The failure of `invocation`, which failed in `folder`: the user's cancelling it, when they did,
/// or else what the failure explainer says about it, or `otherwise` when it does not know this
/// failure.
fn failure_of(
    runner: &GitRunner,
    folder: &Path,
    invocation: &Invocation,
    otherwise: Failure,
) -> Failure {
    failure_of_contacting(
        runner,
        folder,
        invocation,
        &explainer::Contacted::Nothing,
        otherwise,
    )
}

/// The failure of `invocation`, which failed in `folder` and reached out to what `contacted` names,
/// as [`failure_of`] tells it.
fn failure_of_contacting(
    runner: &GitRunner,
    folder: &Path,
    invocation: &Invocation,
    contacted: &explainer::Contacted,
    otherwise: Failure,
) -> Failure {
    if invocation.cancelled {
        return Failure::OperationCancelled {
            left_behind: explainer::left_behind_by_cancelled_run(runner, folder),
        };
    }
    match explainer::explain_contacting(runner, folder, invocation, contacted) {
        Some(explanation) => Failure::Explained { explanation },
        None => otherwise,
    }
}

/// The failure of `invocation`, which failed in `folder` and reached out to `remotes`, as
/// [`failure_of`] tells it.
fn failure_of_contacting_remotes(
    runner: &GitRunner,
    folder: &Path,
    invocation: &Invocation,
    remotes: &[String],
    otherwise: Failure,
) -> Failure {
    let contacted = explainer::Contacted::Remotes(remotes);
    failure_of_contacting(runner, folder, invocation, &contacted, otherwise)
}

/// What the notification about the files of `repository` left in conflict says.
fn conflicts_unresolved(repository: &Repository) -> NotificationKind {
    NotificationKind::ConflictsUnresolved {
        repository: repository.clone(),
    }
}

/// Commits the selection `input` was written for through the index, with `git` running each
/// command: takes out what is staged at the paths it touches, adds the selected paths as they are
/// in the working tree, and commits. Returns the run of git that failed, if one did, or else the
/// commit's, which is done once git made the commit, as [`HOOKS_AFTER_COMMIT`] tells.
fn commit_through_index(
    input: &commit::CommitInput,
    kind: commit::CommitKind,
    git: impl Fn(&[String]) -> std::io::Result<Invocation>,
) -> std::io::Result<Invocation> {
    let prepare = [input.take_out_command(), input.add_command()];
    for command in prepare.into_iter().flatten() {
        let prepared = git(&command)?;
        if !prepared.success {
            return Ok(prepared);
        }
    }
    let committed = git(&input.commit_command(kind))?;
    Ok(committed.done_despite_hooks(HOOKS_AFTER_COMMIT))
}

/// `command`, a list of arguments gikli built, as the runner takes it.
fn as_args(command: &[String]) -> Vec<&str> {
    command.iter().map(String::as_str).collect()
}

fn git_failed_to_start(error: std::io::Error) -> Failure {
    Failure::GitFailedToStart {
        message: error.to_string(),
    }
}
