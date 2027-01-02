//! The diff model: a changed file against HEAD, as the side-by-side view shows it.
//!
//! git compares the two versions (ADR-0001), so what git takes for a change, and only that, is a
//! difference: a line ending `core.autocrlf` converts is none. The texts have `\n` between lines
//! whatever the file holds, so the view can count lines as git does.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Component, Path, PathBuf};

use serde::Serialize;

use crate::git::{GitRunner, Invocation};
use crate::{
    ChangeSet, Failure, Repository, Settings, StagingSide, details, failure_of, git_failed_to_start,
};

/// A changed file, compared with its version in HEAD, or with the index on a side of Staging mode.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub repository: Repository,
    /// The file's path relative to the Repository root, with `/` between folders.
    pub path: PathBuf,
    /// The path in HEAD the file was moved or copied from, for a renamed or copied file: the head
    /// side is the file at this path.
    pub original_path: Option<PathBuf>,
    /// Which comparison of Staging mode this is, or None when it compares HEAD with the file on
    /// disk. On [`StagingSide::Staged`] the head side is HEAD and the local side the index, and on
    /// [`StagingSide::Unstaged`] the head side is the index and the local side the file on disk.
    pub side: Option<StagingSide>,
    /// The file before this one in the changes view, as the user arranged it.
    pub previous_file: Option<PathBuf>,
    /// The file after this one in the changes view, as the user arranged it.
    pub next_file: Option<PathBuf>,
    /// The file the review moves on to from the last difference of this one, when it moves on.
    pub after_last_difference: Option<PathBuf>,
    pub content: DiffContent,
}

/// What the view can show of a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DiffContent {
    Text(TextDiff),
    /// A binary file, which the view shows without a text diff.
    Binary,
    /// A submodule or a nested Repository, which the view shows without a text diff: git compares
    /// those by commit.
    Folder,
}

/// The two versions of a text file and where they differ. [`FileDiff::side`] says what each side
/// holds on a side of Staging mode.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextDiff {
    /// The older version: the file in HEAD, or None when HEAD does not have it.
    pub head: Option<String>,
    /// The newer version: the file on disk, or None when there is none.
    pub local: Option<String>,
    /// Identifies what is on disk, for saving over it: see [`crate::Gikli::save_local_file`]. Empty
    /// when the local side is the index, which is not saved over.
    pub local_version: String,
    /// Why the local side cannot be edited, when it cannot.
    pub local_read_only: Option<LocalReadOnly>,
    /// Where the two sides differ, from the top of the file down.
    pub differences: Vec<Difference>,
    /// The unchanged lines the view hides, with [`CONTEXT_LINES`] lines left around each
    /// difference, from the top of the file down. Nothing is hidden without differences.
    pub collapsed: Vec<UnchangedRegion>,
    /// The lines of the local side that hold a conflict, each from the `<<<<<<<` line git wrote
    /// to its `>>>>>>>` line, from the top of the file down. The markers are as long as the file's
    /// `conflict-marker-size` attribute said when git wrote them, or 7. Empty unless the file is
    /// in conflict.
    pub conflicts: Vec<LineRange>,
}

/// Why the local side of a diff cannot be edited.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LocalReadOnly {
    /// The user turned editing off in the settings.
    TurnedOff,
    /// There is no file on disk.
    NoLocalFile,
    /// The file is not UTF-8, so what the view shows of it is not what it holds.
    NotUtf8,
    /// The file is a symbolic link, and the view shows where it points.
    SymbolicLink,
    /// This side is the git index, and a diff writes only to the file on disk.
    Index,
    /// This side is the file in a commit, which stays as it is.
    Revision,
    /// The diff compares with a stash, and shows the file on disk without saving it.
    Stash,
}

/// What a commit changed in one file, against its first parent: the older side is the file in the
/// parent, at the path it had there, and the newer side the file in the commit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionFileDiff {
    pub repository: Repository,
    /// The full hash of the commit.
    pub revision: String,
    /// The full hash of its first parent, or None for a commit with no parent.
    pub parent: Option<String>,
    /// The file's path in the commit, relative to the Repository root, with `/` between folders.
    pub path: PathBuf,
    /// The path the file had in the parent, for a commit that renamed or copied it: the older side
    /// is the file at this path.
    pub original_path: Option<PathBuf>,
    /// The file in the parent as [`TextDiff::head`], and in the commit as [`TextDiff::local`],
    /// which is read-only.
    pub content: DiffContent,
}

/// Unchanged lines, the same on both sides, and in the same number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnchangedRegion {
    pub head: LineRange,
    pub local: LineRange,
}

/// How many unchanged lines the view shows next to a difference.
const CONTEXT_LINES: usize = 4;

/// Hiding fewer lines than this would save nothing: the marker that says so takes a line too.
const FEWEST_COLLAPSED_LINES: usize = 2;

/// Lines that differ between the two sides. A side without lines here shows where the lines of
/// the other side would go.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Difference {
    pub head: LineRange,
    pub local: LineRange,
}

/// The lines from `start` up to, and not including, `end`, counted from 0.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LineRange {
    pub start: usize,
    pub end: usize,
}

/// Reads the diff of the file at `path` in `changes`, the changes of its Repository as they are
/// now, which tell where a moved file came from.
pub(crate) fn read(
    runner: &GitRunner,
    changes: &ChangeSet,
    path: &str,
    settings: &Settings,
) -> Result<FileDiff, Failure> {
    let original_path = changes.original_path_of(Path::new(path));
    let head_path = head_path_of(path, original_path.as_deref());
    let file = ComparedFile::new(runner, changes, path, &head_path);
    let content = file.working_tree_against_head(settings)?;
    let neighbors = changes.neighbors_of(Path::new(path), settings.change_grouping);
    file_diff(
        changes,
        &file,
        original_path,
        None,
        content,
        neighbors,
        settings,
    )
}

/// Reads the diff of the file at `path` in `changes` on `side` of the index. A conflicted file is
/// compared with HEAD, as the index holds no one version of it to compare with.
pub(crate) fn read_side(
    runner: &GitRunner,
    changes: &ChangeSet,
    path: &str,
    side: StagingSide,
    settings: &Settings,
) -> Result<FileDiff, Failure> {
    let neighbors = changes.neighbors_on_side(Path::new(path), side, settings.change_grouping);
    if side == StagingSide::Unstaged && changes.is_conflicted(Path::new(path)) {
        let file = ComparedFile::new(runner, changes, path, path);
        let content = file.working_tree_against_head(settings)?;
        return file_diff(changes, &file, None, None, content, neighbors, settings);
    }
    let original_path = match side {
        StagingSide::Staged => changes.staged_original_path_of(Path::new(path)),
        StagingSide::Unstaged => None,
    };
    let head_path = head_path_of(path, original_path.as_deref());
    let file = ComparedFile::new(runner, changes, path, &head_path);
    let content = match side {
        StagingSide::Staged => file.index_against_head()?,
        StagingSide::Unstaged => file.working_tree_against_index(settings)?,
    };
    file_diff(
        changes,
        &file,
        original_path,
        Some(side),
        content,
        neighbors,
        settings,
    )
}

/// Reads what the commit `revision` names in `repository` changed in the file at `path`, against
/// its first parent.
pub(crate) fn read_revision(
    runner: &GitRunner,
    repository: &Repository,
    revision: &str,
    path: &str,
) -> Result<RevisionFileDiff, Failure> {
    let hash = details::resolve(runner, repository, revision)?;
    let parent = details::parents_of(runner, repository, &hash)?
        .into_iter()
        .next();
    let original_path = details::changed_files(runner, repository, parent.as_deref(), &hash)?
        .into_iter()
        .find(|change| change.path == Path::new(path))
        .and_then(|change| change.original_path);
    let content = stored_against_parent(
        runner,
        repository,
        &hash,
        parent.as_deref(),
        path,
        original_path.as_deref(),
    )?;
    Ok(RevisionFileDiff {
        repository: repository.clone(),
        revision: hash,
        parent,
        path: PathBuf::from(path),
        original_path,
        content,
    })
}

/// What the commit `hash` of `repository`, such as a commit of a stash, holds at `path`, against
/// the file at `path` on disk. Neither side can be edited.
pub(crate) fn stored_against_working_tree(
    runner: &GitRunner,
    repository: &Repository,
    hash: &str,
    path: &str,
) -> Result<DiffContent, Failure> {
    let file = ComparedFile {
        runner,
        root: &repository.root,
        path,
        head_path: path,
    };
    file.revision_against_working_tree(hash)
}

/// What the commit `hash` of `repository`, such as a commit of a stash, holds at `path`, against
/// what `parent` holds at `original_path`, or at `path` when the file did not move. Without a
/// parent, the file is new. The commit's side is read-only.
pub(crate) fn stored_against_parent(
    runner: &GitRunner,
    repository: &Repository,
    hash: &str,
    parent: Option<&str>,
    path: &str,
    original_path: Option<&Path>,
) -> Result<DiffContent, Failure> {
    let older_path = head_path_of(path, original_path);
    let file = ComparedFile {
        runner,
        root: &repository.root,
        path,
        head_path: &older_path,
    };
    file.revision_against_parent(hash, parent)
}

/// Where HEAD has the file at `path`, which was moved from `original_path` if it was.
fn head_path_of(path: &str, original_path: Option<&Path>) -> String {
    match original_path {
        Some(original) => original.to_string_lossy().into_owned(),
        None => path.to_owned(),
    }
}

fn file_diff(
    changes: &ChangeSet,
    file: &ComparedFile,
    original_path: Option<PathBuf>,
    side: Option<StagingSide>,
    mut content: DiffContent,
    (previous_file, next_file): (Option<PathBuf>, Option<PathBuf>),
    settings: &Settings,
) -> Result<FileDiff, Failure> {
    let path = file.path;
    if let DiffContent::Text(text) = &mut content
        && changes.is_conflicted(Path::new(path))
    {
        if let Some(local) = &text.local {
            text.conflicts = file.conflicts_in(local)?;
        }
        // Each side of a conflict is read whole: the side that matches HEAD is not hidden as unchanged.
        let conflicts = &text.conflicts;
        text.collapsed.retain(|region| {
            conflicts
                .iter()
                .all(|block| region.local.end <= block.start || block.end <= region.local.start)
        });
    }
    Ok(FileDiff {
        repository: changes.repository.clone(),
        path: PathBuf::from(path),
        original_path,
        side,
        after_last_difference: next_file
            .clone()
            .filter(|_| settings.go_to_next_file_after_last_change),
        previous_file,
        next_file,
        content,
    })
}

/// Writes `text`, which has `\n` between lines, as the file at `path` in `root`, when what is there
/// is still what `version` identifies. The lines keep the line endings they have in the file.
pub(crate) fn save(
    root: &Path,
    path: &str,
    text: &str,
    version: &str,
    editable: bool,
) -> Result<(), Failure> {
    let as_path = || PathBuf::from(path);
    let inside_root = Path::new(path)
        .components()
        .all(|part| matches!(part, Component::Normal(_)));
    if !inside_root {
        return Err(Failure::LocalSideNotEditable { path: as_path() });
    }
    let local = LocalFile::read(root, path)?;
    if local.version() != version {
        return Err(Failure::LocalFileChanged { path: as_path() });
    }
    let bytes = match (&local, local.read_only(editable)) {
        (LocalFile::File(bytes), None) if !bytes.contains(&0) => bytes,
        _ => return Err(Failure::LocalSideNotEditable { path: as_path() }),
    };
    std::fs::write(root.join(path), with_line_endings_of(bytes, text)).map_err(|error| {
        Failure::LocalFileNotSaved {
            path: as_path(),
            message: error.to_string(),
        }
    })
}

/// `text`, with `\n` between lines, with the line endings of `file`: the unchanged lines at its top
/// and bottom keep theirs, and the lines between get the one most of the file has.
fn with_line_endings_of(file: &[u8], text: &str) -> Vec<u8> {
    let old: Vec<&[u8]> = file.split(|byte| *byte == b'\n').collect();
    let new: Vec<&[u8]> = text.as_bytes().split(|byte| *byte == b'\n').collect();
    // What follows the last line ending has no ending of its own.
    let old_lines = &old[..old.len() - 1];
    let is_crlf = |line: &[u8]| line.ends_with(b"\r");
    let crlf_lines = old_lines.iter().filter(|line| is_crlf(line)).count();
    let most_are_crlf = crlf_lines * 2 > old_lines.len();
    let same_line =
        |(old, new): &(&&[u8], &&[u8])| old == new || old.strip_suffix(b"\r") == Some(**new);
    let same_at_top = old.iter().zip(&new).take_while(same_line).count();
    let same_at_bottom = old
        .iter()
        .rev()
        .zip(new.iter().rev())
        .take(old.len().min(new.len()) - same_at_top)
        .take_while(same_line)
        .count();
    let mut written = Vec::with_capacity(text.len());
    for (index, line) in new.iter().enumerate() {
        written.extend_from_slice(line);
        let from_bottom = new.len() - 1 - index;
        if from_bottom == 0 {
            break;
        }
        let same_line_in_file = if index < same_at_top {
            Some(index)
        } else if from_bottom < same_at_bottom {
            Some(old.len() - 1 - from_bottom)
        } else {
            None
        };
        let crlf = same_line_in_file
            .and_then(|place| old_lines.get(place))
            .map_or(most_are_crlf, |line| is_crlf(line));
        written.extend_from_slice(if crlf { b"\r\n" } else { b"\n" });
    }
    written
}

/// The file at a path on disk, as git sees it.
enum LocalFile {
    Missing,
    Folder,
    /// The bytes of a file.
    File(Vec<u8>),
    /// The target of a symbolic link, which is what git compares.
    Link(Vec<u8>),
}

impl LocalFile {
    fn read(root: &Path, path: &str) -> Result<Self, Failure> {
        let full_path = root.join(path);
        let read = || -> std::io::Result<Self> {
            let file_type = std::fs::symlink_metadata(&full_path)?.file_type();
            Ok(if file_type.is_dir() {
                Self::Folder
            } else if file_type.is_symlink() {
                let target = std::fs::read_link(&full_path)?;
                Self::Link(target.to_string_lossy().into_owned().into_bytes())
            } else {
                Self::File(std::fs::read(&full_path)?)
            })
        };
        match read() {
            Ok(local) => Ok(local),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Self::Missing),
            Err(error) => Err(Failure::LocalFileUnreadable {
                path: PathBuf::from(path),
                message: error.to_string(),
            }),
        }
    }

    fn is_folder(&self) -> bool {
        matches!(self, Self::Folder)
    }

    /// Why the user cannot edit this file, when `editable` is what the settings say.
    fn read_only(&self, editable: bool) -> Option<LocalReadOnly> {
        match self {
            Self::Missing | Self::Folder => Some(LocalReadOnly::NoLocalFile),
            Self::Link(_) => Some(LocalReadOnly::SymbolicLink),
            Self::File(bytes) if std::str::from_utf8(bytes).is_err() => {
                Some(LocalReadOnly::NotUtf8)
            }
            Self::File(_) if !editable => Some(LocalReadOnly::TurnedOff),
            Self::File(_) => None,
        }
    }

    /// Identifies what is on disk, so that a save can tell it is still what the user saw. It only
    /// has to last while gikli runs.
    fn version(&self) -> String {
        let mut hasher = DefaultHasher::new();
        match self {
            Self::Missing | Self::Folder => "missing".hash(&mut hasher),
            Self::File(bytes) => bytes.hash(&mut hasher),
            Self::Link(target) => ("link", target).hash(&mut hasher),
        }
        format!("{:016x}", hasher.finish())
    }

    /// What git compares, when there is something to compare.
    fn bytes(&self) -> Option<&[u8]> {
        match self {
            Self::File(bytes) | Self::Link(bytes) => Some(bytes),
            Self::Missing | Self::Folder => None,
        }
    }
}

/// The options of `git diff` and `git show` that compare two versions of one file. git's settings
/// for how a diff looks, or for a program to make it, such as `diff.context` or `diff.external`,
/// have no say. `diff.algorithm` does: it only changes which lines git pairs, and that is the
/// user's to choose.
const DIFF_OPTIONS: &[&str] = &[
    "--numstat",
    "--patch",
    "--unified=0",
    "--inter-hunk-context=0",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
];

/// What git says of two versions of a file.
struct Comparison {
    binary: bool,
    differences: Vec<Difference>,
}

impl Comparison {
    /// What there is to say of a file that is on neither side.
    fn of_nothing() -> Self {
        Self {
            binary: false,
            differences: Vec::new(),
        }
    }
}

/// A file to compare: its place on disk and in the index, and its place in HEAD, which differs for
/// a moved file.
struct ComparedFile<'a> {
    runner: &'a GitRunner,
    root: &'a Path,
    path: &'a str,
    head_path: &'a str,
}

impl<'a> ComparedFile<'a> {
    fn new(
        runner: &'a GitRunner,
        changes: &'a ChangeSet,
        path: &'a str,
        head_path: &'a str,
    ) -> Self {
        Self {
            runner,
            root: &changes.repository.root,
            path,
            head_path,
        }
    }

    /// What the view shows of the file on disk against HEAD.
    fn working_tree_against_head(&self, settings: &Settings) -> Result<DiffContent, Failure> {
        let head = self.head_entry()?;
        let local = LocalFile::read(self.root, self.path)?;
        if local.is_folder() || head.as_ref().is_some_and(StoredEntry::is_folder) {
            return Ok(DiffContent::Folder);
        }
        let comparison = self.compare(head.is_some(), local.bytes().is_some())?;
        self.content(
            &comparison,
            head.as_ref(),
            local.bytes(),
            local.version(),
            local.read_only(settings.diff_local_side_editable),
        )
    }

    /// What the view shows of the index against HEAD. The index is read-only here.
    fn index_against_head(&self) -> Result<DiffContent, Failure> {
        let head = self.head_entry()?;
        let index = self.index_entry()?;
        if [&head, &index]
            .into_iter()
            .flatten()
            .any(StoredEntry::is_folder)
        {
            return Ok(DiffContent::Folder);
        }
        let comparison = self.compare_staged(head.is_some(), index.is_some())?;
        let index_bytes = match &index {
            Some(entry) => Some(self.read_blob(&entry.id)?),
            None => None,
        };
        self.content(
            &comparison,
            head.as_ref(),
            index_bytes.as_deref(),
            String::new(),
            Some(LocalReadOnly::Index),
        )
    }

    /// What the view shows of the file on disk against the index.
    fn working_tree_against_index(&self, settings: &Settings) -> Result<DiffContent, Failure> {
        let index = self.index_entry()?;
        let local = LocalFile::read(self.root, self.path)?;
        if local.is_folder() || index.as_ref().is_some_and(StoredEntry::is_folder) {
            return Ok(DiffContent::Folder);
        }
        let comparison = self.compare_unstaged(index.is_some(), local.bytes().is_some())?;
        self.content(
            &comparison,
            index.as_ref(),
            local.bytes(),
            local.version(),
            local.read_only(settings.diff_local_side_editable),
        )
    }

    /// What the view shows of the file in the commit `hash` against the file in `parent`, at its
    /// head path there. The commit's side is read-only.
    fn revision_against_parent(
        &self,
        hash: &str,
        parent: Option<&str>,
    ) -> Result<DiffContent, Failure> {
        let older = match parent {
            Some(parent) => self.entry_in(parent, self.head_path)?,
            None => None,
        };
        let newer = self.entry_in(hash, self.path)?;
        if [&older, &newer]
            .into_iter()
            .flatten()
            .any(StoredEntry::is_folder)
        {
            return Ok(DiffContent::Folder);
        }
        let comparison = match (parent, &older, &newer) {
            (_, None, None) => Comparison::of_nothing(),
            // Two blobs, as one path in both commits would not find a moved file.
            (Some(parent), Some(_), Some(_)) => {
                let older_blob = format!("{parent}:{}", self.head_path);
                let newer_blob = format!("{hash}:{}", self.path);
                self.compare_targets(&[&older_blob, &newer_blob])?
            }
            // The commit added or deleted the file, against its first parent or, without one,
            // against nothing, which `show` compares a commit with no parent to.
            _ => {
                let present = if newer.is_some() {
                    self.path
                } else {
                    self.head_path
                };
                let mut args = vec![
                    "--literal-pathspecs",
                    "show",
                    "--format=",
                    "--diff-merges=first-parent",
                ];
                args.extend(DIFF_OPTIONS);
                args.extend([hash, "--", present]);
                self.compare_args(&args)?
            }
        };
        let newer_bytes = match &newer {
            Some(entry) => Some(self.read_blob(&entry.id)?),
            None => None,
        };
        self.content(
            &comparison,
            older.as_ref(),
            newer_bytes.as_deref(),
            String::new(),
            Some(LocalReadOnly::Revision),
        )
    }

    /// What the view shows of the file in the commit `hash`, the older side, against the file on
    /// disk. Neither side is edited here.
    fn revision_against_working_tree(&self, hash: &str) -> Result<DiffContent, Failure> {
        let stored = self.entry_in(hash, self.path)?;
        let local = LocalFile::read(self.root, self.path)?;
        if local.is_folder() || stored.as_ref().is_some_and(StoredEntry::is_folder) {
            return Ok(DiffContent::Folder);
        }
        let stored_blob = format!("{hash}:{}", self.path);
        let targets: &[&str] = match (stored.is_some(), local.bytes().is_some()) {
            // A blob against a file, which git converts as it does for any comparison with a
            // commit.
            (true, true) => &[&stored_blob, "--", self.path],
            (true, false) => &[hash, "--", self.path],
            (false, true) => &["--no-index", "--", "/dev/null", self.path],
            (false, false) => &[],
        };
        let comparison = if targets.is_empty() {
            Comparison::of_nothing()
        } else {
            self.compare_targets(targets)?
        };
        self.content(
            &comparison,
            stored.as_ref(),
            local.bytes(),
            local.version(),
            Some(LocalReadOnly::Stash),
        )
    }

    /// What the view shows of this file, from what `comparison` says, with `older` what the older
    /// side has of it, `newer` what the newer side holds, `local_version` what identifies that, and
    /// `local_read_only` why it cannot be edited.
    fn content(
        &self,
        comparison: &Comparison,
        older: Option<&StoredEntry>,
        newer: Option<&[u8]>,
        local_version: String,
        local_read_only: Option<LocalReadOnly>,
    ) -> Result<DiffContent, Failure> {
        if comparison.binary {
            return Ok(DiffContent::Binary);
        }
        let older_bytes = match older {
            Some(entry) => Some(self.read_blob(&entry.id)?),
            None => None,
        };
        if [older_bytes.as_deref(), newer]
            .into_iter()
            .flatten()
            .any(|bytes| bytes.contains(&0))
        {
            return Ok(DiffContent::Binary);
        }
        let head = older_bytes.as_deref().map(shown_text);
        let local = newer.map(shown_text);
        let collapsed = collapsed_regions(
            &comparison.differences,
            line_count(head.as_deref()),
            line_count(local.as_deref()),
        );
        Ok(DiffContent::Text(TextDiff {
            head,
            local,
            local_version,
            local_read_only,
            differences: comparison.differences.clone(),
            collapsed,
            conflicts: Vec::new(),
        }))
    }

    /// Has git compare the file in HEAD, when `in_head`, with the one on disk, when `on_disk`.
    fn compare(&self, in_head: bool, on_disk: bool) -> Result<Comparison, Failure> {
        let head_blob = format!("HEAD:{}", self.head_path);
        let targets: &[&str] = match (in_head, on_disk) {
            // A blob against a file, as `HEAD -- path` would not find a moved file. git converts
            // the file as it does for any comparison with HEAD.
            (true, true) => &[&head_blob, "--", self.path],
            (true, false) => &["HEAD", "--", self.head_path],
            // HEAD has no such file, and may have nothing at all.
            (false, true) => &["--no-index", "--", "/dev/null", self.path],
            (false, false) => return Ok(Comparison::of_nothing()),
        };
        self.compare_targets(targets)
    }

    /// Has git compare the file in HEAD, when `in_head`, with the one in the index, when `in_index`.
    fn compare_staged(&self, in_head: bool, in_index: bool) -> Result<Comparison, Failure> {
        if !in_head && !in_index {
            return Ok(Comparison::of_nothing());
        }
        let head_blob = format!("HEAD:{}", self.head_path);
        let index_blob = format!(":0:{}", self.path);
        let targets: &[&str] = if in_head && in_index && self.head_path != self.path {
            // Two blobs, as `--cached -- path` would not find a moved file.
            &[&head_blob, &index_blob]
        } else {
            // Without naming HEAD, which a Repository with no commits does not have.
            &["--cached", "--", self.path]
        };
        self.compare_targets(targets)
    }

    /// Has git compare the file in the index, when `in_index`, with the one on disk, when `on_disk`.
    fn compare_unstaged(&self, in_index: bool, on_disk: bool) -> Result<Comparison, Failure> {
        let targets: &[&str] = match (in_index, on_disk) {
            (true, _) => &["--", self.path],
            (false, true) => &["--no-index", "--", "/dev/null", self.path],
            (false, false) => return Ok(Comparison::of_nothing()),
        };
        self.compare_targets(targets)
    }

    fn compare_targets(&self, targets: &[&str]) -> Result<Comparison, Failure> {
        let mut args = vec!["--literal-pathspecs", "diff"];
        args.extend(DIFF_OPTIONS);
        args.extend(targets);
        self.compare_args(&args)
    }

    /// Has git compare what `args`, the arguments after `git`, name.
    fn compare_args(&self, args: &[&str]) -> Result<Comparison, Failure> {
        // With `--no-index`, git says the files differ by failing, and writes the difference.
        let invocation = self
            .runner
            .ask_when(self.root, args, |code, stdout, _| {
                code == 1 && !stdout.is_empty()
            })
            .map_err(git_failed_to_start)?;
        if !invocation.success && invocation.stdout.is_empty() {
            return Err(self.unreadable(&invocation));
        }
        Ok(Comparison {
            // The first line of `--numstat`, which counts no lines in a binary file.
            binary: invocation.stdout.starts_with(b"-\t-\t"),
            differences: parse_differences(&invocation.stdout),
        })
    }

    /// The conflict blocks git wrote into `local`, what this file holds, with markers as long as
    /// its `conflict-marker-size` attribute said then.
    fn conflicts_in(&self, local: &str) -> Result<Vec<LineRange>, Failure> {
        let on_disk = self.marker_size_attribute(&[])?;
        if !on_disk.success {
            return Err(self.unreadable(&on_disk));
        }
        let on_disk = marker_size(&on_disk.stdout);
        // git reads the attributes before it brings in the other side, which may change them. HEAD
        // still has the ones from then, unless they were not committed, which the disk covers.
        // git before 2.40 cannot read those of a commit: there the default size stands in for a
        // size the other side added.
        let in_head = self.marker_size_attribute(&["--source=HEAD"])?;
        let sizes = if in_head.success {
            [marker_size(&in_head.stdout), on_disk]
        } else {
            [on_disk, DEFAULT_CONFLICT_MARKER_SIZE]
        };
        Ok(sizes
            .into_iter()
            .map(|size| conflict_blocks(local, size))
            .find(|blocks| !blocks.is_empty())
            .unwrap_or_default())
    }

    /// Asks git for the `conflict-marker-size` attribute of this file, where `options` say.
    fn marker_size_attribute(&self, options: &[&str]) -> Result<Invocation, Failure> {
        let mut args = vec!["check-attr", "-z"];
        args.extend(options);
        args.extend(["conflict-marker-size", "--", self.path]);
        // git cannot read the attributes of a commit before 2.40, which it says with 129, nor of a
        // HEAD with no commit, with 128.
        self.ask(&args, if options.is_empty() { &[] } else { &[128, 129] })
    }

    /// What the index has of this file, if anything.
    fn index_entry(&self) -> Result<Option<StoredEntry>, Failure> {
        let invocation = self.run(&[
            "--literal-pathspecs",
            "ls-files",
            "--stage",
            "-z",
            "--",
            self.path,
        ])?;
        if !invocation.success {
            return Err(self.unreadable(&invocation));
        }
        // `mode id stage`, a tab, and the path. A folder with the name of this file matches too.
        let entry = invocation.stdout.split(|byte| *byte == 0).find_map(|line| {
            let tab = line.iter().position(|byte| *byte == b'\t')?;
            (&line[tab + 1..] == self.path.as_bytes()).then_some(&line[..tab])
        });
        let mut fields = entry.unwrap_or_default().split(|byte| *byte == b' ');
        let (Some(mode), Some(id)) = (fields.next(), fields.next()) else {
            return Ok(None);
        };
        Ok(Some(StoredEntry {
            mode: mode.to_vec(),
            id: String::from_utf8_lossy(id).into_owned(),
        }))
    }

    /// What HEAD has of this file, if anything. A Repository with no commits has nothing.
    fn head_entry(&self) -> Result<Option<StoredEntry>, Failure> {
        if !self
            .ask(&["rev-parse", "--verify", "--quiet", "HEAD"], &[1])?
            .success
        {
            return Ok(None);
        }
        self.entry_in("HEAD", self.head_path)
    }

    /// What the commit `revision` has at `path`, if anything.
    fn entry_in(&self, revision: &str, path: &str) -> Result<Option<StoredEntry>, Failure> {
        let invocation = self.run(&[
            "--literal-pathspecs",
            "ls-tree",
            "-z",
            "--full-tree",
            revision,
            "--",
            path,
        ])?;
        if !invocation.success {
            return Err(self.unreadable(&invocation));
        }
        // `mode type id`, a tab, and the path.
        let entry = invocation.stdout.split(|byte| *byte == b'\t').next();
        let mut fields = entry.unwrap_or_default().split(|byte| *byte == b' ');
        let (Some(mode), Some(id)) = (fields.next(), fields.nth(1)) else {
            return Ok(None);
        };
        Ok(Some(StoredEntry {
            mode: mode.to_vec(),
            id: String::from_utf8_lossy(id).into_owned(),
        }))
    }

    fn read_blob(&self, id: &str) -> Result<Vec<u8>, Failure> {
        let invocation = self.run(&["cat-file", "blob", id])?;
        if !invocation.success {
            return Err(self.unreadable(&invocation));
        }
        Ok(invocation.stdout)
    }

    fn run(&self, args: &[&str]) -> Result<Invocation, Failure> {
        self.ask(args, &[])
    }

    fn ask(&self, args: &[&str], answers: &'static [i32]) -> Result<Invocation, Failure> {
        self.runner
            .ask(self.root, args, answers)
            .map_err(git_failed_to_start)
    }

    fn unreadable(&self, invocation: &Invocation) -> Failure {
        failure_of(
            self.runner,
            self.root,
            invocation,
            Failure::DiffUnreadable {
                path: PathBuf::from(self.path),
            },
        )
    }
}

/// A file or folder that git stores, in HEAD or in the index.
struct StoredEntry {
    mode: Vec<u8>,
    id: String,
}

impl StoredEntry {
    /// Whether this is a submodule or a folder, not a file.
    fn is_folder(&self) -> bool {
        self.mode == b"160000" || self.mode == b"040000"
    }
}

/// `bytes` as the view shows them, with `\n` between lines.
fn shown_text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).replace("\r\n", "\n")
}

/// How many lines git counts in `text`: a last line without a line ending counts too.
fn line_count(text: Option<&str>) -> usize {
    text.map_or(0, |text| {
        let endings = text.bytes().filter(|byte| *byte == b'\n').count();
        endings + usize::from(!text.is_empty() && !text.ends_with('\n'))
    })
}

/// How long git writes a conflict marker, unless the `conflict-marker-size` attribute says otherwise.
const DEFAULT_CONFLICT_MARKER_SIZE: usize = 7;

/// How long the `conflict-marker-size` attribute in `output`, what `git check-attr -z` says of one
/// file, makes a conflict marker.
fn marker_size(output: &[u8]) -> usize {
    // The path, the attribute and its value, each ended by a NUL.
    let value = output.split(|byte| *byte == 0).nth(2);
    value
        .and_then(|value| std::str::from_utf8(value).ok()?.parse().ok())
        .filter(|size| *size > 0)
        .unwrap_or(DEFAULT_CONFLICT_MARKER_SIZE)
}

/// Whether `line` is a conflict marker of `marker`, as git writes them: `size` times the marker,
/// then the end of the line or a space and what git names that side with.
fn is_marker(line: &str, marker: char, size: usize) -> bool {
    let mut rest = line.chars();
    rest.by_ref()
        .take(size)
        .filter(|found| *found == marker)
        .count()
        == size
        && matches!(rest.next(), None | Some(' '))
}

/// The conflict blocks git wrote into `text` with markers of `size` characters, from the top down:
/// each from its `<` marker to its `>` marker.
fn conflict_blocks(text: &str, size: usize) -> Vec<LineRange> {
    let mut blocks = Vec::new();
    let mut start = None;
    for (index, line) in text.split('\n').enumerate() {
        if is_marker(line, '<', size) {
            start = Some(index);
        } else if is_marker(line, '>', size)
            && let Some(first) = start.take()
        {
            blocks.push(LineRange {
                start: first,
                end: index + 1,
            });
        }
    }
    blocks
}

/// A line on each side, where the same unchanged lines start.
#[derive(Clone, Copy)]
struct SameLine {
    head: usize,
    local: usize,
}

/// What the view hides of the unchanged lines around `differences`, between sides of `head_lines`
/// and `local_lines` lines.
fn collapsed_regions(
    differences: &[Difference],
    head_lines: usize,
    local_lines: usize,
) -> Vec<UnchangedRegion> {
    if differences.is_empty() {
        return Vec::new();
    }
    let mut regions = Vec::new();
    let mut after_last = SameLine { head: 0, local: 0 };
    for (index, difference) in differences.iter().enumerate() {
        let context_above = if index == 0 { 0 } else { CONTEXT_LINES };
        let unchanged = difference.head.start.saturating_sub(after_last.head);
        let hidden = unchanged.saturating_sub(context_above + CONTEXT_LINES);
        regions.extend(region_of(after_last, context_above, hidden));
        after_last = SameLine {
            head: difference.head.end,
            local: difference.local.end,
        };
    }
    let unchanged = head_lines
        .saturating_sub(after_last.head)
        .min(local_lines.saturating_sub(after_last.local));
    regions.extend(region_of(
        after_last,
        CONTEXT_LINES,
        unchanged.saturating_sub(CONTEXT_LINES),
    ));
    regions
}

/// The `hidden` lines after the `context` lines from `start`, when there are enough of them to hide.
fn region_of(start: SameLine, context: usize, hidden: usize) -> Option<UnchangedRegion> {
    let lines_from = |start: usize| LineRange {
        start: start + context,
        end: start + context + hidden,
    };
    (hidden >= FEWEST_COLLAPSED_LINES).then(|| UnchangedRegion {
        head: lines_from(start.head),
        local: lines_from(start.local),
    })
}

/// The differences in the output of `git diff --unified=0`, from its hunk headers. Only a hunk
/// header starts with `@@`: every line of a hunk starts with a marker of its own. A file that
/// became or stopped being a symbolic link comes as a deletion and an addition, both from the top,
/// and that is one difference.
fn parse_differences(output: &[u8]) -> Vec<Difference> {
    let mut file_header: Option<&[u8]> = None;
    let hunks = output
        .split(|byte| *byte == b'\n')
        // The file comes first, in two parts when it changed type. Another header is a file in a
        // folder with its name, which git matches too.
        .take_while(|line| {
            !line.starts_with(b"diff --git ") || *file_header.get_or_insert(line) == *line
        })
        .filter_map(|line| line.strip_prefix(b"@@ -"))
        .filter_map(parse_hunk_header);
    let mut differences: Vec<Difference> = Vec::new();
    for hunk in hunks {
        match differences.last_mut() {
            Some(last) if hunk.head.start < last.head.end || hunk.local.start < last.local.end => {
                last.head = last.head.joined_with(hunk.head);
                last.local = last.local.joined_with(hunk.local);
            }
            _ => differences.push(hunk),
        }
    }
    differences
}

impl LineRange {
    /// The lines from the first of either range to the last of either.
    fn joined_with(self, other: Self) -> Self {
        Self {
            start: self.start.min(other.start),
            end: self.end.max(other.end),
        }
    }
}

/// The difference in `old[,count] +new[,count] @@`, the hunk header after its `@@ -`.
fn parse_hunk_header(header: &[u8]) -> Option<Difference> {
    let mut fields = header.split(|byte| *byte == b' ');
    let head = line_range(fields.next()?)?;
    let local = line_range(fields.next()?.strip_prefix(b"+")?)?;
    Some(Difference { head, local })
}

/// The lines of `start[,count]` in a hunk header, where lines count from 1, the count defaults to
/// 1, and without lines the start is the line before the place.
fn line_range(field: &[u8]) -> Option<LineRange> {
    let field = std::str::from_utf8(field).ok()?;
    let (start, count) = match field.split_once(',') {
        Some((start, count)) => (start.parse::<usize>().ok()?, count.parse::<usize>().ok()?),
        None => (field.parse::<usize>().ok()?, 1),
    };
    let start = if count == 0 {
        start
    } else {
        start.checked_sub(1)?
    };
    Some(LineRange {
        start,
        end: start + count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(start: usize, end: usize) -> LineRange {
        LineRange { start, end }
    }

    #[test]
    fn a_conflict_block_runs_from_its_first_marker_to_its_last() {
        let text = "server:\n<<<<<<< HEAD\n  port: 9090\n=======\n  port: 8443\n>>>>>>> feature/tls\nlogging:\n";
        assert_eq!(conflict_blocks(text, 7), vec![lines(1, 6)]);
    }

    #[test]
    fn a_marker_left_alone_while_the_user_resolves_makes_no_block() {
        let text = [
            "<<<<<<< HEAD",
            "kept",
            ">>>>>>>> not a marker, one character too long",
            "<<<<<<< HEAD",
            "ours",
            "||||||| base",
            "base",
            "=======",
            "theirs",
            ">>>>>>> other",
            "=======",
            ">>>>>>> other",
        ]
        .join("\n");
        assert_eq!(conflict_blocks(&text, 7), vec![lines(3, 10)]);
    }
}
