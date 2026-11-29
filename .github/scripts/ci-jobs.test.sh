#!/usr/bin/env bash
# Tests ci-jobs.sh. Run with: bash .github/scripts/ci-jobs.test.sh
set -u

script="$(cd "$(dirname "$0")" && pwd)/ci-jobs.sh"
failures=0

fail() {
  echo "FAIL: $test_name: $1"
  failures=$((failures + 1))
}

# The names of ci.yml's jobs, one per line, as the workflow hands them over.
job_names() {
  printf '%s\n' "Windows" "Windows (minimum git)" "macOS" "Linux (latest git)" "Linux (minimum git)"
}

# Runs ci-jobs.sh with the arguments given and the job names on stdin, and checks that it prints the
# names in the lines after `--`, and exits 0.
check() {
  local args=() output status expected
  while [ "$1" != "--" ]; do
    args+=("$1")
    shift
  done
  shift
  output=$(job_names | "$script" "${args[@]}" 2>&1)
  status=$?
  expected=$(printf '%s\n' "$@")
  test "$status" -eq 0 || fail "exit status $status, printed $output"
  test "$output" = "$expected" || fail "printed [$output], not [$expected]"
}

# Runs ci-jobs.sh with the arguments given and the job names on stdin, and checks that it fails
# with an ::error:: annotation holding $1, and prints no job.
check_fails() {
  local message=$1 output errors status
  shift
  errors=$(mktemp)
  output=$(job_names | "$script" "$@" 2> "$errors")
  status=$?
  test "$status" -ne 0 || fail "exit status 0"
  test -z "$output" || fail "printed [$output], not nothing"
  grep -qF "::error::" "$errors" || fail "no ::error:: annotation in [$(cat "$errors")]"
  grep -qF "$message" "$errors" || fail "[$(cat "$errors")] does not say [$message]"
  rm -f "$errors"
}

test_name="a run of one smoke run runs every job"
check 1 all -- "Windows" "Windows (minimum git)" "macOS" "Linux (latest git)" "Linux (minimum git)"

test_name="a measuring run of all jobs runs every job that runs the smoke test, and not macOS"
check 10 all -- "Windows" "Windows (minimum git)" "Linux (latest git)" "Linux (minimum git)"

test_name="a measuring run of the Windows jobs runs both Windows jobs only"
check 10 "Windows jobs" -- "Windows" "Windows (minimum git)"

test_name="a measuring run of the Linux jobs runs both Linux jobs only"
check 10 "Linux jobs" -- "Linux (latest git)" "Linux (minimum git)"

test_name="a measuring run of one job runs that job only"
check 10 "Windows" -- "Windows"
check 10 "Windows (minimum git)" -- "Windows (minimum git)"
check 2 "Linux (minimum git)" -- "Linux (minimum git)"

test_name="a number of smoke runs that is not a whole number of at least 1 runs no job"
check_fails "smoke-runs is 0, not a whole number of at least 1" 0 all
check_fails "smoke-runs is 2.5, not a whole number of at least 1" 2.5 all
check_fails "smoke-runs is ten, not a whole number of at least 1" ten all
check_fails "smoke-runs is , not a whole number of at least 1" "" all

test_name="a measuring run of jobs that name none that runs the smoke test runs no job"
check_fails "smoke-jobs is macOS, which names no job that runs the smoke test" 10 macOS
check_fails "smoke-jobs is Windows (latest git), which names no job that runs the smoke test" 10 "Windows (latest git)"

if [ "$failures" -eq 0 ]; then
  echo "All ci-jobs.sh tests passed."
fi
[ "$failures" -eq 0 ]
