//! The operation log: every git command gikli runs, with its raw output.

use std::path::Path;
use std::sync::mpsc::Receiver;
use std::time::{SystemTime, UNIX_EPOCH};

use gikli_acceptance::{Sandbox, file_url};
use gikli_core::{
    CheckoutTarget, Event, Failure, Gikli, GitCheck, LogFilter, MoveTarget, NewBranchBase,
    OperationLogEntry, OverLocalChanges, PushTags, PushTarget, RefKind, RefLabel, Repository,
    StagingSide,
};

/// The operation log entries received so far.
fn logged(events: &Receiver<Event>) -> Vec<OperationLogEntry> {
    events
        .try_iter()
        .filter_map(|event| match event {
            Event::OperationLogged(entry) => Some(entry),
            _ => None,
        })
        .collect()
}

/// Now, in milliseconds since the Unix epoch.
fn now() -> u64 {
    let since = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("a clock after 1970");
    u64::try_from(since.as_millis()).expect("a time that fits")
}

#[test]
fn an_entry_says_when_its_command_started_and_how_long_it_took() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    let gikli = sandbox.gikli();
    let before = now();

    gikli.open_project(repository.root()).expect("open project");

    let after = now();
    let log = gikli.operation_log();
    assert!(!log.is_empty());
    for entry in &log {
        let duration = entry.duration.expect("git started, so it took a time");
        assert!(
            before <= entry.started_at && entry.started_at + duration <= after + 1,
            "{entry:?} ran between {before} and {after}"
        );
    }
}

#[test]
fn every_git_command_reaches_the_operation_log_with_its_output() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    let gikli = sandbox.gikli();
    let events = gikli.subscribe();

    gikli.open_project(repository.root()).expect("open project");

    let entries = logged(&events);
    let version_check = entries
        .iter()
        .find(|entry| entry.args.contains(&"--version".to_owned()))
        .expect("version check logged");
    assert!(version_check.stdout.starts_with("git version "));
    let detection = entries
        .iter()
        .find(|entry| entry.args.contains(&"rev-parse".to_owned()))
        .expect("repository detection logged");
    assert_eq!(detection.exit_code, Some(0));
    let reported_root = dunce::canonicalize(detection.stdout.trim_end()).expect("a path");
    assert_eq!(reported_root, repository.toplevel_by_git());
}

#[test]
fn a_failing_git_command_is_logged_with_its_error_output() {
    let sandbox = Sandbox::new();
    let folder = sandbox.folder("notes");
    let gikli = sandbox.gikli();
    let events = gikli.subscribe();

    gikli
        .open_project(&folder)
        .expect_err("a folder outside any repository");

    let failed = logged(&events)
        .into_iter()
        .find(|entry| entry.exit_code != Some(0))
        .expect("failed detection logged");
    assert!(!failed.stderr.is_empty());
    assert!(!sandbox.is_inside_repository_by_git(&folder));
}

#[test]
fn the_operation_log_keeps_every_git_command_in_the_order_gikli_ran_them() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    repository.write("notes.txt", "draft\n");
    let gikli = sandbox.gikli();
    let events = gikli.subscribe();

    let project = gikli.open_project(repository.root()).expect("open project");
    gikli
        .read_changes(&project.repositories[0])
        .expect("read changes");

    let log = gikli.operation_log();
    assert_eq!(log, logged(&events));
    let status = log
        .iter()
        .rev()
        .find(|entry| entry.args.contains(&"status".to_owned()))
        .expect("status read logged");
    assert!(status.stdout.contains("notes.txt"));
    assert_eq!(repository.status_by_git(), ["?? notes.txt"]);
}

#[test]
fn clearing_the_operation_log_empties_it_and_later_commands_are_logged_again() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    let gikli = sandbox.gikli();
    let project = gikli.open_project(repository.root()).expect("open project");
    let before = gikli.operation_log();
    let events = gikli.subscribe();

    gikli.clear_operation_log();

    assert!(gikli.operation_log().is_empty());
    let cleared_before = events
        .try_iter()
        .find_map(|event| match event {
            Event::OperationLogCleared { before } => Some(before),
            _ => None,
        })
        .expect("every window learns the log was cleared");
    gikli
        .read_changes(&project.repositories[0])
        .expect("read changes");
    let after = gikli.operation_log();
    assert!(after[0].args.contains(&"status".to_owned()));
    assert!(
        before.iter().all(|entry| entry.id < cleared_before)
            && after.iter().all(|entry| entry.id >= cleared_before),
        "a window can tell the cleared entries from the new ones"
    );
    assert_eq!(repository.status_by_git(), Vec::<String>::new());
}

#[test]
fn the_operation_log_does_not_wrap_long_lines_until_the_user_turns_soft_wrap_on() {
    let sandbox = Sandbox::new();
    assert!(!sandbox.gikli().settings().operation_log_soft_wrap);

    let settings = sandbox
        .gikli()
        .set_operation_log_soft_wrap(true)
        .expect("turn soft wrap on");

    assert!(settings.operation_log_soft_wrap);
    assert!(
        sandbox.gikli().settings().operation_log_soft_wrap,
        "the choice survives a restart"
    );
}

#[test]
fn a_git_that_cannot_start_is_logged_with_the_reason() {
    let sandbox = Sandbox::new();
    let broken = sandbox
        .folder("broken-git")
        .join(format!("git{}", std::env::consts::EXE_SUFFIX));
    // Not a program: Windows refuses to start it, and elsewhere it is not executable.
    std::fs::write(&broken, "not a program\n").expect("write broken git");
    let gikli = sandbox.gikli();

    let check = gikli
        .set_git_path(Some(broken.clone()))
        .expect("save the path to git");

    assert!(matches!(check, GitCheck::Unrecognized { .. }));
    let entry = gikli
        .operation_log()
        .into_iter()
        .find(|entry| entry.args.contains(&"--version".to_owned()))
        .expect("the attempt is logged");
    assert_eq!(entry.exit_code, None);
    assert!(
        entry
            .error
            .as_deref()
            .is_some_and(|reason| !reason.is_empty()),
        "the log says why git did not start"
    );
    assert!(entry.started_at > 0);
    assert_eq!(entry.duration, None, "git never ran");
    assert!(entry.failed);
}

/// Opens the Repository at `folder` as a Project and returns it.
fn opened(gikli: &Gikli, folder: &Path) -> Repository {
    gikli.open_project(folder).expect("open").repositories[0].clone()
}

/// The arguments of `entry` from the subcommand on, without what gikli puts before every command.
fn command(entry: &OperationLogEntry) -> Vec<&str> {
    let mut args = entry.args.iter().map(String::as_str).peekable();
    while let Some(arg) = args.next_if(|arg| matches!(*arg, "--no-pager" | "-c")) {
        if arg == "-c" {
            args.next();
        }
    }
    args.collect()
}

/// The commands of `log` that failed, each with its exit code.
fn failed(log: &[OperationLogEntry]) -> Vec<(Vec<&str>, Option<i32>)> {
    log.iter()
        .filter(|entry| entry.failed)
        .map(|entry| (command(entry), entry.exit_code))
        .collect()
}

/// Fails unless git answered `name` in `log` with `exit_code`, and no such run counts as failed.
fn assert_answered(log: &[OperationLogEntry], name: &[&str], exit_code: i32) {
    assert!(
        log.iter().any(|entry| {
            command(entry).starts_with(name) && entry.exit_code == Some(exit_code) && !entry.failed
        }),
        "{name:?} answered with {exit_code}: {:#?}",
        log.iter()
            .filter(|entry| command(entry).starts_with(name))
            .collect::<Vec<_>>()
    );
}

#[test]
fn a_git_that_answers_no_did_not_fail() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let remote = sandbox.bare_remote("remote.git");

    // Nothing of what follows goes wrong, though git says "no" to much of what gikli asks.
    let repository = gikli
        .create_repository(&sandbox.root().join("app"))
        .expect("create");
    let root = repository.root.clone();
    let repository = opened(&gikli, &root);
    let work = sandbox.existing_repository(&repository.root);
    gikli.read_changes(&repository).expect("read unborn");
    gikli.read_log(&repository, None, 10).expect("log unborn");
    gikli.branches(&repository, "").expect("branches unborn");
    gikli.current_branch(&repository).expect("unborn branch");
    work.write("file.txt", "one\n");
    gikli
        .read_staging_diff(&repository, "file.txt", StagingSide::Unstaged)
        .expect("diff a new file");
    sandbox.configure("[user]\n\tname = \n\temail = \n");
    let paths = ["file.txt".to_owned()];
    let unknown = gikli.commit_files(&root, &repository, &paths, "First");
    assert!(
        matches!(unknown, Err(Failure::CommitIdentityMissing { .. })),
        "{unknown:?}"
    );
    gikli
        .set_commit_identity(&repository, Some("Me"), Some("me@example.com"), false)
        .expect("set the identity");
    gikli
        .commit_files(&root, &repository, &paths, "First")
        .expect("commit");
    gikli
        .previous_commit_messages(&repository)
        .expect("messages");
    gikli
        .prefilled_commit_message(&repository, &[])
        .expect("no template");
    gikli
        .operation_in_progress(&root, &repository)
        .expect("nothing in progress");
    gikli
        .check_out_revision(&root, &repository, "HEAD")
        .expect("detach");
    gikli.current_branch(&repository).expect("detached");
    gikli.commit_warning(&repository).expect("warn");
    gikli
        .check_out_branch(&root, &repository, "main")
        .expect("back");
    gikli
        .create_branch(&root, &repository, "topic", &NewBranchBase::Head, true)
        .expect("create a branch");
    work.write("topic.txt", "topic\n");
    gikli
        .commit_files(&root, &repository, &["topic.txt".to_owned()], "Topic")
        .expect("commit on topic");
    let topic = work.git(&["rev-parse", "HEAD"]).trim().to_owned();
    let main = CheckoutTarget::Branch {
        name: "main".to_owned(),
    };
    gikli
        .check_out_over_local_changes(&root, &repository, &main, &OverLocalChanges::SaveAndRestore)
        .expect("check out main");
    gikli
        .cherry_pick(&root, &repository, &[topic])
        .expect("cherry-pick");
    gikli
        .add_remote(&repository, "origin", &file_url(remote.root()))
        .expect("add a remote");
    let target = PushTarget {
        remote: "origin".to_owned(),
        branch: "main".to_owned(),
    };
    gikli.push_plan(&repository, None).expect("plan");
    gikli
        .push(&repository, &target, PushTags::None)
        .expect("push");
    let topic = RefLabel {
        name: "topic".to_owned(),
        kind: RefKind::Local,
    };
    gikli
        .merge_into_current(&root, &repository, &topic)
        .expect("merge");
    gikli.pull_plan(&repository).expect("plan a pull");
    gikli.fetch_all(&repository).expect("fetch");
    gikli.read_log(&repository, None, 10).expect("log");

    let log = gikli.operation_log();
    assert_eq!(failed(&log), []);
    // The repository is looked for before there is one, which git says with its 128.
    assert_answered(&log, &["rev-parse", "--path-format=absolute"], 128);
    assert_answered(&log, &["rev-parse", "--verify", "--quiet"], 1);
    assert_answered(&log, &["config", "--get"], 1);
    assert_answered(&log, &["symbolic-ref", "--quiet"], 1);
    assert_answered(&log, &["merge-base", "--is-ancestor"], 1);
    assert_answered(&log, &["--literal-pathspecs", "diff"], 1);
    // A HEAD with no commit has no reflog for git to walk.
    assert_answered(&log, &["log", "--walk-reflogs"], 128);
}

#[test]
fn a_question_git_answers_no_to_is_no_failure_even_when_gikli_shows_it() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, repository.root());

    gikli.go_to(&root, "nothing").expect_err("no such revision");
    gikli
        .create_branch(&root.root, &root, "a..b", &NewBranchBase::Head, false)
        .expect_err("no branch name");

    let log = gikli.operation_log();
    assert_eq!(failed(&log), []);
    assert_answered(&log, &["rev-parse", "--verify", "--quiet"], 1);
    assert_answered(&log, &["check-ref-format", "--branch"], 128);
}

#[test]
fn a_git_that_refuses_a_repository_for_its_owner_failed() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    let gikli = sandbox.gikli_in(sandbox.host_where_repositories_belong_to_someone_else());

    gikli
        .open_project(repository.root())
        .expect_err("git refuses it");

    let log = gikli.operation_log();
    let detection = log
        .iter()
        .find(|entry| command(entry)[0] == "rev-parse")
        .expect("detection logged");
    assert_eq!(detection.exit_code, Some(128));
    assert!(detection.failed);
}

#[test]
fn a_merge_that_stops_on_a_conflict_failed() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("app");
    work.write("file.txt", "base\n");
    work.commit_all("Base");
    work.git(&["switch", "--quiet", "--create", "topic"]);
    work.write("file.txt", "topic\n");
    work.commit_all("Topic");
    work.git(&["switch", "--quiet", "main"]);
    work.write("file.txt", "main\n");
    work.commit_all("Main");
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, work.root());
    let topic = RefLabel {
        name: "topic".to_owned(),
        kind: RefKind::Local,
    };

    gikli
        .merge_into_current(&repository.root, &repository, &topic)
        .expect("stops on the conflict");

    let log = gikli.operation_log();
    let failed = failed(&log);
    assert_eq!(failed.len(), 1, "{failed:?}");
    assert_eq!(failed[0].0[0], "merge");
    assert_eq!(failed[0].1, Some(1));
}

#[test]
fn an_entry_says_whether_its_command_only_reads() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("app");
    work.write("file.txt", "base\n");
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, work.root());
    let changes = |log: &[OperationLogEntry]| -> Vec<String> {
        log.iter()
            .filter(|entry| !entry.read_only)
            .map(|entry| command(entry).join(" "))
            .collect()
    };
    gikli.branches(&repository, "").expect("branches");
    gikli.read_log(&repository, None, 10).expect("log");
    gikli.stashes(&repository).expect("stashes");
    gikli.read_diff(&repository, "file.txt").expect("diff");
    gikli
        .prefilled_commit_message(&repository, &[])
        .expect("template");
    assert_eq!(changes(&gikli.operation_log()), Vec::<String>::new());
    gikli.clear_operation_log();

    gikli.stage_all(&repository).expect("stage");

    assert_eq!(changes(&gikli.operation_log()), ["add --all"]);
}

#[test]
fn the_first_try_to_remove_a_remote_named_like_an_option_did_not_fail() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("app");
    work.commit_at(1, "First");
    let url = sandbox.folder("missing.git").display().to_string();
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, work.root());

    gikli
        .add_remote(&repository, "-f", &url)
        .expect_err("no repository there");

    // git 2.38 and later takes the name for an option, which gikli answers with `--`.
    let log = gikli.operation_log();
    assert_answered(&log, &["remote", "remove", "-f"], 129);
    assert!(
        failed(&log).iter().any(|(args, _)| args[0] == "fetch"),
        "{log:#?}"
    );
}

#[test]
fn a_commit_that_is_gone_is_an_answer_for_the_changelists() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("app");
    work.write("file.txt", "base\n");
    work.commit_all("First");
    work.write("file.txt", "changed\n");
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, work.root());
    // A Changelist that holds a file, so gikli asks what each new commit took.
    gikli
        .move_changes(
            &repository,
            &["file.txt".to_owned()],
            &MoveTarget::NewChangelist {
                name: "Mine".to_owned(),
            },
            false,
        )
        .expect("move");
    work.git(&["commit", "--quiet", "--amend", "--message", "Reworded"]);
    work.git(&["reflog", "expire", "--expire=now", "--all"]);
    work.git(&["gc", "--quiet", "--prune=now"]);
    gikli.clear_operation_log();

    gikli.read_changes(&repository).expect("changes");

    let log = gikli.operation_log();
    assert_answered(&log, &["merge-base", "--is-ancestor"], 128);
    assert_answered(&log, &["diff", "--name-only"], 128);
}

#[test]
fn the_diff_of_what_a_commit_added_only_reads() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("app");
    work.write("file.txt", "base\n");
    work.commit_all("First");
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, work.root());
    gikli.clear_operation_log();

    gikli
        .revision_file_diff(&repository, "HEAD", "file.txt")
        .expect("the diff");

    let log = gikli.operation_log();
    assert!(
        log.iter().any(|entry| command(entry).contains(&"show")),
        "{log:#?}"
    );
    assert!(log.iter().all(|entry| entry.read_only), "{log:#?}");
}

#[test]
fn an_exit_code_1_gikli_shows_an_error_for_failed() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("app");
    work.commit_at(1, "First");
    work.git(&["switch", "--quiet", "--create", "side"]);
    work.commit_at(2, "Second");
    let second = work.git(&["rev-parse", "HEAD"]).trim().to_owned();
    work.git(&["switch", "--quiet", "main"]);
    // git says on stderr that it no longer means to read grafts, and gikli takes what it says there
    // for the reason it cannot tell whether the branch reaches the commit.
    let grafts = work.git(&["rev-parse", "HEAD"]);
    work.write(".git/info/grafts", &grafts);
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, work.root());
    let filter = LogFilter {
        branches: vec![RefLabel {
            name: "main".to_owned(),
            kind: RefKind::Local,
        }],
        ..LogFilter::default()
    };
    gikli.clear_operation_log();

    gikli
        .filtered_log_reaches(&repository, &filter, &second)
        .expect_err("git says why");

    let log = gikli.operation_log();
    assert!(
        failed(&log)
            .iter()
            .any(|(args, code)| args[0] == "merge-base" && *code == Some(1)),
        "{log:#?}"
    );
}
