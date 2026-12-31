//! A Repository runs one Long operation at a time (ADR-0013): an action that would start one while
//! another runs there is refused before it changes anything, with the operation that runs.

use std::fs;

use gikli_acceptance::{Sandbox, TestRepository, opened, wait_until};
use gikli_core::{
    CheckoutTarget, Event, Failure, Gikli, LongOperation, OperationAction, OperationKind,
    OverLocalChanges, PushTags, PushTarget, RefKind, RefLabel, Repository, UpdateMethod,
};

/// A repository on `main` with a local change to `notes.txt`, which blocks the checkout of `two`
/// and not the one of `one`, which is on the same commit as `main`.
fn with_branches(sandbox: &Sandbox, gikli: &Gikli) -> (TestRepository, Repository) {
    let work = sandbox.repository("work");
    work.write("notes.txt", "one\ntwo\n");
    work.commit_all("Add notes");
    work.git(&["branch", "one"]);
    work.git(&["switch", "--quiet", "--create", "two"]);
    work.write("notes.txt", "zero\none\ntwo\n");
    work.commit_all("Start notes earlier");
    work.git(&["switch", "--quiet", "main"]);
    work.write("notes.txt", "one\ntwo\nthree\n");
    let root = opened(gikli, &work);
    (work, root)
}

fn branch(name: &str) -> CheckoutTarget {
    CheckoutTarget::Branch {
        name: name.to_owned(),
    }
}

fn label(name: &str) -> RefLabel {
    RefLabel {
        kind: RefKind::Local,
        name: name.to_owned(),
    }
}

/// A `post-checkout` that holds the checkout that moves HEAD to `one`, and no other.
const HOLDS_ON_ONE: &str = r#"[ "$(git symbolic-ref --quiet --short HEAD)" = one ]"#;

/// A condition that holds in the Repository whose folder is called `work`, and in no other.
const HOLDS_IN_WORK: &str = r#"[ "$(basename "$(pwd)")" = work ]"#;

/// A `post-checkout` that holds the checkout that moves HEAD to `here`, and no other.
const HOLDS_ON_HERE: &str = r#"[ "$(git symbolic-ref --quiet --short HEAD)" = here ]"#;

fn checking_out_one(root: &Repository) -> Failure {
    Failure::OperationRunning {
        operation: LongOperation::CheckOut {
            repository: root.clone(),
            target: "one".to_owned(),
        },
    }
}

fn committing(root: &Repository) -> Failure {
    Failure::OperationRunning {
        operation: LongOperation::CommitFiles {
            repository: root.clone(),
        },
    }
}

#[test]
fn a_checkout_over_local_changes_is_refused_while_another_checkout_waits_on_its_hook() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_branches(&sandbox, &gikli);
    let hook = sandbox.held_hook("post-checkout", HOLDS_ON_ONE);

    let (first, (second, head, status, stashes)) = hook.while_held(
        || gikli.check_out_branch(&root.root, &root, "one"),
        || {
            let second = gikli.check_out_over_local_changes(
                &root.root,
                &root,
                &branch("two"),
                &OverLocalChanges::SaveAndRestore,
            );
            (
                second,
                work.head_by_git(),
                work.status_by_git(),
                work.stashes_by_git(),
            )
        },
    );

    assert_eq!(second.map(|_| ()), Err(checking_out_one(&root)));
    assert_eq!(head, "one", "HEAD is where the first checkout put it");
    assert_eq!(status, vec![" M notes.txt"]);
    assert_eq!(stashes, Vec::<String>::new(), "nothing was saved");
    first.expect("the first checkout goes on");
    assert_eq!(work.head_by_git(), "one");
}

/// Every action refuses before its first step, so none leaves something changed behind it.
#[test]
fn an_action_of_several_steps_is_refused_before_its_first_step() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_branches(&sandbox, &gikli);
    let remote = sandbox.bare_remote("remote.git");
    let settings = gikli.settings();
    let hook = sandbox.held_hook("post-checkout", HOLDS_ON_ONE);

    let (first, refused) = hook.while_held(
        || gikli.check_out_branch(&root.root, &root, "one"),
        || {
            let discarding = OverLocalChanges::Discard {
                files: vec!["notes.txt".into()],
            };
            vec![
                gikli
                    .check_out_over_local_changes(&root.root, &root, &branch("two"), &discarding)
                    .map(|_| ()),
                gikli
                    .merge_over_local_changes(&root.root, &root, &label("two"))
                    .map(|_| ()),
                gikli.add_remote(&root, "origin", &remote.root().display().to_string()),
                gikli.update_and_push(
                    &root,
                    &PushTarget {
                        remote: "origin".to_owned(),
                        branch: "main".to_owned(),
                    },
                    PushTags::None,
                    UpdateMethod::Rebase,
                    true,
                ),
            ]
        },
    );

    for outcome in refused {
        assert_eq!(outcome, Err(checking_out_one(&root)));
    }
    assert_eq!(work.status_by_git(), vec![" M notes.txt"]);
    assert_eq!(work.stashes_by_git(), Vec::<String>::new());
    assert_eq!(work.git(&["remote"]).trim(), "");
    assert_eq!(gikli.settings(), settings);
    first.expect("the first checkout goes on");
}

#[test]
fn a_fetch_is_refused_while_a_commit_waits_in_its_pre_commit_hook() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_branches(&sandbox, &gikli);
    let remote = sandbox.bare_remote("remote.git");
    work.add_remote("origin", &remote);
    gikli
        .set_show_push_dialog_for_commit_and_push(false)
        .expect("push with no dialog");
    let hook = sandbox.held_hook("pre-commit", "true");

    let (committed, (refused, logged)) = hook.while_held(
        || gikli.commit_files(&root.root, &root, &["notes.txt".to_owned()], "Add three"),
        || {
            let before = gikli.operation_log().len();
            let refused = vec![
                gikli.fetch_all(&root),
                gikli.push_after_commit(&root).map(|_| ()),
                gikli.fetch_branch(&root, &label("main")),
                gikli.fetch_rest_of_history(&root),
                gikli
                    .take_operation_action(&root.root, &root, OperationAction::Abort)
                    .map(|_| ()),
                gikli
                    .amend_last_commit(&root.root, &root, &["notes.txt".to_owned()], "Again")
                    .map(|_| ()),
            ];
            (refused, gikli.operation_log().split_off(before))
        },
    );

    for outcome in refused {
        assert_eq!(outcome, Err(committing(&root)));
    }
    assert_eq!(logged, [], "a refused action runs no git");
    committed.expect("the commit goes on");
    gikli
        .fetch_all(&root)
        .expect("the Repository is free again");
}

#[test]
fn an_action_of_several_steps_runs_them_all_and_frees_the_repository_when_it_ends() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_branches(&sandbox, &gikli);

    // Save, check out, restore.
    gikli
        .check_out_over_local_changes(
            &root.root,
            &root,
            &branch("two"),
            &OverLocalChanges::SaveAndRestore,
        )
        .expect("the steps do not refuse each other");

    assert_eq!(work.head_by_git(), "two");
    gikli.stage_all(&root).expect("free once it ended");
}

#[test]
fn a_repository_does_not_leave_its_project_while_an_operation_runs_in_it() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_branches(&sandbox, &gikli);
    let hook = sandbox.held_hook("pre-commit", "true");

    let (committed, (removed, meanwhile)) = hook.while_held(
        || gikli.commit_files(&root.root, &root, &["notes.txt".to_owned()], "Add three"),
        || {
            (
                gikli.remove_repository(&root.root, &root),
                gikli.open_project(work.root()).expect("open project"),
            )
        },
    );

    assert_eq!(removed.expect_err("a commit runs in it"), committing(&root));
    assert_eq!(meanwhile.repositories, vec![root.clone()]);
    committed.expect("the commit goes on");
    let removed = gikli
        .remove_repository(&root.root, &root)
        .expect("free once it ended");
    assert_eq!(removed.unregistered_repositories, vec![root]);
}

#[test]
fn an_action_that_fails_frees_the_repository() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (_work, root) = with_branches(&sandbox, &gikli);

    gikli
        .check_out_branch(&root.root, &root, "two")
        .expect_err("the local change blocks it");

    gikli.stage_all(&root).expect("free once it failed");
}

#[test]
fn a_cancelled_action_frees_the_repository_once_it_ends() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (_work, root) = with_branches(&sandbox, &gikli);
    let hook = sandbox.held_hook("pre-commit", "true");

    let (committed, ()) = hook.while_held(
        || gikli.commit_files(&root.root, &root, &["notes.txt".to_owned()], "Add three"),
        || {
            let running = gikli.running_operations();
            gikli.cancel_operation(running[0].id);
            wait_until("the cancelled commit to end", || {
                gikli.running_operations().is_empty()
            });
        },
    );

    assert!(
        matches!(committed, Err(Failure::OperationCancelled { .. })),
        "{committed:?}"
    );
    // The cancelled run may leave the lock of the index behind, which is git's to tell of.
    assert!(!matches!(
        gikli.stage_all(&root),
        Err(Failure::OperationRunning { .. })
    ));
}

#[test]
fn another_repository_runs_its_own_operation_a_linked_worktree_included() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_branches(&sandbox, &gikli);
    let linked = work.linked_worktree("linked");
    let linked_root = opened(&gikli, &linked);
    let other = sandbox.repository("other");
    other.write("notes.txt", "draft\n");
    other.commit_all("First commit");
    other.write("notes.txt", "final\n");
    let other_root = opened(&gikli, &other);
    linked.write("linked.txt", "linked\n");
    let hook = sandbox.held_hook("pre-commit", HOLDS_IN_WORK);

    let (committed, (in_linked, in_other)) = hook.while_held(
        || gikli.commit_files(&root.root, &root, &["notes.txt".to_owned()], "Add three"),
        || {
            (
                gikli.commit_files(
                    &linked_root.root,
                    &linked_root,
                    &["linked.txt".to_owned()],
                    "Add linked",
                ),
                gikli.commit_files(
                    &other_root.root,
                    &other_root,
                    &["notes.txt".to_owned()],
                    "Finish notes",
                ),
            )
        },
    );

    in_linked.expect("a linked worktree is another Repository");
    in_other.expect("another Repository");
    committed.expect("the first commit goes on");
}

/// A read of the operation in progress is not refused: what would restore the local changes saved
/// around a merge waits for a later read instead, which the views make once the Repository is free.
#[test]
fn saved_changes_wait_while_another_operation_holds_the_repository() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_branches(&sandbox, &gikli);
    work.git(&["stash", "push", "--quiet"]);
    work.write("other.txt", "other\n");
    work.commit_all("Add other");
    work.write("notes.txt", "uno\ntwo\n");
    work.commit_all("Say one in Spanish");
    work.git(&["switch", "--quiet", "two"]);
    work.write("notes.txt", "eins\none\ntwo\n");
    work.commit_all("Say one in German");
    work.git(&["switch", "--quiet", "main"]);
    work.write("other.txt", "local\n");
    let stopped = gikli
        .merge_over_local_changes(&root.root, &root, &label("two"))
        .expect("the merge stops on a conflict");
    assert_eq!(
        stopped.map(|operation| operation.kind),
        Some(OperationKind::Merge)
    );
    work.git(&["merge", "--abort"]);
    work.git(&["branch", "here"]);
    let hook = sandbox.held_hook("post-checkout", HOLDS_ON_HERE);
    let events = gikli.subscribe();

    let (checked_out, (read, other_while_held)) = hook.while_held(
        || gikli.check_out_branch(&root.root, &root, "here"),
        || {
            let read = gikli.operation_in_progress(&root.root, &root);
            (read, fs::read_to_string(work.root().join("other.txt")))
        },
    );

    assert_eq!(read, Ok(None));
    assert_eq!(other_while_held.expect("read other"), "other\n");
    checked_out.expect("the checkout goes on");
    assert!(
        events.try_iter().any(|event| event
            == Event::FilesChanged {
                repository: root.clone()
            }),
        "the views are told to read the Repository again"
    );
    gikli
        .operation_in_progress(&root.root, &root)
        .expect("a later read");
    assert_eq!(
        fs::read_to_string(work.root().join("other.txt")).expect("read other"),
        "local\n"
    );
}
