//! Long operations: git commands that take long enough for the user to want to see them advance,
//! such as a clone. Each one is announced when it starts and when it finishes, with the progress
//! git reports and the hook it waits on in between. The user can cancel one. gikli never does: it
//! cannot tell a hook waiting on the console from a slow one. Nothing else in the core waits for
//! them.
//!
//! A Repository runs one at a time (ADR-0013): an action claims the Repository before its first
//! step, holds it until it ends, and meanwhile any other that would start one there is refused.

use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::Serialize;

use crate::events::{Event, EventBus};
use crate::lock;
use crate::process_tree::Cancellation;
use crate::{Failure, OperationAction, OperationKind, Repository};

/// A long operation, as the views show it while it runs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LongOperation {
    /// Cloning the repository at `url`, its password hidden, into `folder`.
    Clone { url: String, folder: PathBuf },
    /// Adding files to the git index of `repository`, where a filter can take as long as a hook.
    AddFiles { repository: Repository },
    /// Taking files out of the git index of `repository`, where a hook can take as long as it likes.
    UnstageFiles { repository: Repository },
    /// Rolling back files of `repository`, where a filter can take as long as a hook.
    RollbackFiles { repository: Repository },
    /// Committing files of `repository`, where a hook can take as long as it likes.
    CommitFiles { repository: Repository },
    /// Fetching every remote of `repository`, pruning the remote branches gone from them.
    FetchAll { repository: Repository },
    /// Fetching `branch` of `repository` alone, as the user named it, from `remote`.
    FetchBranch {
        repository: Repository,
        remote: String,
        branch: String,
    },
    /// Fetching `remote` of `repository`, which the user just defined.
    FetchRemote {
        repository: Repository,
        remote: String,
    },
    /// Pushing the current branch of `repository` to the branch `branch` of `remote`.
    Push {
        repository: Repository,
        remote: String,
        branch: String,
    },
    /// Pulling the branch `branch` of `remote` into the current branch of `repository`.
    Pull {
        repository: Repository,
        remote: String,
        branch: String,
    },
    /// Deleting the branch `branch` of `remote`, which a branch of `repository` that the user
    /// deleted followed.
    DeleteRemoteBranch {
        repository: Repository,
        remote: String,
        branch: String,
    },
    /// Checking out `target` in `repository`, a branch, a tag or a commit, where a hook can take as
    /// long as it likes.
    CheckOut {
        repository: Repository,
        target: String,
    },
    /// Merging `branch` into the current branch of `repository`, where a hook can take as long as
    /// it likes.
    Merge {
        repository: Repository,
        branch: String,
    },
    /// Cherry-picking `commits` commits onto the current branch of `repository`, where a hook can
    /// take as long as it likes.
    CherryPick {
        repository: Repository,
        commits: usize,
    },
    /// Bringing the inverse of `commit` into the working tree of `repository`, for the user to
    /// commit it, where a filter can take as long as a hook.
    Revert {
        repository: Repository,
        commit: String,
    },
    /// Taking `action` on the `operation` half done in `repository`, where a hook can take as long
    /// as it likes.
    TakeOperationAction {
        repository: Repository,
        operation: OperationKind,
        action: OperationAction,
    },
    /// Resolving files in conflict in `repository`, where a filter can take as long as a hook.
    ResolveConflicts { repository: Repository },
    /// Applying a stash to `repository`, or creating a branch from one, where a filter, or the
    /// hook of the checkout, can take as long as it likes.
    ApplyStash { repository: Repository },
    /// Fetching the rest of the history of `repository`, whose history is cut, from `remote`.
    FetchRestOfHistory {
        repository: Repository,
        remote: String,
    },
}

impl LongOperation {
    /// The Repository it runs in. A clone has none yet.
    fn repository(&self) -> Option<&Repository> {
        match self {
            Self::Clone { .. } => None,
            Self::AddFiles { repository }
            | Self::UnstageFiles { repository }
            | Self::RollbackFiles { repository }
            | Self::CommitFiles { repository }
            | Self::FetchAll { repository }
            | Self::FetchBranch { repository, .. }
            | Self::FetchRemote { repository, .. }
            | Self::Push { repository, .. }
            | Self::Pull { repository, .. }
            | Self::DeleteRemoteBranch { repository, .. }
            | Self::CheckOut { repository, .. }
            | Self::Merge { repository, .. }
            | Self::CherryPick { repository, .. }
            | Self::Revert { repository, .. }
            | Self::TakeOperationAction { repository, .. }
            | Self::ResolveConflicts { repository }
            | Self::ApplyStash { repository }
            | Self::FetchRestOfHistory { repository, .. } => Some(repository),
        }
    }
}

/// How far one phase of a long operation has come, as git reports it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// The phase as git names it, in the user's language, such as `Receiving objects`.
    pub phase: String,
    /// From 0 to 100.
    pub percent: u8,
}

impl Progress {
    /// The progress in one line of git's progress output, such as
    /// `Receiving objects:  45% (9/20), 1.2 MiB | 3.0 MiB/s`. git translates the phase but not
    /// the `NN% (a/b)` counter, so this reads any language.
    pub(crate) fn parse(line: &str) -> Option<Self> {
        let counter = line.find("% (")?;
        let digits_start = line[..counter]
            .rfind(|character: char| !character.is_ascii_digit())
            .map_or(0, |index| index + 1);
        let percent: u8 = line[digits_start..counter].parse().ok()?;
        let phase = line[..digits_start].trim_end().strip_suffix(':')?.trim();
        (percent <= 100 && !phase.is_empty()).then(|| Self {
            phase: phase.to_owned(),
            percent,
        })
    }
}

/// A long operation that has started and not finished, with the last progress it reported.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningOperation {
    pub id: u64,
    pub operation: LongOperation,
    /// None until git reports any.
    pub progress: Option<Progress>,
    /// The hook the operation waits on, as git names it, while one runs.
    pub hook: Option<String>,
    /// Whether the user can cancel it. They cannot when git runs inside WSL, where ending the
    /// process on the Windows side may not reach the ones on the Linux side.
    pub cancellable: bool,
}

/// The long operations of the core: the ones running, announced as they start, advance and
/// finish, and the Repositories the actions that run them hold.
pub(crate) struct LongOperations {
    state: Mutex<State>,
    events: Arc<EventBus>,
}

#[derive(Default)]
struct State {
    next_id: u64,
    running: Vec<Tracked>,
    /// The Repositories an action holds, by root, each with the long operation its refusals
    /// name: the one it runs or ran last, or before its first one, the one it is about.
    claimed: HashMap<PathBuf, LongOperation>,
    /// The roots of the held Repositories a read was turned away from, to read again once free.
    turned_away: HashSet<PathBuf>,
}

/// A long operation running, with what cancels it.
struct Tracked {
    shown: RunningOperation,
    cancellation: Arc<Cancellation>,
}

impl State {
    fn running(&mut self, id: u64) -> Option<&mut RunningOperation> {
        self.running
            .iter_mut()
            .map(|tracked| &mut tracked.shown)
            .find(|running| running.id == id)
    }
}

/// A Repository held by one action, from its first step to its last. It is free once this goes.
pub(crate) struct Claim<'a> {
    operations: &'a LongOperations,
    root: PathBuf,
}

impl Drop for Claim<'_> {
    fn drop(&mut self) {
        let mut state = lock(&self.operations.state);
        state.claimed.remove(&self.root);
        if state.turned_away.remove(&self.root) {
            let repository = Repository {
                root: self.root.clone(),
            };
            self.operations
                .events
                .send(Event::FilesChanged { repository });
        }
    }
}

/// Why an action is refused while another holds its Repository for `held`.
fn refusal(held: &LongOperation) -> Failure {
    Failure::OperationRunning {
        operation: held.clone(),
    }
}

/// One long operation while it runs: what its work tells the views, and what cancels it.
pub(crate) struct OperationRun<'a> {
    id: u64,
    operations: &'a LongOperations,
    cancellation: Arc<Cancellation>,
}

impl OperationRun<'_> {
    pub fn report(&self, progress: Progress) {
        let mut state = lock(&self.operations.state);
        if let Some(running) = state.running(self.id) {
            running.progress = Some(progress.clone());
        }
        self.operations.events.send(Event::OperationProgress {
            id: self.id,
            progress,
        });
    }

    /// `hook` is the one the operation waits on from now on, or None when it waits on none.
    pub fn report_hook(&self, hook: Option<String>) {
        let mut state = lock(&self.operations.state);
        if let Some(running) = state.running(self.id) {
            running.hook = hook.clone();
        }
        self.operations
            .events
            .send(Event::OperationHook { id: self.id, hook });
    }

    pub fn cancellation(&self) -> &Cancellation {
        &self.cancellation
    }
}

impl LongOperations {
    pub fn new(events: Arc<EventBus>) -> Self {
        Self {
            state: Mutex::default(),
            events,
        }
    }

    /// Claims `repository` for an action about `operation`, before its first step, so that the
    /// steps of the action do not refuse each other. While another action holds it, this returns
    /// [`Failure::OperationRunning`] with the long operation of that one.
    pub fn claim(
        &self,
        repository: &Repository,
        operation: LongOperation,
    ) -> Result<Claim<'_>, Failure> {
        match lock(&self.state).claimed.entry(repository.root.clone()) {
            Entry::Occupied(held) => Err(refusal(held.get())),
            Entry::Vacant(free) => {
                free.insert(operation);
                Ok(Claim {
                    operations: self,
                    root: repository.root.clone(),
                })
            }
        }
    }

    /// Claims as [`Self::claim`] does, for a read with something left to do in `repository`.
    /// While another action holds it, this returns None, and once it is free sends
    /// [`Event::FilesChanged`], for the views to read it again.
    pub fn claim_or_read_later(
        &self,
        repository: &Repository,
        operation: LongOperation,
    ) -> Option<Claim<'_>> {
        let mut state = lock(&self.state);
        if state.claimed.contains_key(&repository.root) {
            state.turned_away.insert(repository.root.clone());
            return None;
        }
        state.claimed.insert(repository.root.clone(), operation);
        Some(Claim {
            operations: self,
            root: repository.root.clone(),
        })
    }

    /// Refuses as [`Self::claim`] does while an action holds `repository`, claiming nothing: for
    /// an action that has to read the Repository to know what it is about, so that a refused one
    /// runs no git. Its claim, which comes before its first change, is what keeps others out.
    pub fn check_free(&self, repository: &Repository) -> Result<(), Failure> {
        match lock(&self.state).claimed.get(&repository.root) {
            Some(held) => Err(refusal(held)),
            None => Ok(()),
        }
    }

    /// Runs `work` as `operation`, which the user can cancel if it is `cancellable`, in a
    /// Repository the action running it has claimed, if it runs in one. `work`
    /// receives what it tells the views through and what cancels it. [`Event::OperationStarted`]
    /// goes out before it, and [`Event::OperationFinished`] after it whatever its result. Nothing
    /// is locked while `work` runs.
    pub fn run<T>(
        &self,
        operation: LongOperation,
        cancellable: bool,
        work: impl FnOnce(&OperationRun) -> T,
    ) -> T {
        let cancellation = Arc::new(Cancellation::default());
        let id = {
            let mut state = lock(&self.state);
            let id = state.next_id;
            state.next_id += 1;
            if let Some(repository) = operation.repository() {
                let held = state.claimed.get_mut(&repository.root);
                debug_assert!(held.is_some(), "{operation:?} runs without its claim");
                if let Some(held) = held {
                    held.clone_from(&operation);
                }
            }
            state.running.push(Tracked {
                shown: RunningOperation {
                    id,
                    operation: operation.clone(),
                    progress: None,
                    hook: None,
                    cancellable,
                },
                cancellation: cancellation.clone(),
            });
            self.events.send(Event::OperationStarted {
                id,
                operation,
                cancellable,
            });
            id
        };
        let result = work(&OperationRun {
            id,
            operations: self,
            cancellation,
        });
        let mut state = lock(&self.state);
        state.running.retain(|tracked| tracked.shown.id != id);
        self.events.send(Event::OperationFinished { id });
        result
    }

    /// Cancels the operation `id`, when it runs and the user can cancel it. It ends as its work
    /// returns, without this waiting for that.
    pub fn cancel(&self, id: u64) {
        let cancellation = lock(&self.state)
            .running
            .iter()
            .find(|tracked| tracked.shown.id == id && tracked.shown.cancellable)
            .map(|tracked| tracked.cancellation.clone());
        if let Some(cancellation) = cancellation {
            cancellation.request();
        }
    }

    /// The long operations running, oldest first.
    pub fn running(&self) -> Vec<RunningOperation> {
        lock(&self.state)
            .running
            .iter()
            .map(|tracked| tracked.shown.clone())
            .collect()
    }
}
