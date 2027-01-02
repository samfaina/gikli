//! The events the core sends to whoever listens: the UI, and the tests.

use std::sync::Mutex;
use std::sync::mpsc::{self, Receiver, Sender};

use serde::Serialize;

use crate::Repository;
use crate::action::LoggedAction;
use crate::notifications::Notification;
use crate::operation_log::OperationLogEntry;
use crate::operations::{LongOperation, Progress};
use crate::prompts::Prompt;

/// Something that happened in the core.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "event", content = "payload", rename_all = "camelCase")]
pub enum Event {
    /// gikli ran a git command. The operation log shows these entries.
    OperationLogged(OperationLogEntry),
    /// The user cleared the operation log: every view of it drops the entries whose id is below
    /// `before`. Later entries count from there.
    OperationLogCleared { before: u64 },
    /// An action some of whose commands the operation log holds, or held, changed: this is it now,
    /// with the same id. It ended, or gikli now knows more of what it is about.
    OperationLogActionChanged(LoggedAction),
    /// A feature raised a notification. It stays until the user acts on it or dismisses it.
    NotificationRaised(Notification),
    /// A notification still raised changed: this is it now, with the same id. It offers fewer
    /// actions, as after the user took one that cannot be taken again.
    NotificationChanged(Notification),
    /// A notification went away: the user acted on it or dismissed it, or what it was about no
    /// longer holds.
    NotificationRemoved { id: u64 },
    /// A long operation started. Its progress follows, then [`Event::OperationFinished`]. The user
    /// can cancel it if it is `cancellable`.
    OperationStarted {
        id: u64,
        operation: LongOperation,
        cancellable: bool,
    },
    /// The long operation `id` advanced.
    OperationProgress { id: u64, progress: Progress },
    /// The long operation `id` now waits on the hook `hook`, as git names it, or on no hook. A hook
    /// that waits on the console looks the same as a slow one, so this goes next to the way to
    /// cancel.
    OperationHook { id: u64, hook: Option<String> },
    /// The long operation `id` ended, whether it succeeded or not.
    OperationFinished { id: u64 },
    /// Files of a watched Repository changed, in its working tree or in its git directory,
    /// outside gikli: its changes should be read again. A burst of changes is announced once.
    /// Also sent once a Repository is free that a read with something left to do found held.
    FilesChanged { repository: Repository },
    /// An operation gikli ran left files of `repository` in conflict: the conflicts dialog opens
    /// to resolve them.
    ConflictsLeft { repository: Repository },
    /// git or ssh asks the user something. The operation waits until the prompt closes.
    PromptRaised(Prompt),
    /// A prompt closed, as the user answered it or cancelled it, or what asked went away. Every
    /// window stops showing it.
    PromptClosed { id: u64 },
}

/// The listeners of the core's events.
#[derive(Default)]
pub(crate) struct EventBus {
    listeners: Mutex<Vec<Sender<Event>>>,
}

impl EventBus {
    pub fn subscribe(&self) -> Receiver<Event> {
        let (sender, receiver) = mpsc::channel();
        self.lock().push(sender);
        receiver
    }

    pub fn send(&self, event: Event) {
        self.lock()
            .retain(|listener| listener.send(event.clone()).is_ok());
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<Sender<Event>>> {
        self.listeners
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}
