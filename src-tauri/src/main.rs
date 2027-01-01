//! The gikli desktop app.
//!
//! This shell only connects the UI to the core's application interface: each Tauri command
//! forwards to one [`Gikli`] command, and every core event is re-emitted to the UI as
//! `gikli://event`. Behavior lives in the core.

// No console window next to the app on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod foreground;
mod instance;
mod start_report;

use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use gikli_core::{
    Branches, CapabilityState, ChangeGroup, ChangeGrouping, ChangeSet, CheckoutTarget,
    CloneUrlForms, CommitChanges, CommitDetails, CommitWarning, ConflictSide, ConflictedFile,
    CurrentBranch, Desktop, Failure, FailureAction, FileDiff, FileHistory, Gikli, GitCheck,
    HostEnvironment, LocalBranch, LocalCommits, LogCursor, LogFilter, LogPage, Monitor, MoveTarget,
    NewBranchBase, Notification, NotificationAction, NotificationOutcome, OperationAction,
    OperationInProgress, OperationLogEntry, OverLocalChanges, PreparedRevert, Project, ProjectTab,
    Prompt, PullOptions, PullPlan, PullSource, PushAfterCommit, PushPlan, PushTags, PushTarget,
    RefLabel, Repository, RevisionFileDiff, RollbackPlan, RunningOperation, Settings, SidePane,
    StagingSide, StartupTabs, StashDiffBase, StashFileDiff, StashOptions, Stashes, TextSearch,
    UnstashOptions, UnstashPlan, Unstashed, UpdateMethod, WindowBounds, WindowState, WorkArea,
    answer_askpass_request,
};
use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindowBuilder,
    Window, WindowEvent,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use instance::{ClaimError, Launch};

/// The folder the window opens as a Project at startup, instead of the tabs open when gikli last
/// closed: the one given on the command line (`gikli <folder>`), or else the one in
/// `GIKLI_PROJECT_FOLDER`. The variable exists for launchers that cannot pass arguments, such as
/// WebDriver with WebView2 on Windows.
struct StartupFolder(Option<PathBuf>);

impl StartupFolder {
    fn from_process() -> Self {
        let folder = std::env::args_os()
            .nth(1)
            .or_else(|| std::env::var_os("GIKLI_PROJECT_FOLDER"))
            .filter(|folder| !folder.is_empty())
            .map(PathBuf::from)
            .map(|folder| std::path::absolute(&folder).unwrap_or(folder));
        Self(folder)
    }
}

/// The folder gikli keeps its settings and its Projects in: the one `GIKLI_CONFIG_FOLDER` holds
/// (`gikli_config_folder`), or else the app's config folder. The variable lets the smoke test keep
/// gikli away from the developer's own settings and Projects. One gikli runs on each.
fn config_folder(
    gikli_config_folder: Option<OsString>,
    app_config_dir: impl FnOnce() -> Option<PathBuf>,
) -> Option<PathBuf> {
    match gikli_config_folder.filter(|folder| !folder.is_empty()) {
        Some(folder) => {
            let folder = PathBuf::from(folder);
            Some(std::path::absolute(&folder).unwrap_or(folder))
        }
        None => app_config_dir(),
    }
}

/// How long a later launch waits for the gikli running on its config folder to take its folder.
const HANDOVER_WAIT: Duration = Duration::from_secs(10);

/// What later launches on the same config folder handed over.
#[derive(Default)]
struct HandedOver {
    /// The folders the window has not asked for yet.
    folders: Mutex<Vec<PathBuf>>,
    /// Whether the window is closing, when a handover would open a tab that closing passed by.
    window_closing: AtomicBool,
}

/// Takes what a later launch on the same config folder handed over: its folder, if it was given
/// one, waits for the window to open it, and the window comes to the front, or stays as it is when
/// gikli may not take the foreground. Returns false, taking nothing, while the window closes or once it
/// has gone: the launch tries again, and starts as the first gikli once this one has ended.
fn take_handover(app: &AppHandle, folder: Option<PathBuf>) -> bool {
    let handed_over = app.state::<HandedOver>();
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return false;
    };
    if handed_over.window_closing.load(Ordering::SeqCst) {
        return false;
    }
    if let Some(folder) = folder {
        handed_over
            .folders
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(folder);
        // The window also asks for the folders once it has opened its startup tabs, so one handed
        // over before it listened still opens.
        let _ = app.emit("gikli://handed-over", ());
    }
    if foreground::may_be_taken() {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    true
}

#[tauri::command(async)]
fn check_git(gikli: State<'_, Gikli>) -> GitCheck {
    gikli.check_git()
}

#[tauri::command(async)]
fn test_git(gikli: State<'_, Gikli>, executable: PathBuf) -> GitCheck {
    gikli.test_git(&executable)
}

#[tauri::command(async)]
fn set_git_path(gikli: State<'_, Gikli>, path: Option<PathBuf>) -> Result<GitCheck, Failure> {
    gikli.set_git_path(path)
}

#[tauri::command]
fn settings(gikli: State<'_, Gikli>) -> Settings {
    gikli.settings()
}

#[tauri::command]
fn set_show_ignored_files(gikli: State<'_, Gikli>, show: bool) -> Result<Settings, Failure> {
    gikli.set_show_ignored_files(show)
}

#[tauri::command]
fn set_change_grouping(
    gikli: State<'_, Gikli>,
    grouping: ChangeGrouping,
) -> Result<Settings, Failure> {
    gikli.set_change_grouping(grouping)
}

#[tauri::command]
fn set_commit_changes_grouping(
    gikli: State<'_, Gikli>,
    grouping: ChangeGrouping,
) -> Result<Settings, Failure> {
    gikli.set_commit_changes_grouping(grouping)
}

#[tauri::command]
fn set_file_history_row_limit(gikli: State<'_, Gikli>, limit: usize) -> Result<Settings, Failure> {
    gikli.set_file_history_row_limit(limit)
}

#[tauri::command]
fn set_show_long_edges(gikli: State<'_, Gikli>, show: bool) -> Result<Settings, Failure> {
    gikli.set_show_long_edges(show)
}

#[tauri::command]
fn set_side_pane_shown(
    gikli: State<'_, Gikli>,
    pane: SidePane,
    shown: bool,
) -> Result<Settings, Failure> {
    gikli.set_side_pane_shown(pane, shown)
}

#[tauri::command]
fn set_group_branches_by_directory(
    gikli: State<'_, Gikli>,
    group: bool,
) -> Result<Settings, Failure> {
    gikli.set_group_branches_by_directory(group)
}

#[tauri::command]
fn set_show_recent_branches(gikli: State<'_, Gikli>, show: bool) -> Result<Settings, Failure> {
    gikli.set_show_recent_branches(show)
}

#[tauri::command]
fn set_show_tags_in_branch_selector(
    gikli: State<'_, Gikli>,
    show: bool,
) -> Result<Settings, Failure> {
    gikli.set_show_tags_in_branch_selector(show)
}

#[tauri::command]
fn set_operation_log_soft_wrap(
    gikli: State<'_, Gikli>,
    soft_wrap: bool,
) -> Result<Settings, Failure> {
    gikli.set_operation_log_soft_wrap(soft_wrap)
}

#[tauri::command]
fn set_use_credential_helper(
    gikli: State<'_, Gikli>,
    use_helper: bool,
) -> Result<Settings, Failure> {
    gikli.set_use_credential_helper(use_helper)
}

#[tauri::command]
fn set_clone_submodules_recursively(
    gikli: State<'_, Gikli>,
    recursively: bool,
) -> Result<Settings, Failure> {
    gikli.set_clone_submodules_recursively(recursively)
}

#[tauri::command]
fn set_diff_local_side_editable(
    gikli: State<'_, Gikli>,
    editable: bool,
) -> Result<Settings, Failure> {
    gikli.set_diff_local_side_editable(editable)
}

#[tauri::command]
fn set_warn_on_unusual_commit_state(
    gikli: State<'_, Gikli>,
    warn: bool,
) -> Result<Settings, Failure> {
    gikli.set_warn_on_unusual_commit_state(warn)
}

#[tauri::command]
fn set_clear_commit_message_after_commit(
    gikli: State<'_, Gikli>,
    clear: bool,
) -> Result<Settings, Failure> {
    gikli.set_clear_commit_message_after_commit(clear)
}

#[tauri::command]
fn set_show_push_dialog_for_commit_and_push(
    gikli: State<'_, Gikli>,
    show: bool,
) -> Result<Settings, Failure> {
    gikli.set_show_push_dialog_for_commit_and_push(show)
}

#[tauri::command]
fn set_show_push_dialog_only_for_protected_branches(
    gikli: State<'_, Gikli>,
    only_protected: bool,
) -> Result<Settings, Failure> {
    gikli.set_show_push_dialog_only_for_protected_branches(only_protected)
}

#[tauri::command]
fn set_add_cherry_picked_from_for_protected_branches(
    gikli: State<'_, Gikli>,
    add: bool,
) -> Result<Settings, Failure> {
    gikli.set_add_cherry_picked_from_for_protected_branches(add)
}

#[tauri::command]
fn set_auto_update_if_push_rejected(
    gikli: State<'_, Gikli>,
    auto_update: bool,
) -> Result<Settings, Failure> {
    gikli.set_auto_update_if_push_rejected(auto_update)
}

#[tauri::command]
fn set_staging_mode(gikli: State<'_, Gikli>, enabled: bool) -> Result<Settings, Failure> {
    gikli.set_staging_mode(enabled)
}

#[tauri::command]
fn set_go_to_next_file_after_last_change(
    gikli: State<'_, Gikli>,
    go_to_next_file: bool,
) -> Result<Settings, Failure> {
    gikli.set_go_to_next_file_after_last_change(go_to_next_file)
}

#[tauri::command]
fn pending_prompts(gikli: State<'_, Gikli>) -> Vec<Prompt> {
    gikli.pending_prompts()
}

#[tauri::command]
fn answer_prompt(gikli: State<'_, Gikli>, id: u64, answer: String) -> Result<(), Failure> {
    gikli.answer_prompt(id, &answer)
}

#[tauri::command]
fn cancel_prompt(gikli: State<'_, Gikli>, id: u64) -> Result<(), Failure> {
    gikli.cancel_prompt(id)
}

#[tauri::command]
fn operation_log(gikli: State<'_, Gikli>) -> Vec<OperationLogEntry> {
    gikli.operation_log()
}

#[tauri::command]
fn clear_operation_log(gikli: State<'_, Gikli>) {
    gikli.clear_operation_log();
}

#[tauri::command]
fn notifications(gikli: State<'_, Gikli>) -> Vec<Notification> {
    gikli.notifications()
}

#[tauri::command(async)]
fn act_on_notification(
    gikli: State<'_, Gikli>,
    id: u64,
    action: NotificationAction,
) -> Result<NotificationOutcome, Failure> {
    gikli.act_on_notification(id, &action)
}

#[tauri::command(async)]
fn take_failure_action(gikli: State<'_, Gikli>, action: FailureAction) -> Result<(), Failure> {
    gikli.take_failure_action(&action)
}

#[tauri::command]
fn dismiss_notification(gikli: State<'_, Gikli>, id: u64) {
    gikli.dismiss_notification(id);
}

#[tauri::command(async)]
fn capabilities(
    gikli: State<'_, Gikli>,
    repository: Repository,
) -> Result<Vec<CapabilityState>, Failure> {
    gikli.capabilities(&repository)
}

#[tauri::command(async)]
fn open_project(gikli: State<'_, Gikli>, folder: PathBuf) -> Result<Project, Failure> {
    gikli.open_project(&folder)
}

#[tauri::command(async)]
fn add_repository(
    gikli: State<'_, Gikli>,
    folder: PathBuf,
    repository: Repository,
) -> Result<Project, Failure> {
    gikli.add_repository(&folder, &repository)
}

#[tauri::command(async)]
fn ignore_repository(
    gikli: State<'_, Gikli>,
    folder: PathBuf,
    repository: Repository,
) -> Result<Project, Failure> {
    gikli.ignore_repository(&folder, &repository)
}

#[tauri::command(async)]
fn stop_ignoring_repository(
    gikli: State<'_, Gikli>,
    folder: PathBuf,
    repository: Repository,
) -> Result<Project, Failure> {
    gikli.stop_ignoring_repository(&folder, &repository)
}

#[tauri::command(async)]
fn remove_repository(
    gikli: State<'_, Gikli>,
    folder: PathBuf,
    repository: Repository,
) -> Result<Project, Failure> {
    gikli.remove_repository(&folder, &repository)
}

#[tauri::command]
fn running_operations(gikli: State<'_, Gikli>) -> Vec<RunningOperation> {
    gikli.running_operations()
}

#[tauri::command]
fn cancel_operation(gikli: State<'_, Gikli>, id: u64) {
    gikli.cancel_operation(id);
}

#[tauri::command]
fn clone_url_forms(gikli: State<'_, Gikli>, url: String) -> Option<CloneUrlForms> {
    gikli.clone_url_forms(&url)
}

/// The folder a clone into `folder` goes into, as its long operation names it; `folder` itself
/// when it has no such form.
#[tauri::command]
fn clone_destination(folder: PathBuf) -> PathBuf {
    gikli_core::clone_destination(&folder).unwrap_or(folder)
}

#[tauri::command(async)]
fn clone_repository(
    gikli: State<'_, Gikli>,
    url: String,
    folder: PathBuf,
) -> Result<Project, Failure> {
    gikli.clone_repository(&url, &folder)
}

#[tauri::command(async)]
fn create_repository(gikli: State<'_, Gikli>, folder: PathBuf) -> Result<Repository, Failure> {
    gikli.create_repository(&folder)
}

/// The Project tab that shows the Project at `folder`: the one that already shows it, for the UI
/// to bring forward, or a new one for the UI to create, before the tab `before` if given, or else
/// after the others.
#[tauri::command]
fn tab_for_project(gikli: State<'_, Gikli>, folder: PathBuf, before: Option<u64>) -> ProjectTab {
    match before {
        Some(before) => gikli.tab_for_project_before(&folder, before),
        None => gikli.tab_for_project(&folder),
    }
}

/// Takes the Project tab `tab`, which the UI brought into view, as the one in front.
#[tauri::command]
fn tab_in_front(gikli: State<'_, Gikli>, tab: u64) {
    gikli.tab_in_front(tab);
}

/// Forgets the Project tab `tab`, which the UI closed.
#[tauri::command]
fn tab_closed(gikli: State<'_, Gikli>, tab: u64) {
    gikli.tab_closed(tab);
}

/// The window is closing, and closes each tab in turn: the next start opens the tabs open now. Until
/// it stays, it takes no handover.
#[tauri::command]
fn window_closing(gikli: State<'_, Gikli>, handed_over: State<'_, HandedOver>) {
    handed_over.window_closing.store(true, Ordering::SeqCst);
    gikli.window_closing();
}

/// The window stays open after all, as a tab stayed while it closed.
#[tauri::command]
fn window_stays(gikli: State<'_, Gikli>, handed_over: State<'_, HandedOver>) {
    gikli.window_stays();
    handed_over.window_closing.store(false, Ordering::SeqCst);
}

/// The folders of the Recent Projects, the one opened last first, without those open in a tab.
#[tauri::command]
fn recent_projects(gikli: State<'_, Gikli>) -> Vec<PathBuf> {
    gikli.recent_projects()
}

/// Takes the Project at `folder` out of the Recent Projects, until it opens again.
#[tauri::command]
fn remove_recent_project(gikli: State<'_, Gikli>, folder: PathBuf) -> Result<(), Failure> {
    gikli.remove_recent_project(&folder)
}

#[tauri::command(async)]
fn read_changes(gikli: State<'_, Gikli>, repository: Repository) -> Result<ChangeSet, Failure> {
    gikli.read_changes(&repository)
}

#[tauri::command(async)]
fn set_active_changelist(
    gikli: State<'_, Gikli>,
    repository: Repository,
    id: String,
) -> Result<ChangeSet, Failure> {
    gikli.set_active_changelist(&repository, &id)
}

#[tauri::command(async)]
fn create_changelist(
    gikli: State<'_, Gikli>,
    repository: Repository,
    name: String,
    description: Option<String>,
) -> Result<ChangeSet, Failure> {
    gikli.create_changelist(&repository, &name, description.as_deref())
}

#[tauri::command(async)]
fn rename_changelist(
    gikli: State<'_, Gikli>,
    repository: Repository,
    id: String,
    name: String,
) -> Result<ChangeSet, Failure> {
    gikli.rename_changelist(&repository, &id, &name)
}

#[tauri::command(async)]
fn delete_changelist(
    gikli: State<'_, Gikli>,
    repository: Repository,
    id: String,
    description: Option<String>,
    comment: Option<String>,
) -> Result<ChangeSet, Failure> {
    gikli.delete_changelist(&repository, &id, description.as_deref(), comment.as_deref())
}

#[tauri::command(async)]
fn set_changelist_comment(
    gikli: State<'_, Gikli>,
    repository: Repository,
    id: String,
    comment: Option<String>,
) -> Result<ChangeSet, Failure> {
    gikli.set_changelist_comment(&repository, &id, comment.as_deref())
}

#[tauri::command(async)]
fn move_changes(
    gikli: State<'_, Gikli>,
    repository: Repository,
    paths: Vec<String>,
    target: MoveTarget,
    make_active: bool,
) -> Result<ChangeSet, Failure> {
    gikli.move_changes(&repository, &paths, &target, make_active)
}

#[tauri::command(async)]
fn read_diff(
    gikli: State<'_, Gikli>,
    repository: Repository,
    path: String,
) -> Result<FileDiff, Failure> {
    gikli.read_diff(&repository, &path)
}

#[tauri::command(async)]
fn read_staging_diff(
    gikli: State<'_, Gikli>,
    repository: Repository,
    path: String,
    side: StagingSide,
) -> Result<FileDiff, Failure> {
    gikli.read_staging_diff(&repository, &path, side)
}

#[tauri::command(async)]
fn save_unstaged_file(
    gikli: State<'_, Gikli>,
    repository: Repository,
    path: String,
    text: String,
    version: String,
) -> Result<FileDiff, Failure> {
    gikli.save_unstaged_file(&repository, &path, &text, &version)
}

#[tauri::command(async)]
fn save_local_file(
    gikli: State<'_, Gikli>,
    repository: Repository,
    path: String,
    text: String,
    version: String,
) -> Result<FileDiff, Failure> {
    gikli.save_local_file(&repository, &path, &text, &version)
}

#[tauri::command(async)]
fn add_files(
    gikli: State<'_, Gikli>,
    repository: Repository,
    paths: Vec<String>,
) -> Result<(), Failure> {
    gikli.add_files(&repository, &paths)
}

#[tauri::command(async)]
fn force_add_files(
    gikli: State<'_, Gikli>,
    repository: Repository,
    paths: Vec<String>,
) -> Result<(), Failure> {
    gikli.force_add_files(&repository, &paths)
}

#[tauri::command(async)]
fn stage_all(gikli: State<'_, Gikli>, repository: Repository) -> Result<(), Failure> {
    gikli.stage_all(&repository)
}

#[tauri::command(async)]
fn stage_tracked(gikli: State<'_, Gikli>, repository: Repository) -> Result<(), Failure> {
    gikli.stage_tracked(&repository)
}

#[tauri::command(async)]
fn unstage_files(
    gikli: State<'_, Gikli>,
    repository: Repository,
    paths: Vec<String>,
) -> Result<(), Failure> {
    gikli.unstage_files(&repository, &paths)
}

#[tauri::command(async)]
fn rollback_plan(
    gikli: State<'_, Gikli>,
    repository: Repository,
    paths: Vec<String>,
) -> Result<RollbackPlan, Failure> {
    gikli.rollback_plan(&repository, &paths)
}

#[tauri::command(async)]
fn staging_rollback_plan(
    gikli: State<'_, Gikli>,
    repository: Repository,
    paths: Vec<String>,
    side: StagingSide,
) -> Result<RollbackPlan, Failure> {
    gikli.staging_rollback_plan(&repository, &paths, side)
}

#[tauri::command(async)]
fn rollback_files(
    gikli: State<'_, Gikli>,
    repository: Repository,
    plan: RollbackPlan,
    delete_added_files: bool,
) -> Result<ChangeSet, Failure> {
    gikli.rollback_files(&repository, &plan, delete_added_files)
}

#[tauri::command(async)]
fn previous_commit_messages(
    gikli: State<'_, Gikli>,
    repository: Repository,
) -> Result<Vec<String>, Failure> {
    gikli.previous_commit_messages(&repository)
}

#[tauri::command(async)]
fn prefilled_commit_message(
    gikli: State<'_, Gikli>,
    repository: Repository,
    paths: Vec<String>,
) -> Result<Option<String>, Failure> {
    gikli.prefilled_commit_message(&repository, &paths)
}

#[tauri::command(async)]
fn commit_warning(
    gikli: State<'_, Gikli>,
    repository: Repository,
) -> Result<Option<CommitWarning>, Failure> {
    gikli.commit_warning(&repository)
}

#[tauri::command(async)]
fn commit_files(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    paths: Vec<String>,
    message: String,
) -> Result<ChangeSet, Failure> {
    gikli.commit_files(&project, &repository, &paths, &message)
}

#[tauri::command(async)]
fn amend_last_commit(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    paths: Vec<String>,
    message: String,
) -> Result<ChangeSet, Failure> {
    gikli.amend_last_commit(&project, &repository, &paths, &message)
}

#[tauri::command(async)]
fn commit_staged(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    message: String,
) -> Result<ChangeSet, Failure> {
    gikli.commit_staged(&project, &repository, &message)
}

#[tauri::command(async)]
fn amend_with_staged(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    message: String,
) -> Result<ChangeSet, Failure> {
    gikli.amend_with_staged(&project, &repository, &message)
}

#[tauri::command(async)]
fn undo_commit(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    commit: String,
) -> Result<ChangeSet, Failure> {
    gikli.undo_commit(&project, &repository, &commit)
}

#[tauri::command(async)]
fn last_commit_message(
    gikli: State<'_, Gikli>,
    repository: Repository,
) -> Result<Option<String>, Failure> {
    gikli.last_commit_message(&repository)
}

#[tauri::command(async)]
fn set_commit_identity(
    gikli: State<'_, Gikli>,
    repository: Repository,
    name: Option<String>,
    email: Option<String>,
    everywhere: bool,
) -> Result<(), Failure> {
    gikli.set_commit_identity(&repository, name.as_deref(), email.as_deref(), everywhere)
}

#[tauri::command(async)]
fn read_log(
    gikli: State<'_, Gikli>,
    repository: Repository,
    filter: Option<LogFilter>,
    after: Option<LogCursor>,
    count: usize,
) -> Result<LogPage, Failure> {
    let filter = filter.unwrap_or_default();
    gikli.read_filtered_log(&repository, &filter, after.as_ref(), count)
}

#[tauri::command(async)]
fn fetch_rest_of_history(gikli: State<'_, Gikli>, repository: Repository) -> Result<(), Failure> {
    gikli.fetch_rest_of_history(&repository)
}

#[tauri::command(async)]
fn fetch_all(gikli: State<'_, Gikli>, repository: Repository) -> Result<(), Failure> {
    gikli.fetch_all(&repository)
}

#[tauri::command(async)]
fn fetch_branch(
    gikli: State<'_, Gikli>,
    repository: Repository,
    branch: RefLabel,
) -> Result<(), Failure> {
    gikli.fetch_branch(&repository, &branch)
}

#[tauri::command(async)]
fn push_plan(
    gikli: State<'_, Gikli>,
    repository: Repository,
    target: Option<PushTarget>,
) -> Result<PushPlan, Failure> {
    gikli.push_plan(&repository, target.as_ref())
}

#[tauri::command(async)]
fn push(
    gikli: State<'_, Gikli>,
    repository: Repository,
    target: PushTarget,
    tags: PushTags,
) -> Result<(), Failure> {
    gikli.push(&repository, &target, tags)
}

#[tauri::command(async)]
fn update_and_push(
    gikli: State<'_, Gikli>,
    repository: Repository,
    target: PushTarget,
    tags: PushTags,
    method: UpdateMethod,
    remember: bool,
) -> Result<(), Failure> {
    gikli.update_and_push(&repository, &target, tags, method, remember)
}

#[tauri::command(async)]
fn push_after_commit(
    gikli: State<'_, Gikli>,
    repository: Repository,
) -> Result<PushAfterCommit, Failure> {
    gikli.push_after_commit(&repository)
}

#[tauri::command(async)]
fn pull_plan(gikli: State<'_, Gikli>, repository: Repository) -> Result<PullPlan, Failure> {
    gikli.pull_plan(&repository)
}

#[tauri::command(async)]
fn pull(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    source: PullSource,
    options: PullOptions,
) -> Result<Option<OperationInProgress>, Failure> {
    gikli.pull(&project, &repository, &source, options)
}

#[tauri::command(async)]
fn add_remote(
    gikli: State<'_, Gikli>,
    repository: Repository,
    name: String,
    url: String,
) -> Result<(), Failure> {
    gikli.add_remote(&repository, &name, &url)
}

#[tauri::command(async)]
fn local_branches(
    gikli: State<'_, Gikli>,
    repository: Repository,
) -> Result<Vec<LocalBranch>, Failure> {
    gikli.local_branches(&repository)
}

#[tauri::command(async)]
fn current_branch(
    gikli: State<'_, Gikli>,
    repository: Repository,
) -> Result<CurrentBranch, Failure> {
    gikli.current_branch(&repository)
}

#[tauri::command(async)]
fn operation_in_progress(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
) -> Result<Option<OperationInProgress>, Failure> {
    gikli.operation_in_progress(&project, &repository)
}

#[tauri::command(async)]
fn take_operation_action(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    action: OperationAction,
) -> Result<Option<OperationInProgress>, Failure> {
    gikli.take_operation_action(&project, &repository, action)
}

#[tauri::command(async)]
fn conflicts(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
) -> Result<Vec<ConflictedFile>, Failure> {
    gikli.conflicts(&project, &repository)
}

#[tauri::command(async)]
fn accept_side(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    paths: Vec<String>,
    side: ConflictSide,
) -> Result<Vec<ConflictedFile>, Failure> {
    gikli.accept_side(&project, &repository, &paths, side)
}

#[tauri::command(async)]
fn mark_resolved(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    paths: Vec<String>,
) -> Result<Vec<ConflictedFile>, Failure> {
    gikli.mark_resolved(&project, &repository, &paths)
}

#[tauri::command(async)]
fn close_conflicts(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
) -> Result<(), Failure> {
    gikli.close_conflicts(&project, &repository)
}

#[tauri::command]
fn log_search_history(gikli: State<'_, Gikli>) -> Vec<TextSearch> {
    gikli.log_search_history()
}

#[tauri::command(async)]
fn log_branches(gikli: State<'_, Gikli>, repository: Repository) -> Result<Vec<RefLabel>, Failure> {
    gikli.log_branches(&repository)
}

#[tauri::command(async)]
fn branches(
    gikli: State<'_, Gikli>,
    repository: Repository,
    search: String,
) -> Result<Branches, Failure> {
    gikli.branches(&repository, &search)
}

#[tauri::command]
fn clean_branch_name(gikli: State<'_, Gikli>, name: String) -> String {
    gikli.clean_branch_name(&name)
}

#[tauri::command(async)]
fn new_branch_prefixes(
    gikli: State<'_, Gikli>,
    repository: Repository,
    typed: String,
) -> Result<Vec<String>, Failure> {
    gikli.new_branch_prefixes(&repository, &typed)
}

#[tauri::command(async)]
fn create_branch(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    name: String,
    base: NewBranchBase,
    check_out: bool,
) -> Result<CurrentBranch, Failure> {
    gikli.create_branch(&project, &repository, &name, &base, check_out)
}

#[tauri::command(async)]
fn rename_branch(
    gikli: State<'_, Gikli>,
    repository: Repository,
    name: String,
    new_name: String,
    unset_upstream: bool,
) -> Result<CurrentBranch, Failure> {
    gikli.rename_branch(&repository, &name, &new_name, unset_upstream)
}

#[tauri::command(async)]
fn delete_branches(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    names: Vec<String>,
) -> Result<(), Failure> {
    gikli.delete_branches(&project, &repository, &names)
}

#[tauri::command(async)]
fn check_out_branch(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    name: String,
) -> Result<CurrentBranch, Failure> {
    gikli.check_out_branch(&project, &repository, &name)
}

#[tauri::command(async)]
fn check_out_tag(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    name: String,
) -> Result<CurrentBranch, Failure> {
    gikli.check_out_tag(&project, &repository, &name)
}

#[tauri::command(async)]
fn check_out_revision(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    revision: String,
) -> Result<CurrentBranch, Failure> {
    gikli.check_out_revision(&project, &repository, &revision)
}

#[tauri::command(async)]
fn check_out_remote_branch(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    name: String,
    local_commits: Option<LocalCommits>,
) -> Result<CurrentBranch, Failure> {
    gikli.check_out_remote_branch(&project, &repository, &name, local_commits)
}

#[tauri::command(async)]
fn check_out_over_local_changes(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    target: CheckoutTarget,
    over: OverLocalChanges,
) -> Result<CurrentBranch, Failure> {
    gikli.check_out_over_local_changes(&project, &repository, &target, &over)
}

#[tauri::command(async)]
fn merge_into_current(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    branch: RefLabel,
) -> Result<Option<OperationInProgress>, Failure> {
    gikli.merge_into_current(&project, &repository, &branch)
}

#[tauri::command(async)]
fn cherry_pick(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    commits: Vec<String>,
) -> Result<Option<OperationInProgress>, Failure> {
    gikli.cherry_pick(&project, &repository, &commits)
}

#[tauri::command(async)]
fn revert_commits(
    gikli: State<'_, Gikli>,
    repository: Repository,
    commits: Vec<String>,
) -> Result<PreparedRevert, Failure> {
    gikli.revert_commits(&repository, &commits)
}

#[tauri::command(async)]
fn prepared_revert(
    gikli: State<'_, Gikli>,
    repository: Repository,
) -> Result<Option<PreparedRevert>, Failure> {
    gikli.prepared_revert(&repository)
}

#[tauri::command(async)]
fn merge_over_local_changes(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    branch: RefLabel,
) -> Result<Option<OperationInProgress>, Failure> {
    gikli.merge_over_local_changes(&project, &repository, &branch)
}

#[tauri::command(async)]
fn go_to_branch(
    gikli: State<'_, Gikli>,
    repository: Repository,
    branch: RefLabel,
) -> Result<String, Failure> {
    gikli.go_to_branch(&repository, &branch)
}

#[tauri::command(async)]
fn go_to(
    gikli: State<'_, Gikli>,
    repository: Repository,
    revision: String,
) -> Result<String, Failure> {
    gikli.go_to(&repository, &revision)
}

#[tauri::command(async)]
fn filtered_log_reaches(
    gikli: State<'_, Gikli>,
    repository: Repository,
    filter: LogFilter,
    hash: String,
) -> Result<bool, Failure> {
    gikli.filtered_log_reaches(&repository, &filter, &hash)
}

#[tauri::command(async)]
fn merges_hiding(
    gikli: State<'_, Gikli>,
    repository: Repository,
    filter: LogFilter,
    hash: String,
) -> Result<Vec<String>, Failure> {
    gikli.merges_hiding(&repository, &filter, &hash)
}

#[tauri::command(async)]
fn go_to_suggestions(
    gikli: State<'_, Gikli>,
    repository: Repository,
    text: String,
) -> Result<Vec<RefLabel>, Failure> {
    gikli.go_to_suggestions(&repository, &text)
}

#[tauri::command(async)]
fn commit_details(
    gikli: State<'_, Gikli>,
    repository: Repository,
    revision: String,
) -> Result<CommitDetails, Failure> {
    gikli.commit_details(&repository, &revision)
}

#[tauri::command(async)]
fn commit_changes(
    gikli: State<'_, Gikli>,
    repository: Repository,
    revision: String,
) -> Result<Vec<CommitChanges>, Failure> {
    gikli.commit_changes(&repository, &revision)
}

#[tauri::command(async)]
fn file_history(
    gikli: State<'_, Gikli>,
    repository: Repository,
    path: String,
    branches: Vec<RefLabel>,
) -> Result<FileHistory, Failure> {
    gikli.file_history(&repository, &path, &branches)
}

#[tauri::command(async)]
fn revision_file_diff(
    gikli: State<'_, Gikli>,
    repository: Repository,
    revision: String,
    path: String,
) -> Result<RevisionFileDiff, Failure> {
    gikli.revision_file_diff(&repository, &revision, &path)
}

#[tauri::command(async)]
fn stash(
    gikli: State<'_, Gikli>,
    repository: Repository,
    options: StashOptions,
) -> Result<Stashes, Failure> {
    gikli.stash(&repository, &options)
}

#[tauri::command(async)]
fn stashes(gikli: State<'_, Gikli>, repository: Repository) -> Result<Stashes, Failure> {
    gikli.stashes(&repository)
}

#[tauri::command(async)]
fn stash_files(
    gikli: State<'_, Gikli>,
    repository: Repository,
    hash: String,
) -> Result<ChangeGroup, Failure> {
    gikli.stash_files(&repository, &hash)
}

#[tauri::command(async)]
fn stash_file_diff(
    gikli: State<'_, Gikli>,
    repository: Repository,
    hash: String,
    path: String,
) -> Result<StashFileDiff, Failure> {
    gikli.stash_file_diff(&repository, &hash, &path)
}

#[tauri::command]
fn set_stash_diff_against(
    gikli: State<'_, Gikli>,
    against: StashDiffBase,
) -> Result<Settings, Failure> {
    gikli.set_stash_diff_against(against)
}

#[tauri::command(async)]
fn drop_stash(
    gikli: State<'_, Gikli>,
    repository: Repository,
    hash: String,
) -> Result<Stashes, Failure> {
    gikli.drop_stash(&repository, &hash)
}

#[tauri::command(async)]
fn clear_stashes(
    gikli: State<'_, Gikli>,
    repository: Repository,
    seen: Vec<String>,
) -> Result<Stashes, Failure> {
    gikli.clear_stashes(&repository, &seen)
}

#[tauri::command(async)]
fn unstash_plan(
    gikli: State<'_, Gikli>,
    repository: Repository,
    hash: String,
) -> Result<UnstashPlan, Failure> {
    gikli.unstash_plan(&repository, &hash)
}

#[tauri::command(async)]
fn apply_stash(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    hash: String,
    options: UnstashOptions,
) -> Result<Unstashed, Failure> {
    gikli.apply_stash(&project, &repository, &hash, options)
}

#[tauri::command(async)]
fn stash_branch(
    gikli: State<'_, Gikli>,
    project: PathBuf,
    repository: Repository,
    hash: String,
    name: String,
) -> Result<Unstashed, Failure> {
    gikli.stash_branch(&project, &repository, &hash, &name)
}

#[tauri::command(async)]
fn get_file_version(
    gikli: State<'_, Gikli>,
    repository: Repository,
    revision: String,
    revision_path: String,
    path: String,
) -> Result<(), Failure> {
    gikli.get_file_version(&repository, &revision, &revision_path, &path)
}

#[tauri::command(async)]
fn end_log_read(gikli: State<'_, Gikli>, cursor: LogCursor) {
    gikli.end_log_read(&cursor);
}

#[tauri::command(async)]
fn watch_changes(gikli: State<'_, Gikli>, repository: Repository) -> Result<(), Failure> {
    gikli.watch_changes(&repository)
}

#[tauri::command]
fn unwatch_changes(gikli: State<'_, Gikli>, repository: Repository) {
    gikli.unwatch_changes(&repository);
}

/// The folders later launches handed over since the window last asked, in the order they came,
/// for the window to open each as Open Folder… opens a folder.
#[tauri::command]
fn handed_over_folders(handed_over: State<'_, HandedOver>) -> Vec<PathBuf> {
    std::mem::take(
        &mut handed_over
            .folders
            .lock()
            .unwrap_or_else(PoisonError::into_inner),
    )
}

/// What the window opens as it starts: the folder given at startup, if any, or else the Project
/// tabs open when gikli last closed; asked again, as when the page loads again, the tabs open now.
#[tauri::command]
fn startup_tabs(gikli: State<'_, Gikli>, startup: State<'_, StartupFolder>) -> StartupTabs {
    gikli.startup_tabs(startup.0.clone())
}

/// The label of gikli's one window.
const MAIN_WINDOW: &str = "main";

/// Opens gikli's window as the record of the window says, at the size and position it had when it
/// last closed, maximized if it was. It is created hidden and shows once placed, so it never shows
/// at its default size first. Where the platform does not let an app place its window, as on
/// Wayland, the position is left to the platform. It shows in front if gikli may take the foreground,
/// and else behind the other windows.
fn open_window(app: &tauri::App) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN_WINDOW)
        .cloned()
        .unwrap_or_default();
    let may_take_foreground = foreground::may_be_taken();
    let window = WebviewWindowBuilder::from_config(app.handle(), &config)?
        // The UI titles the page after what shows, which Tauri does not carry over to the window.
        .on_document_title_changed(|window, title| {
            // Best-effort: a window that keeps the title before works all the same.
            let _ = window.set_title(&title);
        })
        .visible(false)
        // Without the focus, the webview does not take it as it is made.
        .focused(may_take_foreground)
        .build()?;
    // With no record, or one gikli cannot read, the window opens as the first time.
    let geometry = app.state::<Gikli>().window_geometry().unwrap_or_default();
    let placement = geometry.placement(&desktop(&window, &config));
    // Best-effort: a window that cannot be placed opens where the platform puts it.
    if let Some(bounds) = placement.bounds {
        // The position first, so that the size applies at the scale of the monitor it is on.
        let _ = window.set_position(PhysicalPosition::new(bounds.x, bounds.y));
        let _ = window.set_size(PhysicalSize::new(bounds.width, bounds.height));
    }
    if !may_take_foreground {
        return foreground::show_behind(&window, placement.maximized);
    }
    if placement.maximized {
        let _ = window.maximize();
    }
    window.show()
}

/// The monitors connected now, and the limits of `window`, created from `config` and not yet
/// placed.
fn desktop(window: &tauri::WebviewWindow, config: &tauri::utils::config::WindowConfig) -> Desktop {
    let monitor = |monitor: tauri::Monitor| {
        let area = monitor.work_area();
        Monitor {
            work_area: WorkArea {
                x: area.position.x,
                y: area.position.y,
                width: area.size.width,
                height: area.size.height,
            },
            scale_factor: monitor.scale_factor(),
        }
    };
    let (frame_width, frame_height) = match (window.outer_size(), window.inner_size()) {
        (Ok(outer), Ok(inner)) => (
            outer.width.saturating_sub(inner.width),
            outer.height.saturating_sub(inner.height),
        ),
        _ => (0, 0),
    };
    Desktop {
        monitors: window
            .available_monitors()
            .unwrap_or_default()
            .into_iter()
            .map(monitor)
            .collect(),
        primary: window.primary_monitor().ok().flatten().map(monitor),
        minimum_width: config.min_width.unwrap_or(0.0),
        minimum_height: config.min_height.unwrap_or(0.0),
        default_width: config.width,
        default_height: config.height,
        frame_width,
        frame_height,
    }
}

/// How `window` is shown now, for the record of the window. None when the platform does not say.
fn window_state(window: &Window) -> Option<WindowState> {
    if window.is_minimized().ok()? {
        return Some(WindowState::Minimized);
    }
    if window.is_fullscreen().ok()? {
        return Some(WindowState::FullScreen);
    }
    if window.is_maximized().ok()? {
        return Some(WindowState::Maximized);
    }
    let position = window.outer_position().ok()?;
    let size = window.inner_size().ok()?;
    Some(WindowState::Normal(WindowBounds {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    }))
}

/// The record of the window follows it as it moves, is resized, maximized and restored, and keeps
/// how it last was as it closes.
fn follow_window(window: &Window, event: &WindowEvent) {
    if window.label() != MAIN_WINDOW {
        return;
    }
    let Some(gikli) = window.try_state::<Gikli>() else {
        return;
    };
    match event {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            if let Some(state) = window_state(window) {
                gikli.window_changed(state);
            }
        }
        WindowEvent::Destroyed => gikli.window_closed(),
        _ => {}
    }
}

/// The app menu on macOS: Tauri's default one without Close Window. Its Cmd+W would close the window, and every Project tab
/// with it, before the UI could close the tab in view, which Cmd+W does there as in a browser. Built on every platform, so
/// that every build checks it, and set on macOS alone, the one that shows an app menu by default.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn app_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<Menu<R>> {
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                app.package_info().name.clone(),
                true,
                &[
                    &PredefinedMenuItem::about(app, None, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::services(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::hide(app, None)?,
                    &PredefinedMenuItem::hide_others(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::quit(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, None)?,
                    &PredefinedMenuItem::redo(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::cut(app, None)?,
                    &PredefinedMenuItem::copy(app, None)?,
                    &PredefinedMenuItem::paste(app, None)?,
                    &PredefinedMenuItem::select_all(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "View",
                true,
                &[&PredefinedMenuItem::fullscreen(app, None)?],
            )?,
            &Submenu::with_items(
                app,
                "Window",
                true,
                &[
                    &PredefinedMenuItem::minimize(app, None)?,
                    &PredefinedMenuItem::maximize(app, None)?,
                ],
            )?,
        ],
    )
}

/// Why gikli ends when its app or its window cannot be made.
fn failed_to_start(error: &tauri::Error) -> String {
    format!("gikli failed to start: {error}")
}

fn main() {
    // git and ssh start this same program to ask the user something.
    if let Some(code) = answer_askpass_request() {
        std::process::exit(code);
    }
    let context = tauri::generate_context!();
    // Tauri's own app config folder, which Tauri gives only once the app runs, so once its window
    // opened: a later launch must exit before that.
    let identifier = context.config().identifier.clone();
    let Some(config_folder) = config_folder(std::env::var_os("GIKLI_CONFIG_FOLDER"), || {
        dirs::config_dir().map(|folder| folder.join(identifier))
    }) else {
        start_report::say_and_exit(
            "gikli finds no folder to keep its settings in; set GIKLI_CONFIG_FOLDER to one.",
        );
    };
    let startup = StartupFolder::from_process();
    // Why gikli runs on its own, when only a dialog can say it.
    let mut unsaid = None;
    let instance = match instance::claim(&config_folder, startup.0.as_deref(), HANDOVER_WAIT) {
        Ok(Launch::First(instance)) => Some(instance),
        Ok(Launch::HandedOver) => return,
        Err(ClaimError::NotHandedOver(error)) => start_report::say_and_exit(&format!(
            "gikli already runs on {}, and did not answer within {} s: {error}",
            config_folder.display(),
            HANDOVER_WAIT.as_secs()
        )),
        Err(ClaimError::FolderNotUnicode) => start_report::say_and_exit(&format!(
            "gikli already runs on {}, and cannot open a folder whose path is not valid Unicode.",
            config_folder.display()
        )),
        Err(ClaimError::Unchecked(error)) => {
            let message = format!(
                "gikli cannot tell whether another gikli runs on {}, and runs on its own: {error}",
                config_folder.display()
            );
            if !start_report::write(&message) {
                unsaid = Some(message);
            }
            None
        }
    };
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(app_menu);
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .manage(startup)
        .manage(HandedOver::default())
        .setup(move |app| {
            let mut gikli = Gikli::new(HostEnvironment::current(), &config_folder);
            // Without prompts gikli still runs, and what needs an answer fails with a message.
            if let Err(error) =
                std::env::current_exe().and_then(|askpass| gikli.bring_prompts_through(askpass))
            {
                eprintln!("gikli cannot bring prompts to the user: {error}");
            }
            let events = gikli.subscribe();
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                for event in events {
                    // The window may be closing; a lost event is harmless then.
                    let _ = handle.emit("gikli://event", &event);
                }
            });
            app.manage(gikli);
            // Said here: an error that setup returns, Tauri turns into a panic.
            if let Err(error) = open_window(app) {
                // Let go before saying why, which may wait for the user: a later launch then
                // finds no gikli, and says why itself, rather than that this one did not answer.
                drop(instance);
                let message = failed_to_start(&error);
                // Tauri's release build already says in a dialog of its own that the WebView2
                // runtime is missing, so gikli adds none.
                if cfg!(all(windows, not(debug_assertions))) && tauri::webview_version().is_err() {
                    start_report::write(&message);
                    std::process::exit(1);
                }
                start_report::say_and_exit(&message);
            }
            // Served once there is a window to open the folders in.
            if let Some(instance) = instance {
                let handle = app.handle().clone();
                instance.serve(move |folder| take_handover(&handle, folder));
            }
            // Over the window, which does not wait for the user to close it.
            if let Some(message) = unsaid {
                let mut dialog = app
                    .dialog()
                    .message(message)
                    .title("gikli")
                    .kind(MessageDialogKind::Warning);
                if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
                    dialog = dialog.parent(&window);
                }
                dialog.show(|_| {});
            }
            Ok(())
        })
        .on_window_event(follow_window)
        .invoke_handler(tauri::generate_handler![
            check_git,
            test_git,
            set_git_path,
            settings,
            set_show_ignored_files,
            set_change_grouping,
            set_operation_log_soft_wrap,
            set_show_long_edges,
            set_side_pane_shown,
            set_group_branches_by_directory,
            set_show_recent_branches,
            set_show_tags_in_branch_selector,
            set_commit_changes_grouping,
            set_use_credential_helper,
            set_clone_submodules_recursively,
            set_diff_local_side_editable,
            set_go_to_next_file_after_last_change,
            pending_prompts,
            answer_prompt,
            cancel_prompt,
            operation_log,
            clear_operation_log,
            notifications,
            act_on_notification,
            dismiss_notification,
            take_failure_action,
            capabilities,
            open_project,
            add_repository,
            ignore_repository,
            stop_ignoring_repository,
            remove_repository,
            create_repository,
            clone_url_forms,
            clone_destination,
            clone_repository,
            running_operations,
            cancel_operation,
            tab_for_project,
            tab_in_front,
            tab_closed,
            window_closing,
            window_stays,
            recent_projects,
            remove_recent_project,
            read_changes,
            set_active_changelist,
            create_changelist,
            rename_changelist,
            delete_changelist,
            set_changelist_comment,
            move_changes,
            read_diff,
            read_staging_diff,
            save_local_file,
            save_unstaged_file,
            add_files,
            force_add_files,
            stage_all,
            stage_tracked,
            unstage_files,
            rollback_plan,
            staging_rollback_plan,
            rollback_files,
            previous_commit_messages,
            prefilled_commit_message,
            commit_warning,
            commit_files,
            amend_last_commit,
            commit_staged,
            amend_with_staged,
            undo_commit,
            last_commit_message,
            set_commit_identity,
            read_log,
            fetch_rest_of_history,
            fetch_all,
            fetch_branch,
            push_plan,
            push,
            update_and_push,
            push_after_commit,
            pull_plan,
            pull,
            add_remote,
            local_branches,
            current_branch,
            operation_in_progress,
            take_operation_action,
            conflicts,
            accept_side,
            mark_resolved,
            close_conflicts,
            end_log_read,
            log_search_history,
            log_branches,
            branches,
            clean_branch_name,
            new_branch_prefixes,
            create_branch,
            rename_branch,
            delete_branches,
            check_out_branch,
            check_out_tag,
            check_out_revision,
            check_out_remote_branch,
            check_out_over_local_changes,
            merge_into_current,
            merge_over_local_changes,
            cherry_pick,
            revert_commits,
            prepared_revert,
            go_to_branch,
            go_to,
            filtered_log_reaches,
            merges_hiding,
            go_to_suggestions,
            commit_details,
            commit_changes,
            file_history,
            revision_file_diff,
            get_file_version,
            stash,
            stashes,
            stash_files,
            stash_file_diff,
            set_stash_diff_against,
            drop_stash,
            clear_stashes,
            unstash_plan,
            apply_stash,
            stash_branch,
            set_file_history_row_limit,
            set_warn_on_unusual_commit_state,
            set_clear_commit_message_after_commit,
            set_show_push_dialog_for_commit_and_push,
            set_show_push_dialog_only_for_protected_branches,
            set_auto_update_if_push_rejected,
            set_add_cherry_picked_from_for_protected_branches,
            set_staging_mode,
            watch_changes,
            unwatch_changes,
            startup_tabs,
            handed_over_folders
        ])
        .build(context)
        .unwrap_or_else(|error| start_report::say_and_exit(&failed_to_start(&error)));
    app.run(|_, _| {});
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;
    use std::path::PathBuf;

    use super::config_folder;

    fn app_config_dir() -> Option<PathBuf> {
        Some(PathBuf::from("app config dir"))
    }

    #[test]
    fn the_config_folder_is_the_one_in_gikli_config_folder() {
        let folder = std::env::temp_dir().join("gikli settings");

        let chosen =
            config_folder(Some(folder.clone().into()), app_config_dir).expect("config folder");

        assert_eq!(chosen, folder);
    }

    #[test]
    fn a_relative_config_folder_resolves_against_the_current_directory() {
        let chosen = config_folder(Some(OsString::from("gikli settings")), app_config_dir)
            .expect("config folder");

        let current = std::env::current_dir().expect("current directory");
        assert_eq!(chosen, current.join("gikli settings"));
    }

    #[test]
    fn without_gikli_config_folder_the_config_folder_is_the_app_config_dir() {
        for gikli_config_folder in [None, Some(OsString::new())] {
            let chosen = config_folder(gikli_config_folder, app_config_dir).expect("config folder");

            assert_eq!(chosen, PathBuf::from("app config dir"));
        }
    }
}
