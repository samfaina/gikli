#!/usr/bin/env bash
# Says which of ci.yml's jobs a run starts: reads the names of all of them on stdin, one per line,
# and prints those that run, in the same order. A run of one smoke run, as a push to main, the push
# of a tag and a run by hand with one smoke run are, starts every job.
#
# A run by hand with more than one smoke run is a measuring run (issue #248): it starts only the
# jobs that run the smoke test, the Windows and the Linux ones, and of those only the ones <jobs>
# chooses:
#
#   all             every Windows and Linux job
#   Windows jobs    the jobs whose name starts with Windows
#   Linux jobs      the jobs whose name starts with Linux
#   a job's name    that job alone, such as "Windows (minimum git)"
#
# macOS, which skips the smoke test, never runs in a measuring run. A measuring run whose <jobs>
# chooses none, and a number of smoke runs that is not a whole number of at least 1, print an
# ::error:: annotation and no job, and fail.
#
# Usage: ci-jobs.sh <smoke runs> <jobs> < job names
# Tested by ci-jobs.test.sh.
set -u

runs=${1:-}
jobs=${2:-}
if ! [[ $runs =~ ^[1-9][0-9]*$ ]]; then
  echo "::error::smoke-runs is $runs, not a whole number of at least 1" >&2
  exit 1
fi

# Whether the measuring run asked for starts the job called $1, which runs the smoke test.
chosen() {
  case $jobs in
    all) return 0 ;;
    "Windows jobs") [[ $1 == Windows* ]] ;;
    "Linux jobs") [[ $1 == Linux* ]] ;;
    *) [ "$1" = "$jobs" ] ;;
  esac
}

started=()
while IFS= read -r name || [ -n "$name" ]; do
  if [ "$runs" -eq 1 ]; then
    started+=("$name")
    continue
  fi
  case $name in
    Windows* | Linux*) if chosen "$name"; then started+=("$name"); fi ;;
  esac
done
if [ "${#started[@]}" -eq 0 ]; then
  echo "::error::smoke-jobs is $jobs, which names no job that runs the smoke test" >&2
  exit 1
fi
printf '%s\n' "${started[@]}"
