# Screenshots of the UI

The UI after the redesign of `../BRIEF.md` (11/12/2026), taken again over every screen of `../current/`, which holds the UI before it, and over the screens the redesign added (marked *New* below). This is the set that `npm run screenshots` keeps up to date: a change to `ui/` takes the screenshots it touches again here, and the full visual review (`/ui-visual-review --full`) takes them all. What the review of the pairs found is under [Review against the UI before](#review-against-the-ui-before).

- **How they were taken:** a debug build (`tauri build --debug --no-bundle`) on Windows 11 (WebView2), driven with Playwright over CDP. The viewport is 1440×900 at 1×.
- **Themes:** every screen is taken in light (`.light.png`) and in dark (`.dark.png`). The app follows the system theme. Here the theme was forced with `prefers-color-scheme`. A few screens are also taken with Windows' forced-colors mode emulated (`forced-colors: active`), in each theme: `.forced-colors-light.png` and `.forced-colors-dark.png`.
- **Data:** sample repositories made for the purpose:
  - `acme-web`: branches, a merge, tags, a remote with one commit the local branch lacks and two it has that the remote lacks, a stash and local changes.
  - `conflict-demo`: a merge and a rebase that stop on conflicts.
  - `workspace`: a Project with three Repositories.
  - `acme-docs`: a checkout blocked by a local change, of a branch with a twin on the same commit, whose checkouts a hook holds while the steps ask it to.
  - `long-history`: a branch forked from the second of 36 commits, whose edge the log cuts short, and a remote to fetch it shallow from.
  - `acme-shop`: a merged branch and its remote one, a stash that conflicts with the commit after it, and an untracked file that another branch tracks.
  - `acme-catalog`: files of every status, among them moved ones and long paths, in a merge stopped on two conflicts, in a commit to push and in a stash.
  - `acme-platform`: a branch of 240 commits whose rebase stops at the 87th on two conflicts, with branch names of 80 characters and a file at a long path.
  - `acme-releases`: merges of every kind the graph of the Log draws: HEAD on one, one of three parents and two on neighbouring lanes, of branches deleted since or kept.
  - `acme-orders`: twenty-one stashes, among them one of 45 files, one of a long message and long paths on a branch with a long name, one with no message and one with a file git did not track.
  - `acme-storefront-web-and-mobile-clients` (`wide names`): a Project of two Repositories, one of a name longer than the Project tab shows, with a branch that conflicts with `main`.
  - `new-app`: a Repository with no commit, no remote and no change, to which the steps add a first commit and then a file still in no commit.
  - `acme-wsl`: a Repository inside the default WSL distribution, made with the git there, whose `post-checkout` hook waits on a file, so that a checkout of `feature/faq` runs until the steps let it go. gikli cannot cancel what git does inside WSL. It lives in `/tmp/gikli-screenshots` of the distribution and is removed at the end of the run.
- **Not in the screenshots:** the system's native dialogs (Open Folder…, New Repository…, Browse…).

## Taking the set again

One command takes every screenshot below, light and dark, into the folder given to it:

```sh
npm run screenshots -- docs/design/after
```

- It runs on Windows only. Playwright reaches the app through WebView2's DevTools (CDP).
- It creates the sample repositories again in `<cargo target dir>/demo`, which is `target/demo` in a plain checkout. It deletes whatever that folder held before.
- It builds the app with `tauri build --debug --no-bundle`. Then it opens the app once for each Project, and several times for `acme-web`, one for each part of the UI: no Project, `acme-web-changes`, `acme-web-window` (the Project tab, Clone, Settings and the Operation Log), `acme-web-branch-selector`, `acme-web-diff`, `acme-web-log`, `acme-web-log-filters` (the Branches pane, the search and Go to), `acme-web-log-refs`, `acme-web-branch-actions`, `acme-web-file-history`, `acme-web-stashes`, `acme-web-pull-push-checkout`, `acme-web-commit`, `acme-web-progress`, `conflict-demo`, `acme-platform`, `workspace`, `acme-docs`, `acme-wsl`, `long-history`, with no folder given the tabs a last close left open (one of them a folder that is gone), `acme-shop`, `acme-catalog`, `acme-orders`, `acme-releases`, `new-app`, and `acme-shop` again as a folder that belongs to someone else (`untrusted folder`), and `wide names`. Each launch gets its own settings folder and its own WebView2 profile, so a gikli you already have open is left alone. Each launch on `acme-web` makes it and its remote again first, so that it runs alone with `--only`.
- No gikli it opens takes the foreground (`GIKLI_NO_ACTIVATE=1`): its window shows behind the others, and the keys typed in another application stay there.
- Every gikli it opens, the later launches included, has its temporary folder (`TEMP` and `TMP`) among the samples, in `<cargo target dir>/demo/sandbox/temp`. gikli runs `git --version` in the temporary folder and the Operation Log shows where, and the one Windows gives is in your home folder, whose name is usually yours.
- No screenshot shows your home folder, as the repository is public. Before it writes one, the command looks for that path in the text of the page, scrolled out of view or not, and in the values of its fields, whatever its case and its separators. If it is there, the command stops and names the screenshot, and writes neither it nor a `failed-` one. When the checkout is in your home folder, every path of the samples is too: move cargo's target folder out of it, with `CARGO_TARGET_DIR` or `build.target-dir` in cargo's configuration. Otherwise look for what else the page shows from there, such as a git installed in it, which the screenshots of Settings show. `e2e/screenshots/home-folder.js` holds the search.
- The window is 1440×900 at 1×. The theme is forced with `prefers-color-scheme`.
- The app takes the window as not in front, whatever it is, so that no news folds between two screenshots. The steps that show it folded have the app take it as in front.
- Pass `--no-build` to reuse the debug build that is already there. This makes it quicker to run again while you change the steps.
- Pass `--only=<name>` (a launch's name: `acme-web-log`, `acme-docs`, …) to take only the screenshots of that launch, which is quicker still while you change its steps.
- Pass `--scenes=<name>[,<name>…]` to take only the screenshots of those names, without their theme (`--scenes=30-log,54-push-dialog`): each in all its themes, and no other file. A name that several steps share, as a screen also taken with forced colors, takes all of them. Only the launches that hold one are opened. In each, the steps run in order up to the last one chosen, as each starts where the one before it left the app: a late screenshot still takes the time of the steps before it. A name that no step has stops the command before it builds the app. It does not go with `--only`.
- It needs WSL with git in its default distribution, for `acme-wsl`: without them it stops there, before that launch, and says so.
- `e2e/screenshots/scenes.js` holds the steps that bring the app to each screenshot, in the order taken. They find elements by `data-testid`. When the UI moves a control, only the way to reach it there changes.
- If a step fails, the command stops and names that step. It also leaves `failed-<screenshot>.png` in the folder, showing where the app was, unless the page shows your home folder.
- The samples are the same on every run: commits, dates and, in one time zone, hashes, since the dates are written in local time. The paths are those of the checkout where the command ran. The hashes and the stash date differ from the set in `../current/`, most of which was taken before the command existed.
- `e2e/screenshots/scenes.test.js` checks that the steps take every screenshot of this folder and that this folder holds every screenshot of `../current/`.

## Bands of the changes (#568)

| Screenshot | What it shows |
|---|---|
| `01-changes-partly-ticked` | *New.* One file of the Active changelist unticked: its band says how many of its files the commit takes |
| `69-changes-long-path-800` | *New.* A Repository at a long path in a window 800 px wide: at the foot of the card, its folders are cut from their start and its name shows whole |
| `70-clean-empty-changelists` | *New.* Three empty Changelists, each with its band, No files and its actions; what says there are no changes is under them |
| `70-clean-ignored-files` | *New.* No changes, with the ignored files shown: what says there are none stays, over their group |
| `70-long-changelist-scrolled` | *New.* Inside a long Changelist with a comment, scrolled: its band stays at the top of the card |
| `70-long-changelist-row-focused` | *New.* The same once Shift+Tab reached a row scrolled past: it came into view under the band |

## Reading the Log and a file history (#584)

| Screenshot | What it shows |
|---|---|
| `98-log-first-read` | *New.* The first read of the Log, held: the band, and the words in the middle of the card |
| `98-log-reading-search` | *New.* A search over the commits of before, its read held: they turn grey but for the plate of the lead, under the band and the sign |
| `98-log-reading-search.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: the sign has an edge, and the band shows in system colors |
| `98-log-reading-search-long-800` | *New.* A search too long for the sign, at 800 px: it is cut with an ellipsis, and the rest of the words stay whole |
| `98-log-no-match-yet` | *New.* A search with nothing found so far: the band, and the words in the middle of the card |
| `98-file-history-first-read` | *New.* The first read of a file history, held: the band at the top of the card, and the words in its middle |
| `98-file-history-reading` | *New.* Refresh in a file history, its read held: the revisions keep their colours, under the band and the sign |
| `98-file-history-reading-branch` | *New.* Another branch chosen in a file history, its read held: the revisions of before turn grey but for the plate of the lead |

## Startup and Project

| Screenshot | What it shows |
|---|---|
| `00-no-project` | The window with no Project open: the welcome screen alone, with no strip of Project tabs and no + |
| `00-no-project-git-missing` | *New.* The same with a git that cannot be used: the warning at the top of the window, 8 px from its edge, where the strip would be (#467), a card with its tone in its icon (#529), and Open Settings under it (#530) |
| `92-project-tabs` | *New.* Three Project tabs, two of them clones: the one in view, and `workspace` marked for its uncommitted changes (a ring). The spinner of a running operation shows in `85-clone-running` and `86-dialog-checkout-held` |
| `92-project-tabs.forced-colors-light`, `.forced-colors-dark` | *New.* The same tabs with Windows' forced-colors mode emulated (`forced-colors: active`, in each theme): the cards, the capsule of the Navigation bar and the tab in view keep an edge although the mode drops every shadow, the Changes item is filled with `Highlight` and the tab in view outlined in it (#424) |
| `92-project-log.forced-colors-light`, `.forced-colors-dark` | *New.* The Log of that Project in the same mode: its three cards keep their edge and the Log item is the one filled (#424) |
| `92-add-project-menu` | *New.* The + at the end of the tabs, open: Open Folder…, Clone… and New Repository… |
| `93-add-project-menu-recent` | *New.* The + once the tabs of the two clones closed: they head the menu as Recent Projects, newest first, above its three actions, the focus on the first; `workspace`, open in its tab, is not among them |
| `93-add-project-menu-recent-tooltip` | *New.* The pointer on a Recent Project of that menu, its path cut: the tooltip goes beside the whole menu, not over it, with the name of the Project first and its folders under it (#576) |
| `93-add-project-menu-least-size` | *New.* The same menu with the window at its least size: under the + (#471) |
| `93-add-project-menu-least-size-tooltip` | *New.* The same at the least size, with no room beside the menu: the tooltip goes under the whole menu (#576) |
| `94-welcome-recent-projects` | *New.* The welcome screen once the last tab closed: the three Projects as Recent Projects, in a card above the three ways to open one |
| `94-welcome-least-size` | *New.* The welcome screen in a window of the least size: its three cards side by side (#562) |
| `95-recent-project-gone` | *New.* A Recent Project whose folder was deleted, chosen on the welcome screen: why it does not open, with Remove from Recent Projects under it |
| `96-recent-project-removed` | *New.* The same once Remove from Recent Projects was chosen: a plain note in place of the error, and the entry gone from the list |
| `97-project-not-opened` | *New.* A start with no folder given, after a close with two tabs open: acme-web, opened at once out of view, marks its changes; the second, in front, a Project whose folder is gone, keeps its tab with the dot, and says why it did not open, with Try Again |
| `97-start-waiting` | *New.* A start that takes long, the Projects to reopen still opening: with no tab yet, the welcome screen shows, with no strip of Project tabs (#467) |
| `97-start-waiting-tab` | *New.* The same start once the tab that was not in front has opened: it shows in the strip, and the welcome screen stays until the one in front does (#467) |
| `98-project-handed-over-not-opened` | *New.* gikli launched again with a folder that is gone, on the same config folder, while the Operation Log shows: the Operation Log gives way, and why the folder does not open shows on the welcome screen, as for Open Folder… |
| `99-project-tabs-same-name` | *New.* Three Project tabs opened from the welcome screen, two in folders named `acme-web`: both show their parent folder (`mirror\acme-web`, `projects\acme-web`) and `conflict-demo` keeps its folder name alone |
| `99-project-tabs-long-name` | *New.* A third `acme-web`, under a parent folder whose name is too long for its tab: the parent folders narrow with an ellipsis and the folder name stays whole and in view |
| `99-project-tabs-overflow` | *New.* Twelve Projects open in a window of the least size, the row scrolled to its start: it fades at its end, where it cuts tabs off, and the button before the + says how many it hides, with no dot since none of them needs attention |
| `99-project-tabs-overflow-attention` | *New.* The row scrolled between its ends, which hides `conflict-demo`, whose merge is in progress: it fades at both edges, and the button carries the dot of the tab it hides |
| `99-tab-overflow-menu` | *New.* The menu of every open Project, opened from that button: the tab in view checked and in strong type, each row with the marker of its tab |
| `98-project-handed-over` | *New.* gikli launched again with `long-history` on the same config folder, from the welcome screen: the running window opens it in a tab, as Open Folder… does, and the later launch exits |
| `09-clone-form-empty` | The clone form, empty |
| `10-clone-form` | The clone form with a URL (HTTPS/SSH) |
| `11-settings`, `11-settings-git-tested` | Settings over the Project's views, and the result of testing the git path |
| `11-settings-disabled-tick.forced-colors-light`, `.forced-colors-dark` | *New.* Settings with forced colors emulated and Show the push dialog off: the setting under it, ticked and disabled, shows its edge and its check in `GrayText`, and the box above it is empty (#519) |
| `11-settings-tooltip-dismissed` | *New.* Settings still in view after Escape hid the tooltip of the back arrow of Settings, the focus on that button (#341) |
| `11-settings-git-missing` | The result of testing a path where there is no git |
| `11-settings-git-path-unsaved` | A path to git typed and not saved, kept when the user leaves Settings and comes back |
| `11-settings-no-project` | Settings with no Project tab open |
| `11-settings-save-failed` | A setting that could not be saved, as the settings file is read-only: the error under the header of Settings |
| `11-settings-message-tones.forced-colors-light`, `.forced-colors-dark` | *New.* A message in place of each tone with forced colors emulated: a setting that could not be saved, under the header, and in the card a git that cannot be used and one that can. Each keeps an edge and its icon (#530) |
| `11-settings-least-size` | *New.* Settings in a window of the least size (#562) |
| `12-operation-log` | The operation log (the git commands run), over the Project's views |
| `12-operation-log-no-project` | The operation log with no Project tab open |
| `12-operation-log-least-size` | *New.* The Operation Log's header at the least size: Clear and Soft wrap as capsules and the Project filter after them, on one line (#513) |
| `12-operation-log-filtered` | *New.* The operation log over three open Projects, narrowed to `conflict-demo` with the filter after the capsules of its header: only its commands show, the select has the `accent-wash` fill and the accent funnel, and Clear, an eraser, says Clear All in its tooltip (#303, #513) |
| `12-operation-log-filtered-same-name` | *New.* The same narrowed to the `acme-web` that shares its name with another open Project: its option says its whole path, ending in an ellipsis in the select (#303) |
| `12-operation-log-filtered-empty` | *New.* Clear All with that Project still chosen: the whole log is empty, and the middle of the card says there are no git commands of the Project, naming it, and to choose All Projects to see every command (#303, #526) |
| `12-operation-log-filter-list` | *New.* The list of that filter, open under it, drawn by gikli as its menus are: the Project chosen with Lucide's check and in strong type, a path longer than the list ending in an ellipsis (#469) |
| `12-operation-log-filter-list.forced-colors-light`, `.forced-colors-dark` | *New.* The same list with forced colors emulated: it keeps an edge, and the option in focus is filled with `Highlight` (#469) |
| `80-project-repositories-not-added` | A Project with Repositories found but not added, in the open Repository selector |
| `80-repository-selector-least-size` | *New.* The list of the Repository selector with the window at its least size: under its button, whole inside the window (#471) |
| `80-log-no-repository` | *New.* The Log of a Project with no Repository added: the header keeps the title, the tab keeps the Repository selector, and one card as high as the view says to add one from the selector (#526) |
| `80-stashes-no-repository` | *New.* The Stashes of that Project, the same (#526) |
| `81-stashes-one-added` | *New.* The first Repository added from the Stashes: they open on it, in the place of that card (#526) |
| `81-project-one-added` | One added and two still waiting |
| `82-project-several-repositories` (+ `-full`, the whole page) | Several Repositories added: the one the Repository selector chose in view, and the Status area of that one alone. Before the redesign they were stacked in one page that scrolled, which `-full` showed whole; now the page does not scroll, so `-full` is the same as the window |
| `82-project-log-filtered` | *New.* The Log of the Project of several Repositories with a branch picked: the mark beside the title (#548) |
| `82-project-log-filtered-960` | *New.* The same in a window 960 by 640 (#548) |
| `82-project-other-repository` | Another Repository of the Project in view: the view header stays where it was |
| `82-repository-selector-summary` | *New.* Shared-ui runs a long operation (a checkout waiting on its hook), mobile-app has a merge in progress and api, in view, has uncommitted changes: the closed Repository selector shows the spinner of the first of those out of view, after api's name, and says nothing of api's own changes (#294) |
| `82-repository-selector-counts` | *New.* A Repository found in the Project's folder and one no longer valid, beside the spinner: the two counts, the found one in the accent, the other in the warning tone with its triangle-alert, the same height with their numbers on one line (#294) |
| `82-repository-selector-markers`, `.forced-colors-light`, `.forced-colors-dark` | *New.* The list of the same Project, open: each Repository ends with the marker it would give a tab (api's ring, mobile-app's dot, shared-ui's spinner), above the groups of those found and no longer valid (#294). The x that takes out shared-ui waits for its operation, in the color of what is disabled (#580) |
| `82-repository-selector-markers-updated` | *New.* The same list, open, once the operation was cancelled from the core with no click in the list: shared-ui's spinner became its ring and the button's marker the dot of mobile-app's merge, with no reopening (#294) |
| `82-repository-selector-groups`, `.forced-colors-light`, `.forced-colors-dark` | *New.* The list with every group: Add and Remove as default buttons in one column, and the icon buttons that ignore, offer again and take out of the Project in another, the focus on the last (#580) |
| `82-repository-selector-operation` | *New.* The list closed, with the operation over: the button marks the Operation in progress of mobile-app with a dot (#294) |
| `82-repository-selector-changes` | *New.* The merge aborted: the button marks shared-ui's uncommitted changes with a ring (#294) |
| `99-repository-tab-found` | *New.* The Repository selector in the Project tab, between the name of the Project and the close button, after a hairline: both names too long for their most, and the count of the Repository found and not added (#559) |
| `99-repository-tab-tooltip` | *New.* The tooltip of the selector, which says the whole name of the Repository (#559) |
| `99-repository-tab-focused`, `.forced-colors-light`, `.forced-colors-dark` | *New.* The keyboard's focus on the selector, a stop of its own after the tab; with forced colors the hairline stays (#559) |
| `99-repository-tab-merge`, `-log` | *New.* A merge half done at 800 × 520, in Changes and in the Log: no header holds a selector, so the banner fits beside the title (#559) |
| `99-repository-tab-least-size` | *New.* One tab in the window at its least size: it takes what the row needs, the name of the Project and that of the Repository cut, the selector and the close button whole (#559) |
| `99-repository-tab-row-full` | *New.* The row full at the least size: the tab in view whole with its selector, the others narrowed before it, and the button of those hidden (#559) |
| `99-repository-tab-other-in-view` | *New.* Another tab in view: the one with the selector gives it up and shows its Project alone, so the row holds every tab again (#559) |
| `99-repository-tab-counts-least-size` | *New.* The least room the names get: the row full at the least size, a long name in view and a count of each kind: the name of the Repository keeps a few characters (#559) |
| `82-project-notification` | *New.* A notification in a Project of several Repositories: it names its Repository, `api`, by its path in the Project's folder, where in a Project of one (`43`, `72`) it names none |
| `83-git-prompt` | git asking the user something (askpass: a password), its title naming the Project it comes from, as a Repository of the workspace asks |
| `84-commit-identity-form` | A commit with no name or email configured |
| `85-clone-running` | A long operation under way (a clone waiting on a hook), with progress and Cancel |
| `85-clone-prompt` | A clone's hook asking for a passphrase: the Prompt's title names the folder the clone goes into, over its tab |
| `85-clone-failed` | *New.* The tab of a clone that failed: why, then Close Tab and the filled Edit and Try Again at the bottom right, the focus on it |
| `85-clone-failed-narrow` | *New.* The same tab in a window of the least size: the Folder and the URL break only after a `\` or a `/`, each line ending on a whole folder name (#287) |
| `85-clone-edit-form` | *New.* Edit and Try Again chosen: the clone form filled with the failed clone's URL and folder, over its tab |
| `85-clone-cancelled` | *New.* The tab of a clone the user cancelled before git had anything to check out: no error, the same two actions |
| `86-progress-no-tab` | *New.* No tab open: the welcome screen, and the row of the foot, kept with only its right part, showing an operation no tab shows (made up, so that it reports a percent) |
| `86-progress-one-percent` | *New.* One operation at the right end of the Status area's row, with a percent, a phase and a long name: the words end in an ellipsis and are a button, and the percent, the bar and Cancel keep their places. Made up, as no sample operation reports a percent |
| `86-progress-hook` | *New.* The same operation waiting on a hook, which is part of the words' button |
| `86-progress-hook-least-size` | *New.* The same at 800 × 520: the hook takes the place of the words (#562) |
| `86-progress-not-cancellable` | *New.* An operation that cannot be cancelled, as one inside WSL: no Cancel |
| `86-progress-several-list` | *New.* Three operations, the tab's and the window's: "3 operations running" with one bar, and the list they open over the views, with one row for each. One waits on a hook and one cannot be cancelled, and their bars form one column |
| `86-progress-ended-held` | *New.* An operation that ended within its least time: "…: ended", its bar standing still and with no Cancel. The step makes the least time longer, so that both themes are taken before it leaves |
| `86-progress-over-settings` | *New.* Settings with an operation no tab shows: the row of the foot stays with only its right part, and Settings' card is 32 px shorter than it was |
| `86-dialog-checkout-held` | A dialog whose action runs: the blocked checkout dialog, its checkout held by a hook, with the line the dialog keeps above its actions saying what runs: the hook it waits on takes the place of the words, and the operation's Cancel is the live one while the dialog's own looks disabled, as two Escapes left it |
| `86-progress-dialog-list` | *New.* A fetch that reports its progress as a percent beside the held checkout, in the dialog that holds the window: its line says "2 operations running" with one bar, and the list it opens, inside the dialog, has one row for each, the bars in one column. No sample operation reports a percent, so the step sends the page the events of the fetch |
| `86-operation-strip-cancelling` | *New.* The fetch's Cancel in that list pressed with the keyboard: it looks disabled while it waits and keeps the focus, its ring around it (#508) |
| `86-close-tab-question` | *New.* The question on closing a tab while an operation runs in its Project: Keep Tab, or Cancel Operation and Close |
| `86-closing-tab-checkout-held` | A tab closing, its operations cancelled: the blocked checkout dialog, whose checkout already ended, still says that it runs |
| `86-close-tab-question-wsl` | *New.* The question on closing a tab while a checkout that cannot be cancelled runs, as git runs inside WSL: Close Tab, a default button, leaves it running, and Keep Tab is the filled primary |
| `86-close-tab-question-wsl-mixed` | *New.* The same with an operation that can be cancelled beside it: Close Tab is the filled danger, as it cancels that one, and the list marks the one that cannot be cancelled. No real Project has both, as its git runs all inside WSL or all on this machine, so the step sends the page the event of the second operation |
| `86-close-window-question-wsl` | *New.* The question while the window closes: it says the checkout goes on inside WSL after gikli closes, and nothing will show when it ends |
| `86-progress-wsl-checkout-left` | *New.* Close Tab chosen: the welcome screen, and the checkout still running at the right of the row of the foot, which stays with only its right part, with no Cancel and its Repository named by its whole path |
| `86-progress-window-list-narrow` | *New.* The window's own operations in a window of the least size, with an operation in a Repository under a long path, which the list they open names by its whole path: it breaks only after a separator (#287) |
| `86-close-gikli-question` | *New.* The window closing with no tab left and the checkout in the window's own operations: Close gikli? asks once more, with Keep Window as the filled primary |
| `86-close-gikli-question-narrow` | *New.* The question on closing the window, in a window of the least size, which lists the window's own operations by their whole paths: each breaks only after a separator (#287) |
| `87-close-tab-question-again` | The question on closing a tab, back because another checkout started in the closing tab |
| `88-kept-tab-checkout-cancelled` | The tab kept: its checkout, cancelled in its post-checkout hook once HEAD moved, is done, and a notification says the hook did not finish |
| `89-hook-failed-notification` | A checkout whose post-checkout hook failed once HEAD moved: done, with a notification that shows what git and the hook wrote |
| `89-hook-failed-notification-focused` | *New.* The block of what git and the hook wrote, reached with Tab, with the focus ring |
| `89-notices-least-size` | *New.* Two warnings with the window at its least size: the stack scrolls, the newest in view, and leaves a strip of the view (#529) |
| `89-blocked-checkout-refused` | *New.* The blocked checkout dialog's action refused while a checkout from the branch selector waits on its hook in the same Repository: the message says which operation runs, and the Operation strip has its Cancel (#312) |
| `89-commit-push-refused` | *New.* Commit and Push refused at its push, as a checkout took the Repository between the two and waits on its hook: the commit panel says the commit is made and why the push was not started (#312) |
| `89-closing-tab-commit-held` | *New.* A tab closing, its commit from the commit panel cancelled in its `pre-commit` hook and already ended: the panel shows no error yet, its Commit still disabled, until the tab goes or stays (#307) |

## Local changes and commit

| Screenshot | What it shows |
|---|---|
| `01-changes` | The main view: the active Changelist, Unversioned Files and the commit panel |
| `01-changes-every-status` | *New.* A file of every status at once, each with its sign before its path, and a moved and a copied one with where they came from (#521) |
| `01-changes-every-status.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: the signs in the colour of the text, told apart by their shapes (#521) |
| `01-changes-lead-moved` | *New.* A moved file as the lead, its sign, path and details in the colour of the card, and a deleted one selected with it (#521) |
| `01-changes-lead-moved.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: what both rows hold in `HighlightText` (#521) |
| `01-changes-lead-deleted` | *New.* A deleted file as the lead, still struck through (#521) |
| `01-changes-conflict-selected` | *New.* A file in conflict as the lead: its path at 600, in the colour of the card (#521) |
| `01-changes-ticked.forced-colors-light`, `.forced-colors-dark` | *New.* Changes with forced colors emulated and one file of the active Changelist unticked: the ticked boxes are filled with `Highlight` with their check, the box of the Changelist shows a dash, the unticked ones are empty, and the keyboard's focus ring goes around the box of `cart.ts` (#519) |
| `01-changes-fetch-tooltip` | *New.* Fetch all remotes in the header of Changes, an icon in the first capsule, focused by the keyboard: its tooltip says it fetches every remote of the Repository and prunes the remote branches gone from them |
| `01-changes-push-tooltip` | *New.* The pointer on Push…, an icon in the first capsule of Changes: its tooltip is its name, with the ellipsis, as no action in a view header shows a word (#513) |
| `01-changes-least-size` | *New.* The header of Changes at the window's least size (800 × 520): the title and its three capsules on one line, pinned at the right end (#513) |
| `01-changes-status-detached` | *New.* A detached HEAD: the Status area shows it as a bullet filled with `ink`, as the Log draws it, reading "Detached HEAD at" its short hash (#462) |
| `01-changes-status-long-branch` | *New.* A branch whose name is too long for its bullet: it ends in an ellipsis, and the line after it, "No upstream", stays in place (#462) |
| `01-changes-status-hover` | *New.* The bullet of that branch hovered: its fill steps from `ink-muted` to `ink`, and its tooltip names the whole branch (#462) |
| `01-changes-status-focus` | *New.* The same bullet focused by the keyboard: the 2 px accent ring around it, and its tooltip (#462) |
| `02-changes-flat` | The same list, not grouped by folder |
| `02-changes-every-status-flat` | *New.* The files of every status not grouped by folder: the folders of each path in the muted ink, its name in ink, and both in the colour of the card on the lead, a deleted file (#521) |
| `02-changes-every-status-least-size` | *New.* The same at the least size: the details are cut first, then the folders from their start, and the name last (#521) |
| `01-changes-long-path-tooltip` | *New.* The pointer on a file with a long path: its name in Body strong, which may break at a hyphen, its folders under it and its status at the foot (#576) |
| `01-changes-long-path-tooltip.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: the tooltip keeps an edge (#576) |
| `01-changes-renamed-tooltip` | *New.* The pointer on a renamed file: under its folders, its status and where it came from (#576) |
| `02-changes-multiple-selection` | *New.* Several changes selected at once, with one left out between them: the lead, the last one clicked, on a plate of ink (#520) |
| `02-changes-multiple-selection.forced-colors-light`, `.forced-colors-dark` | *New.* The same with Windows' forced-colors mode emulated: the selected rows filled with `Highlight`, their boxes and text in `HighlightText`, and a line inside the lead (#520) |
| `02-changes-block-across-folders` | *New.* Two files next to each other in different folders, selected: one block, the lead in it (#520) |
| `03-change-context-menu` | The context menu of a change |
| `03-change-context-menu-least-size` | *New.* The same menu with the window at its least size: whole inside the window (#471) |
| `04-move-to-changelist-form` | Moving to another Changelist |
| `05-rollback-form` | Confirming a Rollback |
| `05-rollback-form-every-status` | *New.* Rollback of files of several statuses, moved ones and long paths among them: each path whole, wrapping after a separator, its details after it (#521) |
| `06-unversioned-context-menu` | The menu of an unversioned file |
| `06-add-failed-index-lock` | *New.* Add to git that failed on a lock a git left behind: why, and Remove the Lock… under it, a default button (#522) |
| `06-remove-lock-question` | *New.* The question Remove the Lock… asks first: it loses nothing, so its action is a plain primary (#371) |
| `08-trust-folder-question` | *New.* The question Trust This Folder… asks first, in a Project whose folder belongs to someone else: a plain primary too (#371) |
| `07-new-changelist-form` | A new Changelist |
| `07-new-changelist-form-shortcut` | The tooltip of a form's primary action, which names its shortcut (Ctrl+Enter) |
| `07-rename-changelist-form` | *New.* Rename Changelist, open on Name with all its text selected (#347) |
| `07-comment-changelist-form` | *New.* Comment on a Changelist that has a comment of more lines than the field shows: nothing selected, the text scrolled to its end, where the caret is (the screenshots hide it) (#347) |
| `08-changes-ignored-files` | With the ignored files shown: Show ignored files, a toggle in the last capsule, pressed |
| `08-changes-toggle-pressed-tooltip` | *New.* The pointer on that pressed toggle: its tooltip says its name and that it is on, "Show ignored files on", as a pressed toggle says it without brackets (#513, #576) |
| `08-changes-comment-tooltip-least-size` | *New.* The pointer on a Changelist comment of 30 lines at the least size: the tooltip shows its first lines and how many are left out, inside the window (#576) |
| `08-project-tab-tooltip` | *New.* The pointer on a Project tab: the name of the folder first, the folders it is in under it, and what its marker says at the foot (#576) |
| `62-commit-warning-detached` | *New.* The warning before a commit on a detached HEAD: a message in place with the warning tone, with Cancel, then Commit Anyway, in a row under its text (#530), both default buttons (#522) |
| `62-commit-merge-leaves-out` | *New.* The files a merge commit would leave out, with their signs, a moved one among them (#521) |
| `62-commit-panel-message` | The commit panel with a message |
| `62-commit-panel-shortcut` | The tooltip of Commit, which names its shortcut (Ctrl+Enter) |
| `63-commit-panel-amend` | Amending the last commit |
| `63-commit-index-locked` | *New.* A commit that failed on a lock a git left behind, explained in the commit panel: what went wrong in strong type, what to do next, and Remove the Lock… under them (#530) |
| `63-commit-hook-failed` | *New.* A commit stopped by a failed pre-commit hook: what the hook wrote, longer than its block shows, in a block of its own under the message |
| `63-commit-hook-failed-focused` | *New.* The same block reached with Tab from the message, with the focus ring, and scrolled with Page Down |
| `64-staging-mode` | Staging mode (Staged / Unstaged) in place of Changelists |
| `65-staging-mode-staged-menu`, `66-staging-mode-unstaged-menu` | The menus in Staging mode |
| `67-two-changelists` | Two Changelists |
| `67-move-to-changelist-list` | *New.* The target of Move to Another Changelist open by the keyboard, inside the dialog, which does not cut it off: the Changelist chosen with the check, the option in focus with the ring (#469) |
| `67-move-to-changelist-list.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated (#469) |
| `67-delete-changelist-question` | *New.* Delete… on a Changelist with a comment and a change: the question says the comment is lost and the change goes to the Active changelist, with Cancel in focus and a plain primary Delete (#564) |
| `67-delete-changelist-question-changed` | *New.* The same question shown again, as the comment changed while it was open: it says first that the Changelist changed, over the card drawn with the new comment (#564) |
| `69-changes-narrow` | A window of 960 × 640: the commit panel beside the changes, at its narrower width, with Commit in sight (#560) |
| `69-changes-least-size` | The window at its least size (800 × 520): the commit panel beside the changes, with Commit in sight |
| `69-select-list-least-size` | *New.* The previous messages open with the window at its least size: the list stays inside the window, and scrolls when it is taller (#469) |
| `69-navigation-first-item-least-size` | *New.* The same window with the first item of the Navigation bar, Changes, reached by the keyboard: its focus ring and tooltip show whole, and its capsule sits 8 px from the window edge and from the cards (#465) |
| `69-navigation-last-item-least-size` | *New.* The same with the last item, Settings, at the foot |
| `70-clean-repository` | A Repository with no changes: the header of its Changelist stays, and the middle of the card says there are no uncommitted changes and what shows there (#526) |

## Diff

| Screenshot | What it shows |
|---|---|
| `20-diff-modified-file` | A side-by-side diff (HEAD / Local) with the unchanged lines folded |
| `20-diff-keyboard-head` | *New.* The keyboard in the diff: Shift+Tab from the local side, where the diff opens, reached the HEAD side, which has the focus ring (#358) |
| `20-diff-keyboard-local` | *New.* Tab back to the local side: its focus ring, and the tooltip that names the indent shortcut and the key of the unchanged lines (#358, #360) |
| `20-diff-keyboard-header` | *New.* Shift+Tab twice more: the focus on the last action of the header, with no ring left on the editors (#358) |
| `20-diff-folded-row-tooltip` | *New.* The pointer on a folded row: its tooltip names Ctrl+= (#360) |
| `20-diff-lines-shown-by-key` | *New.* Ctrl+= with the cursor on the line under the folded row: its lines show on both sides, and the cursor's line stays where it was, so the first lines scroll out of view (#360) |
| `20-diff-lines-expanded` | *New.* Expand Unchanged Lines pressed: no folded row, the button disabled and the focus in the local side (#360) |
| `21-diff-with-unsaved-edit` | The local side edited and not saved |
| `22-diff-next-file` | The next file |
| `23-diff-new-file`, `24-diff-deleted-file` | A new file and a deleted file |
| `24-diff-long-path-800` | *New.* The diff of a file whose path is longer than the title's room, at 800 × 520: the title keeps to one line, its folders cut from their start (#560) |
| `24-diff-back-focused-least-size` | *New.* The back arrow reached by the keyboard in that header: its focus ring shows whole above it, and its tooltip reads Back, with Esc in a chip (#468, #576) |
| `25-diff-moved-file` | A moved file, whose title says where it came from, in a Project of several Repositories |
| `25-diff-moved-file-least-size` | *New.* The same at the least size of the window: the back arrow comes first, before the title (#468) |
| `26-diff-save-failed` | Edits that could not be saved, as the file changed on disk: the error and Discard My Edits… |
| `26-discard-edits-question` | *New.* The question Discard My Edits… asks first: what is lost, Cancel with the focus, and the filled danger (#371) |
| `73-diff-conflicted-file` | A file in conflict, with its conflict blocks outlined |
| `73-diff-conflict-tag-focused` | *New.* The keyboard on the Conflict tag: its focus ring and its tooltip (#360) |

## Log (history)

| Screenshot | What it shows |
|---|---|
| `30-log` | The log with its graph, the branches pane, the changed files and the details |
| `30-log-fetch-tooltip` | *New.* Fetch all remotes in the header of the Log, with no branch picked, and its tooltip |
| `30-log-800` | *New.* The log at 800 × 520: the filters on one line, Recent searches, Regex and Match case at the end of the search field (#560) |
| `30-log-800-panes-open` | *New.* At 800 × 520, a commit selected: the details and the branches both float over the graph, under the filters; also with forced colors, where each keeps an edge (#561) |
| `30-log-960` | *New.* At 960 × 640: the details beside the graph and the branches put away (#561) |
| `30-log-960-branches-over` | *New.* The same with the branches brought over the graph (#561) |
| `30-log-960-details-away` | *New.* The same with the details put away: the branches fit beside the graph (#561) |
| `30-log-952-filters` | *New.* At 952 × 640, the narrowest graph card beside the details, with text in both fields of the filters (#561) |
| `30-log-1200` | *New.* At 1200 × 760: both panes beside the graph (#561) |
| `30-log-1200-panes-away` | *New.* The same with both panes put away: the graph takes the view (#561) |
| `30-log-panes-away` | *New.* At 1440 × 900 with both panes put away (#561) |
| `30-log-no-commits` | *New.* The Log of a Repository with no commit: it says so in the middle of its card and that the first one is made in Changes; the card of the selected commit says only that none is selected (#526) |
| `31-log-merge-commit-selected` | A merge commit selected (the changes against each parent) |
| `32-log-several-selected` | *New.* Several commits selected, next to each other and apart: one block, with the lead, whose details show, as a plate of its own in it (#520) |
| `32-log-several-selected.forced-colors-light`, `.forced-colors-dark` | *New.* The same with Windows' forced-colors mode emulated: the selected rows filled with `Highlight`, and a line inside the lead (#520) |
| `32-log-lead-focused` | *New.* The keyboard's focus in the Log with a range selected: one ring, on the lead (#520) |
| `32-log-row-hover` | *New.* The pointer on a commit HEAD reaches: the hover shows over its tint (#520) |
| `32-log-commit-selected` | An ordinary commit selected |
| `33-log-commit-changes-flat` | The changed files as a flat list |
| `33-log-commit-moved-file` | *New.* The files of a commit that moves one, as a tree: its sign, its name and where it came from (#521) |
| `33-log-commit-moved-file-flat` | *New.* The same as a list: a path too long for the card loses the start of its folders and keeps its name (#521) |
| `34-log-commit-menu` | The context menu of a commit |
| `34-log-commit-menu.forced-colors-light`, `.forced-colors-dark` | *New.* The same menu with Windows' forced-colors mode emulated: its active item filled with `Highlight` (#520) |
| `34-log-commit-menu-least-size` | *New.* The same menu with the window at its least size: moved in from the pointer to show whole (#471) |
| `35-log-long-edges` | The "Show long edges" option, a toggle in the last capsule of the Log's header: pressed, with the `accent-wash` fill |
| `36-log-branch-directory-closed` | *New.* The local directory `feature` closed in the Branches pane, then `main` picked, which draws the pane again: `feature` stays closed (#487) |
| `36-log-filtered-by-branch` | The log filtered by a branch |
| `36-log-filtered-by-branch.forced-colors-light`, `.forced-colors-dark` | *New.* The same with Windows' forced-colors mode emulated and the pointer on New Branch in the Branches pane: it has an edge, and the icon buttons beside it none (#523) |
| `36-log-fetch-branch-tooltip` | *New.* The same: Fetch names the local branch picked, and its tooltip says it fetches that branch alone, from its upstream, by name |
| `36-log-fetch-no-upstream-tooltip` | *New.* A local branch with no upstream picked: the tooltip of Fetch says there is nothing to fetch for it alone |
| `36-log-fetch-local-upstream-tooltip` | *New.* The same branch once it follows `main`, a local branch: the tooltip of Fetch says it has no upstream on a remote, as for one with no upstream (#421) |
| `36-log-fetch-gone-upstream-tooltip` | *New.* The same branch once its upstream on `origin` is not there, as the Branches pane marks it: the tooltip of Fetch says the upstream is gone from its remote (#421) |
| `36-log-fetch-long-remote-branch` | *New.* A remote branch with a long name picked: Fetch, an icon, keeps its size, and its tooltip names the branch whole and says it fetches it alone, from its remote (#513) |
| `36-log-tooltip-over-lead` | *New.* The keyboard's focus on the branch above the one chosen: the ring on its plate, and its tooltip over the ink plate of the chosen one, with an edge of its own (#520) |
| `36-log-branches-search` | *New.* The Branches pane searched: the first branch found in focus, with the sign of Enter, and All branches gone (#548) |
| `36-log-branches-search-walked` | *New.* The same once the arrows walked the rows from the search: the row in focus has a ring (#548) |
| `36-log-branches-search-walked.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: the row in focus keeps an edge (#548) |
| `36-log-branches-search-flat` | *New.* The same search with Group by directory off: whole names, their folders told apart (#548) |
| `36-log-branches-no-match` | *New.* A search that finds no branch: the pane says so under it (#548) |
| `36-log-branches-picked-left-out` | *New.* A branch picked that the search leaves out: it stays picked, and the mark beside the title of the log names it (#548) |
| `36-log-branches-long-name` | *New.* A branch with a long name picked with the branches not grouped: its row and the mark give up folders first (#548) |
| `36-log-branches-long-name-960` | *New.* The same in a window 960 by 640 (#548) |
| `36-log-branches-long-name-least-size` | *New.* The same in the window at its least size (#548) |
| `37-log-text-search` | A text search |
| `37-log-search-options` | *New.* A search with Regex and Match case on, at 800 × 520: both toggles pressed (#560) |
| `37-log-recent-searches` | *New.* The recent searches, listed from their button in the search field (#560) |
| `37-log-no-match` | *New.* A text search that nothing matches: the card names the search and says to clear it (#526) |
| `37-log-no-match-error` | *New.* Then a Go to that finds nothing: why it failed, over what the search found (#583) |
| `37-log-no-match-in-branch` | *New.* The same with a branch picked: it names the branch too, and offers All branches (#526) |
| `38-log-go-to` | The "Go to hash, branch or tag" field, with the list of the names that hold what was typed and one in focus by the keyboard (#470) |
| `39-log-narrow` | The log in a window 860 px wide: the branches beside the graph, and the details of the selected merge commit over it (#561) |
| `39-log-long-subject` | *New.* Commits whose subjects are longer than their column, each with one bullet, the count of its other refs and the subject: `v1` and `+1`, and HEAD's branch with the cloud of its remote one, its first tag and the count (#473, #553) |
| `39-log-long-subject-narrow` | *New.* The same commits in a window 860 px wide (#473) |
| `39-log-long-subject-960` | *New.* The same commits in a window 960 px wide, where the tag beside HEAD's bullet goes to the count and the subject gives up its room (#553) |
| `39-log-long-subject-least-width` | *New.* The same commits in a window 800 px wide, the least (#473) |
| `39-log-tag-selected` | *New.* A commit with a tag selected: its bullet and count on the plate, and every ref on it in Refs, over Contained in (#553) |
| `39-log-tag-selected.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: the count has an edge (#553) |
| `39-log-refs-of-head` | *New.* HEAD's commit selected: the first 6 refs of its Refs, their names whole, then Show all 7 (#553) |
| `39-log-card-kinds` | *New.* The card of the count: the refs left out as bullets in the colour of the lane, under Tags, Branches and Remote branches (#554) |
| `39-log-card-kinds.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: the card keeps an edge (#554) |
| `39-log-card-bullet` | *New.* The card of HEAD's bullet: the bullet with its whole name, and under it that it is a branch, that HEAD is there and the remote branch in it (#554) |
| `39-log-card-one-kind` | *New.* The card of the count with refs of one kind: its title names them, and there are no groups (#554) |
| `39-log-card-long-name` | *New.* The same with a branch whose name is longer than the card: it breaks into lines inside its bullet (#554) |
| `39-log-card-many` | *New.* A commit with 40 tags left out: the card lists 12, then how many more are in the commit's details (#554) |
| `39-log-card-least-size` | *New.* The same commit in a window 800 × 520: the card lists what fits below or above its count, and stays inside the window (#554) |
| `39-log-card-last-row` | *New.* The card of the count of the last row in view, above it (#554) |
| `39-log-tags-alone` | *New.* A commit with two tags and no branch, the release before its candidate (#553) |
| `39-log-detached-head` | *New.* HEAD detached: a bullet of its own in ink, with the tag beside it (#553) |
| `74-log-during-merge` | The log with a merge under way, its capsule in the header (#528) |
| `74-log-during-merge-filtered` | *New.* The same with a branch picked: its mark beside the title, and the capsule of the merge (#548) |
| `74-log-during-merge-filtered-least-size` | *New.* The same in a window of the least size (#548) |
| `98-log-merge-menu-reading` | *New.* The menu of a merge commit while the log is read again, its old commits still on screen: it offers Collapse Merge, as before the read (#545) |
| `98-log-merge-not-shown` | *New.* Collapse Merge chosen in the menu of a merge that the log, filtered by a branch meanwhile, no longer shows: the log says so over the commits, and nothing collapses (#545) |
| `98-log-reading-again` | *New.* The log read again, the read held once the branches answered: the commits stay, and one clicked is selected (#583) |
| `98-log-long-edges-waiting` | *New.* Enter on Show long edges, the read held: the button waits and keeps the focus, over the commits still there (#583) |
| `98-log-read-failed` | *New.* A read that failed: why, over the commits of the read before, which stay (#583) |
| `98-log-two-errors` | *New.* Then a Go to that finds nothing: why it failed, over why the read did (#583) |
| `98-log-read-again-after-failure` | *New.* Read again after that, the read held: the error of the read that failed stays over the commits, and the sign says that it reads (#583, #584) |
| `98-log-merge-stations` | *New.* The stations of the merges: dots, HEAD on one as a ring around a dot, one of three parents, and two on neighbouring lanes (#547) |
| `98-log-merge-tooltip` | *New.* The pointer on the station of a merge: its tooltip says it is a merge commit (#547) |
| `98-log-merge-button-hover` | *New.* A collapsed merge that hides commits, the pointer on its button: the `field-press` ground behind it, under the lines, and what a click does (#547) |
| `98-log-merge-button-hover.forced-colors-light`, `.forced-colors-dark` | *New.* The same with Windows' forced-colors mode emulated: a line around the button in place of its ground (#547) |
| `98-log-merge-hides-nothing` | *New.* A collapsed merge whose branch is kept hides nothing: a dot as any other merge (#547) |
| `98-log-merge-head-collapsed` | *New.* HEAD on a merge that hides commits: its square filled in the lane, the plus in `on-lane` (#547) |
| `98-log-merges-all-collapsed` | *New.* Collapse all merges there: squares on the merges that hide commits, dots on those that hide none (#547) |
| `98-log-merges-all-collapsed.forced-colors-light`, `.forced-colors-dark` | *New.* The same with Windows' forced-colors mode emulated (#547) |
| `98-log-merges-search` | *New.* A text search for merges: no lines, a dot on each, and a ring around a dot where HEAD is (#547) |
| `98-log-merge-key-collapsed` | *New.* `-` pressed on the list with a merge selected: it is collapsed, a square with a plus, still selected, the focus on the list (#546) |
| `98-log-merge-key-expanded` | *New.* `+` pressed then: the merge expanded, its commits back, still selected (#546) |
| `90-log-long-edge-cut` | An edge longer than the log draws whole, cut short: the arrow where it leaves its commit |
| `90-log-long-edge-cut-end` | The other end of that edge, at the bottom of the log: the arrow into the commit it forked from |
| `90-log-last-row-selected` | *New.* The last commit of a scrolled log, selected by the arrow key: its plate whole, clear of the edge of the card (#520) |
| `90-log-arrow-tooltip` | *New.* The pointer on the arrow of an edge cut short: its tooltip says it goes to the parent commit (#576) |
| `91-log-history-cut` | A shallow Repository: where its history is cut, and Fetch the rest |
| `91-log-history-cut-no-match` | *New.* A search that nothing matches in that Repository: the offer to fetch the rest stays over what the log says (#526) |
| `91-log-history-cut-mark-tooltip` | *New.* The pointer on the mark where the history is cut: its tooltip, and none of the system's (#576) |

## Branches

| Screenshot | What it shows |
|---|---|
| `13-branch-selector` | The branch selector (from the status bar): over the view, which keeps its size, the branch in the Status area saying it is open, and the groups under their bands (#544) |
| `13-branch-selector-no-branches` | *New.* The branch selector of a Repository with no commit: no branches yet, and that `main` becomes one with its first commit (#526) |
| `14-branch-selector-menu` | The menu of a branch: Check Out / Merge into Current |
| `14-branch-selector-options-menu` | *New.* What the selector lists: Show recent branches, Show tags and Group by directory, each on or off (#544) |
| `15-branch-selector-row-focused` | *New.* The arrow keys on a branch inside a directory, the focus still in the search (#544) |
| `15-branch-selector-search` | A search in the selector: each group a flat list of whole names, its folders in `ink-muted` |
| `15-branch-selector-search-row-focused` | *New.* The arrow keys on a branch a search found (#544) |
| `15-branch-selector-search-row-focused.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: the bands and the search field have an edge, and the row in focus is filled with `Highlight` (#544) |
| `15-branch-selector-no-match` | *New.* A search in the selector that no branch or tag matches: it names the search and says to clear it (#526) |
| `15-branch-selector-reading` | *New.* Opened while the branches are still being read, at the size it keeps once they come (#544) |
| `15-branch-selector-long-name` | *New.* A branch whose name does not fit: it ends in an ellipsis, with its tooltip (#544) |
| `15-branch-selector-960` | *New.* The selector with the window at 960×640 (#544) |
| `15-branch-selector-scrolled` | *New.* Its list scrolled: the title of the group stays at the top (#544) |
| `15-branch-selector-least-size` | *New.* The selector with the window at its least size: all the height above the foot, less a margin (#544) |
| `15-branch-selector-operation` | *New.* Opened while a checkout runs in the Repository: what runs, and the branches dimmed (#544) |
| `15-branch-selector-over-log` | *New.* The selector over the Log (#544) |
| `15-branch-selector-over-stashes` | *New.* The selector over the Stashes (#544) |
| `15-branch-selector-checkout-failed` | *New.* A checkout from the selector that failed: the selector closed, and a notice names what it tried and why it failed (#544) |
| `15-branch-selector-over-notice` | *New.* Opened again, the selector goes over the notice, which stays where it is (#544) |
| `40-new-branch-dialog` | A new branch |
| `40-new-branch-suggestions` | *New.* The prefixes its name suggests, listed inside the dialog (#470) |
| `41-rename-branch-dialog` | Renaming a branch |
| `42-delete-branches-dialog` | Deleting branches |
| `42-delete-branches-none` | *New.* Deleting branches where the current one is the only one: it says why there is none to delete (#526) |
| `43-branch-deleted-notification` | The notification after a delete, with Restore: a notice over the bottom left of the Log (#529) |
| `43-branch-restore-failed` | *New.* Restore that failed as another branch took the name back: why, in an error notice under that of the notification (#524, #529) |
| `43-branch-deleted-remote-offer` | *New.* The notification after deleting a branch that follows a remote one: Restore, and Delete origin/fix/typo Too… in red (#522) |
| `43-branch-deleted-remote-offer.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: both actions have an edge, and the × none (#523) |
| `43-delete-remote-branch-question` | *New.* The question before the remote branch is deleted: it names the branch and says that it goes for everyone (#371) |
| `43-branches-deleted-together` | *New.* Three unmerged branches deleted at once: one notice, with Restore and one View Commits…, the cards where they were (#529) |
| `43-branches-deleted-together-narrow` | *New.* The same in Changes at 960 px wide: the notice is clear of the commit panel (#529) |
| `43-notifications-folded` | *New.* The news folded: "2 notifications" in the foot, after what the Status area says of HEAD (#529) |
| `43-notifications-list` | *New.* The list the count opens, in the place of the notices: each with its actions and its dismiss (#529) |
| `43-notifications-list.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: the list has an edge (#529) |
| `43-notifications-list-least-size` | *New.* The same with the window at its least size: the list scrolls, under a strip of the view (#529) |
| `43-notifications-list-restore-failed` | *New.* Restore that failed, taken from that list: why, over the list and in view (#529) |
| `43-notifications-folded-operation-least-size` | *New.* The count beside a running operation at the least size: its words, the percent, the bar and Cancel on the row of the foot (#529) |
| `44-unmerged-commits-dialog` | The commits the deleted branch took with it |
| `44-unmerged-commits-several-dialog` | *New.* The commits of three branches deleted at once, each branch's under its name (#529) |
| `45-file-history`, `46-file-history-first-revision` | The history of a file |
| `45-get-version-question` | *New.* The question Get… asks first: the file and the revision, and what is lost (#371) |
| `45-file-history-no-commits` | *New.* The history of a file that no commit of the current branch holds: the card of the revision goes, and the list takes the width and says so (#526) |
| `46-file-history-moved-file` | *New.* The history of a moved file: it at 600 among the files of the commit that moved it, with where it came from (#521) |
| `46-file-history-long-branch` | *New.* A branch with a long name chosen in the history of a file: the Branch select is capped and ends it in an ellipsis, so the header does not move (#513) |
| `46-file-history-long-path-800` | *New.* The history of a file with a longer path at 800 × 520: the title on one line, and Branch and Rows without their visible labels (#560) |
| `47-file-history-1200` | *New.* The history of a file in a window of 1200 × 760: the selected revision under the revisions, the files of its commit beside its diff (#560) |
| `47-file-history-narrow` | The same at 800 × 520, with the files still beside the diff (#560) |
| `60-blocked-checkout-dialog` | A checkout blocked by local changes |
| `60-blocked-checkout-dialog.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: each button has an edge, and the filled one a fill in `Highlight` (#523) |
| `60-discard-and-check-out-question` | *New.* The question Discard and Check Out… asks first, over the dialog it is in, with the files whose changes are lost (#371) |
| `60-blocked-checkout-untracked` | *New.* A checkout blocked by untracked files alone: the dialog has no action to offer, and its one button reads Close (#522) |
| `61-local-commits-dialog` | A checkout of a remote branch that would lose local commits |
| `68-blocked-merge-dialog` | A merge blocked by local changes |

## Stash and remotes

| Screenshot | What it shows |
|---|---|
| `50-stash-dialog` | Making a stash |
| `51-stashes` | The stashes view: the stash with its files under it, and beside them the diff of one, under the name of the stash (#543) |
| `51-stashes-800` | *New.* The stashes view at 800 × 520: the stashes at 250 px beside the diff (#561) |
| `51-stashes-800-pane-away` | *New.* The same with the stashes put away: the diff takes the view (#561) |
| `51-stashes-960` | *New.* The stashes view at 960 × 640 (#561) |
| `51-stashes-960-pane-away` | *New.* The same with the stashes put away (#561) |
| `51-stashes-1200` | *New.* The stashes view at 1200 × 760 (#561) |
| `51-stashes-1200-pane-away` | *New.* The same with the stashes put away (#561) |
| `51-stashes-pane-away` | *New.* At 1440 × 900 with the stashes put away (#561) |
| `51-drop-stash-question` | *New.* The question Drop asks first, about the stash selected (#371) |
| `51-clear-stashes-question` | *New.* The question Clear… asks first, with every stash that goes (#371) |
| `51-stashes-narrow` | The stashes view in a window 860 px wide: the diff beside the stashes (#561) |
| `51-stashes-least-size` | *New.* The Stashes' header at the least size: its four capsules (Stash… and Refresh; Unstash… and Drop; Clear… alone; Stashes pane) and Compare with, on one line (#513) |
| `51-stashes-diff-failed` | *New.* A file of a stash whose diff cannot be read: why, as a message in place where the diff goes, with one outline (#530) |
| `51-stashes-moved-file` | *New.* The files of a stash that moves one, which is the lead, under their stash (#521) |
| `51-stashes-empty` | The stashes view of a Repository with no stashes: the middle of its card says so and names Stash…, with its icon (#526) |
| `51-stashes-no-commits` | *New.* The stashes view of a Repository with no commit, which cannot stash yet, and why (#526) |
| `51-stashes-many` | *New.* Twenty-one stashes in one list, rows of two lines, the first open with its files along a line, one of them the lead; the diff, as high as the view, names its stash and its sides (#543) |
| `51-stashes-many.forced-colors-light`, `.forced-colors-dark` | *New.* The stashes with Windows' forced-colors mode emulated, the focus on a file: the lead, the open stash, its line, its stations and the focus keep their marks (#543) |
| `51-stashes-many-files` | *New.* A stash of 45 files, the list scrolled: its row stays at the top while the files scroll under it (#543) |
| `51-stashes-long-message` | *New.* A message past the three lines of the head of the diff, a branch with a long name and long paths, each cut with an ellipsis (#543) |
| `51-stashes-list-scrolled` | *New.* The list scrolled to its end, the last stash open there: it has no message, so it says WIP and its commit (#543) |
| `51-stashes-action-failed` | *New.* A Drop that git refused: why, as a message on the ground across the view, above both cards (#543) |
| `51-stashes-focus-stash` | *New.* The keyboard's focus on the row of the open stash (#543) |
| `51-stashes-focus-file` | *New.* The keyboard's focus on a file of it, reached with Right and then Down (#543) |
| `52-unstash-dialog` | Applying or popping a stash |
| `52-stash-kept-notification` | *New.* A popped stash that stopped on a conflict: the notification says it was kept, with Drop Stash… in red (#522) |
| `52-drop-kept-stash-question` | *New.* The question Drop Stash… asks first, the same as Drop in the Stashes (#371) |
| `53-pull-dialog` | Pull |
| `53-pull-suggestions` | *New.* The branches of the remote, as the chevron of Pull's Branch opens them all (#470) |
| `53-pull-dialog-no-remote` | *New.* Pull in a Repository with no remote: under the fields it says so, and that Push… lets the user define one (#526) |
| `53-pull-option-tooltip` | *New.* The pointer on an option of Pull: its tooltip goes under the whole group of options, so it covers none of them (#576) |
| `54-push-dialog` | Push: the commits it will send, their files and a diff |
| `54-push-dialog-moved-file` | *New.* Push of a commit that moves a file: each path whole, its lines lined up after its sign (#521) |
| `55-rejected-push-dialog` | A rejected push: Merge / Rebase |
| `56-rejected-push-merge-not-undone` | *New.* The same merge cancelled while its hook holds it, after the file it brought in was edited: git would not undo it, so the failure under the dialog says that the incoming changes are still staged (#447) |
| `56-rejected-push-dialog-merging` | *New.* The same while its merge runs, held by a `pre-merge-commit` hook: Merge, Rebase and Cancel disabled, and the Cancel of the pull in the Operation strip (#353) |
| `57-push-dialog-many-commits` | *New.* Push with twenty commits: they take a third of the box and scroll, over the files and the diff of the one selected (#393) |
| `58-push-dialog-nothing-to-push` | *New.* Push with nothing to send: the box says the target already has every commit, in place of the commits, the files and the diff, and the dialog is as high as that needs (#393, #526) |
| `58-push-dialog-new-branch-nothing-to-push` | *New.* Push of a branch the remote does not have, whose commits it has on others: no new commits, and that Push creates the branch (#526) |
| `59-push-dialog-long-paths` | *New.* Push of files deep in the tree: their paths, longer than their column is wide, wrap after a separator, each file's name in view, its lines lined up after its sign (#393, #521) |

## Conflicts and operations left half done

| Screenshot | What it shows |
|---|---|
| `71-merge-conflicts-dialog` | The conflicts dialog (Accept Yours / Theirs / Mark Resolved) |
| `71-conflicts-dialog-long-path` | *New.* The conflicts dialog with a long path, whose details go on under it, its buttons on its first line (#521) |
| `71-conflicts-dialog-narrow` | *New.* The same in a window 800 px wide, the least (#521) |
| `72-merge-in-progress` | A merge left half done: its capsule in the header, with two lines that join, what goes into what, the files in conflict, Resolve as the primary pill and Abort as a danger action (#528), and the Conflicts group |
| `72-abort-question` | *New.* The question Abort asks first for a merge: what is lost, Cancel with the focus, and the filled danger Abort (#392) |
| `72-abort-question.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated and the keyboard's focus on Abort: its fill in `Highlight`, and the ring around it (#523) |
| `72-conflict-context-menu` | *New.* The menu of a file in the Conflicts group: Show History alone, with nothing that adds it to git (#443) |
| `74-merge-resolved` | *New.* The same merge once its file is resolved: the capsule turns to the accent, and offers Commit Merge as its primary pill, and Abort (#392, #528) |
| `75-rebase-stopped` | A stopped rebase: one capsule with its step, its route, its branches, Resolve, Skip Commit and Abort, and no other warning about it (#528) |
| `75-rebase-abort-question` | *New.* The question Abort asks first for a rebase, which also says that the commits already applied are lost (#392) |
| `76-log-abort-failed` | *New.* An Abort that failed on a lock another git left behind, in the Log: why and what to do next, in an error notice (#524, #529) |
| `76-log-abort-failed-least-size` | *New.* The same with the window at its least size: the notice scrolls, with nothing of it cut off (#524, #529) |
| `77-long-rebase` | *New.* A rebase stopped at the 87th of 240 commits, between branches of 80 characters: the names cut short, and the route in the room of 12 stations, with what it leaves out dashed (#528) |
| `77-long-rebase.forced-colors-light`, `.forced-colors-dark` | *New.* The same with forced colors emulated: the bullet keeps its edge, and the station it stopped at is larger, in `Highlight` (#528) |
| `77-long-rebase-960` | *New.* The same at 960 px: the words in short, beside the title (#528) |
| `77-long-rebase-log-960` | *New.* The same in the Log (#528) |
| `77-long-rebase-least-size` | *New.* The same at the least size: a line of its own, with the actions beside the words (#528) |
| `77-long-rebase-diff` | *New.* The same over the diff of a file with a long path, which leaves the capsule a line of its own (#528) |
| `77-long-rebase-several-repositories` | *New.* The same in a Project of several, with the Repository selector in its tab (#528, #559) |

## Review against the UI before

Every pair of `../current/` and this folder was reviewed side by side, light and dark, against `../../../DESIGN.md` and `../BRIEF.md` (#216). The screens added during the redesign, which have no screenshot from before it, were reviewed on their own.

**Fixed with the review:**

- A selected change lost its selection tint while the pointer was on it (`03`, `06`, `65`, `66`, `67`).
- At the window's least size the two capsules of the Navigation bar ran into each other (`69-changes-least-size`).
- On a banner of several lines, the icon and the buttons sat in its middle instead of beside its first line (`89`).
- The indeterminate progress band spent part of each run off the track, so the bar looked stalled (`86`, `88`).
- The fields with suggestions (Go to, Pull's Branch) showed the engine's triangle instead of Lucide's chevron (`38`, `53`).
- The Stash dialog named the Repository by its whole path, cut at the end (`50`).
- The clone form's title wrote "repository" in lower case (`09`, `10`).
- The steps took `30-log` before the Branches pane was read, and `52-unstash-dialog` before its warning showed.
- The hyphen drew at the width of a figure in every text that inherited the root's tabular figures ("acme - docs", "post - checkout": `11`, `42`, `43`, `80`, `85`, `86`…). Tabular figures now apply only where figures line up or change in place, and `86-progress-dialog-list` shows a percent that does (#279).

**Left for the maintainer, as they go against `DESIGN.md`:**

- The diff's actions follow its title, so Next File and Save move with the length of the path, and a click on Next File can land on Save (`22`).
- A lane colour follows the column, not the branch: `main` is green in `30` and orange in `91`, and `feature/dark-mode` changes colour once the Log is filtered by it (`36`).
- `ink-faint` is so close to `ink-muted` that a disabled ghost or icon button looks enabled (Previous File in `24` and `73`, the Branches pane's icons).
- In dark, fields hardly stand out from `panel`, and context menus take the fill of the card under them (`01`, `03`, `34`).
- The file history's two cards are of equal width, which leaves the revisions half empty and the diff narrow (`45`–`47`); Settings is one card the width of the view whose groups stop at 720 px (`11`).
- In a dialog whose action runs, the Cancel of the operation sits beside the dialog's own Cancel, which does nothing then and looks enabled (`86`).

**Recorded as issues:**

- Decisions for the maintainer, from the list above: a branch's lane colour (#389), dark fields and overlays (#390), the widths of the file history and Settings cards (#391), and the actions of an Operation in progress, with Abort (#392). Already open: the diff's actions (#359), a disabled control's colour (#376), the second Changelist's colour (#364), and the inert Cancel of a busy dialog (#313).
- Work: the push dialog's diff, too narrow to read (#393), and screenshots left with a hover, or with nothing to show in `35-log-long-edges` (#394). Already open: the Operation Log's leading options (#370), stale commit details after a branch is deleted (#377), what the commit panel waits for (#368), the settings' errors in the system's words (#374), the Repositories out of view in the selector (#294), the Changes view's path line (#365), and paths wrapped at a hyphen (#287).
- The smaller findings of the review are listed in the report on #216.
