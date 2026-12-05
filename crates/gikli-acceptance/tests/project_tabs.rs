//! Every open Project shows in a Project tab of the one window. The UI creates, brings forward and
//! closes the tabs; the core decides which tab shows each Project.
//!
//! No plain-git counterpart: which tab shows a Project is gikli's own state, which git knows
//! nothing about.

use gikli_acceptance::Sandbox;
use gikli_core::ProjectTab;

#[test]
fn the_first_project_opens_in_a_new_tab() {
    let sandbox = Sandbox::new();
    let app = sandbox.repository("app");
    let gikli = sandbox.gikli();
    let project = gikli.open_project(app.root()).expect("open project");

    let shown = gikli.tab_for_project(&project.folder);

    assert!(
        matches!(shown, ProjectTab::New { .. }),
        "expected a new tab, got {shown:?}"
    );
}

#[test]
fn a_project_already_open_brings_its_tab_forward() {
    let sandbox = Sandbox::new();
    let app = sandbox.repository("app");
    let site = sandbox.repository("site");
    let gikli = sandbox.gikli();
    let app_project = gikli.open_project(app.root()).expect("open app");
    let site_project = gikli.open_project(site.root()).expect("open site");
    let ProjectTab::New { tab: app_tab } = gikli.tab_for_project(&app_project.folder) else {
        panic!("expected a new tab");
    };
    gikli.tab_for_project(&site_project.folder);

    let shown = gikli.tab_for_project(&app_project.folder);

    assert_eq!(shown, ProjectTab::Open { tab: app_tab });
}

#[test]
fn another_project_opens_in_a_tab_of_its_own_and_both_stay_open() {
    let sandbox = Sandbox::new();
    let app = sandbox.repository("app");
    let site = sandbox.repository("site");
    let gikli = sandbox.gikli();
    let app_project = gikli.open_project(app.root()).expect("open app");
    let site_project = gikli.open_project(site.root()).expect("open site");
    let ProjectTab::New { tab: app_tab } = gikli.tab_for_project(&app_project.folder) else {
        panic!("expected a new tab");
    };

    let shown = gikli.tab_for_project(&site_project.folder);

    let ProjectTab::New { tab: site_tab } = shown else {
        panic!("expected a new tab, got {shown:?}");
    };
    assert_ne!(site_tab, app_tab);
    assert_eq!(
        gikli.tab_for_project(&app_project.folder),
        ProjectTab::Open { tab: app_tab }
    );
    assert_eq!(
        gikli.tab_for_project(&site_project.folder),
        ProjectTab::Open { tab: site_tab }
    );
}

#[test]
fn a_project_whose_tab_closed_opens_again_in_a_new_tab() {
    let sandbox = Sandbox::new();
    let app = sandbox.repository("app");
    let gikli = sandbox.gikli();
    let project = gikli.open_project(app.root()).expect("open app");
    let ProjectTab::New { tab: closed } = gikli.tab_for_project(&project.folder) else {
        panic!("expected a new tab");
    };

    gikli.tab_closed(closed);
    let shown = gikli.tab_for_project(&project.folder);

    let ProjectTab::New { tab } = shown else {
        panic!("expected a new tab, got {shown:?}");
    };
    assert_ne!(tab, closed);
}
