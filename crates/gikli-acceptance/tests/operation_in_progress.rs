//! Operation in progress: a merge, rebase, revert or cherry-pick that is half done is always in
//! view, with a way to continue or abort it, even when it was started outside gikli.

use gikli_acceptance::{Sandbox, TestRepository, as_git_writes_it, opened, step};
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
            source: Some("other".to_owned()),
            target: Some("main".to_owned()),
            step: None,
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
            source: Some("other".to_owned()),
            target: Some("main".to_owned()),
            step: None,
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
            source: Some("main".to_owned()),
            target: Some("other".to_owned()),
            step: step(1, 1),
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
            source: Some("main".to_owned()),
            target: Some("other".to_owned()),
            step: step(1, 1),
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
            source: Some(work.short_hash_of("HEAD~1")),
            target: Some("main".to_owned()),
            step: None,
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
            source: Some(work.short_hash_of("other~2")),
            target: Some("main".to_owned()),
            step: None,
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

/// The operation in progress in `work`, as gikli reads it.
fn read_operation(sandbox: &Sandbox, work: &TestRepository) -> OperationInProgress {
    let gikli = sandbox.gikli();
    let root = opened(&gikli, work);
    gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress")
        .expect("an operation is in progress")
}

/// [`diverged`], where `main` holds three commits since they parted: One, which adds a file, and
/// `Two` and `Three`, which each stop on a conflict when `main` is rebased onto `other`.
fn three_to_rebase(sandbox: &Sandbox) -> TestRepository {
    let work = sandbox.repository("work");
    work.write("file.txt", "base\n");
    work.commit_all("Base");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("file.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["switch", "--quiet", "main"]);
    work.write("one.txt", "one\n");
    work.commit_all("One");
    work.write("file.txt", "two\n");
    work.commit_all("Two");
    work.write("file.txt", "three\n");
    work.commit_all("Three");
    work
}

#[test]
fn a_rebase_says_its_branch_what_it_goes_onto_and_the_commit_it_stopped_on() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "other"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.source.as_deref(), Some("main"));
    assert_eq!(operation.target.as_deref(), Some("other"));
    assert_eq!(operation.step, step(2, 3));
}

#[test]
fn the_step_of_a_rebase_moves_on_when_it_stops_again_after_continue() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Continue)
        .expect("continue the rebase")
        .expect("the rebase stops on Three");

    assert_eq!(operation.source.as_deref(), Some("main"));
    assert_eq!(operation.target.as_deref(), Some("other"));
    assert_eq!(operation.step, step(3, 3));
}

#[test]
fn the_step_of_a_rebase_moves_on_when_it_stops_again_after_skip_commit() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "other"]));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Skip)
        .expect("skip Two")
        .expect("the rebase stops on Three");

    assert_eq!(operation.step, step(3, 3));
}

#[test]
fn a_rebase_with_the_apply_backend_says_the_same() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "--apply", "other"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.source.as_deref(), Some("main"));
    assert_eq!(operation.target.as_deref(), Some("other"));
    assert_eq!(operation.step, step(2, 3));
}

#[test]
fn a_rebase_of_a_detached_head_onto_a_commit_with_no_branch_gives_short_hashes() {
    for backend in ["--merge", "--apply"] {
        let sandbox = Sandbox::new();
        let work = three_to_rebase(&sandbox);
        work.git(&["switch", "--quiet", "--detach"]);
        let onto = work.commit_of("other");
        // `other` goes on, so no branch is on the commit the rebase goes onto.
        work.git(&["switch", "--quiet", "other"]);
        work.write("later.txt", "later\n");
        work.commit_all("Later");
        work.git(&["switch", "--quiet", "--detach", "main"]);
        assert!(!work.git_succeeds(&["rebase", backend, &onto]));

        let operation = read_operation(&sandbox, &work);

        assert_eq!(operation.source, Some(work.short_hash_of("main")));
        assert_eq!(operation.target, Some(work.short_hash_of("other~1")));
        assert_eq!(operation.step, step(2, 3));
    }
}

#[test]
fn a_rebase_onto_a_commit_several_branches_are_on_gives_its_short_hash() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    work.git(&["branch", "another", "other"]);
    let onto = work.commit_of("other");
    assert!(!work.git_succeeds(&["rebase", &onto]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.target, Some(work.short_hash_of("other")));
}

#[test]
fn a_rebase_onto_one_of_several_branches_on_a_commit_says_the_one_git_was_given() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    work.git(&["branch", "another", "other"]);
    assert!(!work.git_succeeds(&["rebase", "other"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.target.as_deref(), Some("other"));
}

#[test]
fn a_rebase_onto_a_branch_that_moved_since_still_says_it() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "other"]));
    work.git(&["branch", "--force", "other", "other~1"]);

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.target.as_deref(), Some("other"));
}

#[test]
fn a_rebase_onto_the_upstream_of_its_branch_says_the_remote_branch() {
    let sandbox = Sandbox::new();
    let remote = sandbox.bare_remote("remote.git");
    let work = three_to_rebase(&sandbox);
    work.add_remote("origin", &remote);
    work.git(&["push", "--quiet", "origin", "other:main"]);
    work.git(&["fetch", "--quiet", "origin"]);
    work.git(&["branch", "--quiet", "--set-upstream-to=origin/main"]);
    // `other` is on the same commit, and git was given no name.
    assert!(!work.git_succeeds(&["rebase"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.target.as_deref(), Some("origin/main"));
}

#[test]
fn an_earlier_rebase_says_nothing_of_the_one_in_progress() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    work.git(&["branch", "another", "other"]);
    assert!(!work.git_succeeds(&["rebase", "other"]));
    work.git(&["rebase", "--abort"]);
    let onto = work.commit_of("other");
    assert!(!work.git_succeeds(&["rebase", &onto]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.target, Some(work.short_hash_of("other")));
}

#[test]
fn the_step_of_a_rebase_counts_commits_and_not_the_other_commands_git_runs() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    // One command more after each commit, which git counts as steps too.
    assert!(!work.git_succeeds(&["rebase", "--exec", "git --version", "other"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.step, step(2, 3));
}

/// Rebases `main` onto `other` with `todo` as the list of commands git goes through.
fn rebase_with_commands(work: &TestRepository, todo: &str) {
    work.write(".git/planned-todo", todo);
    let editor = "sequence.editor=cp .git/planned-todo";
    work.git_succeeds(&["-c", editor, "rebase", "--interactive", "other"]);
}

#[test]
fn a_rebase_that_could_not_start_a_commit_counts_it_once_however_often_it_tries() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    work.git(&["switch", "--quiet", "--detach", "main~2"]);
    work.write("two.txt", "two\n");
    work.commit_all("Two");
    work.write("three.txt", "three\n");
    work.commit_all("Three");
    work.git(&["branch", "--force", "main"]);
    work.git(&["switch", "--quiet", "main"]);
    let [one, two, three] = ["main~2", "main~1", "main"].map(|commit| work.commit_of(commit));
    // The command after One leaves a file git does not track where Two brings one in, so git
    // stops before Two and keeps it among what is left too.
    rebase_with_commands(
        &work,
        &format!("pick {one}\nexec echo mine > two.txt\npick {two}\npick {three}\nbreak\n"),
    );
    let at_first = read_operation(&sandbox, &work).step;

    work.git_succeeds(&["rebase", "--continue"]);
    let still_there = read_operation(&sandbox, &work).step;
    work.delete("two.txt");
    work.git_succeeds(&["rebase", "--continue"]);
    let after_three = read_operation(&sandbox, &work).step;

    assert_eq!(at_first, step(2, 3));
    assert_eq!(still_there, step(2, 3));
    assert_eq!(after_three, step(3, 3));
}

#[test]
fn a_rebase_stopped_before_its_first_commit_has_no_step() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    rebase_with_commands(
        &work,
        &format!("break\npick {}\n", work.commit_of("main~2")),
    );

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.kind, OperationKind::Rebase);
    assert_eq!(operation.step, None);
}

#[test]
fn a_rebase_that_keeps_its_base_does_not_say_it_goes_onto_its_own_branch() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    // git writes down `other...main`, which names both branches.
    work.git(&[
        "-c",
        "sequence.editor=sed -i -e s/^pick/edit/",
        "rebase",
        "--quiet",
        "--interactive",
        "--keep-base",
        "other",
    ]);

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.source.as_deref(), Some("main"));
    assert_eq!(operation.target, Some(work.short_hash_of("other~1")));
}

#[test]
fn a_rebase_of_commits_whose_messages_are_not_utf_8_has_its_step() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    work.git(&["config", "i18n.commitEncoding", "ISO-8859-1"]);
    std::fs::write(work.root().join(".git/message"), b"Tres ca\xf1as\n").expect("write it");
    work.git(&["commit", "--quiet", "--amend", "--file", ".git/message"]);
    assert!(!work.git_succeeds(&["rebase", "other"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.step, step(2, 3));
}

#[test]
fn a_merge_of_a_branch_pulled_from_a_url_does_not_say_another_one_that_ends_like_it() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    let elsewhere = sandbox.clone_of(&work, "elsewhere");
    elsewhere.git(&["switch", "--quiet", "--create", "tls", "origin/other"]);
    work.add_remote("origin", &elsewhere);
    // Two remote branches are on the commit, and none of them is `tls` of the remote.
    for branch in ["release/tls", "hotfix"] {
        let reference = format!("refs/remotes/origin/{branch}");
        work.git(&["update-ref", &reference, "other"]);
    }
    let url = as_git_writes_it(elsewhere.root());
    assert!(!work.git_succeeds(&["pull", "--no-rebase", "--no-edit", &url, "tls"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.kind, OperationKind::Merge);
    assert_eq!(operation.source, Some(work.short_hash_of("other")));
}

/// The path in the git directory of `work` of the file `name` of its state of a rebase.
fn state_file(state: &str, name: &str) -> String {
    format!(".git/{state}/{name}")
}

#[test]
fn a_rebase_whose_files_are_missing_still_reads_with_its_kind_and_its_actions() {
    let files = [
        "done",
        "git-rebase-todo",
        "next",
        "last",
        "onto",
        "head-name",
        "orig-head",
    ];
    for (backend, state) in [("--merge", "rebase-merge"), ("--apply", "rebase-apply")] {
        let sandbox = Sandbox::new();
        let work = three_to_rebase(&sandbox);
        assert!(!work.git_succeeds(&["rebase", backend, "other"]));
        for file in files {
            let path = work.root().join(state_file(state, file));
            if path.exists() {
                std::fs::remove_file(path).expect("remove a file of the rebase");
            }
        }

        let operation = read_operation(&sandbox, &work);

        assert_eq!(
            operation,
            OperationInProgress {
                kind: OperationKind::Rebase,
                actions: vec![
                    OperationAction::Resolve,
                    OperationAction::Skip,
                    OperationAction::Abort
                ],
                source: None,
                target: None,
                step: None,
            }
        );
    }
}

#[test]
fn a_file_of_a_rebase_that_cannot_be_parsed_leaves_only_its_value_out() {
    let sandbox = Sandbox::new();
    let work = three_to_rebase(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "--apply", "other"]));
    work.write(&state_file("rebase-apply", "next"), "not a number\n");
    work.write(&state_file("rebase-apply", "onto"), "not a commit\n");

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.source.as_deref(), Some("main"));
    assert_eq!(operation.target, None);
    assert_eq!(operation.step, None);
}

#[test]
fn a_merge_of_a_commit_with_no_branch_into_a_detached_head_gives_short_hashes() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    work.git(&["switch", "--quiet", "--detach", "main"]);
    let merged = work.commit_of("other");
    let into = work.commit_of("main");
    work.git(&["branch", "--quiet", "--delete", "--force", "other"]);
    assert!(!work.git_succeeds(&["merge", "--no-edit", &merged]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.source.as_deref(), Some(&merged[..8]));
    assert_eq!(operation.target.as_deref(), Some(&into[..8]));
    assert_eq!(operation.step, None);
}

#[test]
fn a_merge_of_one_of_several_branches_on_a_commit_says_the_one_merged() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    work.git(&["branch", "it's/another", "other"]);
    assert!(!work.git_succeeds(&["merge", "--no-edit", "it's/another"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.source.as_deref(), Some("it's/another"));
}

#[test]
fn a_merge_into_a_branch_other_than_the_main_one_says_both() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    work.git(&["branch", "another", "other"]);
    work.git(&["switch", "--quiet", "--create", "feature/tls"]);
    assert!(!work.git_succeeds(&["merge", "--no-edit", "other"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.source.as_deref(), Some("other"));
    assert_eq!(operation.target.as_deref(), Some("feature/tls"));
}

#[test]
fn a_merge_with_a_message_of_the_user_says_the_one_branch_on_the_commit() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    assert!(!work.git_succeeds(&["merge", "-m", "Bring theirs in", "other"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.source.as_deref(), Some("other"));
}

#[test]
fn a_merge_of_a_commit_before_the_last_of_a_branch_gives_its_short_hash() {
    let sandbox = Sandbox::new();
    let work = three_to_pick(&sandbox);
    // git words it `Merge branch 'other' (early part)`.
    assert!(!work.git_succeeds(&["merge", "--no-edit", "other~2"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.source, Some(work.short_hash_of("other~2")));
}

#[test]
fn a_merge_without_the_message_git_prepared_still_reads() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    work.git(&["branch", "another", "other"]);
    assert!(!work.git_succeeds(&["merge", "--no-edit", "other"]));
    work.delete(".git/MERGE_MSG");

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.kind, OperationKind::Merge);
    assert_eq!(operation.source, Some(work.short_hash_of("other")));
    assert_eq!(operation.target.as_deref(), Some("main"));
}

#[test]
fn a_merge_of_several_branches_at_once_does_not_say_one_of_them() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("work");
    work.write("file.txt", "base\n");
    work.commit_all("Base");
    for branch in ["one", "two"] {
        work.git(&["switch", "--quiet", "--create", branch, "main"]);
        work.write(&format!("{branch}.txt"), "new\n");
        work.commit_all(branch);
    }
    work.git(&["switch", "--quiet", "main"]);
    work.write("main.txt", "new\n");
    work.commit_all("Main");
    work.git(&["merge", "--quiet", "--no-commit", "one", "two"]);

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.kind, OperationKind::Merge);
    assert_eq!(operation.source, None);
    assert_eq!(operation.target.as_deref(), Some("main"));
}

#[test]
fn a_cherry_pick_outside_gikli_says_the_commit_it_is_on_after_a_commit_in_its_middle() {
    let sandbox = Sandbox::new();
    let work = three_to_pick(&sandbox);
    assert!(!work.git_succeeds(&["cherry-pick", "other~2", "other~1", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    work.git(&["commit", "--quiet", "--no-edit"]);

    let operation = read_operation(&sandbox, &work);

    // git's list still starts with the commit the user made, until it goes on.
    assert_eq!(operation.source, Some(work.short_hash_of("other~2")));
    assert_eq!(operation.target.as_deref(), Some("main"));
    assert_eq!(operation.step, None);
}

#[test]
fn a_revert_in_a_detached_head_goes_into_the_short_hash_of_its_commit() {
    let sandbox = Sandbox::new();
    let work = diverged_twice(&sandbox);
    work.git(&["switch", "--quiet", "--detach"]);
    assert!(!work.git_succeeds(&["revert", "--no-edit", "HEAD~1"]));

    let operation = read_operation(&sandbox, &work);

    assert_eq!(operation.source, Some(work.short_hash_of("HEAD~1")));
    assert_eq!(operation.target, Some(work.short_hash_of("HEAD")));
    assert_eq!(operation.step, None);
}
