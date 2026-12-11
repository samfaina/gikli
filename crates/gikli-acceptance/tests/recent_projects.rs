//! The Recent Projects: the Projects the user opened last, up to 10, newest first, offered to open
//! again, without those open in a tab. The user can take one out of them, and opening it again
//! brings it back.
//!
//! No plain-git counterpart: which Projects the user opened, and when, is gikli's own state, which
//! git knows nothing about.

use std::fs;
use std::path::{Path, PathBuf};

use gikli_acceptance::{Sandbox, file_url};
use gikli_core::{Failure, Gikli, ProjectTab};

/// Opens each of `names`, a Repository of the sandbox, in that order, without showing it in a tab.
/// Returns their folders as gikli names them.
fn open_in_order(sandbox: &Sandbox, gikli: &Gikli, names: &[&str]) -> Vec<PathBuf> {
    names
        .iter()
        .map(|name| {
            let repository = sandbox.repository(name);
            gikli
                .open_project(repository.root())
                .expect("open project")
                .folder
        })
        .collect()
}

/// `path` as a JSON string.
fn json_string(path: &Path) -> String {
    let escaped = path
        .to_string_lossy()
        .replace('\\', "\\\\")
        .replace('"', "\\\"");
    format!("\"{escaped}\"")
}

#[test]
fn the_projects_opened_last_come_first() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let opened = open_in_order(&sandbox, &gikli, &["a", "b", "c"]);

    let recent = gikli.recent_projects();

    assert_eq!(
        recent,
        vec![opened[2].clone(), opened[1].clone(), opened[0].clone()]
    );
}

#[test]
fn a_project_taken_out_is_not_listed_and_keeps_its_repositories() {
    let sandbox = Sandbox::new();
    let app = sandbox.repository("app");
    let engine = sandbox.repository("app/libs/engine");
    let gikli = sandbox.gikli();
    let project = gikli.open_project(app.root()).expect("open app");
    let opened = open_in_order(&sandbox, &gikli, &["site"]);
    let added = gikli
        .add_repository(&project.folder, &project.unregistered_repositories[0])
        .expect("add engine");

    gikli
        .remove_recent_project(&project.folder)
        .expect("take app out");

    assert_eq!(gikli.recent_projects(), opened);
    let reopened = sandbox
        .gikli()
        .open_project(app.root())
        .expect("open app again");
    assert_eq!(reopened, added);
    assert_eq!(engine.toplevel_by_git(), engine.root());
}

#[test]
fn a_project_taken_out_comes_back_first_once_it_opens_again() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let opened = open_in_order(&sandbox, &gikli, &["a", "b"]);
    gikli.remove_recent_project(&opened[0]).expect("take a out");

    let a = sandbox.existing_repository(&opened[0]);
    gikli.open_project(a.root()).expect("open a again");

    assert_eq!(
        gikli.recent_projects(),
        vec![opened[0].clone(), opened[1].clone()]
    );
}

#[test]
fn a_project_taken_out_stays_out_after_a_restart() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let opened = open_in_order(&sandbox, &gikli, &["a", "b"]);

    gikli.remove_recent_project(&opened[1]).expect("take b out");

    assert_eq!(sandbox.gikli().recent_projects(), vec![opened[0].clone()]);
}

#[test]
fn a_folder_that_is_gone_can_be_taken_out() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let opened = open_in_order(&sandbox, &gikli, &["gone"]);
    fs::remove_dir_all(&opened[0]).expect("delete the folder");

    gikli
        .remove_recent_project(&opened[0])
        .expect("take the folder out");

    assert_eq!(gikli.recent_projects(), Vec::<PathBuf>::new());
}

#[test]
fn taking_out_a_project_that_cannot_be_saved_is_reported_and_changes_nothing() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let opened = open_in_order(&sandbox, &gikli, &["a"]);
    // A folder where the registry file belongs: it cannot be written.
    let registry = sandbox.config_folder().join("projects.json");
    fs::remove_file(&registry).expect("remove registry");
    fs::create_dir_all(&registry).expect("block registry");

    let taken = gikli.remove_recent_project(&opened[0]);

    assert!(
        matches!(taken, Err(Failure::ProjectNotSaved { .. })),
        "{taken:?}"
    );
    assert_eq!(gikli.recent_projects(), opened);
}

#[test]
fn a_project_open_in_a_tab_is_not_listed_until_its_tab_closes() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let opened = open_in_order(&sandbox, &gikli, &["a", "b"]);
    let ProjectTab::New { tab } = gikli.tab_for_project(&opened[1]) else {
        panic!("expected a new tab");
    };

    assert_eq!(gikli.recent_projects(), vec![opened[0].clone()]);
    gikli.tab_closed(tab);
    assert_eq!(
        gikli.recent_projects(),
        vec![opened[1].clone(), opened[0].clone()]
    );
}

#[test]
fn bringing_an_open_tab_forward_does_not_reorder_the_projects() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let opened = open_in_order(&sandbox, &gikli, &["a", "b"]);
    let tabs: Vec<u64> = opened
        .iter()
        .map(|folder| match gikli.tab_for_project(folder) {
            ProjectTab::New { tab } => tab,
            ProjectTab::Open { .. } => panic!("expected a new tab"),
        })
        .collect();

    gikli.tab_for_project(&opened[0]);
    tabs.iter().for_each(|tab| gikli.tab_closed(*tab));

    assert_eq!(
        gikli.recent_projects(),
        vec![opened[1].clone(), opened[0].clone()]
    );
}

#[test]
fn only_the_ten_projects_opened_last_are_listed() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let names: Vec<String> = (1..=11).map(|index| format!("project-{index}")).collect();
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    let opened = open_in_order(&sandbox, &gikli, &names);

    let recent = gikli.recent_projects();

    let expected: Vec<PathBuf> = opened[1..].iter().rev().cloned().collect();
    assert_eq!(recent, expected);
}

#[test]
fn a_folder_that_fails_to_open_is_not_listed_and_changes_no_order() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let opened = open_in_order(&sandbox, &gikli, &["a", "b"]);
    let plain = sandbox.folder("plain");

    let failed = gikli.open_project(&plain);

    assert!(failed.is_err(), "{failed:?}");
    assert_eq!(
        gikli.recent_projects(),
        vec![opened[1].clone(), opened[0].clone()]
    );
}

#[test]
fn a_project_whose_folder_is_gone_fails_to_open_and_stays_where_it_was() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let opened = open_in_order(&sandbox, &gikli, &["a", "b"]);
    fs::remove_dir_all(&opened[0]).expect("delete a");

    let failed = gikli.open_project(&opened[0]);

    assert!(
        matches!(failed, Err(Failure::FolderNotFound { .. })),
        "{failed:?}"
    );
    assert_eq!(
        gikli.recent_projects(),
        vec![opened[1].clone(), opened[0].clone()]
    );
}

#[test]
fn a_clone_that_ends_is_listed_and_one_that_fails_is_not() {
    let sandbox = Sandbox::new();
    let remote = sandbox.bare_remote("remote.git");
    let work = sandbox.repository("work");
    work.write("README.md", "readme\n");
    work.commit_all("First commit");
    work.add_remote("origin", &remote);
    work.git(&["push", "--quiet", "origin", "main"]);
    let gikli = sandbox.gikli();

    let cloned = gikli
        .clone_repository(&file_url(remote.root()), &sandbox.root().join("clone"))
        .expect("clone the remote");
    let failed = gikli.clone_repository(
        &file_url(&sandbox.root().join("no-such-remote.git")),
        &sandbox.root().join("failed"),
    );

    assert!(failed.is_err(), "{failed:?}");
    assert_eq!(gikli.recent_projects(), vec![cloned.folder]);
}

#[test]
fn a_registry_from_before_the_recent_projects_loads_and_lists_none_until_they_open() {
    let sandbox = Sandbox::new();
    let app = sandbox.repository("app");
    let engine = sandbox.repository("app/libs/engine");
    let folder = sandbox
        .gikli()
        .open_project(app.root())
        .expect("open app")
        .folder;
    // As gikli wrote it before it kept when each Project opened.
    let registry = format!(
        "{{\"projects\": {{{}: {{\"repositories\": [{}, {}], \"ignored\": []}}}}}}",
        json_string(&folder),
        json_string(&app.toplevel_by_git()),
        json_string(&engine.toplevel_by_git()),
    );
    fs::write(sandbox.config_folder().join("projects.json"), registry).expect("write the registry");
    let gikli = sandbox.gikli();

    assert_eq!(gikli.recent_projects(), Vec::<PathBuf>::new());
    let project = gikli.open_project(app.root()).expect("open app again");

    let registered: Vec<PathBuf> = project
        .repositories
        .iter()
        .map(|repository| repository.root.clone())
        .collect();
    assert_eq!(
        registered,
        vec![app.toplevel_by_git(), engine.toplevel_by_git()]
    );
    assert_eq!(gikli.recent_projects(), vec![folder]);
}

#[test]
fn a_folder_of_nested_repositories_stays_listed_once_one_is_added() {
    let sandbox = Sandbox::new();
    let folder = sandbox.folder("workspace");
    sandbox.repository("workspace/api");
    let gikli = sandbox.gikli();
    let project = gikli.open_project(&folder).expect("open the folder");

    gikli
        .add_repository(&project.folder, &project.unregistered_repositories[0])
        .expect("add api");

    assert_eq!(gikli.recent_projects(), vec![project.folder]);
}
