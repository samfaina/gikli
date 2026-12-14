//! Which Project tab shows each open Project: one tab per Project, all in the one window. The UI
//! creates, brings forward and closes the tabs; this decides which one shows a Project, and keeps a
//! record of the tabs open, their Projects in tab order and the one in front, so that the next
//! start with no folder given opens them again.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::project::write_at_once;

/// Where a Project shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ProjectTab {
    /// In the tab `tab`, which already shows it: bring it forward.
    Open { tab: u64 },
    /// In a new tab, with the id `tab`, for the UI to create.
    New { tab: u64 },
}

/// An open Project tab: its id, and the folder of the Project it shows, which may not have opened.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenTab {
    pub tab: u64,
    pub folder: PathBuf,
}

/// What the window opens as it starts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum StartupTabs {
    /// The folder given at startup, and nothing else: it opens as any folder the user opens.
    Folder { folder: PathBuf },
    /// These tabs, in this order, each opening its Project, with `front` in front, if any.
    Tabs {
        tabs: Vec<OpenTab>,
        front: Option<u64>,
    },
}

/// The open tabs as the record file keeps them: the folders of their Projects in tab order, and
/// the folder of the one in front.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Record {
    tabs: Vec<PathBuf>,
    front: Option<PathBuf>,
}

/// The open tabs, in tab order, the one in front, and the record of them.
#[derive(Debug)]
pub(crate) struct ProjectTabs {
    /// The open tabs, in tab order.
    open: Vec<OpenTab>,
    /// The tab in front, if any.
    front: Option<u64>,
    /// How many tabs were handed out, so each id is new.
    created: u64,
    /// The file that keeps the record.
    file: PathBuf,
    /// The record as gikli last started, until the window asks what to open.
    recorded: Option<Record>,
    /// Whether the window is closing: its tabs close, and the record keeps them.
    window_closing: bool,
}

impl ProjectTabs {
    /// No tab open, with the record kept in `file`. A missing or unreadable record means no tabs
    /// to open again.
    pub fn load(file: &Path) -> Self {
        let recorded = fs::read(file)
            .ok()
            .and_then(|json| serde_json::from_slice::<Record>(&json).ok())
            .unwrap_or_default();
        Self {
            open: Vec::new(),
            front: None,
            created: 0,
            file: file.to_path_buf(),
            recorded: Some(recorded),
            window_closing: false,
        }
    }

    /// What the window opens as it starts: the folder `given` at startup, if any, or else the tabs
    /// of the record. Asked again, as when the page loads again, the tabs open now.
    pub fn startup(&mut self, given: Option<PathBuf>) -> StartupTabs {
        if let Some(recorded) = self.recorded.take() {
            if let Some(folder) = given {
                return StartupTabs::Folder { folder };
            }
            for folder in recorded.tabs {
                if self.shows(&folder) {
                    continue;
                }
                let tab = self.new_tab();
                if recorded.front.as_ref() == Some(&folder) {
                    self.front = Some(tab);
                }
                self.open.push(OpenTab { tab, folder });
            }
        }
        StartupTabs::Tabs {
            tabs: self.open.clone(),
            front: self.front,
        }
    }

    /// Where the Project at `folder` shows: in the tab that shows it, or else in a new tab, which
    /// goes before the tab `before` if it is open, or else last.
    pub fn tab_for(&mut self, folder: &Path, before: Option<u64>) -> ProjectTab {
        if let Some(open) = self.open.iter().find(|open| open.folder == folder) {
            return ProjectTab::Open { tab: open.tab };
        }
        // A tab that opens before the window asked what to open, as one the user opened at once,
        // leaves nothing of the record to open: the record follows the tabs from here.
        self.recorded = None;
        let tab = self.new_tab();
        let at = before
            .and_then(|before| self.open.iter().position(|open| open.tab == before))
            .unwrap_or(self.open.len());
        self.open.insert(
            at,
            OpenTab {
                tab,
                folder: folder.to_path_buf(),
            },
        );
        self.save();
        ProjectTab::New { tab }
    }

    /// The Project at `folder`, as opening it gives it, opened from `spelled`, its folder as the
    /// caller wrote it. A tab that shows `spelled`, as one reopened from a record that spells the
    /// folder otherwise, shows `folder` from now on, even when another tab shows `folder` already:
    /// the next start opens the two as one.
    /// The start never looks at the recorded folders, so a folder that does not answer holds up no
    /// tab: each tab learns its Project's folder as its Project opens.
    pub fn opened(&mut self, spelled: &Path, folder: &Path) {
        if spelled == folder {
            return;
        }
        let Some(open) = self.open.iter_mut().find(|open| open.folder == spelled) else {
            return;
        };
        open.folder = folder.to_path_buf();
        self.save();
    }

    /// Whether a tab shows the Project at `folder`.
    pub fn shows(&self, folder: &Path) -> bool {
        self.open.iter().any(|open| open.folder == folder)
    }

    /// Takes `tab` as the one in front.
    pub fn in_front(&mut self, tab: u64) {
        if self.front != Some(tab) && self.open.iter().any(|open| open.tab == tab) {
            self.front = Some(tab);
            self.save();
        }
    }

    /// Forgets `tab`, which closed.
    pub fn closed(&mut self, tab: u64) {
        self.open.retain(|open| open.tab != tab);
        if self.front == Some(tab) {
            self.front = None;
        }
        self.save();
    }

    /// The window is closing, and closes each tab: the record keeps the tabs open now.
    pub fn window_closing(&mut self) {
        self.save();
        self.window_closing = true;
    }

    /// The window stays open, as a tab stayed while it closed: the record follows the tabs again,
    /// without those that closed meanwhile.
    pub fn window_stays(&mut self) {
        self.window_closing = false;
        self.save();
    }

    fn new_tab(&mut self) -> u64 {
        self.created += 1;
        self.created
    }

    /// Records the open tabs, unless the window is closing. Best-effort: a record that cannot be
    /// saved never stops a tab from opening or closing, and the next start opens what it held.
    fn save(&self) {
        if self.window_closing {
            return;
        }
        let front = self
            .front
            .and_then(|front| self.open.iter().find(|open| open.tab == front))
            .map(|open| open.folder.clone());
        let record = Record {
            tabs: self.open.iter().map(|open| open.folder.clone()).collect(),
            front,
        };
        if let Ok(json) = serde_json::to_vec_pretty(&record) {
            let _ = write_at_once(&self.file, &json);
        }
    }
}
