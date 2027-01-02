//! What an operation in progress is about, for the user to know it again: what goes where, and the
//! commit it is on. It is read from what git keeps of the operation, whoever started it, and from
//! the commits gikli keeps of a cherry-pick or a revert of its own, as git's sequencer keeps only
//! those left. What cannot be read, as with a file of git that is missing, is left out, never
//! guessed, and fails nothing.

use std::fs;
use std::path::Path;

use crate::git::GitRunner;
use crate::in_progress::{self, OperationKind, OperationStep, OperationStop};
use crate::{RefKind, RefLabel, Repository, left_waiting, log, sync};

/// The commands of a rebase that go through a commit, by their names and their short forms. The
/// others, as `exec`, `break`, `label` or `update-ref`, go through none, though git counts them as
/// steps of its own.
const COMMIT_COMMANDS: [&str; 12] = [
    "pick", "p", "reword", "r", "edit", "e", "squash", "s", "fixup", "f", "merge", "m",
];

/// How many characters of a hash gikli shows, as `SHORT_HASH_LENGTH` in the UI.
const SHORT_HASH_LENGTH: usize = 8;

/// What an operation in progress is about, as [`crate::OperationInProgress`] tells it.
#[derive(Default)]
pub(crate) struct Route {
    pub source: Option<String>,
    pub target: Option<String>,
    pub step: Option<OperationStep>,
}

/// What the operation of `kind` in progress in `repository` is about.
pub(crate) fn read(runner: &GitRunner, repository: &Repository, kind: OperationKind) -> Route {
    let Ok(git_dir) = in_progress::git_dir(runner, repository) else {
        return Route::default();
    };
    match kind {
        OperationKind::Rebase => rebase(runner, repository, &git_dir),
        OperationKind::Merge => Route {
            source: merged(runner, repository, &git_dir),
            target: current(runner, repository),
            step: None,
        },
        OperationKind::Revert | OperationKind::CherryPick => {
            let stop = in_progress::stop(runner, repository, kind).ok();
            let commit = stop
                .as_ref()
                .and_then(|stop| commit_on(runner, repository, stop, &git_dir));
            Route {
                source: commit.as_deref().and_then(short_hash),
                target: current(runner, repository),
                step: stop
                    .zip(commit)
                    .and_then(|(stop, commit)| left_waiting::step(&git_dir, &stop, &commit)),
            }
        }
    }
}

/// What the rebase in progress in `repository`, whose git directory is `git_dir`, is about.
fn rebase(runner: &GitRunner, repository: &Repository, git_dir: &Path) -> Route {
    let state = |name| in_progress::rebase_state(git_dir, name);
    let source = state("head-name").and_then(|taken| match RefLabel::of_ref(&taken) {
        Some(branch) => Some(branch.name),
        // git names no branch for a rebase of a detached HEAD.
        None => short_hash(&state("orig-head")?),
    });
    let target = state("onto").and_then(|onto| {
        let said = said_onto(runner, repository, &onto);
        branch_or_hash(runner, repository, said.as_deref(), &onto)
    });
    Route {
        source,
        target,
        step: merge_backend_step(git_dir).or_else(|| apply_backend_step(git_dir)),
    }
}

/// What git was told to rebase onto, a branch or any other revision, as the reflog of HEAD keeps it
/// of the start of the last rebase in `repository`, when that one went onto the commit `onto`. git
/// writes `rebase (start): checkout <revision>`, with the command that ran the rebase in place of
/// `rebase`, as a pull, and `rebase: checkout <revision>` with the apply backend of its older
/// versions.
fn said_onto(runner: &GitRunner, repository: &Repository, onto: &str) -> Option<String> {
    let args = [
        "log",
        "--walk-reflogs",
        "--max-count=1",
        "--fixed-strings",
        "--grep-reflog= (start): checkout ",
        "--grep-reflog=rebase: checkout ",
        "--format=%H%x00%gs",
        "HEAD",
        "--",
    ];
    let started = only_line(runner, repository, &args, &[])?;
    let (commit, message) = started.split_once('\0')?;
    let (_, revision) = message.split_once(": checkout ")?;
    (commit == onto).then(|| revision.to_owned())
}

/// The commit a rebase with the merge backend in the git directory `git_dir` is on, among those it
/// goes through. git keeps the commands it did, with the one it is on last, and those left. None
/// before it reached a commit.
fn merge_backend_step(git_dir: &Path) -> Option<OperationStep> {
    let state = git_dir.join("rebase-merge");
    let done = read_lossy(&state.join("done"))?;
    let left = read_lossy(&state.join("git-rebase-todo"))?;
    let (mut done, left) = (commit_commands(&done), commit_commands(&left));
    // A command git could not start, as one that would overwrite a file it does not track, waits
    // to be done again, so it is in both, and in those done once for each time git tried.
    done.dedup();
    let again = done.last().is_some() && done.last() == left.first();
    OperationStep::checked(done.len(), done.len() + left.len() - usize::from(again))
}

/// The commit a rebase with the apply backend in the git directory `git_dir` is on, among those it
/// goes through, as git numbers them.
fn apply_backend_step(git_dir: &Path) -> Option<OperationStep> {
    let state = git_dir.join("rebase-apply");
    let number = |name| -> Option<usize> {
        let held = fs::read_to_string(state.join(name)).ok()?;
        held.trim().parse().ok()
    };
    OperationStep::checked(number("next")?, number("last")?)
}

/// The commands that go through a commit among those `list` holds, as git keeps those of a rebase.
fn commit_commands(list: &str) -> Vec<&str> {
    list.lines()
        .map(str::trim)
        .filter(|line| {
            let command = line.split_whitespace().next();
            command.is_some_and(|command| COMMIT_COMMANDS.contains(&command))
        })
        .collect()
}

/// The branch or commit the merge in progress in `repository`, whose git directory is `git_dir`,
/// brings in. git keeps its commit, and the branch only in the message it prepared. None when the
/// merge brings in several at once.
fn merged(runner: &GitRunner, repository: &Repository, git_dir: &Path) -> Option<String> {
    let heads = fs::read_to_string(git_dir.join("MERGE_HEAD")).ok()?;
    if heads.lines().count() != 1 {
        return None;
    }
    // Merging an annotated tag leaves the tag there, and not its commit.
    let commit = in_progress::commit_named(runner, repository, "MERGE_HEAD^{commit}").ok()??;
    let message = read_lossy(&git_dir.join("MERGE_MSG")).unwrap_or_default();
    let said = match said_merged(message.lines().next().unwrap_or_default()) {
        Some(SaidMerged::Here(branch)) => Some(branch.to_owned()),
        Some(SaidMerged::OnRemote(branch)) => remote_branch_at(runner, repository, &commit, branch),
        None => None,
    };
    branch_or_hash(runner, repository, said.as_deref(), &commit)
}

/// The branch the message git prepares for a merge names.
enum SaidMerged<'a> {
    /// A branch or a remote branch of the Repository, as the user gave it to git.
    Here(&'a str),
    /// A branch of the remote a pull took it from, by its name there.
    OnRemote(&'a str),
}

/// The branch that `subject`, the first line of the message git prepared for a merge, says it
/// brings in: `Merge branch 'feature'` or `Merge remote-tracking branch 'origin/feature'`, with
/// `into <branch>` after it for most current branches, or `Merge branch 'feature' of <url>` for a
/// pull. None when it names none, as with a message of the user's, or says that it brings in only
/// a part of one.
fn said_merged(subject: &str) -> Option<SaidMerged<'_>> {
    let named = subject
        .strip_prefix("Merge branch '")
        .or_else(|| subject.strip_prefix("Merge remote-tracking branch '"))?;
    // The name of a branch can have a quote too, but no space.
    named.match_indices('\'').find_map(|(end, _)| {
        let (branch, after) = (&named[..end], &named[end + 1..]);
        if after.is_empty() || after.starts_with(" into ") {
            Some(SaidMerged::Here(branch))
        } else if after.starts_with(" of ") {
            Some(SaidMerged::OnRemote(branch))
        } else {
            None
        }
    })
}

/// The one remote branch of `repository` on `commit` whose name on its remote is `branch`, by its
/// short name.
fn remote_branch_at(
    runner: &GitRunner,
    repository: &Repository,
    commit: &str,
    branch: &str,
) -> Option<String> {
    let mut on_commit = log::branches_at(runner, repository, commit).ok()?;
    let names: Vec<String> = sync::remotes(runner, repository)
        .ok()?
        .iter()
        .map(|remote| format!("{remote}/{branch}"))
        .collect();
    on_commit.retain(|label| label.kind == RefKind::Remote && names.contains(&label.name));
    match on_commit.as_slice() {
        [branch] => Some(branch.name.clone()),
        _ => None,
    }
}

/// The commit, by its full hash, that the revert or cherry-pick in progress in `repository`, whose
/// git directory is `git_dir` and which git stopped at `stop`, is on. Once the user committed it in
/// the middle of a sequence, git names it no more, and its sequencer still lists it first until it
/// goes on.
fn commit_on(
    runner: &GitRunner,
    repository: &Repository,
    stop: &OperationStop,
    git_dir: &Path,
) -> Option<String> {
    if stop.stopped_on.is_some() {
        return stop.stopped_on.clone();
    }
    let commands = in_progress::sequence_commands(git_dir)?;
    let listed = commands.first()?.split_whitespace().nth(1)?;
    in_progress::commit_named(runner, repository, &format!("{listed}^{{commit}}")).ok()?
}

/// The current branch of `repository`, or the short hash of the commit HEAD is on when it is
/// detached.
fn current(runner: &GitRunner, repository: &Repository) -> Option<String> {
    match sync::head_branch(runner, repository).ok()? {
        Some(branch) => Some(branch),
        None => short_hash(&in_progress::head(runner, repository).ok()??),
    }
}

/// The name of `commit` for the user: the branch git was told, when `said`, what git keeps of that,
/// names a branch of `repository`; or else the one branch or remote branch on the commit; or else,
/// with none or several there, its short hash. None when `commit` is no whole hash.
fn branch_or_hash(
    runner: &GitRunner,
    repository: &Repository,
    said: Option<&str>,
    commit: &str,
) -> Option<String> {
    let hash = short_hash(commit)?;
    if let Some(branch) = said.and_then(|said| branch_named(runner, repository, said)) {
        return Some(branch);
    }
    let on_commit = log::branches_at(runner, repository, commit).unwrap_or_default();
    Some(match on_commit.as_slice() {
        [branch] => branch.name.clone(),
        _ => hash,
    })
}

/// The branch or remote branch of `repository` that git takes `revision` for, by its short name.
/// None when it takes it for anything else, as a tag of the same name, a commit before a branch, or
/// the merge base of two, `main...topic`, which `--keep-base` rebases onto.
fn branch_named(runner: &GitRunner, repository: &Repository, revision: &str) -> Option<String> {
    // What a revision such as `@{-1}` leads to depends on when git is asked. No branch starts
    // with `-`.
    if revision.contains("@{") || revision.starts_with('-') {
        return None;
    }
    let args = ["rev-parse", "--symbolic-full-name", revision];
    // git fails with 128 for a revision it takes for nothing.
    RefLabel::of_ref(&only_line(runner, repository, &args, &[128])?)
        .filter(|label| label.kind.is_branch())
        .map(|label| label.name)
}

/// The one line that git run with `args` in `repository` writes. None when it writes none or
/// several, or fails. `answers` are the exit codes it can fail with as an answer.
fn only_line(
    runner: &GitRunner,
    repository: &Repository,
    args: &[&str],
    answers: &'static [i32],
) -> Option<String> {
    let run = runner.ask(&repository.root, args, answers).ok()?;
    if !run.success {
        return None;
    }
    let written = run.stdout_text();
    let mut lines = written.lines();
    let line = lines.next()?;
    lines.next().is_none().then(|| line.to_owned())
}

/// What the file at `path`, one of git's, holds. The messages of commits in it may be in any
/// encoding.
fn read_lossy(path: &Path) -> Option<String> {
    let held = fs::read(path).ok()?;
    Some(String::from_utf8_lossy(&held).into_owned())
}

/// The commit `hash` as gikli shortens it for the user. None when it is no whole hash.
fn short_hash(hash: &str) -> Option<String> {
    let whole = matches!(hash.len(), 40 | 64) && hash.bytes().all(|byte| byte.is_ascii_hexdigit());
    whole.then(|| hash[..SHORT_HASH_LENGTH].to_owned())
}
