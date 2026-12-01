//! The operations of gikli that hide local changes of a Repository from git while they run
//! (ADR-0012): a commit of a selection preparing the index takes what is staged at a path left out
//! of the commit out of it, so a new file there is one git does not track for a moment (ADR-0010),
//! and an operation over Saved local changes puts them in a stash until it applies the stash again.
//! A read of the changes then sees no state the Repository is really in: shown, it would take the
//! files out of the Changelists they are in, and a read after the operation would bring them into
//! the Active one, where the commit panel ticks them. Putting the changes of an operation over
//! Saved local changes back in their Changelists then waits for the first read that follows git.

use std::collections::{BTreeMap, HashMap};
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use crate::lock;
use crate::status::Status;

/// The operations hiding local changes of each Repository from git, what the last read of its
/// changes that none overlapped saw, and the changes waiting for such a read to go back in their
/// Changelists, by root. Its clones share them.
#[derive(Clone, Default)]
pub(crate) struct HiddenChanges {
    by_root: Arc<Mutex<HashMap<PathBuf, RepositoryReads>>>,
}

/// The operations hiding local changes of one Repository from git, and what the reads of its
/// changes saw.
#[derive(Default)]
struct RepositoryReads {
    /// How the operations hiding its local changes stand.
    counts: HidingCounts,
    /// What git reported in the last read that no operation hiding local changes overlapped.
    last_settled: Option<Status>,
    /// The Changelist each file goes back to, by path, once a read that follows git saved them
    /// there: restored Saved local changes, kept from the moment git applied them until then.
    waiting_changelist_of_path: BTreeMap<String, String>,
}

/// How the local changes of one Repository stand, as a read of its changes sees it before and
/// after.
#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct HidingCounts {
    /// How many operations hide them now.
    running: usize,
    /// How many have started since gikli started.
    started: u64,
}

/// What a read of the changes goes on with.
pub(crate) struct SettledStatus {
    pub status: Status,
    /// Whether the status is what git reported in this read, as no operation hiding local changes
    /// overlapped it. When not, it is that of the last read none overlapped, if there was one.
    pub read_now: bool,
    /// The Changelist each file goes back to, by path, once the Changelists followed `status`: all
    /// those waiting for a read that follows git. Empty when the read does not follow git. Once
    /// they are saved back, [`HiddenChanges::put_back_done`] tells so.
    pub changelist_of_path: BTreeMap<String, String>,
}

impl HiddenChanges {
    /// Tells that an operation hides local changes of the Repository at `root` from git until what
    /// this returns is dropped.
    pub fn begin(&self, root: &Path) -> Hiding {
        let mut by_root = lock(&self.by_root);
        let counts = &mut by_root.entry(root.to_path_buf()).or_default().counts;
        counts.running += 1;
        counts.started += 1;
        Hiding {
            hidden_changes: self.clone(),
            root: root.to_path_buf(),
        }
    }

    /// Tells that the operation `begin` told of for the Repository at `root` no longer hides its
    /// local changes.
    fn end(&self, root: &Path) {
        if let Some(reads) = lock(&self.by_root).get_mut(root) {
            reads.counts.running -= 1;
        }
    }

    /// How the local changes of the Repository at `root` stand now, for [`Self::settled`].
    pub fn now(&self, root: &Path) -> HidingCounts {
        lock(&self.by_root)
            .get(root)
            .map(|reads| reads.counts)
            .unwrap_or_default()
    }

    /// Tells that each file of the Repository at `root` goes back to the Changelist
    /// `changelist_of_path` says, by path, once a read that follows git saves it there: restored
    /// Saved local changes, from the moment git applied them. They wait with those of other
    /// restores, whatever fails after, until the first such read.
    pub fn wait_to_put_back(&self, root: &Path, changelist_of_path: &BTreeMap<String, String>) {
        lock(&self.by_root)
            .entry(root.to_path_buf())
            .or_default()
            .waiting_changelist_of_path
            .extend(changelist_of_path.clone());
    }

    /// What a read of the changes of the Repository at `root` goes on with, given `status`, what
    /// git reported once its local changes stood as `before`. When no operation hid them at any
    /// time since then, it is `status`, kept for the reads to come. Otherwise it is the status of
    /// the last read that none overlapped, or `status` when there was none.
    ///
    /// A read that `by`, the operation hiding them, makes itself once it put them back overlaps
    /// only that operation, which hides nothing from it: when no other one hid them since `before`,
    /// it goes on with `status` too.
    ///
    /// A read that follows git also goes on with every file waiting to go back to its Changelist,
    /// which [`Self::wait_to_put_back`] told of.
    pub fn settled(
        &self,
        root: &Path,
        before: HidingCounts,
        status: Status,
        by: Option<&Hiding>,
    ) -> SettledStatus {
        let mut by_root = lock(&self.by_root);
        let reads = by_root.entry(root.to_path_buf()).or_default();
        let running_by_others = before.running - usize::from(by.is_some());
        if running_by_others == 0 && reads.counts == before {
            reads.last_settled = Some(status.clone());
            return SettledStatus {
                status,
                read_now: true,
                changelist_of_path: reads.waiting_changelist_of_path.clone(),
            };
        }
        SettledStatus {
            status: reads.last_settled.clone().unwrap_or(status),
            read_now: false,
            changelist_of_path: BTreeMap::new(),
        }
    }

    /// Tells that a read of the Repository at `root` that follows git saved `changelist_of_path`, what
    /// [`Self::settled`] gave it, in the Changelists: those files no longer wait to go back.
    pub fn put_back_done(&self, root: &Path, changelist_of_path: &BTreeMap<String, String>) {
        if let Some(reads) = lock(&self.by_root).get_mut(root) {
            reads
                .waiting_changelist_of_path
                .retain(|path, id| changelist_of_path.get(path) != Some(id));
        }
    }
}

/// An operation hiding local changes of a Repository from git, until it is dropped.
pub(crate) struct Hiding {
    /// Where it was told of.
    hidden_changes: HiddenChanges,
    /// The root of the Repository whose local changes it hides.
    root: PathBuf,
}

impl Drop for Hiding {
    fn drop(&mut self) {
        self.hidden_changes.end(&self.root);
    }
}

impl fmt::Debug for Hiding {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("Hiding")
            .field("root", &self.root)
            .finish_non_exhaustive()
    }
}
