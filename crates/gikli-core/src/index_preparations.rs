//! The commits of a selection preparing the index of a Repository (ADR-0010). While one does, what
//! is staged at a path left out of the commit is out of the index, so a new file there is one git
//! does not track for a moment. A read of the changes then sees no state the Repository is really
//! in: shown, it would take the file out of the Changelist it is in, and the read after the commit
//! would bring it into the Active one, where the commit panel ticks it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::lock;
use crate::status::Status;

/// The commits preparing the index of each Repository, and what the last read of its changes that
/// none overlapped saw, by root.
#[derive(Default)]
pub(crate) struct IndexPreparations {
    by_root: Mutex<HashMap<PathBuf, RepositoryIndex>>,
}

/// The commits preparing the index of one Repository, and what the reads of its changes saw.
#[derive(Default)]
struct RepositoryIndex {
    counts: PreparationCounts,
    /// What git reported in the last read that no commit preparing the index overlapped.
    last_settled: Option<Status>,
}

/// How the index of one Repository stands, as a read of its changes sees it before and after.
#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct PreparationCounts {
    /// How many commits are preparing it now.
    running: usize,
    /// How many have started since gikli started.
    started: u64,
}

/// What a read of the changes goes on with.
pub(crate) struct SettledStatus {
    pub status: Status,
    /// Whether the status is what git reported in this read, as no commit preparing the index
    /// overlapped it. When not, it is that of the last read none overlapped, if there was one.
    pub read_now: bool,
}

impl IndexPreparations {
    /// Tells that a commit prepares the index of the Repository at `root` until what this returns
    /// is dropped.
    pub fn begin(&self, root: &Path) -> Preparing<'_> {
        let mut by_root = lock(&self.by_root);
        let counts = &mut by_root.entry(root.to_path_buf()).or_default().counts;
        counts.running += 1;
        counts.started += 1;
        Preparing {
            preparations: self,
            root: root.to_path_buf(),
        }
    }

    /// Tells that the commit `begin` told of for the Repository at `root` no longer prepares its
    /// index.
    fn end(&self, root: &Path) {
        if let Some(index) = lock(&self.by_root).get_mut(root) {
            index.counts.running -= 1;
        }
    }

    /// How the index of the Repository at `root` stands now, for [`Self::settled`].
    pub fn now(&self, root: &Path) -> PreparationCounts {
        lock(&self.by_root)
            .get(root)
            .map(|index| index.counts)
            .unwrap_or_default()
    }

    /// What a read of the changes of the Repository at `root` goes on with, given `status`, what
    /// git reported once the index stood as `before`. When no commit prepared the index at any time
    /// since then, it is `status`, kept for the reads to come. Otherwise it is the status of the
    /// last read that none overlapped, or `status` when there was none.
    pub fn settled(&self, root: &Path, before: PreparationCounts, status: Status) -> SettledStatus {
        let mut by_root = lock(&self.by_root);
        let index = by_root.entry(root.to_path_buf()).or_default();
        if before.running == 0 && index.counts == before {
            index.last_settled = Some(status.clone());
            return SettledStatus {
                status,
                read_now: true,
            };
        }
        SettledStatus {
            status: index.last_settled.clone().unwrap_or(status),
            read_now: false,
        }
    }
}

/// A commit preparing the index of a Repository, until it is dropped.
pub(crate) struct Preparing<'a> {
    preparations: &'a IndexPreparations,
    root: PathBuf,
}

impl Drop for Preparing<'_> {
    fn drop(&mut self) {
        self.preparations.end(&self.root);
    }
}
