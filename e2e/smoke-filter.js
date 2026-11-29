// Which of the smoke test's cases a run takes (issue #248): a run by hand of the CI workflow can
// repeat only the cases a fix is checked with.

/**
 * The filter from GIKLI_E2E_FILTER, a regular expression that Mocha's grep matches against each
 * case's full title, or undefined when it is not set or empty: then the run takes every case.
 */
export function smokeFilter(env) {
  const filter = env.GIKLI_E2E_FILTER;
  return filter === undefined || filter === "" ? undefined : filter;
}

/**
 * Whether a run, given wdio's results for onComplete, took no case. wdio skips the spec when the
 * filter leaves out all of its cases, and ends green: a run that checks nothing must not.
 */
export function ranNoCase(results) {
  return results.passed === 0 && results.failed === 0;
}
