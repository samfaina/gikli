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
opacity:
  disabled: "0.4"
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
  button-icon-toggle:
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.pill}"
    size: "28px"
  button-icon-toggle-pressed:
    backgroundColor: "{colors.accent-wash}"
    textColor: "{colors.accent}"
    rounded: "{rounded.pill}"
    size: "28px"
  capsule:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.pill}"
    padding: "4px"
    height: "36px"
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
  view-header:
    padding: "4px 8px 4px 24px"
    height: "44px"
  view-header-title:
    textColor: "{colors.ink}"
    typography: "{typography.view-title}"
    width: "240px"
  log-filter-mark:
    backgroundColor: "{colors.accent-wash}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 0 0 8px"
    height: "28px"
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
  list-row-stash:
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    height: "44px"
  file-sign:
    textColor: "{colors.status-modified}"
    size: "16px"
  group-header:
    textColor: "{colors.ink-muted}"
    typography: "{typography.label}"
  group-header-band:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 6px"
    height: "28px"
  branch-selector:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.dialog}"
    padding: "12px 12px 8px"
    width: "440px"
    height: "560px"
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
  operation-progress:
    backgroundColor: "{colors.field-press}"
    textColor: "{colors.accent}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    height: "32px"
    width: "640px"
  operation-progress-bar:
    backgroundColor: "{colors.field-press}"
    textColor: "{colors.accent}"
    rounded: "{rounded.pill}"
    height: "4px"
    width: "96px"
  operation-list:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    width: "640px"
  operation-list-bar:
    backgroundColor: "{colors.field}"
    textColor: "{colors.accent}"
    rounded: "{rounded.pill}"
    height: "4px"
    width: "160px"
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
  repository-action:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "24px"
  repository-action-hover:
    backgroundColor: "{colors.field-hover}"
  repository-action-active:
    backgroundColor: "{colors.field-press}"
  repository-icon-action:
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.pill}"
    size: "24px"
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
  commit-panel-narrow:
    width: "320px"
  side-pane-floating:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.xl}"
  button-field-action:
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.pill}"
    size: "24px"
  button-field-action-hover:
    backgroundColor: "{colors.field-hover}"
  button-field-action-active:
    backgroundColor: "{colors.field-press}"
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

<!-- impeccable:design-map -->
Name: gikli
Colors: ground #e9ebee, panel #ffffff, panel-hover #f4f5f7, field #eef0f2, field-hover #e4e7ea, field-press #d9dde1, rule #e3e6e9, row-rule #f2f3f5, ink #1d2328, ink-muted #58616a, ink-faint #5f6770, accent #2f6f5e, accent-hover #285f51 (+87 more in the frontmatter)
Fonts: Inter (view-title, title, body, body-strong, small, label, bullet); ui-monospace (mono)
Spacing: 1 2px, 2 4px, 3 6px, 4 8px, 5 12px, 6 16px, 7 20px, 8 24px, 9 32px, indent 16px
Radius: xs 4px, sm 6px, md 8px, lg 10px, xl 12px, dialog 14px, pill 999px
North Star: "Line Map"
Rules:
- The Lane Rule. A lane colour means a branch or a ref. Any other line, as that of the files of a stash, is neutral (`ink-muted`).
- The One Filled Pill Rule. In any card, at most one control is filled with the accent: the action the place exists for.
- The Red Means Loss Rule. Red marks only an action that loses the user's work or something on a remote; outside the view headers each role takes one button variant (the table in Buttons), and an action in a message, a notice or the capsule of an Operation in progress is a default button.
- The Word-Beside-Colour Rule. File status, notifications and conflicts always say what they are in text, a letter or a sign with a shape of its own, whose word is in its tooltip and for a screen reader.
- File rows. Every list of files with a status draws them with `ui/src/file-row.ts`: the sign of the status right before the path, the name in `ink`, its folders in `ink-muted`, then the details in Small `ink-faint`. On one line the details are cut first, then the folders from their start, and the name last; in a dialog the path wraps whole.
- One line. The window is at least 800 × 520 px and opens at 1200 × 760 the first time. The filters of the Log take one line: Recent searches, Regex and Match case are icon buttons at the end of the search field, and both fields shrink. The title of the diff and of a file history takes one line too: what follows the path is cut first, then the folders from their start, and the name last, the whole in the tooltip.
- Changes and file history. The commit panel is beside the changes (320 px wide in a window of 960 px or less). The selected revision of a file history is under its revisions, its files beside its diff, and beside the revisions from 1280 px; at 1100 px or less the controls of its header lose their visible labels.
- Side panes. The Branches pane and the commit details of the Log, and the Stashes pane, can be put away, each with a toggle in the view header (panel-left, panel-right). A pane of the Log is beside the graph while that leaves it 540 px (the details first), and else floats over it under the filters, with `--shadow-overlay`; the Stashes pane is always beside the diff. Only the user's action moves one.
- The Four Sizes Rule. Interface text uses 18, 15, 13 and 12 px (11 px only for uppercase labels, 11.5 px only in bullets).
- The Tabular Rule. Text uses Inter's proportional figures.
- The Path Rule. A path the UI shows as a value breaks across lines only after a `\` or a `/`, with the separator staying at the end of the line, so that each line ends on a whole folder name (a drive such as `C:\`, a scheme such as `https://` and the `\\` of a network path st... In a tooltip, a name longer than the line also breaks at its hyphens.
- Refs of a commit. A row of the Log draws one line bullet, the count of the others ("+3", a pill with no lane) and the subject, at any width, and HEAD's commit its first tag too while the subject keeps its room; a remote branch shows as a cloud in the bullet of the local branch that follows it. The count is never cut and no bullet is sliced. The commit details list every ref, with whole names, in Refs. The count and a bullet of a row have a card as their tooltip: the refs left out as bullets, grouped by kind, or the bullet with its whole name and what it is.
- The Density Rule. Lists are 28 px per row with no extra padding; the row of a stash, with its two lines, is 44 px.
- List rows. Every list shows its selected row as one plate with 6 px corners, drawn behind the row's content and beside the map, never over a lane or a station; in Changes, with no map beside it, from side to side of the list. The lead (the row whose details show and where the arrows start; in the Stashes, the file whose diff shows) is a plate of `ink` with its text in `panel`; the other selected rows, and the open stash, are `selection` blocks with a 1 px `ink-faint` outline; the hover is `row-hover` in the same shape; the keyboard's focus is one 2 px accent ring, on one row. A list that keeps the focus while the arrow keys move its selection (the Log, a file history, Push) names that row with `aria-activedescendant`.
- Stations of the Log graph. A commit is a 14 px ring of `--line-graph` filled with `panel`, filled whole where HEAD is. A merge is a smaller stop, an 8 px dot, or where HEAD is a 16 px ring around a 6 px dot. A collapsed merge that hides commits is a 16 px square with a plus, filled in its lane where HEAD is, and a button: 24 × 24 px, with a `field-press` ground behind it on hover (a line in forced colors). One that hides none looks as any other merge. A merge says what it is, or what a click does, in a tooltip. To assistive technology the graph is hidden and the text of a row says it: "Merge commit", "Merge commit, its commits hidden", "where HEAD is", "history cut here".
- Empty states. A list or a card with nothing to show says why it is empty, in a fact and, where it helps, a hint under it with the cause or what to do, in one of two sizes: full, in the middle of a card, and compact, at the start of a pane, a dialog's message or the Branch selector. A new list uses that component (`ui/src/empty-state.ts`), never a line of its own; it has no icon of its kind, no colour and no button.
- The Room That Is There Rule. Anything that shows for a while takes room that is already there, a place kept for it or an overlay, never a row added to the layout; it shows after 400 ms and stays at least 600 ms, but for a notice and an Operation in progress, which show at once. The capsule of an Operation in progress takes the room the title leaves in the view header, and a line of its own only where it does not fit. Why the action of a dialog failed is an exception, as it stays until the user acts: the card grows once for it.
- Reading a list. A slow read of a list of commits shows as a band and a sign over the rows it waits for, which turn grey when they answer an older question. The band is `--size-progress` high over the top edge of the list, the sign a pill on `--read-sign` at its foot, and neither takes room; with no rows the words go in the middle of the card, under the band. The Log and the file history.
- Group headers. A group of branches, in the Branch selector and the Branches pane, has as title a band one row high, filled with `ground`, its name in `ink` and how many it lists at its right, which stays at the top while the group scrolls. A group of Changes has a band too, and it stays the same way, but it is 32 px high with 8 px corners, filled with `field`, or `accent-wash` for the Active changelist, and holds a box, the icon of its kind, its name in Body strong, Active, how many files the commit takes, the description, the actions and, under the name, the comment; its rows have no line and no lane colour, and the path of the Repository is at the foot of the card. No other group header has a band.
- The Branch selector. A popover over the views, from the branch in the Status area up: 440 px wide and up to 560 px high, a size that never hangs on what it lists. The focus stays in its search while the arrow keys move a row in focus. It closes on Escape, a click outside, a change of view and a pick.
- The Branches pane. A search on a line under its header finds branches by name, with the toggle Group by directory at its right; the row Enter picks has its sign. While a branch is picked, a mark beside the title of the Log names it and shows every branch again; with little room it shortens, the folders first, before the header wraps.
- The Repository selector. In the Project tab in view, between the name of the Project and the close button, after a hairline; no view header holds it. As wide as the name it shows, up to 200 px, the name of the Project beside it up to 180 px; with no room, both are cut and neither is gone. In its list, the action a row exists for (Add, Remove) is a default button 24 px high, and the one beside it (Ignore, Stop ignoring, and the x that takes a Repository out of the Project) a 24 px icon button at the right; the list stays open through them, so each choice is taken back where it was made. Up and Down go from row to row in the same column, and Left and Right along the buttons of a row; in every other menu Up and Down go through all of its buttons.
- Banners. The banner of an Operation in progress is a capsule in the view header, between the title (and the mark of a filter) and the view's actions: a state, with no dismiss. It holds a bullet with the operation and its step (`warning-ink` while files are in conflict, the accent once none is), the route of its commits, what goes where, the files in conflict and its actions, which never give way; the rest does, by what fits.
- Messages in place. What a view, a dialog or the window says where it happened (a failure, a warning, how a test went) is one element, `messageInPlace` in `ui/src/message-in-place.ts`: `panel` and `ink` whatever its tone, outlined in `rule` inside a card and a card with `--shadow-card` on the ground of the window. Its tone is in its icon (`info` in the accent, `triangle-alert` in `warning-ink`, `circle-x` in `status-conflicted`), and in a word before the text for a screen reader; what git wrote goes in Mono on `field`, and its actions in a row under the text. In the Log, why an action failed stays until the user's next action there, and why a read failed until one ends well; with both, they stack, the action's first.
- Notices. A notification, or why an action with no place of its own failed, is a card on `panel` over the bottom left of the view in view, up to 456 px wide, which moves nothing; its tone is in its icon alone. News folds after 6 s in sight into a count in the foot, which opens their list, and does not count while the Branch selector covers it; warnings and errors stay. A list under a notice can scroll its last row clear of it.
- Tooltips. One family, on `tooltip-card` with an edge: one line has 6 px corners, several 10 px. Its parts are told from the `title` and from what the element carries: a shortcut is a chip, a toggle that is on says "on", a path or a branch has its folders in `ink-muted` and its name strong (never in what the user wrote), and a path that is the subject shows its name first. A long text shows its first lines and how many are left out; one that would repeat what its element shows whole stays away. It goes under or over its element, beside the whole menu or under the whole group, inside the window. The next one comes at once while one shows or just went.
- Forced colors. A button has an edge in `ButtonText`, a primary one a fill in `Highlight`, and a ghost or icon one its edge only on hover and press. The sign of a read has an edge, and its band is `Highlight` on `Canvas`. A selected row and the active item of a menu are filled with `Highlight`, their content in `HighlightText`; the lead has a line inside its plate. A ticked or indeterminate checkbox is filled with `Highlight`, its check or dash in `HighlightText`; a disabled one, in any state, has no fill and shows its edge and mark in `GrayText`. The hovered button of a collapsed merge has a line around it. The bands of the branch groups and of the groups of Changes, the searches of the Branch selector and the Branches pane, its Group by directory, the mark of the branch picked, a tooltip, the chip of a shortcut in it and the row the arrow keys are on have an edge, and the chevrons of the directories show.
- (+2 more)
Elevation:
- Card: --shadow-card
- Overlay: --shadow-overlay
- Scrim: --scrim
- (+3 more)
Don't:
- Don't add a theme setting; the system decides.
- Don't change the accent (`#2f6f5e` light, `#5fb89f` dark).
- Don't use icons outside Lucide, except the `dot` of a modified file, icon fonts, or the whole Lucide set.
- Don't put a card inside a card; outline the section instead.
- Don't lift on hover, add decorative gradients (the indeterminate progress band is a solid accent fill), or add a third shadow.
- Don't let colour alone carry status (The Word-Beside-Colour Rule).
- Don't copy GitButler's code or assets; it is visual inspiration only (FSL).
Map: ui/src/tokens.css
Map: ui/src/styles.css
Map: ui/src/fonts/InterVariable.woff2
Map: ui/public/licenses/Inter-OFL.txt
Map: ui/src/dom.ts
Map: ui/src/path-wrap.ts
Map: docs/design/refs/nav-rail-ref.png
Map: docs/design/after
Full: .impeccable/design-full.md (read a section when you need its detail)
