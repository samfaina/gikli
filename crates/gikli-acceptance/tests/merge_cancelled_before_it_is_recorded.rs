//! A merge the user cancels after git staged its result and before git records it, as while its
//! `pre-merge-commit` hook runs: git writes `MERGE_HEAD` only after that hook, so the cancel leaves
//! the incoming changes staged with no merge in progress. gikli undoes the merge through git, so
//! the Repository is as it was before it, in a pull, in Merge into current, in Save, Merge and
//! Restore and in the update before a rejected push. Local changes put aside come back after the
//! undo. When git refuses the undo, gikli forces nothing and says the incoming changes are still
//! staged. A fast-forward, which has no `pre-merge-commit`, keeps what it left, and a merge
//! cancelled in `prepare-commit-msg` is still in progress.

use gikli_acceptance::{HeldHook, Sandbox, TestRepository, opened, paths_in};
use gikli_core::{
    ExplainedMessage, Failure, Gikli, MoveTarget, NextStep, OperationKind, PullOptions, PullSource,
    PushTags, PushTarget, RefKind, RefLabel, Repository, UpdateMethod,
};

/// Runs `operation`, which runs a git command that runs `hook`, cancels it once the hook holds,
/// and returns what it returned.
fn cancelled_while_held<T: Send>(
    gikli: &Gikli,
    hook: &HeldHook,
    operation: impl FnOnce() -> T + Send,
) -> T {
    cancelled_after(gikli, hook, operation, || {})
}

/// Runs `operation` as [`cancelled_while_held`] does, running `meanwhile` once the hook holds and
/// before the cancel.
fn cancelled_after<T: Send>(
    gikli: &Gikli,
    hook: &HeldHook,
    operation: impl FnOnce() -> T + Send,
    meanwhile: impl FnOnce(),
) -> T {
    let (result, ()) = hook.while_held(operation, || {
        meanwhile();
        gikli.cancel_operation(gikli.running_operations()[0].id)
    });
    result
}

fn local(name: &str) -> RefLabel {
    RefLabel {
        name: name.to_owned(),
        kind: RefKind::Local,
    }
}

/// A repository whose `main` holds `notes.txt` and `todo.txt`, and whose branch `other` changes
/// `notes.txt` and adds `plan.txt` while `main` changes `todo.txt`, opened as a Project on `main`.
/// Merging `other` makes a merge commit.
fn with_other_branch(sandbox: &Sandbox, gikli: &Gikli) -> (TestRepository, Repository) {
    let work = sandbox.repository("work");
    work.write("notes.txt", "one\ntwo\n");
    work.write("todo.txt", "first\n");
    work.commit_all("Add notes and todo");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("notes.txt", "zero\none\ntwo\n");
    work.write("plan.txt", "plan\n");
    work.commit_all("Start notes earlier and plan");
    work.git(&["switch", "--quiet", "main"]);
    work.write("todo.txt", "first\nsecond\n");
    work.commit_all("Add to todo");
    let root = opened(gikli, &work);
    (work, root)
}

/// A repository `work` whose `main` and the `main` of its remote `origin` each have a commit the
/// other lacks, on files of their own, so a pull merges them with a merge commit, and a push of
/// `main` is rejected. Opened as a Project, with the remote.
fn diverged_from_origin(
    sandbox: &Sandbox,
    gikli: &Gikli,
) -> (TestRepository, TestRepository, Repository) {
    let remote = sandbox.bare_remote("remote.git");
    let work = sandbox.repository("work");
    work.write("base.txt", "base\n");
    work.commit_all("First");
    work.add_remote("origin", &remote);
    work.write("theirs.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["push", "--quiet", "origin", "main"]);
    work.git(&["reset", "--quiet", "--hard", "HEAD~1"]);
    work.write("ours.txt", "ours\n");
    work.commit_all("Ours");
    let root = opened(gikli, &work);
    (work, remote, root)
}

fn origin_main_to_pull() -> PullSource {
    PullSource {
        remote: "origin".to_owned(),
        branch: "main".to_owned(),
    }
}

fn origin_main_to_push() -> PushTarget {
    PushTarget {
        remote: "origin".to_owned(),
        branch: "main".to_owned(),
    }
}

fn has_merge_head(work: &TestRepository) -> bool {
    work.git_succeeds(&["rev-parse", "--verify", "--quiet", "MERGE_HEAD"])
}

fn has_merge_autostash(work: &TestRepository) -> bool {
    work.git_succeeds(&["rev-parse", "--verify", "--quiet", "MERGE_AUTOSTASH"])
}

/// Asserts that `result` is a cancel that tells of nothing left behind.
fn assert_plain_cancel<T: std::fmt::Debug>(result: &Result<T, Failure>) {
    assert!(
        matches!(
            result,
            Err(Failure::OperationCancelled { left_behind: None })
        ),
        "{result:?}"
    );
}

/// What the cancel told of a merge git would not let gikli undo, when it did.
fn told_of_staged_merge<T: std::fmt::Debug>(
    result: Result<T, Failure>,
) -> (ExplainedMessage, NextStep) {
    let Err(Failure::OperationCancelled {
        left_behind: Some(explanation),
    }) = result
    else {
        panic!("a cancel that says the merge is still staged: {result:?}");
    };
    (explanation.message, explanation.next_step)
}

/// Changes `todo.txt`, which `other` leaves alone, and adds `scratch.txt`, which git does not track.
fn leave_other_files_alone(work: &TestRepository) {
    work.write("todo.txt", "first\nsecond\nthird\n");
    work.write("scratch.txt", "scratch\n");
}

#[test]
fn merge_into_current_cancelled_in_pre_merge_commit_leaves_the_repository_as_it_was() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_other_branch(&sandbox, &gikli);
    leave_other_files_alone(&work);
    let head = work.commit_of("HEAD");
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.merge_into_current(work.root(), &root, &local("other"))
    });

    assert_plain_cancel(&result);
    assert_eq!(work.commit_of("HEAD"), head);
    assert!(!has_merge_head(&work));
    assert_eq!(work.status_by_git(), vec![" M todo.txt", "?? scratch.txt"]);
    assert_eq!(work.read("notes.txt"), "one\ntwo\n");
    assert_eq!(work.read("todo.txt"), "first\nsecond\nthird\n");
    assert_eq!(work.read("scratch.txt"), "scratch\n");
    assert_eq!(gikli.operation_in_progress(work.root(), &root), Ok(None));
}

/// A file both sides changed holds what git merged them into: the undo needs a git that can tell
/// it, and goes on only when the index holds exactly that.
#[test]
fn a_merge_of_a_file_both_sides_changed_cancelled_in_pre_merge_commit_is_undone() {
    let sandbox = Sandbox::new();
    if !sandbox.git_is_at_least(2, 38) {
        return;
    }
    let gikli = sandbox.gikli();
    let work = sandbox.repository("work");
    work.write("notes.txt", "1\n2\n3\n4\n5\n6\n7\n8\n9\n");
    work.commit_all("Add notes");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("notes.txt", "one\n2\n3\n4\n5\n6\n7\n8\n9\n");
    work.commit_all("Change the first line");
    work.git(&["switch", "--quiet", "main"]);
    work.write("notes.txt", "1\n2\n3\n4\n5\n6\n7\n8\nnine\n");
    work.commit_all("Change the last line");
    let root = opened(&gikli, &work);
    let head = work.commit_of("HEAD");
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.merge_into_current(work.root(), &root, &local("other"))
    });

    assert_plain_cancel(&result);
    assert_eq!(work.commit_of("HEAD"), head);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_eq!(work.read("notes.txt"), "1\n2\n3\n4\n5\n6\n7\n8\nnine\n");
}

#[test]
fn a_pull_cancelled_in_pre_merge_commit_leaves_the_repository_as_it_was() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, _remote, root) = diverged_from_origin(&sandbox, &gikli);
    work.write("base.txt", "changed\n");
    work.write("scratch.txt", "scratch\n");
    let head = work.commit_of("HEAD");
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.pull(
            work.root(),
            &root,
            &origin_main_to_pull(),
            PullOptions::default(),
        )
    });

    assert_plain_cancel(&result);
    assert_eq!(work.commit_of("HEAD"), head);
    assert!(!has_merge_head(&work));
    assert_eq!(work.status_by_git(), vec![" M base.txt", "?? scratch.txt"]);
    assert_eq!(work.read("base.txt"), "changed\n");
}

#[test]
fn the_update_before_a_rejected_push_cancelled_in_pre_merge_commit_leaves_the_repository_as_it_was_and_pushes_nothing()
 {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, remote, root) = diverged_from_origin(&sandbox, &gikli);
    work.write("base.txt", "changed\n");
    let head = work.commit_of("HEAD");
    let remote_before = remote.commit_of("main");
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.update_and_push(
            &root,
            &origin_main_to_push(),
            PushTags::None,
            UpdateMethod::Merge,
            false,
        )
    });

    assert_plain_cancel(&result);
    assert_eq!(work.commit_of("HEAD"), head);
    assert!(!has_merge_head(&work));
    assert_eq!(work.status_by_git(), vec![" M base.txt"]);
    assert_eq!(remote.commit_of("main"), remote_before, "nothing is pushed");
}

/// Changes `notes.txt`, which `other` changes too, and `todo.txt`, in the Changelist `Feature`.
fn change_notes_and_todo_in_feature(gikli: &Gikli, work: &TestRepository, root: &Repository) {
    work.write("notes.txt", "one\ntwo\nthree\n");
    work.write("todo.txt", "first\nsecond\nthird\n");
    gikli
        .move_changes(
            root,
            &["todo.txt".to_owned()],
            &MoveTarget::NewChangelist {
                name: "Feature".to_owned(),
            },
            false,
        )
        .expect("move todo.txt to Feature");
}

#[test]
fn saving_merging_and_restoring_cancelled_in_pre_merge_commit_leaves_the_local_changes_the_user_had()
 {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_other_branch(&sandbox, &gikli);
    change_notes_and_todo_in_feature(&gikli, &work, &root);
    let head = work.commit_of("HEAD");
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.merge_over_local_changes(work.root(), &root, &local("other"))
    });

    assert_plain_cancel(&result);
    assert_eq!(work.commit_of("HEAD"), head);
    assert!(!has_merge_head(&work));
    assert_eq!(work.status_by_git(), vec![" M notes.txt", " M todo.txt"]);
    assert_eq!(work.read("notes.txt"), "one\ntwo\nthree\n");
    assert_eq!(work.read("todo.txt"), "first\nsecond\nthird\n");
    assert_eq!(work.stashes_by_git(), Vec::<String>::new());
    let changes = gikli.read_changes(&root).expect("read changes");
    assert_eq!(paths_in(&changes, "Feature"), vec!["todo.txt"]);
    assert_eq!(paths_in(&changes, "Changes"), vec!["notes.txt"]);
}

#[test]
fn a_pull_with_merge_autostash_cancelled_in_pre_merge_commit_brings_the_local_changes_back() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, _remote, root) = diverged_from_origin(&sandbox, &gikli);
    work.git(&["config", "merge.autostash", "true"]);
    work.write("ours.txt", "changed\n");
    let head = work.commit_of("HEAD");
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.pull(
            work.root(),
            &root,
            &origin_main_to_pull(),
            PullOptions::default(),
        )
    });

    assert_plain_cancel(&result);
    assert_eq!(work.commit_of("HEAD"), head);
    assert_eq!(work.status_by_git(), vec![" M ours.txt"]);
    assert_eq!(work.read("ours.txt"), "changed\n");
    assert!(!has_merge_autostash(&work));
    assert_eq!(work.stashes_by_git(), Vec::<String>::new());
}

#[test]
fn merge_into_current_with_merge_autostash_cancelled_in_pre_merge_commit_brings_the_local_changes_back()
 {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_other_branch(&sandbox, &gikli);
    work.git(&["config", "merge.autostash", "true"]);
    work.write("notes.txt", "one\ntwo\nthree\n");
    let head = work.commit_of("HEAD");
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.merge_into_current(work.root(), &root, &local("other"))
    });

    assert_plain_cancel(&result);
    assert_eq!(work.commit_of("HEAD"), head);
    assert_eq!(work.status_by_git(), vec![" M notes.txt"]);
    assert_eq!(work.read("notes.txt"), "one\ntwo\nthree\n");
    assert!(!has_merge_autostash(&work));
    assert_eq!(work.stashes_by_git(), Vec::<String>::new());
}

#[test]
fn an_edit_to_a_file_the_merge_wrote_keeps_the_incoming_changes_staged_and_the_edit() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_other_branch(&sandbox, &gikli);
    let head = work.commit_of("HEAD");
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_after(
        &gikli,
        &hook,
        || gikli.merge_into_current(work.root(), &root, &local("other")),
        || work.write("plan.txt", "plan, edited\n"),
    );

    assert_eq!(
        told_of_staged_merge(result),
        (
            ExplainedMessage::MergeNotUndone {
                local_changes_in_stash: false
            },
            NextStep::ReviewStagedMerge
        )
    );
    assert_eq!(work.commit_of("HEAD"), head);
    assert_eq!(work.read("plan.txt"), "plan, edited\n", "the edit is kept");
    assert_eq!(work.read("notes.txt"), "zero\none\ntwo\n");
    assert_eq!(work.status_by_git(), vec!["M  notes.txt", "AM plan.txt"]);
}

#[test]
fn a_file_staged_while_the_hook_ran_keeps_the_incoming_changes_staged_and_the_file() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_other_branch(&sandbox, &gikli);
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_after(
        &gikli,
        &hook,
        || gikli.merge_into_current(work.root(), &root, &local("other")),
        || {
            work.write("mine.txt", "mine\n");
            work.git(&["add", "mine.txt"]);
        },
    );

    assert_eq!(
        told_of_staged_merge(result).0,
        ExplainedMessage::MergeNotUndone {
            local_changes_in_stash: false
        }
    );
    assert_eq!(work.read("mine.txt"), "mine\n");
    assert_eq!(
        work.status_by_git(),
        vec!["A  mine.txt", "M  notes.txt", "A  plan.txt"]
    );
}

/// The edit the user staged is theirs, not the merge's: git does not refuse to put the index back
/// to HEAD when the file matches it, so gikli does not ask.
#[test]
fn an_edit_of_a_file_the_merge_wrote_that_the_user_staged_is_kept() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_other_branch(&sandbox, &gikli);
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_after(
        &gikli,
        &hook,
        || gikli.merge_into_current(work.root(), &root, &local("other")),
        || {
            work.write("plan.txt", "plan, edited\n");
            work.git(&["add", "plan.txt"]);
        },
    );

    assert_eq!(
        told_of_staged_merge(result).0,
        ExplainedMessage::MergeNotUndone {
            local_changes_in_stash: false
        }
    );
    assert_eq!(work.read("plan.txt"), "plan, edited\n");
    assert_eq!(work.git(&["show", ":plan.txt"]), "plan, edited\n");
}

/// A pull cancelled while it fetches has merged nothing. What the user staged meanwhile is theirs,
/// also when the commit that `FETCH_HEAD` names, which the fetch wrote, changes the same path.
#[test]
fn a_file_staged_while_a_pull_fetches_is_kept_when_the_pull_is_cancelled() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, remote, root) = diverged_from_origin(&sandbox, &gikli);
    // The remote has a commit `work` has not fetched, so the fetch moves `origin/main`.
    let other = sandbox.clone_of(&remote, "other");
    other.write("more.txt", "more\n");
    other.commit_all("More");
    other.git(&["push", "--quiet", "origin", "main"]);
    let hook = sandbox.held_hook(
        "reference-transaction",
        "[ \"$1\" = prepared ] && grep -q ' refs/remotes/origin/main$'",
    );

    let result = cancelled_after(
        &gikli,
        &hook,
        || {
            gikli.pull(
                work.root(),
                &root,
                &origin_main_to_pull(),
                PullOptions::default(),
            )
        },
        || {
            work.write("theirs.txt", "mine\n");
            work.git(&["add", "theirs.txt"]);
        },
    );

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(work.read("theirs.txt"), "mine\n");
    assert_eq!(work.git(&["show", ":theirs.txt"]), "mine\n");
}

#[test]
fn a_refused_undo_does_not_restore_the_saved_local_changes_onto_the_staged_merge() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_other_branch(&sandbox, &gikli);
    change_notes_and_todo_in_feature(&gikli, &work, &root);
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_after(
        &gikli,
        &hook,
        || gikli.merge_over_local_changes(work.root(), &root, &local("other")),
        || work.write("plan.txt", "plan, edited\n"),
    );

    assert_eq!(
        told_of_staged_merge(result),
        (
            ExplainedMessage::MergeNotUndone {
                local_changes_in_stash: true
            },
            NextStep::ReviewStagedMerge
        )
    );
    assert_eq!(work.status_by_git(), vec!["M  notes.txt", "AM plan.txt"]);
    assert_eq!(work.read("notes.txt"), "zero\none\ntwo\n");
    assert_eq!(
        work.stashes_by_git(),
        vec!["On main: Local changes saved by gikli"],
        "the saved changes wait in the stash list"
    );
}

#[test]
fn a_refused_undo_leaves_the_local_changes_git_put_aside_in_the_stash_list() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, _remote, root) = diverged_from_origin(&sandbox, &gikli);
    work.git(&["config", "merge.autostash", "true"]);
    work.write("ours.txt", "changed\n");
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_after(
        &gikli,
        &hook,
        || {
            gikli.pull(
                work.root(),
                &root,
                &origin_main_to_pull(),
                PullOptions::default(),
            )
        },
        || work.write("theirs.txt", "theirs, edited\n"),
    );

    assert_eq!(
        told_of_staged_merge(result).0,
        ExplainedMessage::MergeNotUndone {
            local_changes_in_stash: true
        }
    );
    assert_eq!(work.status_by_git(), vec!["AM theirs.txt"]);
    assert!(!has_merge_autostash(&work));
    assert_eq!(
        work.stashes_by_git().len(),
        1,
        "the local changes wait in the stash list"
    );
}

/// A fast-forward has no `pre-merge-commit`: it checks the commit out, then moves HEAD. Cancelled
/// before HEAD moves, it also shows staged changes with no merge, and a file the user had staged
/// is among them, so gikli leaves it as it is.
#[test]
fn a_fast_forward_cancelled_before_head_moves_never_loses_a_file_the_user_staged() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let work = sandbox.repository("work");
    work.write("notes.txt", "one\n");
    work.commit_all("First");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("theirs.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["switch", "--quiet", "main"]);
    let root = opened(&gikli, &work);
    work.write("mine.txt", "mine\n");
    work.git(&["add", "mine.txt"]);
    let head = work.commit_of("HEAD");
    let hook = sandbox.held_hook(
        "reference-transaction",
        "[ \"$1\" = prepared ] && grep -q ' refs/heads/main$'",
    );

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.merge_into_current(work.root(), &root, &local("other"))
    });

    assert_plain_cancel(&result);
    assert_eq!(work.commit_of("HEAD"), head, "HEAD did not move");
    assert_eq!(work.read("mine.txt"), "mine\n");
    assert_eq!(
        work.status_by_git(),
        vec!["A  mine.txt", "A  theirs.txt"],
        "the fast-forward stays as it was cancelled, with the file the user staged in it"
    );
}

/// The undo is for a merge that makes a merge commit: what a fast-forward left stays, as before.
#[test]
fn a_fast_forward_cancelled_before_head_moves_keeps_what_it_left() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let work = sandbox.repository("work");
    work.write("notes.txt", "one\n");
    work.commit_all("First");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("theirs.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["switch", "--quiet", "main"]);
    let root = opened(&gikli, &work);
    let head = work.commit_of("HEAD");
    let hook = sandbox.held_hook(
        "reference-transaction",
        "[ \"$1\" = prepared ] && grep -q ' refs/heads/main$'",
    );

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.merge_into_current(work.root(), &root, &local("other"))
    });

    assert_plain_cancel(&result);
    assert_eq!(work.commit_of("HEAD"), head, "HEAD did not move");
    assert_eq!(work.status_by_git(), vec!["A  theirs.txt"]);
}

#[test]
fn a_merge_cancelled_in_prepare_commit_msg_is_still_in_progress() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_other_branch(&sandbox, &gikli);
    let hook = sandbox.held_hook("prepare-commit-msg", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.merge_into_current(work.root(), &root, &local("other"))
    });

    assert_plain_cancel(&result);
    assert!(has_merge_head(&work));
    let in_progress = gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");
    assert_eq!(
        in_progress.map(|operation| operation.kind),
        Some(OperationKind::Merge)
    );
}
