//! The record of gikli's window: its normal size and position, and whether it is maximized, kept
//! as JSON in one file so that the window opens as it was at the next start.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::lock;
use crate::project::write_at_once;

/// Where a window is when neither maximized, minimized nor fullscreen: its outer top-left corner
/// and its inner size, in physical pixels, as the platform places and sizes it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// The window as gikli keeps it, for the next start.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowGeometry {
    /// Where the window was when it was last neither maximized, minimized nor fullscreen. None
    /// while it has not been since gikli kept a record, as for a window maximized at once.
    pub normal: Option<WindowBounds>,
    /// Whether the window was maximized.
    pub maximized: bool,
}

/// How the window is shown, as it changes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowState {
    /// Neither maximized, minimized nor fullscreen, at these bounds.
    Normal(WindowBounds),
    Maximized,
    Minimized,
    FullScreen,
}

/// The part of a monitor windows go in, without the taskbar or the dock, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorkArea {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// A monitor connected as the window opens.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Monitor {
    pub work_area: WorkArea,
    /// How many physical pixels make a logical one on the monitor.
    pub scale_factor: f64,
}

/// What the window opens on: the monitors connected, and the window's own limits.
#[derive(Debug, Clone, PartialEq)]
pub struct Desktop {
    pub monitors: Vec<Monitor>,
    /// The primary monitor, if the platform says which it is.
    pub primary: Option<Monitor>,
    /// The window's minimum inner size, in logical pixels.
    pub minimum_width: f64,
    pub minimum_height: f64,
    /// The window's default inner size, in logical pixels, which it opens at with no record.
    pub default_width: f64,
    pub default_height: f64,
    /// What the window's frame, its title bar and borders, adds to its inner size, in physical
    /// pixels.
    pub frame_width: u32,
    pub frame_height: u32,
}

/// Where the window opens.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WindowPlacement {
    /// Its normal bounds, which restoring it from maximized also gives. None, when the platform
    /// tells of no monitor to place it on, leaves them to the window's defaults.
    pub bounds: Option<WindowBounds>,
    pub maximized: bool,
}

/// The height of the window's title bar, in logical pixels, as far as finding it on a monitor goes.
const TITLE_BAR_HEIGHT: f64 = 30.0;

/// How much of its title bar, in logical pixels, a monitor must show for the user to grab the
/// window by it: this wide, and half the title bar high.
const GRAB_WIDTH: f64 = 40.0;

impl WindowGeometry {
    /// Where the window the record describes opens on `desktop`: where it was, maximized if it
    /// was, and no smaller than its minimum size, unless its title bar would be on no monitor, as
    /// when the monitor it was on is gone. Then it opens centered on the primary monitor, at its
    /// size, shrunk to fit the monitor's work area if it is larger, though never below its
    /// minimum size. A record with no normal bounds, as [`WindowGeometry::default`] stands for no
    /// record at all, opens so too, at the window's default size.
    pub fn placement(&self, desktop: &Desktop) -> WindowPlacement {
        let bounds = match self.normal {
            Some(normal) => Some(desktop.reopened(normal)),
            None => desktop.primary_monitor().map(|primary| {
                let default = WindowBounds {
                    x: 0,
                    y: 0,
                    width: physical_size(desktop.default_width, primary),
                    height: physical_size(desktop.default_height, primary),
                };
                desktop.centered(default, primary)
            }),
        };
        WindowPlacement {
            bounds,
            maximized: self.maximized,
        }
    }
}

impl Desktop {
    /// The primary monitor, or the first one when the platform does not say which it is.
    fn primary_monitor(&self) -> Option<Monitor> {
        self.primary.or_else(|| self.monitors.first().copied())
    }

    /// Where a window last at `normal` opens again.
    fn reopened(&self, normal: WindowBounds) -> WindowBounds {
        let Some(monitor) = self.monitor_of(normal) else {
            return normal;
        };
        // As it would open in place, no smaller than its minimum size.
        let (width, height) = self.minimum_size(monitor);
        let in_place = WindowBounds {
            width: normal.width.max(width),
            height: normal.height.max(height),
            ..normal
        };
        if self
            .monitors
            .iter()
            .any(|&monitor| self.title_bar_shows(in_place, monitor))
        {
            return in_place;
        }
        self.primary_monitor()
            .map_or(normal, |primary| self.centered(normal, primary))
    }

    /// The monitor most of a window at `bounds` is on, whose scale the window takes. None when the
    /// platform tells of no monitor.
    fn monitor_of(&self, bounds: WindowBounds) -> Option<Monitor> {
        // How much of the window's side from `start` the area's side from `area_start` covers.
        let covered = |start: i32, size: u32, area_start: i32, area_size: u32| {
            let end = i64::from(start) + i64::from(size);
            let area_end = i64::from(area_start) + i64::from(area_size);
            (end.min(area_end) - i64::from(start.max(area_start))).max(0)
        };
        self.monitors.iter().copied().max_by_key(|monitor| {
            let area = monitor.work_area;
            covered(bounds.x, bounds.width, area.x, area.width)
                * covered(bounds.y, bounds.height, area.y, area.height)
        })
    }

    /// The minimum size of the window in the physical pixels of `monitor`, width and height.
    fn minimum_size(&self, monitor: Monitor) -> (u32, u32) {
        (
            physical_size(self.minimum_width, monitor),
            physical_size(self.minimum_height, monitor),
        )
    }

    /// Whether `monitor` shows enough of the title bar of a window at `bounds` to grab it by.
    fn title_bar_shows(&self, bounds: WindowBounds, monitor: Monitor) -> bool {
        let left = i64::from(bounds.x);
        let right = left + i64::from(bounds.width) + i64::from(self.frame_width);
        let top = i64::from(bounds.y);
        let area = monitor.work_area;
        let title_bar_bottom = top + physical(TITLE_BAR_HEIGHT, monitor.scale_factor);
        let shown_width =
            right.min(i64::from(area.x) + i64::from(area.width)) - left.max(i64::from(area.x));
        let shown_height = title_bar_bottom.min(i64::from(area.y) + i64::from(area.height))
            - top.max(i64::from(area.y));
        shown_width >= physical(GRAB_WIDTH, monitor.scale_factor)
            && shown_height >= physical(TITLE_BAR_HEIGHT / 2.0, monitor.scale_factor)
    }

    /// A window at `bounds`, at its size, centered on the work area of `monitor`, shrunk to fit
    /// it, though never below its minimum size.
    fn centered(&self, bounds: WindowBounds, monitor: Monitor) -> WindowBounds {
        let area = monitor.work_area;
        let (minimum_width, minimum_height) = self.minimum_size(monitor);
        let fitting = |size: u32, area: u32, frame: u32, minimum: u32| {
            size.min(area.saturating_sub(frame)).max(minimum)
        };
        let bounds = WindowBounds {
            width: fitting(bounds.width, area.width, self.frame_width, minimum_width),
            height: fitting(
                bounds.height,
                area.height,
                self.frame_height,
                minimum_height,
            ),
            ..bounds
        };
        let outer_width = i64::from(bounds.width) + i64::from(self.frame_width);
        let outer_height = i64::from(bounds.height) + i64::from(self.frame_height);
        let x = i64::from(area.x) + ((i64::from(area.width) - outer_width) / 2).max(0);
        let y = i64::from(area.y) + ((i64::from(area.height) - outer_height) / 2).max(0);
        WindowBounds {
            x: i32::try_from(x).unwrap_or(area.x),
            y: i32::try_from(y).unwrap_or(area.y),
            ..bounds
        }
    }
}

/// `logical` pixels in physical ones, at `scale_factor`.
fn physical(logical: f64, scale_factor: f64) -> i64 {
    (logical * scale_factor).round() as i64
}

/// The size of `logical` pixels in physical ones, on `monitor`.
fn physical_size(logical: f64, monitor: Monitor) -> u32 {
    u32::try_from(physical(logical, monitor.scale_factor)).unwrap_or(0)
}

/// How long the window stays still before the record follows it: a drag or a resize records where
/// it ended, not each step, and of the changes that come together, as maximizing moves the window
/// before it is maximized, the last one alone counts.
const QUIET_PERIOD: Duration = Duration::from_millis(500);

/// The record of the window, and the file that keeps it.
pub(crate) struct WindowRecord {
    shared: Arc<Shared>,
}

struct Shared {
    file: PathBuf,
    state: Mutex<Recorded>,
}

struct Recorded {
    /// The record as it stands, None while there is none.
    geometry: Option<WindowGeometry>,
    /// The window's last state, not yet in the record, and when it changed to it.
    pending: Option<(WindowState, Instant)>,
    /// Whether a thread waits for the window to stay still, to record it.
    waiting: bool,
}

impl WindowRecord {
    /// The record kept in `file`. A missing or unreadable file means none.
    pub fn load(file: &Path) -> Self {
        let geometry = fs::read(file)
            .ok()
            .and_then(|json| serde_json::from_slice::<WindowGeometry>(&json).ok());
        Self {
            shared: Arc::new(Shared {
                file: file.to_path_buf(),
                state: Mutex::new(Recorded {
                    geometry,
                    pending: None,
                    waiting: false,
                }),
            }),
        }
    }

    /// The record as it stands.
    pub fn geometry(&self) -> Option<WindowGeometry> {
        lock(&self.shared.state).geometry
    }

    /// The window changed to `state`: the record follows once the window stayed still for
    /// [`QUIET_PERIOD`], so that a gikli whose process is killed reopens its window as it last was.
    pub fn changed(&self, state: WindowState) {
        let mut recorded = lock(&self.shared.state);
        recorded.pending = Some((state, Instant::now()));
        if !recorded.waiting {
            recorded.waiting = true;
            let shared = Arc::clone(&self.shared);
            thread::spawn(move || shared.record_once_still());
        }
    }

    /// Records the window's last state now, as it closes.
    pub fn save_now(&self) {
        self.shared.record(&mut lock(&self.shared.state));
    }
}

impl Shared {
    /// Waits until the window has stayed still for [`QUIET_PERIOD`], and records it.
    fn record_once_still(&self) {
        loop {
            let mut recorded = lock(&self.state);
            let Some((_, changed)) = recorded.pending else {
                recorded.waiting = false;
                return;
            };
            let still = changed.elapsed();
            if still >= QUIET_PERIOD {
                self.record(&mut recorded);
                continue;
            }
            drop(recorded);
            thread::sleep(QUIET_PERIOD - still);
        }
    }

    /// Takes the window's last state into the record and saves it. Best-effort: a record that
    /// cannot be saved never stops the window from changing or closing, and the next start opens
    /// the window as the file last held it.
    fn record(&self, recorded: &mut Recorded) {
        let Some((state, _)) = recorded.pending.take() else {
            return;
        };
        let mut geometry = recorded.geometry.unwrap_or_default();
        match state {
            WindowState::Normal(bounds) => {
                geometry.normal = Some(bounds);
                geometry.maximized = false;
            }
            WindowState::Maximized => geometry.maximized = true,
            // A window is never reopened minimized or fullscreen: it reopens as it was before.
            WindowState::Minimized | WindowState::FullScreen => return,
        }
        recorded.geometry = Some(geometry);
        if let Ok(json) = serde_json::to_vec_pretty(&geometry) {
            let _ = write_at_once(&self.file, &json);
        }
    }
}
