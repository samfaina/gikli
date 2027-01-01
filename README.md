# gikli

A standalone desktop Git client for Windows, macOS and Linux. See `GLOSSARY.md` for the domain
terms, `docs/adr/` for the architecture and `docs/product-decisions.md` for settled behavior.

## Layout

- `crates/gikli-core`: the core. It runs the user's git (ADR-0001) and exposes the application
  interface, `Gikli`: the commands the UI sends and the events it listens to.
- `crates/gikli-acceptance`: the test harness and the tests. Tests drive `Gikli` and check every
  outcome a second way with plain git, in throwaway repositories and local bare remotes. The
  real git runs in every test except the installation and version checks and the few others
  [ADR-0006](docs/adr/0006-real-git-in-tests-except-installation-checks.md) lists, which use a
  stand-in (`fake-git`). Tests of WSL itself run on Windows with WSL and a git inside it,
  and skip elsewhere. Tests of a machine where gikli cannot read git's trace set `GIKLI_NO_TRACE_READER`,
  as nothing else makes that happen on demand. Tests of dubious ownership play
  another owner with git's own `GIT_TEST_ASSUME_DIFFERENT_OWNER`, and skip on a git that does
  not check ownership, such as 2.34.0. Tests of long paths run only on Windows. Tests of
  credentials use a local HTTP server that requires them, in front of git's own `git http-backend`.
  A test cannot count on an SSH server, so tests of ssh prompts and host keys use a stand-in for
  ssh that asks and reports in OpenSSH's words; the signing test runs the real `ssh-keygen`.
  One test lives in `crates/gikli-core/src/watch.rs` instead and runs no git: that a burst without
  a pause is announced once, since real files cannot make a burst whose timing does not depend on
  the machine.
  The test of the log's speed, `log_performance.rs`, generates a history of 300,000 commits with
  `git fast-import`, reports how long each page took and checks what the pages show.
  `go_to_performance.rs` does the same for going to a commit that the log, filtered by a branch
  or searched for a text, does not show. They check their budgets only when `GIKLI_CHECK_BUDGETS`
  is set, as `npm run test:performance` sets it, so a loaded machine does not fail the suite.
- `src-tauri`: the Tauri 2 shell. Each core command is a Tauri command that forwards to `Gikli`,
  and core events reach the UI as `gikli://event`. The shell adds only `startup_folder`, the
  folder to open at launch. The app is also its own askpass program: when git or ssh start it to
  ask the user something, it passes the question to the running app and exits.
- `ui`: the TypeScript UI. Every string it shows is in `ui/src/strings/en.ts`, and the theme
  follows the operating system's light or dark setting. It has no unit tests against the DOM:
  [ADR-0014](docs/adr/0014-the-ui-is-tested-through-the-core-the-app-and-dom-free-modules.md)
  says where each behaviour of the UI is tested, in the core, in a DOM-free module of `ui/src`
  or in the smoke test.
- `e2e`: the end-to-end smoke test, which launches the app through WebDriver and checks, case by
  case, what the user sees.

## Requirements

- Rust (stable) and Node.js 20 or newer.
- git 2.34 or newer on the PATH. The tests need it there; the app also takes a path to git in
  its settings, or on Windows the git inside WSL.
- The Tauri prerequisites for your platform (<https://v2.tauri.app/start/prerequisites/>):
  WebView2 on Windows (preinstalled on Windows 11), Xcode Command Line Tools on macOS, and on
  Linux `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `librsvg2-dev` and `libayatana-appindicator3-dev`
  or their equivalents.

## Commands

```sh
npm install
npm run dev             # run the app with the UI hot-reloading
npm run build           # build the app for this platform
cargo test --workspace  # core tests, all but one through the application interface
cargo nextest run --workspace # the core tests as CI runs them, with cargo-nextest (.config/nextest.toml)
npm run typecheck       # typecheck the UI
npm run test:ui         # tests of the UI's DOM-free modules, such as where a modal form starts (ADR-0014)
npm run test:e2e-helpers # tests of the smoke test's own helpers, such as how it attaches on Windows CI
npm run test:e2e        # smoke test: builds the app, launches it and runs each case
npm test                # all of the above checks
npm run test:performance # the two tests of speed, checking their budgets
```

The smoke test needs `tauri-driver` (`cargo install tauri-driver --locked`). On Windows it
downloads the Microsoft Edge WebDriver that matches the installed WebView2 Runtime on first run. On Linux it
needs `webkit2gtk-driver` (WebKitWebDriver). tauri-driver does not support macOS, so there the
smoke test does not run.

`npm run test:e2e:linux` runs the smoke test as CI's Linux (latest git) job does, in the CI image,
with Docker. On Windows it runs in WSL, which needs Docker inside WSL. It takes the working tree as
it is, uncommitted changes too, and `npm run test:e2e:linux -- --help` lists its options: a filter
of the cases, a number of runs in a row, and the minimum git. The pull request gate runs on Windows
only, so this is the way to see a change on Linux, in WebKitGTK or in the core, before `main` runs it. The
first run builds everything (about 5 minutes); later runs rebuild only what changed.

CI builds the app and runs these checks in two tiers
([ADR-0008](docs/adr/0008-ci-in-two-tiers-linux-jobs-in-an-image.md)). A pull request against
`main` runs two jobs (`.github/workflows/pr.yml`), on Windows: one with the runner's preinstalled
git, and one against git 2.34, the oldest supported version. Every push to `main`
(`.github/workflows/ci.yml`) runs the checks on Windows, macOS and Linux, and once more on Windows
and on Linux against git 2.34. The Linux jobs run in the CI image (`.github/ci-image/Dockerfile`,
published to GHCR by `.github/workflows/ci-image.yml` weekly, by hand, and when a push to `main`
changes it), which holds their prerequisites and both gits. The smoke test runs on the latest git
jobs, Windows and Linux (latest git): on a pull request and on a push the minimum git jobs skip it,
as the core tests check that git, and macOS reports it as skipped. On Windows it runs without
tauri-driver, which cannot start a session on the GitHub-hosted runner (#54): a CI step opens a
WebView2 DevTools port with the `AdditionalBrowserArguments` policy for `gikli.exe` and names it in
`GIKLI_E2E_WEBVIEW2_DEBUG_PORT`, and with that variable set the smoke test launches the app itself
and attaches the Edge WebDriver to that port. The runner can be slow to start WebView2 on a job's
first launch (#155), so when the port does not answer within 60 s the smoke test stops the app and
launches it again, three times at most. Without the variable it goes through tauri-driver.

With `GIKLI_E2E_OUTPUT` set to a folder, the smoke test writes its WebDriver logs there instead of
to the terminal, and a screenshot of each case that fails. CI sets it, and keeps the folder as an
artifact of a job whose smoke test failed. CI can also be run by hand (`gh workflow run ci.yml
--ref <branch>`), to measure how often the smoke test fails on Linux and Windows: each Linux and
Windows job then runs it the number of times its `smoke-runs` input asks for (20 by default), in a
row, and says how many of those runs failed.

To open a folder at startup, pass it as the first argument (`gikli <folder>`) or set
`GIKLI_PROJECT_FOLDER`. One gikli runs per config folder (below): launched again while it runs,
gikli hands that folder, resolved against the directory it was launched from, to the running one,
which opens it in a tab as Open Folder… does, brings its window to the front and exits. Launched
again with no folder, it only brings the running window to the front. When the running gikli does
not answer within 10 s, the later launch exits and says why on its error output; the Windows release
build, which has none of its own, says it on the console of the process that launched it, or else in
a dialog.

gikli keeps its settings (`settings.json`) and its Projects (`projects.json`) in the app's config
folder (on Windows, `%APPDATA%\dev.gikli.app`). To keep them somewhere else, set
`GIKLI_CONFIG_FOLDER`; a relative path resolves against the current directory, and the folder is
created on the first save. The smoke test sets it to a folder inside its sandbox, so a run starts
from default settings and no Projects and leaves the developer's own untouched, and runs beside the
developer's own gikli, as launches on different config folders never meet.

With `GIKLI_NO_ACTIVATE=1`, the window of gikli on Windows never takes the foreground by itself, so
the keys typed in another application stay there, and a game in full screen does not lose it either:
the window opens where it would have, behind the others and without being activated, and a later
launch on the same config folder hands its folder over and leaves the window as it is, also when it
is minimized. What counts there is the variable of the running gikli. A click, Alt+Tab and the
taskbar still activate the window. Any other value is as none, and on Linux and macOS it does
nothing. The dialogs in which a release build says what went wrong as it started can still come to
the front. The smoke test and `npm run screenshots` set the variable for every gikli they start, and
`.claude/settings.json` for the ones an agent starts.

## Releasing

A release is an annotated tag `vX.Y.Z` on a commit of `main`, which CI publishes as a GitHub
pre-release once the full matrix passes on it
([ADR-0009](docs/adr/0009-releases-are-tags-on-main-gated-by-the-full-matrix.md)). While gikli is
in 0.x, raise the minor when the release brings new features and the patch when it brings only
fixes; every 0.x release is a pre-release. The first is `v0.1.0`.

1. Open a pull request titled "Release vX.Y.Z" that sets the version to `X.Y.Z` in the
   `[workspace.package]` section of `Cargo.toml`, in `package.json` and in both entries for the
   root package in `package-lock.json` (`npm install` updates the lockfile after `package.json`).
   `.github/scripts/release-version.sh vX.Y.Z` checks the three files before you tag.
2. Merge it, wait for its run of the CI workflow on `main` to pass (it also makes sure of the
   Linux jobs' CI image), and tag the commit it left on `main`:

   ```sh
   git tag -a vX.Y.Z -m "gikli X.Y.Z" <sha>
   git push origin vX.Y.Z
   ```

3. The tag's run of the CI workflow checks that the commit is in `main`'s history and that the
   tag's version is the one the three files carry, runs the same jobs as a push to `main`, and
   then creates the Release, marked as a pre-release, with GitHub's generated notes.

When that run is red, nothing is published, and the tag stays. If a job failed for a reason
outside the change, such as the network, re-run it from the run's page. Otherwise delete the tag
(`git push origin :refs/tags/vX.Y.Z` and `git tag -d vX.Y.Z`), fix the cause on `main`, and
tag the fixed commit again: nothing was published under that version, so it can stay the same.
