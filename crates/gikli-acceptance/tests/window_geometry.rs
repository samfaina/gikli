//! gikli keeps a record of its window, its normal size and position and whether it is maximized,
//! and the window opens as the record says at the next start, as JetBrains IDEs reopen theirs.
//! The record follows the window as it changes, a burst of changes at a time, and where the window
//! opens takes the monitors connected then into account.
//!
//! No plain-git counterpart: the window is gikli's own, and git knows nothing about it.

use std::fs;
use std::time::{Duration, Instant};

use gikli_acceptance::Sandbox;
use gikli_core::{
    Desktop, Monitor, WindowBounds, WindowGeometry, WindowPlacement, WindowState, WorkArea,
};

/// A window's place: its outer top-left corner at (`x`, `y`) and its inner size `width` by
/// `height`, in physical pixels.
fn bounds(x: i32, y: i32, width: u32, height: u32) -> WindowBounds {
    WindowBounds {
        x,
        y,
        width,
        height,
    }
}

#[test]
fn a_window_moved_and_resized_reopens_at_that_size_and_position() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();

    gikli.window_changed(WindowState::Normal(bounds(120, 80, 1100, 700)));
    gikli.window_closed();

    assert_eq!(
        sandbox.gikli().window_geometry(),
        Some(WindowGeometry {
            normal: Some(bounds(120, 80, 1100, 700)),
            maximized: false,
        })
    );
}

/// The record a new start of gikli in `sandbox` reads, once it holds `expected` or the wait ran out.
fn record_once_it_holds(sandbox: &Sandbox, expected: WindowGeometry) -> Option<WindowGeometry> {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        let record = sandbox.gikli().window_geometry();
        if record == Some(expected) || Instant::now() > deadline {
            return record;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[test]
fn a_window_closed_maximized_reopens_maximized_and_restores_to_its_normal_size_and_position() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();

    gikli.window_changed(WindowState::Normal(bounds(120, 80, 1100, 700)));
    gikli.window_closed();
    gikli.window_changed(WindowState::Maximized);
    gikli.window_closed();

    assert_eq!(
        sandbox.gikli().window_geometry(),
        Some(WindowGeometry {
            normal: Some(bounds(120, 80, 1100, 700)),
            maximized: true,
        })
    );
}

#[test]
fn a_window_restored_from_maximized_reopens_at_its_normal_size_and_position() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();

    gikli.window_changed(WindowState::Maximized);
    gikli.window_closed();
    gikli.window_changed(WindowState::Normal(bounds(40, 30, 900, 600)));
    gikli.window_closed();

    assert_eq!(
        sandbox.gikli().window_geometry(),
        Some(WindowGeometry {
            normal: Some(bounds(40, 30, 900, 600)),
            maximized: false,
        })
    );
}

#[test]
fn a_window_maximized_before_it_was_ever_normal_reopens_maximized_with_no_normal_size() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();

    gikli.window_changed(WindowState::Maximized);
    gikli.window_closed();

    assert_eq!(
        sandbox.gikli().window_geometry(),
        Some(WindowGeometry {
            normal: None,
            maximized: true,
        })
    );
}

#[test]
fn a_window_closed_minimized_or_fullscreen_reopens_as_it_was_before() {
    for (before, maximized) in [(None, false), (Some(WindowState::Maximized), true)] {
        for state in [WindowState::Minimized, WindowState::FullScreen] {
            let sandbox = Sandbox::new();
            let gikli = sandbox.gikli();
            gikli.window_changed(WindowState::Normal(bounds(120, 80, 1100, 700)));
            gikli.window_closed();
            if let Some(before) = before {
                gikli.window_changed(before);
                gikli.window_closed();
            }

            gikli.window_changed(state);
            gikli.window_closed();

            assert_eq!(
                sandbox.gikli().window_geometry(),
                Some(WindowGeometry {
                    normal: Some(bounds(120, 80, 1100, 700)),
                    maximized,
                }),
                "{state:?} after {before:?}"
            );
        }
    }
}

#[test]
fn a_gikli_ended_without_closing_its_window_reopens_it_as_it_last_changed() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();

    gikli.window_changed(WindowState::Normal(bounds(120, 80, 1100, 700)));
    // The process is killed: the window never closes, and gikli is never dropped.
    std::mem::forget(gikli);

    let expected = WindowGeometry {
        normal: Some(bounds(120, 80, 1100, 700)),
        maximized: false,
    };
    assert_eq!(record_once_it_holds(&sandbox, expected), Some(expected));
}

#[test]
fn of_the_changes_that_come_together_the_last_one_alone_is_recorded() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    gikli.window_changed(WindowState::Normal(bounds(120, 80, 1100, 700)));
    gikli.window_closed();

    // Maximizing a window on Windows moves it to the corner of the screen before it is maximized.
    let first = Instant::now();
    gikli.window_changed(WindowState::Normal(bounds(-8, -8, 1100, 700)));
    gikli.window_changed(WindowState::Maximized);
    if first.elapsed() >= Duration::from_millis(500) {
        // The machine paused between the two changes for as long as gikli waits for the window to
        // stay still, half a second, so they did not come together: a slow run can only miss a
        // bug here, never fail correct code.
        return;
    }

    let expected = WindowGeometry {
        normal: Some(bounds(120, 80, 1100, 700)),
        maximized: true,
    };
    assert_eq!(record_once_it_holds(&sandbox, expected), Some(expected));
}

#[test]
fn a_missing_record_opens_the_window_at_its_default_size() {
    let sandbox = Sandbox::new();

    assert_eq!(sandbox.gikli().window_geometry(), None);
}

#[test]
fn a_corrupt_record_opens_the_window_at_its_default_size() {
    let sandbox = Sandbox::new();
    fs::create_dir_all(sandbox.config_folder()).expect("create the config folder");
    fs::write(sandbox.config_folder().join("window.json"), "{ not json").expect("write");

    assert_eq!(sandbox.gikli().window_geometry(), None);
}

#[test]
fn a_record_that_cannot_be_saved_stops_no_window_from_changing_or_closing() {
    let sandbox = Sandbox::new();
    // A folder where the record file belongs: it cannot be written.
    fs::create_dir_all(sandbox.config_folder().join("window.json")).expect("block the record");
    let gikli = sandbox.gikli();

    gikli.window_changed(WindowState::Normal(bounds(120, 80, 1100, 700)));
    gikli.window_closed();

    assert_eq!(
        gikli.window_geometry(),
        Some(WindowGeometry {
            normal: Some(bounds(120, 80, 1100, 700)),
            maximized: false,
        }),
        "the window goes on as it changed"
    );
    assert_eq!(sandbox.gikli().window_geometry(), None);
}

/// A monitor whose work area, the part windows go in, has its top-left corner at (`x`, `y`) and
/// the size `width` by `height`, in physical pixels, at the scale `scale_factor`.
fn monitor(x: i32, y: i32, width: u32, height: u32, scale_factor: f64) -> Monitor {
    Monitor {
        work_area: WorkArea {
            x,
            y,
            width,
            height,
        },
        scale_factor,
    }
}

/// The monitors of a desktop, the first one primary, with gikli's window, 1200 by 760 logical
/// pixels by default and at least 800 by 520, inside a frame 16 physical pixels wide and 39 high.
fn desktop(monitors: &[Monitor]) -> Desktop {
    Desktop {
        monitors: monitors.to_vec(),
        primary: monitors.first().copied(),
        minimum_width: 800.0,
        minimum_height: 520.0,
        default_width: 1200.0,
        default_height: 760.0,
        frame_width: 16,
        frame_height: 39,
    }
}

/// The record of a window last at `normal`, maximized or not.
fn recorded(normal: WindowBounds, maximized: bool) -> WindowGeometry {
    WindowGeometry {
        normal: Some(normal),
        maximized,
    }
}

const LAPTOP: Monitor = Monitor {
    work_area: WorkArea {
        x: 0,
        y: 0,
        width: 1920,
        height: 1040,
    },
    scale_factor: 1.0,
};

#[test]
fn a_window_on_a_monitor_still_there_opens_where_it_was() {
    let external = monitor(1920, -200, 2560, 1400, 1.5);
    for (normal, maximized) in [
        (bounds(120, 80, 1100, 700), false),
        (bounds(2400, 100, 1500, 900), true),
    ] {
        assert_eq!(
            recorded(normal, maximized).placement(&desktop(&[LAPTOP, external])),
            WindowPlacement {
                bounds: Some(normal),
                maximized,
            },
            "{normal:?}"
        );
    }
}

#[test]
fn a_window_on_a_monitor_no_longer_there_opens_centered_on_the_primary_monitor() {
    // The external monitor it was on is gone: the laptop alone is left.
    for maximized in [false, true] {
        assert_eq!(
            recorded(bounds(2400, 100, 1000, 700), maximized).placement(&desktop(&[LAPTOP])),
            WindowPlacement {
                // 1016 by 739 with its frame, in the middle of 1920 by 1040.
                bounds: Some(bounds(452, 150, 1000, 700)),
                maximized,
            }
        );
    }
}

#[test]
fn a_window_whose_title_bar_is_on_no_monitor_opens_centered_on_the_primary_monitor() {
    let external = monitor(1920, 0, 1920, 1040, 1.0);
    for normal in [
        // Above the monitors, its lower part on the laptop.
        bounds(300, -400, 1000, 700),
        // Off the left edge but for 20 pixels of its title bar, too few to grab it by.
        bounds(-996, 100, 1000, 700),
        // Below the work area, in the taskbar.
        bounds(300, 1030, 1000, 700),
    ] {
        assert_eq!(
            recorded(normal, false).placement(&desktop(&[LAPTOP, external])),
            WindowPlacement {
                bounds: Some(bounds(452, 150, 1000, 700)),
                maximized: false,
            },
            "{normal:?}"
        );
    }
}

#[test]
fn a_window_whose_title_bar_is_partly_on_a_monitor_opens_where_it_was() {
    for normal in [
        // Off the left edge but for 200 pixels of its title bar.
        bounds(-816, 100, 1000, 700),
        // Across the two monitors.
        bounds(1500, 300, 1000, 700),
    ] {
        assert_eq!(
            recorded(normal, false)
                .placement(&desktop(&[LAPTOP, monitor(1920, 0, 1920, 1040, 1.0)])),
            WindowPlacement {
                bounds: Some(normal),
                maximized: false,
            },
            "{normal:?}"
        );
    }
}

#[test]
fn a_window_larger_than_the_primary_monitor_it_moves_to_shrinks_to_fit_it() {
    let small = monitor(0, 40, 1280, 680, 1.0);

    assert_eq!(
        recorded(bounds(2400, 100, 2500, 1400), true).placement(&desktop(&[small])),
        WindowPlacement {
            // 1280 by 680 with its frame of 16 by 39.
            bounds: Some(bounds(0, 40, 1264, 641)),
            maximized: true,
        }
    );
}

#[test]
fn a_window_shrunk_to_fit_a_monitor_stays_at_least_its_minimum_size_there() {
    // At a scale of 1.5, the minimum of 800 by 520 logical pixels is 1200 by 780 physical ones.
    let tiny = monitor(0, 0, 900, 400, 1.5);

    assert_eq!(
        recorded(bounds(2400, 100, 1000, 700), false).placement(&desktop(&[tiny])),
        WindowPlacement {
            // Its minimum size, larger than the work area, from the top-left corner of it.
            bounds: Some(bounds(0, 0, 1200, 780)),
            maximized: false,
        }
    );
}

#[test]
fn a_window_with_no_record_opens_at_its_default_size_in_the_middle_of_the_primary_monitor() {
    let external = monitor(1920, 0, 2560, 1400, 1.0);

    assert_eq!(
        WindowGeometry::default().placement(&desktop(&[LAPTOP, external])),
        WindowPlacement {
            // 1216 by 799 with its frame, in the middle of 1920 by 1040.
            bounds: Some(bounds(352, 120, 1200, 760)),
            maximized: false,
        }
    );
}

#[test]
fn a_window_with_no_record_shrinks_to_fit_a_monitor_too_small_for_its_default_size() {
    for (primary, expected) in [
        // A 1920 by 1080 screen at 150 %: 1800 by 1140 physical pixels do not fit in its height.
        (monitor(0, 0, 1920, 1008, 1.5), bounds(52, 0, 1800, 969)),
        // A 1366 by 768 screen at 150 %: as wide as fits, and no lower than the least size.
        (monitor(0, 0, 1366, 720, 1.5), bounds(0, 0, 1350, 780)),
    ] {
        assert_eq!(
            WindowGeometry::default().placement(&desktop(&[primary])),
            WindowPlacement {
                bounds: Some(expected),
                maximized: false,
            },
            "{primary:?}"
        );
    }
}

#[test]
fn a_window_maximized_before_it_was_ever_normal_opens_maximized_as_the_first_time() {
    let geometry = WindowGeometry {
        normal: None,
        maximized: true,
    };

    assert_eq!(
        geometry.placement(&desktop(&[LAPTOP])),
        WindowPlacement {
            bounds: Some(bounds(352, 120, 1200, 760)),
            maximized: true,
        }
    );
}

#[test]
fn a_window_with_no_record_keeps_its_defaults_when_the_platform_tells_of_no_monitor() {
    assert_eq!(
        WindowGeometry::default().placement(&desktop(&[])),
        WindowPlacement {
            bounds: None,
            maximized: false,
        }
    );
}

#[test]
fn a_record_smaller_than_the_least_size_opens_at_the_least_size_in_the_same_place() {
    let external = monitor(1920, -200, 2560, 1400, 1.5);
    for (recorded_at, opens_at) in [
        (bounds(120, 80, 480, 320), bounds(120, 80, 800, 520)),
        (bounds(120, 80, 1100, 400), bounds(120, 80, 1100, 520)),
        (bounds(120, 80, 640, 700), bounds(120, 80, 800, 700)),
        // The least size in the physical pixels of the monitor the window is on.
        (bounds(2400, 100, 720, 480), bounds(2400, 100, 1200, 780)),
        // Astride two monitors, that of the one most of the window is on.
        (bounds(1800, 100, 720, 480), bounds(1800, 100, 1200, 780)),
        (bounds(1400, 100, 720, 480), bounds(1400, 100, 800, 520)),
    ] {
        assert_eq!(
            recorded(recorded_at, false).placement(&desktop(&[LAPTOP, external])),
            WindowPlacement {
                bounds: Some(opens_at),
                maximized: false,
            },
            "{recorded_at:?}"
        );
    }
}

#[test]
fn a_window_opens_where_it_was_when_the_platform_tells_of_no_monitor() {
    let normal = bounds(2400, 100, 1000, 700);

    assert_eq!(
        recorded(normal, false).placement(&desktop(&[])),
        WindowPlacement {
            bounds: Some(normal),
            maximized: false,
        }
    );
}
