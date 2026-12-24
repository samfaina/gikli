//! Test harness for gikli.
//!
//! Every test drives gikli through its application interface ([`gikli_core::Gikli`]) and checks the
//! outcome a second way with plain git, except those of `tests/git_facts.rs`, which pin with plain
//! git alone what git does for features not built yet. The helpers here build that world: a
//! [`Sandbox`] holds throwaway repositories created with the real git executable in a temporary
//! folder, local bare repositories that act as remotes, and an isolated git configuration so the
//! developer's own settings never leak into a test.

use std::collections::HashSet;
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use gikli_core::{Event, Gikli, HostEnvironment};
use sysinfo::{
    Pid, Process, ProcessRefreshKind, ProcessStatus, ProcessesToUpdate, System, UpdateKind,
};
use tempfile::TempDir;

mod driving;
mod http_remote;

pub use driving::{
    changelist, conflicts_left, local_upstream, log_subjects, opened, opened_project, path_bufs,
    paths, paths_in, push_target, read_changes, step, the_notification, unversioned_paths,
    upstream,
};
pub use http_remote::HttpRemote;

use http_remote::Refusal;

/// The process of the console of a program on Windows.
const CONSOLE_HOST: &str = "conhost.exe";

/// Makes git take every repository for someone else's.
const OWNED_BY_SOMEONE_ELSE: &str = "GIT_TEST_ASSUME_DIFFERENT_OWNER";

/// The variables through which the shell that runs the tests passes configuration to git, such as
/// one that forbids asking for credentials. That configuration is the developer's, so neither
/// gikli nor a plain git of the harness sees it.
const SHELL_GIT_CONFIGURATION: [&str; 2] = ["GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS"];

/// A plain git command that sees none of the [`SHELL_GIT_CONFIGURATION`].
pub(crate) fn plain_git() -> Command {
    let mut git = Command::new("git");
    for name in SHELL_GIT_CONFIGURATION {
        git.env_remove(name);
    }
    git
}

/// Two Changelists as gikli stored them in version 1 of the format: Changes, which is active, and
/// Feature, with no files. This pins that format, which every later gikli must still read.
pub const TWO_CHANGELISTS: &str = r#"{
  "version": 1,
  "active": "changes",
  "head": null,
  "changelists": [
    { "id": "changes", "name": "Changes", "files": [] },
    { "id": "feature", "name": "Feature", "files": [] }
  ]
}"#;

/// The moment [`TestRepository::git_at`] counts its minutes from, in seconds since the epoch.
pub const FIRST_MINUTE: i64 = 1_700_000_000;

/// The moment `minute` minutes after [`FIRST_MINUTE`], in seconds since the epoch.
pub fn minute_as_seconds(minute: i64) -> i64 {
    FIRST_MINUTE + minute * 60
}

/// How long anything a test waits for may take. Generous, for slow CI machines, and far below what
/// a process left alive would take to end: never.
pub const DEADLINE: Duration = Duration::from_secs(60);

/// Waits for `condition` to hold, for at most [`DEADLINE`]. `what` says what the test waits for.
pub fn wait_until(what: &str, condition: impl Fn() -> bool) {
    let give_up = Instant::now() + DEADLINE;
    while !condition() {
        assert!(Instant::now() < give_up, "waited in vain for {what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Waits for the hook `hook` of a running operation to be reported on `events`, for at most
/// [`DEADLINE`], and returns the operation's id.
pub fn wait_for_hook(events: &Receiver<Event>, hook: &str) -> u64 {
    let give_up = Instant::now() + DEADLINE;
    loop {
        let left = give_up.saturating_duration_since(Instant::now());
        match events.recv_timeout(left) {
            Ok(Event::OperationHook {
                id,
                hook: Some(running),
            }) if running == hook => return id,
            Ok(_) => {}
            Err(error) => panic!("{hook} was not reported: {error}"),
        }
    }
}

/// Whether the tests of speed check their budgets, which they do only when `GIKLI_CHECK_BUDGETS`
/// is set, as `npm run test:performance` sets it. Without it they report their timings and check
/// only what does not depend on time, so a loaded machine or a shared CI runner does not fail
/// them.
pub fn checks_budgets() -> bool {
    std::env::var_os("GIKLI_CHECK_BUDGETS").is_some()
}

/// A temporary folder with its own git configuration, holding the repositories of one test.
pub struct Sandbox {
    dir: Option<TempDir>,
    root: PathBuf,
}

impl Sandbox {
    pub fn new() -> Self {
        let dir = tempfile::Builder::new()
            .prefix("gikli-test-")
            .tempdir()
            .expect("create sandbox folder");
        let root = dunce::canonicalize(dir.path()).expect("canonicalize sandbox folder");
        fs::write(
            root.join(".gitconfig"),
            "[user]\n\tname = Test User\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n",
        )
        .expect("write sandbox git configuration");
        Self {
            dir: Some(dir),
            root,
        }
    }

    /// The sandbox folder. Nothing above it is ever treated as a repository.
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// The environment gikli runs in: the real one, with git's global configuration replaced by
    /// the sandbox's and repository discovery stopped at the sandbox folder.
    pub fn host_environment(&self) -> HostEnvironment {
        let mut host = HostEnvironment::current();
        for name in SHELL_GIT_CONFIGURATION {
            host.remove(name);
        }
        for (name, value) in self.git_environment() {
            host.set(name, value);
        }
        host
    }

    fn git_environment(&self) -> Vec<(OsString, OsString)> {
        vec![
            (
                "GIT_CONFIG_GLOBAL".into(),
                self.root.join(".gitconfig").into(),
            ),
            ("GIT_CONFIG_NOSYSTEM".into(), "1".into()),
            ("GIT_CEILING_DIRECTORIES".into(), self.root.clone().into()),
            // The remotes of a test are on this machine, whatever proxy the developer uses.
            ("NO_PROXY".into(), "*".into()),
            ("no_proxy".into(), "*".into()),
        ]
    }

    /// Appends to the sandbox's global git configuration, as a user would edit `~/.gitconfig`.
    pub fn configure(&self, text: &str) {
        let path = self.root.join(".gitconfig");
        let mut config = fs::read_to_string(&path).expect("read sandbox git configuration");
        config.push_str(text);
        fs::write(path, config).expect("write sandbox git configuration");
    }

    /// Creates an SSH key in the file `key` with `passphrase`, which may be empty, using the real
    /// `ssh-keygen`, found as git finds it to sign.
    pub fn create_ssh_key(&self, key: &Path, passphrase: &str) {
        let alias = format!(
            "alias.create-key=!ssh-keygen -q -t ed25519 -N '{passphrase}' -C signing -f '{}'",
            as_git_writes_it(key)
        );
        let created = git_output(
            &self.root,
            &self.git_environment(),
            ["-c", &alias, "create-key"],
        );
        assert!(created.status.success(), "create the key: {created:?}");
    }

    /// Makes every commit signed in the SSH format with the key in the file `key`, as a user would
    /// in `~/.gitconfig`. git signs with the real `ssh-keygen`.
    pub fn sign_commits_with_ssh_key(&self, key: &Path) {
        self.configure(&format!(
            "[commit]\n\tgpgSign = true\n[gpg]\n\tformat = ssh\n[user]\n\tsigningKey = {}\n",
            as_git_writes_it(key)
        ));
    }

    /// Whether this git has the setting that forbids asking for credentials, added in git 2.46.
    pub fn git_knows_credential_interactive(&self) -> bool {
        self.git_is_at_least(2, 46)
    }

    /// Whether this git has the setting that has a rebase move the other branches on the commits it
    /// rebases, `rebase.updateRefs`, added in git 2.38. An older git ignores it.
    pub fn git_knows_rebase_update_refs(&self) -> bool {
        self.git_is_at_least(2, 38)
    }

    /// Whether the git under test shows what the signing program wrote when it failed, as
    /// [`GIT_SHOWING_THE_SIGNING_OUTPUT`] tells.
    pub fn git_shows_what_the_signing_program_wrote(&self) -> bool {
        let (major, minor) = GIT_SHOWING_THE_SIGNING_OUTPUT;
        self.git_is_at_least(major, minor)
    }

    /// Whether the git under test is version `major.minor` or later, as `git --version` reports.
    pub fn git_is_at_least(&self, major: u32, minor: u32) -> bool {
        let version = git_output(&self.root, &self.git_environment(), ["--version"]);
        version_is_at_least(&String::from_utf8_lossy(&version.stdout), major, minor)
    }

    /// Makes every transfer of objects out of the sandbox's remotes hold until it is let through:
    /// what a clone or a fetch asks a remote for, before any hook of theirs runs. A remote sends
    /// objects only when it has some the asking repository lacks.
    pub fn hold_transfers(&self) -> HeldTransfers {
        let held = HeldTransfers {
            holding: self.root.join("transfer-is-held"),
            through: self.root.join("transfers-go-through"),
        };
        let script = self.root.join("hold-transfers.sh");
        fs::write(
            &script,
            format!(
                "if [ -e '{}' ]; then exec \"$@\"; fi\n: > '{}'\nwhile :; do sleep 1; done\n",
                as_git_writes_it(&held.through),
                as_git_writes_it(&held.holding),
            ),
        )
        .expect("write the script");
        // Read by git's upload-pack only from protected configuration, such as the global one.
        self.configure(&format!(
            "[uploadpack]\n\tpackObjectsHook = sh '{}'\n",
            as_git_writes_it(&script)
        ));
        held
    }

    /// Lets git clone submodules from `file://` URLs, which it refuses unless the user allows it.
    pub fn allow_local_submodules(&self) {
        self.configure("[protocol \"file\"]\n\tallow = always\n");
    }

    /// Installs `script` as the hook `name` of every repository in the sandbox, as a user would
    /// with `core.hooksPath` in `~/.gitconfig`.
    pub fn hook(&self, name: &str, script: &str) {
        let folder = self.folder("hooks");
        self.write_script(&folder.join(name), script);
        self.configure(&format!(
            "[core]\n\thooksPath = {}\n",
            as_git_writes_it(&folder)
        ));
    }

    /// Installs the hook `name` of every repository in the sandbox, as [`Self::hook`] does, to hold
    /// the git command that runs it whenever `condition`, a shell condition on the hook's arguments,
    /// holds, until [`HeldHook::while_held`] releases it.
    pub fn held_hook(&self, name: &str, condition: &str) -> HeldHook {
        let markers = self.folder("held-hook");
        let held = HeldHook {
            holding: markers.join("holding"),
            released: markers.join("released"),
        };
        self.hook(
            name,
            &format!(
                "{condition} || exit 0\n: > '{}'\nwhile [ ! -e '{}' ]; do sleep 1; done\n",
                as_git_writes_it(&held.holding),
                as_git_writes_it(&held.released)
            ),
        );
        held
    }

    /// Writes `script` at `path` as a shell script git can start. It exits at once when its first
    /// argument is `--version`, as `wait_until_runnable` starts it to find out whether it can run.
    pub fn write_script(&self, path: &Path, script: &str) {
        fs::write(
            path,
            format!("#!/bin/sh\nif [ \"$1\" = --version ]; then exit 0; fi\n{script}\n"),
        )
        .expect("write script");
        make_executable(path);
        wait_until_runnable(path);
    }

    /// Installs `script` as what git starts for ssh, with `core.sshCommand` in `~/.gitconfig`. A test
    /// cannot count on an SSH server, so this plays the ssh client and the server together. It
    /// asks and reports as OpenSSH does, in OpenSSH's own words.
    pub fn ssh_stand_in(&self, script: &str) {
        let path = self.folder("ssh-stand-in").join("ssh");
        self.write_script(&path, script);
        self.configure(&format!(
            "[core]\n\tsshCommand = \\\"{}\\\"\n",
            as_git_writes_it(&path)
        ));
    }

    /// gikli, running in the sandbox's environment.
    pub fn gikli(&self) -> Gikli {
        self.gikli_in(self.host_environment())
    }

    /// gikli, running in the sandbox's environment, with Staging mode turned on.
    pub fn gikli_in_staging_mode(&self) -> Gikli {
        let gikli = self.gikli();
        gikli.set_staging_mode(true).expect("turn on Staging mode");
        gikli
    }

    /// gikli, running in `host`. Every gikli of one sandbox shares the sandbox's configuration
    /// folder, as every start of the app shares the user's.
    pub fn gikli_in(&self, host: HostEnvironment) -> Gikli {
        Gikli::new(host, &self.config_folder())
    }

    /// gikli, running in the sandbox's environment, which brings prompts to the user through the
    /// askpass program at `askpass`: pass [`askpass!`].
    pub fn gikli_with_prompts(&self, askpass: &str) -> Gikli {
        let mut gikli = self.gikli();
        gikli
            .bring_prompts_through(askpass.into())
            .expect("start the askpass bridge");
        gikli
    }

    /// Where gikli keeps its application settings and its Projects in this sandbox.
    pub fn config_folder(&self) -> PathBuf {
        self.root.join("gikli-settings")
    }

    /// A plain folder that is not inside any repository.
    pub fn folder(&self, name: &str) -> PathBuf {
        let path = self.root.join(name);
        fs::create_dir_all(&path).expect("create folder");
        path
    }

    /// Whether plain git considers `folder` part of a repository's working tree.
    pub fn is_inside_repository_by_git(&self, folder: &Path) -> bool {
        git_output(
            folder,
            &self.git_environment(),
            ["rev-parse", "--is-inside-work-tree"],
        )
        .status
        .success()
    }

    /// A new repository with no commits, created with `git init`.
    pub fn repository(&self, name: &str) -> TestRepository {
        let repository = self.repository_handle(self.folder(name));
        repository.git(&["init", "--quiet"]);
        repository
    }

    /// A handle to the repository at `root`, created by something other than the sandbox.
    pub fn existing_repository(&self, root: &Path) -> TestRepository {
        self.repository_handle(root.to_path_buf())
    }

    /// A new bare repository that acts as a remote, created with `git init --bare`.
    pub fn bare_remote(&self, name: &str) -> TestRepository {
        let repository = self.repository_handle(self.folder(name));
        repository.git(&["init", "--quiet", "--bare"]);
        repository
    }

    /// Serves the bare repository `remote` over HTTP until the result is dropped, to whoever gives
    /// this `username` and `password`.
    pub fn http_remote(
        &self,
        remote: &TestRepository,
        username: &str,
        password: &str,
    ) -> HttpRemote {
        HttpRemote::serve(
            remote.root.clone(),
            self.git_environment(),
            Refusal::unless_authorized(username, password),
        )
    }

    /// Serves the bare repository `remote` over HTTP until the result is dropped, answering every
    /// request with `status`, such as `403 Forbidden`.
    pub fn http_remote_answering(&self, remote: &TestRepository, status: &str) -> HttpRemote {
        HttpRemote::serve(
            remote.root.clone(),
            self.git_environment(),
            Refusal::Always {
                status: status.to_owned(),
                text: None,
            },
        )
    }

    /// Serves the bare repository `remote` over HTTP until the result is dropped, answering every
    /// request with `status` and `text`, a plain text body, as a hosting service words why.
    pub fn http_remote_saying(
        &self,
        remote: &TestRepository,
        status: &str,
        text: &str,
    ) -> HttpRemote {
        HttpRemote::serve(
            remote.root.clone(),
            self.git_environment(),
            Refusal::Always {
                status: status.to_owned(),
                text: Some(text.to_owned()),
            },
        )
    }

    /// Checks with plain git that the clone at `target` holds what `remote` holds: its HEAD is the
    /// commit of `remote`'s `main`.
    pub fn assert_cloned(&self, remote: &TestRepository, target: &Path) {
        assert_eq!(
            self.existing_repository(target).git(&["rev-parse", "HEAD"]),
            remote.git(&["rev-parse", "main"])
        );
    }

    /// Clones `remote` into a new folder with plain git.
    pub fn clone_of(&self, remote: &TestRepository, name: &str) -> TestRepository {
        let root = self.root.join(name);
        run_git(
            &self.root,
            &self.git_environment(),
            &[
                "clone".into(),
                "--quiet".into(),
                remote.root.clone().into(),
                root.clone().into(),
            ],
        );
        self.repository_handle(root)
    }

    fn repository_handle(&self, root: PathBuf) -> TestRepository {
        TestRepository {
            root,
            env: self.git_environment(),
        }
    }

    /// An environment whose PATH holds only a stand-in git that reports `version` and records
    /// every invocation. `stand_in` is the path of the `fake-git` binary: pass [`fake_git!`].
    pub fn host_with_fake_git(&self, stand_in: &str, version: &str) -> (HostEnvironment, FakeGit) {
        let fake = self.fake_git_in("fake-bin", stand_in, version);
        (self.host_with_path(&fake.bin), fake)
    }

    /// An environment whose PATH holds no git, only a stand-in `wsl` whose git reports
    /// `version`, as on Windows with WSL and no native git. `stand_in` is the path of the
    /// `fake-git` binary: pass [`fake_git!`].
    pub fn host_with_fake_wsl(&self, stand_in: &str, version: &str) -> (HostEnvironment, FakeGit) {
        let fake = self.fake_program_in("fake-wsl", "wsl", stand_in, version);
        (self.host_with_path(&fake.bin), fake)
    }

    /// On Windows with WSL and a git inside it: an environment whose PATH holds the real
    /// `wsl.exe` and no native git. None elsewhere, so the test that asks can skip.
    pub fn host_with_real_wsl_only(&self) -> Option<HostEnvironment> {
        let wsl = real_wsl()?;
        Some(self.host_with_path(wsl.parent()?))
    }

    /// A stand-in git that reports `version`, installed in the folder `name` and on no PATH, as
    /// a git the user installed somewhere of their own. `stand_in` is the path of the `fake-git`
    /// binary: pass [`fake_git!`].
    pub fn fake_git_in(&self, name: &str, stand_in: &str, version: &str) -> FakeGit {
        self.fake_program_in(name, "git", stand_in, version)
    }

    /// Installs the `fake-git` binary as `program` in the folder `name`, answering `--version`
    /// with `git version {version}`.
    fn fake_program_in(&self, name: &str, program: &str, stand_in: &str, version: &str) -> FakeGit {
        let bin = self.folder(name);
        let executable = bin.join(format!("{program}{}", std::env::consts::EXE_SUFFIX));
        fs::copy(stand_in, &executable).expect("install fake git");
        fs::write(
            bin.join("fake-git-version"),
            format!("git version {version}\n"),
        )
        .expect("write fake git version");
        wait_until_runnable(&executable);
        // Start the invocation log empty: only gikli's runs belong in it.
        let _ = fs::remove_file(bin.join("fake-git-invocations"));
        FakeGit { bin, executable }
    }

    /// The real git executable at a path that is not on the PATH: the copy in git's own
    /// `libexec/git-core` folder, as a user would point gikli at a git of their choice.
    pub fn real_git_elsewhere(&self) -> PathBuf {
        let exec_path = git_output(&self.root, &self.git_environment(), ["--exec-path"]);
        assert!(exec_path.status.success(), "git --exec-path failed");
        let folder = String::from_utf8(exec_path.stdout).expect("git output is UTF-8");
        let executable =
            Path::new(folder.trim_end()).join(format!("git{}", std::env::consts::EXE_SUFFIX));
        assert!(executable.is_file(), "no git at {}", executable.display());
        dunce::canonicalize(&executable).expect("canonicalize git's path")
    }

    /// The sandbox's environment, where the real git takes every repository for someone else's:
    /// the variable git's own tests use, as a test cannot own a folder as another user.
    pub fn host_where_repositories_belong_to_someone_else(&self) -> HostEnvironment {
        let mut host = self.host_environment();
        host.set(OWNED_BY_SOMEONE_ELSE, "1");
        host
    }

    /// The names of the processes running for this sandbox right now: the ones that run in it, or
    /// that name it in their arguments or their variables, which is all gikli and plain git start
    /// here and whatever those start in turn. Only what happens to be running after a run that
    /// ended by itself may be missing from the variables a process shows.
    ///
    /// A console host, which Windows starts for a program with a console of its own, as gikli
    /// starts git, is listed only with that program. It ends by itself a few milliseconds after
    /// the program, and any other program sharing its console names the sandbox as well.
    pub fn processes_still_running(&self) -> Vec<String> {
        let refresh = ProcessRefreshKind::nothing()
            .with_cwd(UpdateKind::Always)
            .with_cmd(UpdateKind::Always)
            .with_environ(UpdateKind::Always);
        let mut system = System::new().expect("list the processes");
        system.refresh_processes_specifics(ProcessesToUpdate::All, true, refresh);
        let sandbox = self
            .root
            .file_name()
            .expect("the sandbox has a name")
            .to_string_lossy()
            .into_owned();
        let names = |text: &OsStr| text.to_string_lossy().contains(&sandbox);
        let running: Vec<&Process> = system
            .processes()
            .values()
            .filter(|process| process.status() != ProcessStatus::Zombie)
            .filter(|process| {
                process.cwd().is_some_and(|cwd| names(cwd.as_os_str()))
                    || process.cmd().iter().any(|argument| names(argument))
                    || process.environ().iter().any(|variable| names(variable))
            })
            .collect();
        let pids: HashSet<Pid> = running.iter().map(|process| process.pid()).collect();
        let mut listed: Vec<String> = running
            .into_iter()
            .filter(|process| {
                // The program it was started for is its parent.
                process.name() != CONSOLE_HOST
                    || process
                        .parent()
                        .is_some_and(|parent| pids.contains(&parent))
            })
            .map(|process| process.name().to_string_lossy().into_owned())
            .collect();
        listed.sort();
        listed
    }

    /// An environment whose PATH holds no git at all.
    pub fn host_without_git(&self) -> HostEnvironment {
        self.host_with_path(&self.folder("empty-bin"))
    }

    /// The sandbox's environment with `folder` as the only folder on the PATH.
    fn host_with_path(&self, folder: &Path) -> HostEnvironment {
        let mut host = self.host_environment();
        host.set("PATH", folder);
        host
    }
}

impl Default for Sandbox {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for Sandbox {
    fn drop(&mut self) {
        // Keep the folder when a test fails, so its repositories can be inspected.
        if std::thread::panicking()
            && let Some(dir) = self.dir.take()
        {
            eprintln!("sandbox kept at {}", dir.keep().display());
        }
    }
}

/// The transfers of objects out of the sandbox's remotes, held by [`Sandbox::hold_transfers`].
pub struct HeldTransfers {
    /// Exists once a transfer holds.
    holding: PathBuf,
    /// Once it exists, transfers go through.
    through: PathBuf,
}

impl HeldTransfers {
    /// Runs `run`, which starts a long operation of `gikli` that asks a remote for objects, on a
    /// thread of its own. Once the transfer holds, checks that this operation is the only one
    /// running and that it can be cancelled, cancels it, and returns what `run` returned, which
    /// must come within [`DEADLINE`].
    pub fn cancel_once_held<T: Send>(&self, gikli: &Gikli, run: impl FnOnce() -> T + Send) -> T {
        std::thread::scope(|scope| {
            let running = scope.spawn(run);
            wait_until("a transfer to hold", || self.holding.exists());
            let operations = gikli.running_operations();
            assert_eq!(operations.len(), 1, "{operations:?}");
            assert!(operations[0].cancellable, "{operations:?}");
            gikli.cancel_operation(operations[0].id);
            wait_until("the cancelled run to end", || running.is_finished());
            running.join().expect("the run does not panic")
        })
    }

    /// Lets every transfer from now on go through, as if nothing held them.
    pub fn let_through(&self) {
        fs::write(&self.through, "").expect("let the transfers through");
    }
}

/// A hook installed by [`Sandbox::held_hook`].
pub struct HeldHook {
    /// Exists once the hook holds.
    holding: PathBuf,
    /// Once it exists, the hook lets every git command that runs it go on.
    released: PathBuf,
}

impl HeldHook {
    /// Runs `run`, which runs a git command that runs the hook, on a thread of its own. Once the
    /// hook holds, runs `meanwhile`, then releases the hook, and returns what each one returned.
    /// The hook is released also when waiting for it or `meanwhile` panics, so `run` ends.
    pub fn while_held<T: Send, R>(
        &self,
        run: impl FnOnce() -> T + Send,
        meanwhile: impl FnOnce() -> R,
    ) -> (T, R) {
        std::thread::scope(|scope| {
            let running = scope.spawn(run);
            let releasing = Releasing(&self.released);
            wait_until("the hook to hold", || self.holding.exists());
            let seen = meanwhile();
            drop(releasing);
            (running.join().expect("the run does not panic"), seen)
        })
    }
}

/// Releases a [`HeldHook`] when dropped.
struct Releasing<'a>(&'a Path);

impl Drop for Releasing<'_> {
    fn drop(&mut self) {
        fs::write(self.0, "").expect("release the hook");
    }
}

#[cfg(unix)]
fn make_executable(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).expect("make hook executable");
}

/// On Windows, git runs a hook through its own shell whatever the file's permissions.
#[cfg(not(unix))]
fn make_executable(_path: &Path) {}

/// Waits until a freshly copied executable can run.
///
/// On Linux, starting a program fails with "text file busy" (`ETXTBSY`) while any process still
/// has the file open for writing. Tests run in parallel threads: one that starts a process while
/// another is copying the stand-in git hands the child a copy of the open file, which it holds
/// until its own program starts. gikli would then find a git it cannot run and report it
/// unrecognized.
#[cfg(unix)]
fn wait_until_runnable(executable: &Path) {
    const ETXTBSY: i32 = 26;
    for _ in 0..200 {
        match Command::new(executable).arg("--version").output() {
            Err(error) if error.raw_os_error() == Some(ETXTBSY) => {
                std::thread::sleep(std::time::Duration::from_millis(5));
            }
            _ => return,
        }
    }
    panic!("{} stayed busy", executable.display());
}

/// On Windows, processes started by the tests inherit no open files, so the copy is never busy.
#[cfg(not(unix))]
fn wait_until_runnable(_executable: &Path) {}

/// Path of the stand-in git binary built with these tests, for [`Sandbox::host_with_fake_git`],
/// [`Sandbox::host_with_fake_wsl`] and [`Sandbox::fake_git_in`].
#[macro_export]
macro_rules! fake_git {
    () => {
        env!("CARGO_BIN_EXE_fake-git")
    };
}

/// Path of the askpass program built with these tests, for [`Sandbox::gikli_with_prompts`].
#[macro_export]
macro_rules! askpass {
    () => {
        env!("CARGO_BIN_EXE_gikli-askpass")
    };
}

/// A `file://` URL for `folder`, so git clones through its transport, as from a server, instead of
/// copying the folder.
pub fn file_url(folder: &Path) -> String {
    let path = as_git_writes_it(folder);
    format!("file:///{}", path.trim_start_matches('/'))
}

/// `path` as git writes it in its messages and reads it in its configuration.
pub fn as_git_writes_it(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// `host`, where git speaks `language` as far as its translations are installed. `LANGUAGE` is what
/// selects them, in any locale but the plain C one.
pub fn speaking(mut host: HostEnvironment, language: &str) -> HostEnvironment {
    host.set("LANGUAGE", language);
    host.set("LC_ALL", "C.UTF-8");
    host
}

/// A stand-in git, or `wsl.exe`, installed by the sandbox.
pub struct FakeGit {
    bin: PathBuf,
    executable: PathBuf,
}

impl FakeGit {
    /// The stand-in's executable file.
    pub fn executable(&self) -> &Path {
        &self.executable
    }

    /// The arguments of every run, in order.
    pub fn invocations(&self) -> Vec<Vec<String>> {
        fs::read_to_string(self.bin.join("fake-git-invocations"))
            .unwrap_or_default()
            .lines()
            .map(|line| line.split('\u{1f}').map(str::to_owned).collect())
            .collect()
    }
}

/// A plain git that runs until this is dropped.
pub struct RunningGit(Child);

impl Drop for RunningGit {
    fn drop(&mut self) {
        // Closing its input ends it, along with the git the wrapper on Windows starts.
        drop(self.0.stdin.take());
        let _ = self.0.wait();
    }
}

/// A history for [`TestRepository::fast_import`] to write, one commit after another, the commit
/// with mark `n` made `n` minutes after [`FIRST_MINUTE`], with no files.
#[derive(Default)]
pub struct ImportedHistory {
    stream: String,
    commits: usize,
}

impl ImportedHistory {
    /// Adds a commit to `branch` with the commits of the marks `parents`, the first parent first,
    /// and returns its mark.
    pub fn commit(&mut self, branch: &str, parents: &[usize]) -> usize {
        self.commits += 1;
        let mark = self.commits;
        let at = minute_as_seconds(i64::try_from(mark).expect("fits"));
        let message = format!("Commit {mark} on {branch}");
        self.stream.push_str(&format!(
            "commit refs/heads/{branch}\nmark :{mark}\n\
             author Test User <test@example.com> {at} +0000\n\
             committer Test User <test@example.com> {at} +0000\n\
             data {}\n{message}\n",
            message.len()
        ));
        for (index, parent) in parents.iter().enumerate() {
            let kind = if index == 0 { "from" } else { "merge" };
            self.stream.push_str(&format!("{kind} :{parent}\n"));
        }
        self.stream.push('\n');
        mark
    }

    /// Points the reference `name`, such as `refs/tags/v1`, at the commit of the mark `mark`.
    pub fn reset(&mut self, name: &str, mark: usize) {
        self.stream
            .push_str(&format!("reset {name}\nfrom :{mark}\n\n"));
    }

    /// A history of `commits` commits, as `git fast-import` reads it: a main line that a topic
    /// branch of three commits is merged into every twentieth commit, a release line beside it the
    /// whole way that the main line merges every five hundredth, a tag every thousandth and a remote
    /// branch. The tests of the log's speed write it.
    pub fn generated(commits: usize) -> Self {
        let mut history = Self::default();
        let mut main: Option<usize> = None;
        let mut release: Option<usize> = None;
        while history.commits() < commits {
            let step = history.commits() + 1;
            let room = commits - history.commits();
            if step % 500 == 0
                && let (Some(tip), Some(line)) = (main, release)
            {
                main = Some(history.commit("main", &[tip, line]));
            } else if step % 20 == 0
                && room > 4
                && let Some(tip) = main
            {
                let mut topic = tip;
                for _ in 0..3 {
                    topic = history.commit("topic", &[topic]);
                }
                main = Some(history.commit("main", &[tip, topic]));
            } else if step % 7 == 0 {
                let parents: Vec<usize> = release.or(main).into_iter().collect();
                release = Some(history.commit("release", &parents));
            } else {
                let parents: Vec<usize> = main.into_iter().collect();
                main = Some(history.commit("main", &parents));
            }
            if history.commits() % 1000 == 0 {
                let tag = format!("refs/tags/v{}", history.commits() / 1000);
                history.reset(&tag, history.commits());
            }
        }
        if let Some(tip) = main {
            history.reset("refs/remotes/origin/main", tip);
        }
        history
    }

    /// How many commits it holds.
    pub fn commits(&self) -> usize {
        self.commits
    }
}

/// A throwaway repository, driven with plain git.
pub struct TestRepository {
    root: PathBuf,
    env: Vec<(OsString, OsString)>,
}

impl TestRepository {
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Runs plain git in the repository and returns its standard output. Panics if git fails.
    pub fn git(&self, args: &[&str]) -> String {
        let args: Vec<OsString> = args.iter().map(OsString::from).collect();
        run_git(&self.root, &self.env, &args)
    }

    /// Runs plain git in the repository, for a command that may fail, and returns whether it
    /// succeeded.
    pub fn git_succeeds(&self, args: &[&str]) -> bool {
        git_output(&self.root, &self.env, args).status.success()
    }

    /// Whether plain git, told where this repository is, reports it as bare. Told, as it refuses to
    /// find a bare repository on its own under `safe.bareRepository=explicit`.
    pub fn is_bare_by_git(&self) -> bool {
        self.git(&["--git-dir", ".", "rev-parse", "--is-bare-repository"]) == "true\n"
    }

    /// Whether plain git refuses this repository when it takes it for someone else's.
    pub fn refused_for_ownership_by_git(&self) -> bool {
        let mut env = self.env.clone();
        env.push((OWNED_BY_SOMEONE_ELSE.into(), "1".into()));
        !git_output(&self.root, &env, ["status"]).status.success()
    }

    /// A plain git running in the repository until the result is dropped, as a git the user
    /// started in a terminal. It waits for input it never gets.
    pub fn running_git(&self) -> RunningGit {
        self.spawn_waiting_git(plain_git().current_dir(&self.root))
    }

    /// A plain git that works on this repository from the unrelated `folder`, until the result is
    /// dropped, sent here by the option `--git-dir=<path>`.
    pub fn running_git_with_option_from(&self, folder: &Path) -> RunningGit {
        let option = format!("--git-dir={}", self.root.join(".git").display());
        self.spawn_waiting_git(plain_git().arg(option).current_dir(folder))
    }

    /// A plain git that works on this repository from the unrelated `folder`, until the result is
    /// dropped, sent here by the variable `GIT_DIR`.
    pub fn running_git_with_variable_from(&self, folder: &Path) -> RunningGit {
        let git_dir = self.root.join(".git");
        self.spawn_waiting_git(plain_git().env("GIT_DIR", git_dir).current_dir(folder))
    }

    /// Starts `git` waiting for input it never gets.
    fn spawn_waiting_git(&self, git: &mut Command) -> RunningGit {
        let child = git
            .args(["cat-file", "--batch"])
            .envs(self.env.iter().map(|(name, value)| (name, value)))
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .expect("start git");
        RunningGit(child)
    }

    /// Writes a file in the working tree, creating its folders.
    pub fn write(&self, path: &str, contents: &str) {
        let path = self.root.join(path);
        fs::create_dir_all(path.parent().expect("file has a parent folder"))
            .expect("create folders");
        fs::write(path, contents).expect("write file");
    }

    /// Creates a folder inside the working tree and returns its path.
    pub fn folder(&self, path: &str) -> PathBuf {
        let path = self.root.join(path);
        fs::create_dir_all(&path).expect("create folder");
        path
    }

    /// Deletes a file from the working tree.
    pub fn delete(&self, path: &str) {
        fs::remove_file(self.root.join(path)).expect("delete file");
    }

    /// What the file at `path` of the working tree holds on disk.
    pub fn read(&self, path: &str) -> String {
        fs::read_to_string(self.root.join(path)).expect("read the file")
    }

    /// The full hash of the commit `revision` names, as plain git resolves it, peeling a tag to
    /// the commit it points at. Panics if `revision` names no commit.
    pub fn commit_of(&self, revision: &str) -> String {
        self.git(&["rev-parse", "--verify", &format!("{revision}^{{commit}}")])
            .trim_end()
            .to_owned()
    }

    /// The hash of the commit `revision` names, as gikli shortens it for the user. Panics if
    /// `revision` names no commit.
    pub fn short_hash_of(&self, revision: &str) -> String {
        self.commit_of(revision)[..8].to_owned()
    }

    /// How many commits HEAD holds, as plain git counts them, with the newline git ends it with.
    pub fn commit_count(&self) -> String {
        self.git(&["rev-list", "--count", "HEAD"])
    }

    /// The message of the last commit, as plain git prints it with `git log --format=%B`: as git
    /// stores it, and a blank line after.
    pub fn last_message(&self) -> String {
        self.git(&["log", "-1", "--format=%B"])
    }

    /// The paths the last commit touched as plain git reports them, one `status path` entry each,
    /// such as `M a.txt`.
    pub fn last_commit_files(&self) -> Vec<String> {
        self.git(&["show", "--format=", "--name-status", "--no-renames", "HEAD"])
            .lines()
            .map(|line| line.replace('\t', " "))
            .collect()
    }

    /// The subjects of the commits from HEAD back, newest first, as plain git lists them.
    pub fn subjects(&self) -> Vec<String> {
        self.git(&["log", "--format=%s"])
            .lines()
            .map(str::to_owned)
            .collect()
    }

    /// Each Backup plain git holds, as `reference commit`.
    pub fn backups_by_git(&self) -> Vec<String> {
        self.git(&[
            "for-each-ref",
            "--format=%(refname) %(objectname)",
            "refs/gikli/backups/",
        ])
        .lines()
        .map(str::to_owned)
        .collect()
    }

    /// The stashes as plain git lists them, newest first: the subject of each.
    pub fn stashes_by_git(&self) -> Vec<String> {
        self.git(&["stash", "list", "--format=%gs"])
            .lines()
            .map(str::to_owned)
            .collect()
    }

    /// The paths plain git lists as in conflict, once each.
    pub fn conflicted_by_git(&self) -> Vec<String> {
        let mut paths: Vec<String> = self
            .git(&["diff", "--name-only", "--diff-filter=U"])
            .lines()
            .map(str::to_owned)
            .collect();
        paths.dedup();
        paths
    }

    /// The branch HEAD is on, as plain git names it.
    pub fn head_by_git(&self) -> String {
        self.git(&["symbolic-ref", "--short", "HEAD"])
            .trim()
            .to_owned()
    }

    /// The local branches, as plain git lists them.
    pub fn branches_by_git(&self) -> Vec<String> {
        self.git(&["for-each-ref", "--format=%(refname:short)", "refs/heads/"])
            .lines()
            .map(str::to_owned)
            .collect()
    }

    /// The parents of HEAD, as plain git lists them: the first parent first.
    pub fn parents_of_head(&self) -> Vec<String> {
        self.git(&["rev-list", "--parents", "--max-count=1", "HEAD"])
            .split_whitespace()
            .skip(1)
            .map(str::to_owned)
            .collect()
    }

    /// The upstream of the local branch `branch` as plain git names it, such as `origin/main`, if
    /// it has one.
    pub fn upstream_by_git(&self, branch: &str) -> Option<String> {
        let upstream = self.git(&[
            "for-each-ref",
            "--format=%(upstream:short)",
            &format!("refs/heads/{branch}"),
        ]);
        let upstream = upstream.trim();
        (!upstream.is_empty()).then(|| upstream.to_owned())
    }

    /// The uncommitted changes as plain git reports them, one `XY path` entry per file in
    /// `git status --porcelain` (v1) form, with every untracked file listed.
    pub fn status_by_git(&self) -> Vec<String> {
        self.git(&[
            "status",
            "--porcelain",
            "-z",
            "--untracked-files=all",
            "--no-renames",
        ])
        .split_terminator('\0')
        .map(str::to_owned)
        .collect()
    }

    /// Adds a linked worktree of this repository in the sibling folder `name`, on a new branch of
    /// that name, with `git worktree add`. Its git directory lives inside this repository's.
    pub fn linked_worktree(&self, name: &str) -> TestRepository {
        let root = self
            .root
            .parent()
            .expect("repository has a parent")
            .join(name);
        let path = root.to_string_lossy().into_owned();
        self.git(&["worktree", "add", "--quiet", "-b", name, &path]);
        TestRepository {
            root: dunce::canonicalize(root).expect("canonicalize worktree folder"),
            env: self.env.clone(),
        }
    }

    /// The file that holds the Changelists of this repository, in the git directory git names.
    pub fn changelists_file(&self) -> PathBuf {
        let git_dir = self.git(&["rev-parse", "--absolute-git-dir"]);
        dunce::simplified(Path::new(git_dir.trim())).join("gikli/changelists.json")
    }

    /// Gives this repository the Changelists in `json`.
    pub fn store_changelists(&self, json: &str) {
        let file = self.changelists_file();
        fs::create_dir_all(file.parent().expect("file has a folder")).expect("create folder");
        fs::write(file, json).expect("write Changelists");
    }

    /// Stages everything and commits it with plain git.
    pub fn commit_all(&self, message: &str) {
        self.git(&["add", "--all"]);
        self.git(&["commit", "--quiet", "--message", message]);
    }

    /// Runs plain git in the repository as if the clock said `minute` minutes after
    /// [`FIRST_MINUTE`], for a test that depends on the order of commit dates, and returns its
    /// standard output. Panics if git fails.
    pub fn git_at(&self, minute: i64, args: &[&str]) -> String {
        let date = format!("{} +0000", minute_as_seconds(minute));
        let mut env = self.env.clone();
        env.push(("GIT_AUTHOR_DATE".into(), date.clone().into()));
        env.push(("GIT_COMMITTER_DATE".into(), date.into()));
        let args: Vec<OsString> = args.iter().map(OsString::from).collect();
        run_git(&self.root, &env, &args)
    }

    /// Writes `history` with `git fast-import`, which writes many commits far faster than one
    /// `git commit` at a time. Panics if git fails.
    pub fn fast_import(&self, history: &ImportedHistory) {
        let mut git = plain_git()
            .args(["fast-import", "--quiet"])
            .current_dir(&self.root)
            .envs(self.env.iter().map(|(name, value)| (name, value)))
            .stdin(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("start git fast-import");
        let mut input = git.stdin.take().expect("stdin is piped");
        input
            .write_all(history.stream.as_bytes())
            .expect("write the history");
        drop(input);
        let output = git.wait_with_output().expect("run git fast-import");
        assert!(
            output.status.success(),
            "git fast-import failed in {}:\n{}",
            self.root.display(),
            String::from_utf8_lossy(&output.stderr)
        );
    }

    /// Commits nothing new, with plain git, at `minute` as in [`Self::git_at`].
    pub fn commit_at(&self, minute: i64, message: &str) {
        self.git_at(
            minute,
            &["commit", "--quiet", "--allow-empty", "--message", message],
        );
    }

    /// Adds `remote` under `name`.
    pub fn add_remote(&self, name: &str, remote: &TestRepository) {
        let url = remote.root.to_string_lossy().into_owned();
        self.git(&["remote", "add", name, &url]);
    }

    /// The repository root as plain git reports it.
    pub fn toplevel_by_git(&self) -> PathBuf {
        let output = self.git(&["rev-parse", "--show-toplevel"]);
        dunce::canonicalize(output.trim_end()).expect("canonicalize git's toplevel")
    }
}

fn run_git(cwd: &Path, env: &[(OsString, OsString)], args: &[OsString]) -> String {
    let output = git_output(cwd, env, args);
    assert!(
        output.status.success(),
        "git {:?} failed in {}:\n{}",
        args,
        cwd.display(),
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout).expect("git output is UTF-8")
}

fn git_output(
    cwd: &Path,
    env: &[(OsString, OsString)],
    args: impl IntoIterator<Item = impl AsRef<OsStr>>,
) -> Output {
    plain_git()
        .args(args)
        .current_dir(cwd)
        .envs(env.iter().map(|(name, value)| (name, value)))
        .output()
        .expect("run git")
}

/// The real `wsl.exe`, when WSL is installed and its default distribution has git.
pub fn real_wsl() -> Option<PathBuf> {
    if !cfg!(windows) {
        return None;
    }
    let system_root = std::env::var_os("SystemRoot")?;
    let wsl = Path::new(&system_root).join("System32").join("wsl.exe");
    let has_git = Command::new(&wsl)
        .args(["--exec", "git", "--version"])
        .stdin(std::process::Stdio::null())
        .output()
        .is_ok_and(|output| output.status.success());
    has_git.then_some(wsl)
}

/// The git from which every git shows what the OpenPGP signing program wrote when it failed. An
/// older git reads it to look for the line that says the program signed, and then discards it, so
/// its run holds only git's own lines. git for Windows before 2.47 does not read it at all and lets
/// it through, which no test counts on.
const GIT_SHOWING_THE_SIGNING_OUTPUT: (u32, u32) = (2, 40);

/// Whether `version`, what `git --version` writes, names version `major.minor` or later.
fn version_is_at_least(version: &str, major: u32, minor: u32) -> bool {
    let mut numbers = version
        .trim_start_matches("git version ")
        .split('.')
        .map_while(|number| number.trim().parse::<u32>().ok());
    (numbers.next().unwrap_or(0), numbers.next().unwrap_or(0)) >= (major, minor)
}

/// A throwaway repository inside the default WSL distribution, created with the git there, and
/// removed when dropped.
pub struct WslRepository {
    wsl: PathBuf,
    distribution: String,
    linux_root: String,
}

impl WslRepository {
    /// A new repository with no commits in a temporary folder of the default WSL distribution,
    /// or None without WSL and a git inside it.
    pub fn create() -> Option<Self> {
        let wsl = real_wsl()?;
        let distribution = wsl_output(&wsl, None, &["printenv", "WSL_DISTRO_NAME"])
            .trim()
            .to_owned();
        let linux_root = wsl_output(&wsl, None, &["mktemp", "-d", "/tmp/gikli-test-XXXXXX"])
            .trim()
            .to_owned()
            + "/app";
        let repository = Self {
            wsl,
            distribution,
            linux_root,
        };
        wsl_output(
            &repository.wsl,
            None,
            &["mkdir", "-p", &repository.linux_root],
        );
        repository.git(&["init", "--quiet"]);
        Some(repository)
    }

    /// The repository root as Windows sees it, under `\\wsl$`.
    pub fn root(&self) -> PathBuf {
        self.root_under("wsl$")
    }

    /// The repository root through the share `server`: `wsl$` or `wsl.localhost`.
    pub fn root_under(&self, server: &str) -> PathBuf {
        self.windows_path(server, &self.linux_root)
    }

    /// The repository root as plain git inside WSL reports it, seen through `\\wsl$`.
    pub fn toplevel_by_git(&self) -> PathBuf {
        let toplevel = self.git(&["rev-parse", "--show-toplevel"]);
        self.windows_path("wsl$", toplevel.trim_end())
    }

    /// Creates a folder inside the working tree and returns its path under `\\wsl$`.
    pub fn folder(&self, path: &str) -> PathBuf {
        let folder = self.root().join(path);
        fs::create_dir_all(&folder).expect("create folder");
        folder
    }

    /// `linux_path` inside the distribution, through the share `server`.
    fn windows_path(&self, server: &str, linux_path: &str) -> PathBuf {
        let mut path = format!(r"\\{server}\{}", self.distribution);
        for name in linux_path.split('/').filter(|name| !name.is_empty()) {
            path.push('\\');
            path.push_str(name);
        }
        PathBuf::from(path)
    }

    /// Runs plain git inside WSL in the repository and returns its standard output.
    pub fn git(&self, args: &[&str]) -> String {
        let mut command = vec!["git"];
        command.extend(args);
        wsl_output(&self.wsl, Some(&self.linux_root), &command)
    }

    /// Whether the git inside WSL shows what the signing program wrote when it failed, as
    /// [`GIT_SHOWING_THE_SIGNING_OUTPUT`] tells.
    pub fn git_shows_what_the_signing_program_wrote(&self) -> bool {
        let (major, minor) = GIT_SHOWING_THE_SIGNING_OUTPUT;
        version_is_at_least(&self.git(&["--version"]), major, minor)
    }

    /// Writes a file in the working tree, through the `\\wsl$` share.
    pub fn write(&self, path: &str, contents: &str) {
        fs::write(self.root().join(path), contents).expect("write file");
    }

    /// The place `name` beside the repository, as git inside WSL sees it. The folder they share
    /// goes when this is dropped.
    pub fn linux_path_beside(&self, name: &str) -> String {
        let parent = self.linux_root.trim_end_matches("/app");
        format!("{parent}/{name}")
    }

    /// The place `name` beside the repository, as Windows sees it under `\\wsl$`.
    pub fn windows_path_beside(&self, name: &str) -> PathBuf {
        self.windows_path("wsl$", &self.linux_path_beside(name))
    }

    /// Makes `name`, beside the repository, another way to reach the repository.
    pub fn link_beside(&self, name: &str) {
        let link = self.linux_path_beside(name);
        wsl_output(&self.wsl, None, &["ln", "-s", &self.linux_root, &link]);
    }

    /// Writes `script` at `linux_path` as a shell script git can start, in a folder it creates.
    pub fn write_script(&self, linux_path: &str, script: &str) {
        let folder = linux_path
            .rsplit_once('/')
            .map_or("/", |(folder, _)| folder);
        wsl_output(&self.wsl, None, &["mkdir", "-p", folder]);
        fs::write(
            self.windows_path("wsl$", linux_path),
            format!("#!/bin/sh\n{script}\n"),
        )
        .expect("write script");
        wsl_output(&self.wsl, None, &["chmod", "+x", linux_path]);
    }

    /// Whether plain git inside WSL considers `linux_path` part of a repository.
    pub fn is_inside_repository_by_git(&self, linux_path: &str) -> bool {
        Command::new(&self.wsl)
            .args([
                "--cd",
                linux_path,
                "--exec",
                "git",
                "rev-parse",
                "--git-dir",
            ])
            .stdin(std::process::Stdio::null())
            .output()
            .is_ok_and(|output| output.status.success())
    }

    /// Whether anything is at `linux_path`.
    pub fn file_exists(&self, linux_path: &str) -> bool {
        Command::new(&self.wsl)
            .args(["--exec", "test", "-e", linux_path])
            .stdin(std::process::Stdio::null())
            .status()
            .is_ok_and(|status| status.success())
    }

    /// The uncommitted changes as plain git inside WSL reports them, in the form of
    /// [`TestRepository::status_by_git`].
    pub fn status_by_git(&self) -> Vec<String> {
        self.git(&[
            "status",
            "--porcelain",
            "-z",
            "--untracked-files=all",
            "--no-renames",
        ])
        .split_terminator('\0')
        .map(str::to_owned)
        .collect()
    }
}

impl Drop for WslRepository {
    fn drop(&mut self) {
        let parent = self.linux_root.trim_end_matches("/app");
        let _ = Command::new(&self.wsl)
            .args(["--exec", "rm", "-rf", parent])
            .output();
    }
}

/// Runs `command` inside the default WSL distribution, in `folder` if given, and returns its
/// standard output. Panics if it fails.
fn wsl_output(wsl: &Path, folder: Option<&str>, command: &[&str]) -> String {
    let mut wsl_command = Command::new(wsl);
    if let Some(folder) = folder {
        wsl_command.args(["--cd", folder]);
    }
    let output = wsl_command
        .arg("--exec")
        .args(command)
        .stdin(std::process::Stdio::null())
        .output()
        .expect("run wsl");
    assert!(
        output.status.success(),
        "wsl {command:?} failed:\n{}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout).expect("WSL output is UTF-8")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    const GIT: &str = "git.exe";
    #[cfg(unix)]
    const GIT: &str = "git";

    /// What a program left running in the sandbox is reported as, once each.
    #[cfg(windows)]
    const LEFT_RUNNING: [&str; 2] = [CONSOLE_HOST, GIT];
    #[cfg(unix)]
    const LEFT_RUNNING: [&str; 1] = [GIT];

    /// How many runs of a program that ends at once are looked after. On Windows, the console
    /// host of a program ends a few milliseconds after it, so one look rarely falls in between.
    const RUNS: usize = 50;

    /// A plain git in the sandbox with a console of its own, as gikli starts git on Windows:
    /// with no console window, which still gives it a console host.
    fn git_with_a_console_of_its_own(sandbox: &Sandbox) -> Command {
        let mut git = plain_git();
        git.current_dir(sandbox.root())
            .envs(sandbox.git_environment())
            .stdout(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            git.creation_flags(CREATE_NO_WINDOW);
        }
        git
    }

    /// The names of the processes still running for `sandbox`, each once.
    fn names_running(sandbox: &Sandbox) -> Vec<String> {
        let mut running = sandbox.processes_still_running();
        running.dedup();
        running
    }

    #[test]
    fn a_program_that_ended_is_not_reported_as_still_running() {
        let sandbox = Sandbox::new();
        for _ in 0..RUNS {
            let status = git_with_a_console_of_its_own(&sandbox)
                .arg("--version")
                .status()
                .expect("run git");
            assert!(status.success());

            assert_eq!(sandbox.processes_still_running(), Vec::<String>::new());
        }
    }

    #[test]
    fn a_program_left_running_is_reported_with_its_console_host() {
        let sandbox = Sandbox::new();
        // It reads what to hash until its input closes.
        let mut left_running = git_with_a_console_of_its_own(&sandbox)
            .args(["hash-object", "--stdin"])
            .stdin(Stdio::piped())
            .spawn()
            .expect("start git");
        // Its console host can show a moment after it does.
        wait_until("git and its console host to run", || {
            names_running(&sandbox) == LEFT_RUNNING
        });

        // Now that they run, they stay listed as long as git runs.
        let running = names_running(&sandbox);

        drop(left_running.stdin.take());
        let _ = left_running.wait();
        assert_eq!(running, LEFT_RUNNING);
    }
}
