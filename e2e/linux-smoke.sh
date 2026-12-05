#!/usr/bin/env bash
# Runs the smoke test on Linux as CI's Linux (latest git) job runs it: in the CI image
# (.github/ci-image/Dockerfile, ADR-0008), under xvfb, through tauri-driver and WebKitWebDriver.
# The pull request gate runs the smoke test on Windows only, so this is the way to see a case on
# WebKitGTK before main does. On Windows it runs in WSL, which needs Docker there: start it with
# `npm run test:e2e:linux -- <options>`. On Linux it runs as is, with Docker.
#
# The working tree goes in as it is on disk, uncommitted changes too, but not .git or what
# .gitignore lists. It is copied into a Docker volume, where the build and node_modules stay
# between runs, so a run after the first rebuilds only what changed.
#
# Options:
#   --filter <regex>  only the cases whose full title the regular expression matches, as the
#                     smoke-filter input of a measuring run takes it (docs/agents/issue-tracker.md)
#   --runs <n>        runs the smoke test n times in a row and says how many runs failed; 1 by default
#   --minimum-git     against the oldest git gikli supports, as Linux (minimum git) does
#   --no-pull         uses the CI image already pulled, without looking for a newer one
#
# Each run writes its WebDriver logs and a screenshot of each case that fails to
# e2e/.output/linux-smoke/run-<n>, as CI keeps them.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
filter=""
runs=1
git_under_test=latest
pull=1
while (($#)); do
  case $1 in
    --filter)
      (($# >= 2)) || { echo "--filter needs a regular expression" >&2; exit 2; }
      filter=$2
      shift 2
      ;;
    --runs)
      (($# >= 2)) || { echo "--runs needs a number" >&2; exit 2; }
      runs=$2
      shift 2
      ;;
    --minimum-git) git_under_test=minimum; shift ;;
    --no-pull) pull=0; shift ;;
    -h | --help) sed -n '2,/^set /p' "${BASH_SOURCE[0]}" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
done
[[ $runs =~ ^[1-9][0-9]*$ ]] || { echo "--runs is $runs, not a whole number of at least 1" >&2; exit 2; }
command -v docker > /dev/null || { echo "the Linux smoke test needs Docker on the PATH" >&2; exit 1; }

ci_image=ghcr.io/samfaina/gikli-ci:latest
image=gikli-linux-smoke
if ((pull)); then
  echo "Looking for a newer CI image..."
  docker pull -q "$ci_image" > /dev/null || echo "warning: could not pull $ci_image; using the copy already pulled" >&2
fi

# The CI image holds what the Linux jobs use but the toolchains, which each job installs: Rust
# stable and Node.js 22. This layer adds them, and rsync for the copy of the working tree. WEEK
# rebuilds it once a week, so stable stays near the one CI installs; a new CI image rebuilds it too.
echo "Preparing the image..."
docker build -q -t "$image" --build-arg "CI_IMAGE=$ci_image" --build-arg "WEEK=$(date +%G-%V)" - > /dev/null << 'DOCKERFILE'
ARG CI_IMAGE
FROM ${CI_IMAGE}
ARG WEEK
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
ENV RUSTUP_HOME=/usr/local/rustup CARGO_HOME=/usr/local/cargo PATH=/usr/local/cargo/bin:$PATH
RUN apt-get update && apt-get install -y rsync && rm -rf /var/lib/apt/lists/*
RUN curl --proto '=https' --tlsv1.2 -fsSL --retry 3 https://sh.rustup.rs \
      | sh -s -- -y --profile minimal --default-toolchain stable --no-modify-path \
 && cargo --version
RUN cd /tmp \
 && base=https://nodejs.org/dist/latest-v22.x \
 && curl -fsSLO --retry 3 "$base/SHASUMS256.txt" \
 && tarball=$(grep -o 'node-v[0-9.]*-linux-x64\.tar\.xz' SHASUMS256.txt | head -1) \
 && curl -fsSLO --retry 3 "$base/$tarball" \
 && grep " $tarball\$" SHASUMS256.txt | sha256sum -c - \
 && tar -xJf "$tarball" -C /usr/local --strip-components=1 --no-same-owner \
 && rm -f "$tarball" SHASUMS256.txt \
 && node --version
DOCKERFILE

output=$root/e2e/.output/linux-smoke
rm -rf "$output"
mkdir -p "$output"

# Ctrl+C reaches the smoke test only through a terminal.
terminal=()
if [ -t 0 ] && [ -t 1 ]; then
  terminal=(-it)
fi

# --init and the shared memory as CI starts the container (ci.yml).
docker run --rm "${terminal[@]}" --init --shm-size=1g \
  -v "$root:/repository:ro" \
  -v gikli-linux-smoke-work:/work \
  -v gikli-linux-smoke-cargo-registry:/usr/local/cargo/registry \
  -v gikli-linux-smoke-npm:/root/.npm \
  -v "$output:/output" \
  -e RUNS="$runs" -e GIKLI_E2E_FILTER="$filter" -e GIT_UNDER_TEST="$git_under_test" \
  -e OWNER="$(id -u):$(id -g)" \
  -w /work \
  "$image" bash -o pipefail -euc '
    trap "chown -R \"\$OWNER\" /output" EXIT
    rsync -a --delete --exclude=/.git --filter=":- .gitignore" /repository/ /work/
    if [ "$GIT_UNDER_TEST" = minimum ]; then
      version=$(.github/scripts/minimum-git-version.sh)
      export PATH="/opt/git-$version/bin:$PATH"
    fi
    echo "git under test: $(git --version)"

    lock=$(sha256sum package-lock.json | cut -d " " -f 1)
    if [ "$(cat node_modules/.package-lock-sha256 2> /dev/null)" != "$lock" ]; then
      npm ci
      echo "$lock" > node_modules/.package-lock-sha256
    fi
    npx tauri build --debug --no-bundle

    failed=()
    for run in $(seq 1 "$RUNS"); do
      echo "== Smoke test, run $run of $RUNS"
      if ! GIKLI_E2E_OUTPUT="/output/run-$run" xvfb-run --auto-servernum npm run test:e2e; then
        failed+=("$run")
        echo "== Smoke test run $run of $RUNS failed"
      fi
    done
    if [ "$RUNS" -gt 1 ]; then
      echo "${#failed[@]} of $RUNS smoke test runs failed${failed[*]:+ (numbers ${failed[*]})}."
    fi
    [ "${#failed[@]}" -eq 0 ]
  '
