//! Whether gikli may take the foreground from the other applications, and how its window shows
//! without taking it.

use std::ffi::OsString;

/// Whether gikli may take the foreground: always, except on Windows with `GIKLI_NO_ACTIVATE` at `1`.
/// The smoke test and the screenshots set it, so that the windows they open do not take the keys the
/// developer types elsewhere.
pub fn may_be_taken() -> bool {
    may_be_taken_with(std::env::var_os("GIKLI_NO_ACTIVATE"))
}

fn may_be_taken_with(gikli_no_activate: Option<OsString>) -> bool {
    !(cfg!(windows) && gikli_no_activate.is_some_and(|value| value == "1"))
}

/// Shows `window`, created hidden, behind every other window and without activating it, maximized if
/// `maximized`. Call it on the thread of the window. The user can activate it afterwards, as any other.
///
/// Neither half is enough alone. Windows gives the foreground to the first window a program shows,
/// even to one that cannot be activated (`WS_EX_NOACTIVATE`), unless it is shown with
/// `SW_SHOWNOACTIVATE`. And a game in full screen loses the foreground to any window that shows above
/// it, activated or not.
#[cfg(windows)]
pub fn show_behind(window: &tauri::WebviewWindow, maximized: bool) -> tauri::Result<()> {
    let handle = window.hwnd()?.0;
    // SAFETY: the window is open, as `window` holds it, and this is its thread.
    unsafe {
        let behind = windows::KeptBehind::new(handle);
        windows::show(handle);
        // tao did not see it show, and would hide it again at its next change: it is told here. What
        // it does to show the window changes nothing while the window is kept as it is.
        window.show()?;
        if maximized {
            // Once tao takes it as shown, which would otherwise maximize it in a way that activates it.
            windows::maximize(handle);
        }
        drop(behind);
    }
    Ok(())
}

/// Shows `window`. Only on Windows does gikli ever leave the foreground alone.
#[cfg(not(windows))]
pub fn show_behind(window: &tauri::WebviewWindow, _maximized: bool) -> tauri::Result<()> {
    window.show()
}

#[cfg(windows)]
mod windows {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GWL_STYLE, GetWindowPlacement, HWND_BOTTOM, STYLESTRUCT, SW_SHOWMINNOACTIVE,
        SW_SHOWNOACTIVATE, SWP_NOACTIVATE, SWP_NOZORDER, SetWindowPlacement, ShowWindow,
        WINDOWPLACEMENT, WINDOWPOS, WM_STYLECHANGING, WM_WINDOWPOSCHANGING, WPF_RESTORETOMAXIMIZED,
        WS_VISIBLE,
    };

    /// Tells this subclass apart from wry's, which has a procedure of its own.
    const SUBCLASS: usize = 1;

    /// A window that stays behind the others and, once shown, visible, while this lives: Windows asks
    /// it before each change, and it answers so.
    pub struct KeptBehind(HWND);

    impl KeptBehind {
        /// # Safety
        ///
        /// `window` is an open window of this thread.
        pub unsafe fn new(window: HWND) -> Self {
            // SAFETY: as above, and the procedure lives as long as the program. Best-effort: without
            // it the window shows all the same.
            unsafe { SetWindowSubclass(window, Some(stay_behind), SUBCLASS, 0) };
            Self(window)
        }
    }

    impl Drop for KeptBehind {
        fn drop(&mut self) {
            // SAFETY: it takes off what `new` put, and does nothing on a window that is gone.
            unsafe { RemoveWindowSubclass(self.0, Some(stay_behind), SUBCLASS) };
        }
    }

    unsafe extern "system" fn stay_behind(
        window: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _subclass: usize,
        _data: usize,
    ) -> LRESULT {
        if message == WM_WINDOWPOSCHANGING {
            // SAFETY: with this message Windows passes a WINDOWPOS the window may change.
            let position = unsafe { &mut *(lparam as *mut WINDOWPOS) };
            position.hwndInsertAfter = HWND_BOTTOM;
            position.flags = (position.flags | SWP_NOACTIVATE) & !SWP_NOZORDER;
        } else if message == WM_STYLECHANGING && wparam as i32 == GWL_STYLE {
            // SAFETY: with this message Windows passes a STYLESTRUCT the window may change.
            let style = unsafe { &mut *(lparam as *mut STYLESTRUCT) };
            style.styleNew |= style.styleOld & WS_VISIBLE;
        }
        // SAFETY: the message goes on to the procedures before this one.
        unsafe { DefSubclassProc(window, message, wparam, lparam) }
    }

    /// Shows `window` at the size and position it has.
    ///
    /// # Safety
    ///
    /// `window` is an open window.
    pub unsafe fn show(window: HWND) {
        // SAFETY: as above.
        unsafe { ShowWindow(window, SW_SHOWNOACTIVATE) };
    }

    /// Maximizes `window`, which shows, and keeps the size and position it has for when it is
    /// restored. `SW_MAXIMIZE` activates, so the window is minimized, which need not, and then
    /// restored to maximized.
    ///
    /// # Safety
    ///
    /// `window` is an open window.
    pub unsafe fn maximize(window: HWND) {
        let mut placement = WINDOWPLACEMENT {
            length: size_of::<WINDOWPLACEMENT>() as u32,
            ..Default::default()
        };
        // SAFETY: as above, and `placement` lives through both calls with its length set.
        // Best-effort: a window that cannot be maximized stays as it is.
        unsafe {
            if GetWindowPlacement(window, &mut placement) != 0 {
                placement.flags = WPF_RESTORETOMAXIMIZED;
                placement.showCmd = SW_SHOWMINNOACTIVE as u32;
                SetWindowPlacement(window, &placement);
                ShowWindow(window, SW_SHOWNOACTIVATE);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::may_be_taken_with;

    #[test]
    fn gikli_leaves_the_foreground_alone_on_windows_with_the_variable_at_1() {
        assert_eq!(may_be_taken_with(Some("1".into())), !cfg!(windows));
    }

    #[test]
    fn gikli_may_take_the_foreground_without_the_variable_or_with_any_other_value() {
        for value in [None, Some(""), Some("0"), Some("true"), Some("11")] {
            assert!(may_be_taken_with(value.map(Into::into)), "{value:?}");
        }
    }
}
