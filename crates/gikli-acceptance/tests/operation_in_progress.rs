//! Operation in progress: a merge, rebase, revert or cherry-pick that is half done is always in
//! view, with a way to continue or abort it, even when it was started outside gikli.

use gikli_acceptance::{Sandbox, TestRepository, opened};
use gikli_core::{Failure, OperationAction, OperationInProgress, OperationKind};

/// A repository where `main` and `other` each changed the one line of `file.txt` differently since
/// they parted, so combining them stops on a conflict.
fn diverged(sandbox: &Sandbox) -> TestRepository {
    let work = sandbox.repository("work");
    work.write("file.txt", "base\n");
    work.commit_all("Base");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("file.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["switch", "--quiet", "main"]);
    work.write("file.txt", "ours\n");
    work.commit_all("Ours");
    work
}

#[test]
fn a_merge_stopped_on_a_conflict_outside_gikli_is_in_progress() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    assert!(!work.git_succeeds(&["merge", "--no-edit", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");

    assert_eq!(
        operation,
        Some(OperationInProgress {
            kind: OperationKind::Merge,
            actions: vec![OperationAction::Resolve, OperationAction::Abort],
        })
    );
}

#[test]
fn a_merge_with_every_file_resolved_offers_to_commit_it_or_abort_it() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    assert!(!work.git_succeeds(&["merge", "--no-edit", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);

    let operation = gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");

    assert_eq!(
        operation,
        Some(OperationInProgress {
            kind: OperationKind::Merge,
            actions: vec![OperationAction::CommitMerge, OperationAction::Abort],
        })
    );
}

#[test]
fn resolving_is_no_action_git_takes() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    assert!(!work.git_succeeds(&["merge", "--no-edit", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let result = gikli.take_operation_action(work.root(), &root, OperationAction::Resolve);

    assert_eq!(
        result,
        Err(Failure::OperationActionNotOffered {
            action: OperationAction::Resolve
        })
    );
}

#[test]
fn a_repository_where_nothing_is_half_done_has_no_operation_in_progress() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");

    assert_eq!(operation, None);
}

#[test]
fn commit_merge_finishes_a_resolved_merge_with_the_message_git_prepared() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    let ours = work.commit_of("main");
    let theirs = work.commit_of("other");
    assert!(!work.git_succeeds(&["merge", "--no-edit", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::CommitMerge)
        .expect("commit the merge");

    assert_eq!(operation, None);
    assert_eq!(work.parents_of_head(), vec![ours, theirs]);
    assert_eq!(
        work.git(&["log", "--max-count=1", "--format=%s"]).trim(),
        "Merge branch 'other'"
    );
    assert_eq!(work.git(&["show", "HEAD:file.txt"]), "both\n");
}

#[test]
fn aborting_a_merge_brings_back_head_and_the_files_as_they_were() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    let ours = work.commit_of("main");
    assert!(!work.git_succeeds(&["merge", "--no-edit", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Abort)
        .expect("abort the merge");

    assert_eq!(operation, None);
    assert_eq!(work.commit_of("HEAD"), ours);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
}

#[test]
fn an_operation_does_not_go_on_while_files_still_have_conflicts() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    let ours = work.commit_of("main");
    assert!(!work.git_succeeds(&["merge", "--no-edit", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let result = gikli.take_operation_action(work.root(), &root, OperationAction::CommitMerge);

    assert_eq!(result, Err(Failure::ConflictsNotResolved));
    assert_eq!(work.commit_of("HEAD"), ours);
    assert!(
        gikli
            .operation_in_progress(work.root(), &root)
            .expect("read the operation in progress")
            .is_some(),
        "the merge is still in progress"
    );
}

#[test]
fn a_rebase_does_not_go_on_while_files_still_have_conflicts() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    let before = work.commit_of("main");
    assert!(!work.git_succeeds(&["rebase", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let result = gikli.take_operation_action(work.root(), &root, OperationAction::Continue);

    // The banner does not offer Continue over conflicts, but the files can change between the read and the click.
    assert_eq!(result, Err(Failure::ConflictsNotResolved));
    assert_eq!(work.commit_of("main"), before);
}

#[test]
fn an_action_needs_an_operation_in_progress() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let result = gikli.take_operation_action(work.root(), &root, OperationAction::Abort);

    assert_eq!(result, Err(Failure::NoOperationInProgress));
}

#[test]
fn a_rebase_stopped_on_a_conflict_offers_to_resolve_skip_or_abort() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");

    assert_eq!(
        operation,
        Some(OperationInProgress {
            kind: OperationKind::Rebase,
            actions: vec![
                OperationAction::Resolve,
                OperationAction::Skip,
                OperationAction::Abort
            ],
        })
    );
}

#[test]
fn a_rebase_with_every_file_resolved_offers_to_continue_skip_or_abort() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");

    assert_eq!(
        operation,
        Some(OperationInProgress {
            kind: OperationKind::Rebase,
            actions: vec![
                OperationAction::Continue,
                OperationAction::Skip,
                OperationAction::Abort
            ],
        })
    );
}

/// [`diverged`], where `main` changed the line of `file.txt` once more after `Ours`, so rebasing
/// `main` onto `other` stops on a conflict at each of its two commits.
fn diverged_twice(sandbox: &Sandbox) -> TestRepository {
    let work = diverged(sandbox);
    work.write("file.txt", "ours again\n");
    work.commit_all("Ours again");
    work
}

#[test]
fn a_rebase_that_continues_and_stops_on_the_next_conflict_is_still_in_progress() {
    let sandbox = Sandbox::new();
    let work = diverged_twice(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Continue)
        .expect("continue the rebase");

    assert_eq!(
        operation.map(|operation| operation.kind),
        Some(OperationKind::Rebase)
    );
    assert_eq!(work.subjects(), vec!["Ours", "Theirs", "Base"]);
}

#[test]
fn a_rebase_that_continues_to_its_end_moves_the_branch_and_is_over() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Continue)
        .expect("continue the rebase");

    assert_eq!(operation, None);
    assert_eq!(work.subjects(), vec!["Ours", "Theirs", "Base"]);
    assert_eq!(
        work.git(&["symbolic-ref", "--short", "HEAD"]).trim(),
        "main"
    );
    assert_eq!(work.git(&["show", "HEAD:file.txt"]), "both\n");
}

#[test]
fn skipping_leaves_out_the_commit_the_rebase_stopped_on() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Skip)
        .expect("skip the commit");

    assert_eq!(operation, None);
    assert_eq!(work.subjects(), vec!["Theirs", "Base"]);
    assert_eq!(work.commit_of("main"), work.commit_of("other"));
}

#[test]
fn aborting_a_rebase_brings_the_branch_back_to_where_it_was() {
    let sandbox = Sandbox::new();
    let work = diverged_twice(&sandbox);
    let before = work.commit_of("main");
    assert!(!work.git_succeeds(&["rebase", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Abort)
        .expect("abort the rebase");

    assert_eq!(operation, None);
    assert_eq!(work.commit_of("main"), before);
    assert_eq!(
        work.git(&["symbolic-ref", "--short", "HEAD"]).trim(),
        "main"
    );
}

#[test]
fn a_merge_offers_no_skip() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    assert!(!work.git_succeeds(&["merge", "--no-edit", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let result = gikli.take_operation_action(work.root(), &root, OperationAction::Skip);

    assert_eq!(
        result,
        Err(Failure::OperationActionNotOffered {
            action: OperationAction::Skip
        })
    );
}

#[test]
fn a_stopped_rebase_raises_no_notification_as_its_banner_says_it() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");

    assert_eq!(gikli.notifications(), vec![]);
}

#[test]
fn a_stopped_revert_offers_to_resolve_skip_or_abort_and_can_be_aborted() {
    let sandbox = Sandbox::new();
    let work = diverged_twice(&sandbox);
    let before = work.commit_of("HEAD");
    assert!(!work.git_succeeds(&["revert", "--no-edit", "HEAD~1"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);
    let operation = gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");
    assert_eq!(
        operation,
        Some(OperationInProgress {
            kind: OperationKind::Revert,
            actions: vec![
                OperationAction::Resolve,
                OperationAction::Skip,
                OperationAction::Abort
            ],
        })
    );

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Abort)
        .expect("abort the revert");

    assert_eq!(operation, None);
    assert_eq!(work.commit_of("HEAD"), before);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
}

/// [`diverged`], where `other` went on with two commits that each add a file of their own, so
/// cherry-picking its three commits onto `main` stops on a conflict at the first.
fn three_to_pick(sandbox: &Sandbox) -> TestRepository {
    let work = diverged(sandbox);
    work.git(&["switch", "--quiet", "other"]);
    work.write("two.txt", "two\n");
    work.commit_all("Two");
    work.write("three.txt", "three\n");
    work.commit_all("Three");
    work.git(&["switch", "--quiet", "main"]);
    work
}

#[test]
fn a_stopped_cherry_pick_offers_to_resolve_skip_or_abort() {
    let sandbox = Sandbox::new();
    let work = three_to_pick(&sandbox);
    assert!(!work.git_succeeds(&["cherry-pick", "other~2", "other~1", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");

    assert_eq!(
        operation,
        Some(OperationInProgress {
            kind: OperationKind::CherryPick,
            actions: vec![
                OperationAction::Resolve,
                OperationAction::Skip,
                OperationAction::Abort
            ],
        })
    );
}

#[test]
fn a_cherry_pick_sequence_is_still_in_progress_after_a_commit_in_its_middle() {
    let sandbox = Sandbox::new();
    let work = three_to_pick(&sandbox);
    assert!(!work.git_succeeds(&["cherry-pick", "other~2", "other~1", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    work.git(&["commit", "--quiet", "--no-edit"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");

    assert_eq!(
        operation.map(|operation| operation.kind),
        Some(OperationKind::CherryPick)
    );
}

#[test]
fn continuing_a_cherry_pick_sequence_after_a_commit_in_its_middle_picks_the_rest() {
    let sandbox = Sandbox::new();
    let work = three_to_pick(&sandbox);
    assert!(!work.git_succeeds(&["cherry-pick", "other~2", "other~1", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    work.git(&["commit", "--quiet", "--no-edit"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Continue)
        .expect("continue the cherry-pick");

    assert_eq!(operation, None);
    assert_eq!(
        work.subjects(),
        vec!["Three", "Two", "Theirs", "Ours", "Base"]
    );
}

#[test]
fn an_operation_in_progress_belongs_to_the_worktree_it_is_half_done_in() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    let linked = work.linked_worktree("linked");
    assert!(!linked.git_succeeds(&["merge", "--no-edit", "other"]));
    let gikli = sandbox.gikli();
    let main_root = opened(&gikli, &work);
    let linked_root = opened(&gikli, &linked);

    let in_main = gikli
        .operation_in_progress(work.root(), &main_root)
        .expect("read the operation in progress of the main worktree");
    let in_linked = gikli
        .operation_in_progress(linked.root(), &linked_root)
        .expect("read the operation in progress of the linked worktree");

    assert_eq!(in_main, None);
    assert_eq!(
        in_linked.map(|operation| operation.kind),
        Some(OperationKind::Merge)
    );
}

#[test]
fn a_cherry_pick_stopped_on_a_commit_left_empty_can_skip_it_and_pick_the_rest() {
    let sandbox = Sandbox::new();
    let work = three_to_pick(&sandbox);
    assert!(!work.git_succeeds(&["cherry-pick", "other~2", "other~1", "other"]));
    // Resolved to what HEAD already has, the commit picks nothing.
    work.git(&["checkout", "--ours", "file.txt"]);
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);
    assert_eq!(
        gikli
            .operation_in_progress(work.root(), &root)
            .expect("read the operation in progress")
            .map(|operation| operation.actions),
        Some(vec![
            OperationAction::Continue,
            OperationAction::Skip,
            OperationAction::Abort
        ])
    );

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Skip)
        .expect("skip the commit");

    assert_eq!(operation, None);
    assert_eq!(work.subjects(), vec!["Three", "Two", "Ours", "Base"]);
}

#[test]
fn continuing_a_resolved_revert_commits_it() {
    let sandbox = Sandbox::new();
    let work = diverged_twice(&sandbox);
    assert!(!work.git_succeeds(&["revert", "--no-edit", "HEAD~1"]));
    work.write("file.txt", "base again\n");
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Continue)
        .expect("continue the revert");

    assert_eq!(operation, None);
    assert_eq!(
        work.subjects(),
        vec!["Revert \"Ours\"", "Ours again", "Ours", "Base"]
    );
    assert_eq!(work.git(&["show", "HEAD:file.txt"]), "base again\n");
}

#[test]
fn a_rebase_stopped_at_a_commit_to_edit_is_in_progress_and_continues() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    work.git(&[
        "-c",
        "sequence.editor=sed -i -e s/^pick/edit/",
        "rebase",
        "--quiet",
        "--interactive",
        "HEAD~1",
    ]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);
    assert_eq!(
        gikli
            .operation_in_progress(work.root(), &root)
            .expect("read the operation in progress")
            .map(|operation| operation.kind),
        Some(OperationKind::Rebase)
    );

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Continue)
        .expect("continue the rebase");

    assert_eq!(operation, None);
    assert_eq!(
        work.git(&["symbolic-ref", "--short", "HEAD"]).trim(),
        "main"
    );
}

#[test]
fn a_cherry_pick_that_continues_onto_a_commit_left_empty_is_still_in_progress() {
    let sandbox = Sandbox::new();
    let work = three_to_pick(&sandbox);
    // `main` already has what `Two` adds, so picking it picks nothing.
    work.write("two.txt", "two\n");
    work.commit_all("Two already");
    assert!(!work.git_succeeds(&["cherry-pick", "other~2", "other~1", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Continue)
        .expect("continue the cherry-pick");

    assert_eq!(
        operation.map(|operation| operation.kind),
        Some(OperationKind::CherryPick)
    );
    assert_eq!(work.subjects()[0], "Theirs");
}
