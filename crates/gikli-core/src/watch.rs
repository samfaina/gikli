//! The changes watcher: announces when the files of a Repository change outside gikli.

use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};

use notify::event::{AccessKind, AccessMode, MetadataKind, ModifyKind};
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};

use crate::Repository;
use crate::events::{Event, EventBus};

/// How long the files must stay quiet before a burst of changes is announced.
const QUIET_PERIOD: Duration = Duration::from_millis(250);

/// The longest a burst that does not stop is held back before it is announced anyway.
const LONGEST_WAIT: Duration = Duration::from_secs(2);

/// Folders of a git directory whose changes never change what gikli shows, in the changes view,
/// the status area, the log or the branch filter: git's object store, its reflogs, and gikli's own
/// files, which it writes when it reads the changes. They count at any depth, so those of
/// submodules under `modules/` and worktrees under `worktrees/` count too.
const UNWATCHED_GIT_FOLDERS: &[&str] = &["objects", "logs", "gikli"];

/// Watches one Repository until dropped.
pub(crate) struct ChangesWatcher {
    _watcher: RecommendedWatcher,
}

impl ChangesWatcher {
    /// Starts watching the working tree of `repository`, its `git_dir` and its `common_git_dir`,
    /// when git named them, and sends [`Event::FilesChanged`] to `events` after each burst of
    /// changes.
    pub fn start(
        repository: Repository,
        git_dir: Option<PathBuf>,
        common_git_dir: Option<PathBuf>,
        events: Arc<EventBus>,
    ) -> notify::Result<Self> {
        let inside = repository.root.join(".git");
        let mut outside_root: Vec<PathBuf> = [git_dir, common_git_dir]
            .into_iter()
            .flatten()
            .filter(|git_dir| !git_dir.starts_with(&repository.root))
            .collect();
        // For a submodule the two are one folder.
        outside_root.dedup();
        // A linked worktree's git directory sits inside its common one, watched with it.
        let to_watch: Vec<PathBuf> = outside_root
            .iter()
            .filter(|git_dir| {
                !outside_root
                    .iter()
                    .any(|other| other != *git_dir && git_dir.starts_with(other))
            })
            .cloned()
            .collect();
        let git_dirs: Vec<PathBuf> = std::iter::once(inside).chain(outside_root).collect();
        let (sender, receiver) = mpsc::channel();
        let mut watcher = notify::recommended_watcher(move |result: notify::Result<_>| {
            // An error can mean lost events: count it as a change, so nothing goes unseen.
            if result.map_or(true, |event| is_change(&event, &git_dirs)) {
                let _ = sender.send(());
            }
        })?;
        watcher.watch(&repository.root, RecursiveMode::Recursive)?;
        // A linked worktree or a submodule keeps its index and HEAD outside its working tree, and
        // a linked worktree its refs in the common git directory, outside it as well.
        for git_dir in &to_watch {
            watcher.watch(git_dir, RecursiveMode::Recursive)?;
        }
        std::thread::spawn(move || announce_bursts(&receiver, &repository, &events));
        Ok(Self { _watcher: watcher })
    }
}

/// Whether `event` is a change to a file that can change what gikli shows. Reading a file is
/// not: git reads the working tree every time gikli reads the changes. Neither is anything in
/// the [`UNWATCHED_GIT_FOLDERS`] of the `git_dirs`, nor a git directory itself being modified:
/// that only says something inside it changed, which has an event of its own.
fn is_change(event: &notify::Event, git_dirs: &[PathBuf]) -> bool {
    let reads = matches!(
        event.kind,
        EventKind::Access(
            AccessKind::Read | AccessKind::Open(_) | AccessKind::Close(AccessMode::Read)
        ) | EventKind::Modify(ModifyKind::Metadata(MetadataKind::AccessTime))
    );
    !reads
        && (event.paths.is_empty()
            || event.paths.iter().any(|path| {
                !is_in_unwatched_git_folder(path, git_dirs)
                    && !(matches!(event.kind, EventKind::Modify(_))
                        && git_dirs.iter().any(|git_dir| git_dir == path))
            }))
}

fn is_in_unwatched_git_folder(path: &Path, git_dirs: &[PathBuf]) -> bool {
    git_dirs.iter().any(|git_dir| {
        path.strip_prefix(git_dir).is_ok_and(|inside| {
            inside.components().any(|component| {
                matches!(component, Component::Normal(name)
                    if UNWATCHED_GIT_FOLDERS.iter().any(|folder| name == *folder))
            })
        })
    })
}

/// Announces each burst of changes signalled on `changes` once it goes quiet, or once it has
/// lasted [`LONGEST_WAIT`]. Stops when the watcher is dropped.
fn announce_bursts(changes: &Receiver<()>, repository: &Repository, events: &EventBus) {
    while changes.recv().is_ok() {
        let burst_start = Instant::now();
        loop {
            let time_left = LONGEST_WAIT.saturating_sub(burst_start.elapsed());
            match changes.recv_timeout(QUIET_PERIOD.min(time_left)) {
                Ok(()) if !time_left.is_zero() => {}
                Ok(()) | Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
        events.send(Event::FilesChanged {
            repository: repository.clone(),
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// How long the announcement may take before the test fails. Only a broken watcher gets there.
    const ANNOUNCEMENT_DEADLINE: Duration = Duration::from_secs(60);

    /// The signals are all waiting before the announcer starts, so no pause of the machine can fall
    /// between them. Real files cannot show this: how fast they are written and how fast their
    /// events arrive is up to the machine, and a pause rightly makes two bursts. Only a stall longer
    /// than [`LONGEST_WAIT`] while the announcer takes the signals could still split this burst.
    #[test]
    fn deliberately_failing_to_check_that_ci_fails() {
        panic!("deliberately failing (#243): removed by the next commit");
    }

    #[test]
    fn a_burst_without_a_pause_is_announced_once() {
        let repository = Repository {
            root: PathBuf::from("app"),
        };
        let events = EventBus::default();
        let announcements = events.subscribe();
        let (sender, changes) = mpsc::channel();
        for _ in 0..10 {
            sender.send(()).expect("signal a change");
        }
        let announcer = {
            let repository = repository.clone();
            std::thread::spawn(move || announce_bursts(&changes, &repository, &events))
        };

        let first = announcements
            .recv_timeout(ANNOUNCEMENT_DEADLINE)
            .expect("the burst is announced");
        // This wait gives a second announcement time to come: a watcher dropped halfway through a
        // burst announces nothing, so the sender must outlive it. It cannot make the test flaky: no
        // more signals are coming, so a slow machine can only miss a bug, never fail correct code.
        std::thread::sleep(3 * QUIET_PERIOD);
        drop(sender);
        announcer.join().expect("the announcer stops");

        assert_eq!(first, Event::FilesChanged { repository });
        assert_eq!(announcements.try_iter().count(), 0);
    }
}
