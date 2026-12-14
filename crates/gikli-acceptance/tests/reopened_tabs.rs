//! gikli keeps a record of the open Project tabs, their Projects in tab order and the one in front,
//! and a start with no folder given opens them again. The record follows the tabs as they open,
//! close and come to the front; closing the window, which closes every tab, leaves it as it was.
//!
//! No plain-git counterpart: which Projects are open in tabs is gikli's own state, which git knows
//! nothing about.

use std::fs;
use std::path::{Path, PathBuf};

use gikli_acceptance::Sandbox;
use gikli_core::{Gikli, OpenTab, ProjectTab, StartupTabs};

/// Opens each of `names`, a Repository of the sandbox, in a tab of its own, in that order. Returns
/// the tabs, each with its Project's folder.
fn open_tabs(sandbox: &Sandbox, gikli: &Gikli, names: &[&str]) -> Vec<OpenTab> {
    names
        .iter()
        .map(|name| {
            let repository = sandbox.repository(name);
            let folder = gikli
                .open_project(repository.root())
                .expect("open project")
                .folder;
            let ProjectTab::New { tab } = gikli.tab_for_project(&folder) else {
                panic!("expected a new tab for {name}");
            };
            OpenTab { tab, folder }
        })
        .collect()
}

/// Closes the window: every tab closes, as the window closes each in turn.
fn close_window(gikli: &Gikli, tabs: &[OpenTab]) {
    gikli.window_closing();
    for open in tabs {
        gikli.tab_closed(open.tab);
    }
}

/// The folders a start with no folder given opens, in tab order, and the one in front.
fn reopened(sandbox: &Sandbox) -> (Vec<PathBuf>, Option<PathBuf>) {
    match sandbox.gikli().startup_tabs(None) {
        StartupTabs::Tabs { tabs, front } => {
            let front = front.map(|front| {
                tabs.iter()
                    .find(|open| open.tab == front)
                    .expect("the tab in front is one of the tabs")
                    .folder
                    .clone()
            });
            (tabs.into_iter().map(|open| open.folder).collect(), front)
        }
        StartupTabs::Folder { folder } => panic!("expected tabs, got the folder {folder:?}"),
    }
}

/// The tabs a start with no folder given opens with `gikli`.
fn startup_tabs(gikli: &Gikli) -> Vec<OpenTab> {
    match gikli.startup_tabs(None) {
        StartupTabs::Tabs { tabs, .. } => tabs,
        StartupTabs::Folder { folder } => panic!("expected tabs, got the folder {folder:?}"),
    }
}

/// The folders of the Projects of `tabs`, in their order.
fn folders(tabs: &[OpenTab]) -> Vec<PathBuf> {
    tabs.iter().map(|open| open.folder.clone()).collect()
}

/// Writes a record of tabs whose Projects' folders are spelled as `folders`, in that order, the
/// first in front.
fn record_tabs(sandbox: &Sandbox, folders: &[&Path]) {
    fs::create_dir_all(sandbox.config_folder()).expect("create the config folder");
    // The Debug form of a sandbox path quotes it and escapes its backslashes as JSON does.
    let quoted: Vec<String> = folders
        .iter()
        .map(|folder| format!("{:?}", folder.to_string_lossy()))
        .collect();
    let record = format!(
        "{{\"tabs\":[{}],\"front\":{}}}",
        quoted.join(","),
        quoted[0]
    );
    fs::write(sandbox.config_folder().join("open-tabs.json"), record).expect("write");
}

/// Another spelling of the folder of the Repository `name` of the sandbox: through a subfolder and
/// back out of it.
fn another_spelling(sandbox: &Sandbox, name: &str) -> PathBuf {
    let repository = sandbox.repository(name);
    fs::create_dir_all(repository.root().join("sub")).expect("create sub");
    repository.root().join("sub").join("..")
}

#[test]
fn the_tabs_open_when_the_window_closed_reopen_in_order_with_the_one_in_front() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let tabs = open_tabs(&sandbox, &gikli, &["a", "b", "c"]);
    gikli.tab_in_front(tabs[1].tab);

    close_window(&gikli, &tabs);

    assert_eq!(
        reopened(&sandbox),
        (folders(&tabs), Some(tabs[1].folder.clone()))
    );
}

#[test]
fn a_tab_closed_before_the_window_does_not_reopen() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let tabs = open_tabs(&sandbox, &gikli, &["a", "b", "c"]);
    gikli.tab_in_front(tabs[1].tab);

    gikli.tab_closed(tabs[1].tab);
    gikli.tab_in_front(tabs[2].tab);
    close_window(&gikli, &[tabs[0].clone(), tabs[2].clone()]);

    assert_eq!(
        reopened(&sandbox),
        (
            vec![tabs[0].folder.clone(), tabs[2].folder.clone()],
            Some(tabs[2].folder.clone())
        )
    );
}

#[test]
fn with_every_tab_closed_before_the_window_nothing_reopens() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let tabs = open_tabs(&sandbox, &gikli, &["a", "b"]);

    tabs.iter().for_each(|open| gikli.tab_closed(open.tab));
    close_window(&gikli, &[]);

    assert_eq!(reopened(&sandbox), (Vec::new(), None));
}

#[test]
fn bringing_a_tab_to_the_front_while_the_window_closes_leaves_the_one_in_front() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let tabs = open_tabs(&sandbox, &gikli, &["a", "b", "c"]);
    gikli.tab_in_front(tabs[0].tab);

    gikli.window_closing();
    for open in &tabs {
        // As the window brings each tab to the front to ask about what runs in it.
        gikli.tab_in_front(open.tab);
        gikli.tab_closed(open.tab);
    }

    assert_eq!(
        reopened(&sandbox),
        (folders(&tabs), Some(tabs[0].folder.clone()))
    );
}

#[test]
fn a_window_that_stays_open_records_the_tabs_left_once_it_closes() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let tabs = open_tabs(&sandbox, &gikli, &["a", "b", "c"]);
    gikli.tab_in_front(tabs[2].tab);
    // The window closes the first tab, then the second stays, as when the user keeps what runs in
    // it.
    gikli.window_closing();
    gikli.tab_closed(tabs[0].tab);
    gikli.tab_in_front(tabs[1].tab);

    gikli.window_stays();

    assert_eq!(
        reopened(&sandbox),
        (
            vec![tabs[1].folder.clone(), tabs[2].folder.clone()],
            Some(tabs[1].folder.clone())
        )
    );
}

#[test]
fn a_gikli_ended_without_closing_the_window_reopens_the_tabs_open_just_before() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let tabs = open_tabs(&sandbox, &gikli, &["a", "b", "c"]);
    gikli.tab_in_front(tabs[2].tab);
    gikli.tab_closed(tabs[0].tab);

    drop(gikli);

    assert_eq!(
        reopened(&sandbox),
        (
            vec![tabs[1].folder.clone(), tabs[2].folder.clone()],
            Some(tabs[2].folder.clone())
        )
    );
}

#[test]
fn starting_with_a_folder_opens_only_it_and_the_next_start_reopens_its_tabs() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let recorded = open_tabs(&sandbox, &gikli, &["a", "b"]);
    close_window(&gikli, &recorded);
    let given = sandbox.repository("x").root().to_path_buf();

    let gikli = sandbox.gikli();
    let started = gikli.startup_tabs(Some(given.clone()));
    let folder = gikli.open_project(&given).expect("open x").folder;
    let ProjectTab::New { tab } = gikli.tab_for_project(&folder) else {
        panic!("expected a new tab for x");
    };
    gikli.tab_in_front(tab);
    close_window(
        &gikli,
        &[OpenTab {
            tab,
            folder: folder.clone(),
        }],
    );

    assert_eq!(started, StartupTabs::Folder { folder: given });
    assert_eq!(reopened(&sandbox), (vec![folder.clone()], Some(folder)));
}

#[test]
fn reopened_tabs_follow_the_tabs_as_they_change_once_more() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let tabs = open_tabs(&sandbox, &gikli, &["a", "b"]);
    close_window(&gikli, &tabs);

    let gikli = sandbox.gikli();
    let reopened_tabs = startup_tabs(&gikli);
    gikli.tab_closed(reopened_tabs[0].tab);
    let more = open_tabs(&sandbox, &gikli, &["c"]);
    let again = gikli.tab_for_project(&tabs[1].folder);

    assert_eq!(
        again,
        ProjectTab::Open {
            tab: reopened_tabs[1].tab
        }
    );
    assert_eq!(
        reopened(&sandbox),
        (vec![tabs[1].folder.clone(), more[0].folder.clone()], None)
    );
}

#[test]
fn asked_again_as_the_page_loads_again_the_window_gets_the_tabs_open_now() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let given = sandbox.repository("x").root().to_path_buf();
    gikli.startup_tabs(Some(given.clone()));
    let tabs = open_tabs(&sandbox, &gikli, &["x", "b"]);
    gikli.tab_in_front(tabs[1].tab);

    let again = gikli.startup_tabs(Some(given));

    assert_eq!(
        again,
        StartupTabs::Tabs {
            tabs: tabs.clone(),
            front: Some(tabs[1].tab)
        }
    );
}

#[test]
fn the_tab_of_a_clone_that_ends_keeps_its_place_before_the_tabs_opened_after_it() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let tabs = open_tabs(&sandbox, &gikli, &["a", "b"]);
    let cloned = gikli
        .open_project(sandbox.repository("cloned").root())
        .expect("open the clone")
        .folder;

    gikli.tab_for_project_before(&cloned, tabs[1].tab);
    gikli.window_closing();

    assert_eq!(
        reopened(&sandbox).0,
        vec![tabs[0].folder.clone(), cloned, tabs[1].folder.clone()]
    );
}

#[test]
fn a_project_that_does_not_open_keeps_its_tab_and_closing_it_takes_it_out() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let tabs = open_tabs(&sandbox, &gikli, &["gone", "b"]);
    close_window(&gikli, &tabs);
    fs::remove_dir_all(&tabs[0].folder).expect("delete the folder");

    let gikli = sandbox.gikli();
    let reopened_tabs = startup_tabs(&gikli);
    let failed = gikli.open_project(&reopened_tabs[0].folder);
    gikli.tab_closed(reopened_tabs[0].tab);

    assert!(failed.is_err(), "{failed:?}");
    assert_eq!(folders(&reopened_tabs), folders(&tabs));
    assert_eq!(reopened(&sandbox), (vec![tabs[1].folder.clone()], None));
}

#[test]
fn closing_the_tab_of_a_project_that_did_not_open_adds_nothing_to_the_recent_projects() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let tabs = open_tabs(&sandbox, &gikli, &["gone"]);
    let later = gikli
        .open_project(sandbox.repository("later").root())
        .expect("open later")
        .folder;
    close_window(&gikli, &tabs);
    fs::remove_dir_all(&tabs[0].folder).expect("delete the folder");

    let gikli = sandbox.gikli();
    let reopened_tabs = startup_tabs(&gikli);
    let failed = gikli.open_project(&reopened_tabs[0].folder);
    gikli.tab_closed(reopened_tabs[0].tab);

    assert!(failed.is_err(), "{failed:?}");
    assert_eq!(gikli.recent_projects(), vec![later, tabs[0].folder.clone()]);
}

#[test]
fn a_reopened_project_recorded_under_another_spelling_of_its_folder_is_not_opened_twice() {
    let sandbox = Sandbox::new();
    let spelled = another_spelling(&sandbox, "repo");
    record_tabs(&sandbox, &[&spelled]);
    let gikli = sandbox.gikli();
    let reopened_tabs = startup_tabs(&gikli);

    let folder = gikli.open_project(&spelled).expect("open").folder;

    assert_eq!(
        gikli.tab_for_project(&folder),
        ProjectTab::Open {
            tab: reopened_tabs[0].tab
        }
    );
}

#[test]
fn a_reopened_project_recorded_under_another_spelling_of_its_folder_is_not_a_recent_project() {
    let sandbox = Sandbox::new();
    let spelled = another_spelling(&sandbox, "repo");
    record_tabs(&sandbox, &[&spelled]);
    let gikli = sandbox.gikli();
    startup_tabs(&gikli);

    gikli.open_project(&spelled).expect("open");

    assert_eq!(gikli.recent_projects(), Vec::<PathBuf>::new());
}

#[test]
fn a_project_recorded_under_two_spellings_of_its_folder_reopens_in_one_tab_the_next_start() {
    let sandbox = Sandbox::new();
    let spelled = another_spelling(&sandbox, "repo");
    let folder = sandbox.repository("repo").root().to_path_buf();
    record_tabs(&sandbox, &[&folder, &spelled]);
    let gikli = sandbox.gikli();
    let reopened_tabs = startup_tabs(&gikli);
    let opened: Vec<PathBuf> = reopened_tabs
        .iter()
        .map(|open| gikli.open_project(&open.folder).expect("open").folder)
        .collect();

    gikli.window_closing();

    assert_eq!(reopened(&sandbox).0, vec![opened[0].clone()]);
}

#[test]
fn a_missing_record_reopens_nothing() {
    let sandbox = Sandbox::new();

    assert_eq!(reopened(&sandbox), (Vec::new(), None));
}

#[test]
fn a_corrupt_record_reopens_nothing() {
    let sandbox = Sandbox::new();
    fs::create_dir_all(sandbox.config_folder()).expect("create the config folder");
    fs::write(sandbox.config_folder().join("open-tabs.json"), "{ not json").expect("write");

    assert_eq!(reopened(&sandbox), (Vec::new(), None));
}

#[test]
fn a_record_that_cannot_be_saved_stops_no_tab_from_opening_or_closing() {
    let sandbox = Sandbox::new();
    // A folder where the record file belongs: it cannot be written.
    fs::create_dir_all(sandbox.config_folder().join("open-tabs.json")).expect("block the record");
    let gikli = sandbox.gikli();

    let tabs = open_tabs(&sandbox, &gikli, &["a", "b"]);
    gikli.tab_in_front(tabs[1].tab);
    gikli.tab_closed(tabs[0].tab);

    assert_eq!(
        gikli.tab_for_project(&tabs[1].folder),
        ProjectTab::Open { tab: tabs[1].tab }
    );
    assert!(matches!(
        gikli.tab_for_project(&tabs[0].folder),
        ProjectTab::New { .. }
    ));
    assert_eq!(reopened(&sandbox), (Vec::new(), None));
}
