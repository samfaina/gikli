//! The operation log: every git command gikli ran, with its raw output, except for the passwords
//! in URLs, which it never holds. It is read-only: the user can read it and clear it, nothing else.
//!
//! A command belongs to the action that ran it, if one did. The action begins on the thread that
//! runs it, and every git runner made there from then on takes it along, to other threads too.

use std::cell::RefCell;
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use serde::Serialize;

use crate::action::{ActionKind, LoggedAction};
use crate::events::{Event, EventBus};
use crate::lock;

/// One git command gikli ran, with its raw output. A password in a URL shows as `***`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationLogEntry {
    /// Grows with each command, so a listener that read the log and then receives the same entry
    /// as an event can tell it already has it.
    pub id: u64,
    /// The folder git ran in.
    pub folder: PathBuf,
    /// The full command line after `git`.
    pub args: Vec<String>,
    /// None when git was ended by a signal or could not start.
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    /// Why git could not start, when it did not.
    pub error: Option<String>,
    /// Whether this run was cancelled, which ended it: by the user, or by gikli when it no longer
    /// needed what git was still writing, as for a read of the log the user closed.
    pub cancelled: bool,
    /// When gikli started git, in milliseconds since the Unix epoch.
    pub started_at: u64,
    /// How long git ran, in milliseconds. None when it could not start.
    pub duration: Option<u64>,
    /// Whether the command only reads. One gikli does not know to be a read counts as one that
    /// changes something.
    pub read_only: bool,
    /// Whether git could not start, or ended with an exit code gikli did not expect without being
    /// cancelled. gikli expects 0, and what it takes as an answer of git's and shows no error for,
    /// such as the 1 of `config --get` for a key that is not set.
    pub failed: bool,
    /// The action that ran it, or None for a read of a view and for gikli's own upkeep.
    pub action: Option<LoggedAction>,
}

/// How many entries of each kind the log keeps: the reads, and apart from them the other commands,
/// so that what the watcher makes gikli read does not push out what the user did. Older ones are
/// dropped, so a session that runs git for days does not grow without end.
const KEPT_ENTRIES: usize = 1000;

impl OperationLogEntry {
    /// Whether it counts as one of the reads the log keeps. One that failed counts with the other
    /// commands.
    fn counts_as_read(&self) -> bool {
        self.read_only && !self.failed
    }
}

/// The operation log, shared by every git runner of the core. It keeps the last
/// [`KEPT_ENTRIES`] reads and the last [`KEPT_ENTRIES`] other commands.
pub(crate) struct OperationLog {
    entries: Mutex<Entries>,
    events: Arc<EventBus>,
}

#[derive(Default)]
struct Entries {
    next_id: u64,
    next_action_id: u64,
    kept: VecDeque<OperationLogEntry>,
    /// How many of `kept` count as reads.
    reads: usize,
}

impl Entries {
    /// Keeps `entry`, and drops the oldest of its kind when there are too many of them.
    fn keep(&mut self, entry: OperationLogEntry) {
        let read = entry.counts_as_read();
        let of_its_kind = if read {
            self.reads
        } else {
            self.kept.len() - self.reads
        };
        if of_its_kind == KEPT_ENTRIES {
            let oldest = self
                .kept
                .iter()
                .position(|kept| kept.counts_as_read() == read);
            if let Some(oldest) = oldest {
                self.kept.remove(oldest);
            }
        } else if read {
            self.reads += 1;
        }
        self.kept.push_back(entry);
    }
}

/// An action that may still run git.
pub(crate) struct RunningAction {
    state: Mutex<ActionState>,
}

struct ActionState {
    shown: LoggedAction,
    /// Whether any of its commands reached the log, which tells whether anyone knows of it.
    logged: bool,
}

thread_local! {
    /// The action this thread runs.
    static CURRENT: RefCell<Option<Arc<RunningAction>>> = const { RefCell::new(None) };
}

/// The action this thread runs, for a git runner made on it to take along.
pub(crate) fn current_action() -> Option<Arc<RunningAction>> {
    CURRENT.with_borrow(Clone::clone)
}

/// Runs `work` as gikli's own upkeep, which is no part of the action this thread runs, if any.
pub(crate) fn outside_any_action<T>(work: impl FnOnce() -> T) -> T {
    let _restored = Restored(CURRENT.take());
    work()
}

/// Makes the action it holds the one of this thread again once it goes.
struct Restored(Option<Arc<RunningAction>>);

impl Drop for Restored {
    fn drop(&mut self) {
        CURRENT.set(self.0.take());
    }
}

/// An action on the thread that runs it. It ends once this goes.
pub(crate) struct ActionScope<'a> {
    log: &'a OperationLog,
    /// None inside another action, which this one is then part of.
    action: Option<Arc<RunningAction>>,
}

impl Drop for ActionScope<'_> {
    fn drop(&mut self) {
        if let Some(action) = self.action.take() {
            CURRENT.set(None);
            self.log.change(&action, |shown| shown.ended = true);
        }
    }
}

impl OperationLog {
    pub fn new(events: Arc<EventBus>) -> Self {
        Self {
            entries: Mutex::default(),
            events,
        }
    }

    /// Starts the action `kind` of the Repository at `folder`, if it has one, on this thread, until
    /// what this returns is dropped. Inside another action it is part of that one, and this starts
    /// none.
    pub(crate) fn begin(&self, folder: Option<&Path>, kind: ActionKind) -> ActionScope<'_> {
        let action = current_action().is_none().then(|| {
            let mut entries = self.lock();
            let id = entries.next_action_id;
            entries.next_action_id += 1;
            Arc::new(RunningAction {
                state: Mutex::new(ActionState {
                    shown: LoggedAction {
                        id,
                        folder: folder.map(Path::to_path_buf),
                        kind,
                        ended: false,
                    },
                    logged: false,
                }),
            })
        });
        if let Some(action) = &action {
            CURRENT.set(Some(action.clone()));
        }
        ActionScope { log: self, action }
    }

    /// Changes what the action of this thread is about, once gikli knows more of it. Nothing
    /// happens outside an action.
    pub(crate) fn describe(&self, describe: impl FnOnce(&mut ActionKind)) {
        if let Some(action) = current_action() {
            self.change(&action, |shown| describe(&mut shown.kind));
        }
    }

    /// Applies `change` to `action`, and when the log holds commands of it, or held them, brings
    /// them up to date and announces it.
    fn change(&self, action: &RunningAction, change: impl FnOnce(&mut LoggedAction)) {
        let mut entries = self.lock();
        let mut state = lock(&action.state);
        let before = state.shown.clone();
        change(&mut state.shown);
        if state.shown == before || !state.logged {
            return;
        }
        for entry in &mut entries.kept {
            if entry.action.as_ref().is_some_and(|of| of.id == before.id) {
                entry.action = Some(state.shown.clone());
            }
        }
        // Sent while the log is locked, as the entries are, so listeners receive it in its turn.
        self.events
            .send(Event::OperationLogActionChanged(state.shown.clone()));
    }

    /// Adds the command described by `entry`, which `action` ran, and announces it. The log gives it
    /// its id, whatever `entry.id` holds.
    pub(crate) fn record(&self, mut entry: OperationLogEntry, action: Option<&RunningAction>) {
        let mut entries = self.lock();
        entry.id = entries.next_id;
        entries.next_id += 1;
        entry.action = action.map(|action| {
            let mut state = lock(&action.state);
            state.logged = true;
            state.shown.clone()
        });
        entries.keep(entry.clone());
        // Sent while the log is locked, so listeners receive entries in the order they are kept.
        self.events.send(Event::OperationLogged(entry));
    }

    /// Removes every entry and announces it. Later entries keep counting from the last id.
    pub fn clear(&self) {
        let mut entries = self.lock();
        entries.kept.clear();
        entries.reads = 0;
        self.events.send(Event::OperationLogCleared {
            before: entries.next_id,
        });
    }

    /// The entries kept, oldest first.
    pub fn entries(&self) -> Vec<OperationLogEntry> {
        self.lock().kept.iter().cloned().collect()
    }

    fn lock(&self) -> MutexGuard<'_, Entries> {
        lock(&self.entries)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn log() -> Arc<OperationLog> {
        Arc::new(OperationLog::new(Arc::new(EventBus::default())))
    }

    /// Adds a command, a read or not, that failed or not, and returns its id.
    fn add(log: &OperationLog, read_only: bool, failed: bool) -> u64 {
        let entry = OperationLogEntry {
            id: 0,
            folder: PathBuf::new(),
            args: Vec::new(),
            exit_code: Some(i32::from(failed)),
            stdout: String::new(),
            stderr: String::new(),
            error: None,
            cancelled: false,
            started_at: 0,
            duration: Some(0),
            read_only,
            failed,
            action: None,
        };
        log.record(entry, None);
        log.entries().last().expect("the command").id
    }

    fn ids(log: &OperationLog) -> Vec<u64> {
        log.entries().iter().map(|entry| entry.id).collect()
    }

    #[test]
    fn reads_and_the_other_commands_have_a_limit_each() {
        let log = log();
        let first_change = add(&log, false, false);
        let reads: Vec<u64> = (0..1001).map(|_| add(&log, true, false)).collect();

        let mut expected = vec![first_change];
        expected.extend(&reads[1..]);
        assert_eq!(ids(&log), expected, "a read drops the oldest read");

        let changes: Vec<u64> = (0..1000).map(|_| add(&log, false, false)).collect();

        let mut expected = reads[1..].to_vec();
        expected.extend(&changes);
        assert_eq!(ids(&log), expected, "a change drops the oldest change");
    }

    #[test]
    fn a_read_that_failed_counts_with_the_other_commands() {
        let log = log();
        let failed_read = add(&log, true, true);
        let reads: Vec<u64> = (0..1001).map(|_| add(&log, true, false)).collect();

        let mut expected = vec![failed_read];
        expected.extend(&reads[1..]);
        assert_eq!(ids(&log), expected);

        for _ in 0..1000 {
            add(&log, false, false);
        }

        assert!(!ids(&log).contains(&failed_read));
        assert_eq!(log.entries().len(), 2000);
    }

    #[test]
    fn a_clear_starts_both_limits_again() {
        let log = log();
        for _ in 0..1000 {
            add(&log, true, false);
        }
        log.clear();

        let reads: Vec<u64> = (0..1000).map(|_| add(&log, true, false)).collect();

        assert_eq!(ids(&log), reads);
    }

    /// Runs git through a runner made on this thread, on another thread.
    fn run_on_another_thread(log: &Arc<OperationLog>) {
        let runner = crate::git::GitRunner::new(
            crate::git::GitProgram::Native("git".into()),
            crate::host::HostEnvironment::current(),
            log.clone(),
        );
        std::thread::scope(|scope| {
            scope.spawn(|| {
                runner
                    .run(Path::new("."), &["--version"])
                    .expect("git runs")
            });
        });
    }

    #[test]
    fn a_command_on_another_thread_of_an_action_belongs_to_it() {
        let log = log();

        let action = log.begin(None, ActionKind::FetchAll);
        run_on_another_thread(&log);
        drop(action);

        let action = log.entries()[0].action.clone().expect("its action");
        assert_eq!(action.kind, ActionKind::FetchAll);
        assert!(action.ended);
    }

    #[test]
    fn an_action_inside_another_belongs_to_the_outer_one() {
        let log = log();
        let outer = log.begin(None, ActionKind::StageAll);
        let inner = log.begin(None, ActionKind::FetchAll);
        run_on_another_thread(&log);
        drop(inner);
        let first = log.entries()[0].action.clone().expect("its action");
        run_on_another_thread(&log);
        drop(outer);

        assert_eq!(first.kind, ActionKind::StageAll);
        assert!(!first.ended, "the outer one still runs");
        let actions: Vec<_> = log
            .entries()
            .into_iter()
            .map(|entry| entry.action)
            .collect();
        assert_eq!(actions[0], actions[1]);
    }
}
