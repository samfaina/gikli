# Screenshots of the UI before the redesign

The UI on the `redesign-ui` branch before the redesign (26/11/2026). The brief (`../BRIEF.md`) uses them as its reference, and `../after/` holds every one of them taken again after the redesign, with the same names. This folder no longer changes: the set that `npm run screenshots` keeps up to date is `../after/`, whose `README.md` says what each screenshot shows and how to take the set.

- **How they were taken:** a debug build (`tauri build --debug --no-bundle`) on Windows 11 (WebView2), driven with Playwright over CDP. The viewport is 1440×900 at 1×.
- **Themes:** every screen is taken in light (`.light.png`) and in dark (`.dark.png`). The app follows the system theme. Here the theme was forced with `prefers-color-scheme`.
- **Data:** the sample repositories of `../after/README.md`. `acme-docs` and `long-history` came later than this set, with the screenshots that use them.
- **Not in the screenshots:** the system's native dialogs (Open Folder…, New Repository…, Browse…).

## Screenshots taken during the redesign

Each screenshot here is the first one taken of its screen. These screens had no screenshot before the redesign began, so theirs was taken when its scene was added, over the UI of that day, part of it already redesigned:

- `07-new-changelist-form-shortcut`, `62-commit-panel-shortcut`
- `11-settings-git-missing`, `11-settings-git-path-unsaved`, `11-settings-no-project`, `11-settings-save-failed`, `12-operation-log-no-project`
- `25-diff-moved-file`, `26-diff-save-failed`
- `39-log-narrow`, `47-file-history-narrow`, `90-log-long-edge-cut`, `90-log-long-edge-cut-end`, `91-log-history-cut`
- `51-stashes-empty`, `51-stashes-narrow`
- `69-changes-narrow`, `69-changes-least-size`, `82-project-other-repository`
- `85-clone-prompt`, `86-dialog-checkout-held`, `86-closing-tab-checkout-held`, `87-close-tab-question-again`, `88-kept-tab-checkout-cancelled`, `89-hook-failed-notification`
