//! Notifications: long-lived messages that carry actions. They stay until the user acts on them,
//! dismisses them or restarts gikli, so the user can act on them later.

use std::fs;
use std::sync::mpsc::Receiver;

use gikli_acceptance::{Sandbox, TestRepository, opened};
use gikli_core::{
    Event, Failure, Gikli, Notification, NotificationAction, NotificationKind, Repository,
};

/// The notifications raised so far.
fn raised(events: &Receiver<Event>) -> Vec<Notification> {
    events
        .try_iter()
        .filter_map(|event| match event {
            Event::NotificationRaised(notification) => Some(notification),
            _ => None,
        })
        .collect()
}

/// A repository where rebasing `main` onto `other` stopped on a conflict in `file.txt`.
fn rebase_stopped(sandbox: &Sandbox) -> TestRepository {
    let work = sandbox.repository("work");
    work.write("file.txt", "base\n");
    work.commit_all("Base");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("file.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["switch", "--quiet", "main"]);
    work.write("file.txt", "ours\n");
    work.commit_all("Ours");
    assert!(!work.git_succeeds(&["rebase", "other"]));
    work
}

/// Opens `work`, where a rebase stopped, as a Project, and reads its operation in progress, which
/// raises the notification about the stopped rebase. Returns its Repository and the notification.
fn notified(gikli: &Gikli, work: &TestRepository) -> (Repository, Notification) {
    let root = opened(gikli, work);
    gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");
    let notification = gikli.notifications().remove(0);
    (root, notification)
}

/// Whether the rebase that stopped in `work` is still stopped.
fn still_rebasing(work: &TestRepository) -> bool {
    work.git_succeeds(&["rev-parse", "--verify", "--quiet", "REBASE_HEAD"])
}

#[test]
fn opening_a_project_raises_no_notification_about_repositories_found_or_no_longer_valid() {
    let sandbox = Sandbox::new();
    let app = sandbox.repository("app");
    let engine = sandbox.repository("app/libs/engine");
    sandbox.repository("app/docs");
    let first = sandbox.gikli();
    let project = first.open_project(app.root()).expect("open project");
    first
        .add_repository(
            &project.folder,
            &Repository {
                root: engine.toplevel_by_git(),
            },
        )
        .expect("add repository");
    fs::remove_dir_all(app.root().join("libs")).expect("delete repository folder");
    let gikli = sandbox.gikli();
    let events = gikli.subscribe();

    let project = gikli.open_project(app.root()).expect("reopen project");

    assert_eq!(project.unregistered_repositories.len(), 1);
    assert_eq!(project.invalid_repositories.len(), 1);
    assert!(gikli.notifications().is_empty());
    assert!(raised(&events).is_empty());
}

#[test]
fn a_notification_is_raised_about_its_project_with_the_actions_it_offers() {
    let sandbox = Sandbox::new();
    let work = rebase_stopped(&sandbox);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);
    let events = gikli.subscribe();

    gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress");

    let notifications = gikli.notifications();
    assert_eq!(notifications.len(), 1);
    let notification = &notifications[0];
    assert_eq!(notification.project, work.root());
    assert_eq!(
        notification.kind,
        NotificationKind::RebaseStopped {
            repository: root.clone()
        }
    );
    assert_eq!(
        notification.actions,
        vec![
            NotificationAction::ContinueRebase,
            NotificationAction::AbortRebase
        ]
    );
    assert_eq!(raised(&events), notifications);
}

#[test]
fn acting_on_a_notification_takes_the_action_and_removes_the_notification() {
    let sandbox = Sandbox::new();
    let work = rebase_stopped(&sandbox);
    let gikli = sandbox.gikli();
    let (_, notification) = notified(&gikli, &work);
    let events = gikli.subscribe();

    gikli
        .act_on_notification(notification.id, &NotificationAction::AbortRebase)
        .expect("abort the rebase");

    assert!(!still_rebasing(&work));
    assert!(gikli.notifications().is_empty());
    assert!(events.try_iter().any(|event| event
        == Event::NotificationRemoved {
            id: notification.id
        }));
}

#[test]
fn a_dismissed_notification_is_gone_and_can_no_longer_be_acted_on() {
    let sandbox = Sandbox::new();
    let work = rebase_stopped(&sandbox);
    let gikli = sandbox.gikli();
    let (_, notification) = notified(&gikli, &work);
    let events = gikli.subscribe();

    gikli.dismiss_notification(notification.id);

    assert!(gikli.notifications().is_empty());
    assert!(events.try_iter().any(|event| event
        == Event::NotificationRemoved {
            id: notification.id
        }));
    assert_eq!(
        gikli.act_on_notification(notification.id, &NotificationAction::AbortRebase),
        Err(Failure::NotificationGone {
            id: notification.id
        })
    );
    assert!(still_rebasing(&work), "dismissing decides nothing");
}

#[test]
fn a_notification_takes_only_the_actions_it_offers() {
    let sandbox = Sandbox::new();
    let work = rebase_stopped(&sandbox);
    let gikli = sandbox.gikli();
    let (_, notification) = notified(&gikli, &work);

    let result = gikli.act_on_notification(notification.id, &NotificationAction::RestoreBranches);

    assert_eq!(
        result,
        Err(Failure::NotificationActionNotOffered {
            id: notification.id
        })
    );
    assert_eq!(gikli.notifications(), vec![notification]);
    assert!(still_rebasing(&work));
}

#[test]
fn a_notification_that_still_holds_is_not_raised_twice() {
    let sandbox = Sandbox::new();
    let work = rebase_stopped(&sandbox);
    let gikli = sandbox.gikli();
    let (root, notification) = notified(&gikli, &work);
    let events = gikli.subscribe();

    gikli
        .operation_in_progress(work.root(), &root)
        .expect("read the operation in progress again");

    assert_eq!(gikli.notifications(), vec![notification]);
    assert!(raised(&events).is_empty());
}

#[test]
fn a_notification_that_no_longer_holds_is_withdrawn() {
    let sandbox = Sandbox::new();
    let work = rebase_stopped(&sandbox);
    let gikli = sandbox.gikli();
    let (root, notification) = notified(&gikli, &work);
    let events = gikli.subscribe();
    work.git(&["rebase", "--abort"]);

    gikli
        .operation_in_progress(work.root(), &root)
        .expect("read once the rebase is over");

    assert!(gikli.notifications().is_empty());
    assert!(events.try_iter().any(|event| event
        == Event::NotificationRemoved {
            id: notification.id
        }));
}

#[test]
fn a_dismissed_notification_stays_dismissed_while_it_holds() {
    let sandbox = Sandbox::new();
    let work = rebase_stopped(&sandbox);
    let gikli = sandbox.gikli();
    let (root, notification) = notified(&gikli, &work);
    gikli.dismiss_notification(notification.id);
    let events = gikli.subscribe();

    gikli
        .operation_in_progress(work.root(), &root)
        .expect("read while the rebase is still stopped");

    assert!(gikli.notifications().is_empty());
    assert!(raised(&events).is_empty());
}
