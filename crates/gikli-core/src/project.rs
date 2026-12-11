//! The project registry: the Repositories registered in each Project and the ones the user chose
//! to ignore, kept as JSON in one file, and the search for Repositories inside a Project's folder.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// What gikli remembers about every Project it opened, by folder.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct ProjectRegistry {
    projects: BTreeMap<PathBuf, RememberedProject>,
}

/// What gikli remembers about one Project.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct RememberedProject {
    /// The roots of the Repositories registered in the Project.
    pub repositories: BTreeSet<PathBuf>,
    /// The roots of the Repositories found in the Project that the user chose not to add.
    pub ignored: BTreeSet<PathBuf>,
    /// When the Project last opened in a tab, in milliseconds since the Unix epoch. None for a
    /// Project remembered from before gikli kept it, until it opens again.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_opened: Option<u64>,
    /// Whether the user took the Project out of the Recent Projects. Opening it again brings it
    /// back.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub out_of_recent: bool,
    /// Whether the Project is remembered only for its openings: its folder was in no Repository
    /// when it opened, and the user has added or ignored none, so its next opening is still the
    /// first, which registers the Repository the folder is in by then.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub awaits_registration: bool,
}

impl RememberedProject {
    /// What gikli remembers about a Project it opens for the first time: the Repository its
    /// folder is in, at `toplevel`, is registered.
    pub fn first_open(toplevel: Option<&PathBuf>) -> Self {
        let repositories: BTreeSet<PathBuf> = toplevel.into_iter().cloned().collect();
        Self {
            awaits_registration: repositories.is_empty(),
            repositories,
            ..Self::default()
        }
    }
}

impl ProjectRegistry {
    /// Reads the registry in `file`. A missing or unreadable file gives an empty registry, so
    /// gikli always starts.
    pub fn load(file: &Path) -> Self {
        fs::read(file)
            .ok()
            .and_then(|json| serde_json::from_slice(&json).ok())
            .unwrap_or_default()
    }

    /// Writes the registry to `file`, creating its folder. The file is replaced at once, so a
    /// crash while writing leaves the previous registry.
    pub fn save(&self, file: &Path) -> io::Result<()> {
        let json = serde_json::to_vec_pretty(self).map_err(io::Error::other)?;
        write_at_once(file, &json)
    }

    /// What gikli remembers about the Project at `folder`, if it opened it before, beyond when.
    pub fn remembered(&self, folder: &Path) -> Option<&RememberedProject> {
        self.projects
            .get(folder)
            .filter(|remembered| !remembered.awaits_registration)
    }

    /// Remembers the Repositories of `project` for the Project at `folder`. When it opened and
    /// whether it is among the Recent Projects stay as they were: only opening it and taking it
    /// out change them.
    pub fn remember(&mut self, folder: PathBuf, mut project: RememberedProject) {
        if let Some(known) = self.projects.get(&folder) {
            project.last_opened = known.last_opened;
            project.out_of_recent = known.out_of_recent;
        }
        self.projects.insert(folder, project);
    }

    /// Records that the Project at `folder`, of which gikli remembers `project` unless it knows
    /// more already, opened at `now` (milliseconds since the Unix epoch): it comes first among the
    /// Recent Projects, back among them if the user took it out. Each opening comes after every
    /// one before it, even when the clock says otherwise.
    pub fn opened(&mut self, folder: PathBuf, project: RememberedProject, now: u64) {
        let latest = self
            .projects
            .values()
            .filter_map(|remembered| remembered.last_opened)
            .max();
        let at = latest.map_or(now, |latest| now.max(latest + 1));
        let remembered = self
            .projects
            .entry(folder)
            .or_insert_with(|| project.clone());
        if remembered.awaits_registration {
            remembered.repositories = project.repositories;
            remembered.awaits_registration = project.awaits_registration;
        }
        remembered.last_opened = Some(at);
        remembered.out_of_recent = false;
    }

    /// Takes the Project at `folder` out of the Recent Projects, until it opens again. False when
    /// it was not among them, so nothing changed.
    pub fn take_out_of_recent(&mut self, folder: &Path) -> bool {
        match self.projects.get_mut(folder) {
            Some(remembered) if !remembered.out_of_recent && remembered.last_opened.is_some() => {
                remembered.out_of_recent = true;
                true
            }
            _ => false,
        }
    }

    /// The folders of the Recent Projects, the one opened last first: every Project that opened
    /// since gikli keeps when, and that the user did not take out.
    pub fn recent(&self) -> Vec<PathBuf> {
        let mut recent: Vec<(u64, &PathBuf)> = self
            .projects
            .iter()
            .filter(|(_, remembered)| !remembered.out_of_recent)
            .filter_map(|(folder, remembered)| Some((remembered.last_opened?, folder)))
            .collect();
        recent.sort_by_key(|&(opened, _)| std::cmp::Reverse(opened));
        recent
            .into_iter()
            .map(|(_, folder)| folder.clone())
            .collect()
    }
}

/// Writes `contents` to `file`, creating its folder. The file is replaced at once, so a crash while
/// writing leaves what it held before.
pub(crate) fn write_at_once(file: &Path, contents: &[u8]) -> io::Result<()> {
    if let Some(folder) = file.parent() {
        fs::create_dir_all(folder)?;
    }
    let mut partial = file.as_os_str().to_owned();
    partial.push(".partial");
    let partial = PathBuf::from(partial);
    fs::write(&partial, contents)?;
    fs::rename(&partial, file)
}

/// Takes `file` away and returns what it held, so that one taker alone gets it, even when another
/// one in this process or another takes it at the same time. None when there is no file, or it
/// cannot be read.
pub(crate) fn take_once(file: &Path) -> Option<Vec<u8>> {
    let mut taken = file.as_os_str().to_owned();
    taken.push(format!(".taken-{}", std::process::id()));
    let taken = PathBuf::from(taken);
    // Renaming is what one taker alone gets to do.
    fs::rename(file, &taken).ok()?;
    let contents = fs::read(&taken);
    // A file that cannot be removed lies where no taker looks.
    let _ = fs::remove_file(&taken);
    contents.ok()
}

/// The folders below `folder` that hold a `.git` entry, so may be the roots of Repositories,
/// ordered by path. Links are not followed, so a link to a folder above cannot loop.
pub(crate) fn nested_candidates(folder: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut pending = vec![folder.to_path_buf()];
    while let Some(current) = pending.pop() {
        let Ok(entries) = fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            let is_folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
            if !is_folder || entry.file_name() == ".git" {
                continue;
            }
            let path = entry.path();
            if path.join(".git").symlink_metadata().is_ok() {
                found.push(path.clone());
            }
            pending.push(path);
        }
    }
    found.sort();
    found
}
