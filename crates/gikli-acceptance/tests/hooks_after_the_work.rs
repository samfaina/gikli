//! A long operation whose git work is done when a hook that git runs after that work is cancelled,
//! or fails in a way git passes on, ends as done: it returns what it returns on success, and a
//! notification about the Project tells of the hook. A cancel that comes before the work is done,
//! or in the middle of an operation of several steps, is a cancel as before.

use std::sync::mpsc::Receiver;

use gikli_acceptance::{Sandbox, opened_project, wait_for_hook, wait_until};
use gikli_core::{
    CurrentBranch, Event, Failure, Gikli, LocalCommits, NotificationKind, OperationKind, Project,
    RefKind, RefLabel, Repository,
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

    let (result, ()) = hook.while_held(
        || gikli.check_out_branch(&project.folder, &root, "other"),
        || gikli.cancel_operation(gikli.running_operations()[0].id),
    );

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

    let (result, ()) = hook.while_held(
        || {
            let rebase = Some(LocalCommits::Rebase);
            gikli.check_out_remote_branch(&project.folder, &root, "origin/feature", rebase)
        },
        || gikli.cancel_operation(gikli.running_operations()[0].id),
    );

    assert!(
        matches!(result, Err(Failure::OperationCancelled { .. })),
        "{result:?}"
    );
    let left = gikli
        .operation_in_progress(&project.folder, &root)
        .expect("read the operation in progress");
    assert_eq!(
        left.map(|operation| operation.kind),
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
