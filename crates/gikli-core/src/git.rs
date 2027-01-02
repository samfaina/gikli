//! The git runner: the single way gikli runs git (ADR-0001).
//!
//! Every invocation runs the user's git executable with the user's configuration, except for the
//! settings that only change how output looks. Those are pinned, so a setting such as
//! `color.ui=always` or `core.quotePath=true` never changes what gikli parses. Commands that
//! gikli parses must still ask for machine-readable output themselves (porcelain formats, `-z`,
//! explicit `--format`).
//!
//! Credential helpers are the other exception. gikli adds one of its own after the user's, which
//! only notes that a remote refused the credentials, and the "Use credential helper" setting can
//! turn the user's off.
//!
//! The run that looks for the root of a repository is told not to translate its messages
//! (`LC_ALL=C`), as nothing but one of git's sentences says that there is no repository, or that
//! the user's `safe.bareRepository` refuses the one it found.

use std::ffi::OsString;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, ExitStatus, Output, Stdio};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use crate::explainer;
use crate::host::HostEnvironment;
use crate::lock;
use crate::operation_log::{self, OperationLog, OperationLogEntry, RunningAction};
use crate::operations::{OperationRun, Progress};
use crate::process_tree::{self, Cancellation};
use crate::prompts;
use crate::trace::{self, ChildRuns, ForwardedEvents, TraceReader};
use crate::url_passwords::hide_url_passwords;
use crate::version::GitVersion;
use crate::wsl::WslShare;
use crate::{GitCheck, GitSource, MINIMUM_GIT_VERSION};

/// Configuration that only changes presentation, pinned on every invocation.
/// Per-command color settings override `color.ui`, so each one is pinned too.
const PINNED_CONFIG: &[&str] = &[
    "color.ui=false",
    "color.advice=false",
    "color.branch=false",
    "color.diff=false",
    "color.grep=false",
    "color.interactive=false",
    "color.push=false",
    "color.remote=false",
    "color.showBranch=false",
    "color.status=false",
    "color.transport=false",
    "core.quotePath=false",
    "diff.noprefix=false",
    "diff.mnemonicPrefix=false",
    "diff.relative=false",
    "log.showSignature=false",
    "status.relativePaths=false",
];

/// Variables that would point git at another repository or index than the one gikli opened.
/// They leak in when gikli is started from a git hook or a shell that set them. Variables that
/// carry the user's configuration (`GIT_CONFIG_COUNT` and the like) are kept.
const REDIRECTING_VARIABLES: &[&str] = &[
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
    "GIT_PREFIX",
    // A git started from a hook nests its trace under that hook's, and gikli reads only the
    // trace of the git it started.
    "GIT_TRACE2_PARENT_SID",
];

/// The git a runner starts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum GitProgram {
    /// A git executable, started directly.
    Native(PathBuf),
    /// The git inside WSL, started through `wsl.exe`: in the distribution of `share`, or in the
    /// default distribution when there is none.
    Wsl {
        wsl: PathBuf,
        share: Option<WslShare>,
    },
}

impl GitProgram {
    /// The program gikli found as `executable` from `source`.
    pub fn found(executable: PathBuf, source: GitSource) -> Self {
        match source {
            GitSource::Configured | GitSource::Path => Self::Native(executable),
            GitSource::Wsl => Self::Wsl {
                wsl: executable,
                share: None,
            },
        }
    }

    /// The command that starts git in `folder`, before its arguments. Inside WSL, a run whose trace
    /// is forwarded with the marker `forwarding_with` goes through [`trace::WSL_FORWARDER`].
    fn command(&self, folder: &Path, forwarding_with: Option<&str>) -> Command {
        match self {
            Self::Native(executable) => {
                let mut command = Command::new(executable);
                command.current_dir(folder);
                command
            }
            Self::Wsl { wsl, share } => {
                let mut command = Command::new(wsl);
                if let Some(share) = share {
                    command.args(["--distribution", &share.distribution]);
                }
                // A folder inside the distribution goes as its Linux path; wsl.exe translates
                // any other Windows path itself.
                match WslShare::of(folder) {
                    Some((_, linux_path)) => command.args(["--cd", &linux_path]),
                    None => command.arg("--cd").arg(folder),
                };
                command.arg("--exec");
                if let Some(marker) = forwarding_with {
                    command.args(["sh", "-c", trace::WSL_FORWARDER, "sh", marker]);
                }
                command.arg("git");
                command
            }
        }
    }

    /// The arguments that ask git for the root of the repository a folder is in.
    fn toplevel_args(&self) -> &'static [&'static str] {
        match self {
            Self::Native(_) => &["rev-parse", "--path-format=absolute", "--show-toplevel"],
            // git inside WSL prints Linux paths, and where a Windows drive appears inside WSL
            // depends on the distribution's settings. The way up from the folder, as `../`
            // steps, needs no translation. Outside a working tree that way up is empty and git
            // does not fail, as it does when it also has to give the root.
            Self::Wsl { .. } => &["rev-parse", "--show-toplevel", "--show-cdup"],
        }
    }

    /// Where this process finds `path`, a path git reads in `folder`. A relative one is relative
    /// to `folder`. An absolute one inside WSL is in the distribution of `folder`, and None when
    /// `folder` is in none: where a Windows drive appears inside WSL depends on its settings.
    fn path_on_this_machine(&self, folder: &Path, path: &str) -> Option<PathBuf> {
        match self {
            Self::Wsl { share, .. } if path.starts_with('/') => {
                let share = share
                    .clone()
                    .or_else(|| WslShare::of(folder).map(|(share, _)| share))?;
                Some(share.windows_path(path))
            }
            _ => Some(folder.join(path)),
        }
    }

    /// The root of the repository `folder` is in, from the output of [`Self::toplevel_args`].
    fn toplevel(&self, folder: &Path, output: &[u8]) -> PathBuf {
        let output = output.strip_suffix(b"\n").unwrap_or(output);
        match self {
            Self::Native(_) => path_from_bytes(output),
            Self::Wsl { .. } => {
                let output = String::from_utf8_lossy(output);
                folder.join(output.rsplit('\n').next().unwrap_or_default())
            }
        }
    }
}

/// Runs the user's git and records each run in the operation log.
#[derive(Clone)]
pub(crate) struct GitRunner {
    program: GitProgram,
    host: HostEnvironment,
    log: Arc<OperationLog>,
    /// The action it runs git for: the one of the thread it was made on.
    action: Option<Arc<RunningAction>>,
    use_credential_helpers: bool,
    can_read_trace: bool,
}

/// One finished git run.
pub(crate) struct Invocation {
    pub success: bool,
    /// What git wrote, as it wrote it, for gikli to parse. It goes nowhere else, as it can hold a
    /// password in a URL.
    pub stdout: Vec<u8>,
    /// What git wrote, with passwords in URLs hidden. Part of it can reach the user.
    pub stderr: String,
    /// The hook that failed in this run, as git's trace of the run names it.
    pub failed_hook: Option<String>,
    /// The remotes this run fetched from in a git of its own each, as `git fetch --all` does, whose
    /// git failed, as git's trace of the run names them.
    pub failed_fetches: Vec<String>,
    /// Whether this run fetched into a submodule, and that failed, as git's trace of the run says.
    pub submodule_fetch_failed: bool,
    /// Whether the program that signs a commit failed in this run, as git's trace of the run says.
    pub signing_failed: bool,
    /// Whether a remote refused the credentials git gave it in this run.
    pub credentials_refused: bool,
    /// Whether the user cancelled this run, which ended it. It is not a failure of git's, whatever
    /// its output says.
    pub cancelled: bool,
    /// The last hook this run started, when it was cancelled.
    pub last_hook: Option<String>,
    /// The hook this run was waiting on, when it was cancelled.
    pub interrupted_hook: Option<String>,
    /// The hook git ran once its work was done that did not finish as it should, when this run is
    /// taken as done all the same, as [`Self::done_despite_hooks`] tells.
    pub unfinished_hook: Option<UnfinishedHook>,
}

/// A hook git ran once its work was done, which did not finish as it should.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum UnfinishedHook {
    /// The user cancelled the run while `hook` ran.
    Cancelled { hook: String },
    /// `hook` failed, which git passed on as its own failure, and wrote `output`.
    Failed { hook: String, output: String },
}

/// Where gikli's credential helper notes that a remote refused the credentials.
const REFUSED_CREDENTIALS_VARIABLE: &str = "GIKLI_CREDENTIALS_REFUSED";

/// gikli's credential helper, the last of them. git tells every helper to erase credentials a
/// remote refused, and this one creates an empty file instead. git's own sentence about it is in
/// the user's language, and tracing the HTTP headers is no option: git before 2.43 can write the
/// credentials to the trace. This helper reads nothing and keeps nothing.
const NOTE_REFUSED_CREDENTIALS: &str =
    "credential.helper=!f() { [ \"$1\" != erase ] || : > \"$GIKLI_CREDENTIALS_REFUSED\"; }; f";

/// In the environment of a test, this plays a machine where gikli cannot set up the reader of git's
/// trace. Nothing else sets it, and git does not get it.
const NO_TRACE_READER_VARIABLE: &str = "GIKLI_NO_TRACE_READER";

/// Variables that cross into WSL, so git there runs without a trace unless the forwarder gives it
/// one, runs without a terminal as it does natively, and leaves what it reports about each run in
/// files gikli can read: `/p` translates a path.
const WSL_SHARED_VARIABLES: &[&str] = &[
    "GIT_TERMINAL_PROMPT",
    "GIT_OPTIONAL_LOCKS",
    "GIT_TRACE2_EVENT",
    "GIKLI_CREDENTIALS_REFUSED/p",
];

impl GitRunner {
    pub fn new(program: GitProgram, mut host: HostEnvironment, log: Arc<OperationLog>) -> Self {
        for name in REDIRECTING_VARIABLES {
            host.remove(*name);
        }
        let can_read_trace = host.get(NO_TRACE_READER_VARIABLE).is_none();
        host.remove(NO_TRACE_READER_VARIABLE);
        // No terminal: a hook or credential prompt that needs one fails instead of hanging.
        host.set("GIT_TERMINAL_PROMPT", "0");
        host.set("GIT_OPTIONAL_LOCKS", "0");
        if matches!(program, GitProgram::Wsl { .. }) {
            let mut shared: OsString = host.get("WSLENV").unwrap_or_default().to_owned();
            for name in WSL_SHARED_VARIABLES
                .iter()
                .chain(prompts::WSL_SHARED_VARIABLES)
            {
                if !shared.is_empty() {
                    shared.push(":");
                }
                shared.push(name);
            }
            host.set("WSLENV", shared);
        }
        Self {
            program,
            host,
            log,
            action: operation_log::current_action(),
            use_credential_helpers: true,
            can_read_trace,
        }
    }

    /// This runner, where git uses none of the credential helpers the user configured.
    pub fn without_credential_helpers(mut self) -> Self {
        self.use_credential_helpers = false;
        self
    }

    /// This runner, where git reads and writes the index at `index` instead of the Repository's,
    /// for a write that must leave the user's index as it is. `index` is relative to the folder
    /// git runs in, so the git inside WSL can be given it too.
    pub fn with_index_file(&self, index: &str) -> Self {
        self.with_variable("GIT_INDEX_FILE", index)
    }

    /// This runner, where git takes the message it prepared for a commit as it is, as when it
    /// continues a merge or a rebase, instead of opening an editor the user cannot reach.
    pub fn accepting_prepared_messages(&self) -> Self {
        self.with_variable("GIT_EDITOR", "true")
    }

    /// This runner, where git gets the variable `name` set to `value`, inside WSL too.
    fn with_variable(&self, name: &str, value: &str) -> Self {
        let mut runner = self.clone();
        runner.host.set(name, value);
        if matches!(runner.program, GitProgram::Wsl { .. }) {
            let mut shared: OsString = runner.host.get("WSLENV").unwrap_or_default().to_owned();
            shared.push(":");
            shared.push(name);
            runner.host.set("WSLENV", shared);
        }
        runner
    }

    /// Whether git runs as a process of this machine, one gikli can see. The git inside WSL does
    /// not.
    pub fn runs_natively(&self) -> bool {
        matches!(self.program, GitProgram::Native(_))
    }

    /// Where this process finds `path`, a path this git reads in `folder`, when it can tell.
    pub fn path_on_this_machine(&self, folder: &Path, path: &str) -> Option<PathBuf> {
        self.program.path_on_this_machine(folder, path)
    }

    /// Runs git with `args` in `folder`, for a command nobody needs to see or stop.
    pub fn run(&self, folder: &Path, args: &[&str]) -> std::io::Result<Invocation> {
        self.ask(folder, args, &[])
    }

    /// Runs git with `args` in `folder` as [`Self::run`] does, for a command gikli asks something
    /// of: each of the exit codes `answers` is one it takes as an answer, such as a "no", so the
    /// operation log does not count it as a failure.
    pub fn ask(
        &self,
        folder: &Path,
        args: &[&str],
        answers: &'static [i32],
    ) -> std::io::Result<Invocation> {
        self.run_answering(folder, args, Answers::Codes(answers))
    }

    /// Runs git with `args` in `folder` as [`Self::ask`] does, for a command whose exit code is an
    /// answer only with some output: `answers` tells from the exit code, the standard output and
    /// the error output.
    pub fn ask_when(
        &self,
        folder: &Path,
        args: &[&str],
        answers: fn(i32, &[u8], &str) -> bool,
    ) -> std::io::Result<Invocation> {
        self.run_answering(folder, args, Answers::When(answers))
    }

    fn run_answering(
        &self,
        folder: &Path,
        args: &[&str],
        answers: Answers,
    ) -> std::io::Result<Invocation> {
        let (command, mut entry, trace) = self.command(folder, args, true);
        entry.answers = answers;
        self.run_to_the_end(command, entry, trace)
    }

    /// Runs git with `args` in `folder` as [`Self::run`] does, with git writing its messages in its
    /// own language whatever the user's is, for a failure no fixed part of the output tells apart.
    fn run_untranslated(
        &self,
        folder: &Path,
        args: &[&str],
        answers: Answers,
    ) -> std::io::Result<Invocation> {
        let (mut command, mut entry, trace) = self.command(folder, args, true);
        entry.answers = answers;
        command.env("LC_ALL", "C");
        if matches!(self.program, GitProgram::Wsl { .. }) {
            let mut shared = self.host.get("WSLENV").unwrap_or_default().to_owned();
            shared.push(":LC_ALL");
            command.env("WSLENV", shared);
        }
        self.run_to_the_end(command, entry, trace)
    }

    /// Runs `command`, which nobody needs to see or stop.
    fn run_to_the_end(
        &self,
        mut command: Command,
        entry: PendingEntry,
        mut trace: RunTrace,
    ) -> std::io::Result<Invocation> {
        let output = command.output().map(|mut output| {
            let mut stderr = trace.take_events_from(&output.stderr);
            stderr.extend(trace.stderr_ended());
            output.stderr = stderr;
            output
        });
        finish_run(&self.log, entry, output, trace, |_| false)
    }

    /// Runs git with `args` in `folder` as the long operation `operation`, which it tells of each
    /// line of progress and of the hook it waits on as they come, and which can end it. `args` must
    /// ask git for progress (`--progress`) for any to come, as git reports none without a terminal
    /// otherwise.
    ///
    /// The git inside WSL cannot be ended this way, so it runs as a plain process, and `operation`
    /// must not offer to cancel it.
    pub fn run_operation(
        &self,
        folder: &Path,
        args: &[&str],
        operation: &OperationRun,
    ) -> std::io::Result<Invocation> {
        let (mut command, entry, mut trace) = self.command(folder, args, true);
        command.stdout(Stdio::piped()).stderr(Stdio::piped());
        let cancellation = operation.cancellation();
        let started = self.spawn(&mut command, cancellation);
        let output = started.and_then(|child| watch_run(child, &mut trace, operation));
        finish_run(&self.log, entry, output, trace, |status| {
            cancellation.ended_run_with(status)
        })
    }

    /// Starts git with `args` in `folder`, for a command whose output gikli reads as it comes,
    /// such as one too long to wait for whole. It runs no hook, so it runs without a trace.
    pub fn stream(&self, folder: &Path, args: &[&str]) -> std::io::Result<GitStream> {
        let (mut command, entry, trace) = self.command(folder, args, false);
        command.stdout(Stdio::piped()).stderr(Stdio::piped());
        let cancellation = Cancellation::default();
        let mut child = match self.spawn(&mut command, &cancellation) {
            Ok(child) => child,
            Err(error) => {
                entry.could_not_start(&self.log, &error);
                return Err(error);
            }
        };
        let stdout = BufReader::new(child.stdout.take().expect("stdout is piped"));
        let mut stderr = child.stderr.take().expect("stderr is piped");
        let stderr = std::thread::spawn(move || {
            let mut read = Vec::new();
            let _ = stderr.read_to_end(&mut read);
            read
        });
        Ok(GitStream {
            run: Some(StreamedRun {
                child,
                stdout,
                stderr,
                entry,
                trace,
                cancellation,
                read: Vec::new(),
            }),
            log: self.log.clone(),
        })
    }

    /// Starts `command`, so that `cancellation` can end it. The git inside WSL cannot be ended
    /// that way, so it starts as a plain process.
    fn spawn(&self, command: &mut Command, cancellation: &Cancellation) -> std::io::Result<Child> {
        if self.runs_natively() {
            process_tree::spawn_contained(command, cancellation)
        } else {
            command.spawn()
        }
    }

    /// The command that runs git with `args` in `folder`, its operation log entry so far, and
    /// where git traces the run, when it is `traced`.
    fn command(
        &self,
        folder: &Path,
        args: &[&str],
        traced: bool,
    ) -> (Command, PendingEntry, RunTrace) {
        let mut command_line = vec!["--no-pager"];
        for setting in PINNED_CONFIG {
            command_line.extend(["-c", setting]);
        }
        if !self.use_credential_helpers {
            // An empty value empties the list of helpers so far, and this one comes last.
            command_line.extend(["-c", "credential.helper="]);
        }
        command_line.extend(["-c", NOTE_REFUSED_CREDENTIALS]);
        command_line.extend(args);

        let trace = RunTrace::new(&self.program, traced && self.can_read_trace);
        let mut command = self.program.command(folder, trace.forwarding_marker());
        command
            .args(&command_line)
            .env_clear()
            .envs(self.host.vars())
            .stdin(Stdio::null());
        hide_console_window(&mut command);
        detach_from_terminal(&mut command);
        command.env("GIT_TRACE2_EVENT", &trace.git_target);
        command.env(
            REFUSED_CREDENTIALS_VARIABLE,
            &trace.refused_credentials_file,
        );
        let entry = OperationLogEntry {
            id: 0,
            folder: folder.to_path_buf(),
            args: command_line
                .iter()
                .map(|arg| hide_url_passwords(arg))
                .collect(),
            exit_code: None,
            stdout: String::new(),
            stderr: String::new(),
            error: None,
            cancelled: false,
            started_at: crate::now_in_milliseconds(),
            duration: None,
            read_only: only_reads(args),
            failed: false,
            action: None,
        };
        (
            command,
            PendingEntry::new(entry, self.action.clone()),
            trace,
        )
    }

    /// The git directory of the repository `folder` is in, or None when git cannot say. Inside
    /// the working tree for most repositories; elsewhere for a linked worktree or a submodule.
    pub fn git_dir(&self, folder: &Path) -> std::io::Result<Option<PathBuf>> {
        Ok(self
            .relative_git_dir(folder)?
            .map(|git_dir| folder.join(git_dir)))
    }

    /// The git directory of the repository `folder` is in, as [`Self::git_dir`] gives it, for a
    /// folder that may be in none, which is no failure of git's.
    pub fn git_dir_if_any(&self, folder: &Path) -> Option<PathBuf> {
        let git_dir = self.relative_path(folder, &["--git-dir"], &[128]).ok()??;
        Some(folder.join(git_dir))
    }

    /// The git directory of the repository `folder` is in, relative to `folder` as git writes it, or
    /// None when git cannot say. Such a path needs no translation from WSL's Linux paths, so git
    /// inside WSL can also be given one.
    pub fn relative_git_dir(&self, folder: &Path) -> std::io::Result<Option<String>> {
        self.relative_path(folder, &["--git-dir"], &[])
    }

    /// The git directory the repository `folder` is in shares with its other worktrees, where git
    /// keeps its refs, or None when git cannot say. The git directory itself for most repositories
    /// and submodules; the one of the main working tree for a linked worktree.
    pub fn common_git_dir(&self, folder: &Path) -> std::io::Result<Option<PathBuf>> {
        Ok(self
            .relative_path(folder, &["--git-common-dir"], &[])?
            .map(|common_git_dir| folder.join(common_git_dir)))
    }

    /// The path git keeps `name` at in the git directory of the repository `folder` is in, such as
    /// `shallow`, relative to `folder` as [`Self::relative_git_dir`] gives it, or None when git
    /// cannot say. For a linked worktree, a file all the worktrees share is in the common git
    /// directory.
    pub fn relative_git_path(&self, folder: &Path, name: &str) -> std::io::Result<Option<String>> {
        self.relative_path(folder, &["--git-path", name], &[])
    }

    /// The path `git rev-parse` gives for `query` in `folder`, relative to `folder` as git writes
    /// it, or None when git cannot say.
    fn relative_path(
        &self,
        folder: &Path,
        query: &[&str],
        answers: &'static [i32],
    ) -> std::io::Result<Option<String>> {
        let mut args = vec!["rev-parse", "--path-format=relative"];
        args.extend(query);
        let invocation = self.ask(folder, &args, answers)?;
        let output = invocation
            .stdout
            .strip_suffix(b"\n")
            .unwrap_or(&invocation.stdout);
        Ok(invocation
            .success
            .then(|| path_from_bytes(output).to_string_lossy().into_owned()))
    }

    /// The root of the repository `folder` is in, as Windows sees it, or the run of git that could
    /// not give one, which says why in words [`crate::explainer`] can read.
    pub fn toplevel(&self, folder: &Path) -> std::io::Result<Result<PathBuf, Invocation>> {
        let invocation = self.run_untranslated(
            folder,
            self.program.toplevel_args(),
            Answers::When(|code, _, stderr| code == 128 && explainer::says_no_working_tree(stderr)),
        )?;
        Ok(if invocation.success {
            Ok(self.program.toplevel(folder, &invocation.stdout))
        } else {
            Err(invocation)
        })
    }

    /// Whether git says that `folder` is in a repository and outside any working tree, as a bare
    /// repository and the inside of a git directory are.
    pub fn is_outside_work_tree(&self, folder: &Path) -> std::io::Result<bool> {
        let invocation = self.run(folder, &["rev-parse", "--is-inside-work-tree"])?;
        Ok(invocation.success && invocation.stdout == b"false\n")
    }
}

/// The exit codes, other than 0, that gikli takes as an answer of a run.
#[derive(Clone, Copy)]
enum Answers {
    Codes(&'static [i32]),
    /// Told from the exit code, the standard output and the error output.
    When(fn(i32, &[u8], &str) -> bool),
}

impl Answers {
    fn include(self, code: i32, stdout: &[u8], stderr: &str) -> bool {
        match self {
            Self::Codes(codes) => codes.contains(&code),
            Self::When(answers) => answers(code, stdout, stderr),
        }
    }
}

/// Whether git with `args` only reads, as far as gikli knows. A command it does not know to be a
/// read counts as one that changes something, so the operation log hides nothing by mistake.
fn only_reads(args: &[&str]) -> bool {
    let mut args = args.iter().copied();
    let command = loop {
        match args.next() {
            Some("--literal-pathspecs") => {}
            Some("-c") => {
                args.next();
            }
            other => break other,
        }
    };
    let rest: Vec<&str> = args.collect();
    // What comes after a name or a value, or after these, is no option, whatever it looks like.
    let mut options = rest
        .iter()
        .take_while(|arg| arg.starts_with('-') && !matches!(**arg, "--" | "--end-of-options"));
    match command {
        Some(
            "--version"
            | "status"
            | "rev-parse"
            | "rev-list"
            | "log"
            | "diff"
            | "diff-tree"
            | "diff-index"
            | "ls-files"
            | "ls-tree"
            | "ls-remote"
            | "cat-file"
            | "for-each-ref"
            | "merge-base"
            | "check-ref-format"
            | "check-attr"
            | "show"
            | "gikli-print-template",
        ) => true,
        Some("config") => {
            matches!(rest[..], ["--bool", _])
                || options.any(|option| {
                    matches!(*option, "--get" | "--get-all" | "--get-regexp" | "--list")
                })
        }
        // With one name it says what the name points at, and with two it sets it.
        Some("symbolic-ref") => rest.iter().filter(|arg| !arg.starts_with('-')).count() == 1,
        Some("stash") => rest.first() == Some(&"list"),
        Some("remote") => matches!(rest[..], [] | ["get-url", ..]),
        Some("worktree") => rest.first() == Some(&"list"),
        _ => false,
    }
}

/// The operation log entry of a run that has not ended yet.
struct PendingEntry {
    entry: OperationLogEntry,
    action: Option<Arc<RunningAction>>,
    answers: Answers,
    /// Since when git runs, by a clock that never goes back.
    started: Instant,
}

impl PendingEntry {
    fn new(entry: OperationLogEntry, action: Option<Arc<RunningAction>>) -> Self {
        Self {
            entry,
            action,
            answers: Answers::Codes(&[]),
            started: Instant::now(),
        }
    }

    /// Records in `log` that git could not start, for `error`.
    fn could_not_start(mut self, log: &OperationLog, error: &std::io::Error) {
        self.entry.error = Some(error.to_string());
        self.entry.failed = true;
        log.record(self.entry, self.action.as_deref());
    }
}

/// Records in `log` the run described by `pending`, which ended with `output`, or could not start.
/// `cancelled` tells whether a cancel is what ended a run with the status it ended with.
fn finish_run(
    log: &OperationLog,
    pending: PendingEntry,
    output: std::io::Result<Output>,
    mut trace: RunTrace,
    cancelled: impl FnOnce(ExitStatus) -> bool,
) -> std::io::Result<Invocation> {
    let Output {
        status,
        stdout,
        stderr,
    } = match output {
        Ok(output) => output,
        Err(error) => {
            pending.could_not_start(log, &error);
            return Err(error);
        }
    };
    let PendingEntry {
        mut entry,
        action,
        answers,
        started,
    } = pending;
    entry.duration = Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX));
    trace.run_ended();
    let stderr = hide_url_passwords(&String::from_utf8_lossy(&stderr));
    let cancelled = cancelled(status);
    entry.cancelled = cancelled;
    // No exit code means a signal ended git, which gikli asks of no run.
    entry.failed = !cancelled
        && !status
            .code()
            .is_some_and(|code| code == 0 || answers.include(code, &stdout, &stderr));
    entry.exit_code = status.code();
    entry.stdout = hide_url_passwords(&String::from_utf8_lossy(&stdout));
    entry.stderr = stderr.clone();
    log.record(entry, action.as_deref());
    Ok(Invocation {
        success: status.success(),
        stdout,
        stderr,
        failed_hook: trace.failed_hook(),
        failed_fetches: trace.failed_fetches(),
        submodule_fetch_failed: trace.submodule_fetch_failed(),
        signing_failed: trace.signing_failed(),
        credentials_refused: trace.refused_credentials_file.exists(),
        cancelled,
        last_hook: trace.last_hook().filter(|_| cancelled),
        interrupted_hook: trace.running_hook().filter(|_| cancelled),
        unfinished_hook: None,
    })
}

/// A run of git whose output gikli reads as it comes. It ends when gikli has read it all and
/// finishes it, or when gikli lets go of it before, which ends git.
pub(crate) struct GitStream {
    /// None once the run is recorded.
    run: Option<StreamedRun>,
    log: Arc<OperationLog>,
}

struct StreamedRun {
    child: Child,
    stdout: BufReader<ChildStdout>,
    /// Reads git's error output to its end, so git never waits on it.
    stderr: JoinHandle<Vec<u8>>,
    entry: PendingEntry,
    trace: RunTrace,
    cancellation: Cancellation,
    /// The start of what gikli has read of git's output, for the operation log: at most
    /// [`STREAM_OUTPUT_KEPT`] bytes.
    read: Vec<u8>,
}

/// How much of the output of a [`GitStream`] the operation log keeps. A stream can list a whole
/// history, far more than the operation log can show.
const STREAM_OUTPUT_KEPT: usize = 1024 * 1024;

impl GitStream {
    /// git's output up to the next `delimiter`, without it, or None once git wrote nothing more.
    /// Output that ends without `delimiter` ends the last piece.
    pub fn next_piece(&mut self, delimiter: u8) -> std::io::Result<Option<Vec<u8>>> {
        let Some(run) = &mut self.run else {
            return Ok(None);
        };
        let mut piece = Vec::new();
        if run.stdout.read_until(delimiter, &mut piece)? == 0 {
            return Ok(None);
        }
        let room = STREAM_OUTPUT_KEPT.saturating_sub(run.read.len());
        run.read.extend_from_slice(&piece[..room.min(piece.len())]);
        if piece.last() == Some(&delimiter) {
            piece.pop();
        }
        Ok(Some(piece))
    }

    /// Waits for git to end, once gikli has read all its output, and records the run. Its standard
    /// output holds only what the operation log keeps of it.
    pub fn finish(mut self) -> std::io::Result<Invocation> {
        let run = self.run.take().expect("a run is recorded only once");
        run.end(&self.log, true)
    }
}

impl Drop for GitStream {
    /// Ends git, when gikli lets go of the run before reading it all, and records it.
    fn drop(&mut self) {
        if let Some(run) = self.run.take() {
            let _ = run.end(&self.log, false);
        }
    }
}

impl StreamedRun {
    /// Ends the run, by waiting for git when gikli read it `to_the_end` and by ending git
    /// otherwise, and records it in `log`.
    fn end(self, log: &OperationLog, to_the_end: bool) -> std::io::Result<Invocation> {
        let Self {
            mut child,
            stdout,
            stderr,
            entry,
            mut trace,
            cancellation,
            read,
        } = self;
        // Closed first, so a git still writing stops at its next write, whatever else ends it.
        drop(stdout);
        if !to_the_end {
            // The request ends the whole run of a git of this machine, and the kill the
            // process that runs the git inside WSL.
            cancellation.request();
            let _ = child.kill();
        }
        let output = cancellation.wait_for(&mut child).map(|status| {
            let written = stderr.join().unwrap_or_default();
            let mut stderr = trace.take_events_from(&written);
            stderr.extend(trace.stderr_ended());
            Output {
                status,
                stdout: read,
                stderr,
            }
        });
        // A git that had listed everything before gikli let go of it ended by itself.
        finish_run(log, entry, output, trace, |status| {
            !to_the_end && !status.success()
        })
    }
}

/// How often gikli looks at the trace of a running git for the hook it waits on.
const TRACE_READ_INTERVAL: Duration = Duration::from_millis(100);

/// Follows the run of `child`, traced to `trace`, until it ends, and returns what it wrote. A
/// program that holds git's output open after the run was cancelled, having escaped the cancel,
/// no longer holds this back.
fn watch_run(
    mut child: Child,
    trace: &mut RunTrace,
    operation: &OperationRun,
) -> std::io::Result<Output> {
    let (sender, pipes) = mpsc::channel();
    read_on_its_own_thread(
        child.stdout.take().expect("stdout is piped"),
        Piped::Stdout,
        sender.clone(),
    );
    read_on_its_own_thread(
        child.stderr.take().expect("stderr is piped"),
        Piped::Stderr,
        sender,
    );
    let cancellation = operation.cancellation();
    let mut stdout = Vec::new();
    let mut stderr = ProgressLines::default();
    let mut open_pipes = 2;
    let mut hook = None;
    let mut next_trace_read = Instant::now();
    let mut give_up = None;
    while open_pipes > 0 {
        match pipes.recv_timeout(TRACE_READ_INTERVAL) {
            Ok(Piped::Stdout(bytes)) => stdout.extend_from_slice(&bytes),
            Ok(Piped::Stderr(bytes)) => stderr.add(&trace.take_events_from(&bytes), operation),
            Ok(Piped::Closed) => open_pipes -= 1,
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
        let now = Instant::now();
        if now >= next_trace_read {
            tell_hook(trace, &mut hook, operation);
            next_trace_read = now + TRACE_READ_INTERVAL;
        }
        if cancellation.is_requested() {
            // Again, as the request can miss a process, and one holding git's output keeps this
            // going.
            cancellation.request();
            if now >= *give_up.get_or_insert(now + process_tree::GRACE) {
                break;
            }
        }
    }
    stderr.add(&trace.stderr_ended(), operation);
    let status = cancellation.wait_for(&mut child)?;
    trace.run_ended();
    tell_hook(trace, &mut hook, operation);
    Ok(Output {
        status,
        stdout,
        stderr: stderr.finish(operation),
    })
}

/// Tells `operation` of the hook `trace` says runs now, when it is not `hook`, the last one told.
fn tell_hook(trace: &RunTrace, hook: &mut Option<String>, operation: &OperationRun) {
    let running = trace.running_hook();
    if running != *hook {
        operation.report_hook(running.clone());
        *hook = running;
    }
}

/// Something that came out of the pipes of a running git.
enum Piped {
    Stdout(Vec<u8>),
    Stderr(Vec<u8>),
    Closed,
}

/// Reads `pipe` on a thread of its own, so git never blocks on one pipe while gikli reads another,
/// and so gikli can stop waiting for a pipe that stays open. `piped` makes what it sends of what
/// it read, and the thread ends when the pipe closes or nobody listens any more.
fn read_on_its_own_thread(
    mut pipe: impl Read + Send + 'static,
    piped: fn(Vec<u8>) -> Piped,
    sender: Sender<Piped>,
) {
    std::thread::spawn(move || {
        let mut chunk = [0; 4096];
        while let Ok(read) = pipe.read(&mut chunk)
            && read > 0
        {
            if sender.send(piped(chunk[..read].to_vec())).is_err() {
                return;
            }
        }
        let _ = sender.send(Piped::Closed);
    });
}

/// git's error output so far, whose lines of progress go on to a long operation as they end. git
/// redraws a progress line after a carriage return.
#[derive(Default)]
struct ProgressLines {
    captured: Vec<u8>,
    line_start: usize,
}

impl ProgressLines {
    fn add(&mut self, bytes: &[u8], operation: &OperationRun) {
        self.captured.extend_from_slice(bytes);
        while let Some(end) = self.captured[self.line_start..]
            .iter()
            .position(|byte| matches!(byte, b'\r' | b'\n'))
        {
            let line = &self.captured[self.line_start..self.line_start + end];
            report_progress_in(line, operation);
            self.line_start += end + 1;
        }
    }

    /// The whole output, once nothing more comes.
    fn finish(self, operation: &OperationRun) -> Vec<u8> {
        report_progress_in(&self.captured[self.line_start..], operation);
        self.captured
    }
}

/// Tells `operation` of the progress in this line of git's error output, when there is any.
fn report_progress_in(line: &[u8], operation: &OperationRun) {
    if let Some(progress) = Progress::parse(&hide_url_passwords(&String::from_utf8_lossy(line))) {
        operation.report(progress);
    }
}

impl Invocation {
    pub fn stdout_text(&self) -> String {
        String::from_utf8_lossy(&self.stdout).into_owned()
    }

    /// Whether a commit of this run failed because the program that signs it or one of its hooks
    /// did. git leaves a cherry-pick or a rebase that failed so half done as it leaves one it
    /// stopped on a commit left empty, so only this tells the two apart.
    pub fn signing_or_hook_failed(&self) -> bool {
        self.signing_failed || self.failed_hook.is_some()
    }

    /// This run of `git clone`, with only what a hook wrote in its error output, as far as that
    /// can be told: without the line that names the folder, the first one, in the user's language,
    /// and without the progress of git and of the remote.
    pub fn without_clone_reports(&self) -> Self {
        let mut kept = String::new();
        for line in self.stderr.split_inclusive('\n').skip(1) {
            let text = line.trim_end_matches(['\r', '\n']);
            // git redraws a progress line after a carriage return.
            let last_drawn = text.rsplit('\r').next().unwrap_or(text);
            if !last_drawn.starts_with("remote: ") && Progress::parse(last_drawn).is_none() {
                kept.push_str(last_drawn);
                kept.push('\n');
            }
        }
        Self {
            success: self.success,
            stdout: self.stdout.clone(),
            stderr: kept,
            failed_hook: self.failed_hook.clone(),
            failed_fetches: self.failed_fetches.clone(),
            submodule_fetch_failed: self.submodule_fetch_failed,
            signing_failed: self.signing_failed,
            credentials_refused: self.credentials_refused,
            cancelled: self.cancelled,
            last_hook: self.last_hook.clone(),
            interrupted_hook: self.interrupted_hook.clone(),
            unfinished_hook: self.unfinished_hook.clone(),
        }
    }

    /// This run, as a success when what kept it from one came once git's work was done, which
    /// `after_work`, the hooks git runs then, tells: the user cancelled it while one of them ran,
    /// or just as one ended, or one of them failed. [`Self::unfinished_hook`] then names the hook,
    /// unless the cancel came just as it ended, which leaves nothing to tell.
    ///
    /// `after_work` must name only hooks git runs once the whole of its work is done, not between
    /// two steps of it.
    pub fn done_despite_hooks(mut self, after_work: &[&str]) -> Self {
        let runs_after_work = |hook: &Option<String>| {
            hook.as_deref()
                .is_some_and(|hook| after_work.contains(&hook))
        };
        let unfinished = if self.cancelled && runs_after_work(&self.last_hook) {
            // Hooks run one at a time, so the one it waited on, if any, is the last it started.
            self.interrupted_hook
                .clone()
                .filter(|_| runs_after_work(&self.interrupted_hook))
                .map(|hook| UnfinishedHook::Cancelled { hook })
        } else if !self.success && !self.cancelled && runs_after_work(&self.failed_hook) {
            self.failed_hook.clone().map(|hook| UnfinishedHook::Failed {
                hook,
                output: self.stderr.clone(),
            })
        } else {
            return self;
        };
        self.success = true;
        self.cancelled = false;
        self.failed_hook = None;
        self.unfinished_hook = unfinished;
        self
    }
}

/// What git reports about one run outside its messages, which is the same in every language. It
/// is the only place that tells which hook runs or failed, as git itself says nothing about it.
struct RunTrace {
    /// What git's trace of the run has said so far, without its command lines. Empty for a run
    /// without a trace, which then reports no hook.
    children: Arc<Mutex<ChildRuns>>,
    source: TraceSource,
    /// What git gets as its target for the trace.
    git_target: OsString,
    /// The empty file gikli's credential helper creates when a remote refuses the credentials.
    refused_credentials_file: PathBuf,
}

/// Where the trace of a run reaches gikli.
enum TraceSource {
    /// The run has no trace.
    None,
    /// A git on this machine writes to a reader.
    Reader(TraceReader),
    /// The git inside WSL has its events forwarded on its error output.
    Forwarded(ForwardedEvents),
}

impl RunTrace {
    /// The trace of a run of `program`. When it cannot be read, git runs without one, as it can do
    /// its work all the same, and gikli does not fall back to a file.
    fn new(program: &GitProgram, can_read: bool) -> Self {
        let children = Arc::new(Mutex::new(ChildRuns::default()));
        let mut source = TraceSource::None;
        let mut git_target = OsString::from(trace::NO_TRACE);
        if can_read {
            match program {
                GitProgram::Native(_) => {
                    if let Ok((reader, target)) = TraceReader::start(children.clone()) {
                        source = TraceSource::Reader(reader);
                        git_target = target;
                    }
                }
                // The forwarder gives git its target, and git runs with this one without it.
                GitProgram::Wsl { .. } => {
                    if let Ok(forwarded) = ForwardedEvents::new(children.clone()) {
                        source = TraceSource::Forwarded(forwarded);
                    }
                }
            }
        }
        let refused_credentials_file =
            std::env::temp_dir().join(format!("{}.refused", trace::new_run_name()));
        Self {
            children,
            source,
            git_target,
            refused_credentials_file,
        }
    }

    /// The marker of the events the git inside WSL forwards in its error output.
    fn forwarding_marker(&self) -> Option<&str> {
        match &self.source {
            TraceSource::Forwarded(forwarded) => Some(forwarded.marker()),
            _ => None,
        }
    }

    /// `stderr`, a piece of git's error output, without the events in it.
    fn take_events_from(&mut self, stderr: &[u8]) -> Vec<u8> {
        match &mut self.source {
            TraceSource::Forwarded(forwarded) => forwarded.take_from(stderr),
            _ => stderr.to_vec(),
        }
    }

    /// What is left of git's error output now that it has ended.
    fn stderr_ended(&mut self) -> Vec<u8> {
        match &mut self.source {
            TraceSource::Forwarded(forwarded) => forwarded.finish(),
            _ => Vec::new(),
        }
    }

    /// Takes what is left of the trace, once git has ended. A process a hook started that is still
    /// running does not hold this back.
    fn run_ended(&mut self) {
        if let TraceSource::Reader(reader) = &mut self.source {
            reader.finish();
        }
    }

    /// The hook that ended with an error in the run, as the git gikli started saw it.
    fn failed_hook(&self) -> Option<String> {
        lock(&self.children).failed_hook()
    }

    /// The remotes whose own git failed in the run, as the git gikli started saw it.
    fn failed_fetches(&self) -> Vec<String> {
        lock(&self.children).failed_fetches()
    }

    /// Whether a fetch into a submodule failed in the run, as the git gikli started saw it.
    fn submodule_fetch_failed(&self) -> bool {
        lock(&self.children).submodule_fetch_failed()
    }

    /// Whether the program that signs a commit failed in the run, as the git gikli started saw it.
    fn signing_failed(&self) -> bool {
        lock(&self.children).signing_failed()
    }

    /// The hook running now, as the git gikli started sees it.
    fn running_hook(&self) -> Option<String> {
        lock(&self.children).running_hook()
    }

    /// The last hook the git gikli started has started, running or not.
    fn last_hook(&self) -> Option<String> {
        lock(&self.children).last_hook()
    }
}

impl Drop for RunTrace {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.refused_credentials_file);
    }
}

#[cfg(unix)]
pub(crate) fn path_from_bytes(bytes: &[u8]) -> PathBuf {
    use std::os::unix::ffi::OsStrExt;
    PathBuf::from(std::ffi::OsStr::from_bytes(bytes))
}

/// git for Windows writes paths as UTF-8.
#[cfg(not(unix))]
pub(crate) fn path_from_bytes(bytes: &[u8]) -> PathBuf {
    PathBuf::from(String::from_utf8_lossy(bytes).into_owned())
}

/// gikli is a windowed app: on Windows, git would otherwise flash a console window.
#[cfg(windows)]
fn hide_console_window(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    command.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_console_window(_command: &mut Command) {}

/// Runs git in a session of its own, with no controlling terminal. A hook that opens `/dev/tty`
/// then fails at once, even when gikli was started from a terminal, where it would otherwise wait
/// for an answer nobody knows it asked for.
#[cfg(unix)]
fn detach_from_terminal(command: &mut Command) {
    use std::os::unix::process::CommandExt;
    // SAFETY: `setsid` is async-signal-safe and touches no memory of the parent.
    unsafe {
        command.pre_exec(|| {
            if libc::setsid() == -1 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
}

/// On Windows, `/dev/tty` fails by itself in a hook, as no terminal is attached. A native program
/// that reads the console directly (`CONIN$`) is the exception: the shell that runs the hook gives
/// it a hidden console, whatever flags git starts with, and it waits there until it is killed.
/// gikli keeps answering meanwhile and cannot tell it from a hook that takes long, so it leaves it
/// to the user to cancel the operation.
#[cfg(not(unix))]
fn detach_from_terminal(_command: &mut Command) {}

/// Finds git and checks its version. The order is the `configured` path when there is one, then
/// git on PATH, then on Windows the git inside WSL.
pub(crate) fn check(
    configured: Option<PathBuf>,
    host: &HostEnvironment,
    log: &Arc<OperationLog>,
) -> GitCheck {
    if let Some(executable) = configured {
        return check_executable(executable, GitSource::Configured, host, log);
    }
    if let Some(executable) = find_on_path(host, "git") {
        return check_executable(executable, GitSource::Path, host, log);
    }
    if cfg!(windows)
        && let Some(wsl) = find_on_path(host, "wsl")
    {
        return check_executable(wsl, GitSource::Wsl, host, log);
    }
    GitCheck::NotFound {
        minimum: MINIMUM_GIT_VERSION,
    }
}

/// Finds `wsl.exe` and checks the version of the git inside the distribution of `share`.
pub(crate) fn check_wsl(
    share: &WslShare,
    host: &HostEnvironment,
    log: &Arc<OperationLog>,
) -> GitCheck {
    let Some(wsl) = find_on_path(host, "wsl") else {
        return GitCheck::NotFound {
            minimum: MINIMUM_GIT_VERSION,
        };
    };
    let program = GitProgram::Wsl {
        wsl: wsl.clone(),
        share: Some(share.clone()),
    };
    check_program(program, wsl, GitSource::Wsl, host, log)
}

/// Checks the version of the git at `executable`, found from `source`.
pub(crate) fn check_executable(
    executable: PathBuf,
    source: GitSource,
    host: &HostEnvironment,
    log: &Arc<OperationLog>,
) -> GitCheck {
    let Some(executable) = executable_file(&executable) else {
        return GitCheck::Missing { executable };
    };
    let program = GitProgram::found(executable.clone(), source);
    check_program(program, executable, source, host, log)
}

/// Runs `git --version` with `program` and checks the version. `executable` and `source` are
/// what the result reports.
fn check_program(
    program: GitProgram,
    executable: PathBuf,
    source: GitSource,
    host: &HostEnvironment,
    log: &Arc<OperationLog>,
) -> GitCheck {
    let runner = GitRunner::new(program, host.clone(), log.clone());
    let version = runner
        .run(&std::env::temp_dir(), &["--version"])
        .ok()
        .filter(|output| output.success)
        .and_then(|output| GitVersion::parse(&output.stdout_text()));
    match version {
        None => GitCheck::Unrecognized { executable, source },
        Some(version) if version < MINIMUM_GIT_VERSION => GitCheck::TooOld {
            executable,
            source,
            version,
            minimum: MINIMUM_GIT_VERSION,
        },
        Some(version) => GitCheck::Ready {
            executable,
            source,
            version,
        },
    }
}

/// The file `path` names: `path` itself, or on Windows `path` with `.exe` when the user left it
/// out, as a terminal allows.
fn executable_file(path: &Path) -> Option<PathBuf> {
    if path.is_file() {
        return Some(path.to_path_buf());
    }
    let suffix = std::env::consts::EXE_SUFFIX;
    if suffix.is_empty() || path.extension().is_some() {
        return None;
    }
    let mut with_suffix = path.as_os_str().to_owned();
    with_suffix.push(suffix);
    let with_suffix = PathBuf::from(with_suffix);
    with_suffix.is_file().then_some(with_suffix)
}

/// Finds the executable `program` in the folders of PATH.
fn find_on_path(host: &HostEnvironment, program: &str) -> Option<PathBuf> {
    let name: OsString = format!("{program}{}", std::env::consts::EXE_SUFFIX).into();
    host.path_folders()
        .into_iter()
        .map(|folder| folder.join(&name))
        .find(|candidate| candidate.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::events::EventBus;

    /// A folder of its own with a git that sees no configuration of this machine, and no repository
    /// around the folder.
    struct Sandbox {
        dir: tempfile::TempDir,
        log: Arc<OperationLog>,
        runner: GitRunner,
    }

    impl Sandbox {
        fn new() -> Self {
            let dir = tempfile::tempdir().expect("a temporary folder");
            let root = dunce::canonicalize(dir.path()).expect("its absolute form");
            let config = root.join("gitconfig");
            std::fs::write(&config, "[user]\n\tname = Me\n\temail = me@example.com\n")
                .expect("write the configuration");
            let mut host = HostEnvironment::current();
            host.set("GIT_CONFIG_GLOBAL", config);
            host.set("GIT_CONFIG_NOSYSTEM", "1");
            host.set("GIT_CEILING_DIRECTORIES", &root);
            let log = Arc::new(OperationLog::new(Arc::new(EventBus::default())));
            let runner = GitRunner::new(GitProgram::Native("git".into()), host, log.clone());
            Self { dir, log, runner }
        }

        fn root(&self) -> &Path {
            self.dir.path()
        }

        fn git(&self, args: &[&str]) {
            let run = self.runner.run(self.root(), args).expect("git starts");
            assert!(run.success, "{args:?}: {}", run.stderr);
        }

        /// Whether the run gikli made last failed, with the exit code it ended with.
        fn last(&self) -> (Option<i32>, bool) {
            let entry = self.log.entries().pop().expect("the run is logged");
            (entry.exit_code, entry.failed)
        }

        /// Runs `args`, whose exit code `answers` git may give as an answer, and returns what the
        /// operation log says of the run.
        fn ask(&self, args: &[&str], answers: &'static [i32]) -> (Option<i32>, bool) {
            self.runner
                .ask(self.root(), args, answers)
                .expect("git starts");
            self.last()
        }

        /// Breaks the configuration of the repository, so git cannot read it.
        fn break_the_configuration(&self) {
            std::fs::write(self.root().join(".git/config"), "[broken\n").expect("break it");
        }
    }

    #[test]
    fn only_the_exit_codes_asked_for_are_answers() {
        let sandbox = Sandbox::new();
        let verify = ["rev-parse", "--verify", "--quiet", "HEAD"];
        let detached = ["symbolic-ref", "--quiet", "HEAD"];
        let configured = ["config", "--get", "core.pager"];
        assert_eq!(sandbox.ask(&verify, &[1]), (Some(128), true));
        assert_eq!(sandbox.ask(&detached, &[1]), (Some(128), true));

        sandbox.git(&["init", "--quiet"]);
        assert_eq!(sandbox.ask(&verify, &[1]), (Some(1), false));
        assert_eq!(sandbox.ask(&configured, &[1]), (Some(1), false));
        sandbox.git(&["commit", "--quiet", "--allow-empty", "--message", "First"]);
        assert_eq!(sandbox.ask(&verify, &[1]), (Some(0), false));

        let ancestor = ["merge-base", "--is-ancestor", "HEAD", "HEAD~0"];
        assert_eq!(sandbox.ask(&ancestor, &[1]), (Some(0), false));
        let unknown = "0123456789012345678901234567890123456789";
        let of_unknown = ["merge-base", "--is-ancestor", unknown, "HEAD"];
        assert_eq!(sandbox.ask(&of_unknown, &[1]), (Some(128), true));
        sandbox.git(&["switch", "--quiet", "--orphan", "other"]);
        sandbox.git(&["commit", "--quiet", "--allow-empty", "--message", "Other"]);
        let reached = ["merge-base", "--is-ancestor", "main", "other"];
        sandbox.git(&["branch", "main", "HEAD"]);
        sandbox.git(&["commit", "--quiet", "--allow-empty", "--message", "More"]);
        let not_reached = ["merge-base", "--is-ancestor", "other", "main"];
        assert_eq!(sandbox.ask(&not_reached, &[1]), (Some(1), false));
        assert_eq!(sandbox.ask(&reached, &[1]), (Some(0), false));

        sandbox.break_the_configuration();
        assert_eq!(sandbox.ask(&configured, &[1]), (Some(128), true));
    }

    #[test]
    fn what_git_wrote_can_tell_whether_an_exit_code_is_an_answer() {
        let sandbox = Sandbox::new();
        std::fs::write(sandbox.root().join("a"), "a\n").expect("write a");
        std::fs::write(sandbox.root().join("b"), "b\n").expect("write b");
        let compare = |other: &str| {
            let args = ["diff", "--no-index", "--", "a", other];
            sandbox
                .runner
                .ask_when(sandbox.root(), &args, |code, stdout, _| {
                    code == 1 && !stdout.is_empty()
                })
                .expect("git starts");
            sandbox.last()
        };

        assert_eq!(compare("b"), (Some(1), false));
        assert_eq!(compare("missing"), (Some(1), true));
    }

    #[test]
    fn a_run_that_asks_for_no_exit_code_failed_with_any_but_0() {
        let sandbox = Sandbox::new();
        sandbox.git(&["init", "--quiet"]);

        sandbox
            .runner
            .run(
                sandbox.root(),
                &["rev-parse", "--verify", "--quiet", "HEAD"],
            )
            .expect("git starts");

        assert_eq!(sandbox.last(), (Some(1), true));
    }

    #[test]
    fn a_command_gikli_does_not_know_to_be_a_read_is_none() {
        for read in [
            &["--version"][..],
            &["--literal-pathspecs", "diff", "--", "a"],
            &["config", "--get", "user.name"],
            &["config", "--null", "--get-regexp", "^remote"],
            &["config", "--bool", "core.ignorecase"],
            &["symbolic-ref", "--quiet", "HEAD"],
            &["stash", "list"],
            &["remote"],
            &["worktree", "list", "--porcelain"],
            &[
                "-c",
                "alias.gikli-print-template=!true",
                "gikli-print-template",
            ],
        ] {
            assert!(only_reads(read), "{read:?}");
        }
        for change in [
            &["frobnicate"][..],
            &["config", "--global", "--add", "safe.directory", "--get"],
            &["config", "--local", "--", "user.name", "--get"],
            &["config", "--end-of-options", "branch.a.remote", "origin"],
            &["symbolic-ref", "HEAD", "refs/heads/a"],
            &["stash", "push"],
            &["remote", "add", "--", "origin", "url"],
            &["--literal-pathspecs", "add", "--", "diff"],
            &["merge-tree", "--write-tree", "a", "b"],
            &[],
        ] {
            assert!(!only_reads(change), "{change:?}");
        }
    }
}
