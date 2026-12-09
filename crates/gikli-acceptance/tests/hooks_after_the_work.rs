//! A long operation whose git work is done when a hook that git runs after that work is cancelled,
//! or fails in a way git passes on, ends as done: it returns what it returns on success, and a
//! notification about the Project tells of the hook. A pull and an action on an Operation in
//! progress do their work in a git of their own, whose hooks git's trace does not show: what the
//! Repository is like after the cancel tells they are done, and nothing tells of the hook. A cancel
//! that comes before the work is done, or in the middle of an operation of several steps, is a
//! cancel as before.

use std::sync::mpsc::Receiver;

use gikli_acceptance::{
    HeldHook, Sandbox, TestRepository, opened_project, wait_for_hook, wait_until,
};
use gikli_core::{
    CurrentBranch, Event, Failure, Gikli, LocalCommits, NotificationKind, OperationAction,
    OperationKind, Project, PullOptions, PullSource, RefKind, RefLabel, Repository,
};

/// A hook that runs until gikli ends it.
const BLOCKS: &str = "while :; do sleep 1; done";

/// Runs `operation`, cancels it once it waits on `hook`, and returns what it returned.
fn cancelled_in<T: Send>(
    gikli: &Gikli,
    events: &Receiver<Event>,
    hook: &str,
    operation: impl FnOnce() -> T + Send,
) -> T {
    std::thread::scope(|scope| {
        let running = scope.spawn(operation);
        let id = wait_for_hook(events, hook);
        gikli.cancel_operation(id);
        wait_until("the cancelled operation to end", || running.is_finished());
        running.join().expect("the operation does not panic")
    })
}

/// The notifications about `project` that tell of a hook.
fn told_of_hooks(gikli: &Gikli, project: &Project) -> Vec<NotificationKind> {
    gikli
        .notifications()
        .into_iter()
        .filter(|notification| notification.project == project.folder)
        .map(|notification| notification.kind)
        .filter(|kind| {
            matches!(
                kind,
                NotificationKind::HookNotFinished { .. } | NotificationKind::HookFailed { .. }
            )
        })
        .collect()
}

/// The kind of the operation left in progress in `root`, a Repository of `project`, if any.
fn kind_in_progress(gikli: &Gikli, project: &Project, root: &Repository) -> Option<OperationKind> {
    gikli
        .operation_in_progress(&project.folder, root)
        .expect("read the operation in progress")
        .map(|operation| operation.kind)
}

/// Runs `operation`, which runs a git command that runs `hook`, cancels it once the hook holds,
/// and returns what it returned.
fn cancelled_while_held<T: Send>(
    gikli: &Gikli,
    hook: &HeldHook,
    operation: impl FnOnce() -> T + Send,
) -> T {
    let (result, ()) = hook.while_held(operation, || {
        gikli.cancel_operation(gikli.running_operations()[0].id)
    });
    result
}

fn local_branch(name: &str) -> RefLabel {
    RefLabel {
        name: name.to_owned(),
        kind: RefKind::Local,
    }
}

fn not_finished(repository: &Repository, hook: &str) -> NotificationKind {
    NotificationKind::HookNotFinished {
        repository: repository.clone(),
        hook: hook.to_owned(),
    }
}

#[test]
fn a_checkout_cancelled_while_post_checkout_runs_ends_on_the_target() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("work");
    work.commit_at(1, "First");
    work.git(&["branch", "other"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    sandbox.hook("post-checkout", BLOCKS);
    let events = gikli.subscribe();

    let result = cancelled_in(&gikli, &events, "post-checkout", || {
        gikli.check_out_branch(&project.folder, &root, "other")
    });

    assert_eq!(
        result,
        Ok(CurrentBranch::Branch {
            name: "other".to_owned(),
            upstream: None,
        })
    );
    assert_eq!(work.head_by_git(), "other");
    assert_eq!(
        told_of_hooks(&gikli, &project),
        vec![not_finished(&root, "post-checkout")]
    );
}

#[test]
fn a_commit_cancelled_while_post_commit_runs_is_in_the_history() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("work");
    work.commit_at(1, "First");
    work.write("a.txt", "changed\n");
    work.write("b.txt", "left out\n");
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    sandbox.hook("post-commit", BLOCKS);
    let events = gikli.subscribe();

    let result = cancelled_in(&gikli, &events, "post-commit", || {
        gikli.commit_files(&project.folder, &root, &["a.txt".to_owned()], "Change a")
    });

    let changes = result.expect("the commit is made");
    assert_eq!(
        changes,
        gikli.read_changes(&root).expect("read the changes")
    );
    assert_eq!(work.git(&["log", "-1", "--format=%s"]).trim(), "Change a");
    assert_eq!(work.status_by_git(), ["?? b.txt"], "a.txt is committed");
    assert_eq!(
        told_of_hooks(&gikli, &project),
        vec![not_finished(&root, "post-commit")]
    );
}

/// git writes the index of the target, which runs `post-index-change`, before it moves HEAD.
#[test]
fn a_checkout_cancelled_before_git_moved_head_stays_cancelled() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("work");
    work.commit_at(1, "First");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("other.txt", "other\n");
    work.commit_all("Other");
    work.git(&["switch", "--quiet", "main"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("post-index-change", "[ \"$1\" = 1 ]");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.check_out_branch(&project.folder, &root, "other")
    });

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(work.head_by_git(), "main");
    assert_eq!(told_of_hooks(&gikli, &project), Vec::new());
}

/// git passes the failure of `post-checkout` on as its own, after it moved HEAD.
#[test]
fn a_checkout_whose_post_checkout_fails_ends_on_the_target_and_tells_of_the_hook() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("work");
    work.commit_at(1, "First");
    work.git(&["branch", "other"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    sandbox.hook("post-checkout", "echo 'Lint found 2 problems'\nexit 1");

    let result = gikli.check_out_branch(&project.folder, &root, "other");

    assert_eq!(
        result,
        Ok(CurrentBranch::Branch {
            name: "other".to_owned(),
            upstream: None,
        })
    );
    assert_eq!(work.head_by_git(), "other");
    let told = told_of_hooks(&gikli, &project);
    let [
        NotificationKind::HookFailed {
            repository,
            hook,
            output,
        },
    ] = &told[..]
    else {
        panic!("one notification of the failed hook: {told:?}");
    };
    assert_eq!(repository, &root);
    assert_eq!(hook, "post-checkout");
    assert!(output.contains("Lint found 2 problems"), "{output}");
}

/// A rebase runs `post-checkout` as it starts, once it moved HEAD onto the commit it rebases onto,
/// with all of its commits still to pick.
#[test]
fn a_rebase_cancelled_in_the_post_checkout_it_starts_with_stays_cancelled() {
    let sandbox = Sandbox::new();
    let remote = sandbox.bare_remote("remote.git");
    let work = sandbox.repository("work");
    work.commit_at(1, "First");
    work.add_remote("origin", &remote);
    work.git(&["push", "--quiet", "origin", "main", "main:feature"]);
    work.git(&["switch", "--quiet", "--track", "origin/feature"]);
    work.write("mine.txt", "mine\n");
    work.commit_all("Mine");
    work.git(&["switch", "--quiet", "--create", "theirs", "main"]);
    work.write("theirs.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["push", "--quiet", "origin", "theirs:feature"]);
    work.git(&["switch", "--quiet", "main"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let rebasing = "[ -d \"$(git rev-parse --git-path rebase-merge)\" ]";
    let hook = sandbox.held_hook("post-checkout", rebasing);

    let result = cancelled_while_held(&gikli, &hook, || {
        let rebase = Some(LocalCommits::Rebase);
        gikli.check_out_remote_branch(&project.folder, &root, "origin/feature", rebase)
    });

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(
        kind_in_progress(&gikli, &project, &root),
        Some(OperationKind::Rebase)
    );
    assert_eq!(told_of_hooks(&gikli, &project), Vec::new());
}

/// git runs `post-merge` once it made the merge commit, before it forgets the merge it was making.
#[test]
fn a_merge_cancelled_while_post_merge_runs_ends_as_a_done_merge() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("work");
    work.commit_at(1, "First");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("theirs.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["switch", "--quiet", "main"]);
    work.write("ours.txt", "ours\n");
    work.commit_all("Ours");
    let ours = work.commit_of("main");
    let theirs = work.commit_of("other");
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    sandbox.hook("post-merge", BLOCKS);
    let events = gikli.subscribe();

    let result = cancelled_in(&gikli, &events, "post-merge", || {
        gikli.merge_into_current(&project.folder, &root, &local_branch("other"))
    });

    assert_eq!(result, Ok(None), "no merge is left in progress");
    assert_eq!(
        work.git(&["log", "-1", "--format=%P"]).trim(),
        format!("{ours} {theirs}"),
        "the merge commit is made"
    );
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert!(!work.git_succeeds(&["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]));
    assert_eq!(
        told_of_hooks(&gikli, &project),
        vec![not_finished(&root, "post-merge")]
    );
}

fn origin_main() -> PullSource {
    PullSource {
        remote: "origin".to_owned(),
        branch: "main".to_owned(),
    }
}

/// A repository `work` whose `main` and the `main` of its remote `origin` each have a commit the
/// other has not, on files of their own, so a pull merges them with a merge commit. Returns it with
/// the commit of its `main` and the one of `origin`.
fn diverged_from_origin(sandbox: &Sandbox) -> (TestRepository, String, String) {
    let remote = sandbox.bare_remote("remote.git");
    let work = sandbox.repository("work");
    work.commit_at(1, "First");
    work.add_remote("origin", &remote);
    work.write("theirs.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["push", "--quiet", "origin", "main"]);
    let theirs = work.commit_of("main");
    work.git(&["reset", "--quiet", "--hard", "HEAD~1"]);
    work.write("ours.txt", "ours\n");
    work.commit_all("Ours");
    let ours = work.commit_of("main");
    (work, ours, theirs)
}

/// `git pull` makes the merge in a git of its own, whose hooks git's trace does not show: that the
/// merge is made tells the pull is done. Nothing tells of the hook.
#[test]
fn a_pull_cancelled_while_the_post_merge_of_its_merge_runs_ends_as_a_done_pull() {
    let sandbox = Sandbox::new();
    let (work, ours, theirs) = diverged_from_origin(&sandbox);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("post-merge", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.pull(
            &project.folder,
            &root,
            &origin_main(),
            PullOptions::default(),
        )
    });

    assert_eq!(result, Ok(None), "no merge is left in progress");
    assert_eq!(work.parents_of_head(), vec![ours, theirs]);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert!(!work.git_succeeds(&["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]));
    assert_eq!(told_of_hooks(&gikli, &project), Vec::new());
}

/// git runs `pre-merge-commit` before it makes the merge commit.
#[test]
fn a_pull_cancelled_before_its_merge_is_made_stays_cancelled() {
    let sandbox = Sandbox::new();
    let (work, ours, _) = diverged_from_origin(&sandbox);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("pre-merge-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.pull(
            &project.folder,
            &root,
            &origin_main(),
            PullOptions::default(),
        )
    });

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(work.commit_of("HEAD"), ours);
}

/// The rebase of a pull moves HEAD onto what the pull brings as it starts, and runs
/// `post-checkout` then, with the commits of the branch still to pick.
#[test]
fn a_pull_that_rebases_cancelled_in_the_post_checkout_it_starts_with_stays_cancelled() {
    let sandbox = Sandbox::new();
    let (work, _, _) = diverged_from_origin(&sandbox);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let rebasing = "[ -d \"$(git rev-parse --git-path rebase-merge)\" ]";
    let hook = sandbox.held_hook("post-checkout", rebasing);
    let rebase = PullOptions {
        rebase: true,
        ..PullOptions::default()
    };

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.pull(&project.folder, &root, &origin_main(), rebase)
    });

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(
        kind_in_progress(&gikli, &project, &root),
        Some(OperationKind::Rebase)
    );
}

/// A repository `work` where `main` and `other` each changed the one line of `file.txt`
/// differently since they parted, so combining them stops on a conflict.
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

/// [`diverged`], where `main` changed the line of `file.txt` once more after `Ours`, so rebasing
/// `main` onto `other` stops on a conflict at each of its two commits.
fn diverged_twice(sandbox: &Sandbox) -> TestRepository {
    let work = diverged(sandbox);
    work.write("file.txt", "ours again\n");
    work.commit_all("Ours again");
    work
}

/// `git merge --continue` makes the commit in a git of its own, which ends the merge before it
/// runs `post-commit`: that no operation is left in progress tells the action is done. Nothing
/// tells of the hook.
#[test]
fn commit_merge_cancelled_while_the_post_commit_of_its_commit_runs_ends_as_a_done_merge() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    let ours = work.commit_of("main");
    let theirs = work.commit_of("other");
    assert!(!work.git_succeeds(&["merge", "--no-edit", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("post-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.take_operation_action(&project.folder, &root, OperationAction::CommitMerge)
    });

    assert_eq!(result, Ok(None), "no merge is left in progress");
    assert_eq!(work.parents_of_head(), vec![ours, theirs]);
    assert_eq!(work.git(&["show", "HEAD:file.txt"]), "both\n");
    assert_eq!(told_of_hooks(&gikli, &project), Vec::new());
}

/// Continuing a rebase commits the commit it stopped on, which runs `post-commit`, with the
/// rebase still to go on to the commits after it.
#[test]
fn continuing_a_rebase_cancelled_in_post_commit_with_commits_left_stays_cancelled() {
    let sandbox = Sandbox::new();
    let work = diverged_twice(&sandbox);
    assert!(!work.git_succeeds(&["rebase", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("post-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.take_operation_action(&project.folder, &root, OperationAction::Continue)
    });

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(
        kind_in_progress(&gikli, &project, &root),
        Some(OperationKind::Rebase)
    );
}

/// gikli reverts commits one at a time, and the next one follows once the one before is over: a
/// cancel once the inverse commit of the one before is made stops there.
#[test]
fn continuing_a_revert_cancelled_in_post_commit_does_not_go_on_to_the_next_one() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("work");
    work.commit_at(1, "Base");
    work.write("one.txt", "one\n");
    work.commit_all("One");
    work.write("two.txt", "two\n");
    work.commit_all("Two");
    let two = work.commit_of("HEAD");
    let one = work.commit_of("HEAD~1");
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    gikli
        .revert_commits(&root, &[two, one])
        .expect("revert Two and One");
    let hook = sandbox.held_hook("post-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.take_operation_action(&project.folder, &root, OperationAction::Continue)
    });

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(work.subjects()[0], "Revert \"Two\"");
    assert_eq!(gikli.prepared_revert(&root).expect("read the revert"), None);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
}

/// With `merge.autostash`, git puts the local changes aside for the merge, and brings them back
/// only after `post-merge`: a cancel there leaves them waiting, so it stays a cancel.
#[test]
fn a_pull_cancelled_in_post_merge_with_local_changes_put_aside_stays_cancelled() {
    let sandbox = Sandbox::new();
    let (work, ours, _) = diverged_from_origin(&sandbox);
    work.git(&["config", "merge.autostash", "true"]);
    work.write("ours.txt", "changed\n");
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("post-merge", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.pull(
            &project.folder,
            &root,
            &origin_main(),
            PullOptions::default(),
        )
    });

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(work.parents_of_head()[0], ours, "the merge commit is made");
    assert!(work.git_succeeds(&["rev-parse", "--verify", "--quiet", "MERGE_AUTOSTASH"]));
}
