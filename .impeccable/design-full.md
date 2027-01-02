---
name: gikli
description: A desktop Git client that draws git as a transit network, on rounded cards over a quiet ground.
colors:
  ground: "#e9ebee"
  panel: "#ffffff"
  panel-hover: "#f4f5f7"
  field: "#eef0f2"
  field-hover: "#e4e7ea"
  field-press: "#d9dde1"
  rule: "#e3e6e9"
  row-rule: "#f2f3f5"
  ink: "#1d2328"
  ink-muted: "#58616a"
  ink-faint: "#5f6770"
  accent: "#2f6f5e"
  accent-hover: "#285f51"
  accent-press: "#214f43"
  on-accent: "#ffffff"
  accent-wash: "#e6f0ec"
  selection: "#e3efea"
  row-current: "#f3f6f5"
  row-hover: "rgba(29, 35, 40, 0.04)"
  tooltip-card: "#ffffff"
  tooltip-card-edge: "rgba(20, 30, 40, 0.14)"
  tooltip-chip: "#eef0f2"
  read-sign: "#ffffff"
  danger: "#c4262e"
  danger-hover: "#ad1f27"
  on-danger: "#ffffff"
  lane-1: "#2f6f5e"
  lane-2: "#a84d18"
  lane-3: "#3262c8"
  lane-4: "#bb3547"
  lane-5: "#7f51b5"
  lane-6: "#1b6f7e"
  lane-7: "#7d6109"
  on-lane: "#ffffff"
  status-modified: "#1f5fbf"
  status-added: "#2a7a2a"
  status-deleted: "#9b3d6b"
  status-renamed: "#00717f"
  status-copied: "#7a4fb5"
  status-untracked: "#a65400"
  status-ignored: "#667021"
  status-conflicted: "#c4262e"
  warning-bg: "#fff8c5"
  warning-ink: "#7d4e00"
  error-bg: "#fde8ea"
  error-ink: "#a1202d"
  scrim: "rgba(10, 14, 18, 0.4)"
  diff-removed: "#fbe9f1"
  diff-removed-word: "#f1c4d9"
  diff-added: "#e7f4e7"
  diff-added-word: "#bfe3bf"
  ground-dark: "#141618"
  panel-dark: "#1d2023"
  panel-hover-dark: "#24282c"
  field-dark: "#24282c"
  field-hover-dark: "#2c3135"
  field-press-dark: "#343a3f"
  rule-dark: "#2c3135"
  row-rule-dark: "#23272a"
  ink-dark: "#e2e6e9"
  ink-muted-dark: "#a3abb2"
  ink-faint-dark: "#929ba3"
  accent-dark: "#5fb89f"
  accent-hover-dark: "#72c4ad"
  accent-press-dark: "#86cfba"
  on-accent-dark: "#0e1f1a"
  accent-wash-dark: "#1f3530"
  selection-dark: "#22332f"
  row-current-dark: "#202528"
  row-hover-dark: "rgba(226, 230, 233, 0.04)"
  tooltip-card-dark: "#24282c"
  tooltip-card-edge-dark: "#4a5158"
  tooltip-chip-dark: "#343a3f"
  read-sign-dark: "#2c3135"
  danger-dark: "#ff7b72"
  danger-hover-dark: "#ff958e"
  on-danger-dark: "#2a0d0b"
  lane-1-dark: "#5fb89f"
  lane-2-dark: "#f08f52"
  lane-3-dark: "#6f9bf0"
  lane-4-dark: "#f27a89"
  lane-5-dark: "#b28ae6"
  lane-6-dark: "#4cc3d4"
  lane-7-dark: "#e0bd4a"
  on-lane-dark: "#0e1214"
  status-modified-dark: "#6ea8ff"
  status-added-dark: "#6cc66c"
  status-deleted-dark: "#e07fb0"
  status-renamed-dark: "#4fc6d6"
  status-copied-dark: "#b996ea"
  status-untracked-dark: "#f0a050"
  status-ignored-dark: "#b5c06a"
  status-conflicted-dark: "#ff7b72"
  warning-bg-dark: "#3d3214"
  warning-ink-dark: "#f2cc60"
  error-bg-dark: "#3a1c20"
  error-ink-dark: "#ff9aa2"
  diff-removed-dark: "#3a2330"
  diff-removed-word-dark: "#5e3049"
  diff-added-dark: "#1f3320"
  diff-added-word-dark: "#2e5430"
  scrim-dark: "rgba(0, 0, 0, 0.55)"
typography:
  view-title:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: "24px"
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: "20px"
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "20px"
  body-strong:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: "20px"
  small:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "16px"
  label:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: "16px"
    letterSpacing: "0.06em"
  bullet:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "11.5px"
    fontWeight: 700
    lineHeight: "16px"
  mono:
    fontFamily: "ui-monospace, \"Cascadia Mono\", \"SF Mono\", Menlo, Consolas, \"Liberation Mono\", monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "18px"
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "12px"
  dialog: "14px"
  pill: "999px"
spacing:
  "1": "2px"
  "2": "4px"
  "3": "6px"
  "4": "8px"
  "5": "12px"
  "6": "16px"
  "7": "20px"
  "8": "24px"
  "9": "32px"
  indent: "16px"
components:
  button-default:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "28px"
  button-default-hover:
    backgroundColor: "{colors.field-hover}"
  button-default-active:
    backgroundColor: "{colors.field-press}"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "28px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-primary-active:
    backgroundColor: "{colors.accent-press}"
  button-primary-large:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.pill}"
    height: "34px"
  button-danger:
    backgroundColor: "{colors.field}"
    textColor: "{colors.status-conflicted}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "28px"
  button-danger-active:
    backgroundColor: "{colors.field-press}"
    textColor: "{colors.danger-hover}"
  button-danger-confirm:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-danger}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "28px"
  button-danger-confirm-hover:
    backgroundColor: "{colors.danger-hover}"
  link:
    textColor: "{colors.accent}"
    rounded: "{rounded.xs}"
  link-hover:
    textColor: "{colors.accent-hover}"
  button-ghost:
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.pill}"
    padding: "0 8px"
    height: "28px"
  button-ghost-hover:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
  button-ghost-active:
    backgroundColor: "{colors.field-hover}"
    textColor: "{colors.ink}"
  button-icon:
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.pill}"
    size: "28px"
  operation-capsule:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "4px 4px 4px 8px"
    height: "36px"
  operation-bullet:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.bullet}"
    rounded: "{rounded.pill}"
    padding: "0 6px"
    height: "20px"
  operation-bullet-conflict:
    backgroundColor: "{colors.warning-ink}"
    textColor: "{colors.panel}"
  text-field:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "28px"
  text-field-with-icon:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 12px 0 30px"
    height: "28px"
  text-area:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
  select:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 32px 0 12px"
    height: "28px"
  checkbox:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.xs}"
    size: "15px"
  checkbox-checked:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.xs}"
    size: "15px"
  segmented:
    backgroundColor: "{colors.field}"
    rounded: "{rounded.pill}"
    padding: "2px"
  segmented-option:
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "24px"
  segmented-option-selected:
    backgroundColor: "{colors.accent-wash}"
    textColor: "{colors.accent}"
    rounded: "{rounded.pill}"
    height: "24px"
  card:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.xl}"
  empty-state-full:
    textColor: "{colors.ink-muted}"
    typography: "{typography.small}"
    padding: "24px"
  empty-state-full-fact:
    textColor: "{colors.ink}"
    typography: "{typography.title}"
  empty-state-compact:
    textColor: "{colors.ink-muted}"
    typography: "{typography.small}"
  empty-state-compact-fact:
    textColor: "{colors.ink}"
    typography: "{typography.body-strong}"
  list-row:
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    height: "28px"
  list-row-hover:
    backgroundColor: "{colors.row-hover}"
    rounded: "{rounded.sm}"
  list-row-selected:
    backgroundColor: "{colors.selection}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
  list-row-lead:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.panel}"
    rounded: "{rounded.sm}"
  list-row-current:
    backgroundColor: "{colors.row-current}"
  file-sign:
    textColor: "{colors.status-modified}"
    size: "16px"
  group-header:
    textColor: "{colors.ink-muted}"
    typography: "{typography.label}"
  context-menu:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.lg}"
    padding: "4px"
  context-menu-item:
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0 8px"
    height: "28px"
  context-menu-item-hover:
    backgroundColor: "{colors.field}"
  tooltip:
    backgroundColor: "{colors.tooltip-card}"
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    rounded: "{rounded.sm}"
    padding: "4px 8px"
  tooltip-card:
    backgroundColor: "{colors.tooltip-card}"
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
  tooltip-chip:
    backgroundColor: "{colors.tooltip-chip}"
    textColor: "{colors.ink-muted}"
    typography: "{typography.small}"
    rounded: "{rounded.xs}"
    padding: "0 4px"
  modal-dialog:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dialog}"
    padding: "20px"
    width: "440px"
  modal-dialog-medium:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dialog}"
    padding: "20px"
    width: "560px"
  modal-dialog-wide:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dialog}"
    padding: "20px"
    width: "920px"
  modal-field-name:
    textColor: "{colors.ink-muted}"
    typography: "{typography.small}"
  message:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
  message-output:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.md}"
    padding: "8px"
  notice:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "8px 8px 12px 12px"
    width: "456px"
  notice-output:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.md}"
    padding: "8px"
  notice-list:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.lg}"
    width: "456px"
  notifications-count:
    textColor: "{colors.ink-muted}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "0 8px"
    height: "28px"
  notifications-count-open:
    backgroundColor: "{colors.field-press}"
    textColor: "{colors.ink}"
  progress:
    backgroundColor: "{colors.field}"
    textColor: "{colors.accent}"
    rounded: "{rounded.pill}"
    height: "4px"
  read-band:
    backgroundColor: "{colors.field-press}"
    textColor: "{colors.accent}"
    height: "4px"
  read-sign:
    backgroundColor: "{colors.read-sign}"
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "28px"
  line-bullet:
    backgroundColor: "{colors.lane-1}"
    textColor: "{colors.on-lane}"
    typography: "{typography.bullet}"
    rounded: "{rounded.pill}"
    padding: "0 6px"
    height: "20px"
  ref-count:
    backgroundColor: "{colors.field-press}"
    textColor: "{colors.ink}"
    typography: "{typography.bullet}"
    rounded: "{rounded.pill}"
    padding: "0 6px"
    height: "20px"
  repository-selector:
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 6px"
    height: "24px"
  repository-selector-hover:
    backgroundColor: "{colors.field}"
  repository-selector-open:
    backgroundColor: "{colors.field-press}"
  tab-overflow:
    textColor: "{colors.ink-muted}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "0 8px"
    height: "28px"
  tab-overflow-hover:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
  tab-overflow-open:
    backgroundColor: "{colors.field-press}"
    textColor: "{colors.ink}"
  count:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "0 4px"
    height: "18px"
  count-invalid:
    backgroundColor: "{colors.warning-ink}"
    textColor: "{colors.panel}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "0 4px"
    height: "18px"
  station:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.pill}"
    size: "11px"
  change-band:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.md}"
    padding: "2px 4px 2px 6px"
    height: "32px"
  change-band-active:
    backgroundColor: "{colors.accent-wash}"
    textColor: "{colors.ink}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.md}"
    padding: "2px 4px 2px 6px"
    height: "32px"
  change-band-mark:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.accent}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "2px 6px"
    height: "20px"
  repository-foot:
    textColor: "{colors.ink-muted}"
    typography: "{typography.small}"
    padding: "8px 16px"
  commit-panel:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.xl}"
    padding: "12px 16px"
    width: "360px"
  line-bullet-neutral:
    backgroundColor: "{colors.ink-muted}"
    textColor: "{colors.panel}"
    typography: "{typography.bullet}"
    rounded: "{rounded.pill}"
    height: "20px"
  diff-conflict-tag:
    backgroundColor: "{colors.error-bg}"
    textColor: "{colors.error-ink}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "0 6px"
    height: "20px"
---

# Design System: gikli

## Overview

**Creative North Star: "Line Map"**

gikli draws git the way a transit diagram draws a city. Branches are coloured lines, commits are stations along them, and every ref is a line bullet in its line's colour, so a glance at the Log tells which work runs where and where lines meet. The same language carries to the rest of the app where there is a line to draw: the current branch sits in the Status area as a bullet, and the files of the open stash are stations along a line.

Around that one move the shell stays calm and familiar. A quiet grey ground (light) or near-black (dark) holds rounded cards separated by 8 px gaps; controls are pills; text is Inter at a compact desktop size. Colour does real jobs and nothing else: lanes, file status, selection, the accent on the one primary action. The look is gikli's own on every OS; only the title bar is native.

**What is built and what is direction.** The tokens (`ui/src/tokens.css`), the base components (`ui/src/styles.css`), the Lucide icon set, the styled tooltip, the bundled Inter, the Navigation bar, the view header, the Project tabs with their markers and the menu of the tabs the row hides, the Recent Projects, the welcome screen, the tab of a clone, the tab of a Project that did not open, the modal dialog with every form and question that opens in it, the Prompts among them, the banner of an Operation in progress, the notices over the view, the Operation strip, the Repository selector, the Changes view with the bands of its groups and its commit panel, the Log with its graph, its Branches pane, its card of the selected commit and the file history, the diff, and the Stashes, Operation Log and Settings views are built and are normative. The views sit on cards under their headers. The Status area with its bullet is built too. What is still direction, the list of the window's places in Layout, is marked **Direction** below.

**Key Characteristics:**
- Transit-diagram log graph: lane-coloured lines, ringed stations, refs as line bullets.
- Rounded cards on a ground, 8 px apart; a card never sits inside a card.
- Pill controls on sunken `field` fills, no outlines at rest.
- Light and dark carry the same weight and follow the system, with no setting.
- Dense where people work (28 px rows and controls), calm everywhere else.

## Colors

A restrained shell with a full palette of line colours: the ground and cards stay neutral so the lanes, status colours and the accent can carry meaning.

Every colour exists once for light and once for dark (the `-dark` keys in the frontmatter): `ui/src/tokens.css` sets light on `:root` and dark under `@media (prefers-color-scheme: dark)`. Only colours and shadows change in dark. There is no setting to choose the theme. Every text pair the UI draws meets WCAG AA (4.5:1), measured by `npm run test:design`; several lane and status values were darkened (light) or lightened (dark) from the first draft to pass.

### Primary
- **Junction Green** (`accent`): the primary action of each place, the selected option of a segmented choice, focus rings, the progress bar, checked checkboxes, the first lane of the graph, and on a Project tab the spinner of a running operation and the ring of uncommitted changes. Fixed by the brief; it does not change. `accent-hover` and `accent-press` are its two darker steps (lighter in dark); `on-accent` is the text on it.
- **Junction Wash** (`accent-wash`): the ground of the selected segmented option. It is also the ground of the band of the Active changelist, and of a toggle that is on.

### Secondary: the lanes
Seven line colours (`lane-1` to `lane-7`), used in order by the log graph and its ref bullets; lane 1 is the accent. Light lanes carry white bullet text and dark lanes near-black (`on-lane`), and every lane also passes AA as text on `panel`, `row-current` and `selection`, and on the hover of the first two, because a remote-tracking bullet writes its name in the lane colour.
- **Lane 2, Signal Orange**; **Lane 3, Line Blue**; **Lane 4, Route Red**; **Lane 5, Violet Line**; **Lane 6, Harbour Teal**; **Lane 7, Ochre Line**.

### Tertiary: status, danger, notifications, diff
- **File status** (`status-*`): modified, added, deleted, renamed, copied, untracked, ignored, conflicted, following the JetBrains convention; the colour of the sign of a file (File row), which its shape tells apart, and of the path of a file in conflict, never of any other path. Each passes AA on `panel`, `selection` and `row-current`, and on `row-hover` over `panel` and `row-current`. On the lead of a list, a plate of ink, a status keeps its sign and its strike-through and loses its colour.
- **Danger** (`danger`, `danger-hover`, `on-danger`): the filled confirming button of a destructive action. Danger text elsewhere is `status-conflicted`, and `danger-hover` while its default button is pressed.
- **Attention and failure** (`warning-*`, `error-*`): background and ink pairs for a tag: `warning-bg` with `warning-ink` for an Operation in progress in the Branch selector, `error-bg` with `error-ink` for Conflict in the diff. A message in place has no ground of its tone (Messages in place): like a notice (Notices), it takes only a colour for its icon. `warning-ink` with `panel` text fills the bullet of an Operation in progress while files are in conflict (Banners). `warning-ink` is also the dot of a Project tab whose Project has an Operation in progress or an unread notification, whose clone did not finish, or whose Project did not open, and of the button of the tabs the row hides while one of them carries it; on the Repository selector it is the dot of a Repository with an Operation in progress, in its row and on the button, and the fill of the count of Repositories no longer valid, with `panel` text.
- **Diff** (`diff-removed`, `diff-removed-word`, `diff-added`, `diff-added-word`): tints of the deleted and added hues for changed lines and, stronger, changed words in CodeMirror.

### Neutral
- **Ground** (`ground`): the window behind the cards.
- **Card** (`panel`, with `panel-hover` for the hover of a welcome card and of what is no row of a list to choose from): every working area.
- **Field** (`field`, `field-hover`, `field-press`): text fields, text areas, selects, default buttons, segmented tracks, progress tracks; a sunken fill instead of an outline. `field-press` is also the scrollbar thumb.
- **Rule** (`rule`, `row-rule`): hairlines inside cards, around messages in place and between rows.
- **Ink** (`ink`, `ink-muted`, `ink-faint`): primary text; secondary text (authors, group headers, ghost buttons); metadata and placeholders (hashes, counts). `ink-faint` is the lightest colour text may take (a disabled control, which fades as a whole, is the one exception: see Buttons) and the checkbox border.
- **Tooltip** (`tooltip-card`, `tooltip-card-edge`, `tooltip-chip`): the ground and the hairline of every tooltip, and the chip of the keys of a shortcut in one. The ground is white in light and `field` in dark. The edge shows in both: `rgba(20, 30, 40, 0.14)` in light and `#4a5158` in dark, 2.03:1 on `panel`, as the shadow alone does not part a tooltip from the rows. The chip is `field` in light and `field-press` in dark.
- **Read sign** (`read-sign`): the ground of the sign of a read, over the rows of a list: as `panel` in light, and as `field-hover` in dark, where `panel` is almost the colour of the rows behind it.
- **Rows** (`selection`, `row-current`, `row-hover`; see List rows): `selection` is the ground of the rows selected beside the lead, which is a plate of `ink`, and of selected text; `row-current`, the rows of the commits HEAD reaches in the Log, from edge to edge of the card, in a text search too; `row-hover`, the row under the pointer, `ink` at 4% over whatever ground the row has, so that it also shows on a commit HEAD reaches.

### Named Rules
**The Lane Rule.** A lane colour means a branch or a ref. It never decorates a button, a heading or an empty state. A bullet outside the graph, where it has no lane, is neutral (`ink-muted`), and so is a line that is none of those, as that of the files of a stash (Views).

**The One Filled Pill Rule.** In any card, at most one control is filled with the accent: the action the place exists for.

**The Red Means Loss Rule.** Red marks only an action that loses the user's work or something on a remote. What tidies gikli's own lists, as deleting a Changelist, whose changes go to the Active one, or removing a Repository no longer valid, is never red.

**The Word-Beside-Colour Rule.** File status, notifications and conflicts always say what they are in text, a letter or a sign. A sign counts only with a shape of its own, which no other status shares, and with its word in its tooltip and for a screen reader, as the signs of a file have (File row). Colour confirms; it never carries the meaning alone.

## Typography

**Interface:** Inter (variable, 100 to 900), bundled as `ui/src/fonts/InterVariable.woff2` under the SIL OFL (`ui/public/licenses/Inter-OFL.txt`), with `system-ui, sans-serif` as fallback (`--font-sans`). Provisional per the brief.
**Code, diffs and hashes:** the system monospace (`--font-mono`).

**Character:** a compact desktop scale where rank comes from weight more than size; proportional figures in names and running text, tabular figures only where figures line up in a column or change in place (dates, counts, progress).

Each style is one `font` shorthand token (`--type-view-title`, `--type-title`, `--type-body`, `--type-body-strong`, `--type-small`, `--type-label`, `--type-bullet`, `--type-mono`), with `--weight-medium` (500), `--weight-strong` (600), `--tracking-view-title` and `--tracking-label` for the adjustments.

### Hierarchy
- **View title** (700, 18/24 px, -0.01em): the title of a view.
- **Title** (600, 15/20 px): dialog and section titles, the commit subject in the details.
- **Body** (400, 13/20 px): everything else: rows, fields, messages. Buttons and segmented options take `weight-medium`.
- **Body strong** (600, 13/20 px): card and form headings, primary buttons, the user's own commits in the Log.
- **Small** (400, 12/16 px): hints, notes, tooltips.
- **Label** (600, 11/16 px, 0.06em, uppercase): group headers inside cards only.
- **Bullet** (700, 11.5/16 px): text inside line bullets.
- **Mono** (400, 12/18 px): hashes, diffs, `pre`, `code`, `kbd`.

### Named Rules
**The Four Sizes Rule.** Interface text uses 18, 15, 13 and 12 px (11 px only for uppercase labels, 11.5 px only in bullets). A new size needs a new token and a line here.

**The Tabular Rule.** Text uses Inter's proportional figures. `font-variant-numeric: tabular-nums` applies only to text whose figures line up in a column or change in place, so their width must not move: the dates of the Log, the file history and the Stashes (at the right of each row) and of the commit details; the incoming and outgoing counts of the Status area and of the Branches pane; the count on the Repository selector and every other count badge (the tabs the row hides, the files of a group of changes, the refs a row of the Log leaves out), the step and the files in conflict of an Operation in progress, and what Commit takes in the commit panel (how many files are ticked); and the percent of a running operation in the Operation strip. It is set in one rule at the end of `ui/src/styles.css` (the last, because the `font` shorthand of a component resets it), which lists those components; a new component that shows such figures joins that list, and nothing else sets it, the root least of all. Why: Inter's `tnum` does more than fix the width of the digits. It also draws the hyphen 41 % wider and changes the space and the punctuation, so on the root every hyphen of a Project, Repository, branch or hook name (`gikli-205-wsl`, `post-checkout`) looked spaced out. Mono text (hashes, diffs, `code`, `pre`, `kbd`) needs none: the system monospace has fixed-width figures already. `npm run test:design` checks that one rule sets it and that it names components.

**The Path Rule.** A path the UI shows as a value breaks across lines only after a `\` or a `/`, with the separator staying at the end of the line, so that each line ends on a whole folder name (a drive such as `C:\`, a scheme such as `https://` and the `\\` of a network path stay with the name after them): `target\demo-207\` and then `clones\missing`, never `demo-` and then `207\clones\missing`. `pathNodes` and `showPaths` in `ui/src/dom.ts` draw it, with a `<wbr>` after each separator, and each hyphen or space inside a folder name, with the character at each side of it, in a `path-joined` span that does not wrap, since a browser would break there too (the rule is in `ui/src/path-wrap.ts`, with its tests); neither is a character, so what the user selects and copies is the path as it is. The element that shows the path keeps `overflow-wrap: anywhere`, so that one folder name longer than the line still breaks where it must. It applies to the paths the UI shows as a value where they wrap: the Folder and URL of the tab of a clone, the Folder of the tab of a Project that did not open, a Repository named in the Operation strip, in the question on closing a tab and in a notification, a file's path in the conflicts, in the files that block a checkout or a merge, in the questions before an action (a branch in their title too), in the files of the push dialog, of Rollback and of those a merge commit would leave out, the path a change was moved from, and the tooltip, in which the path its element carries and each word with a separator are taken for paths (Tooltips): a branch name such as `feature/faq` breaks there too, and there a name longer than the line may also break at its hyphens, instead of in the middle of a word. A separator that starts a path, or comes next to another, as the `\\` of a network path or the `///` of a URL, stays with the name after it, so a line never ends on it alone. A path in one line that an ellipsis cuts, as in a list row or in the title of the diff and of a file history (View header), is left as it is. A path inside a sentence that the UI does not build from a value it holds, as in the message of an error, is left as it is. A new element that shows a path draws it with `pathNodes` or `showPaths`, and never with `textContent`.

## Layout

**Built now:** the native title bar; the Navigation bar down the left side of the window; at its right, while a tab is open, the strip of Project tabs (44 px), one tab for each open Project, a button, while the row hides some, that lists them, and the + that opens, clones or creates a Project from a menu; the welcome screen while no tab is open, without the strip, and in a start that takes long while no tab is in view; a warning when git cannot be used, a card over every view but Settings, which says it in place, and 8 px from the top of the window while the strip is hidden; then the view in view, its header on the ground, with the capsule of its Operation in progress, and its cards 8 px from the window edges and from each other. The window foot stays below what scrolls: one row (`--space-9`) that keeps its height whatever shows, with the Status area at its left and the progress of the long operations at its right (below, Operation strip): those of the tab in view and the window's own, for the operations no open tab shows. The Branch selector opens over the views from the Status area and takes no room in the layout (Views). Every form and question opens as a modal dialog over the window (below, Dialogs). Settings and the Operation Log are views of gikli, not of a Project: they belong to no Project (the Operation Log lists the git commands of every one). One of them shows laid over the Project's views, from the top of the area right of the Navigation bar: the strip of Project tabs gives way to it, the window title names it ("Settings – gikli", "Operation Log – gikli"), and the foot keeps its row with only its right part, which shows the window's own operations, without the Status area and the operations of the tab in view; a window with no tab open and the welcome screen have it too. So nothing on screen names a Project or belongs to one, and none reads as the settings or the log of the tab that was in view. Its errors show under its own header (below, View header). Its back button and Escape go back to where the user was: the Project that was in view, on the view it was on, or the welcome screen while no tab is open; a view of the main capsule, a Project that opens, or a folder a later launch of gikli hands over, whether it opens or not, leaves it too; and the strip, while a tab is open, the title and the foot of the tab in view come back. The Log is three cards side by side (below, Log): the Branches pane (`--size-log-branches`, 220 px) beside the Navigation bar, the graph with the search above it (flexible), and the selected commit (`--size-log-side`, 340 px); the two side cards are side panes (below), which the user can put away and which float over the graph with little room. A file history opens over the view it came from with its own header, then its revisions and the selected one as two cards, the second under the first, or beside it from 1280 px of window. Changes is a card with the changes of the Repository in view (flexible) and the commit panel's card beside it (`--size-commit-panel`, 360 px, and `--size-commit-panel-narrow`, 320 px, in a window of 960 px or less), so that Commit is always in sight; both are as high as the window lets them and each scrolls on its own. The filters of the Log and the titles of the diff and of a file history take one line at every width of the window. The window opens at 1200 × 760 px the first time, shrunk to fit the screen, and its least size is 800 × 520 px: no view is drawn for a narrower or a lower one. A Project of several Repositories shows one at a time, the one the Repository selector in its Project tab chose, in every view and in the Status area.

**Direction** (the window, from the top, for later tickets):
1. **Native title bar.**
2. **Project tabs** (built; 44 px strip on the ground, only while a tab is open), starting after the Navigation bar column; the tab in view holds the Repository selector of its Project, where it has one; the button of the tabs the row hides, while it shows, and the + end the row.
3. **Navigation bar** (built; 48 px column on the ground): its capsules at the right end of the column, 8 px from the window edge and 8 px from the cards, the gap the cards keep from each other; the main capsule (Changes, Log, Stashes) centred vertically; the foot capsule (Operation Log, Settings) 36 px above the bottom edge, from `docs/design/refs/nav-rail-ref.png` as recorded in the brief. In a window too short for both with the main one centred, the main capsule moves up rather than over the foot one.
4. **View header** (built; 44 px, on the ground): the back arrow and the title at the left; the capsule of an Operation in progress after them; the capsules of the view's actions pinned at the right end, then its values.
5. **The banner of an Operation in progress** (built) in the view header, on a line of its own under the title only where it does not fit, and the **notices** (built) over the bottom left of the view's cards, in no row of their own.
6. **The view's cards**, 8 px apart, 8 px from the right edge. Changes (built): changes card (flexible) and commit card (360 px, 320 px in a window of 960 px or less). Log (built): Branches card (220 px), graph card (flexible), details card (340 px). Stashes (built): the stashes card (26 % of the width, between 250 and 360 px), its open stash holding its files, and the diff card (flexible), side by side at every width and both as high as the view. Operation Log and Settings (built): one card each, which scrolls inside. No card is resizable, and only the side panes of the Log and the Stashes can be put away; below 1280 px the selected revision of a file history is under its revisions.
7. **Operation strip** (built): the progress of the long operations, at the right end of the row of the Status area, which never grows.
8. **Status area** (built; 32 px, on the ground): at the left of that row.

Spacing follows a 4 px base (`--space-1` to `--space-9`: 2, 4, 6, 8, 12, 16, 20, 24, 32 px) and `--space-indent` (16 px) for each level of a tree or a nested file list. Sizes are tokens too: `--size-title-mark-min` (128 px) and `--size-title-mark-keep` (220 px), what the mark of a filter in a view header shortens down to and what it keeps beside the capsule of an Operation, `--size-row` and `--size-control` (28 px), `--size-control-large` (34 px, the commit panel's buttons), `--size-icon` (16 px), `--size-checkbox` (15 px), `--size-bullet` (20 px), `--size-progress` (4 px), `--size-operation-progress` (160 px, the bar of an operation in the list of running operations) and `--size-operation-progress-compact` (96 px, the one beside its words in the foot and in a dialog's line), `--size-operation-slot-max` (640 px, the widest the progress at the right of the Status area's row gets, and the list it opens), `--size-menu-min` (180 px, the narrowest context menu), `--size-notice` (456 px, the widest notice), `--size-tooltip-max` (360 px, the widest tooltip). The window shell has its own: `--size-navigation-bar` (48 px, the column: the capsule and the 8 px between it and the window edge), `--size-navigation-capsule` (40 px), `--size-navigation-item` (32 px), `--size-navigation-foot` (36 px, under the foot capsule), `--size-strip` (44 px, the strip of Project tabs), `--size-tab` (30 px, a tab's height), `--size-tab-min` and `--size-tab-max` (96 and 200 px, how narrow and how wide a tab gets), `--size-tab-name-max` (180 px, the widest the Project's name gets in the tab that holds the Repository selector), `--size-tab-fade` (24 px, how far the row of tabs fades at an edge where it cuts a tab off), `--size-tab-close` (24 px, a tab's close button, with `--size-icon-small`, 14 px, its icon and its spinner), `--size-marker` (8 px, the dot or ring a tab marks its Project with), `--size-welcome` (600 px, the widest the welcome screen gets), `--size-dialog` (440 px, the widest a modal dialog gets), `--size-dialog-medium` (560 px, the widest a medium modal dialog gets), `--size-dialog-wide` (920 px, the widest a wide modal dialog gets), `--size-field-min` (12 em, the narrowest a field gets beside another in a modal dialog before they stack), `--size-view-header` (44 px), `--size-view-title-min` (240 px, the least width a title has in a view header before it takes a line of its own under the capsules), `--size-repository-name-min` (4ch, what the name of the Repository in view keeps however little room the selector has), `--size-repository-selector-max` (200 px, the widest the Repository selector gets), `--size-branch-select-max` (240 px, the widest the Branch of a file history gets), `--size-view-filter-max` (560 px, the widest the select that filters what a view shows gets in its header, wide enough for the whole paths that tell two Projects of the same name apart), `--size-count` (18 px, the counts on the Repository selector) and `--size-icon-count` (12 px, the sign in the count of those no longer valid), `--size-commit-panel` and `--size-commit-panel-narrow` (360 and 320 px, the commit panel beside the changes, the second in a window of 960 px or less), `--size-history-files` (30 % of its card between 220 and 320 px, the column of the files of a revision beside its diff), `--size-commit-message-min` (96 px, the least height of its message), `--size-previous-messages-min` (12 em, the least width of its select of previous messages beside Amend), `--size-band` and `--size-band-comment` (32 and 52 px, the band of a group of changes, without and with the line of a comment), `--size-group-name-max` (240 px, the widest the name in that band gets), `--size-station` (11 px, a station of the line of the files of a stash), `--size-change-mark` (3 px, the mark in a diff's gutter beside each changed line), `--size-settings` (720 px, the widest the groups of Settings get), `--size-stash-card` (26 % of the width between 250 and 360 px, the card of the stashes beside the diff), `--size-stash-cards-min` (360 px, the least height of the two cards of the Stashes, below which the view scrolls whole), `--size-stash-row` (44 px, the row of a stash), `--size-path-cut` (1.8 em, the least room the folders of a path keep on a line too narrow for it), `--size-conflict-min` (240 px, the least width the path of a file in conflict has beside its buttons, before they go under it), `--size-push-files-min` (160 px, the least width of the column of a commit's files in the push dialog) and `--size-pane-min` (240 px, the least height of a screen that takes the room of its view: the diff, the Operation Log, the Stashes, a file history; and of the box of the commits and their changes in the push dialog), `--size-log-branches` (220 px) and `--size-log-side` (340 px), the side cards of the Log, and `--size-log-graph-min` (540 px), the least width a side card leaves the graph beside it; `--size-log-author` (96 px), `--size-log-date` (100 px) and `--size-log-hash` (72 px), the columns of a commit row in the Log and the file history; `--size-log-search` (200 px) and `--size-log-go-to` (170 px), what the Log's search and Go to grow from, `--size-log-go-to-max` (240 px), the widest Go to gets; `--size-field-action` (24 px, a button at the end of a field); `--size-path-title-cut` and `--size-path-after-keep` (1.25 and 4 em, what a title of a path keeps of its folders and of what follows it); `--size-log-bullet-max` (160 px), `--size-log-bullet-min` (84 px) and `--size-log-subject-min` (120 px), the widest a ref's bullet gets, the width it is cut down to before the subject of a commit gives up the rest, and the least the subject keeps before the bullet gives up any room in the Log, and `--size-bullet-icon` (12 px), the sign inside a bullet. The widths of the other columns and lists stay in `styles.css` until the layout tickets replace them.

**Side panes** (built, `ui/src/side-pane.ts`; which show and where, `ui/src/log-panes.ts`): the Branches pane and the card of the selected commit in the Log, and the Stashes pane, the card of the stashes, in the Stashes. Each has a toggle icon button in the view header, pressed while its pane shows.
- **Beside or floating.** A pane of the Log takes a column beside the graph while that leaves the graph 540 px or more. The commit details take theirs first: they fit from a window of 952 px, and both panes from 1180 px; with the details put away the branches fit from 832 px. With no room beside, the pane floats over the graph's card, under the bar of its filters, at its own edge and down to the foot of the card, as wide as beside and no wider than the view, with `--shadow-overlay`. The card of the stashes never floats.
- **A floating pane** starts put away. The button brings it and closes it, and Escape in the Log closes every floating pane, unless something takes it first (a list, a menu, a search with text). The commit details open as the user clicks a commit or presses Enter on it (not with Ctrl or Shift, which select several commits); the arrow keys update them while they are open, and do not open them. Picking a branch leaves its pane open.
- **Kept.** Whether each pane beside is put away is a setting for every Project; the three start open. What was done with a floating pane is not kept.
- **Motion** (Motion, below). The card beside takes the room a pane leaves as it goes, so its edge goes with the pane's, with no gap; the pane keeps its width meanwhile. The rows of the Log do not scroll.
- **Accessibility.** A pane put away, or on its way out, is `inert` and takes no focus; the focus it had goes to its button. The buttons say with `aria-pressed` whether their pane shows, and name it (`aria-controls`).
- **With no stash to show**, the card of the stashes takes the room of the view whatever is kept, and its button is disabled.

### Named Rules
**The Density Rule.** Lists are 28 px per row with no extra padding. Space goes between groups, never inside rows. One exception: the row of a stash has two lines (44 px), as in one column its message leaves no room for the branch and the date that tell it from the others.

**The Room That Is There Rule.** Anything that shows for a while takes room that is already there: a place kept for it whether or not it shows (a fixed row, a line kept in a dialog), or an overlay over the views; never a row added to the layout. It shows after `--delay-progress-reveal` (400 ms) and, once shown, stays at least `--duration-progress-min` (600 ms); what ends sooner shows nothing. For what is left of that time after it ends, it says how it ended and offers no action that no longer applies. The progress of a long operation and the notices (Notices) follow it, the notices with a time of their own: they show at once, and news folds after 6 s. The capsule of an Operation in progress, a state that shows at once and stays as long as it lasts, takes the room the title leaves in the view header, and a line of its own only where it does not fit there (Banners). A message in place that says why the action of a dialog failed is an exception, as it stays until the user acts: the card grows once, when it shows, above the line kept for what runs. The Branch selector is such an overlay, whose size never hangs on what it lists (Views). A read of the commits of the Log or of a file history follows it with a band and a sign over the list (Reading a list, under Progress).

## Elevation & Depth

Depth is tonal first: cards are lighter than the ground (light) or a step above it (dark). Shadows are minimal and structural. In dark the step from `ground` to `panel` is too small to read alone, so the 1 px light ring of the card shadow draws the edge of every card; it stays above the `panel` fill and below the `rule` hairlines inside the cards.

### Shadow Vocabulary
- **Card** (`--shadow-card`; light `0 1px 2px rgba(20,30,40,.06), 0 0 0 1px rgba(20,30,40,.05)`, dark `0 1px 2px rgba(0,0,0,.3), 0 0 0 1px rgba(255,255,255,.1)`): every card, the Navigation bar capsules, the Project tab in view, the cards of the welcome screen and the line that says git cannot be used.
- **Overlay** (`--shadow-overlay`; light `0 8px 24px rgba(20,30,40,.16), 0 0 0 1px rgba(20,30,40,.06)`, dark `0 8px 24px rgba(0,0,0,.5), 0 0 0 1px rgba(255,255,255,.06)`): notices and the list their count opens, context menus, the lists of selects, the branch selector, modal dialogs, tooltips, a floating side pane and the sign of a read.
- **Scrim** (`--scrim`; light `rgba(10,14,18,.40)`, dark `rgba(0,0,0,.55)`): over the window behind a modal dialog.

### Named Rules
**The Two Shadows Rule.** There are exactly two shadows, card and overlay. Hover never lifts anything. In forced-colors mode they give way to an outline (below).

**The No Card In A Card Rule.** A section inside a card is outlined with a `rule` hairline (the message in place), never raised as a second card.

### Forced colors (Windows contrast themes)
In forced-colors mode (`@media (forced-colors: active)`) the browser drops every `box-shadow` and replaces backgrounds and text with the system colors, so what a shadow or a fill alone marks would disappear. The UI keeps these things, in the last block of `ui/src/styles.css` before the tabular figures, and adds no third shadow:
- **Edges.** Every surface that takes `--shadow-card` or `--shadow-overlay` (the cards, the Navigation bar capsules, the welcome cards, the notices and the list their count opens, the sign of a read, the messages in place on the ground of the window, context menus, the lists of selects, the branch selector, modal dialogs and tooltips) gets a `--line-hairline` outline in `CanvasText`. An outline, not a border, so it takes no room and nothing moves. The chip of a shortcut in a tooltip, which loses its fill, gets one too. The three that lose the shadow inside a card for a border of their own (the Operation strip in a modal dialog, the diff preview in a file history and in the push dialog) keep that border alone. A message in place inside a card is outlined in the other themes too, and the mode paints that outline in a system color. `npm run test:design` fails when a selector that sets a shadow is missing from the block. The captures show views, two dialogs, a menu, the list of a select and tooltips; the welcome cards are held by that test.
- **The band of a read** runs in `Highlight` on `Canvas`, its backgrounds kept with `forced-color-adjust: none`, as the mode would replace them and leave no band to see.
- **Buttons.** A default or danger button and a select have a `--line-hairline` outline in `ButtonText`, inside the button, so that nothing moves and no scrolling area cuts it. A primary button, the filled confirm among them, is filled with `Highlight`, its text in `HighlightText`, and stays the one filled button of its place; its focus ring is in `CanvasText`, to part it from the fill. A ghost or icon button (the Repository selector among them), an item of the Navigation bar and a Recent Project on the welcome screen have no edge at rest, as they have no fill in the other themes. The pointer adds a hairline and a press another: the edge gets thicker, a button without one gets it, and a primary one shows it in `HighlightText` inside its fill, as a pressed toggle does. A select keeps its edge under the pointer, as it keeps its fill. The count of the notices has a `--line-outline` edge while its list is open, and the bullet of the Status area while the Branch selector is, as their fill says it in the other themes. Disabled, the edge is `GrayText` as the words are, and a primary button has that edge and no fill. While the keyboard's focus is on a button its ring takes the place of the edge. A row, a Project tab, an item of a menu and a link are buttons only to the keyboard and get no edge, but for Add and Remove in the list of the Repository selector; the bullet of the Status area keeps its border, which the pointer thickens. A welcome card, a surface and a button at once, has the `CanvasText` edge of a surface, which the pointer and a press thicken and which is `GrayText` disabled.
- **The view in view of the Navigation bar** is filled with `Highlight`, its icon in `HighlightText`, hovered too, as `accent-wash` and the accent mean nothing in this mode, and ringed with a `--line-outline` outline in `CanvasText`, so that a fill is not all that marks it; while the keyboard's focus is on it the global focus ring takes the place of that ring.
- **The Project tab in view** is outlined with `--line-outline` in `Highlight`, which is also its edge: the other tabs, text on the ground, have none.
- **A ticked or indeterminate checkbox** is filled and edged with `Highlight`, its check or dash drawn in `HighlightText`, and keeps them with `forced-color-adjust: none`, since its whole mark is a background; an empty one is as the mode draws it. A disabled box, in any of the three states, has no fill: its edge and its mark are `GrayText` on `Canvas`. The keyboard's focus ring goes around a box in `CanvasText`, filled or empty.
- **A selected row of a list** is filled with `Highlight` in the shape of its plate, with its text, its bullets, its checkbox and the sign of a file in `HighlightText`, as every sign is in the colour of the text of its row and its shape tells it apart; the check of a staged file is a background, so it is drawn in `CanvasText`, or `HighlightText` on such a row; the station of a file of a stash, beside the plate, stays as the others. The lead has a `--line-hairline` outline in `HighlightText` inside its plate, `--focus-ring` thick while the keyboard's focus is on it. The hover is a `--line-hairline` dashed outline in `CanvasText`, as the mode drops the step of ink.
- **The capsule of an Operation in progress** has the edge of a surface, and its bullet keeps its border. Its route is drawn in `CanvasText` on `Canvas`, and the station it stopped at, larger than the others, is ringed in `Highlight`.
- **The active item of a menu, or of the list of a select,** is filled with `Highlight`, its text and icons in `HighlightText`, and the keyboard's ring goes inside the fill, in `HighlightText`.
- **The hovered button of a collapsed merge** in the Log graph has a `--line-hairline` line in `CanvasText` around it in place of its `field-press` ground.
- **The groups of Changes:** the band of each, which loses its fill, has a `--line-hairline` edge in `CanvasText` inside it.
- **The branches, in the Branch selector and the Branches pane:** the band of a group has a `--line-hairline` edge; the search of each, a field with no border, gets one while it has no focus ring, and so does the pane's Group by directory, in `ButtonText`; the chevrons of the directories, masks painted in a background, are drawn in `CanvasText`; and the row the arrow keys are on, in the selector or from the search of the pane, is filled with `Highlight`, as the active item of a menu, with an edge in the pane. The mark of the branch picked, beside the title of the Log, has the edge of a surface.

System colors (`Canvas`, `CanvasText`, `ButtonText`, `Highlight`, `HighlightText`, `GrayText`) are the one place the UI names a color outside `ui/src/tokens.css`: the mode ignores the tokens, and a system color is what it honors. Focus rings are outlines and survive as they are; a context menu that takes the focus itself, and a welcome card, get the global ring back over their edge, and the current Navigation bar item keeps its fill while pressed. An option that only shows is in `GrayText`, as is a ghost button that waits and keeps the focus (the Cancel of an operation once pressed), under the pointer too. The fill of the checked segmented option is not yet marked in this mode; a change that relies on a fill alone to say something adds its mark to that block. `docs/design/after` keeps the captures with `forced-colors: active` emulated (`forced-colors-light` and `forced-colors-dark`).

## Shapes

Rounded, in a fixed scale (`--radius-*`):
- **Pill** (999 px): buttons, single-line fields, selects, segmented tracks and options, progress, line bullets (those of Refs, in the commit details, have 10 px corners, as a name there breaks into lines).
- **12 px** (`xl`): cards.
- **14 px** (`dialog`): dialogs: modal ones and the branch selector.
- **10 px** (`lg`): text areas, messages in place, notices, context menus, the lists of selects, a tooltip of several lines and a bullet whose name breaks into lines.
- **8 px** (`md`): Project tabs, the rows of the Recent Projects on the welcome screen, the band of a group of changes.
- **6 px** (`sm`): a tooltip of one line, the plate of a row of a list, the band of a group of branches, the ground behind the hovered button of a collapsed merge, and the items of a menu and the options of a select, concentric with the 10 px of the list less its 4 px of padding.
- **4 px** (`xs`): checkboxes, the chip of a shortcut in a tooltip, the corners of a conflict block in a diff, those of the square of a merge that hides commits.

Strokes are tokens: `--line-hairline` (1 px: rules, outlines, the edge of a block of selected rows), `--line-checkbox` (1.5 px), `--line-outline` (2 px: bullet outlines, the arrowheads, the cut stub and the square and plus of a merge that hides commits in the graph), `--line-graph` (3 px: the lines and station rings of the Log graph), `--line-route` (3 px: the line of the files of a stash and the rings of its stations; and the ring of the station an Operation in progress stopped at, in its route, whose stretches are dashed with `--route-dash-short`, 2.5 px), `--focus-ring` (2 px) with `--focus-offset` (2 px).

## Components

Every component below is built in `ui/src/styles.css` from the tokens, unless marked **Direction**.

### Buttons
Pill (999 px), 28 px high, Body at `weight-medium`, an optional 16 px Lucide icon 6 px before the label. Colour changes on hover and press over 120 ms; nothing moves. Link is the one variant that is not a pill.

**One variant for each role.** The six view headers have their own rules (View header); everywhere else a role takes the same variant.

| Role | Variant | Icon | Where |
|---|---|---|---|
| The next step | Primary, one at most | No | Last; first in a banner |
| A choice gikli does not recommend (rejected push, host key, Conflicts) | Default, and no primary | No | After the way out |
| The safe way out (Cancel, Keep Tab) | Default, always. The focus says it is safe, not the fill | No | First |
| A supporting action (Browse…, Test, Commit and Push…) | Default | No | Beside what it serves |
| Loses the user's work, or something on a remote | Danger, with a verb that says so | Only Delete branches and the view headers | As its place asks |
| Confirms that loss | Filled danger, no Ctrl+Enter | No | Last, the focus on Cancel |
| Tidies gikli's own lists (Delete a Changelist, Remove a Repository) | Never red | As its place asks | As its place asks |
| An action on a card, repeated in each group | Icon button | Icon only | At the right |
| Any other action on a card | Ghost | Icon and word, never the word alone | At the right |
| The action a row of the Repository selector's list exists for (Add, Remove) | Default, 24 px high | No | At the right, before the icon buttons |
| The header of a panel | Icon button with a tooltip; an option is a toggle | Icon only | At the right |
| An action in a message, a notice or the capsule of an Operation in progress | Default | No | Inside it, in a message in a row under the text |
| Closing | × for a panel, a tab or a notification; "Close" when it is the only action of a dialog | × | |
| Going somewhere else | Link | No | In the text |

An ellipsis says that the action opens a dialog or asks first ("Get…", "Drop Stash…", "Abort…" in the banner). The Cancel of a running operation stays as it is (Operation strip). Get, in the header of a panel of a file history, keeps its word, as an icon would not say that it overwrites the file.

- **Default** (`field` fill, `ink`): any action that is not the one the place exists for. Hover `field-hover`, press `field-press`.
- **Primary** (`accent` fill, `on-accent`, weight 600): the one action a card exists for (The One Filled Pill Rule). Hover `accent-hover`, press `accent-press`. The commit panel's buttons stretch to 34 px.
- **Danger** (default shape, `status-conflicted` text): an action that loses the user's work or something on a remote (The Red Means Loss Rule). Pressed, its text deepens to `danger-hover`, as `status-conflicted` is under 4.5:1 on `field-press` in light. Combined with primary it becomes the filled confirm (`danger` fill, `on-danger`, hover and press `danger-hover`), used only to confirm that loss. Combined with icon it is a header action that deletes (Delete branches, Drop and Clear… in the Stashes).
- **Ghost** (no fill, `ink-muted`, 8 px sides): an action on a card, always after its icon (Stage All, Show all), and the words and Cancel of a running operation. Hover `field` with `ink`, press `field-hover`. One that turns a mode on carries `aria-pressed` and, while the mode lasts, takes `accent-wash` with `accent` text, as the selected option of a segmented choice does, disabled or hovered.
- **Icon** (28 px circle, ghost colours, icon only): compact actions, as those of a view header, of the header of a panel and those that repeat in each group on a card; the icon helper always gives it an `aria-label` and a `title`, so it always has a tooltip. The icon buttons of a view header (View header) name the action in both with its ellipsis ("Push…"), the title adding its key where it has one ("Next File (Ctrl+Alt+Right)"), and carry `aria-keyshortcuts` for it. Danger and primary combine with it: a danger icon button (Drop, Clear… in the Stashes) keeps the red on its icon, and a primary one (Save in the diff) is filled with the accent, hover `accent-hover`, press `accent-press`.
- **Toggle icon button** (an icon button with `aria-pressed`): an option of what a view shows, as Group by folder or Show long edges. Pressed, it takes `accent-wash` with the `accent` icon, hovered or disabled too, as the chosen item of the Navigation bar does; in forced-colors mode `Highlight`. Its accessible name is its name and its tooltip says the name and "(on)" while it is pressed ("Soft wrap (on)"), which `retitle` in `ui/src/tooltip.ts` writes while the pointer is on it without showing the system's tooltip. A pair of them (Expand all merges and Collapse all merges) has the pressed one say how things are, and pressing the pressed one does nothing.
- **Disabled:** one rule for every button of gikli (a header's icon button, a dialog's action, a card's, a menu's), and for every other control that can be disabled (a text field, a select, a checkbox with its words, an option of a segmented choice or of a list): the control keeps its own colours, its icon, its words and, filled, its fill (primary and confirm keep the accent and the `danger` fill; a danger control keeps its red) and shows at `--opacity-disabled` (0.4). It takes no hover or press, and a dimmed label does not dim the input in it a second time. In forced-colors mode the system's `GrayText` says it, on the edge of a button too, and the fade is dropped (Forced colors). A disabled control is exempt from contrast (WCAG), but at 40 % it must still read as disabled next to an enabled one, in light and in dark. A button that waits and keeps the focus (`aria-disabled`, as the Cancel of an operation once pressed) looks the same.
- **Link** (`.log-commit-link`): underlined `accent` text in the type of the text around it, hover `accent-hover`, a pointer cursor and no fill. Only for text that leads to something else, as a hash in a commit message to its commit. What reveals in place, as "Show all {count}", is a ghost button.
- **Focus:** the global 2 px accent ring, 2 px offset.

### Inputs and fields
- **Text field:** `field` fill, no outline at rest, pill, 28 px, 12 px sides.
- **Select** (built, `ui/src/select.ts`, its list in `ui/src/floating-list.ts`): the only way to offer a choice from a list. No view or dialog uses a native `<select>` or `<datalist>`, or styles a list of its own. Use it for a choice among many; use a segmented choice for two to four.
  - **Closed:** the same pill as a text field with Lucide's chevron-down (`--select-chevron`, drawn in `ink-muted` per theme) at the right, the option chosen in Body, ending in an ellipsis where it has no more room. It is as wide as its longest option unless its place sizes it. It keeps its fill under the pointer; disabled, the whole pill is at `--opacity-disabled` (0.4), as every disabled control (see Buttons). It has no visible name of its own: the label beside it, or an accessible name, says what it offers.
  - **Open:** a list under it with the look of a context menu (`panel`, 10 px radius, overlay shadow, 4 px padding, 28 px rows with 6 px corners and 8 px sides, its enter animation), at least as wide as the control and at most `--size-dialog` (wider only when the control is), 4 px from the control and at least that from the window's edges. The control shows no tooltip while its list is open, as it would cover it. It goes above the control when there is no room under it, covers it when there is room on neither side, and scrolls when it is taller than the window (`ui/src/list-place.ts`). The option chosen has Lucide's check in the accent before it and is at `weight-strong`, as the Repository selector marks the Repository in view; every name starts after the room of the check. A name too long for the list ends in an ellipsis, and a path too long starts with one, as its last folders are what tell it from another; the whole of either is in a tooltip. An option that only shows is disabled (`aria-disabled`) and dims as every disabled control (see Buttons). The option in focus is filled with `field`, with the accent ring inset while the keyboard put the focus there.
  - **Keyboard,** as a native select: Enter, Space, Alt+Down and the arrow keys open it, on the option chosen, and typing the start of a name opens it on that option. In the list the arrow keys, Home, End, PageUp, PageDown and typing move; Enter or Space chooses, and so does Ctrl+Enter (⌘+Enter on a Mac), which saves no form while the list is open; Escape closes it with nothing changed and goes no further, so it leaves neither the view nor the dialog under it; Tab closes it and moves on. It closes too on a click elsewhere, when the focus leaves it and when the control stops showing, is scrolled out of the window or is disabled. The focus never leaves the control.
  - **Accessibility:** a button with the `combobox` role, named as its label says, and a `listbox` with the same name; `aria-activedescendant` announces the option in focus and `aria-selected` the one chosen. A click on its label focuses it and opens nothing.
  - **In a modal dialog** the list goes inside the dialog, as its tooltips do, so it shows over it and no card cuts it off.
- **Select as an icon button** (`makeIconSelect` in `ui/src/select.ts`): for choices that run something and are no value to show, as the recent searches of the Log. It shows its icon alone, its name is its accessible name and its tooltip, and no option of its list is marked; the list and the keyboard are those of any select.
- **Filter select:** a select that **filters** what a view shows (`.view-filter`) is the same pill with Lucide's funnel in `ink-muted` inside it, 8 px from its left edge, the text starting 6 px after the icon, as wide as the option chosen, up to `--size-view-filter-max`, with an ellipsis past that; it has no visible label, so its accessible name and its tooltip say what it filters by ("Filter by Project"). While it narrows the view, its pill takes the `accent-wash` fill and the funnel the accent, so the view reads as narrowed; at its first option, which shows everything ("All Projects"), it looks as any select.
- **Text area:** `field` fill, 10 px radius, 8 × 12 px padding, resizes vertically. For messages (commit, comments).
- **Field with an icon** (`.field-with-icon`): a text field with a 16 px Lucide icon in `ink-muted` inside it, 8 px from its left edge, the text starting 6 px after the icon. For a field whose job the icon names: the Log's search and the search of its Branches pane (search), and Go to (locate). A search field clears with Lucide's x in `ink-muted` (`--clear-mark`, as a mask), not the engine's own button.
- **Buttons at the end of a field** (`.field-actions`): icon buttons of `--size-field-action` (24 px, 14 px icons) inside the field's right end, `--space-1` apart, their focus ring with no offset. The field's fill is theirs at rest, so they hover `field-hover` and press `field-press`; a pressed toggle looks as every other. The Log's search has Recent searches (history, a select as an icon button), Regex (regex) and Match case (case-sensitive).
- **Field with suggestions** (built, `ui/src/suggestion-field.ts`): a text field that offers values, as Go to, Pull's Branch and a new branch's name. It takes any text; a suggestion only fills it. Lucide's chevron-down sits inside it at its right, 8 px from the edge, as a select draws it (`--select-chevron`), except while there is nothing to suggest, as a new branch's name in a Repository whose branches have no `/`. Its list is the list of a select, with no option chosen and none in focus until the user takes the focus to one, and it never covers the field, where the user reads what they type: with room neither under nor above, it takes the side with more and scrolls.
  - **When it opens:** as the user types, narrowed to the suggestions that hold the text, whatever the case (a new branch's name suggests only the prefixes that start with it), and closed while none does; with Down or Up, on the first or the last of them, or with Alt, on none; and with the chevron, whole, which a second press closes. Focus or a click in the field opens nothing.
  - **Keyboard:** the cursor stays in the field. Down, Up, PageUp and PageDown move in the list; Left, Right, Home and End move the cursor and take the focus off the list; typing does too. Enter takes the suggestion in focus, and so does Ctrl+Enter (⌘+Enter on a Mac), which then saves no form; with none in focus the list closes and Enter does what it does in that field. Escape closes the list and goes no further; Tab closes it and moves on.
  - **Accessibility:** the field is a `combobox` with `aria-autocomplete="list"`, named as its label says, and the `listbox` has the same name; `aria-activedescendant` announces the suggestion in focus. The chevron is for the pointer alone.
- **Placeholder:** `ink-faint`. **Disabled:** the field at `--opacity-disabled` (see Buttons).
- **Focus:** 2 px accent ring with no offset. **Error:** `aria-invalid="true"` draws the 2 px ring in `error-ink`; the message goes below.
- **Checkbox:** 15 px, 4 px radius, 1.5 px `ink-faint` border on `panel`. Checked and indeterminate fill with the accent and draw in `on-accent`: Lucide's check (`--check-mark`, as a mask) or a short pill bar. Disabled: the checkbox at `--opacity-disabled` (see Buttons). In forced-colors mode system colors tell the three states apart (see Forced colors). A checkbox and its text sit 6 px apart. Use for independent on/off choices and for including files.

### Segmented choice
One choice among a few, shown at once: pills in a sunken `field` track with 2 px padding and gaps. Options are `ink-muted` at `weight-medium`, `ink` on hover; the selected one is `accent-wash` with `accent` text at 600. Each radio covers its whole pill, so it takes the clicks and the focus ring sits on the pill.

### Cards
Every working area: `panel`, 12 px corners, the card shadow, 8 px from the window edges and from the next card. Use a card for a view or a top-level pane, never for a section inside one.

### Commit panel
A card of its own beside the changes (`--size-commit-panel`, or `--size-commit-panel-narrow` in a window of 960 px or less), 12 × 16 px padding, its parts 8 px apart: Commit in Body strong with what Commit takes at its right in Small `ink-muted` (how many files are ticked, or staged in Staging mode, or what to do when none is); Amend last commit and the select of previous messages on one row; the message, a text area with its name as placeholder and accessible name, which takes the room left (at least `--size-commit-message-min`); what the panel asks before a commit (on no branch, during a rebase, a merge that leaves changes out), a warning in place with Cancel, then Commit Anyway, both default buttons, in the row of its actions (Messages in place); what a commit or a push came to, a message in place when it failed; then Commit, primary, and Commit and Push…, default, stretched to the panel's width and 34 px high. It does not list the files: they are ticked in the rows of the changes, and what Commit takes is read out as it changes (`aria-live`). Ctrl+Enter (Cmd+Enter on a Mac) anywhere in the commit panel does what Commit (or its amend form) does, never Commit and Push, and nothing while Commit is disabled; Enter in the message adds a line, and in the fields that ask who commits it saves them and goes on with the commit.

### Empty states
What a list or a card says when it has nothing to show (`emptyState` in `ui/src/empty-state.ts`, its words chosen in `ui/src/empty-states.ts`, which has no DOM and is tested on its own). It says why it is empty: a **fact**, and under it, 4 px apart, a **hint** where the user needs the cause or what to do. A new list or card uses this component, never a line of its own. No icon of its kind, no colour and no button, as an empty list is a state and not a failure: an error keeps its message in place, and what is still being read its "Reading…".
- **Full**, in a card or the box of the push dialog: in the middle of the room the list would take, 24 px of padding, centred (4 px over and under it where the Log has no room for more, so the fact always shows); the fact in Title `ink`, the hint in Small `ink-muted`.
- **Compact**, in a pane, the message of a dialog and the Branch selector: at the start of the list, from the left (centred in the card of the selected commit); the fact in Body strong `ink`, the hint in Small `ink-muted`. A fact with no hint is one quiet line, in Body `ink-muted` (`plainFact`).
- **Names and actions.** A name the words carry (a branch, a search in its quotes, a Project) is at `weight-strong` in the fact, and in `ink` at `weight-medium` in the hint. A path breaks as The Path Rule says, any other name anywhere it must. A hint names an action of the view by its icon (`--size-icon-small`, hidden from assistive technology), then its name in `ink` at `weight-medium`: the control itself stays where it always is.
- **What gives way.** The parts that would only show what is selected in the empty list go, and come back with its first row: the card of the diff of a stash, the card of the revision in the file history, and the commits, files and diff of the push dialog. The Log keeps the card of the selected commit, which says no commit is selected.
- **Screen readers.** In a list whose rows come and go in place (the Log, the Stashes, the file history, the Operation Log, the Branch selector, the box of the push dialog) and in the messages of the dialogs it is read out from a live region that is in the page before the words come. Changes has none, as its commit panel already says there is nothing to commit, nor do a card with no Repository, the card of the selected commit and a list of files, which are read where they stand.

How to choose the words, by why the list is empty. The fact is a short sentence in the present, and "yet" is only for what has not started:

| Kind | Fact | Hint | Example |
|---|---|---|---|
| Done | The good state | What would fill the list | "No uncommitted changes." "What you change in the folder shows here." |
| Not started | "No … yet." | What starts it | "No commits yet." "Make the first one in Changes." |
| Filtered | What was asked, with its words | The control that shows more | "No commits match “cache”." "Clear the search to see every commit." |
| Blocked | What cannot be done | The reason, and the way out | "No remote to pull from." "Push… lets you define one." |
| Waiting for a choice | What is not chosen | What to choose, only while there is something to | "No commit selected." "Select one to see what it changed." |
| Plain fact | One quiet line | None | "No files changed." |

### List rows
Every list, tree and the Log: rows at least 28 px, those the user can choose with the class `.list-row`. The hover, the selection and the keyboard's focus of every list show in one shape, **the plate**: the commits of the Log and its Branches pane, the file history, the Stashes and their files, the files of Changes, and the commits and files of the push dialog. The lists that float (menus, selects, suggestions) keep a look of their own (Menus).
- **The plate** has 6 px corners and is `--space-2` clear of the sides of the card, or 0 where the list's container already insets its rows (the files of the push dialog, the branches, Changes); beside a line with stations, as the files of a stash, it starts after them. It is drawn behind the row's content and takes no room, so nothing moves when a row is selected, hovered or focused. A list whose rows run across its card keeps `--space-2` free above its first row and below its last, and brings a row the keys reach into view with that room around it, so the card never cuts a plate.
- **Beside the map.** In the Log the plate starts after the graph, and in the files of a stash after the column of the stations: it never goes over or under a lane or a station. In Changes there is no map beside the rows, so it goes from side to side of the list. In the Log the rows of the commits HEAD reaches take `row-current` from edge to edge, under the plate.
- **The lead** is the row whose details show and where the arrows start; in a list with a single selection, the selected row. In the Stashes, one tree of the stashes and the files of the open one, it is the file whose diff shows, and the open stash has the plate of the other selected rows (`selection`, outlined in `ink-faint`). In Changes it is the last row clicked without Shift while it is selected, or else the last of those still selected (`ui/src/row-selection.ts`). Its plate is `ink` and all its text `panel`, the muted text and the sign, the path and the details of a file too, one in conflict included. Bullets keep the colour of their lane: the filled ones as they are, the outlined ones on a ground of `panel`, and a detached HEAD's in `ink` on `panel`. A checkbox has its edge in `panel`, keeps its accent fill while ticked, and has none while empty.
- **The other selected rows** have the `selection` ground and a 1 px `ink-faint` outline. Those next to each other are one block, with no line inside it and round corners only at its ends, and the lead sits in it as a plate of its own (`ui/src/row-plate.ts` marks which rows join).
- **Hover** is `row-hover` over whatever ground the row has. A selected row does not change.
- **The row the arrow keys choose**, in a list that keeps the focus while they move its selection (the Log, a file history, the commits of the push dialog), is named by the list's `aria-activedescendant`, so that a screen reader announces it; while the row is not drawn, as when the Log is scrolled far from it, the list names none (`pointAt` in `ui/src/dom.ts`).
- **Keyboard focus** is one 2 px accent ring as the edge of one plate: the lead's, or in Changes and in the Branches pane that of the row with the focus. On ink, 2 px of `panel` part the ring from the plate. The Log and the file history show no ring of their own while a row in view shows it, and do once that row is scrolled out of view.

Tree levels indent by `space-indent`; directories open with Lucide's chevron-right (`--chevron-right`, as a mask), turned down while open.

### Group headers
A group heading inside a card (LOCAL, a remote's name, the parents of a commit): Label style, uppercase, `ink-muted`, 8 px above and 2 px below. Inside cards only. The groups of Changes have a band of their own instead (Groups of Changes).

**The groups of branches** (Recent, Local, Remote, Tags), in the Branch selector and the Branches pane of the Log, have a **band** as title: one row high (`--size-row`), as wide as the plate of a row, 6 px corners (`--radius-sm`), filled with `ground`, 8 px above and 2 px below. Its label keeps the Label style, in `ink` instead of `ink-muted`; at its right, in Small `ink-faint`, how many branches the group lists, or how many a search found. It stays at the top of its list while the group scrolls, with `panel` behind its corners so that no row shows there, and the Branches pane brings a row the keys reach into view below it. The groups of Changes have a band too (Groups of Changes), which differs from this one: 32 px high with 8 px corners, filled with `field` or `accent-wash`, its name in Body strong as the user wrote it, and with a box, an icon, a count and actions. No other group header has a band.

### Menus
Right-click actions, and the lists of actions or choices under a button: `panel` fill, 10 px radius, overlay shadow, 4 px padding, items as left-aligned 28 px rows with 6 px radius and `field` on hover or focus. They mark what is about to happen and a selected row what it happens to, so a menu over a selected row never looks as the row does. A menu is at most `--size-dialog` wide. They enter with the overlay motion. There are seven, and they behave as one (built, `createFloatingMenu` in `ui/src/floating-list.ts`): the menu of a change, of a commit of the Log and of a branch in the Branch selector, each at a right click; and, under its button, the + of the Project tabs, the tabs the row hides, the list of the Repository selector and what the Branch selector lists, whose items are each on or off (`menuitemcheckbox`), with Lucide's check in the accent on those on. The menu of a branch also opens from the ellipsis button of its row and, with the arrow keys on it, with Shift+F10 or the context menu key (Branch selector). A new menu is made with it, and handles none of what follows on its own.
- **Where it opens:** at a right click, with its corner at the pointer (at the row or the branch, from the keyboard), moved in as far as it takes to show whole, `--space-2` from the window's edges. Under a button, `--space-2` below it, or above it when it has no room under and more over: it never covers its button. Where the window has no room for it whole, it scrolls. It takes its place again when the window changes its size or its items come or go, and under a button also when something around it scrolls, so that it goes with the button.
- **Focus:** it takes the focus on its first item that can be chosen (the menu of the tabs the row hides, on the tab in view; the Repository selector's, on the Repository in view), or on itself when none can, so that it still closes.
- **Keyboard:** Down and Up move to the next and the previous item, around the ends, passing over those that are disabled; Home and End go to the first and the last; Enter or Space takes the item. The one exception is the list of the Repository selector, whose rows hold several buttons: there Down and Up go from row to row, around the ends, in the same column (kept past a row with fewer buttons, where the last one takes the focus), Home and End to the first and the last row, and Right and Left along the buttons of the row, stopping at its ends (`stepRowItem` in `ui/src/list-step.ts`). So Down and Enter from the Repository in view chooses the next one, and never takes out the one in view (#580). Escape closes the menu alone, so it leaves neither the view nor the selector under it, and gives the focus back to what opened it: the button, or the row or the list of the Log; the menu of a branch gives it to the search of the Branch selector, where it was.
- **Closing:** as the focus leaves it, as with a click elsewhere, and, under a button, as the focus leaves the button too, or with a click on it, which is the one thing its owner hears for itself. Where a choice keeps it open, the menu's own section says so.

### Tooltips
One family: every tooltip is on `tooltip-card` with `ink` text in Small, `--shadow-overlay` and a `--line-hairline` edge in `tooltip-card-edge` (`CanvasText` in forced colors), at most `--size-tooltip-max` wide and no wider than its widest line, so that a wrapped text leaves no empty space at its right. One of a single line has 6 px corners (`--radius-sm`) and 4 × 8 px padding; one of several, and a card, 10 px corners (`--radius-lg`) and 8 × 12 px.

**When it comes.** The `title` attribute is the tooltip text and stays the accessible description, whole and with its own words: what `ui/src/tooltip.ts` draws is for the eye and hidden from assistive technology. It shows after 500 ms of hover or on keyboard focus (for an editor, marked `data-tooltip-focus="tab"`, only the focus Tab brings, as gikli moves the focus into the local side of a diff as it opens, and any key pressed in the editor hides it, as it covers lines of it); while one shows, or up to 300 ms after it went because the pointer left, the next one comes at once (`ui/src/tooltip-delay.ts`). It moves the `title` aside while the pointer is on the element so the system tooltip does not show too, and gives it back when the pointer leaves. An element with a title inside another with one, as a folded row in a side of a diff, has its own tooltip. Escape, a click or a scroll hides it, and the next one waits its 500 ms again. While Settings, the Operation Log or a file history shows, an Escape that hides a tooltip does only that, even held down, and the next press leaves the view; a modal dialog closes on the Escape that hides one. The tooltip of an element in a modal dialog goes in the dialog, so it shows over it. It never takes the pointer or the focus, and holds nothing to click, so it does not meet WCAG 1.4.13 (hoverable), a limit the maintainer accepted.

**When it does not show.** A tooltip whose text is already whole on screen in its own element stays away; it shows as soon as the element cuts its text. A silent one still keeps its `title` aside while the pointer is on it, so that the system's does not show in its place.

**Its parts** are told from the text and from what the element already carries (`ui/src/tooltip-parts.ts`), so an element says its tooltip with `title` alone:
- **A shortcut** in brackets, on an element with `aria-keyshortcuts`, shows without the brackets in a chip (`ink-muted` on `tooltip-chip`, `--radius-xs`). A tooltip that is only a shortcut ("Ctrl+Enter") is the chip alone.
- **"(on)"** of a pressed toggle (`aria-pressed`) shows as "on", in `accent` at `weight-strong`.
- **A path or the name of a branch inside a text:** its folders in `ink-muted` and its name in `ink` at `weight-strong`. A path the element carries, and the one a renamed file came from, stays one path whatever spaces it holds (`data-path`, `data-tooltip-path`, and `data-tooltip-named` for one the text says inside it, where the text alone does not tell it apart). In what the user wrote (a commit's subject, a stash's message, a Changelist's comment, description and name, an option of a list that is no path) a word with a separator, as "and/or", stays as written; one word alone is still a name.
- **A path that is the subject of its tooltip:** its name in Body strong; its folders in Small `ink-muted`, with no separator at the end; and 8 px under them what the text says of it, in Small `ink`: the status of a file after its sign ("Untracked"), or the state of a Project ("Uncommitted changes"). The detail of a status ("from src/ui/badge.ts") stays in `ink-muted`. This is for the path of a file with its status, whatever its length; for a path with more lines under it, as that of a Project tab; and for a path alone that does not fit on one line. A shorter path alone stays on one line, and the name of a branch never takes this form.
- **A first line that only introduces the rest**, as "The commit message starts from this comment:", is in `ink-muted`.
- A path breaks after a separator (The Path Rule), and a name longer than the line may also break at its hyphens.

**A long text** of more than 12 lines shows the first 10 and then "52 more lines", in `ink-muted`; it shows fewer where neither side of its element has room for those, so it never leaves the window or lies over its element (`ui/src/tooltip-lines.ts`). The whole text stays in the accessible description, and a Changelist's comment is whole in the form of "Comment on …".

**Its place** (`ui/src/tooltip-place.ts`, cards included) is always inside the window, `--space-3` from its element and from the edges:
- **Under its element, starting at its left edge**, or over it when it does not fit under and there is more room over it. For an element up to 48 px wide, as an icon, it starts up to 60 px before the centre of the element, so a short one is centred.
- **`data-tooltip-side`** (`right`, as the items of the Navigation bar; `left`, as the rows of the menu of the tabs the row hides): beside the whole menu, list or capsule the element is in, level with the element, at the side it asks for. With no room there, at the other side; with none at either, under the whole menu, and as the last resort by the rule above. It is never squeezed into a narrow strip.
- **The options of Pull:** under the whole group of options, starting at the option's left edge, so it hides none of the others.
- At the element `data-tooltip-anchor` names instead of its own, for one too tall to anchor to, as the local side of a diff, whose tooltip goes under its label.

Give every icon-only control a `title`, and every button with a keyboard shortcut one that names it: "Ctrl+Enter", "⌘↩" on a Mac, with the shortcut in `aria-keyshortcuts` too (`Control+Enter`, `Meta+Enter` on a Mac). An icon-only action has its full name as its title (a view header's actions, View header), so its tooltip is how a new user learns the icon; a toggle's adds "(on)" while it is pressed.

**A card.** An element can give its tooltip content to draw besides its `title` (`giveCard`), which stays its accessible description: the card is hidden from assistive technology, which gets the title. It looks and goes as a tooltip of several lines, with `--space-4` × `--space-5` padding; where neither side of its element holds it all, it draws less rather than lie over it. The count and the bullets of a row of the Log have one (Line bullet).

### Banners
**The banner of an Operation in progress** (built, `ui/src/operation-banner.ts`) is a **capsule in the header of the view in view**, right after the title and the mark of a filter where there is one, before its tag and the capsules of the view's actions, drawn as they are: `panel`, pill radius, `--shadow-card`, 36 px, its words in Small type. It is a state, not news, so it has no dismiss button and is no notice (Notices), and it goes when the operation is over, whoever ended it. It shows in every view of the tab and in the header of a screen opened over one, as the diff or a file history. It is about the Repository in view alone (the others keep their marker in the Repository selector). It holds, in this order:
- **A bullet** with the operation and its step, "Rebasing 4 of 12" or "Merging": a line bullet with no lane, `warning-ink` with `panel` text while files are in conflict, `accent` with `on-accent` once none is.
- **The route** (`ui/src/operation-route.ts`, `aria-hidden`, as the bullet says the step): for an operation with a step, a station for each commit, 13 px apart, those done filled in `ink-muted`, the one it stopped at larger and ringed in the colour of the bullet, those left hollow; for a merge, two lines that join at such a station. With no step, none. It is neutral, as The Lane Rule says of what is outside the graph. Past 12 commits it stays in the room of 12: the first, the last and those around where it stopped, with a dashed stretch for what it leaves out, always two commits or more.
- **The names**, at `weight-strong`: "**feature/tls** onto **main**", "into" for a merge. What git does not keep is left out.
- **The files in conflict**: "2 files in conflict", or "no file in conflict". The count comes from the changes, read apart: until they have it, "files in conflict".
- **Its actions**, in the order the core gives them: the next step first, as the one filled pill (Resolve… while files are in conflict, then Continue or Commit Merge), Skip Commit as a default button and Abort… as a danger default one, `--space-4` further apart, as it loses the resolution so far. They take the fills of any other button, `field` at rest, as `panel` on `panel` has no shape. Every button waits while one action is taken, in a capsule drawn again meanwhile too, as every disabled control does (Buttons).

**When there is no room** (`ui/src/operation-capsule-fit.ts` decides it from the widths of the parts, and `operation-capsule.ts` measures them and the room), this gives way, in this order, by what fits and not by the width of the window: each name ends in an ellipsis, from 200 px at most to 72 px, with the whole name in its tooltip; the route goes; the names go; the words get short ("Rebasing 4/12", "Picking 4/12", "2 conflicts") and the words and the buttons closer among themselves; the capsule takes a line of its own under the title, in line with the cards' edges and 8 px above them, and starts again with that room; at the least size of the window that line holds the actions beside the words in short. The actions never shorten, never wrap inside the pill and never go into a menu. The title gives nothing up: the capsule has only what it leaves of its line, and none when it wraps; the mark of a filter beside it gives up its width for the capsule, down to `--size-title-mark-keep`. So the cards move only for the line of its own, and at 1200 px, the width gikli opens at, the capsule fits beside the title in Changes and in the Log of a Project with one Repository.

The capsule is a group named after all it says, whole, whatever shows ("Rebasing 4 of 12, feature/tls onto main, 2 files in conflict", after its Repository where the Project holds several), which is also the tooltip of its words once some of them gave way; a live region in the foot, or in the modal dialog that shows, says the same as it comes and changes. The conflicts dialog it opened gives the focus back to its next step. `npm run test:design` checks its bullet and its danger action in both themes. Why one of its actions failed is a notice.

### Messages in place
A **message in place** (built, `messageInPlace` in `ui/src/message-in-place.ts`, the `.message` class) says something where it happened, in a view, a dialog or the window: why something failed, what to know before going on, or how a test went. One element for all of them, in three tones:

- **Ground:** `panel` with the text in `ink`, whatever the tone; 10 px radius, 8 × 12 px padding. In a card it is an outlined section, a `--line-hairline` outline in `rule`, as a card never holds a card. On the ground of the window (the line that says git cannot be used, the errors of Settings and of the Operation Log under their header, the welcome screen, what the window reports above the title of the tab of a clone or of a Project that did not open) it is a card, with `--shadow-card` in place of the outline: its place has the class `messages-on-ground`.
- **Tone:** in a 16 px icon before the text, level with its first line, and never in the ground: `info` in `accent`, `triangle-alert` in `warning-ink`, `circle-x` in `status-conflicted`. The shape tells it with no colour, and a screen reader hears a word before the text (Information, Warning, Error). `npm run test:design` checks the three on `panel` at 3:1, and `ink` on `panel` and `field`, in both themes.
- **Text:** Body, in line in all of them, 36 px from the edge. In an explained failure what went wrong is in `weight-strong` and what to do next in regular weight, 8 px apart.
- **What git or a hook wrote** goes in a block of Mono type on `field` in `ink`, 8 px radius, 8 px padding, up to 200 px high and scrolling past that; the block is a region named after what it holds (Hook output, Signing output) and one stop of the Tab key, between the message and the actions, so the arrow keys and Page Up and Page Down scroll it; the keyboard's focus shows the focus ring inset on it, as in lists, a click none.
- **Actions:** in a row under the text, 8 px apart, default buttons with their usual `field` fill, or danger ones, as Discard My Edits… under why the diff could not be saved (Buttons).
- **Room around:** 8 px from the edges of a card that gives its content none, as the diff, the Log and the Stashes; in a card with a padding of its own, as a dialog or the commit panel, it takes the width of the content, and the gap of the card parts it from the rest.
- **When it goes:** each place says when. Once what an explained failure offers is done, a plain `ink-muted` note takes the place of the message, or, while the message holds a button still of use, the message stays with the info tone. In the Log, why an action failed stays until the user's next action there, and why a read of the commits failed until one ends well; neither the start nor the end of a read takes the first away. With both, the action's shows first, 8 px over the other, and either shows over what the Log says of its commits, as that it found none (`ui/src/log-messages.ts`).

The errors with no place of their own and the notifications are notices (Notices). What a view or a dialog says that is no message, as that it reads something or what it last did, is a plain note in `ink-muted`; that there is nothing to show is an empty state (Empty states).

**The line that says git cannot be used** keeps its place over the views, as nothing works without git: a message in place with the warning tone, on the ground, with Open Settings, which opens Settings with the focus on the path to git. Settings say it themselves, beside the title of their Git group, without the button.

### Notices

What gikli has to say about a Project, with no place of its own in a view, is a **notice** (built, `ui/src/notices.ts`): a card over the bottom left of the view in view, 8 px inside its cards and above the foot. It takes no room in the layout, so the cards do not move when one comes, folds or goes (The Room That Is There Rule). `panel`, 10 px radius, `--shadow-overlay`, up to 456 px wide (`--size-notice`), which leaves the Commit buttons clear at 960 px of window and wider. Several stack 8 px apart, the newest at the bottom.

- **Anatomy:** a 16 px icon, the message in `ink`, what a hook wrote in a Mono block on `field` (as in a message in place), the actions in a row under the message, and the dismiss (x) at the top right. The icon and the dismiss line up with the first line of the message.
- **Tone:** in the icon alone, never in the ground: `info` in `accent` for news, `triangle-alert` in `warning-ink` for what needs attention, `circle-x` in `status-conflicted` for a failure. `npm run test:design` checks the three on `panel` at 3:1, in both themes.
- **Actions:** the variants of Buttons, a default one with its usual `field` fill. Drop Stash… and Delete {remote}/{branch} Too… are danger ones, as they lose work or a branch of a remote, and ask first (Dialogs, Questions before an action). Several unmerged branches deleted at once offer one View Commits…, whose dialog lists the commits under the branch each was of.
- **Notifications:** each shows only in the tab of its Project, and stays until the user acts on it or dismisses it, or until what it says is over. Its message names its Repository as the Operation strip does: by its path in the Project's folder where the Project holds several Repositories, and not at all where it holds one. The two notifications of a hook that runs once git's work is done are warnings: one says the user cancelled the operation while the hook ran (`hookNotFinished`), the other that the hook failed (`hookFailed`), and shows what git and the hook wrote.
- **News folds** (`ui/src/notice-folding.ts`): a notification with the info tone goes, after 6 s, into a count in the foot, right after what the Status area says of HEAD: "2 notifications", a ghost button in Small with the info icon. The 6 s run only while it can be seen: its tab in view, the window in front and no modal dialog open; and they wait while the pointer or the focus is on it, one of its actions runs, or the Branch selector covers it, as behind a dialog. The selector goes over the notices, which stay where they are. It fades down over `--duration-enter`, or goes at once under `prefers-reduced-motion: reduce`. Folding is not dismissing. Warnings and errors never fold.
- **The list the count opens:** those folded, in the same place, under the notices that still show, on one surface with `rule` hairlines between them, with their actions and their dismiss. The focus goes to the list, not to its first action, which could undo something. Escape and a click outside close it, and the focus goes back to the count, unless the click gave it to something else.
- **Errors:** why an action with no place of its own failed, as one of the Changes view, of the Repository selector, of the banner of an Operation in progress or of a notification, is a notice with the error tone: what went wrong in `weight-strong`, the next step and the actions of an explained failure. A failed Check Out or Merge into Current from the Branch selector, which has closed by then, says first what it tried in `weight-strong` ("Could not check out feature/x"), with why under it in regular weight. The next try of the same action takes it away as it starts, and a read of the changes does not. One about a Repository shows only while that Repository is in view.
- **Nothing out of reach** (`ui/src/notice-room.ts`): a list under a notice scrolls further while the notice shows, so its last row comes clear of it. The stack is never higher than the view, less its header and one row; past that it scrolls, and shows the newest: its end, or its start where it is higher than the stack.
- **Assistive technology:** each notification is a group named after its message, not the output under it. A new one is read out once, when it can be seen, and drawing the others again reads out none; an error is an alert. A notice stays in the page as the others change, so the focus stays on it. When the one that held it goes, the focus goes to the same control of the one in its place, or, when none is left, to the foot.

### Progress
A 4 px pill: `field` track (`field-press` on the ground of the window, as in the foot, where `field` barely shows in light), `accent` value. When git reports no progress the bar is indeterminate: a solid accent band, 40 % of the track, runs along it. Under reduced motion the band stays still in the middle, and so does the band of the bar of an operation that ended.

#### Reading a list
A read of the commits of the Log, or of the revisions of a file history, shows without moving them (`ui/src/read-signal.ts` decides what shows, `ui/src/read-signal-view.ts` draws it). Every read shows in the same way, those gikli makes on its own included; the pages read as the user scrolls show nothing.

**When.** Nothing shows for `--delay-progress-reveal` (400 ms), counted from the user's action, also when something else is read first (the branches, the merges to collapse). Once shown, the signal stays at least `--duration-progress-min` (600 ms), and it never delays the new commits, which are drawn as they come. A read that starts while it shows keeps it and changes its words; it does not start over.

**The band** is the progress bar, `--size-progress` (4 px) high, square, from side to side of the card: `accent` running over `field-press`, with `--duration-progress`. It is drawn over the top edge of the list, in the padding the list already has there, and takes no room: in the Log under the card's header, and under the offer to fetch the rest of a cut history when it shows; in a file history at the top edge of the card.

**The sign** is a pill at the foot of the list, centred, `--space-5` above the edge: `--size-control` (28 px) high, Small, `--shadow-overlay`, on `read-sign`, with the spinner (`loader-circle`) in `accent` and the words in `ink`. It is no part of the list's layout, lets the pointer through to the rows, sits below menus, dialogs and notices, and never goes past the sides of the list: a long search or branch is cut with an ellipsis, and the rest of the words stay whole.

| Read | Words |
|---|---|
| The Log | Reading the log… |
| A search, from its start | Searching “{search}”… |
| A picked branch | Reading {branch}… |
| A file history | Reading the history… |
| Any of them that asks another question | the same, then "These commits are from before." in `ink-muted` |

**The commits of before.** For the same question (Refresh, Show long edges, coming back to the view, Rows in a file history, the reads gikli makes on its own) they look as always. For another question (a search, Regex, Match case, a picked branch, merges collapsed or expanded, and Branch in a file history) they turn grey while the signal shows: lanes, stations and bullets in `ink-faint`, text in `ink-muted`. The plate of the lead does not change, and the rows can still be selected.

**With no commits on screen** (the first read, and a search that has found nothing so far) there is the band and no sign. The words go in the middle of the card, in Body `ink-muted`: "Reading the log…", "Reading the history…" or "No match yet. Searching the rest of the history…".

**How it ends.** Well, with time left of the 600 ms: the new commits show, the band is full and still, and the sign says "Up to date" with a check; nothing is grey. With no time left, both go at once. With no match or with an error both go at once, and the empty state or the error shows. An error above the list takes its room without moving the commits in view: the list scrolls by the height the error takes, and back when it goes (`ui/src/keep-in-place.ts`).

**Accessibility.** The list has `aria-busy` from the start of a read to its end, however short. The band and the sign are hidden from a screen reader: a `status` region says the words once the signal shows, once for each run of reads, and "Up to date" at the end only if it said the start. A read of less than 400 ms says nothing. Under reduced motion the band stands still and the spinner pulses.

### Operation strip
The progress of the long operations, at the right end of the row of the Status area in the foot (no card: it sits on the ground, `--space-9` high, `--space-4` from the window's edge, up to `--size-operation-slot-max` wide, in Small type), so that the views never change size when an operation starts or ends. Where HEAD is stays at the left, and the progress takes the right. The row keeps its height whatever shows.

- **One operation** shows on one line: its words, ending in an ellipsis, are a button (a ghost button, with the whole words in its tooltip) that opens the list; then its percent, outside the words so that the ellipsis never cuts it and drawn as The Tabular Rule says; its bar (`--size-operation-progress-compact`); and Cancel, a ghost button named after its operation in its tooltip and accessible name ("Cancel: Checking out main"), so it is never taken for the Cancel of a dialog it shows in. A hook it waits on is part of the words' button; below 900 px it takes the place of the words.
- **Several**, the tab's and the window's together, show "{count} operations running", a button, and one bar, which shows their average while each of those running reports a percent and is indeterminate otherwise. The button opens the list.
- **The list**, "Running operations", opens over the views, anchored at the right of the row (a `dialog` with the overlay shadow, 10 px radius, `panel`, up to `--size-operation-slot-max` wide and half the window high, scrolling past that), with one row for each operation, in two groups, the tab's and the window's: the whole words, wrapped as The Path Rule says, its percent, its bar (`--size-operation-progress`) and its Cancel. The rows are one grid, with the same columns for every row, so their bars form a column: the hook goes in the words' column, under them, and never takes the bar's width, and a row that cannot be cancelled keeps the Cancel column empty. Escape, wherever the focus is, and a click outside close it, and the focus goes back to its button when it was in the list.
- **Over Settings, the Operation Log and the welcome screen**, and with a clone's tab in view, the row stays with only its right part and shows the window's operations. Settings' card is 32 px shorter than it was without the row.
- **A modal dialog of a Project tab** keeps one line (`--size-control`) above its actions for the tab's operations, laid out as the foot's, from when it opens, whether or not something runs, in every such dialog, Rename, New Changelist and every other form included: each is one line taller than it would be without it, which is the price of a dialog that does not grow while something runs. Why its action failed shows above that line, as a message in place: the card grows once, when it shows, as it stays until the user acts. While its action runs, that line says what runs in place of the dialog's message, and a hook it waits on takes the place of the words at any width, as the dialog's title already says what runs. The foot does not show the tab's operations meanwhile.
- **The tab of a clone** keeps its progress in its own card (see the tab of a clone), at once, with a row for each operation as before.

**When.** An operation's progress shows only once it has run `--delay-progress-reveal` (400 ms): one that ends sooner shows nothing, and its tab's marker does not turn for it. Once shown, it stays at least `--duration-progress-min` (600 ms). If the operation ends before that, the progress says so for the time that is left, "{operation}: ended", or "{operation}: cancelled" when the user pressed its Cancel; its bar stands still and it has no hook and no Cancel (its room stays, unseen, so that the line does not move); if its Cancel held the focus, the focus goes to its words' button. One that ends later leaves at once. What shows fades in over `--duration-enter` and leaves at once; under `prefers-reduced-motion: reduce` nothing moves. What decides all that, and the words and bar of the summary, is in `ui/src/progress-timeline.ts`; the rows are drawn by `ui/src/progress-slot.ts`.

A row is made when its operation shows and removed when it goes; in between, its words, its bar's value, its hook and its Cancel change in place, so Cancel keeps the focus and the pointer. Once pressed, Cancel looks disabled and stays one the keyboard can be on (`aria-disabled`, not `disabled`, which would drop the focus). The bar is named after the row's words. The progress is no live region: a `status` region beside it, seen by screen readers alone (`visually-hidden`), says each change that matters once, in the words of the operation: it starts, its phase changes, it waits on a hook, it ends, and never each new percent, and it does so whether or not the progress shows yet. What is said is decided in `ui/src/operation-announcements.ts`.

An operation shows in every open tab that shows its Repository, and only there. Its words name the Repository by its path in the Project's folder, and not at all when the Project holds one Repository, as the tab names the Project; the question on closing a tab names its operations the same way. An operation no open tab shows, as a clone whose tab closed, or one that cannot be cancelled and that the user left running by closing its tab (Close Tab, in the question on closing a tab), shows in the window's own group, whichever tab is in view, naming the Repository by its whole path, with no Cancel, as it cannot be cancelled.

### Line bullet (signature)
A 20 px pill with Bullet type and a 2 px border, up to `--size-log-bullet-max` (160 px). In the Log each row sets its lane colour (`--label-lane`) and its bullets take it: a local branch is filled in the lane with `on-lane` text; a remote-tracking ref is outlined in the lane with lane-coloured text; a tag is outlined in `ink-faint` with `ink` text. In the commit details and in the Status area, where there is no lane, bullets are neutral: local filled `ink-muted` with `panel` text, remote outlined `ink-muted`. HEAD is no bullet of its own: it is that of the branch it is on, which says so in its tooltip ("Branch main, where HEAD is"), and the station of its commit is filled. A detached HEAD, on no branch of its commit, keeps a bullet of its own filled with `ink`. Every bullet of the Log says what it is, a branch, a remote branch or a tag, in its tooltip (on a row, its card) and accessible name, as forced colors draw the three alike.

**A branch and its remote one** on the same commit are one bullet in a row: the remote branch that is the upstream of a local branch, whatever their names, shows as Lucide's cloud (`--size-bullet-icon`, 12 px) after that branch's name, and the tooltip names both.

**One and a count.** A row of the Log is one bullet, the count of those left out and the subject, at any width. The bullet is the first of HEAD's (its branch, or HEAD when detached), one tag, the local branches, the remote ones and the other tags; branches go by name, and tags by version, the highest first, a release before its candidates (`ui/src/log-labels.ts`). The commit HEAD is on also draws its first tag, after HEAD's bullet, where the subject keeps `--size-log-subject-min` (120 px) or fits whole.

**The count** ("+3", a 20 px pill with Bullet type and tabular figures) says how many bullets are not drawn, and does not show when there are none. It has no lane, as it stands for refs of several kinds: `ink` on `field-press`, on the plate of a lead `ink` on `panel`, with an edge in forced colors. Its title says how many refs are left out and names each on a line, a branch with its remote one on the same line; its accessible name has them too. A click on it selects the commit, as anywhere else in the row.

**The card of the count** (Tooltips) is its tooltip (`ui/src/ref-card.ts` says what it holds). A title in `weight-strong`, "3 more refs on this commit", or "tags", "branches" or "remote branches" when all are of one kind; the refs left out as bullets in the lane colour of their row, with their whole names, which break into lines inside the bullet, and the cloud; grouped under Tags, Branches and Remote branches (Label type, `ink-muted`), in this order, without the empty groups, and with no groups for a single kind; 12 bullets at most, the first in the order of the row, then "and 27 more, in the commit's details" in `ink-muted`. Where neither below the count nor above it there is room for the 12, it lists as many as fit, and says how many more there are. A detached HEAD the row has no room to draw goes first, in no group.

**The card of a bullet** of a row is the bullet with its whole name and under it, in `ink-muted`, what it is: "Branch", "Remote branch" or "Tag", then "HEAD is here" and "also origin/main" where they apply, parted by "·". A detached HEAD says only that HEAD is there. The bullets of the commit details and of the Status area keep a tooltip of text.

**What gives way**, in this order, as the column gets narrower (`ui/src/log-row-fit.ts`): the tag beside HEAD's bullet goes to the count; the subject shortens down to `--size-log-subject-min`; the bullet shortens from its whole name down to `--size-log-bullet-min` (84 px) plus the cloud's room, HEAD's staying whole; the subject gives up the rest; and at last the bullet, HEAD's too, shrinks below its least width. A name that does not fit gives up its folders first (`…/cart-totals`) and then its end (`…/cart-…`); in a bullet with no room for two letters after the mark, the mark goes too and the last part stands alone (`jan…`). The count is never cut, and no bullet is sliced by the edge. The row stays one line.

### File row (built)
One way for every list of files with a status, drawn by one function (`fillFileRow` in `ui/src/file-row.ts`): Changes (Changelists, Unversioned Files, ignored files, Conflicts and Staging mode), the files of a stash, of a commit in the Log and in a file history, Rollback, the files a merge commit would leave out, Conflicts and Push. The blocked checkout and the blocked merge list paths alone, as git gives them no status.

**The sign**, right before the path, `--space-3` from it: a `--size-icon` slot with a `--size-icon-small` icon in the status colour.

| Status | Icon | Stroke |
|---|---|---|
| Modified | `dot`, filled (Iconography) | none |
| Added | plus | 2.5 |
| Deleted | minus | 2.5 |
| Renamed | arrow-right | 2.5 |
| Copied | copy | 2 |
| Untracked | circle-dashed | 2 |
| Ignored | circle-slash | 2 |
| Conflicted | triangle-alert | 2 |

It is hidden from screen readers and has its word (Modified, Renamed…) as its tooltip; the word is also in the row before the path, for screen readers alone. No word or letter of the status shows.

**The path:** the name in `ink`, its folders and their separators in `ink-muted`; under its folder, in a tree, only what is below it. A path that ends in `/`, as a folder git ignores whole, has its last folder as its name (`ui/src/path-parts.ts`). Deleted, it is struck through, all in `ink-muted`; in conflict, all in `status-conflicted` at 600; staged, at 600. Its tooltip is the word, the whole path and the details: "Renamed: src/components/price-tag.ts from src/ui/price.ts".

**The details** follow the path, `--space-3` from it, in Small `ink-faint`: "from {path}" or "copy of {path}", the kind of conflict, the submodule, and in Conflicts what each side did.

**On one line** (Changes, the Stashes, the Log, a file history), what does not fit goes in this order: the details, with an ellipsis at their end, until none shows; the folders, with the ellipsis at their start ("…c/components/price-tag.ts"), down to `--size-path-cut`; and the name, with the ellipsis at its end. Folders too short to cut ("ui/", up to 5 characters) stay whole. The text of the path is still the path whole.

**In a dialog or a form** (Rollback, the files a merge commit would leave out, Conflicts, Push) nothing is cut: the path wraps as The Path Rule says, its details after it, the sign on its first line and every line starting where the path does, in rows of at least `--size-row` with no list markers.

### Log graph (signature)
Drawn as Fork draws its graph, and only its look (`ui/src/log-graph.ts` works out the lines, `ui/src/log-view.ts` draws them): lanes 16 px wide take colours in order from `lane-1`; lines are `--line-graph` (3 px) with round caps, straight down a lane, leaving or reaching their station sideways through a corner as round as half a row allows. A line turns only in the row of a station. A merge's line to a second or later parent turns in the merge's row: it leaves the station sideways and goes down a lane that waits for the parent. A commit's line to its first parent goes straight down the commit's lane to the parent's row, and turns there into the station. So the two arcs of a branch mirror each other, top to bottom. Several lines can end in one station, which sits in the leftmost of their lanes. A line takes the colour of the lane further right. Each commit has one station, centred on its lane at the middle of the row, in the colour of the lane (the stations, below). Rows are 28 px; the bullets and subject take the room, then the author and date in `ink-muted` and the hash in Mono `ink-faint`, in columns (`--size-log-author`, `--size-log-date`, `--size-log-hash`). The column of the date is wider where the widest date of the locale asks for it, as a date is never cut. The hash shows only where the graph's card is wider than 860 px. A subject that is cut has it whole in its tooltip. A long edge drawn short ends in an arrowhead of `--line-outline` that leads to its commit; a cut history ends in a short stub of `--line-outline` from the edge of its station, crossed at the foot of the row (too short for dashes to show).

**The stations.** A merge is a small stop, so the commits with work in them stand out.

| | Drawn as | Size in all |
|---|---|---|
| Commit | A ring of `--line-graph` filled with `panel` | 14 px |
| Merge | A filled dot | 8 px |
| Merge that hides commits | A square ring of `--line-outline` with 4 px corners (`--radius-xs`), filled with `panel`; in it a plus of 8 × 8 px, of `--line-outline` with square ends | 16 px |
| HEAD on a commit | Filled | 14 px |
| HEAD on a merge | A ring of `--line-graph` filled with `panel`, and in it a dot of 6 px, 2 px clear of the ring | 16 px |
| HEAD on a merge that hides commits | The square filled in its lane, the plus in `on-lane` | 16 px |

A text search, which draws no lines and ignores collapsed merges, draws a merge as the dot, or the ring and dot where HEAD is.

**A collapsed merge** draws no line to a parent the log hides, and keeps its line to one that stays shown. It **hides commits** when a parent other than the first is not shown: only then is it a square, which is a button. One that hides none is drawn as any other merge, with no button. No count of the commits hidden.

**In words.** The graph is hidden from assistive technology, and the text of a row says what its station shows, hidden from view: "Merge commit", or "Merge commit, its commits hidden" for one drawn with the button, "where HEAD is" on the commit HEAD is on, and "history cut here" on one whose history is cut. The name of the row's bullet leaves "where HEAD is" to those words, so it is heard once; its tooltip keeps it. The row has no `aria-expanded`, which an `option` does not take.

**The button** of a merge that hides commits takes the click that expands it in 24 × 24 px around the centre of the station, with a pointer. Hovered, a square of that size with `--radius-sm` corners in `field-press` shows behind it, under the lines; the station does not change. The heads of the arrows of cut edges stay clickable over it.

**The tooltips** are gikli's (Tooltips), not the system's: "Collapsed merge: click to show the commits it hides" on the button, and "Merge commit" over the same 24 × 24 px of any other merge, with no pointer cursor, where a click selects the row.

### Log (built)
- **Branches pane** (a card, 6 px padding): Branches in Body strong, lined up with the names under it, then New Branch… (plus), Rename… (pencil), Go to latest commit (locate) and Delete… (trash-2, danger) as icon buttons, each with the action in its accessible name and what it acts on in its tooltip. Under the header, on a line of its own 4 px below it, the search, a field with the search icon that takes the width, "Search branches", and at its right Group by directory, a toggle icon button (folder-tree). Then, 6 px below, All branches, and the LOCAL and REMOTE groups under their bands (Group headers), as 28 px rows in a tree, whose directories are open until the user closes them and then stay closed while the Project tab is open and a branch is in them, however often the pane is drawn again (the Branch selector's are open each time it opens); the branch the log is filtered by, or All branches, is the selected row, on the plate of a lead and in no heavier type, as bold means the user's own commits in the Log; a local branch says its incoming and outgoing commits at the right in Small `ink-faint`.
  - **Grouped or by whole names:** with Group by directory off, each branch goes by its whole name, its folders in `ink-muted` and its name in `ink`; a name with no room gives up its folders first, from their start, then its own end (the file row's rule), and its tooltip has it whole. The setting rules the pane with a search and without one.
  - **While the search holds text:** All branches does not show, the bands count what was found, and every directory with a match is open. With no match, the compact empty state "No branches match “{search}”." and "Clear the search to see them all." How many were found is read out.
  - **The row Enter picks** shows Lucide's corner-down-left in `ink-muted` at its right: the row in focus of the search, while the search has the focus, or the row that has the focus itself. The first match is in focus at once, on `field`; a row the arrow keys took the search to has the accent ring inside too, as in the Branch selector (`ui/src/branches-pane-list.ts`).
  - **Accessibility:** the search is a `combobox` that controls the list and names the row in focus (`aria-activedescendant`); the list is a `tree` named Branches, its groups named by their titles; each branch is named whole and says whether it is the one picked (`aria-selected`).
- **View header** (View header, below): four capsules, Fetch (cloud-download), Refresh (refresh-cw), what the graph shows: Show long edges (spline) as a toggle, and Expand all merges (chevrons-up-down) and Collapse all merges (chevrons-down-up) as a pair of toggles; and at the right end the side panes (Side panes, Layout): Branches pane (panel-left) and Commit details (panel-right), toggles. While the branches are put away, the mark of the branch picked still says that the Log is filtered. Fetch is named "Fetch all remotes" or "Fetch" and the branch picked in the Branches pane, and its tooltip says its scope (every remote of the Repository, by its name in the Repository selector, and the pruning; or that branch alone, from its upstream by name or from its remote, or, for a local branch with no upstream on a remote, that there is nothing to fetch for it alone, or, for one whose upstream is gone from its remote, that it is) and changes with it; it is an icon, so its width never does. Expand all merges is pressed while every merge is expanded, as the log opens, and Collapse all merges while every one is collapsed, those that arrive later too; while some of each are, neither (`pressedOfMerges` in `ui/src/collapsed-merges.ts`), and pressing the pressed one does nothing. Both wait while a change of the merges is under way. The commit menu of a merge offers Collapse Merge, or Expand Merge when it is collapsed, after the other actions. On the list of commits, with one merge selected, `-` collapses it and `+` expands it, as those two items do (`mergeKey` in `ui/src/collapsed-merges.ts`).
- **Mark of a filter** (the branch picked), right after the title, while a branch is picked: a 28 px pill on `accent-wash` with `--shadow-card`, the funnel in `accent`, the whole name of the branch (folders in `ink-muted`) and an x, "Show all branches"; its tooltip says "Only the commits of {branch}". It takes no more than it asks of the room the title leaves. With little room it shortens before the header wraps, down to `--size-title-mark-min`, the folders first; the capsule of an Operation in progress goes after it, and takes its room only down to `--size-title-mark-keep`.
- **Graph card:** a bar of 8 px padding with a hairline under it, on one line at every width: the search, a field with the search icon taking most of the room, at whose end are Recent searches (a select as an icon button, disabled while there is none, so nothing moves when there are some to offer) and the toggles Regex and Match case; then Go to, a field with the locate icon. In a narrow card both fields shrink, Go to the more, and their placeholders end in an ellipsis. Under it what the log says over its commits or in place of them: an error, as a message in place; or, with none to show, that it reads (Reading a list) or a full empty state (Empty states), which takes the room of the list and says whether there are no commits yet or none matches the search, naming the search and the branch picked. Then the offer to fetch the rest of a cut history with a hairline under it, then the commits, whose plates start after the column of the graph, in a text search too, which draws the stations and no lanes. A read of them shows as a band and a sign over them (Reading a list, under Progress).
  - **Accessibility of the commits:** the list is a `listbox` named Commits that takes several selected rows, and its rows are `option`s that say whether they are selected, each with its place among the commits of the log (`aria-posinset`, `aria-setsize`, which is -1 while commits are left to read), as only those near the view are drawn (The plate, List rows; the words of a row, Log graph).
- **Card of the selected commit** (12 × 12 px padding, scrolling as one): with no commit selected, a compact empty state in its middle, "No commit selected." and, while the log lists any, to select one, and nothing else. With one, its message, the subject in the Title style and the body in Body; then Hash in Mono `ink-muted`, Author, Date, Committer when it differs, Refs and Contained in, as a list of names in `ink-muted` and values, each name over its value in a card narrower than 220 px. Refs is every ref on the commit, tags and remote branches included, in the order of a row, as neutral bullets with their whole names, which break into lines inside the bullet, after a `/` or where any name breaks (a ref is no path, so The Path Rule leaves it alone), a branch and its remote one being two; a commit with none has no Refs. Contained in is the branches that hold the commit, as neutral bullets. Each shows its first 6, then "Show all {count}", a ghost button with chevron-down; a hairline; then Changed files with Group by folder as a toggle icon button (folder-tree), as in the header of Changes, which keeps its setting, and the files: each a 28 px file row (File row), by its path under the folder that shows it, a folder with the icon of the folders of Changes, and at its right end a 24 px icon button (history, 14 px) to its history in `ink-faint`, `ink-muted` while the row is hovered. A merge commit lists them against each parent, under a group header each (Label, "Against" and the parent's short hash, which keeps the Mono face and its lower case).
- **File history:** a screen over the view it opened from, with its own view header: the back button (View header, below), the title (History of the file), a title of a path on one line (View header), Refresh in a capsule, then, as values, Branch as a select, up to `--size-branch-select-max` wide and ending in an ellipsis, and Rows as a number field; in a window of 1100 px or less their visible labels go, their accessible names stay and only then tooltips say what they are. Escape goes back from anywhere while it shows. Under it two cards, the first above the second, or, from 1280 px of window, beside it at an equal width: the revisions as list rows (hash, subject, the path the file had, author, date), and the selected one: the changes it made to the file in a diff outlined in `rule` (not raised), "Get…" in the header of that panel, a danger default button, as it overwrites the file, and every file its commit changed, as file rows (File row), the path of the file of the history at 600. While the card is under the revisions those files are in a column beside the diff (`--size-history-files`), and beside the revisions, under the diff, so they are always within reach. The path a revision had, in the list of revisions, is no file with a status: a moved one reads "{path} ← {from}". The list of the revisions is named Revisions, and a read of it shows as a band and a sign over them, which turn grey for another Branch (Reading a list, under Progress). When no commit of the branch changed the file, the card of the revision goes, with its Get…, and the revisions take the width, with a full empty state that points to Branch.

### Groups of Changes (signature)
In the Changes view each group of changes (a Changelist, Unversioned Files, the ignored files, Conflicts, and Staged and Unstaged in Staging mode) opens with a **band** (`ui/src/changes-list.ts`): `--size-band` (32 px) high, as wide as the plate of a row, 8 px corners (`--radius-md`), filled with `field`, and with `accent-wash` for the Active changelist, the only group the colour sets apart. 16 px part one group from the next. In this order:
1. The box that ticks all its files for the commit, where there are files to tick. Without it, as in Staging mode or an empty Changelist, there is no room kept for it.
2. The icon of its kind, 14 px in the 16 px a file has its sign in, so the name lines up with those of the files, and hidden from assistive technology.
3. The name, Body strong in `ink`, up to `--size-group-name-max` (240 px), with an ellipsis and its tooltip.
4. **Active**, on the Active changelist: a pill on `panel` with `accent` text in Small at 600, whose tooltip says "New changes go into this Changelist, ticked for the commit".
5. The count, in Small: "7 files" in `ink-faint`; "5 of 7 files" in `ink` at 600 while only some are ticked; "No files" in an empty group (`ui/src/group-band.ts`). It changes as the user ticks.
6. The description of a Changelist, in Small `ink-muted`, with an ellipsis and its tooltip.
7. The actions, at the right.

| Group | Icon | Colour of the icon |
|---|---|---|
| A Changelist | list | `ink-muted`, or `accent` when it is the Active one |
| Unversioned Files | circle-dashed | `ink-muted` |
| Ignored Files | circle-slash | `ink-muted` |
| Conflicts | triangle-alert | `status-conflicted`, and its name too |
| Staged | check | `ink-muted` |
| Unstaged | circle | `ink-muted` |

**The comment** of a Changelist, which becomes the commit message, goes on one line inside the band, under the name, after the icon of Comment… (message-square), in Small `ink-muted`, its line breaks as " · " and with an ellipsis; the band is then `--size-band-comment` (52 px) high. Its tooltip has it whole, after "The commit message starts from this comment:".

**It stays at the top** of the card while its group scrolls, with `panel` behind it and over it, so that nothing shows behind its corners, and a row the keys reach comes into view under it (`scroll-margin-top`).

**The actions** always show, and stay on the line of the name: the description shortens first, then the name. What repeats on each Changelist is an icon button: Set active (circle-check), Rename… (pencil), Comment… (message-square) and Delete (trash-2, never red, as it tidies gikli's own lists; “Delete…” where the Changelist has a description or a comment and it asks first, Questions before an action). The tooltip is that short word, and the accessible name says the Changelist too ("Rename Cart redesign…"). The others are ghost buttons with an icon and their words: Stage All (list-plus), Stage Tracked (file-plus) and Resolve… (git-merge). On the fill of the band their hover is `field-hover` and their press `field-press`. Set active leaves the focus on the same Changelist, on the first action it still has, and rows drawn again keep it on the action it was on.

**Dropping changes** on a Changelist, on its band too and on an empty one, outlines the whole group with a dashed accent ring of `--focus-ring`, over the band. The band draws the top of that ring too, so that it shows around a band that stays at the top once the start of its group has scrolled away.

**The rows.** A file: the box, then its sign, its path and its details (File row). A folder: the box, then Lucide's folder, 14 px in `ink-faint`, where a file has its sign, so that all the names of a level line up, then its name in `ink-muted` at `weight-medium`, or `ink-faint` when it holds only ignored files; the icon is hidden from assistive technology. The box goes in with the sign and the name, by `--space-indent` for each folder above them, and those of the files at the root are under that of the band. Where the group has no boxes there is no room kept for them. The rows are `--size-row` high, the path and the details ending in an ellipsis. No line joins them and no lane colours them. In Staging mode a staged row has its path at 600 and Lucide's check (`--check-mark`, `--size-icon-small`) in `ink-muted` at its right end, as a file can be on both sides.

The files a commit takes are ticked in these rows, as in JetBrains IDEs: the box of a file, of a folder for every file in it, of a group for every file of it, indeterminate while some are ticked. The Active changelist is ticked to begin with; a file that comes into it is ticked, and one that leaves it is not (`ui/src/commit-ticks.ts`). A row is one stop of the Tab key, and Space on it ticks its file; the box of a row does not change the selection. Staging mode commits the Staged changes, so its rows have no boxes. The commit panel does not list the files again.

With no changes, the bands of the empty Changelists, or of Staged and Unstaged, stay with their actions, and a full empty state says so in the middle of the room under them (Empty states), also over the group of the ignored files when they show.

**The path of the Repository** is at the foot of the card, out of what scrolls, with a `rule` hairline over it, in Small: its folders in `ink-muted`, cut from their start where there is no room, and its name last, whole, in `ink` at 600. A screen reader gets "Repository:" before it, and its tooltip has the whole path.

### Navigation
- **Navigation bar** (built): two capsules (40 px wide, pill, `panel` fill, card shadow, 4 px padding and gaps) of 32 px circular items with 16 px Lucide icons in `ink-muted`. The main capsule holds Changes (file-diff), Log (git-graph) and Stashes (layers), and shows only while the window shows a Project; the foot capsule holds Operation Log (scroll-text) and Settings (settings). The view in view: `accent-wash` fill, accent icon, `aria-current="page"`. Hover: `field` fill, `ink` icon; press `field-hover`. Each item has an `aria-label` and a tooltip to its right. The bar is one stop of the Tab key, on the view in view; the arrow keys, Home and End move between its items, with the global focus ring and the item's tooltip. An item the arrow keys focus is marked `data-keyboard-focus`, which the ring and the tooltip also read, since WebKit does not count a focus moved by script after a click as `:focus-visible`; the mark stays while the window is away and through Enter or Space, and goes with a pointer click or when the focus leaves the bar. It only switches views: each view of the Project stays as the user left it, selection included, while another shows, and Settings and the Operation Log take the place of the Project's views and leave them as they were. While Settings or the Operation Log shows, the main capsule stays, as long as a Project tab is open, with no item marked: choosing one shows that view of the Project that was in view, as the user left it. A Log or Stashes that comes back into view is read again, with what the user chose in it kept.
- **View header** (built): on the ground, at least 44 px, 24 px in from the left (the cards' margin, then their padding) so the title lines up with the text in the cards under it. **At the left:** the back button first, in a view that opens over another (below); then the title in the View title style, an `h2` so the titles of the panes under it stay `h3`, which takes the room that is left and wraps, and its tag (Conflict), beside the capsules of the actions. **A title of a path** (the diff, a file history; `.path-title`, drawn by `showPathTitle` in `ui/src/file-row.ts`) takes one line: what says more after the path, as where a moved file came from, is cut first, then the folders from their start, and the end of the name last, as in a file row, and the title is whole in its tooltip, which comes over the words. What follows the path keeps at least its start (`--size-path-after-keep`), and the folders keep less than in a row (`--size-path-title-cut`). **After the title, while the view is narrowed,** the mark of the filter (the Log, below). **After them, while there is one,** the capsule of the Operation in progress (Banners), in the room the title leaves: it never moves the title nor the actions, and with no room takes a line of its own under them. **At the right end, pinned:** the **capsules** of the view's actions, in one order for the six views: remote, local, moving through the view (the diff only), what the view shows; in the diff, Save last; in the Log and the Stashes, the side panes last. A capsule is drawn as the Navigation bar's: `panel` fill, pill radius, `--shadow-card`, `--space-2` inside, 28 px icon buttons `--space-2` apart, `--space-5` between capsules; it never wraps inside. **After the capsules, the values**, which keep their words (the Stashes' Compare with, the file history's Branch and Rows, the Operation Log's Project filter, last): they drop to a line of their own, right-aligned, when the row has no room for them. When the row has no room for the title and the capsules, the title takes its own line or lines and the capsules stay on one line, right-aligned; a title narrower than `--size-view-title-min` takes its own line. Everything on the first line is as tall as a capsule (36 px) and starts at the top of it, so a title of several lines moves none of the controls. **No action shows a word:** each icon button's name, with its ellipsis and its key, is its accessible name and its tooltip, and an option that turns something on is a toggle icon button (Buttons) in the last capsule. A capsule a view does not show now keeps its place (`.capsule.vacant`), as Save does while the file cannot be saved. What an action does, when it is enabled and its shortcut are the view's; while a Long operation runs only the button that started it is disabled. In Changes the capsules are those of the Repository in view (Fetch all remotes, Pull…, Push…; Stash…, New Changelist…, Refresh) and then the options (Group by folder, folder-tree; Show ignored files, eye). A filter of what the view shows is a value, last. **The back button** (`.view-back`, `backButton` in `ui/src/back.ts`) is how the user leaves a view that opens over another: Settings, the Operation Log, the diff and a file history. It is first in the header: an icon button with Lucide's arrow-left, named Back, its tooltip "Back (Esc)", which names no Project. The arrow drawn in it, not its round pill, lines up with the text in the cards under it (it hangs `--space-4` into the header's left padding), where the title starts in a header with none, and the title follows it; a title too long for its line wraps, or is cut, beside the arrow. It goes back where the user was, as Escape does: from anywhere in the window while Settings, the Operation Log or a file history shows, and from anywhere in the diff that has the focus. What has the focus takes Escape first, as an open list or menu or a modal dialog does. In Settings, the Operation Log and a file history, an Escape that hides a tooltip only hides it (below, Tooltips), and a key held down counts once, so its repeats leave nothing. It is no close button: an x closes something, as a tab, a notification or a Recent Project. An error of a view of gikli, as a setting that could not be saved or a Clear of the Operation Log that failed, shows under its header as a message in place on the ground (lined up with the cards' edges, 8 px above what follows) until the next action in that view succeeds; none goes to a Project's views. A screen that opens over a view in its place (the diff, a file history) hides the view and its header until it closes (the diff shows a header of its own in their place), and stays with its view when the user switches away and back. Such a screen shows one Repository: it closes when another comes into view, the diff once it has saved its edits (it stays, with the reason, when it cannot).
- **Repository selector** (built, `ui/src/repository-selector.ts`): in the Project tab in view of a Project with several Repositories, or with Repositories found in its folder and not added, no longer valid or ignored; a Project of one Repository and nothing else shows none, and its tab does not change. What it chooses holds for every view of the Project, so no view header holds it (#559). One selector for each tab, shown only while its tab is in view: the other tabs show their Project alone. It goes between the name of the Project and its marker, and the close button, after a hairline (16 px high, `rule`, a border so forced colors keep it), with 4 px between the hairline and the selector and before the close button. A ghost button (24 px, the height of the close button, pill, 6 px sides, `ink`; `field` on hover and `field-press` while its list is open): Lucide's folder-git-2 in `ink-muted`, the Repository in view by its path in the Project's folder (its folder name when it is the Project's folder) with an ellipsis, then, right after the name, what happens in the Repositories out of view (a marker, in a slot that keeps its room, which the button's width counts, so nothing after it moves when it shows or goes), then the two counts, then chevron-down in `ink-muted`; with no Repository added it says No Repository, and Changes, the Log and the Stashes keep their header, with the title and no actions, over one card as high as the view, whose full empty state points to the selector (Empty states). **Its width** is that of the name it shows, up to `--size-repository-selector-max` (200 px), and the Project's name beside it goes up to `--size-tab-name-max` (180 px); each then ends in an ellipsis, and however little room there is the Repository's name keeps `--size-repository-name-min` (4ch), the Project's name giving way before it is gone (a name of up to four characters is never cut, nor made wider than it is), the whole name in its tooltip (the selector's says the name, then "Choose the Repository in view"; the tab's says the path). The tab has no other most: the other tabs narrow before it does, and it only shrinks to fit in the row, clear of the fade at both edges (the whole row while it is the only tab), down to the least window width, where both names are cut. A row that shows it whole keeps it so as either changes width (below, Tabs the row hides), with its selector and close button. **Keyboard:** the selector is a stop of the Tab key of its own, after the tab (the close button is none), opens with Enter or Space as any button, and is no part of the name of the tab; its focus ring has no offset, so it stays inside the tab, clear of the hairline, and a screen reader takes "Choose the Repository in view" as its description, the name being its own already. Delete, and a press of the middle button on it, close nothing.
**The markers.** What a Project tab marks, the selector marks for each Repository, with the tab's own marker (`.project-tab-marker`, drawn by `showMarker`, so the two cannot drift apart): each row of the Repositories group, the one in view included, ends with the first that holds for that Repository by the tab's priority, a spinner (Lucide's loader-circle at 14 px, in the accent, with the same pulse under reduced motion) while a long operation runs in it, else the 8 px `warning-ink` dot for an Operation in progress, else the 8 px accent ring for uncommitted changes, ignored files aside; a Repository where none holds shows no marker. On the button, after the name of the Repository in view, one marker says the first by the same priority among the Repositories **other than the one in view** (whose own views show its state), and none when nothing holds out of view. Notifications are no state of a Repository and mark nothing here: they show as notices. The markers are hidden from assistive technology and colour or shape never carry them alone: a row says in words every state that holds for it, in its tooltip, under its root (as the tab's tooltip adds its state under the path), and in its accessible name ("services/api. An operation is running. Uncommitted changes."), and the button's accessible name says every state that holds out of view ("Out of view: A merge, rebase, revert or cherry-pick is in progress. Uncommitted changes."), after the Repository in view and before the counts. The markers and the counts follow the state as it changes, in an open list too, with no redraw of it that would take the focus: a read of the changes or of the Operation in progress, a long operation starting or ending, a Repository added, ignored or removed.

**The counts.** How many Repositories were found and not added: an `--size-count` pill in the accent with `on-accent` Small text at `weight-strong`, saying the number in words in its tooltip and in the button's accessible name; it shows only when there are some. After it, how many are no longer valid: a pill of the same height, font, size and weight in the warning tone (`warning-ink` fill, `panel` text, a pair `npm run test:design` checks) with Lucide's triangle-alert at `--size-icon-count` (12 px) before its number, so its shape, not only its colour, tells it from the found count; the two numbers sit on the same line, each centred in its pill. It shows only when there are some, saying its number in words in its tooltip and in the button's accessible name ("1 Repository no longer valid", "3 Repositories no longer valid"), so a Repository no longer valid is noticeable without opening the list, as the warning notification it used to be was. The button opens a list under it, kept inside the window and out of the row of tabs, which scrolls and fades and would cut it, and it goes with its button as the row scrolls: a menu (Menus), in groups with group headers: Repositories, each a row that chooses it, the one in view in `weight-strong` with Lucide's check in the accent before it; each ending, after its marker, with an icon button (Lucide's x) that takes it out of the Project; Found, not added yet, each with Add, then Ignore (eye-off); No longer valid, each with Remove, not red as it loses nothing, and the reason in its tooltip; Ignored, each with Add, then Stop ignoring (eye), which offers it again. Add and Remove, what their rows exist for, are default buttons 24 px high (`--size-tab-close`), pill, 12 px sides, `field` at rest, `field-hover` under the pointer and `field-press` pressed, so that they show as buttons before the pointer comes; the others are icon buttons, 24 px circles with a 14 px icon in `ink-muted`, whose tooltip and accessible name say the action and the Repository ("Ignore services/api"). The icon buttons are in one column at the right of the list and the default ones in another before it, Remove among them, which keeps the room of the icon it has not. Every path starts after the room of the check while a Repository is added, in every group, and under its heading while none is; a row's path takes the room and ends in an ellipsis, its whole root (or, for one no longer valid, why) in a tooltip at the right of the list, so that it never covers the rows. The buttons of a row are described by its path and that reason, as the focus goes to them. **Each choice can be taken back** where it was made (#580): the list stays open through all of them, and only choosing a Repository closes it. One added goes back to Found, not added yet with its x, and one ignored with its eye; Remove has nothing to take it back, as its folder holds no Repository, which is offered again if it comes back. Once the rows change the focus goes to the same button of the row now in the place of the one that left, or of the last row of its group, or else to the first button of the list (`ui/src/repository-focus.ts`); with nothing left to choose or change, the selector goes and the focus goes to its tab. Choices made faster than the core takes them are made in order, and the buttons of their rows wait until then. While an operation runs in a Repository its x waits (`aria-disabled`, at `--opacity-disabled`), keeps the focus it may have and says why in its tooltip. In forced colors the default buttons have an edge in `ButtonText`, and are filled with `Highlight` as any active item of a menu. Adding a Repository brings it into view, unless the user chose another one before it was added, with the commit message the user was typing in it when it left; taking out the one in view brings the first of those left. With no Repository added, Changes says to add one from the selector. The list is a non-modal dialog that behaves as every menu does (Menus), but for the arrow keys, which go from row to row with Up and Down and along the buttons of a row with Left and Right, and stays open, the focus on the same button, as it is drawn again. Those Repositories no longer come as notifications. Why any of these choices failed is a notice (Notices), one for each Repository, until the user makes the next choice in the selector.
- **Project tabs** (built): the strip and its + show only while a tab is open, a Project, a clone or one that did not open; with none, the window body takes their room, and at a start they come with the first tab, in view or not; a start that takes long shows the welcome screen until a tab comes into view (below). When the last tab closes with the focus in it or in the strip, or the user leaves Settings or the Operation Log with no tab open, the focus goes to Open Folder… on the welcome screen. There is one tab for each open Project, in the order they opened (at a start with no folder given, those open when gikli last closed, in their order: each tab shows as soon as its Project opens or fails to, in its place among them, whichever Projects are still opening; the one in front comes into view as soon as it shows, unless the user brought another into view before; and a Project the user opens meanwhile goes after them), then the + as an icon button that opens a context menu under it: the Recent Projects, when there are some (below), then Open Folder…, Clone… and New Repository…. It is a menu (Menus), whose items are every button in it, the remove buttons of the Recent Projects included. A tab is 30 px high, 8 px radius, hung 6 px from the top of the strip (the row of tabs does not centre in it: centred it would sit on y = 7, a pixel and a half at a scale of 150 %, and the edge of the fill of the tab in view would land between two rows and go soft, the ring of its card shadow with it; at y = 6 its top and bottom edge fall on even pixels, whole at 100 %, 150 % and 200 %, and the smoke test checks it; the + and the button of the tabs the row hides stay centred in the strip and end where the tab does, so their centre is 1 px below the tab's: centring them on it would put their hover fill on an odd pixel), Body at `weight-medium`, the folder name with its path in the tooltip, then a 24 px round close button (Lucide's x at 14 px). When another open tab's folder has the same name, the tab shows as much of its path as tells them apart, joined as the path joins them (`work\gikli` and `fork\gikli` on Windows, `work/gikli` and `fork/gikli` elsewhere): the parent folder is added, then the next one up, each tab taking only what it needs, and a path that runs out of folders is named up to its root (`C:\gikli`, `D:\gikli`); a tab whose folder name no other open tab shares shows it alone, and names are compared exactly as written, case included. The names are worked out again whenever a tab opens or closes or one changes folder (`ui/src/tab-names.ts`), so closing `fork\gikli` turns `work\gikli` back into `gikli`; the tab of a clone and the tab of a Project that did not open take part like any other. The same name is the window title while the tab is in view ("work\gikli – gikli"), the accessible name of its close button, the title of the question on closing it and the name of its Project in a Prompt's title. The name is two parts, the parent folders and the folder name with its separator: when it does not fit, the parent folders narrow with an ellipsis and the folder name stays whole and in view (`a-long-par…\gikli`); a name that is the folder name alone ends in an ellipsis, as does one whose folder name is wider than the tab. The tab in view is a card (`panel` fill, card shadow, `ink`); the others are `ink-muted` text on the ground, `ink` with no fill on hover, so none looks lighter than the tab in view. After the name, a marker says what happens in the tab's Project, one by priority, on the tab in view too: a spinner (Lucide's loader-circle at 14 px, in the accent) while a long operation runs in one of its Repositories, or while its clone runs; else an 8 px `warning-ink` dot for a clone that did not finish, a Project that did not open, an Operation in progress or a notification that came while the Project's views were out of view, in another tab or behind Settings or the Operation Log, which showing them again reads; else an 8 px accent ring (a `--line-outline` stroke) for uncommitted changes, ignored files aside. A spinner, a filled dot and a hollow ring: the shape tells them apart, so colour never does it alone, and the tooltip of the tab adds in words, under the Project's path, which one it is. The close button shows on the tab in view and on the one under the pointer; on a tab not in view it hovers to `panel` and presses to `panel-hover`, as it sits on the ground. Tabs narrow down to 96 px with an ellipsis when there are many, from 200 px at most, and the row scrolls past the room there is (below, Tabs the row hides); the tab in view of a Project with a Repository selector holds it before its close button, and has its own widths (Repository selector). The tabs are a `tablist` and one stop of the Tab key, on the tab in view: Left, Right, Home and End choose another, and Delete closes it. The middle mouse button closes a tab too, and the wheel turns the row sideways when it scrolls. Wherever the focus is, as in a browser: Ctrl+Tab and Ctrl+Shift+Tab bring the next and the previous tab into view, around the ends; Ctrl+1 to Ctrl+8 the tab at that place, if there is one, and Ctrl+9 the last; Ctrl+W closes the tab in view. On macOS Cmd takes Ctrl's place, except in Ctrl+Tab. While Settings or the Operation Log shows, no tab is in view, so these shortcuts do nothing. Closing a tab while long operations run in its Project asks first, in a modal dialog (below); with operations that cannot be cancelled it offers Close Tab, which closes the tab and leaves them running in the window's own Operation strip. Closing the window closes each tab in turn the same way and stops at the first that stays, which comes into view; once every tab has closed it asks once more about the operations that cannot be cancelled and still run in the window's own strip (below, Dialogs).
- **Welcome screen** (built): while no tab is open, and alone, as neither the strip of Project tabs nor its + shows then, or while a start that takes long has no tab in view (below), in the middle of the window body, which takes the strip's room when there is none, up to 600 px wide: a View title, the Recent Projects as a card when there are some (below), then Open Folder…, Clone… and New Repository… as three cards that are buttons, side by side, each with its Lucide icon in the accent, its name in Body strong and a line on what it does in Small `ink-muted`. Hover `panel-hover`, press `field`; nothing lifts. A failure to open a Project shows above the title. A start waits for it: it shows once the start ends with no tab, or half a second after git is checked if no tab has come into view by then, as while the Projects to reopen are on a WSL distribution that is off, so that it does not flash before the first tab of a quick start and the window never stays with nothing to do in it; leaving Settings or the Operation Log meanwhile shows it at once. Reopened tabs not in view show in the strip above it. The tab that comes into view takes its place, the focus if the welcome screen had it, and, when it is a reopened one, the failure the welcome screen showed (`ui/src/start-screen.ts`).
- **Recent Projects** (built, in `ui/src/main.ts`): the Projects opened last, up to 10, newest first, without those open in a tab, in the menu of the + and on the welcome screen, above their three actions; with none, nothing shows, no heading and no empty text. Each is a group with a group header (RECENT PROJECTS) and a 28 px row per Project: a button that opens it, as Open Folder… does, with the folder name at `weight-medium`, as its tab names it, then its whole path in Small `ink-muted`, which takes the room left and ends in an ellipsis, the path in its tooltip; then a 24 px icon button (Lucide's x at 14 px) in `ink-faint`, `ink-muted` while the row is hovered, that takes it out of the Recent Projects, its accessible name and tooltip naming the Project (Remove acme-web from Recent Projects). In the menu the rows are menu items with the menu's hover, a `rule` hairline parts them from the three actions under them, and taking one out leaves the menu open, the focus on the row now in its place. On the welcome screen they are a card (`panel`, 12 px corners, card shadow, 4 px padding), the rows tinting `panel-hover` on hover and `field` on press, their text and the group header 12 px in from the rows' edge, so it starts where the text of the action cards under them does. The path's tooltip shows at the right of the row, so it never covers the rows under it. Nothing is checked before they show. When a Project does not open, as when its folder is gone, the reason shows where the failure to open a folder shows, with Remove from Recent Projects as a default button under it. Once done, the error gives way to a plain note in `ink-muted` that the Project is no longer among them, which takes the focus if the button had it; the welcome screen reads its messages out (`role="alert"`).
- **Tabs the row hides** (built, `ui/src/tab-overflow-menu.ts`, with what it decides in `ui/src/tab-overflow.ts`): *the tab in view* is the chosen Project tab, the one whose Project the window shows; *tabs the row hides* are the tabs the scrolling row does not show whole, one cut off halfway among them. The two are independent: the wheel can turn the tab in view out of the row, where it stays. While the row shows it whole, a change of its width or of the row's (another Repository in its selector, a narrower window) scrolls the row so that it stays so. Where the row cuts tabs off it fades, with a mask over its edge `--size-tab-fade` wide, built from `ink` and `transparent` (only its alpha counts): the left edge while it is scrolled from its start, the right edge while tabs lie past its end, neither while every tab fits, so it fades exactly where the button counts a tab hidden. The row scrolls a tab to `--size-tab-fade` from its edge (`scroll-padding-inline`), so the tab chosen lies clear of the fade. While the row hides at least one tab, a **button** shows between the row and the +, and goes as soon as every tab fits again (a wider window, tabs closed), coming back when they stop fitting, as the row scrolls and resizes. It is the + in shape: `--size-control` high, a ghost pill on the ground, `ink-muted`, `field` on hover and `field-press` while its menu is open, with no accent, since it informs and does not call for action. It holds the number of tabs the row hides in Small at `weight-strong`, then Lucide's chevron-down. While a hidden tab carries the `warning-ink` dot (an Operation in progress, a notification that came while its views were out of view, a clone that did not finish, a Project that did not open), the button carries the same 8 px dot, between the number and the chevron; it never shows the spinner or the ring of a hidden tab. Its tooltip and accessible name say the number in words and that it shows all tabs ("3 tabs are hidden. Show all tabs.") and, with the dot, that a hidden tab needs attention. It has `aria-haspopup="menu"` and `aria-expanded`, as the + does. Its **menu** (Menus) opens under it, between `--size-menu-min` and `--size-tab-max` wide. It lists every open Project tab, hidden or not, in the order of the tabs, clone tabs and tabs of a Project that did not open included, as `menuitemradio` rows of 28 px: Lucide's check in the accent before the tab in view, whose name is at `weight-strong` (as the Repository selector marks the Repository in view), every name starting after the room of the check, the folder name as the tab names it, with an ellipsis, the Project's whole path in the tooltip at the left of the row, as on the tab; then the tab's marker, the same one, by the same priority and with the same words in the tooltip as on the tab. A row has no close button. Choosing a row closes the menu, makes that tab the tab in view, scrolls the row to it and puts the focus on that tab in the `tablist`, as if the arrow keys had reached it; choosing the tab in view only scrolls the row to it. While open the menu follows the tabs: when a marker changes, a clone tab becomes its Project, a tab opens or closes (Ctrl+W works wherever the focus is), it draws its rows again, keeping the focus on the row of the same tab while that tab is open, else on the row of the tab in view. It closes only when the button goes because every tab fits, the focus then going to the tab in view.
- **Tab of a clone** (built): Clone in the clone form (below, Dialogs) opens a Project tab at once, in view and named after the folder the clone goes into, and the form gives way to it; the user can work in other tabs meanwhile. Until the clone ends the tab holds, in the middle of the window body as the welcome screen does and up to 600 px wide, a View title (Cloning and the folder's name) and a card (`panel`, 12 px corners, card shadow, 16 px padding, its parts 12 px apart): the folder and, once git runs, the URL, as a list of names in `ink-muted` and values in `ink`; then the clone's progress as a row of the Operation strip (what it does, the 160 px bar, the hook it waits on, Cancel as a ghost button). The Navigation bar shows only its foot capsule, as the tab has no views of a Project yet. When the clone ends the tab becomes the cloned Project in its place, in view or out of view as it was. When it fails, the title says it could not clone and the error shows in the card as a message in place; when it is cancelled, the title says so and no error shows. Either way the card ends with two actions at the bottom right: Close Tab, a default button, which closes the tab, and **Edit and Try Again**, the filled primary and last, which takes the focus when the focus was on the tab or in it, while the tab is in view. Edit and Try Again opens the clone form as the + does, filled with this tab's clone instead of what the form held: the URL exactly as the user gave it to that clone, credentials included (not the hidden form the card shows), and the folder the clone went into; the HTTPS/SSH choice and Clone follow the new values as when the user types, and the setting to clone submodules stays as it is. While the form stays open it is tied to that tab: the clone it starts opens its tab in the failed tab's place in the strip, in view, and the failed tab is gone with no question on closing, since nothing runs in it, so one tab shows for the clone. Cancel in the form, or opening the form again from the +, ends the tie and leaves the failed tab as it was; so does closing the failed tab meanwhile, the clone then opening a tab at the end as any clone does. A clone that cannot start before its tab opens shows its error in the form and the failed tab stays. A clone that is still running offers no Edit and Try Again: its card keeps Cancel in the progress row. Its marker is the spinner while the clone runs, then the dot after a failure or a cancel, until it closes. Closing it while the clone runs asks first, as for any long operation, once git has started. An error the window reports while the tab is in view, apart from the clone, shows above the title, as on the welcome screen.
- **Tab of a Project that did not open** (built, `ui/src/unopened-tab.ts`): a Project reopened at startup that does not open, as when its folder is gone, keeps its tab, in its place and named after its folder, and the tab says so as the tab of a clone does, with the same parts (the `tab-notice` classes): in the middle of the window body, up to 600 px wide, a View title (Could not open and the folder's name) and a card (`panel`, 12 px corners, card shadow, 16 px padding, its parts 12 px apart): the folder as a name in `ink-muted` and its path in `ink`; why it did not open as a message in place, an explained failure with what it offers, as wherever a folder does not open, read out as the tab first comes into view; then Try Again, the primary button, at the bottom right. While it tries, Try Again is disabled, the title says Opening and the folder's name, and the reason goes; once the Project opens the tab becomes the Project's, in view or out of view as it was, and when it still does not, the title and the reason come back, the focus on Try Again if it had it. The Navigation bar shows only its foot capsule, as the tab has no views of a Project. Its marker is the `warning-ink` dot, its tooltip saying the Project did not open. Its × closes it as any tab's. An error the window reports while the tab is in view, apart from the opening, shows above the title, as on the welcome screen.
- **Status area** (built, `ui/src/status-area.ts`): on the ground, Small text; what HEAD is on as a neutral line bullet (Line bullet), then the incoming and outgoing counts, or "No upstream", or that the upstream is gone. It shows the Repository in view alone, as the Repository selector chose it, and does not name it, so the Repository's name does not follow the counts. The bullet is neutral, as The Lane Rule says of a bullet outside the graph, where it has no lane: the Log gives lane colours by column, so a branch's colour changes with the filter and the history shown, and a neutral bullet never disagrees with it. A local branch is filled `ink-muted` with `panel` text; a detached HEAD is filled `ink`, as in the Log, and reads "Detached HEAD at" its short hash. Up to 160 px, with an ellipsis, except for a detached HEAD, whose text is as long as it gets and is never cut, and its tooltip says the whole name ("feature/x: open the branches"). It is the button that opens and closes the Branch selector, by click and by keyboard, with the global focus ring; hovered or pressed it takes the fill one step (`ink`, or `ink-muted` for a detached HEAD, which is `ink` already), and nothing lifts. While the selector is open it says so (`aria-expanded`) and keeps the fill it has under the pointer. It does not name the Operation in progress, which its capsule says in every view (Banners); the Branch selector names it ("Merging"), in a warning pill with no button. After all it says of HEAD comes the count of the notifications that folded (Notices), while there are any: a ghost button in Small with the info icon, "1 notification" or "2 notifications", which opens their list over the view and keeps the `field-press` fill while it is open.
- **Branch selector** (built, `ui/src/branch-selector.ts`, with its keys and its states in `ui/src/branch-selector-list.ts`): a popover over the views, a dialog that is not modal, which the branch in the Status area opens.
  - **Where and how big.** Its left edge on that of the branch in the Status area, its bottom on the top of the foot, which stays uncovered. It is `--size-dialog` wide and up to `--size-dialog-medium` high, below the header of the view. Its size hangs on the window and the header of the view alone, never on what it lists, so the search stays where it is while it reads, searches or waits, and nothing behind moves or changes size. `panel`, 14 px radius, overlay shadow, 12 px padding; it enters with the overlay motion, and with none under reduced motion. It goes over the notices and under the menus.
  - **Its parts**, from the top: the title ("Branches of {name}") and three icon buttons, what it lists (sliders-horizontal), New Branch… (plus) and Close (x, its tooltip "Close (Esc)"); the search; and the list, which scrolls: the current branch at `weight-strong`, with its incoming and outgoing commits and the name of an Operation in progress, gone while the search holds text; then the groups Recent, Local, Remote and Tags under their bands (Group headers), as list rows in a tree.
  - **What it lists** opens a menu (Menus) with Show recent branches, Show tags and Group by directory, each on or off. Choosing one leaves the menu open.
  - **The rows.** The current branch in Local is at `weight-strong` with Lucide's check in the accent, and has `aria-current`. Under the pointer, and while the arrow keys are on it, a row with a menu shows an icon button at its right (ellipsis, "Actions on {name}") that opens it, as a right click does; a row with nothing but Check Out, as a tag or the current branch, has none. While the menu of a branch is open its row has the plate and ring of the row in focus. A name that does not fit ends in an ellipsis, with its tooltip. Recent shows whole names, folders in `ink-muted` and the name in `ink`; while the search holds text every group is a flat list of whole names drawn so, whatever Group by directory says.
  - **The keyboard.** The focus goes to the search as it opens and stays there. Down, Up, Page Down and Page Up move a row in focus through the branches and the directories, as in the list of a select (`aria-activedescendant`, `field` and the accent ring inset); there is none until the first Down, Up from the first row goes back to none, and typing takes it off. Enter checks out the branch in focus, or opens or closes the directory, and does nothing with none; right after typing, while the list still shows the search before, the keys take no row. The row in focus keeps its ring undimmed while an operation runs. Shift+F10 or the context menu key opens the branch's menu. The rows are no Tab stops: Tab goes round the search and the three buttons.
  - **It closes** on Escape wherever the focus is (an open menu takes the first), on Close, on the branch in the Status area, on a click outside (a menu of the selector is not outside it), as another view, tab or Repository comes, and as a branch is picked. The focus goes back to the branch in the Status area, unless a click gave it to something else or a dialog takes it.
  - **Its states.** While it reads, the list says so after `--delay-progress-reveal`. With no branch to list, a compact empty state in place of the groups says there is none yet, or names the search that nothing matches, and that Show tags is off when it is. Why the branches could not be read, or an option saved, is a message in place in the list. While an operation runs in the Repository, whoever started it, the first line of the list says what runs and that a branch can be picked once it ends, and the branches are dimmed (`aria-disabled`); the search still works, and it goes back by itself. Check Out and Merge into Current close it at once: the foot shows the operation (Operation strip), what opens a dialog still does, and any other failure is a notice (Notices).
  - **Assistive technology:** the search is a combobox that controls the list, a tree whose groups are named by their titles; how many branches and tags a search finds is read out.

### Views
- **Stashes** (built, `ui/src/stashes-view.ts`): the header's capsules are Stash… (archive) with Refresh, then Unstash… (archive-restore) with Drop (archive-x), then Clear… (list-x) alone, never beside Drop, then Stashes pane (panel-left), the toggle of the card of the stashes (Side panes, Layout); Unstash… and Drop act on the stash selected, and once there is one their tooltips name it and its key ("Unstash stash@{0}… (Enter)", "Drop stash@{0} (Delete)"); Drop and Clear… keep the danger colour on their icon, and their confirm. Then, as a value, Compare with, a select of what the diff compares the stash with. Under it, two cards as high as the view, side by side at every width: the stashes at the left (`--size-stash-card`), which the user can put away, and the diff in the rest. In a window too low for them, the cards keep their least height (`--size-stash-cards-min`) and the view scrolls whole, its header included.
  - **The stashes card** is one list, newest first, and it is a tree. A row has two lines (`--size-stash-row`): the message in `ink`; under it, in Small `ink-muted`, the name in Mono, the branch, and the date at the right. What does not fit ends in an ellipsis, the branch before the date, and the row's tooltip has what git says, whole. The message and the branch show apart (the core tells them apart): no branch in a detached HEAD, "WIP: " and its commit for a stash with no message, and git's text whole, with no branch, when it is not in git's form. The stash selected is open: its files are under it, each a 28 px file row (File row), along a neutral `ink-muted` line with a station each (The Lane Rule). Choosing a stash opens it and closes the one before; there is no chevron, and an open stash cannot be folded. The file whose diff shows is the lead; the open stash has the plate of the other selected rows. The row of the open stash stays at the top of the list while its files scroll under it, and the stash clicked stays under the pointer when the one above it closes, as far as the list can scroll.
  - **The diff card**: its head names the stash, the whole message in Title up to three lines, with its tooltip past that, and under it the name, the branch and the date in Small `ink-muted`; then, past a `rule` hairline, the path of the file, folders in `ink-muted` and name in Body strong, the folders cut first and from their start as in a file row, whole in the tooltip; then the name of each side, as in the diff of Changes: Stash and Local version, or Parent commit and Stash; then the diff, edge to edge. Choosing a stash does not empty the view: the head names the new one at once, the path and the sides keep their place while the files and the diff are read, and words that say it is reading show only after `--delay-progress-reveal`. An answer that a later choice overtook is dropped.
  - **The keyboard**: the focus goes to the row itself, which comes into view with it. On a stash, Up, Down, Home and End go from stash to stash, never through the files; Enter unstashes it and Delete drops it. Right, or Tab, goes to the file selected in it; there Up, Down, Home and End choose a file, Left goes back to the stash, and Enter and Delete do nothing. Escape closes the view from both. A stash is a `treeitem` with `aria-expanded`, its files a `group` in it (`ui/src/stashes-tree.ts` says where each key goes).
  - **The other states**: why an action failed is a message on the ground, across the view, above the two cards, as in Settings. With no stash, or in a Repository with no commit, one card takes the room with a full empty state, which says there is none, with the action that makes one, or that it cannot stash yet and why. A list that could not be read says why at the top of that card.
- **Operation Log** (built): one card under the header that takes the room and scrolls inside it, past the room it has sideways too unless Soft wrap is on. The header's capsules are Clear (eraser), in the default colour as it loses no work, and Soft wrap (text-wrap), a toggle; after them, as a value, the **filter** (below). Clear always empties the whole log, as the log is gikli's, and its name and tooltip say Clear All while a Project is chosen; its icon is the same, so nothing moves when the filter changes. Each entry is a block of lines with a `row-rule` hairline under it: the folder git ran in, in Small `ink-muted` with an ellipsis; the command (`git` and its arguments) in Mono `ink`; what git wrote in Mono `ink-muted`; and, when it did not end well, how it ended in Mono: the exit code or why git could not start in `status-conflicted`, a cancel in `ink-muted`. The log follows new commands while it is scrolled to its end. **The filter** is a select that narrows the log to the commands of one open Project (the select that filters, above): All Projects first, then each Project open in a tab, in the order of the tabs, by its folder name as its tab says it, or by its whole path when two open Projects share a name. The tab of a clone that is still running, failed or was cancelled is not offered, as it has no Project yet. An entry belongs to a Project when the folder it ran in is the Project's folder or a root of one of its registered Repositories (valid or no longer valid), or inside one of them, compared as whole path components; an entry that belongs to several Projects shows under each, and one that belongs to none (a clone, the test of the git path, a Project since closed) shows only under All Projects. With a Project chosen the list shows only its entries, each with its folder. With no entry, a full empty state in the middle of the card says so, naming the Project chosen and how to see every command. Entries that arrive for other Projects stay hidden and do not move the list; changing the choice scrolls the list to its end, and the entries shown follow at once when the Repositories of the Project change. Each window keeps its own choice while gikli runs (it is not saved) and it goes back to All Projects when the tab of the chosen Project closes. The limit of the entries the core keeps is of the whole log: the filter only hides.
- **Settings** (built): one card under the header that scrolls inside it, so the header and its back button stay in place. The settings stand in groups, each with a title in the Title style and a `rule` hairline between one group and the next, no wider than `--size-settings`, their text in line with the view title: Git (the git in use beside the title, or a warning in place on a line of its own when gikli cannot use it; the path to git; the credential helper; cloning submodules), Changes and commits, Push, and Diff. The path to git is a field with its name above it in Small `ink-muted`, Test and the filled Save on its row, and a hint under it; what came of testing or saving it shows under the hint in a message in place: info for a git gikli can use, warning for one it cannot, error for a test or a save that failed, and a plain `ink-muted` note for an empty path and while the test runs. A path typed and not saved stays when the user leaves Settings, until it is saved or the field is cleared, and Settings say so in a warning in place as they open again. A setting to turn on or off is a checkbox and its text in a 28 px row; its hint goes under it in Small `ink-muted`, in line with its text, as does a setting that applies only while the one above it is on (the push dialog only for protected branches), which shows at `--opacity-disabled` while it is disabled. A setting saves as it changes.

### Dialogs
- **Modal dialog** (built, `ui/src/modal-dialog.ts`): the one way a question or a form opens over the window. A `<dialog>` opened as modal, which covers the window with the scrim and holds a card in its middle: `panel`, 14 px radius, overlay shadow, 20 px padding, up to `--size-dialog` wide, its parts 8 px apart. The title in the Title style, the text in Body, which the dialog gives as its description, a list in `ink-muted`, then the actions at the bottom right with the primary last. The scrim fades in as the card enters with the overlay motion. It takes the focus where it starts (below for a form; a question with no form starts on its safest action), holds it until it closes, as nothing behind it can be reached, does on Escape what its safest action does wherever the focus is, so that the browser never closes it on Escape, gives the focus back where it was (to the same row when the rows behind it were drawn again meanwhile), and holds the shortcuts of the tabs while open. A click on the scrim does nothing, so what the user typed is never lost to a stray click. Ctrl+Enter (Cmd+Enter on a Mac) never reaches the focused button: in a form it saves, and anywhere else it does nothing. A dialog opened from another stacks over it, as the rejected push over Push, and a Prompt over the dialog whose action asked it. A dialog of a Project tab shows only while its tab is in view, as Settings or another tab can take the window while its action runs: it waits, still open, and shows again as it was, with the focus where it was, once its tab is back. The wide modal dialog (`modal-dialog-wide`) is the same card up to `--size-dialog-wide`, for a list whose rows say much; the medium one (`modal-dialog-medium`), up to `--size-dialog-medium`, is for a question whose three actions say much, so they stay on one row.
- **While a dialog's action runs** (built): the dialog stays and keeps its actions disabled. What runs shows in the line the dialog keeps above its actions for the operations of its tab (Operation strip, above), in place of a message, and the dialog's own Cancel, where it does nothing meanwhile, looks disabled (`aria-disabled`) while the operation's Cancel is the live one, which is how the user stops a hook that holds the action. The Cancel of a question whose action changes HEAD (the blocked checkout and merge, the local commits, the rejected push) does nothing until the action ends, Escape included. A pull, push or stash dialog closed and opened again while its action runs, on the same Repository too, is a new dialog: what the earlier action ends with neither shows in it nor closes it, the Repository is still read again, and Stash is enabled as far as the chosen Repository allows once no stash runs. The line moves into the card of the modal dialog of the tab shown last, above its actions, and parks, empty, once none shows. Closing the window while a dialog's action runs closes every other form, keeps the dialog, and asks about the tab as for any long operation (below).
- **Forms in a modal dialog** (built): the card is the form, its parts 12 px apart. Each field has its name above it in Small `ink-muted`, 4 px over the field, which stretches the width of the card; a checkbox has its text after it, 6 px apart, in a 28 px row. A message shows above the actions and takes no room while empty; why the form could not save is a message in place with the error tone (Messages in place) that is read out when it shows; a warning about what the action will meet, as files in the way of a stash, is one with the warning tone above the fields. Two short fields can sit side by side (`modal-fields`), stacking when the card is narrow; a field with a button after it, as Browse…, keeps the button on its row (`modal-inline-field`); checkboxes that go together wrap in a row. The actions are Cancel, a default button, then the form's other actions and its primary action last; options of the action itself, as Push tags, go first at the left. The form opens with the focus on its first field that is empty and that saving needs (marked `aria-required`), else on the field it marks `autofocus`, as the message of a stash, else on its first field, else, with no field, on its safest action; a single-line field with text has it selected; a multi-line one has the caret at the end of its text. A field that shows after the form opened, as Name when Move's target changes to New Changelist…, leaves the focus where it is. Ctrl+Enter (Cmd+Enter on a Mac) does what activating the primary action does, from any field or button of the form, and nothing while it is disabled, as during a save; Enter keeps its meaning, saving from a single-line field and adding a line in a multi-line one. The primary action says the shortcut in its tooltip and in `aria-keyshortcuts`. A form or question whose primary action is a danger action, as Rollback, Cancel Operation(s) and Close, takes no Ctrl+Enter: the user Tabs to the button or clicks it. Built for New Changelist, Rename Changelist and the comment of a Changelist (`changelistForm` in `ui/src/changes-list.ts`), Move to Another Changelist (`ui/src/change-selection.ts`), and Rollback (`ui/src/rollback-form.ts`), which lists in the card the files that will go, as file rows (File row), before the user confirms, the list scrolling past 40 % of the window's height, with the filled danger Rollback as its primary action and the focus on Cancel, so a stray Enter discards nothing; it is a question rather than a form, so Ctrl+Enter does nothing in it. Move starts on its target select, or on Name when New Changelist… is chosen to begin with, as when there is no other Changelist to move to. A form opened from the menu of a change gives the focus back to its row.
  Built too for the forms of a Project tab: New Branch (`ui/src/new-branch-dialog.ts`), Rename (`rename-branch-dialog.ts`) and Delete Branches (`delete-branches-dialog.ts`, the local branches as checkboxes, the filled danger Delete as its primary action, starting on Cancel; a question rather than a form, so Enter on a branch deletes nothing; with no other branch, a compact empty state in its message); Pull (`pull-dialog.ts`: Remote and Branch side by side, then git's flags as checkboxes in Mono; with no remote, a compact empty state in its message that names Push…); Push (`push-dialog.ts`), a wide dialog as tall as the window lets it, starting on its commits: the tree of the Repository, its branch and the target, the message, then a box with a `rule` outline and 10 px corners that takes the room left: the commits it sends at the top, taking the room their rows need, at least one and up to a third of the box, and scrolling past that, the subject of each taking most of its row; under them, past a `rule` hairline, the files of the one selected in a quarter of the width, at least `--size-push-files-min`, and the padding and the sign of a row besides, each a row of a list (List rows) drawn as a file row of a dialog (File row), its path whole and its plate as tall as its lines (28 px for a path on one line), then, past another, the changes of the file selected in the rest, the diff outlined in it, not raised; Push tags and what it sends first among the actions; with no commit to send, a full empty state takes the box in place of the commits, the files and the diff, and the dialog is as high as it needs, until a target with commits to send brings them back; Stash (`stash-dialog.ts`, the Repository chosen by its path in the Project's folder, as the Repository selector names it) and the commit identity (`ui/src/commit-panel.ts`, Name and Email as git lacks them, Use for every Repository, and Save and Commit, which goes on with the commit unless the form was closed meanwhile). Clone (`clone-dialog` in `ui/index.html`) is the window's own form: URL, the HTTPS/SSH choice as a segmented choice, Folder with Browse… on its row and a hint under it; Clone closes it as the tab of the clone opens in view, and why it could not start shows in it.
- **Questions of a Project tab** (built): the same dialog with no form, starting on the action the user most likely wants. The blocked checkout (medium) and the blocked merge (`blocked-checkout-dialog.ts`, `blocked-merge-dialog.ts`) list the files in Mono on a `field` box, 8 px radius, scrolling past 160 px, and offer Cancel and the filled Save, Check Out and Restore (Save, Merge and Restore), starting on it, the checkout also the danger Discard and Check Out… between them; with files git does not track in the way, alone or with local changes, their one action reads Close, and has the focus. Each gives the explanations it shows as its description. Local commits (`local-commits-dialog.ts`, medium) offers Cancel, the danger Drop Local Commits and the filled Rebase onto the remote branch. A rejected push (`rejected-push-dialog.ts`) offers Cancel, Merge and Rebase, with Remember above them. Unstash (`unstash-dialog.ts`) names the stash, warns in a message in place, offers Restore index and As new branch with Create branch on its row, then Cancel, Apply and the filled Pop, starting on Pop. Conflicts (`conflicts-dialog.ts`), wide, lists each file as a file row (File row), what each side did as its details, and its three actions at the right of its first line, or under it where the path needs the room, and closes with Close; the commits a deleted branch took away (`unmerged-commits.ts`), wide, list as the Log's rows do. Closing the window while a form is open closes the form first, as Cancel does; a save that ends after its form closed only reads the changes again.
- **Questions before an action** (built, `ask` in `ui/src/question-dialog.ts`): the same dialog with no form, opened over the view, the notification, the message or the dialog whose action asks it. The title is the question and names what goes where the name is short ("Drop stash@{0}?", "Delete origin/fix/typo?", "Replace main.ts with its version in 08973f1b?"), and, asked from a notification, its Repository where the Project holds several ("Drop stash@{0} in api?"); the text says what the action does and what is lost, a path in it breaking as The Path Rule says; what goes one by one, as the files of Discard and Check Out… or the stashes of Clear…, is a list in `ink-muted` under it, which scrolls past 40 % of the window's height, as Rollback's does, and is then a stop of the Tab key with the focus ring inset; the dialog gives the text and the list as its description. The actions are Cancel, a default button with the focus, and the action, its verb on the button without the ellipsis of the one that opened it. It takes no Ctrl+Enter, and Escape does what Cancel does. The action is the filled danger where it loses the user's work or something on a remote: Drop and Clear… in the Stashes, Drop Stash… (which asks what Drop does) and Delete {remote}/{branch} Too… in a notification, Discard and Check Out… in the blocked checkout, Discard My Edits… in the diff and Get… in a file history. The actions of an explained failure, Trust This Folder… and Remove the Lock…, lose neither, so theirs is a plain primary, as is that of Delete on a Changelist, which tidies gikli's own lists (The Red Means Loss Rule). That one asks only where the Changelist has a description or a comment, and its button is then "Delete…", else "Delete": the title names the Changelist ("Delete the Changelist Checkout?"), and the text says what it has that is lost ("Its description is lost.", "Its comment is lost." or "Its description and its comment are lost.") and, unless it is empty, "Its changes go to the Active changelist." The core deletes a Changelist only while it holds what the user was shown. Where its description or its comment changed since, as while the question was open, the question shows (again) about what it is now, its text starting with "It has changed since it was shown.", as the rest can read the same (`ui/src/changelist-deletion.ts`). The question never goes through the system's dialog, whose buttons neither name the action nor mark it as a danger.
- **Question on aborting an Operation in progress** (built, `ui/src/abort-operation-dialog.ts`; what it says and when it closes are decided in `abort-question.ts`): the same dialog with no form, titled after the operation ("Abort the merge?"), whose text says what is lost: the conflicts resolved so far and, for a sequence of commits (a rebase, a revert, a cherry-pick), the commits already applied. The actions are Cancel, a default button with the focus, and the filled danger Abort; it takes no Ctrl+Enter, as its primary action is a danger one. Escape does what Cancel does. When the operation ends while it is open, as from a terminal, it closes and aborts nothing.
- **Question on closing a tab** (built, `ui/src/close-tab-dialog.ts`), while long operations run in its Project: the title is "Close {name}?" in every case, naming the Project as its tab does, the text says what closing does, the list names the operations, and the actions are Keep Tab and one that closes, with the focus on Keep Tab. gikli cannot cancel an operation while git runs inside WSL, so no action ever offers a cancel that cannot happen; what the question offers depends on what runs:
  - **Every operation can be cancelled:** the text says closing the tab cancels them; the actions are Keep Tab, a default button, and the filled danger Cancel Operation(s) and Close.
  - **None can be cancelled:** the text says gikli cannot cancel them because git runs inside WSL, that closing the tab leaves them running, that they go on and show in the window until they end, and that the tab closes by itself when they end if the question is left open. Keep Tab is a default button; Close Tab is a default button too, which closes the tab at once and does nothing to the operations. They show in the window's own Operation strip until they end (and in a tab again, if one that shows their Repository opens). The tab has no state of its own while it waits for them (`.out-of-scope/closing-tab-state.md`).
  - **Some can, some cannot:** the text says closing the tab cancels those that can be cancelled and the others go on and show in the window until they end; the list marks each one that cannot with "(cannot be cancelled)". Keep Tab is a default button; Close Tab is the filled danger, as it cancels something, and leaves the others running.
  - **While the window closes** (it closes each tab in turn, below), the question for a tab with operations that cannot be cancelled has the same actions, and its text says what happens then: they go on inside WSL after gikli closes, nothing will show when they end, and, left open, the question closes gikli by itself once they end. Close Tab lets the closing go on to the next tab; a tab that stays keeps the window open, and the operations of the tabs already closed show in the window's own strip.
  - Singular and plural as the operations are one or many; Escape does what Keep Tab does.

  The question follows the operations while open; once none runs, it closes and the tab with it. From the moment the operations are cancelled until the tab goes or stays, what an action of the tab ends with waits: a dialog goes on saying that it runs, and it, the Check Out and Merge into Current of the Branch selector, the commit panel, Fetch, the actions of Changes, of an Operation in progress, of a notification, of the Log and of the Stashes show no error, read nothing again and open nothing; the changes, files and operations that finish meanwhile read nothing either. If the tab goes, that is all, and nothing an action ends with after that touches it: no read, no dialog, no error, also for an action that was still running when the tab closed. If it stays, as when the user keeps it once the question comes back, each shows what its action ended with, the cancelled one's failure included, as if it had just ended, in the order they ended, and then each view of a Repository that had something to read is read once, which replaces the message an action left in a view that is read again, its failure included, as a read does on an open tab, but in the Log, where why an action failed stays until the user's next action there (Messages in place). Opening the Project again while its tab is closing keeps the tab the same way, whatever way it is opened: the question does not come back for that close, and closing the tab afterwards starts a new one, which asks about the operations running then. One question shows at a time; another waits for its answer. An operation in a Repository that another open tab shows is not asked about, as it stays in sight there.
- **Question on closing the window** (built, same dialog, `ui/src/main.ts`): closing the window closes each tab in turn, asking as above, and stops at the first that stays. Once every tab has closed, if the window's own Operation strip shows operations that cannot be cancelled, one last question asks before gikli closes, except about those that closing the tabs already asked about: the title is "Close gikli?", the text says the operations go on inside WSL after gikli closes and nothing will show when they end, the list names them as the strip does (by their Repository's whole path), and the actions are Keep Window, with the focus, and Close gikli, both default buttons. Keep Window leaves the window open on the welcome screen. Left open, the question follows the operations and closes gikli once none runs. Escape does what Keep Window does.
- **Prompt** (built, `promptDialog` in `ui/src/main.ts`): what git or ssh asks opens as a modal dialog of its own over whatever shows, over the dialog whose action asked it too: its title says what is asked and names the Project it comes from, whatever tab is in view (workspace needs a password; Unknown host key in workspace), or for a clone the folder it goes into (`prompt-source.ts` picks it: the tab in view when it shows the Repository that asked, else the first open tab that does, else the Repository's own folder), the text is git's question, then the answer field, the hint that gikli does not keep it, and Cancel with the filled OK; a host key offers Do Not Connect, with the focus, and Trust This Key. Escape does what Cancel does, or Do Not Connect. It closes once git has its answer.

### Diff and merge (CodeMirror 6)
**The diff** (built, `ui/src/diff-view.ts`) opens over Changes in its place, as a view: a view header on the ground, then one card with the two sides, which takes the room left.
- **Header:** first the back button, as a view of gikli has it (View header); then the file's path as the title, on one line (a title of a path, View header), its folder in `ink-muted` at `weight-medium` and its name in the View title style, then where a moved file came from, "(from …)", as the folder is. Beside it, while git left conflict markers in the file, the **conflict tag**: a 20 px pill, `error-bg` with "Conflict" in Small `error-ink` at `weight-strong`, its tooltip saying the outlined blocks are the conflicts; it is a stop of the Tab key, though no control, so the keyboard reads that tooltip too; if it goes while it has the focus, as the conflicts are resolved, the focus moves to the local side. Then the actions as icon buttons in three capsules (View header): Previous Difference (chevron-up), Next Difference (chevron-down) and Expand Unchanged Lines (chevrons-up-down); Previous File (chevron-left) and Next File (chevron-right); and Save (save) alone, an icon filled with the accent (The One Filled Pill Rule) in a capsule as tall as the others. The differences and the files each name their key in their tooltip and in `aria-keyshortcuts` (Shift+F7, F7, Ctrl+Alt+Left, Ctrl+Alt+Right, Ctrl+S; Cmd on a Mac). Expand Unchanged Lines, with no shortcut, brings back every folded region on both sides and puts the focus in the local side, its cursor unmoved; it is disabled while no region of the file shown is folded. Save is shown while the local side can be edited and disabled until it holds edits; while the file is read-only its capsule keeps its place, empty, so Next File is where it was whatever the path.
- **Card:** a message strip at its top while the diff has something to say (no differences, the last or the first difference, a binary file, a submodule), in `ink-muted` with 8 × 16 px padding over a `rule` hairline; an error shows there as a message in place, 8 px from the edges and with no hairline under it, with Discard My Edits… inside it when the edits could not be saved. Then the sides bar: what each side holds (HEAD or the index; Local, or why it is read-only), Small at `weight-medium` in `ink-muted`, 28 px, a `rule` hairline between the two halves and under them. While the local side holds edits not saved, its label says so and turns `warning-ink` with an 8 px dot before it, as a Project tab marks its Project. Then the two editors, side by side and scrolling as one, a `rule` hairline between them, each named by the label over it; while one has the focus, the 2 px accent ring goes inset around the room they scroll in.
- **Editors:** the CodeMirror theme `diffTheme` (`ui/src/diff-theme.ts`) takes every value from a token, so the editors follow the system's theme with the window, and `npm run test:design` checks it as it checks `styles.css`. Mono 12/18 px on `panel` in `ink`, line numbers in `ink-faint` in a gutter with a `rule` hairline, the selection in `selection`. Changed lines take `diff-removed` (left) / `diff-added` (right), changed words `diff-removed-word` / `diff-added-word`, and a 3 px mark in the gutter beside each in `status-deleted` / `status-added`. Unchanged lines folded away show as a `field` row with Lucide's chevrons-up-down and "N unchanged lines" in Small `ink-muted` (`field-hover` and `ink` on hover); a click brings them back on both sides. In the diff, not in the previews, the row's tooltip names the key that does too (see Keyboard). The aligned gaps across from lines the other side lacks stay empty.
- **Keyboard:** the diff opens with the focus in the local side, at the first difference, where F7 and Shift+F7 also put it. Tab and Shift+Tab move the focus, as in any field, and never change the document: they follow the page, through the header, the HEAD side and the local side, both editors being stops, then the notices and the foot. While the local side can be edited, Ctrl+] indents its selected lines and Ctrl+[ outdents them (⌘] and ⌘[ on a Mac). The keys where a US keyboard has ] and [ do the same when they type no bracket, as a layout that types the brackets with AltGr cannot type Ctrl+]; Alt is never part of the shortcut, since AltGr+] arrives as Ctrl+Alt+] and has to type the bracket; for the same reason CodeMirror's Ctrl+Alt+\, which would reindent, is left out, so that AltGr types `\`. Ctrl+= or Ctrl+NumPad+ (⌘= on a Mac) brings back, on both sides, the folded region right above the cursor's line, the one right below it, or both, in either editor, read-only or not, and the one that holds the cursor where Ctrl+Home or Ctrl+End left it inside; elsewhere it does nothing. The folded rows are no Tab stops, as a long file would put many between the editor and the rest of the page. The key is what types =, and also the key where a US keyboard has = when that types none, save a bracket, which indents; Alt is no part of it. After the key or Expand Unchanged Lines, the cursor's line stays where it was on screen, whatever expands above it, and where the file is too short to be scrolled that far the editors get room past its end; a click on a row moves nothing back. Both editors carry the key in `aria-keyshortcuts`. The local side names its shortcuts there and in its tooltip, which shows under its label, on hover and when Tab brings the focus: the indent one while it can be edited, and the unchanged lines' always; the HEAD side has no tooltip. Esc goes back from inside the editors too.
- **Conflict blocks:** in a file in conflict, each block git wrote, from its `<<<<<<<` line to its `>>>>>>>` line (the core finds them: `TextDiff.conflicts`), is outlined on the local side with a 2 px `status-conflicted` line and 4 px corners, and its first and last lines, the markers, are written in `status-conflicted` at `weight-strong`. No line of a block folds away, the half that matches HEAD included. The outline follows the user's edits, and is set again from the file each time it is saved, so it goes once the markers are gone. The conflict tag in the header says it in words.
- **Previews** (a file history, the Stashes, Push) use the same editors, read-only: in a file history and Push in their own outlined boxes; in the Stashes edge to edge in the card of the diff, with the name of each side over it, which also names its editor.

### Iconography
Lucide only, inline SVG of the icons actually used (`ui/src/icons.ts`: archive, arrow-down-to-line, arrow-left, arrow-right, arrow-up-from-line, case-sensitive, check, chevrons, chevrons-down-up, chevrons-up-down, circle, circle-check, circle-dashed, circle-slash, cloud, cloud-download, copy, corner-down-left, ellipsis, file-diff, file-plus, folder, folder-git-2, folder-open, folder-plus, funnel, git-graph, git-merge, hard-drive-download, history, info, layers, list, list-plus, loader-circle, locate, message-square, minus, panel-left, panel-right, pencil, plus, refresh-cw, regex, save, scroll-text, search, settings, sliders-horizontal, trash-2, triangle-alert, x), 16 px, stroke 2, `currentColor`, round caps and joins, hidden from assistive technology. The ISC notice ships in `ui/public/licenses/Lucide-LICENSE.txt`. Add an icon by copying its paths into `icons.ts`. One sign is drawn for gikli and kept apart from Lucide's there: `dot`, a filled circle of radius 5.5 on the same grid, for a modified file. The signs of the files are 14 px (`--size-icon-small`), and plus, minus and arrow-right have a stroke of 2.5 there (File row).

### Motion
Quiet and short. Colour changes on buttons, checkboxes and segmented options: `--duration-hover` (120 ms) `--ease-out`. Context menus, the lists of selects, the Branch selector, tooltips and modal dialogs enter with opacity and a `--rise` (4 px) over `--duration-enter` (160 ms) with `--ease-enter` (`cubic-bezier(0.2, 0, 0, 1)`); menus, lists and tooltips leave at once. A notice, and the list the count opens, enter with opacity and the same rise; news on its way to the count fades down by 8 px over `--duration-enter` with `--ease-out`. A side pane (Layout) enters over `--duration-enter` with `--ease-enter` and leaves over `--duration-hover` with `--ease-out`: beside, it slides past its edge of the view and fades, the edge of the card beside it going along; floating, it fades and slides `--space-6` (16 px) from its own edge. Only the user's action moves one: a change of the width of the window, opening the view or changing tab draws it in place at once; pressed again before it ends, it goes to the state last asked for. Nothing moves between views. Under `prefers-reduced-motion: reduce` overlays appear without motion, transitions stop and the progress band holds still. The band runs once every `--duration-progress` (1.2 s). The progress of a long operation fades in over `--duration-enter` and leaves at once (see Operation strip). The sign of a read enters with opacity and the same rise, over `--duration-enter`, and leaves at once (Reading a list). A spinner turns once every `--duration-spinner` (800 ms); under reduced motion it pulses instead, its opacity dipping once every two of them.

## Do's and Don'ts

### Do:
- **Do** take every colour, radius, spacing, shadow, type style and size from `ui/src/tokens.css`: light on `:root`, dark under `@media (prefers-color-scheme: dark)`. `ui/src/styles.css` is the one stylesheet for components and holds no literal values.
- **Do** run `npm run test:design` (`ui/design-tokens.test.js`, part of `npm test`): it fails when a colour token lacks its dark value, when `styles.css` holds a literal colour, radius, spacing or shadow or defines a custom property, when the diff's CodeMirror theme (`ui/src/diff-theme.ts`) holds a literal colour, length or shadow, or when a text pair falls under WCAG AA (4.5:1; 3:1 for the focus ring, the checkbox border and the markers of the Project tabs) in either theme. Add each new text-on-background pair to it.
- **Do** define each new token in both themes at once, and add it to this file in the same change.
- **Do** keep lane colours for branches and refs only (The Lane Rule).
- **Do** give every control a visible 2 px accent focus ring (inset in lists) and keep every action reachable by keyboard.
- **Do** say a tooltip with the `title` attribute; the tooltip module styles it.
- **Do** keep the main Navigation bar group centred vertically and the foot group at the foot.

### Don't:
- **Don't** add a theme setting; the system decides.
- **Don't** change the accent (`#2f6f5e` light, `#5fb89f` dark).
- **Don't** use icons outside Lucide, except the `dot` of a modified file, icon fonts, or the whole Lucide set.
- **Don't** put a card inside a card; outline the section instead.
- **Don't** lift on hover, add decorative gradients (the indeterminate progress band is a solid accent fill), or add a third shadow.
- **Don't** let colour alone carry status (The Word-Beside-Colour Rule).
- **Don't** copy GitButler's code or assets; it is visual inspiration only (FSL).
