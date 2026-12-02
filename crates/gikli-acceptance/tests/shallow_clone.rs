//! A shallow clone: the log shows where its history is cut, and gikli fetches the rest.

use std::fs;
use std::path::PathBuf;
use std::thread;

use gikli_acceptance::{Sandbox, TestRepository, file_url, minute_as_seconds, opened, speaking};
use gikli_core::{
    Event, ExplainedMessage, Explanation, Failure, FailureAction, LogRow, LongOperation, NextStep,
    RefKind,
};

/// A bare remote whose `main` holds the commits First, Second and Third, one a minute, and whose
/// `side` branches off Second with On side.
fn remote_with_history(sandbox: &Sandbox) -> TestRepository {
    let remote = sandbox.bare_remote("remote.git");
    let work = sandbox.repository("work");
    work.commit_at(1, "First");
    work.commit_at(2, "Second");
    work.git(&["switch", "--quiet", "--create", "side"]);
    work.commit_at(4, "On side");
    work.git(&["switch", "--quiet", "main"]);
    work.commit_at(3, "Third");
    work.add_remote("origin", &remote);
    work.git(&["push", "--quiet", "origin", "main", "side"]);
    remote
}

/// A clone of `remote` with plain git, cut `depth` commits down, with the extra options `options`.
fn shallow_clone(
    sandbox: &Sandbox,
    remote: &TestRepository,
    depth: &str,
    options: &[&str],
) -> TestRepository {
    let target = sandbox.root().join("shallow");
    let target = target.to_string_lossy().into_owned();
    // A local path clones every object whatever the depth; a file URL is cut as a network one.
    let url = file_url(remote.root());
    let mut args = vec!["clone", "--quiet", "--depth", depth];
    args.extend(options);
    args.extend(["--", &url, &target]);
    sandbox.existing_repository(sandbox.root()).git(&args);
    sandbox.existing_repository(std::path::Path::new(&target))
}

/// The subjects of `rows` whose history is cut, in order.
fn cut(rows: &[LogRow]) -> Vec<&str> {
    rows.iter()
        .filter(|row| row.history_cut)
        .map(|row| row.subject.as_str())
        .collect()
}

#[test]
fn the_log_marks_the_commits_where_a_shallow_history_is_cut() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "2", &["--no-single-branch"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    let page = gikli.read_log(&root, None, 50).expect("read the log");

    let subjects: Vec<&str> = page.rows.iter().map(|row| row.subject.as_str()).collect();
    assert_eq!(subjects, ["On side", "Third", "Second"]);
    assert_eq!(cut(&page.rows), ["Second"]);
    assert_eq!(
        clone.git(&["rev-parse", "--is-shallow-repository"]),
        "true\n",
        "git agrees the history is cut"
    );
    assert_eq!(page.rows[2].committed_at, minute_as_seconds(2));
}

#[test]
fn the_first_commit_of_a_whole_history_is_not_marked_as_cut() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = sandbox.clone_of(&remote, "whole");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    let page = gikli.read_log(&root, None, 50).expect("read the log");

    assert_eq!(page.rows.last().expect("a commit").subject, "First");
    assert!(page.rows.last().expect("a commit").parents.is_empty());
    assert_eq!(cut(&page.rows), Vec::<&str>::new());
}

#[test]
fn every_page_of_a_shallow_log_says_the_history_is_cut_so_gikli_offers_the_rest() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "2", &["--no-single-branch"]);
    let whole = sandbox.clone_of(&remote, "whole");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    let first = gikli.read_log(&root, None, 1).expect("read the log");
    let next = first.next.as_ref().expect("a page after the first");
    let second = gikli.read_log(&root, Some(next), 1).expect("read on");

    assert_eq!(cut(&first.rows), Vec::<&str>::new());
    assert!(first.history_cut);
    assert!(second.history_cut);
    let whole_page = gikli
        .read_log(&opened(&gikli, &whole), None, 50)
        .expect("read the whole log");
    assert!(!whole_page.history_cut);
}

/// The remote branches the log labels its commits with, by name.
fn remote_branches(rows: &[LogRow]) -> Vec<&str> {
    let mut names: Vec<&str> = rows
        .iter()
        .flat_map(|row| &row.labels)
        .filter(|label| label.kind == RefKind::Remote)
        .map(|label| label.name.as_str())
        .collect();
    names.sort_unstable();
    names
}

#[test]
fn fetching_the_rest_of_a_single_branch_shallow_clone_brings_the_whole_history_of_every_remote_branch()
 {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);
    let before = gikli.read_log(&root, None, 50).expect("read the log");
    assert_eq!(remote_branches(&before.rows), ["origin/main"]);

    gikli
        .fetch_rest_of_history(&root)
        .expect("fetch the rest of the history");

    let after = gikli.read_log(&root, None, 50).expect("read the log again");
    let subjects: Vec<&str> = after.rows.iter().map(|row| row.subject.as_str()).collect();
    assert_eq!(subjects, ["On side", "Third", "Second", "First"]);
    assert_eq!(cut(&after.rows), Vec::<&str>::new());
    assert!(!after.history_cut);
    assert_eq!(remote_branches(&after.rows), ["origin/main", "origin/side"]);
    assert_eq!(
        clone.git(&["rev-parse", "--is-shallow-repository"]),
        "false\n",
        "git agrees the history is whole"
    );
}

#[test]
fn fetching_the_rest_runs_as_a_long_operation_from_the_remote_it_names() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);
    let events = gikli.subscribe();

    gikli
        .fetch_rest_of_history(&root)
        .expect("fetch the rest of the history");

    let received: Vec<Event> = events.try_iter().collect();
    let (id, operation) = received
        .iter()
        .find_map(|event| match event {
            Event::OperationStarted { id, operation, .. } => Some((*id, operation.clone())),
            _ => None,
        })
        .expect("the fetch announces it started");
    assert_eq!(
        operation,
        LongOperation::FetchRestOfHistory {
            repository: root.clone(),
            remote: "origin".to_owned(),
        }
    );
    assert!(received.contains(&Event::OperationFinished { id }));
}

#[test]
fn the_rest_comes_from_the_remote_the_current_branch_fetches_from_before_origin() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    clone.git(&["remote", "rename", "origin", "upstream"]);
    let elsewhere = sandbox.bare_remote("elsewhere.git");
    clone.add_remote("origin", &elsewhere);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    gikli
        .fetch_rest_of_history(&root)
        .expect("fetch the rest of the history");

    let after = gikli.read_log(&root, None, 50).expect("read the log");
    assert!(!after.history_cut);
    assert_eq!(
        remote_branches(&after.rows),
        ["upstream/main", "upstream/side"]
    );
}

#[test]
fn a_shallow_clone_without_a_remote_has_nowhere_to_fetch_the_rest_from() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    clone.git(&["remote", "remove", "origin"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    let fetched = gikli.fetch_rest_of_history(&root);

    assert_eq!(
        fetched,
        Err(Failure::NoRemoteToFetchFrom {
            folder: root.root.clone()
        })
    );
    assert!(gikli.read_log(&root, None, 50).expect("read").history_cut);
}

#[test]
fn when_the_fetch_fails_the_history_stays_cut() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let server = sandbox.http_remote_answering(&remote, "500 Internal Server Error");
    clone.git(&["remote", "set-url", "origin", &server.url()]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    let fetched = gikli.fetch_rest_of_history(&root);

    assert_eq!(
        fetched,
        Err(Failure::HistoryNotFetched {
            folder: root.root.clone(),
            remote: "origin".to_owned(),
        })
    );
    assert!(gikli.read_log(&root, None, 50).expect("read").history_cut);
}

#[test]
fn when_the_remote_holds_no_repository_any_more_the_history_stays_cut() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let url = clone
        .git(&["remote", "get-url", "origin"])
        .trim_end()
        .to_owned();
    std::fs::remove_dir_all(remote.root()).expect("remove the remote");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    let fetched = gikli.fetch_rest_of_history(&root);

    assert_eq!(
        fetched,
        Err(Failure::Explained {
            explanation: Explanation {
                message: ExplainedMessage::RemoteWithoutRepository {
                    remote: Some("origin".to_owned()),
                    url,
                },
                next_step: NextStep::CheckRemoteUrl,
                actions: vec![],
            }
        })
    );
    assert!(gikli.read_log(&root, None, 50).expect("read").history_cut);
}

#[test]
fn a_cancelled_fetch_of_the_rest_leaves_the_history_cut_with_every_branch_tracked_and_fetching_again_brings_it()
 {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let held = sandbox.hold_transfers();
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    let fetched = held.cancel_once_held(&gikli, || gikli.fetch_rest_of_history(&root));

    assert_eq!(
        fetched,
        Err(Failure::OperationCancelled { left_behind: None })
    );
    assert_eq!(sandbox.processes_still_running(), Vec::<String>::new());
    let cancelled = gikli.read_log(&root, None, 50).expect("read the log");
    assert!(cancelled.history_cut);
    assert_eq!(remote_branches(&cancelled.rows), ["origin/main"]);
    assert_eq!(
        clone.git(&["rev-parse", "--is-shallow-repository"]),
        "true\n",
        "git agrees the history is still cut"
    );
    assert_eq!(
        clone.git(&["config", "--get-all", "remote.origin.fetch"]),
        "+refs/heads/*:refs/remotes/origin/*\n",
        "the remote tracks every branch already"
    );
    assert!(
        gikli
            .operation_log()
            .iter()
            .any(|entry| entry.cancelled && entry.args.contains(&"--unshallow".to_owned()))
    );

    held.let_through();
    gikli
        .fetch_rest_of_history(&root)
        .expect("fetch the rest of the history again");

    let after = gikli.read_log(&root, None, 50).expect("read the log again");
    assert!(!after.history_cut);
    assert_eq!(after.rows.last().expect("a commit").subject, "First");
    assert_eq!(remote_branches(&after.rows), ["origin/main", "origin/side"]);
}

#[test]
fn a_page_read_before_the_rest_was_fetched_finds_the_history_changed() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "2", &["--no-single-branch"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);
    let first = gikli.read_log(&root, None, 1).expect("read the log");

    gikli
        .fetch_rest_of_history(&root)
        .expect("fetch the rest of the history");

    let next = first.next.as_ref().expect("a page after the first");
    assert_eq!(
        gikli.read_log(&root, Some(next), 1),
        Err(Failure::LogChanged)
    );
}

#[test]
fn after_the_rest_is_fetched_a_later_fetch_keeps_every_remote_branch_up_to_date() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);
    gikli
        .fetch_rest_of_history(&root)
        .expect("fetch the rest of the history");

    let work = sandbox.existing_repository(&sandbox.root().join("work"));
    work.git(&["switch", "--quiet", "side"]);
    work.commit_at(5, "Later on side");
    work.git(&["push", "--quiet", "origin", "side"]);
    clone.git(&["fetch", "--quiet"]);

    assert_eq!(
        clone.git(&["log", "-1", "--format=%s", "origin/side"]),
        "Later on side\n"
    );
}

#[test]
fn a_remote_that_already_fetches_every_branch_elsewhere_keeps_its_own_remote_branches() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &["--no-single-branch"]);
    clone.git(&[
        "config",
        "remote.origin.fetch",
        "+refs/heads/*:refs/remotes/mirror/*",
    ]);
    clone.git(&["update-ref", "-d", "refs/remotes/origin/main"]);
    clone.git(&["update-ref", "-d", "refs/remotes/origin/side"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    gikli
        .fetch_rest_of_history(&root)
        .expect("fetch the rest of the history");

    let after = gikli.read_log(&root, None, 50).expect("read the log");
    assert!(!after.history_cut);
    assert_eq!(remote_branches(&after.rows), ["mirror/main", "mirror/side"]);
    assert_eq!(
        clone.git(&["config", "--get-all", "remote.origin.fetch"]),
        "+refs/heads/*:refs/remotes/mirror/*\n"
    );
}

#[test]
fn a_linked_worktree_of_a_shallow_clone_shows_the_cut_and_fetches_the_rest() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "2", &["--no-single-branch"]);
    let worktree = clone.linked_worktree("feature");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &worktree);

    let before = gikli.read_log(&root, None, 50).expect("read the log");
    gikli
        .fetch_rest_of_history(&root)
        .expect("fetch the rest of the history");
    let after = gikli.read_log(&root, None, 50).expect("read the log again");

    assert_eq!(cut(&before.rows), ["Second"]);
    assert!(before.history_cut);
    assert!(!after.history_cut);
    assert_eq!(after.rows.last().expect("a commit").subject, "First");
}

#[test]
fn on_a_detached_head_the_rest_comes_from_origin() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    clone.git(&["switch", "--quiet", "--detach"]);
    let elsewhere = sandbox.bare_remote("elsewhere.git");
    clone.add_remote("another", &elsewhere);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);
    let events = gikli.subscribe();

    gikli
        .fetch_rest_of_history(&root)
        .expect("fetch the rest of the history");

    let started = events.try_iter().find_map(|event| match event {
        Event::OperationStarted { operation, .. } => Some(operation),
        _ => None,
    });
    assert_eq!(
        started,
        Some(LongOperation::FetchRestOfHistory {
            repository: root.clone(),
            remote: "origin".to_owned(),
        })
    );
    assert!(!gikli.read_log(&root, None, 50).expect("read").history_cut);
}

/// Leaves the lock of the `shallow` file of `clone` behind, as a git killed while it changed where
/// the history is cut does. Returns the lock, as plain git's own path to it.
fn leave_a_shallow_lock(clone: &TestRepository) -> PathBuf {
    let path = clone.git(&[
        "rev-parse",
        "--path-format=absolute",
        "--git-path",
        "shallow.lock",
    ]);
    let path = PathBuf::from(path.trim_end());
    fs::write(&path, "").expect("leave a lock behind");
    dunce::canonicalize(path).expect("the lock is there")
}

#[test]
fn a_stale_shallow_lock_is_explained_and_removed_only_when_the_user_takes_the_offer() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let lock = leave_a_shallow_lock(&clone);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    let fetched = gikli.fetch_rest_of_history(&root);

    let remove = FailureAction::RemoveShallowLock {
        repository: root.clone(),
    };
    assert_eq!(
        fetched,
        Err(Failure::Explained {
            explanation: Explanation {
                message: ExplainedMessage::ShallowLocked { lock: lock.clone() },
                next_step: NextStep::RemoveShallowLock,
                actions: vec![remove.clone()],
            }
        })
    );
    assert!(
        lock.exists(),
        "a lock that was there before the fetch stays"
    );
    assert!(gikli.read_log(&root, None, 50).expect("read").history_cut);

    gikli
        .take_failure_action(&remove)
        .expect("remove the stale lock");

    assert!(!lock.exists());
    gikli
        .fetch_rest_of_history(&root)
        .expect("fetch the rest once the lock is gone");
    let after = gikli.read_log(&root, None, 50).expect("read the log again");
    assert!(!after.history_cut);
    assert_eq!(after.rows.last().expect("a commit").subject, "First");
}

#[test]
fn removing_the_shallow_lock_is_not_offered_while_another_git_operation_runs_in_the_repository() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let lock = leave_a_shallow_lock(&clone);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);
    let operation = clone.running_git();

    let while_running = gikli.fetch_rest_of_history(&root);
    let forced = gikli.take_failure_action(&FailureAction::RemoveShallowLock {
        repository: root.clone(),
    });

    let locked = Err(Failure::Explained {
        explanation: Explanation {
            message: ExplainedMessage::ShallowLocked { lock: lock.clone() },
            next_step: NextStep::WaitForOtherGitOperation,
            actions: vec![],
        },
    });
    assert_eq!(while_running, locked);
    assert_eq!(forced, locked, "gikli checks again when the user acts");
    assert!(lock.exists(), "the running operation may own the lock");

    drop(operation);

    let Err(Failure::Explained { explanation }) = gikli.fetch_rest_of_history(&root) else {
        panic!("the history is still locked");
    };
    assert_eq!(explanation.next_step, NextStep::RemoveShallowLock);
}

/// Every worktree of a Repository shares where its history is cut, so a git in any of them may
/// hold the lock.
#[test]
fn removing_the_shallow_lock_is_not_offered_while_a_git_runs_in_another_worktree() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let worktree = clone.linked_worktree("feature");
    let lock = leave_a_shallow_lock(&worktree);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &worktree);
    let operation = clone.running_git();

    let while_running = gikli.fetch_rest_of_history(&root);
    let forced = gikli.take_failure_action(&FailureAction::RemoveShallowLock {
        repository: root.clone(),
    });

    let locked = Err(Failure::Explained {
        explanation: Explanation {
            message: ExplainedMessage::ShallowLocked { lock: lock.clone() },
            next_step: NextStep::WaitForOtherGitOperation,
            actions: vec![],
        },
    });
    assert_eq!(while_running, locked);
    assert_eq!(forced, locked);
    assert!(lock.exists());

    drop(operation);

    let Err(Failure::Explained { explanation }) = gikli.fetch_rest_of_history(&root) else {
        panic!("the history is still locked");
    };
    gikli
        .take_failure_action(&explanation.actions[0])
        .expect("remove the stale lock");
    assert!(!lock.exists());
    gikli
        .fetch_rest_of_history(&root)
        .expect("fetch the rest once the lock is gone");
}

#[test]
fn removing_a_shallow_lock_that_is_already_gone_succeeds() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    let removed = gikli.take_failure_action(&FailureAction::RemoveShallowLock { repository: root });

    assert_eq!(removed, Ok(()));
}

/// git names the file in the failure only when it is there: a name like it elsewhere in what git
/// says is no lock.
#[test]
fn a_failure_that_only_names_a_shallow_lock_is_classified_as_any_other() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let nowhere = file_url(&sandbox.root().join("shallow.lock"));
    clone.git(&["remote", "set-url", "origin", &nowhere]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);

    let fetched = gikli.fetch_rest_of_history(&root);

    let url = clone
        .git(&["remote", "get-url", "origin"])
        .trim_end()
        .to_owned();
    assert_eq!(
        fetched,
        Err(Failure::Explained {
            explanation: Explanation {
                message: ExplainedMessage::RemoteWithoutRepository {
                    remote: Some("origin".to_owned()),
                    url,
                },
                next_step: NextStep::CheckRemoteUrl,
                actions: vec![],
            }
        })
    );
    let refused = gikli
        .operation_log()
        .into_iter()
        .find(|entry| entry.args.contains(&"--unshallow".to_owned()))
        .expect("the fetch is logged");
    assert!(refused.stderr.contains("shallow.lock"), "{refused:?}");
}

/// The UI reads the Repository again as soon as a long operation finishes, so gikli explains the
/// failure of the fetch before it says the fetch finished: the gits of those reads would otherwise
/// make a stale lock look held.
#[test]
fn what_runs_in_the_repository_once_the_fetch_finished_does_not_hold_back_the_offer() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    leave_a_shallow_lock(&clone);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &clone);
    let events = gikli.subscribe();
    let ui = sandbox.existing_repository(clone.root());
    let reader = thread::spawn(move || {
        events
            .iter()
            .find(|event| matches!(event, Event::OperationFinished { .. }))
            // A read the UI starts, held open until the fetch has been explained.
            .map(|_| ui.running_git())
    });

    let fetched = gikli.fetch_rest_of_history(&root);

    drop(reader.join().expect("the reader ends"));
    let Err(Failure::Explained { explanation }) = fetched else {
        panic!("got {fetched:?}");
    };
    assert_eq!(explanation.next_step, NextStep::RemoveShallowLock);
}

/// What gikli says does not depend on the language git speaks. git translates its messages only
/// where its translations are installed, as on Linux with the latest git in CI.
#[test]
fn a_stale_shallow_lock_is_explained_the_same_when_git_speaks_another_language() {
    let sandbox = Sandbox::new();
    let remote = remote_with_history(&sandbox);
    let clone = shallow_clone(&sandbox, &remote, "1", &[]);
    let lock = leave_a_shallow_lock(&clone);
    let gikli = sandbox.gikli_in(speaking(sandbox.host_environment(), "de"));
    let root = opened(&gikli, &clone);

    let fetched = gikli.fetch_rest_of_history(&root);

    let Err(Failure::Explained { explanation }) = fetched else {
        panic!("got {fetched:?}");
    };
    assert_eq!(
        explanation.message,
        ExplainedMessage::ShallowLocked { lock }
    );
    assert_eq!(explanation.next_step, NextStep::RemoveShallowLock);
}
