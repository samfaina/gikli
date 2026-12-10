---
name: run-ci-locally
description: Reproduce a failed GitHub Actions job of gikli on this machine. Maps each job and step of pr.yml, ci.yml, windows-and-macos.yml and ci-image.yml to the local command that runs the same check, says which failures cannot be reproduced here, and how to let CI verify a fix instead. Use when a CI check of gikli failed and you need to reproduce, diagnose or fix it.
---

# Run gikli's CI locally

Start from the failed run, not from a guess:

```sh
gh run view <run-id> --repo samfaina/gikli                # jobs and which one failed
gh run view <run-id> --repo samfaina/gikli --log-failed   # the failing step's output
```

Then find the job and step below, and run the same command in a worktree of the failing commit. Never in the maintainer's own checkout.

## Which runs to look at

- **Cancelled runs:** ignore them. `ci.yml` and `pr.yml` cancel a run in progress when a newer push arrives on the same ref.
- **`workflow_dispatch` runs of `CI` with more than one smoke run:** measuring runs. They repeat the smoke test to measure a flaky case (`docs/agents/issue-tracker.md`, "Flaky smoke cases"). A red measuring run is a measurement, not a regression: report its summary ("N of M smoke test runs failed"), never fix it as a broken build.
- **A green "Docs-only change?" and a skipped "PR gate":** expected for a docs-only pull request (`.github/scripts/docs-only.sh`).

## The two tiers (ADR-0008)

- **Pull request** (`pr.yml`, the PR gate): only `Windows` and `Windows (minimum git)`, through `windows-and-macos.yml`.
- **Push to `main` or a `v*` tag** (`ci.yml`): `Windows`, `Windows (minimum git)`, `macOS`, `Linux (latest git)` and `Linux (minimum git)`. A change that breaks only Linux or macOS fails first on `main`, after the merge.

## Setup a fresh worktree needs

The build and every test need `node_modules` and a Rust toolchain:

```sh
npm ci
npx tauri build --debug --no-bundle   # "Build the app": the smoke test drives this debug build
```

The core tests need cargo-nextest (`cargo install cargo-nextest --locked` once). Without it `cargo test --workspace` runs the same tests one binary after another, slower.

## Step → local command

| Step in CI | Local command | Notes |
|---|---|---|
| `npm ci` | `npm ci` | A lockfile mismatch fails here. |
| Build the app | `npx tauri build --debug --no-bundle` | Rust or TypeScript build error. |
| Core tests | `cargo nextest run --workspace --no-fail-fast` | One test: `cargo nextest run --workspace <test name>`. `.config/nextest.toml` sets `retries = 0` on purpose: never add retries. |
| Typecheck the UI | `npm run typecheck` | |
| Check the design tokens | `npm run test:design` | A literal value outside the tokens file (see `DESIGN.md`). |
| Test the UI's DOM-free modules | `npm run test:ui` | The `*.test.ts` beside the modules of `ui/src` that need no DOM (ADR-0014). One file: `node --test ui/src/<module>.test.ts`. |
| Test the smoke test's helpers | `npm run test:e2e-helpers` | |
| Smoke test (Windows) | `npm run test:e2e` | After the debug build. One case: `$env:GIKLI_E2E_FILTER = '<filter>'; npm run test:e2e`, then `Remove-Item Env:GIKLI_E2E_FILTER`. |
| Smoke test (Linux) | `npm run test:e2e:linux -- --filter '<filter>' --runs 3` | In the CI image, through WSL with Docker on Windows. `-- --help` lists its options. Output in `e2e/.output/linux-smoke/run-<n>`. |
| Linux (minimum git) smoke | `npm run test:e2e:linux -- --minimum-git` | |
| A `.github/scripts` test | `bash .github/scripts/<name>.test.sh` | |
| Check the release tag | `bash .github/scripts/release-version.sh <tag>` | The tag's version must match `Cargo.toml`, `package.json` and `package-lock.json`. |
| Choose the jobs | `printf '%s\n' Windows "Windows (minimum git)" macOS "Linux (latest git)" "Linux (minimum git)" \| bash .github/scripts/ci-jobs.sh <runs> "<jobs>"` | Only fails on bad `smoke-runs` or `smoke-jobs` inputs. |

The smoke filter must take every case the failing case builds on. How to write it is in `docs/agents/issue-tracker.md`, "Asking for a measuring run".

**Never write the WebView2 DevTools policy** that the Windows smoke step writes to `HKLM`. It is machine-wide, it is there only for the CI runner (issue #54), and it would leave a port open on this machine. `npm run test:e2e` works here without it.

## Jobs against the minimum git

`Windows (minimum git)` and `Linux (minimum git)` run the core tests against the oldest git gikli supports. When only these fail, the cause is usually git's output or behaviour changing between versions (#235).

```sh
bash .github/scripts/minimum-git-version.sh   # prints MINIMUM_GIT_VERSION, e.g. 2.34.0
```

On Windows, reproduce as the CI step does: download `PortableGit-<version>-64-bit.7z.exe` from git-for-windows' release `v<version>.windows.1` into a temporary folder **outside the repository**, extract it, put its `cmd` folder first on `PATH` in this shell only, set `GIKLI_EXPECTED_GIT_VERSION=<version>`, check `git --version`, and run the core tests. Do not run the smoke test from Git Bash: its own git goes first on the PATH.

## What does not reproduce here

Say so in the report, and let CI verify the fix instead of guessing:

- **macOS** (`macOS` job): no macOS machine here. The smoke test never runs there anyway.
- **Linux core tests** (`Linux (latest git)` and `Linux (minimum git)`, step "Core tests"): `test:e2e:linux` runs only the smoke test. A path difference on Unix, as `std::path::absolute` keeping `..` (#289), shows here.
- **Runner and image problems:** "Look for the CI image", "Build the CI image", the CI image workflow, a missing `cargo-nextest` or minimum git in the image (the error says to run `gh workflow run ci-image.yml`), GHCR login, a download that failed, a timeout. These are infrastructure: report them, do not change code for them.

To let CI verify: push one candidate fix to the pull request's branch and wait for the check. At most 2 CI attempts per failure, then stop and report. For a smoke case that fails now and then, ask for a measuring run instead (`docs/agents/issue-tracker.md`):

```sh
gh workflow run ci.yml --repo samfaina/gikli --ref <branch> -f smoke-runs=10 -f smoke-jobs="Linux (latest git)" -f smoke-filter="<filter>"
```

## Evidence CI keeps

A failed smoke step uploads its screenshots and WebDriver logs:

```sh
gh run download <run-id> --repo samfaina/gikli -n "smoke-test-output-Linux (latest git)"
```

The artifact is named `smoke-test-output-<job name>`.

## Never

- Skip, disable or retry a test, or loosen a check, to make CI pass.
- Edit a workflow under `.github/workflows/` to make a failure go away.
- Push to `main`.
