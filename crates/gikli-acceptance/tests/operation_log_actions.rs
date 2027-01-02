//! The actions of the operation log: what the user did, and which git commands it ran.

use std::path::Path;

use gikli_acceptance::{Sandbox, TestRepository, WslRepository, file_url};
use gikli_core::{
    ActionKind, CheckoutTarget, Event, Gikli, LoggedAction, OperationLogEntry, OverLocalChanges,
    PushTags, PushTarget, Repository, UpdateMethod,
};

/// Opens the Repository at `folder` as a Project and returns it, with the log cleared.
fn opened(gikli: &Gikli, folder: &Path) -> Repository {
    let repository = gikli.open_project(folder).expect("open").repositories[0].clone();
    gikli.clear_operation_log();
    repository
}

/// The actions of the commands of `log`, each once, in the order of their first command, as the
/// last of their commands says them.
fn actions(log: &[OperationLogEntry]) -> Vec<LoggedAction> {
    let mut actions: Vec<LoggedAction> = Vec::new();
    for action in log.iter().filter_map(|entry| entry.action.as_ref()) {
        match actions.iter_mut().find(|known| known.id == action.id) {
            Some(known) => known.clone_from(action),
            None => actions.push(action.clone()),
        }
    }
    actions
}

/// The one action of a log all of whose commands belong to it.
fn only_action(log: &[OperationLogEntry]) -> LoggedAction {
    assert!(
        log.iter().all(|entry| entry.action.is_some()),
        "every command belongs to the action: {log:#?}"
    );
    let actions = actions(log);
    assert_eq!(actions.len(), 1, "{actions:#?}");
    actions[0].clone()
}

/// The first command of `log` with the subcommand `name`.
fn run<'a>(log: &'a [OperationLogEntry], name: &str) -> &'a OperationLogEntry {
    log.iter()
        .find(|entry| entry.args.iter().any(|arg| arg == name))
        .unwrap_or_else(|| panic!("no {name}: {log:#?}"))
}

/// A Repository with one commit on `main`, and `file.txt` changed since.
fn with_a_change(sandbox: &Sandbox) -> TestRepository {
    let work = sandbox.repository("app");
    work.write("file.txt", "base\n");
    work.commit_all("First");
    work.write("file.txt", "changed\n");
    work
}

/// A bare remote, and a clone of it whose `main` has a commit the remote lacks, while the remote
/// has one it lacks.
fn diverged(sandbox: &Sandbox) -> (TestRepository, TestRepository) {
    let remote = sandbox.bare_remote("remote.git");
    let work = sandbox.repository("work");
    work.write("file.txt", "base\n");
    work.commit_all("First");
    work.add_remote("origin", &remote);
    work.git(&["push", "--quiet", "origin", "main"]);
    let mine = sandbox.clone_of(&remote, "mine");
    work.write("theirs.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["push", "--quiet", "origin", "main"]);
    mine.write("mine.txt", "mine\n");
    mine.commit_all("Mine");
    (remote, mine)
}

fn origin_main() -> PushTarget {
    PushTarget {
        remote: "origin".to_owned(),
        branch: "main".to_owned(),
    }
}

#[test]
fn a_commit_is_one_action_with_its_subject_and_every_command_it_ran() {
    let sandbox = Sandbox::new();
    let work = with_a_change(&sandbox);
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, work.root());

    gikli
        .commit_files(
            &repository.root,
            &repository,
            &["file.txt".to_owned()],
            "Change the file\n\nAnd say why.\n",
        )
        .expect("commit");

    let log = gikli.operation_log();
    let action = only_action(&log);
    assert_eq!(
        action.kind,
        ActionKind::Commit {
            subject: "Change the file".to_owned(),
            amend: false
        }
    );
    assert_eq!(action.folder.as_ref(), Some(&repository.root));
    assert!(action.ended);
    assert!(log.iter().all(|entry| !entry.failed), "{log:#?}");
    // Its reads before and after the commit are part of it, and the commit is no read.
    assert!(run(&log, "status").read_only);
    assert!(!run(&log, "commit").read_only);
    let commit = log
        .iter()
        .position(|entry| entry.args.iter().any(|arg| arg == "commit"))
        .expect("the commit");
    assert!(
        log[commit + 1..].iter().any(|entry| entry.read_only),
        "the changes are read after it"
    );
}

#[test]
fn the_log_says_when_an_action_ends_and_keeps_its_views_reads_out_of_it() {
    let sandbox = Sandbox::new();
    let work = with_a_change(&sandbox);
    let hook = sandbox.held_hook("pre-commit", "true");
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, work.root());
    let events = gikli.subscribe();
    let paths = ["file.txt".to_owned()];

    let (committed, (running, reads)) = hook.while_held(
        || gikli.commit_files(&repository.root, &repository, &paths, "Change"),
        || {
            let running = gikli.operation_log();
            gikli.read_changes(&repository).expect("a view reads");
            let read = gikli.operation_log().split_off(running.len());
            (running, read)
        },
    );
    committed.expect("commit");

    let action = actions(&running)[0].clone();
    assert!(!action.ended, "it still runs");
    assert!(!reads.is_empty());
    assert!(
        reads.iter().all(|entry| entry.action.is_none()),
        "{reads:#?}"
    );
    let ended: Vec<LoggedAction> = events
        .try_iter()
        .filter_map(|event| match event {
            Event::OperationLogActionChanged(action) => Some(action),
            _ => None,
        })
        .collect();
    assert_eq!(
        ended,
        [LoggedAction {
            ended: true,
            ..action.clone()
        }]
    );
    let log = gikli.operation_log();
    assert!(
        actions(&log)[0].ended,
        "a later read of the log says so too"
    );
}

#[test]
fn a_rejected_push_says_its_branches_and_its_push_failed() {
    let sandbox = Sandbox::new();
    let (_remote, mine) = diverged(&sandbox);
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, mine.root());

    gikli
        .push(&repository, &origin_main(), PushTags::None)
        .expect_err("rejected");

    let log = gikli.operation_log();
    let action = only_action(&log);
    assert_eq!(
        action.kind,
        ActionKind::Push {
            branch: Some("main".to_owned()),
            remote: "origin".to_owned(),
            remote_branch: "main".to_owned()
        }
    );
    assert!(action.ended);
    let failed: Vec<_> = log.iter().filter(|entry| entry.failed).collect();
    assert_eq!(failed, [run(&log, "push")], "{log:#?}");
}

#[test]
fn the_push_of_update_and_push_belongs_to_it() {
    let sandbox = Sandbox::new();
    let (_remote, mine) = diverged(&sandbox);
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, mine.root());

    gikli
        .update_and_push(
            &repository,
            &origin_main(),
            PushTags::None,
            UpdateMethod::Merge,
            false,
        )
        .expect("update and push");

    let log = gikli.operation_log();
    let action = only_action(&log);
    assert_eq!(
        action.kind,
        ActionKind::UpdateAndPush {
            branch: Some("main".to_owned()),
            remote: "origin".to_owned(),
            remote_branch: "main".to_owned(),
            method: UpdateMethod::Merge
        }
    );
    assert!(!run(&log, "pull").read_only);
    assert!(!run(&log, "push").read_only);
}

#[test]
fn the_stash_of_a_checkout_over_local_changes_belongs_to_it() {
    let sandbox = Sandbox::new();
    let work = with_a_change(&sandbox);
    work.git(&["branch", "topic"]);
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, work.root());
    let topic = CheckoutTarget::Branch {
        name: "topic".to_owned(),
    };

    gikli
        .check_out_over_local_changes(
            &repository.root,
            &repository,
            &topic,
            &OverLocalChanges::SaveAndRestore,
        )
        .expect("check out");

    let log = gikli.operation_log();
    assert_eq!(
        only_action(&log).kind,
        ActionKind::CheckOut {
            target: "topic".to_owned()
        }
    );
    run(&log, "stash");
    run(&log, "switch");
}

#[test]
fn a_cancelled_fetch_did_not_fail() {
    let sandbox = Sandbox::new();
    let (_remote, mine) = diverged(&sandbox);
    let held = sandbox.hold_transfers();
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, mine.root());

    held.cancel_once_held(&gikli, || gikli.fetch_all(&repository))
        .expect_err("cancelled");

    let log = gikli.operation_log();
    let action = only_action(&log);
    assert_eq!(action.kind, ActionKind::FetchAll);
    assert!(action.ended);
    assert!(run(&log, "fetch").cancelled);
    assert!(log.iter().all(|entry| !entry.failed), "{log:#?}");
}

#[test]
fn test_git_with_a_file_that_is_not_git_is_a_failed_action() {
    let sandbox = Sandbox::new();
    let broken = sandbox
        .folder("broken-git")
        .join(format!("git{}", std::env::consts::EXE_SUFFIX));
    std::fs::write(&broken, "not a program\n").expect("write broken git");
    let gikli = sandbox.gikli();

    gikli.test_git(&broken);

    let log = gikli.operation_log();
    let action = only_action(&log);
    assert_eq!(
        action.kind,
        ActionKind::TestGit {
            path: broken.display().to_string()
        }
    );
    assert_eq!(action.folder, None);
    assert!(action.ended);
    assert!(log.iter().all(|entry| entry.failed), "{log:#?}");
}

#[test]
fn a_password_in_a_url_is_hidden_in_what_an_action_is_about() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();

    gikli
        .clone_repository(
            "https://me:secret@127.0.0.1:1/app.git",
            &sandbox.root().join("clone"),
        )
        .expect_err("no server there");

    let log = gikli.operation_log();
    let clone = run(&log, "clone").action.clone().expect("its action");
    assert_eq!(
        clone.kind,
        ActionKind::Clone {
            url: "https://me:***@127.0.0.1:1/app.git".to_owned()
        }
    );
    assert_eq!(clone.folder, Some(sandbox.root().join("clone")));
}

#[test]
fn what_a_clone_reads_to_open_belongs_to_it_and_gikli_upkeep_does_not() {
    let sandbox = Sandbox::new();
    let remote = sandbox.bare_remote("remote.git");
    let gikli = sandbox.gikli();

    gikli
        .clone_repository(&file_url(remote.root()), &sandbox.root().join("clone"))
        .expect("clone");

    let log = gikli.operation_log();
    // git's version and the Backups that expired are gikli's own business, whichever action the
    // occasion for them is.
    let (upkeep, asked): (Vec<_>, Vec<_>) = log.iter().partition(|entry| {
        entry
            .args
            .iter()
            .any(|arg| arg == "--version" || arg.starts_with("refs/gikli/backups"))
    });
    assert_eq!(upkeep.len(), 2, "{log:#?}");
    assert!(
        upkeep.iter().all(|entry| entry.action.is_none()),
        "{log:#?}"
    );
    assert!(asked.iter().all(|entry| entry.action.is_some()), "{log:#?}");
    assert_eq!(actions(&log).len(), 1);
}

#[test]
fn the_check_of_the_git_inside_wsl_is_no_part_of_an_action() {
    let Some(wsl) = WslRepository::create() else {
        eprintln!("skipped: needs WSL with git");
        return;
    };
    wsl.write("a.txt", "a\n");
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();

    // The first git gikli needs in the distribution, as no Project was opened there.
    gikli
        .stage_all(&Repository { root: wsl.root() })
        .expect("stage");

    let log = gikli.operation_log();
    assert_eq!(run(&log, "--version").action, None, "{log:#?}");
    assert!(run(&log, "add").action.is_some(), "{log:#?}");
}

#[test]
fn clearing_the_log_keeps_a_running_action_for_the_commands_that_come_after() {
    let sandbox = Sandbox::new();
    let work = with_a_change(&sandbox);
    let hook = sandbox.held_hook("pre-commit", "true");
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, work.root());
    let paths = ["file.txt".to_owned()];

    let (committed, before) = hook.while_held(
        || gikli.commit_files(&repository.root, &repository, &paths, "Change"),
        || {
            let before = actions(&gikli.operation_log());
            gikli.clear_operation_log();
            before
        },
    );
    committed.expect("commit");

    let log = gikli.operation_log();
    let after = only_action(&log);
    assert_eq!(after.id, before[0].id);
    assert!(after.ended);
}

#[test]
fn reads_of_views_and_upkeep_are_no_action() {
    let sandbox = Sandbox::new();
    let work = with_a_change(&sandbox);
    let gikli = sandbox.gikli();

    let project = gikli.open_project(work.root()).expect("open");
    let repository = &project.repositories[0];
    gikli.read_changes(repository).expect("changes");
    gikli.read_log(repository, None, 10).expect("log");
    gikli.branches(repository, "").expect("branches");
    gikli.watch_changes(repository).expect("watch");

    let log = gikli.operation_log();
    assert!(log.iter().all(|entry| entry.action.is_none()), "{log:#?}");
    assert!(log.iter().all(|entry| entry.read_only), "{log:#?}");
}

#[test]
fn each_action_is_one_of_its_own() {
    let sandbox = Sandbox::new();
    let work = with_a_change(&sandbox);
    let gikli = sandbox.gikli();
    let repository = opened(&gikli, work.root());
    let root = repository.root.clone();

    gikli.stage_all(&repository).expect("stage");
    gikli
        .commit_staged(&root, &repository, "Staged")
        .expect("commit");
    let commit = work.git(&["rev-parse", "HEAD"]).trim().to_owned();
    gikli
        .undo_commit(&root, &repository, &commit)
        .expect("undo");
    gikli
        .create_branch(
            &root,
            &repository,
            "topic",
            &gikli_core::NewBranchBase::Head,
            false,
        )
        .expect("create");
    gikli
        .rename_branch(&repository, "topic", "other", false)
        .expect("rename");
    gikli
        .delete_branches(&root, &repository, &["other".to_owned()])
        .expect("delete");

    let log = gikli.operation_log();
    let kinds: Vec<ActionKind> = actions(&log)
        .into_iter()
        .map(|action| action.kind)
        .collect();
    assert_eq!(
        kinds,
        [
            ActionKind::StageAll,
            ActionKind::Commit {
                subject: "Staged".to_owned(),
                amend: false
            },
            ActionKind::UndoCommit { commit },
            ActionKind::CreateBranch {
                name: "topic".to_owned(),
                base: "HEAD".to_owned(),
                check_out: false
            },
            ActionKind::RenameBranch {
                name: "topic".to_owned(),
                new_name: "other".to_owned()
            },
            ActionKind::DeleteBranches {
                branches: vec!["other".to_owned()]
            },
        ]
    );
    assert!(log.iter().all(|entry| entry.action.is_some()), "{log:#?}");
}
