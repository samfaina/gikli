//! Collapsed merges: the user hides the branch a merge brought in, to follow the main line.

use gikli_acceptance::{ImportedHistory, Sandbox, TestRepository, log_subjects, opened};
use gikli_core::{
    CollapsedMerges, Gikli, GraphLine, LogFilter, LogRow, RefKind, RefLabel, Repository, TextSearch,
};

/// How a row is drawn: its subject, the column of its node, and its lines above and below.
type Drawn<'a> = (&'a str, usize, Vec<(usize, usize)>, Vec<(usize, usize)>);

fn drawn(rows: &[LogRow]) -> Vec<Drawn<'_>> {
    let pairs = |lines: &[GraphLine]| lines.iter().map(|line| (line.from, line.to)).collect();
    rows.iter()
        .map(|row| {
            (
                row.subject.as_str(),
                row.graph.column,
                pairs(&row.graph.above),
                pairs(&row.graph.below),
            )
        })
        .collect()
}

/// The log with the merges `collapsed` collapsed.
fn collapsing(collapsed: &[&str]) -> LogFilter {
    LogFilter {
        collapsed: CollapsedMerges {
            collapsed: collapsed.iter().map(|hash| (*hash).to_owned()).collect(),
            ..CollapsedMerges::default()
        },
        ..LogFilter::default()
    }
}

/// The log with every merge collapsed, but those `expanded`, as Collapse all merges leaves it.
fn collapsing_all_but(expanded: &[&str]) -> LogFilter {
    LogFilter {
        collapsed: CollapsedMerges {
            all: true,
            expanded: expanded.iter().map(|hash| (*hash).to_owned()).collect(),
            ..CollapsedMerges::default()
        },
        ..LogFilter::default()
    }
}

/// Every row of the log of `root` with `filter`, read in pages of `count`.
fn every_row(gikli: &Gikli, root: &Repository, filter: &LogFilter, count: usize) -> Vec<LogRow> {
    let mut page = gikli
        .read_filtered_log(root, filter, None, count)
        .expect("read the log");
    let mut rows = page.rows;
    while let Some(next) = page.next {
        page = gikli
            .read_filtered_log(root, filter, Some(&next), count)
            .expect("read the next page");
        rows.extend(page.rows);
    }
    rows
}

/// Merges `branch` into the branch checked out at `minute`, with the message `message`.
fn merge_at(repository: &TestRepository, minute: i64, message: &str, branches: &[&str]) {
    let mut args = vec!["merge", "--quiet", "--no-ff", "--message", message];
    args.extend(branches);
    repository.git_at(minute, &args);
}

/// A repository where `side` left `main` at Base, took two commits and was merged back, and then
/// deleted: Merge (Main work, Side two), Side two, Side one, Main work, Base.
fn repository_with_a_deleted_branch_merged(sandbox: &Sandbox) -> TestRepository {
    let repository = sandbox.repository("app");
    repository.commit_at(1, "Base");
    repository.git(&["switch", "--quiet", "--create", "side"]);
    repository.commit_at(3, "Side one");
    repository.commit_at(4, "Side two");
    repository.git(&["switch", "--quiet", "main"]);
    repository.commit_at(2, "Main work");
    merge_at(&repository, 5, "Merge", &["side"]);
    repository.git(&["branch", "--quiet", "--delete", "side"]);
    repository
}

#[test]
fn a_collapsed_merge_of_a_deleted_branch_hides_its_commits_and_their_lane() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_deleted_branch_merged(&sandbox);
    let merge = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing(&[&merge]), 50);

    assert_eq!(
        drawn(&rows),
        vec![
            ("Merge", 0, vec![], vec![(0, 0)]),
            ("Main work", 0, vec![(0, 0)], vec![(0, 0)]),
            ("Base", 0, vec![(0, 0)], vec![]),
        ]
    );
    assert!(rows[0].collapsed, "the merge says it is collapsed");
    assert!(!rows[1].collapsed && !rows[2].collapsed);
    assert_eq!(
        rows[0].parents.len(),
        2,
        "the merge still has both its parents"
    );
    assert_eq!(
        rows[2].children,
        vec![
            repository.commit_of("main~1"),
            repository.commit_of("main^2~1")
        ],
        "Base still has its hidden child, after the one shown"
    );
}

/// The subjects of the merges of `rows` that hide commits.
fn hiding(rows: &[LogRow]) -> Vec<&str> {
    rows.iter()
        .filter(|row| row.hides_commits)
        .map(|row| row.subject.as_str())
        .collect()
}

#[test]
fn a_collapsed_merge_of_a_branch_with_no_reference_hides_commits() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_deleted_branch_merged(&sandbox);
    let merge = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let collapsed = every_row(&gikli, &root, &collapsing(&[&merge]), 50);
    let expanded = every_row(&gikli, &root, &LogFilter::default(), 50);

    assert_eq!(hiding(&collapsed), vec!["Merge"]);
    assert_eq!(hiding(&expanded), Vec::<&str>::new());
}

#[test]
fn a_collapsed_merge_of_a_branch_that_keeps_its_branch_or_a_tag_hides_no_commits() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_deleted_branch_merged(&sandbox);
    let merge = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    for (create, delete) in [
        (["branch", "side", "main^2"], ["branch", "-D", "side"]),
        (["tag", "v1", "main^2"], ["tag", "-d", "v1"]),
    ] {
        repository.git(&create);
        let rows = every_row(&gikli, &root, &collapsing(&[&merge]), 50);

        assert!(rows[0].collapsed);
        assert_eq!(hiding(&rows), Vec::<&str>::new(), "after {create:?}");
        repository.git(&delete);
    }
}

#[test]
fn a_collapsed_merge_of_main_into_a_side_branch_hides_no_commits() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    repository.commit_at(1, "Base");
    repository.git(&["switch", "--quiet", "--create", "side"]);
    repository.commit_at(2, "Side work");
    repository.git(&["switch", "--quiet", "main"]);
    repository.commit_at(3, "Main work");
    repository.git(&["switch", "--quiet", "side"]);
    merge_at(&repository, 4, "Merge main into side", &["main"]);
    let merge = repository.commit_of("side");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing(&[&merge]), 50);

    assert_eq!(
        log_subjects(&rows),
        vec!["Merge main into side", "Main work", "Side work", "Base"]
    );
    assert!(rows[0].collapsed);
    assert_eq!(hiding(&rows), Vec::<&str>::new());
}

#[test]
fn a_collapsed_merge_of_three_parents_with_one_hidden_hides_commits() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    repository.commit_at(1, "Base");
    for (minute, branch) in [(2, "gone"), (3, "kept")] {
        repository.git(&["switch", "--quiet", "--create", branch, "main"]);
        repository.commit_at(minute, branch);
    }
    repository.git(&["switch", "--quiet", "main"]);
    merge_at(&repository, 4, "Octopus", &["gone", "kept"]);
    repository.git(&["branch", "--quiet", "--delete", "gone"]);
    let octopus = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing(&[&octopus]), 50);

    assert_eq!(log_subjects(&rows), vec!["Octopus", "kept", "Base"]);
    assert_eq!(hiding(&rows), vec!["Octopus"]);
}

#[test]
fn with_every_merge_collapsed_only_those_with_a_parent_not_shown_hide_commits() {
    let sandbox = Sandbox::new();
    let repository = repository_with_nested_merges(&sandbox);
    // A branch merged and kept, so that its merge hides nothing.
    repository.git(&["switch", "--quiet", "--create", "kept"]);
    repository.commit_at(6, "Kept work");
    repository.git(&["switch", "--quiet", "main"]);
    merge_at(&repository, 7, "Merge kept", &["kept"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing_all_but(&[]), 50);

    assert_eq!(
        log_subjects(&rows),
        vec!["Merge kept", "Kept work", "Merge feature", "Base"]
    );
    assert_eq!(hiding(&rows), vec!["Merge feature"]);
}

#[test]
fn a_collapsed_merge_of_a_branch_that_still_exists_hides_none_of_it_and_keeps_its_line() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_deleted_branch_merged(&sandbox);
    repository.git(&["branch", "side", "main^2"]);
    let merge = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing(&[&merge]), 50);
    let expanded = every_row(&gikli, &root, &LogFilter::default(), 50);

    assert!(rows[0].collapsed);
    assert_eq!(
        drawn(&rows),
        drawn(&expanded),
        "the graph is drawn as when the merge is expanded"
    );
}

#[test]
fn a_remote_branch_at_the_tip_of_the_merged_branch_keeps_it_shown() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_deleted_branch_merged(&sandbox);
    repository.git(&["update-ref", "refs/remotes/origin/side", "main^2"]);
    let merge = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing(&[&merge]), 50);

    assert_eq!(
        log_subjects(&rows),
        vec!["Merge", "Side two", "Side one", "Main work", "Base"]
    );
    assert_eq!(rows[0].graph.below.len(), 2, "the merge keeps both lines");
}

#[test]
fn a_commit_a_merge_that_is_not_collapsed_also_brings_in_stays_shown() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    repository.commit_at(1, "Base");
    repository.git(&["switch", "--quiet", "--create", "side"]);
    repository.commit_at(2, "Side one");
    repository.git(&["switch", "--quiet", "main"]);
    merge_at(&repository, 3, "Merge one", &["side"]);
    repository.git(&["switch", "--quiet", "side"]);
    repository.commit_at(4, "Side two");
    repository.git(&["switch", "--quiet", "main"]);
    merge_at(&repository, 5, "Merge two", &["side"]);
    repository.git(&["branch", "--quiet", "--delete", "side"]);
    let later = repository.commit_of("main");
    let earlier = repository.commit_of("main^");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let later_collapsed = every_row(&gikli, &root, &collapsing(&[&later]), 50);
    let earlier_collapsed = every_row(&gikli, &root, &collapsing(&[&earlier]), 50);

    assert_eq!(
        log_subjects(&later_collapsed),
        vec!["Merge two", "Merge one", "Side one", "Base"],
        "Side one stays: the earlier merge, not collapsed, brings it in"
    );
    assert_eq!(
        log_subjects(&earlier_collapsed),
        vec!["Merge two", "Side two", "Merge one", "Side one", "Base"],
        "Side one stays: Side two, which the later merge brings in, reaches it"
    );
    let merge_one = &earlier_collapsed[2].graph;
    assert!(
        merge_one
            .below
            .iter()
            .any(|line| line.from == merge_one.column && line.to != merge_one.column),
        "the collapsed merge keeps its line to Side one, which is shown"
    );
}

#[test]
fn collapsing_an_outer_merge_hides_the_merges_nested_in_its_branch() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    repository.commit_at(1, "Base");
    repository.git(&["switch", "--quiet", "--create", "feature"]);
    repository.commit_at(2, "Feature work");
    repository.git(&["switch", "--quiet", "--create", "part"]);
    repository.commit_at(3, "Part work");
    repository.git(&["switch", "--quiet", "feature"]);
    merge_at(&repository, 4, "Merge part", &["part"]);
    repository.git(&["switch", "--quiet", "main"]);
    merge_at(&repository, 5, "Merge feature", &["feature"]);
    repository.git(&["branch", "--quiet", "--delete", "feature", "part"]);
    let outer = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing(&[&outer]), 50);

    assert_eq!(log_subjects(&rows), vec!["Merge feature", "Base"]);
}

#[test]
fn a_collapsed_octopus_merge_hides_what_each_other_parent_alone_brought_in() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    repository.commit_at(1, "Base");
    for (minute, branch) in [(2, "one"), (3, "two")] {
        repository.git(&["switch", "--quiet", "--create", branch, "main"]);
        repository.commit_at(minute, branch);
    }
    repository.git(&["switch", "--quiet", "--create", "kept", "main"]);
    repository.commit_at(4, "kept");
    repository.git(&["switch", "--quiet", "main"]);
    merge_at(&repository, 5, "Octopus", &["one", "two", "kept"]);
    repository.git(&["branch", "--quiet", "--delete", "one", "two"]);
    let octopus = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing(&[&octopus]), 50);

    assert_eq!(log_subjects(&rows), vec!["Octopus", "kept", "Base"]);
    assert_eq!(
        drawn(&rows),
        vec![
            ("Octopus", 0, vec![], vec![(0, 0), (0, 1)]),
            ("kept", 1, vec![(0, 0), (1, 1)], vec![(0, 0), (1, 1)]),
            ("Base", 0, vec![(0, 0), (1, 0)], vec![]),
        ]
    );
}

/// A repository where `feature` took a commit and merged `part`, and was merged into `main`, both
/// branches deleted: Merge feature, Merge part, Part work, Feature work, Base.
fn repository_with_nested_merges(sandbox: &Sandbox) -> TestRepository {
    let repository = sandbox.repository("app");
    repository.commit_at(1, "Base");
    repository.git(&["switch", "--quiet", "--create", "feature"]);
    repository.commit_at(2, "Feature work");
    repository.git(&["switch", "--quiet", "--create", "part"]);
    repository.commit_at(3, "Part work");
    repository.git(&["switch", "--quiet", "feature"]);
    merge_at(&repository, 4, "Merge part", &["part"]);
    repository.git(&["switch", "--quiet", "main"]);
    merge_at(&repository, 5, "Merge feature", &["feature"]);
    repository.git(&["branch", "--quiet", "--delete", "feature", "part"]);
    repository
}

#[test]
fn collapse_all_shows_the_first_parent_lines_of_every_reference() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("large");
    repository.fast_import(&ImportedHistory::generated(3000));
    repository.git(&["checkout", "--quiet", "main"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing_all_but(&[]), 200);

    let by_git = repository.git(&[
        "log",
        "--first-parent",
        "--date-order",
        "--format=%H",
        "--branches",
        "--remotes",
        "--tags",
        "HEAD",
    ]);
    let by_gikli: Vec<&str> = rows.iter().map(|row| row.hash.as_str()).collect();
    assert_eq!(by_gikli, by_git.lines().collect::<Vec<_>>());
    assert!(
        rows.iter()
            .all(|row| row.collapsed == (row.parents.len() > 1)),
        "every merge says it is collapsed"
    );
    let whole = every_row(&gikli, &root, &collapsing_all_but(&[]), 5000);
    assert_eq!(rows, whole, "the pages show what one page shows");
}

#[test]
fn a_merge_expanded_from_collapse_all_shows_its_branch_with_its_own_merges_still_collapsed() {
    let sandbox = Sandbox::new();
    let repository = repository_with_nested_merges(&sandbox);
    let outer = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing_all_but(&[&outer]), 50);

    assert_eq!(
        log_subjects(&rows),
        vec!["Merge feature", "Merge part", "Feature work", "Base"]
    );
    assert!(!rows[0].collapsed);
    assert!(rows[1].collapsed);
}

#[test]
fn a_merge_that_arrives_in_collapse_all_shows_collapsed() {
    let sandbox = Sandbox::new();
    let repository = repository_with_nested_merges(&sandbox);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);
    every_row(&gikli, &root, &collapsing_all_but(&[]), 50);
    repository.git(&["switch", "--quiet", "--create", "late", "main~1"]);
    repository.commit_at(6, "Late work");
    repository.git(&["switch", "--quiet", "main"]);
    merge_at(&repository, 7, "Merge late", &["late"]);
    repository.git(&["branch", "--quiet", "--delete", "late"]);

    let rows = every_row(&gikli, &root, &collapsing_all_but(&[]), 50);

    assert_eq!(
        log_subjects(&rows),
        vec!["Merge late", "Merge feature", "Base"]
    );
    assert!(rows[0].collapsed);
}

#[test]
fn a_hidden_branch_across_several_pages_stays_hidden_and_the_pages_come_from_one_git() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("app");
    let mut history = ImportedHistory::default();
    let base = history.commit("main", &[]);
    let (mut main, mut side) = (base, base);
    for _ in 0..12 {
        side = history.commit("side", &[side]);
        main = history.commit("main", &[main]);
    }
    history.commit("main", &[main, side]);
    repository.fast_import(&history);
    repository.git(&["checkout", "--quiet", "main"]);
    repository.git(&["branch", "--quiet", "--delete", "--force", "side"]);
    let merge = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing(&[&merge]), 3);

    let by_git = repository.git(&["log", "--first-parent", "--format=%H", "main"]);
    let by_gikli: Vec<&str> = rows.iter().map(|row| row.hash.as_str()).collect();
    assert_eq!(by_gikli, by_git.lines().collect::<Vec<_>>());
    let reads: Vec<_> = gikli
        .operation_log()
        .into_iter()
        .filter(|entry| entry.args.iter().any(|arg| arg == "--date-order"))
        .collect();
    assert_eq!(reads.len(), 1, "every page comes from one git: {reads:?}");
    let whole = every_row(&gikli, &root, &collapsing(&[&merge]), 50);
    assert_eq!(rows, whole, "the pages show what one page shows");
}

#[test]
fn a_search_ignores_collapsed_merges() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_deleted_branch_merged(&sandbox);
    let merge = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);
    let filter = LogFilter {
        text: Some(TextSearch {
            text: "Side".to_owned(),
            ..TextSearch::default()
        }),
        ..collapsing(&[&merge])
    };

    let rows = every_row(&gikli, &root, &filter, 50);

    assert_eq!(log_subjects(&rows), vec!["Side two", "Side one"]);
    assert!(rows.iter().all(|row| !row.collapsed));
    let merges = LogFilter {
        text: Some(TextSearch {
            text: "Merge".to_owned(),
            ..TextSearch::default()
        }),
        ..collapsing(&[&merge])
    };
    let found = every_row(&gikli, &root, &merges, 50);
    assert_eq!(log_subjects(&found), vec!["Merge"]);
    assert_eq!(hiding(&found), Vec::<&str>::new(), "a search hides nothing");
}

#[test]
fn filtered_by_a_branch_the_log_hides_what_a_collapsed_merge_on_it_brought_in() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_deleted_branch_merged(&sandbox);
    repository.git(&["branch", "other", "main~1"]);
    let merge = repository.commit_of("main");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);
    let filter = LogFilter {
        branches: vec![RefLabel {
            name: "main".to_owned(),
            kind: RefKind::Local,
        }],
        ..collapsing(&[&merge])
    };

    let rows = every_row(&gikli, &root, &filter, 50);

    assert_eq!(log_subjects(&rows), vec!["Merge", "Main work", "Base"]);
}

#[test]
fn going_to_a_hidden_commit_tells_the_merges_that_hide_it_newest_first() {
    let sandbox = Sandbox::new();
    let repository = repository_with_nested_merges(&sandbox);
    let outer = repository.commit_of("main");
    let inner = repository.commit_of("main^2");
    let part_work = repository.commit_of("main^2^2");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);
    let all = collapsing_all_but(&[]);

    let hiding = gikli
        .merges_hiding(&root, &all, &part_work)
        .expect("tell what hides the commit");
    let base = repository.commit_of("main~1");
    let shown = gikli
        .merges_hiding(&root, &all, &base)
        .expect("tell what hides the commit");

    assert_eq!(hiding, vec![outer.clone(), inner.clone()]);
    assert_eq!(shown, Vec::<String>::new(), "nothing hides a commit shown");
    let expanded = collapsing_all_but(&[&outer, &inner]);
    let rows = every_row(&gikli, &root, &expanded, 50);
    assert!(
        rows.iter().any(|row| row.hash == part_work),
        "expanding them shows it"
    );
}

#[test]
fn nothing_hides_a_commit_when_no_merge_is_collapsed() {
    let sandbox = Sandbox::new();
    let repository = repository_with_nested_merges(&sandbox);
    let part_work = repository.commit_of("main^2^2");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let hiding = gikli
        .merges_hiding(&root, &LogFilter::default(), &part_work)
        .expect("tell what hides the commit");

    assert_eq!(hiding, Vec::<String>::new());
}

#[test]
fn a_commit_only_a_tag_of_a_tag_reaches_stays_shown() {
    let sandbox = Sandbox::new();
    let repository = repository_with_nested_merges(&sandbox);
    repository.git(&["switch", "--quiet", "--create", "tagged", "main"]);
    repository.commit_at(6, "Under a tag of a tag");
    repository.git(&["tag", "--annotate", "--message", "Inner", "inner"]);
    repository.git(&["tag", "--annotate", "--message", "Outer", "outer", "inner"]);
    repository.git(&["tag", "--delete", "inner"]);
    repository.git(&["switch", "--quiet", "main"]);
    repository.git(&["branch", "--quiet", "--delete", "--force", "tagged"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let rows = every_row(&gikli, &root, &collapsing_all_but(&[]), 50);

    assert_eq!(
        log_subjects(&rows),
        vec!["Under a tag of a tag", "Merge feature", "Base"]
    );
}
