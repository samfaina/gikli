//! The log stays responsive with every merge collapsed on a Repository with hundreds of thousands
//! of commits, though it reads past the commits the collapsed merges hide.
//!
//! The test reports its timings and checks what the pages show. It checks the budgets only when
//! `GIKLI_CHECK_BUDGETS` is set, as `npm run test:performance` sets it, since a loaded machine or a
//! shared CI runner misses them for changes that never touched the log. This is the only test in
//! its file, so no other test of the suite runs beside it and slows what it measures.

use std::time::{Duration, Instant};

use gikli_acceptance::{ImportedHistory, Sandbox, checks_budgets, opened};
use gikli_core::{CollapsedMerges, Gikli, LogCursor, LogFilter, LogPage, Repository};

/// The commits of the generated history.
const COMMITS: usize = 300_000;
/// The budget of the first page, from the read to its arrival through the application interface,
/// as with no merge collapsed.
const FIRST_PAGE_BUDGET: Duration = Duration::from_secs(1);
/// The budget of each later page, as with no merge collapsed.
const LATER_PAGE_BUDGET: Duration = Duration::from_millis(200);
/// The commits of a page, as many as the log view asks for.
const PAGE_SIZE: usize = 200;
/// The later pages measured.
const LATER_PAGES: usize = 25;

/// Reads a page of the log with every merge collapsed, and how long it took to arrive.
fn timed_read(gikli: &Gikli, root: &Repository, after: Option<&LogCursor>) -> (LogPage, Duration) {
    let collapse_all = LogFilter {
        collapsed: CollapsedMerges {
            all: true,
            ..CollapsedMerges::default()
        },
        ..LogFilter::default()
    };
    let started = Instant::now();
    let page = gikli
        .read_filtered_log(root, &collapse_all, after, PAGE_SIZE)
        .expect("read the log");
    (page, started.elapsed())
}

#[test]
fn the_log_with_every_merge_collapsed_reads_each_page_within_its_budget() {
    let sandbox = Sandbox::new();
    let repository = sandbox.repository("large");
    repository.fast_import(&ImportedHistory::generated(COMMITS));
    repository.git(&["checkout", "--quiet", "main"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let (first, first_took) = timed_read(&gikli, &root, None);
    let mut rows = first.rows;
    let mut next = first.next;
    let mut later_took = Vec::new();
    for _ in 0..LATER_PAGES {
        let (page, took) = timed_read(&gikli, &root, next.as_ref());
        rows.extend(page.rows);
        next = page.next;
        later_took.push(took);
    }

    let wanted = PAGE_SIZE * (1 + LATER_PAGES);
    let max_count = format!("--max-count={wanted}");
    // With every merge collapsed, the log follows only first parents, from every reference.
    let by_git = repository.git(&[
        "log",
        "--first-parent",
        "--date-order",
        "--format=%H",
        &max_count,
        "--branches",
        "--remotes",
        "--tags",
        "HEAD",
    ]);
    let by_gikli: Vec<&str> = rows.iter().map(|row| row.hash.as_str()).collect();
    assert_eq!(by_gikli, by_git.lines().collect::<Vec<_>>());
    assert!(next.is_some(), "more pages come after those read");

    let slowest_later = later_took.iter().max().copied().unwrap_or_default();
    eprintln!(
        "log of {COMMITS} commits, every merge collapsed: first page in {first_took:?} (budget \
         {FIRST_PAGE_BUDGET:?}), slowest of {LATER_PAGES} later pages in {slowest_later:?} \
         (budget {LATER_PAGE_BUDGET:?})"
    );
    if checks_budgets() {
        assert!(
            first_took < FIRST_PAGE_BUDGET,
            "the first page took {first_took:?}"
        );
        assert!(
            slowest_later < LATER_PAGE_BUDGET,
            "a later page took {slowest_later:?}: {later_took:?}"
        );
    } else {
        eprintln!("skipped: the budgets of the pages, as GIKLI_CHECK_BUDGETS is not set");
    }
}
