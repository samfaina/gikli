//! The failure explainer: it classifies a failed git invocation and returns a plain message, a
//! next step and the actions to offer. git's raw output goes to the operation log, and outside it
//! only what a failed hook or a failed signing program leaves the user to read.
//!
//! Classification never reads git's translated sentences. It relies on what stays the same in
//! every language: what git records in its trace of the run, the file names and the commands it
//! quotes, the sentences git never translates and those of programs that have no translations,
//! such as ssh and curl, what a server says in words of its own, which git passes on as they are,
//! the sentences of a run git was told not to translate, the state of the repository and what is
//! at the path of a local URL. ADR-0001 pins what gikli parses, but git's error output has no
//! format to pin, which is why only these fixed parts of it count.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::git::{GitRunner, Invocation};
use crate::url_passwords::hide_url_passwords;
use crate::{CloneTarget, Failure, Repository, canonicalize, processes, shallow};

/// A failure explained in plain words. The UI words the message and the next step.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Explanation {
    pub message: ExplainedMessage,
    pub next_step: NextStep,
    /// What gikli can do about it, in the order to offer them.
    pub actions: Vec<FailureAction>,
}

/// What went wrong.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ExplainedMessage {
    /// A hook of the user's stopped the operation. `output` is what the hook wrote, one of the two
    /// parts of a run shown outside the operation log.
    HookFailed { hook: String, output: String },
    /// The program that signs commits, as the user configured it, could not sign one. `output` is
    /// what the run wrote, which holds what that program said, without gpg's status lines: the
    /// other part of a run shown outside the operation log.
    SigningFailed { output: String },
    /// git refuses the repository at `folder`, as it belongs to someone else. `folder` is written
    /// as git writes it, which is how git compares it with what the user trusts.
    DubiousOwnership { folder: String },
    /// The index of the Repository is locked: another git operation is using it, or one ended
    /// without cleaning up after itself and left `lock` behind.
    IndexLocked { lock: PathBuf },
    /// Where the history of the Repository is cut is locked: another git operation is fetching
    /// more of it, or one ended without cleaning up after itself and left `lock` behind.
    ShallowLocked { lock: PathBuf },
    /// The user cancelled a merge after git staged its result and before it recorded the merge, and
    /// git would not let gikli undo it, as a file the merge wrote has changes of the user's: the
    /// incoming changes are still staged, with no merge in progress. `local_changes_in_stash` says
    /// that local changes put aside for the merge wait in the stash list, and are not restored onto
    /// the staged changes.
    #[serde(rename_all = "camelCase")]
    MergeNotUndone { local_changes_in_stash: bool },
    /// A path in the Repository is longer than Windows allows by default.
    LongPaths,
    /// The remote did not accept the credentials it got, or got none because the user declined to
    /// give them or nobody could be asked.
    AuthenticationFailed,
    /// ssh does not know the host key of the server, and nobody accepted it.
    HostKeyUnknown,
    /// The server answers with another host key than the one ssh knows for it, so it may not be
    /// the same server.
    HostKeyChanged,
    /// git could not get to the server: its name does not resolve, or it does not answer.
    ServerUnreachable,
    /// `url` holds no repository git can reach: nothing is at its path, or the server says it has
    /// none, which a server also says of a repository the user may not see. `remote` is the remote
    /// whose URL it is, and None for a clone, which has no remote yet. A password in `url` is
    /// hidden.
    RemoteWithoutRepository { remote: Option<String>, url: String },
    /// The target of a clone, `folder`, already holds something, so git refused to clone into it.
    CloneTargetNotEmpty { folder: PathBuf },
    /// The clone into `folder` got its files, and git could not clone its submodules. git leaves
    /// the folder as it is. `cause` is what kept them from cloning, when gikli knows it.
    SubmodulesNotCloned {
        folder: PathBuf,
        cause: Option<Box<ExplainedMessage>>,
    },
}

/// What the user can do next.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum NextStep {
    /// Fix what the hook reports. gikli runs hooks without a terminal, so one that asks for input
    /// has to work without one.
    FixHook,
    /// Check the signing key, `user.signingKey`, the gpg or ssh agent and the signing program the
    /// configuration names, then try again. gikli changes none of the user's signing configuration.
    CheckSigning,
    /// Trust the folder, if the user knows where it comes from: a repository can run commands of
    /// its owner's choosing, which is why git asks.
    TrustFolder,
    /// No other git operation is running, so the lock is stale and can go.
    RemoveIndexLock,
    /// No other git operation is running in any worktree of the Repository, so the lock of where
    /// its history is cut is stale and can go.
    RemoveShallowLock,
    /// Wait for the other git operation to finish, then try again. gikli offers to remove the
    /// lock only when it can tell that none is running, which it cannot for the git inside WSL.
    WaitForOtherGitOperation,
    /// Review the changes the merge left staged: commit them, or take them out. Local changes put
    /// aside wait in the stash list, to apply once the staged changes are dealt with.
    ReviewStagedMerge,
    /// Set `core.longpaths` in git. gikli recommends it and never sets it: it is the user's
    /// configuration, and not every tool on Windows copes with such paths.
    EnableLongPaths,
    /// Check the credentials, the SSH keys and the credential helper git uses, then try again.
    CheckCredentials,
    /// Check the fingerprint of the key with whoever runs the server, then try again and accept it.
    VerifyHostKey,
    /// Check the new key with whoever runs the server before connecting again, and only then remove
    /// the old one. gikli leaves `known_hosts` to the user, as trusting a key is theirs to decide.
    CheckChangedHostKey,
    /// Check the URL and the connection to the server, then try again.
    CheckConnection,
    /// Check the URL, and that the user has access to the repository there, then try again: the
    /// URL given to a clone, or the one in the configuration of the remote. gikli only points
    /// there, and changes no URL.
    CheckRemoteUrl,
    /// Choose an empty folder, or empty this one.
    ChooseEmptyFolder,
    /// See in the operation log why the submodules failed. The clone can be opened from its folder
    /// without them, and the folder has to go before cloning into it again.
    UseOrDeleteClone,
}

/// Something gikli can do about a failure.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum FailureAction {
    /// Adds `folder` to the folders the user trusts, in their global git configuration, once they
    /// have confirmed. `repository` is where git refused it, so the same git trusts it.
    TrustFolder {
        repository: Repository,
        folder: String,
    },
    /// Removes the stale lock of the index of `repository`, with the `next-index-*.lock` files
    /// `git commit --only` keeps next to it, once the user has confirmed and as long as no other
    /// git operation has started running there.
    RemoveIndexLock { repository: Repository },
    /// Removes the stale lock of where the history of `repository` is cut, once the user has
    /// confirmed and as long as no other git operation has started running in any worktree of it.
    RemoveShallowLock { repository: Repository },
}

/// The explanation of the failure of `invocation`, run in `folder`, when gikli knows this failure.
pub(crate) fn explain(
    runner: &GitRunner,
    folder: &Path,
    invocation: &Invocation,
) -> Option<Explanation> {
    if let Some(hook) = &invocation.failed_hook {
        return Some(Explanation {
            message: ExplainedMessage::HookFailed {
                hook: hook.clone(),
                output: invocation.stderr.clone(),
            },
            next_step: NextStep::FixHook,
            actions: vec![],
        });
    }
    // Before the credentials: a passphrase the user declined to give the signing program is no
    // credential of a remote's.
    if invocation.signing_failed {
        return Some(explained(
            ExplainedMessage::SigningFailed {
                output: without_gpg_status_lines(&invocation.stderr),
            },
            NextStep::CheckSigning,
        ));
    }
    let stderr = &invocation.stderr;
    let repository = Repository {
        root: folder.to_path_buf(),
    };
    if let Some(untrusted) = untrusted_folder(stderr) {
        return Some(Explanation {
            message: ExplainedMessage::DubiousOwnership {
                folder: untrusted.clone(),
            },
            next_step: NextStep::TrustFolder,
            actions: vec![FailureAction::TrustFolder {
                repository,
                folder: untrusted,
            }],
        });
    }
    // git names the file in every language. It may be gone by now, with the operation that held it.
    if stderr.contains(INDEX_LOCK)
        && let Some(lock) = existing_index_lock(runner, folder)
    {
        return Some(explain_index_lock(runner, &repository, lock));
    }
    // The same for the lock of where the history is cut, which only a fetch that moves the cut takes.
    if stderr.contains(shallow::CUT_LOCK)
        && let Some(lock) = existing_shallow_lock(runner, &repository)
    {
        return Some(explain_shallow_lock(runner, &repository, lock));
    }
    if cfg!(windows) && runner.runs_natively() && stderr.contains(PATH_TOO_LONG) {
        return Some(explained(
            ExplainedMessage::LongPaths,
            NextStep::EnableLongPaths,
        ));
    }
    // What ssh writes, which OpenSSH does not translate. A changed key comes first: ssh may go on
    // to fail in other ways, and this is what the user needs to hear about.
    if any_line(stderr, is_changed_host_key) {
        return Some(explained(
            ExplainedMessage::HostKeyChanged,
            NextStep::CheckChangedHostKey,
        ));
    }
    if any_line(stderr, is_failed_host_key_verification) {
        return Some(explained(
            ExplainedMessage::HostKeyUnknown,
            NextStep::VerifyHostKey,
        ));
    }
    if invocation.credentials_refused || any_line(stderr, is_failed_authentication) {
        return Some(explained(
            ExplainedMessage::AuthenticationFailed,
            NextStep::CheckCredentials,
        ));
    }
    if any_line(stderr, is_unreachable_server) {
        return Some(explained(
            ExplainedMessage::ServerUnreachable,
            NextStep::CheckConnection,
        ));
    }
    None
}

/// What a run of git reached out to, which the failure explainer checks for a repository.
pub(crate) enum Contacted<'a> {
    /// Nothing outside the Repository.
    Nothing,
    /// These remotes of the Repository, by name, as a fetch does.
    Remotes(&'a [String]),
    /// The URL given to a clone, which has no remote yet.
    Url(&'a str),
}

/// The explanation of the failure of `invocation`, run in `folder`, which reached out to what
/// `contacted` names, when gikli knows this failure. A remote without a repository comes last,
/// after what else a run that reached it can fail with: the credentials a server refused above all,
/// as a server can say it has no repository to someone it does not let in.
pub(crate) fn explain_contacting(
    runner: &GitRunner,
    folder: &Path,
    invocation: &Invocation,
    contacted: &Contacted,
) -> Option<Explanation> {
    explain(runner, folder, invocation)
        .or_else(|| explain_remote_without_repository(runner, folder, invocation, contacted))
}

/// The explanation of a remote without a repository, of those `contacted` names, as
/// [`remote_without_repository`] tells it.
fn explain_remote_without_repository(
    runner: &GitRunner,
    folder: &Path,
    invocation: &Invocation,
    contacted: &Contacted,
) -> Option<Explanation> {
    let message = remote_without_repository(runner, folder, invocation, contacted)?;
    Some(explained(message, NextStep::CheckRemoteUrl))
}

/// A remote, or the URL of a clone, that may be the one without a repository.
struct Candidate<'a> {
    /// The name of the remote, and None for a clone.
    remote: Option<&'a str>,
    /// The URL to show: the one git uses for a remote, the one given for a clone.
    url: String,
    /// The folder the URL names, when git reads it as a path on its own machine.
    path: Option<PathBuf>,
}

/// The remote of those `contacted` names whose URL holds no repository, when gikli can tell. A
/// local URL tells by what is at its path, whatever git said about it. A server tells in words of
/// its own, which name no remote, so they count for the one remote on a server that can have said
/// them. A fetch of every remote that fetched each in a git of its own knows which failed, as git's
/// trace names them, and only those count. A submodule's server can say them too, as a fetch goes
/// on to the submodules, and then they count for no remote.
fn remote_without_repository<'a>(
    runner: &GitRunner,
    folder: &Path,
    invocation: &Invocation,
    contacted: &Contacted<'a>,
) -> Option<ExplainedMessage> {
    let candidate = |remote: Option<&'a str>, url: String, used: &str| Candidate {
        remote,
        path: local_path(runner, folder, used),
        url,
    };
    let failed = &invocation.failed_fetches;
    let candidates: Vec<Candidate> = match contacted {
        Contacted::Nothing => return None,
        Contacted::Remotes(remotes) => remotes
            .iter()
            .filter(|remote| failed.is_empty() || failed.contains(remote))
            .filter_map(|remote| {
                let url = url_of(runner, folder, remote)?;
                Some(candidate(Some(remote), url.clone(), &url))
            })
            .collect(),
        Contacted::Url(given) => {
            let used = url_of(runner, folder, given).unwrap_or_else(|| (*given).to_owned());
            vec![candidate(None, (*given).to_owned(), &used)]
        }
    };
    let (local, on_servers): (Vec<_>, Vec<_>) = candidates
        .into_iter()
        .partition(|candidate| candidate.path.is_some());
    let without_repository = local.into_iter().find(|candidate| {
        candidate
            .path
            .as_deref()
            .is_some_and(|path| !holds_repository(path))
    });
    let found = match without_repository {
        Some(local) => local,
        None if !invocation.submodule_fetch_failed
            && any_line(&invocation.stderr, is_repository_unknown_to_server) =>
        {
            let [on_server] = <[_; 1]>::try_from(on_servers).ok()?;
            on_server
        }
        None => return None,
    };
    Some(ExplainedMessage::RemoteWithoutRepository {
        remote: found.remote.map(str::to_owned),
        url: hide_url_passwords(&found.url),
    })
}

/// The URL git uses for `remote`, a remote's name or a URL, run in `folder`: with what the user's
/// `url.<base>.insteadOf` rewrites in it.
fn url_of(runner: &GitRunner, folder: &Path, remote: &str) -> Option<String> {
    let read = runner
        .run(folder, &["ls-remote", "--get-url", "--", remote])
        .ok()?;
    let url = read.stdout_text();
    let url = url.trim_end();
    (read.success && !url.is_empty()).then(|| url.to_owned())
}

/// The folder `url` names, as this machine sees it, when git run in `folder` reads `url` as a path
/// on its own machine rather than as a server's. That is a `file://` URL, and what has no `:`
/// before its first `/`, as `host:path` is an SSH address. git for Windows also reads a drive, as
/// in `C:/repo`, as a path.
fn local_path(runner: &GitRunner, folder: &Path, url: &str) -> Option<PathBuf> {
    let windows_paths = cfg!(windows) && runner.runs_natively();
    let path = match url.strip_prefix("file://") {
        Some(rest) => file_url_path(&percent_decoded(rest), windows_paths)?,
        None if url.contains("://") => return None,
        None => {
            let local = match (url.find(':'), url.find('/')) {
                (None, _) => true,
                (Some(colon), Some(slash)) => slash < colon,
                (Some(_), None) => false,
            };
            if !local && !(windows_paths && has_drive(url)) {
                return None;
            }
            url.to_owned()
        }
    };
    runner.path_on_this_machine(folder, &path)
}

/// The path of a `file://` URL, from `rest`, what comes after `file://` once decoded, as git reads
/// it. A drive stays, as in `file:///C:/repo` and `file://C:/repo` on Windows. A host before the
/// path goes, unless git for Windows reads it as a share, as in `file://server/share/repo`.
fn file_url_path(rest: &str, windows_paths: bool) -> Option<String> {
    match rest.strip_prefix('/') {
        Some(path) if windows_paths && has_drive(path) => Some(path.to_owned()),
        Some(_) => Some(rest.to_owned()),
        None if windows_paths && has_drive(rest) => Some(rest.to_owned()),
        None if windows_paths => Some(format!("//{rest}")),
        None => rest.find('/').map(|slash| rest[slash..].to_owned()),
    }
}

/// `text` with each `%` and two hexadecimal digits turned into the byte they stand for, as git
/// decodes a URL before it reads its path.
fn percent_decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        let byte = bytes
            .get(index + 1..index + 3)
            .filter(|_| bytes[index] == b'%')
            .and_then(|digits| std::str::from_utf8(digits).ok())
            .and_then(|digits| u8::from_str_radix(digits, 16).ok());
        match byte {
            Some(byte) => {
                decoded.push(byte);
                index += 3;
            }
            None => {
                decoded.push(bytes[index]);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

/// Whether `path` starts with a drive, as `C:` does, which git for Windows reads as a path.
fn has_drive(path: &str) -> bool {
    let bytes = path.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

/// Whether git finds something to fetch from at `path`, as it looks there: the path itself, its
/// `.git` folder, the same with `.git` added to its name, and a bundle. Any file there counts: it
/// can point to a git directory, or be a bundle, which git reads too.
fn holds_repository(path: &Path) -> bool {
    let with_suffix = |suffix: &str| {
        let mut named = path.as_os_str().to_owned();
        named.push(suffix);
        PathBuf::from(named)
    };
    [
        path.join(".git"),
        path.to_path_buf(),
        with_suffix(".git").join(".git"),
        with_suffix(".git"),
        with_suffix(".bundle"),
    ]
    .iter()
    .any(|candidate| candidate.is_file() || is_git_directory(candidate))
}

/// Whether `folder` is a git directory, by what git checks: `HEAD`, and the folders of its objects
/// and its references.
fn is_git_directory(folder: &Path) -> bool {
    folder.join("HEAD").exists() && folder.join("objects").is_dir() && folder.join("refs").is_dir()
}

/// The explanation of the failure of `invocation`, a `git clone` of `url` run in `parent` into
/// `target`, when gikli knows this failure. What git and the remote report as they clone is no
/// part of what a hook wrote, so only what a server says of its repository is read in it. A clone
/// that has its files got them from `url`, so a server's words are about a submodule's.
pub(crate) fn explain_failed_clone(
    runner: &GitRunner,
    parent: &Path,
    target: &CloneTarget,
    url: &str,
    invocation: &Invocation,
) -> Option<Explanation> {
    if target.was_in_use() {
        return Some(explained(
            ExplainedMessage::CloneTargetNotEmpty {
                folder: target.folder.clone(),
            },
            NextStep::ChooseEmptyFolder,
        ));
    }
    // git removes a clone that fails before it has its files.
    let has_files = target.folder.join(".git").exists();
    let explanation = explain(runner, parent, &invocation.without_clone_reports()).or_else(|| {
        if has_files {
            return None;
        }
        explain_remote_without_repository(runner, parent, invocation, &Contacted::Url(url))
    });
    // git goes on to the submodules once the clone has its files, unless a hook or a path too long
    // stopped it first.
    let reached_submodules = target.has_submodules_to_clone()
        && has_files
        && !explanation.as_ref().is_some_and(|explanation| {
            matches!(
                explanation.message,
                ExplainedMessage::HookFailed { .. } | ExplainedMessage::LongPaths
            )
        });
    if !reached_submodules {
        return explanation;
    }
    let (cause, actions) = match explanation {
        Some(explanation) => (Some(Box::new(explanation.message)), explanation.actions),
        None => (None, vec![]),
    };
    Some(Explanation {
        message: ExplainedMessage::SubmodulesNotCloned {
            folder: target.folder.clone(),
            cause,
        },
        next_step: NextStep::UseOrDeleteClone,
        actions,
    })
}

fn explained(message: ExplainedMessage, next_step: NextStep) -> Explanation {
    Explanation {
        message,
        next_step,
        actions: vec![],
    }
}

/// `stderr` without the status lines gpg writes for git, as git gives it the error output to write
/// them to. They are in a fixed format meant for programs, and the user has gpg's own sentences.
fn without_gpg_status_lines(stderr: &str) -> String {
    stderr
        .split_inclusive('\n')
        .filter(|line| !line.starts_with(GPG_STATUS_PREFIX))
        .collect()
}

/// How each status line of gpg starts.
const GPG_STATUS_PREFIX: &str = "[GNUPG:] ";

/// Whether a line of `stderr` is what `reports` looks for. What it looks for ends a line, unlike a
/// file name that looks like it, which git quotes inside a sentence.
fn any_line(stderr: &str, reports: fn(&str) -> bool) -> bool {
    stderr.lines().any(|line| reports(line.trim()))
}

fn is_changed_host_key(line: &str) -> bool {
    line.starts_with('@') && line.contains("REMOTE HOST IDENTIFICATION HAS CHANGED!")
}

fn is_failed_host_key_verification(line: &str) -> bool {
    line == "Host key verification failed."
}

fn is_failed_authentication(line: &str) -> bool {
    is_refused_by_ssh_server(line)
        || is_tired_ssh_server(line)
        || is_unanswered_credential_prompt(line)
        || is_refused_by_http_server(line)
}

/// `git@host: Permission denied (publickey,password).`, with the ways the server takes in brackets.
/// A file that cannot be read says `Permission denied` too, without them, and what a server says
/// comes after `remote: `, without a user.
fn is_refused_by_ssh_server(line: &str) -> bool {
    line.ends_with(").")
        && line
            .split_once("Permission denied (")
            .is_some_and(|(before, _)| {
                before.is_empty() || (before.ends_with(": ") && before.contains('@'))
            })
}

/// `Received disconnect from 192.0.2.1 port 22:2: Too many authentication failures`.
fn is_tired_ssh_server(line: &str) -> bool {
    line.starts_with("Received disconnect from ")
        && line.ends_with(": Too many authentication failures")
}

/// git could not get an answer for a credential prompt: the user declined it, nobody could be asked,
/// or the user forbids asking with `credential.interactive`. git never translates these sentences.
fn is_unanswered_credential_prompt(line: &str) -> bool {
    (line.contains("could not read ") && line.ends_with(": terminal prompts disabled"))
        || line.ends_with("unable to get password from user")
}

/// `... 'https://host/repo': The requested URL returned error: 403`, which is the text of a curl
/// error, whatever language git speaks. A 401 never gets here: git tries credentials for it, and
/// tells the helpers when they are refused.
fn is_refused_by_http_server(line: &str) -> bool {
    const FORBIDDING_STATUSES: [&str; 2] = ["403", "407"];
    line.rsplit_once("The requested URL returned error: ")
        .is_some_and(|(_, status)| {
            !status.contains('\'')
                && status
                    .split(' ')
                    .next()
                    .is_some_and(|status| FORBIDDING_STATUSES.contains(&status))
        })
}

/// What a server says of a repository it does not have, or that the user may not see. These are
/// GitHub's words and GitLab's, which each server writes in English whatever language git speaks,
/// and which git passes on as they are: the text an HTTP server answers with, after `remote: `,
/// which git does not translate, and what an SSH server writes, which ssh passes on, with
/// `remote: ` in front when it comes through git's own channel.
fn is_repository_unknown_to_server(line: &str) -> bool {
    let said = line.strip_prefix("remote: ").unwrap_or(line);
    matches!(
        said,
        "Repository not found." | "ERROR: Repository not found."
    ) || said.starts_with("ERROR: The project you were looking for could not be found")
}

/// What ssh and curl write when they cannot get to a server, which neither translates. What a server
/// says about servers of its own comes after `remote: `.
fn is_unreachable_server(line: &str) -> bool {
    line.starts_with("ssh: Could not resolve hostname ")
        || line.starts_with("ssh: connect to host ")
        || (!line.starts_with("remote: ")
            && (line.contains("Could not resolve host: ")
                || line.contains("Failed to connect to ")))
}

/// What a run cancelled in `folder` left in the user's way, with what to do about it: the lock of
/// the index, as killing git leaves it where it is.
pub(crate) fn left_behind_by_cancelled_run(
    runner: &GitRunner,
    folder: &Path,
) -> Option<Explanation> {
    let lock = existing_index_lock(runner, folder)?;
    let repository = Repository {
        root: folder.to_path_buf(),
    };
    Some(explain_index_lock(runner, &repository, lock))
}

/// Removes the lock of the index of `repository`, and the locks of `git commit --only` next to it,
/// unless a git operation may have started running there since the user was offered this. A lock
/// already gone is fine.
pub(crate) fn remove_stale_index_lock(
    runner: &GitRunner,
    repository: &Repository,
) -> Result<(), Failure> {
    let Some(lock) = existing_index_lock(runner, &repository.root) else {
        return Ok(());
    };
    let explanation = explain_index_lock(runner, repository, lock.clone());
    if explanation.next_step != NextStep::RemoveIndexLock {
        return Err(Failure::Explained { explanation });
    }
    remove_lock(&lock)?;
    let git_dir = lock.parent().unwrap_or(&repository.root);
    for entry in std::fs::read_dir(git_dir).into_iter().flatten().flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with(NEXT_INDEX_LOCK_PREFIX) && name.ends_with(".lock") {
            remove_lock(&entry.path())?;
        }
    }
    Ok(())
}

/// Removes the lock of where the history of `repository` is cut, unless a git operation may have
/// started running in a worktree of it since the user was offered this. A lock already gone is
/// fine.
pub(crate) fn remove_stale_shallow_lock(
    runner: &GitRunner,
    repository: &Repository,
) -> Result<(), Failure> {
    let Some(lock) = existing_shallow_lock(runner, repository) else {
        return Ok(());
    };
    let explanation = explain_shallow_lock(runner, repository, lock.clone());
    if explanation.next_step != NextStep::RemoveShallowLock {
        return Err(Failure::Explained { explanation });
    }
    remove_lock(&lock)
}

fn remove_lock(lock: &Path) -> Result<(), Failure> {
    std::fs::remove_file(lock).map_err(|error| Failure::LockNotRemoved {
        lock: lock.to_path_buf(),
        message: error.to_string(),
    })
}

/// Whether `invocation`, a run git was told to write in its own language, found no repository at or
/// above its folder. Anything else that stops git must not read as this.
pub(crate) fn found_no_repository(invocation: &Invocation) -> bool {
    invocation.stderr.lines().any(|line| {
        NO_REPOSITORY_FOUND
            .iter()
            .any(|sentence| line.starts_with(sentence))
    })
}

/// How git starts to say it found no repository, before it says where it stopped looking: at the
/// root of the disk or at the edge of a file system. Both in the words git uses untranslated.
const NO_REPOSITORY_FOUND: [&str; 2] = [
    "fatal: not a git repository (or any of the parent directories)",
    "fatal: not a git repository (or any parent up to mount point ",
];

/// Whether `invocation`, a run git was told to write in its own language, was refused the bare
/// repository it found because of the user's `safe.bareRepository`.
pub(crate) fn refused_bare_repository(invocation: &Invocation) -> bool {
    invocation
        .stderr
        .lines()
        .any(|line| line.starts_with(BARE_REPOSITORY_REFUSED))
}

/// How git starts to say that it will not use a bare repository, before the path of the repository
/// and the value of the setting. In the words git uses untranslated.
const BARE_REPOSITORY_REFUSED: &str = "fatal: cannot use bare repository '";

/// Whether `stderr`, of an untranslated run that looks for the root of a repository, says that
/// there is none to give: the folder is in no repository, or in one outside its working tree.
pub(crate) fn says_no_working_tree(stderr: &str) -> bool {
    stderr.lines().any(|line| {
        line.starts_with("fatal: not a git repository")
            || line.starts_with("fatal: this operation must be run in a work tree")
    })
}

/// How git for Windows reports a path that is too long. It is the text of the system's error,
/// which comes from Windows' C library in English, not from git's translations.
const PATH_TOO_LONG: &str = "Filename too long";

/// The name of the file that locks the index.
const INDEX_LOCK: &str = "index.lock";

/// How the names of the locks of the temporary indexes of `git commit --only` start, in the same
/// folder as the lock of the index. The rest of each is the number of the git that made it.
const NEXT_INDEX_LOCK_PREFIX: &str = "next-index-";

/// The lock of the index of the repository `folder` is in, when there is one. Each linked worktree
/// has an index, and a lock, of its own.
fn existing_index_lock(runner: &GitRunner, folder: &Path) -> Option<PathBuf> {
    let git_dir = runner.git_dir_if_any(folder)?;
    let lock = canonicalize(&git_dir).ok()?.join(INDEX_LOCK);
    lock.exists().then_some(lock)
}

/// The explanation of the index of `repository` being locked by `lock`. Removing the lock is
/// offered only when gikli can tell that no other git operation is running there: removing the
/// lock of a running one would corrupt the index.
fn explain_index_lock(runner: &GitRunner, repository: &Repository, lock: PathBuf) -> Explanation {
    let git_dir = lock.parent().unwrap_or(&repository.root);
    let stale = no_git_runs_in(runner, &[repository.root.as_path(), git_dir]);
    let (next_step, actions) = if stale {
        (
            NextStep::RemoveIndexLock,
            vec![FailureAction::RemoveIndexLock {
                repository: repository.clone(),
            }],
        )
    } else {
        (NextStep::WaitForOtherGitOperation, vec![])
    };
    Explanation {
        message: ExplainedMessage::IndexLocked { lock },
        next_step,
        actions,
    }
}

/// The lock of where the history of `repository` is cut, when there is one. All the worktrees of a
/// Repository share it, in the common git directory.
fn existing_shallow_lock(runner: &GitRunner, repository: &Repository) -> Option<PathBuf> {
    let lock = shallow::cut_lock(runner, repository).ok()?;
    if !lock.exists() {
        return None;
    }
    canonicalize(&lock).ok()
}

/// The explanation of where the history of `repository` is cut being locked by `lock`. Removing
/// the lock is offered only when gikli can tell that no other git operation is running in any
/// worktree of the Repository, as they all share the lock: removing the lock of a running fetch
/// would let another git change the cut under it.
fn explain_shallow_lock(runner: &GitRunner, repository: &Repository, lock: PathBuf) -> Explanation {
    let git_dir = lock.parent().unwrap_or(&repository.root);
    let stale = worktrees(runner, repository).is_some_and(|worktrees| {
        let mut folders = vec![repository.root.as_path(), git_dir];
        folders.extend(worktrees.iter().map(PathBuf::as_path));
        no_git_runs_in(runner, &folders)
    });
    let (next_step, actions) = if stale {
        (
            NextStep::RemoveShallowLock,
            vec![FailureAction::RemoveShallowLock {
                repository: repository.clone(),
            }],
        )
    } else {
        (NextStep::WaitForOtherGitOperation, vec![])
    };
    Explanation {
        message: ExplainedMessage::ShallowLocked { lock },
        next_step,
        actions,
    }
}

/// The folders of every worktree of `repository`, the main one and the linked ones, as `git
/// worktree list` gives them, or None when git cannot list them.
fn worktrees(runner: &GitRunner, repository: &Repository) -> Option<Vec<PathBuf>> {
    let listed = runner
        .run(&repository.root, &["worktree", "list", "--porcelain"])
        .ok()?;
    if !listed.success {
        return None;
    }
    Some(
        listed
            .stdout_text()
            .lines()
            .filter_map(|line| line.strip_prefix("worktree "))
            .map(PathBuf::from)
            .collect(),
    )
}

/// Whether gikli can tell that no git runs in any of `folders`. It cannot see the git inside WSL.
fn no_git_runs_in(runner: &GitRunner, folders: &[&Path]) -> bool {
    runner.runs_natively() && !processes::git_runs_in(folders)
}

/// The folder in the command git recommends when it refuses a repository for its owner, on a line
/// of its own. Translations keep the command as it is.
fn untrusted_folder(stderr: &str) -> Option<String> {
    let folder = stderr.lines().find_map(|line| {
        line.trim_start()
            .strip_prefix("git config --global --add safe.directory ")
    })?;
    Some(without_shell_quotes(folder.trim()))
}

/// `text` as a shell reads it, when git quoted it with single quotes for one. Recent versions of
/// git quote what needs it, such as a space, and older ones quote nothing.
fn without_shell_quotes(text: &str) -> String {
    match text
        .strip_prefix('\'')
        .and_then(|rest| rest.strip_suffix('\''))
    {
        Some(quoted) => quoted.replace(r"'\''", "'"),
        None => text.to_owned(),
    }
}
