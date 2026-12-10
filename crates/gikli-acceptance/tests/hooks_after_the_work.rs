//! A long operation whose git work is done when a hook that git runs after that work is cancelled,
//! or fails in a way git passes on, ends as done: it returns what it returns on success, and a
//! notification about the Project tells of the hook. A pull and an action on an Operation in
//! progress do their work in a git of their own, whose hooks git's trace does not show: what the
//! Repository is like after the cancel tells they are done, and nothing tells of the hook. A
//! cherry-pick runs `post-commit` after each commit it picks, before it forgets that commit: it is
//! done once its last commit is made, and a cancel after one in the middle leaves it in progress,
//! for the user to go on with. A rebase runs `post-rewrite` last, once HEAD is back on the rebased
//! branch, before git forgets the rebase: a checkout that rebases the local commits, a pull that
//! rebases, and Continue or Skip on a rebase are done then. A cancel that comes before the work is
//! done, or in the middle of an operation of several steps, is a cancel as before.

use std::path::Path;
use std::sync::mpsc::Receiver;

use gikli_acceptance::{
    HeldHook, Sandbox, TestRepository, opened_project, wait_for_hook, wait_until,
};
use gikli_core::{
    CurrentBranch, Event, Failure, Gikli, LocalCommits, NotificationKind, OperationAction,
    OperationInProgress, OperationKind, Project, PullOptions, PullSource, RefKind, RefLabel,
    Repository,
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

/// A repository `work` on `main`, whose local `feature` follows `feature` of its remote `origin`
/// and has the commits `mine` of its own, each adding a file of its own, while `origin/feature`
/// has the commit Theirs. Checking out `origin/feature` rebasing the local commits picks each of
/// `mine` onto Theirs.
fn feature_behind_origin(sandbox: &Sandbox, mine: &[&str]) -> TestRepository {
    let remote = sandbox.bare_remote("remote.git");
    let work = sandbox.repository("work");
    work.commit_at(1, "First");
    work.add_remote("origin", &remote);
    work.git(&["push", "--quiet", "origin", "main", "main:feature"]);
    work.git(&["switch", "--quiet", "--track", "origin/feature"]);
    for subject in mine {
        work.write(&format!("{subject}.txt"), &format!("{subject}\n"));
        work.commit_all(subject);
    }
    work.git(&["switch", "--quiet", "--create", "theirs", "main"]);
    work.write("theirs.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["push", "--quiet", "origin", "theirs:feature"]);
    work.git(&["switch", "--quiet", "main"]);
    work
}

/// Checks out `origin/feature` of `root`, a Repository of `project`, rebasing the local commits.
fn check_out_rebasing(
    gikli: &Gikli,
    project: &Project,
    root: &Repository,
) -> Result<CurrentBranch, Failure> {
    let rebase = Some(LocalCommits::Rebase);
    gikli.check_out_remote_branch(&project.folder, root, "origin/feature", rebase)
}

/// Whether a notification about `project` tells of a stopped rebase.
fn told_of_stopped_rebase(gikli: &Gikli, project: &Project) -> bool {
    gikli.notifications().into_iter().any(|notification| {
        notification.project == project.folder
            && matches!(notification.kind, NotificationKind::RebaseStopped { .. })
    })
}

/// A rebase runs `post-checkout` as it starts, once it moved HEAD onto the commit it rebases onto,
/// with all of its commits still to pick.
#[test]
fn a_rebase_cancelled_in_the_post_checkout_it_starts_with_stays_cancelled() {
    let sandbox = Sandbox::new();
    let work = feature_behind_origin(&sandbox, &["Mine"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let rebasing = "[ -d \"$(git rev-parse --git-path rebase-merge)\" ]";
    let hook = sandbox.held_hook("post-checkout", rebasing);

    let result = cancelled_while_held(&gikli, &hook, || {
        check_out_rebasing(&gikli, &project, &root)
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

/// A rebase runs `post-rewrite` last, once it moved the branch onto the commits it made and put
/// HEAD back on the branch, and forgets the rebase only after it. A branch that did not follow the
/// remote branch follows it once the checkout is done.
#[test]
fn a_checkout_that_rebases_cancelled_while_its_post_rewrite_runs_ends_on_the_rebased_branch() {
    let sandbox = Sandbox::new();
    let work = feature_behind_origin(&sandbox, &["Mine"]);
    work.git(&["branch", "--quiet", "--unset-upstream", "feature"]);
    let theirs = work.commit_of("origin/feature");
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    sandbox.hook("post-rewrite", BLOCKS);
    let events = gikli.subscribe();

    let result = cancelled_in(&gikli, &events, "post-rewrite", || {
        check_out_rebasing(&gikli, &project, &root)
    });

    let Ok(CurrentBranch::Branch {
        name,
        upstream: Some(_),
    }) = &result
    else {
        panic!("the checkout ends on a branch that follows the remote branch: {result:?}");
    };
    assert_eq!(name, "feature");
    assert_eq!(
        work.git(&["rev-parse", "--abbrev-ref", "feature@{upstream}"])
            .trim(),
        "origin/feature"
    );
    assert_eq!(kind_in_progress(&gikli, &project, &root), None);
    assert_eq!(work.head_by_git(), "feature");
    assert_eq!(work.subjects()[..2], ["Mine", "Theirs"]);
    assert_eq!(work.commit_of("feature~1"), theirs);
    assert_eq!(
        told_of_hooks(&gikli, &project),
        vec![not_finished(&root, "post-rewrite")]
    );
    assert!(!told_of_stopped_rebase(&gikli, &project));
}

/// Only HEAD back on the branch the rebase took tells that it is complete: a `post-rewrite` that
/// moved HEAD off it leaves it for the user.
#[test]
fn a_checkout_that_rebases_cancelled_in_a_post_rewrite_that_moved_head_off_the_branch_stays_cancelled()
 {
    let sandbox = Sandbox::new();
    let work = feature_behind_origin(&sandbox, &["Mine"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    // It holds once it detached HEAD.
    let hook = sandbox.held_hook("post-rewrite", "git update-ref --no-deref HEAD HEAD");

    let result = cancelled_while_held(&gikli, &hook, || {
        check_out_rebasing(&gikli, &project, &root)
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

/// With `rebase.updateRefs`, git moves the other branches on the commits it rebases only after
/// `post-rewrite`: a cancel there leaves them to move, so the rebase stays for the user.
#[test]
fn a_checkout_that_rebases_cancelled_in_post_rewrite_with_branches_left_to_update_stays_cancelled()
{
    let sandbox = Sandbox::new();
    if !sandbox.git_knows_rebase_update_refs() {
        eprintln!("skipped: this git moves no other branch in a rebase");
        return;
    }
    let work = feature_behind_origin(&sandbox, &["One", "Two"]);
    work.git(&["config", "rebase.updateRefs", "true"]);
    work.git(&["branch", "stacked", "feature~1"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("post-rewrite", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        check_out_rebasing(&gikli, &project, &root)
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

/// A rebase runs `post-commit` after each commit it picks, with the commits after it still to pick.
#[test]
fn a_checkout_that_rebases_cancelled_in_post_commit_between_two_commits_stays_cancelled() {
    let sandbox = Sandbox::new();
    let work = feature_behind_origin(&sandbox, &["One", "Two"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = held_after(&sandbox, "post-commit", "One");

    let result = cancelled_while_held(&gikli, &hook, || {
        check_out_rebasing(&gikli, &project, &root)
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

/// Pulls `source` into `root`, a Repository of `project`, rebasing.
fn pull_rebasing(
    gikli: &Gikli,
    project: &Project,
    root: &Repository,
    source: &PullSource,
) -> Result<Option<OperationInProgress>, Failure> {
    let rebase = PullOptions {
        rebase: true,
        ..PullOptions::default()
    };
    gikli.pull(&project.folder, root, source, rebase)
}

/// Checks that `main` of `work`, opened as `project` and `root`, is rebased and the rebase done:
/// HEAD is on `main`, which has `subject` replayed on top of `base`, with nothing left uncommitted
/// and no rebase in progress, and no notification tells of a hook or of a stopped rebase.
fn assert_main_rebased(
    gikli: &Gikli,
    work: &TestRepository,
    project: &Project,
    root: &Repository,
    subject: &str,
    base: &str,
) {
    assert_eq!(kind_in_progress(gikli, project, root), None);
    assert_eq!(work.head_by_git(), "main");
    assert_eq!(work.subjects()[0], subject);
    assert_eq!(work.commit_of("main~1"), base);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_eq!(told_of_hooks(gikli, project), Vec::new());
    assert!(!told_of_stopped_rebase(gikli, project));
}

/// `git pull` runs the rebase in a git of its own, whose hooks git's trace does not show: HEAD back
/// on the rebased branch tells the rebase is complete, and the pull done, which remembers a source
/// other than the default as one that succeeded does. Nothing tells of the hook.
#[test]
fn a_pull_that_rebases_cancelled_while_its_post_rewrite_runs_ends_as_a_done_pull() {
    let sandbox = Sandbox::new();
    let (work, _, theirs) = diverged_from_origin(&sandbox);
    work.git(&[
        "push",
        "--quiet",
        "origin",
        "origin/main:refs/heads/feature",
    ]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("post-rewrite", ":");
    let feature = PullSource {
        remote: "origin".to_owned(),
        branch: "feature".to_owned(),
    };

    let result = cancelled_while_held(&gikli, &hook, || {
        pull_rebasing(&gikli, &project, &root, &feature)
    });

    assert_eq!(result, Ok(None), "no rebase is left in progress");
    assert_main_rebased(&gikli, &work, &project, &root, "Ours", &theirs);
    let plan = gikli.pull_plan(&root).expect("plan the pull");
    assert_eq!(plan.source_branch.as_deref(), Some("feature"));
}

/// `git pull --rebase` only fast-forwards a branch with no commits of its own, by a merge, which
/// runs `post-merge` once HEAD moved: the pull is done then, as one that merges.
#[test]
fn a_pull_that_rebases_cancelled_while_the_post_merge_of_its_fast_forward_runs_ends_as_a_done_pull()
{
    let sandbox = Sandbox::new();
    let (work, _, theirs) = diverged_from_origin(&sandbox);
    work.git(&["reset", "--quiet", "--hard", "HEAD~1"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("post-merge", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        pull_rebasing(&gikli, &project, &root, &origin_main())
    });

    assert_eq!(result, Ok(None));
    assert_eq!(kind_in_progress(&gikli, &project, &root), None);
    assert_eq!(work.head_by_git(), "main");
    assert_eq!(work.commit_of("main"), theirs);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_eq!(told_of_hooks(&gikli, &project), Vec::new());
}

/// With `rebase.autoStash`, git puts the local changes aside for the rebase, and brings them back
/// only after `post-rewrite`: a cancel there leaves them waiting, so it stays a cancel.
#[test]
fn a_pull_that_rebases_cancelled_in_post_rewrite_with_local_changes_put_aside_stays_cancelled() {
    let sandbox = Sandbox::new();
    let (work, _, _) = diverged_from_origin(&sandbox);
    work.git(&["config", "rebase.autoStash", "true"]);
    work.write("ours.txt", "changed\n");
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("post-rewrite", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        pull_rebasing(&gikli, &project, &root, &origin_main())
    });

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(
        kind_in_progress(&gikli, &project, &root),
        Some(OperationKind::Rebase)
    );
    let autostash = work.git(&[
        "rev-parse",
        "--path-format=absolute",
        "--git-path",
        "rebase-merge/autostash",
    ]);
    let put_aside = std::fs::read_to_string(autostash.trim())
        .expect("git keeps the local changes it put aside");
    assert_eq!(
        work.git(&["show", &format!("{}:ours.txt", put_aside.trim())]),
        "changed\n",
        "the local change is not lost"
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

/// Takes `action` on the rebase in progress in `root`, a Repository of `project`, and cancels it
/// while `post-rewrite` runs, which git runs in a git of its own once it moved the branch onto the
/// commits it made and put HEAD back on it. Returns what the action returned.
fn rebase_action_cancelled_in_post_rewrite(
    sandbox: &Sandbox,
    gikli: &Gikli,
    project: &Project,
    root: &Repository,
    action: OperationAction,
) -> Result<Option<OperationInProgress>, Failure> {
    let hook = sandbox.held_hook("post-rewrite", ":");
    cancelled_while_held(gikli, &hook, || {
        gikli.take_operation_action(&project.folder, root, action)
    })
}

/// Continuing commits the commit the rebase stopped on in a git of its own, whose hooks git's trace
/// does not show: HEAD back on the rebased branch tells the rebase is complete. Nothing tells of the
/// hook.
#[test]
fn continuing_a_rebase_cancelled_while_its_post_rewrite_runs_ends_as_a_done_rebase() {
    let sandbox = Sandbox::new();
    let work = diverged(&sandbox);
    let theirs = work.commit_of("other");
    assert!(!work.git_succeeds(&["rebase", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);

    let result = rebase_action_cancelled_in_post_rewrite(
        &sandbox,
        &gikli,
        &project,
        &root,
        OperationAction::Continue,
    );

    assert_eq!(result, Ok(None), "no rebase is left in progress");
    assert_main_rebased(&gikli, &work, &project, &root, "Ours", &theirs);
    assert_eq!(work.git(&["show", "main:file.txt"]), "both\n");
}

/// A repository `work` as [`diverged`], where `main` added `mine.txt` with the commit Mine before
/// Ours, so rebasing `main` onto `other` replays Mine, then stops on a conflict at Ours.
fn diverged_after_mine(sandbox: &Sandbox) -> TestRepository {
    let work = sandbox.repository("work");
    work.write("file.txt", "base\n");
    work.commit_all("Base");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("file.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["switch", "--quiet", "main"]);
    work.write("mine.txt", "mine\n");
    work.commit_all("Mine");
    work.write("file.txt", "ours\n");
    work.commit_all("Ours");
    work
}

/// git runs `post-rewrite` once a rebase is over only when it rewrote a commit: here Mine, which it
/// replayed before it stopped on Ours.
#[test]
fn skipping_in_a_rebase_cancelled_while_its_post_rewrite_runs_ends_as_a_done_rebase() {
    let sandbox = Sandbox::new();
    let work = diverged_after_mine(&sandbox);
    let theirs = work.commit_of("other");
    assert!(!work.git_succeeds(&["rebase", "other"]));
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);

    let result = rebase_action_cancelled_in_post_rewrite(
        &sandbox,
        &gikli,
        &project,
        &root,
        OperationAction::Skip,
    );

    assert_eq!(result, Ok(None), "no rebase is left in progress");
    assert_main_rebased(&gikli, &work, &project, &root, "Mine", &theirs);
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

/// A repository `work` whose `main` holds Base, and whose branch `other` went on with the commits
/// One, Two and Three, which each add a file of their own.
fn three_on_other(sandbox: &Sandbox) -> TestRepository {
    let work = sandbox.repository("work");
    work.write("notes.txt", "notes\n");
    work.commit_all("Base");
    work.git(&["switch", "--quiet", "--create", "other"]);
    for name in ["One", "Two", "Three"] {
        work.write(
            &format!("{}.txt", name.to_lowercase()),
            &format!("{name}\n"),
        );
        work.commit_all(name);
    }
    work.git(&["switch", "--quiet", "main"]);
    work
}

/// A hook that holds the git that runs it once it made the commit with the subject `subject`.
fn held_after(sandbox: &Sandbox, hook: &str, subject: &str) -> HeldHook {
    sandbox.held_hook(
        hook,
        &format!("[ \"$(git log -1 --format=%s)\" = '{subject}' ]"),
    )
}

/// Checks with plain git that `work` holds no cherry-pick: no commit named `CHERRY_PICK_HEAD`, and
/// no sequencer.
fn assert_no_cherry_pick_by_git(work: &TestRepository) {
    assert!(
        !work.git_succeeds(&["rev-parse", "--verify", "--quiet", "CHERRY_PICK_HEAD"]),
        "CHERRY_PICK_HEAD is forgotten"
    );
    let sequencer = work.git(&[
        "rev-parse",
        "--path-format=absolute",
        "--git-path",
        "sequencer",
    ]);
    assert!(
        !Path::new(sequencer.trim()).exists(),
        "the sequencer is gone"
    );
}

/// git's sequencer makes each commit of a cherry-pick in its own process and runs `post-commit`
/// before it forgets the commit it picked: a cancel there leaves only that to do.
#[test]
fn a_cherry_pick_of_one_commit_cancelled_while_post_commit_runs_ends_as_done() {
    let sandbox = Sandbox::new();
    let work = three_on_other(&sandbox);
    let two = work.commit_of("other~1");
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("post-commit", ":");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.cherry_pick(&project.folder, &root, &[two])
    });

    assert_eq!(result, Ok(None), "no cherry-pick is left in progress");
    assert_eq!(work.subjects(), vec!["Two", "Base"]);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_no_cherry_pick_by_git(&work);
    assert_eq!(
        told_of_hooks(&gikli, &project),
        vec![not_finished(&root, "post-commit")]
    );
}

/// One, Two and Three of [`three_on_other`], oldest first, as the log gives them.
fn one_two_and_three(work: &TestRepository) -> [String; 3] {
    [
        work.commit_of("other~2"),
        work.commit_of("other~1"),
        work.commit_of("other"),
    ]
}

#[test]
fn a_cherry_pick_of_three_commits_cancelled_while_the_post_commit_of_the_third_runs_ends_as_done() {
    let sandbox = Sandbox::new();
    let work = three_on_other(&sandbox);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = held_after(&sandbox, "post-commit", "Three");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.cherry_pick(&project.folder, &root, &one_two_and_three(&work))
    });

    assert_eq!(result, Ok(None), "no cherry-pick is left in progress");
    assert_eq!(work.subjects(), vec!["Three", "Two", "One", "Base"]);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_no_cherry_pick_by_git(&work);
    assert_eq!(
        told_of_hooks(&gikli, &project),
        vec![not_finished(&root, "post-commit")]
    );
}

/// Picks One, Two and Three of `work`, opened as `project` and `root`, and cancels it while the
/// `post-commit` of One runs, which leaves the cherry-pick in progress.
fn cancelled_after_one(
    sandbox: &Sandbox,
    gikli: &Gikli,
    work: &TestRepository,
    project: &Project,
    root: &Repository,
) {
    let hook = held_after(sandbox, "post-commit", "One");

    let result = cancelled_while_held(gikli, &hook, || {
        gikli.cherry_pick(&project.folder, root, &one_two_and_three(work))
    });

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(
        kind_in_progress(gikli, project, root),
        Some(OperationKind::CherryPick)
    );
    assert_eq!(work.subjects(), vec!["One", "Base"], "One is kept");
}

#[test]
fn a_cherry_pick_cancelled_while_the_post_commit_of_its_first_commit_runs_goes_on_on_continue() {
    let sandbox = Sandbox::new();
    let work = three_on_other(&sandbox);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    cancelled_after_one(&sandbox, &gikli, &work, &project, &root);

    let in_progress =
        gikli.take_operation_action(&project.folder, &root, OperationAction::Continue);

    assert_eq!(in_progress, Ok(None));
    assert_eq!(work.subjects(), vec!["Three", "Two", "One", "Base"]);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_no_cherry_pick_by_git(&work);
}

#[test]
fn a_cherry_pick_cancelled_while_the_post_commit_of_its_first_commit_runs_can_be_aborted() {
    let sandbox = Sandbox::new();
    let work = three_on_other(&sandbox);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    cancelled_after_one(&sandbox, &gikli, &work, &project, &root);

    let in_progress = gikli.take_operation_action(&project.folder, &root, OperationAction::Abort);

    assert_eq!(in_progress, Ok(None));
    assert_eq!(work.subjects(), vec!["Base"], "One is undone");
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_no_cherry_pick_by_git(&work);
}

#[test]
fn skipping_in_a_cherry_pick_cancelled_while_the_post_commit_of_its_first_commit_runs_goes_on() {
    let sandbox = Sandbox::new();
    let work = three_on_other(&sandbox);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    cancelled_after_one(&sandbox, &gikli, &work, &project, &root);

    let in_progress = gikli.take_operation_action(&project.folder, &root, OperationAction::Skip);

    assert_eq!(in_progress, Ok(None));
    assert_eq!(work.subjects(), vec!["Three", "Two", "One", "Base"]);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_no_cherry_pick_by_git(&work);
}

/// git runs `prepare-commit-msg` once it staged what it picked, before it makes the commit: here
/// that of Two, once it made One, so HEAD moved since the cherry-pick started.
#[test]
fn a_cherry_pick_cancelled_before_a_commit_after_the_first_is_made_stays_cancelled() {
    let sandbox = Sandbox::new();
    let work = three_on_other(&sandbox);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = sandbox.held_hook("prepare-commit-msg", "grep -q '^Two' \"$1\"");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.cherry_pick(&project.folder, &root, &one_two_and_three(&work))
    });

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(
        kind_in_progress(&gikli, &project, &root),
        Some(OperationKind::CherryPick)
    );
    assert_eq!(work.subjects(), vec!["One", "Base"], "Two is not made");
    assert_eq!(told_of_hooks(&gikli, &project), Vec::new());
    let in_progress =
        gikli.take_operation_action(&project.folder, &root, OperationAction::Continue);
    assert_eq!(
        in_progress,
        Ok(None),
        "continuing makes Two, then picks Three"
    );
    assert_eq!(work.subjects(), vec!["Three", "Two", "One", "Base"]);
}

/// Continuing commits the commit the cherry-pick stopped on in a git of its own, and git's
/// sequencer then picks the others as it does when it starts.
#[test]
fn continuing_a_cherry_pick_cancelled_while_the_post_commit_of_its_last_commit_runs_ends_as_done() {
    let sandbox = Sandbox::new();
    let work = three_on_other(&sandbox);
    work.write("one.txt", "ours\n");
    work.commit_all("Ours");
    let [one, two, three] = one_two_and_three(&work);
    assert!(!work.git_succeeds(&["cherry-pick", &one, &two, &three]));
    work.write("one.txt", "both\n");
    work.git(&["add", "one.txt"]);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let hook = held_after(&sandbox, "post-commit", "Three");

    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.take_operation_action(&project.folder, &root, OperationAction::Continue)
    });

    assert_eq!(result, Ok(None), "no cherry-pick is left in progress");
    assert_eq!(work.subjects(), vec!["Three", "Two", "One", "Ours", "Base"]);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_no_cherry_pick_by_git(&work);
}

/// A clone whose `main` holds Base, then the commits named `shared`, which each add a file of their
/// own, all pushed to `main` of its remote, and whose branch `release`, the current one, starts at
/// Base. `feature` holds Feature on top of them.
fn release_of_a_clone(sandbox: &Sandbox, shared: &[&str]) -> TestRepository {
    let remote = sandbox.bare_remote("remote.git");
    let work = sandbox.clone_of(&remote, "work");
    work.git(&["switch", "--quiet", "--create", "main"]);
    work.write("notes.txt", "notes\n");
    work.commit_all("Base");
    for name in shared {
        work.write(&format!("{}.txt", name.to_lowercase()), "shared\n");
        work.commit_all(name);
    }
    work.git(&["push", "--quiet", "origin", "main"]);
    work.git(&["switch", "--quiet", "--create", "feature"]);
    work.write("feature.txt", "feature\n");
    work.commit_all("Feature");
    let base = format!("main~{}", shared.len());
    work.git(&["switch", "--quiet", "--create", "release", &base]);
    work
}

/// Picks the commits `shared` of [`release_of_a_clone`], from a protected branch, in a run of their
/// own, with where they came from, and Feature in the run after it, and cancels it while the
/// `post-commit` of the last of `shared` runs. Then takes `action` on it, and returns what that
/// returned, with the repository.
fn acted_on_after_cancel_at_the_end_of_the_first_run(
    sandbox: &Sandbox,
    shared: &[&str],
    action: OperationAction,
) -> (Result<Option<OperationInProgress>, Failure>, TestRepository) {
    let work = release_of_a_clone(sandbox, shared);
    let gikli = sandbox.gikli();
    let (project, root) = opened_project(&gikli, &work);
    let mut selected: Vec<_> = (0..shared.len())
        .rev()
        .map(|back| work.commit_of(&format!("main~{back}")))
        .collect();
    selected.push(work.commit_of("feature"));
    let last = shared.last().expect("a commit to share");
    let hook = held_after(sandbox, "post-commit", last);
    let result = cancelled_while_held(&gikli, &hook, || {
        gikli.cherry_pick(&project.folder, &root, &selected)
    });
    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    assert_eq!(
        kind_in_progress(&gikli, &project, &root),
        Some(OperationKind::CherryPick)
    );

    let in_progress = gikli.take_operation_action(&project.folder, &root, action);
    (in_progress, work)
}

/// git picks a run of one commit alone, with no sequencer, so forgetting that commit would end the
/// cherry-pick before the run after it.
#[test]
fn a_cherry_pick_cancelled_in_post_commit_at_the_end_of_a_run_with_one_after_it_goes_on_on_continue()
 {
    let sandbox = Sandbox::new();
    let (in_progress, work) = acted_on_after_cancel_at_the_end_of_the_first_run(
        &sandbox,
        &["Fix"],
        OperationAction::Continue,
    );

    assert_eq!(in_progress, Ok(None));
    assert_eq!(work.subjects(), vec!["Feature", "Fix", "Base"]);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_no_cherry_pick_by_git(&work);
}

#[test]
fn a_cherry_pick_cancelled_in_post_commit_at_the_end_of_a_run_of_several_with_one_after_it_goes_on()
{
    let sandbox = Sandbox::new();
    let (in_progress, work) = acted_on_after_cancel_at_the_end_of_the_first_run(
        &sandbox,
        &["Fix", "More"],
        OperationAction::Continue,
    );

    assert_eq!(in_progress, Ok(None));
    assert_eq!(work.subjects(), vec!["Feature", "More", "Fix", "Base"]);
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_no_cherry_pick_by_git(&work);
}

/// Aborting brings HEAD back to where git started the run, before the commit it made alone.
#[test]
fn a_cherry_pick_cancelled_in_post_commit_at_the_end_of_a_run_of_one_with_one_after_it_can_be_aborted()
 {
    let sandbox = Sandbox::new();
    let (in_progress, work) = acted_on_after_cancel_at_the_end_of_the_first_run(
        &sandbox,
        &["Fix"],
        OperationAction::Abort,
    );

    assert_eq!(in_progress, Ok(None));
    assert_eq!(
        work.subjects(),
        vec!["Base"],
        "Fix is undone, Feature not picked"
    );
    assert_eq!(work.status_by_git(), Vec::<String>::new());
    assert_no_cherry_pick_by_git(&work);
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
