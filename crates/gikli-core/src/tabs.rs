//! Which Project tab shows each open Project: one tab per Project, all in the one window. The UI
//! creates, brings forward and closes the tabs; this decides which one shows a Project.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Serialize;

/// Where a Project shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ProjectTab {
    /// In the tab `tab`, which already shows it: bring it forward.
    Open { tab: u64 },
    /// In a new tab, with the id `tab`, for the UI to create.
    New { tab: u64 },
}

/// The Project each open tab shows, by tab id.
#[derive(Debug, Default)]
pub(crate) struct ProjectTabs {
    projects: BTreeMap<u64, PathBuf>,
    /// How many tabs were handed out, so each id is new.
    created: u64,
}

impl ProjectTabs {
    /// Where the Project at `folder` shows.
    pub fn tab_for(&mut self, folder: &Path) -> ProjectTab {
        if let Some((&tab, _)) = self
            .projects
            .iter()
            .find(|(_, shown)| shown.as_path() == folder)
        {
            return ProjectTab::Open { tab };
        }
        self.created += 1;
        let tab = self.created;
        self.projects.insert(tab, folder.to_path_buf());
        ProjectTab::New { tab }
    }

    /// Whether a tab shows the Project at `folder`.
    pub fn shows(&self, folder: &Path) -> bool {
        self.projects
            .values()
            .any(|shown| shown.as_path() == folder)
    }

    /// Forgets `tab`, which closed.
    pub fn closed(&mut self, tab: u64) {
        self.projects.remove(&tab);
    }
}
