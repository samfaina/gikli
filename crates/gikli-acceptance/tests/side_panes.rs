//! The user can put away the side panes of the Log and the Stashes, and what they put away stays
//! so for every Project, as gikli closes and opens again.
//!
//! No plain-git counterpart: the panes are gikli's own, and git knows nothing about them.

use gikli_acceptance::Sandbox;
use gikli_core::SidePane;

/// Whether the Branches pane, the commit details pane and the Stashes pane show.
fn shown(sandbox: &Sandbox) -> (bool, bool, bool) {
    let settings = sandbox.gikli().settings();
    (
        settings.show_branches_pane,
        settings.show_commit_details_pane,
        settings.show_stashes_pane,
    )
}

#[test]
fn the_side_panes_show_until_the_user_puts_them_away() {
    let sandbox = Sandbox::new();

    assert_eq!(shown(&sandbox), (true, true, true));
}

#[test]
fn each_side_pane_is_put_away_and_brought_back_on_its_own_and_stays_so() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();

    gikli
        .set_side_pane_shown(SidePane::Branches, false)
        .expect("put the branches away");
    assert_eq!(shown(&sandbox), (false, true, true));

    gikli
        .set_side_pane_shown(SidePane::CommitDetails, false)
        .expect("put the commit details away");
    gikli
        .set_side_pane_shown(SidePane::Stashes, false)
        .expect("put the stashes away");
    assert_eq!(shown(&sandbox), (false, false, false));

    let settings = gikli
        .set_side_pane_shown(SidePane::Branches, true)
        .expect("bring the branches back");
    assert!(settings.show_branches_pane);
    assert_eq!(shown(&sandbox), (true, false, false));
}
