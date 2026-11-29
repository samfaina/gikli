//! The commits of a selection preparing the index of a Repository (ADR-0010). While one does, what
//! is staged at a path left out of the commit is out of the index, so a new file there is one git
//! does not track for a moment. A read of the changes then is no state for the Changelists to
//! follow: the file would leave its Changelist, and come back into the Active one.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::lock;

/// The commits preparing the index of each Repository, by root.
#[derive(Default)]
pub(crate) struct IndexPreparations {
    by_root: Mutex<HashMap<PathBuf, Preparations>>,
}

/// How the index of one Repository stands, as a read of its changes sees it before and after.
#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Preparations {
    /// How many commits are preparing it now.
    running: usize,
    /// How many have started since gikli started.
    started: u64,
}

impl IndexPreparations {
    /// Tells that a commit prepares the index of the Repository at `root` until what this returns
    /// is dropped.
    pub fn begin(&self, root: &Path) -> Preparing<'_> {
        let mut by_root = lock(&self.by_root);
        let preparations = by_root.entry(root.to_path_buf()).or_default();
        preparations.running += 1;
        preparations.started += 1;
        Preparing {
            preparations: self,
            root: root.to_path_buf(),
        }
    }

    /// How the index of the Repository at `root` stands now, for [`Self::untouched_since`].
    pub fn now(&self, root: &Path) -> Preparations {
        lock(&self.by_root).get(root).copied().unwrap_or_default()
    }

    /// Whether no commit prepared the index of the Repository at `root` at any time since it stood
    /// as `before`.
    pub fn untouched_since(&self, root: &Path, before: Preparations) -> bool {
        before.running == 0 && self.now(root) == before
    }
}

/// A commit preparing the index of a Repository, until it is dropped.
pub(crate) struct Preparing<'a> {
    preparations: &'a IndexPreparations,
    root: PathBuf,
}

impl Drop for Preparing<'_> {
    fn drop(&mut self) {
        let mut by_root = lock(&self.preparations.by_root);
        if let Some(preparations) = by_root.get_mut(&self.root) {
            preparations.running -= 1;
        }
    }
}
