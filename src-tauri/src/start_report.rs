//! Saying why gikli did not start, why a later launch did not reach the running one, or why gikli
//! runs on its own, where whoever launched it can read it.
//!
//! The release build is a GUI program on Windows, so a launch from a terminal or a shortcut has no
//! error output. What it says goes to the console of the process that launched it, when that one
//! has a console, and else into a dialog. A launch whose error output was redirected, a debug
//! build, and gikli on Linux and macOS write to the error output, as any program does.

use std::io::Write;

/// Says `message`, why gikli does not start, and ends the process with a failure.
pub fn say_and_exit(message: &str) -> ! {
    if !write(message) {
        #[cfg(windows)]
        windows::dialog(message);
    }
    std::process::exit(1);
}

/// Writes `message` to the error output, or else on Windows to the console of the process that
/// launched gikli. False when there is neither, so it still has to be shown, which only happens on
/// Windows.
pub fn write(message: &str) -> bool {
    #[cfg(windows)]
    if !windows::has_error_output() {
        return windows::write_to_parent_console(message).is_ok();
    }
    // An error output that fails, as a pipe nobody reads, leaves nothing else to do.
    let _ = writeln!(std::io::stderr(), "{message}");
    true
}

#[cfg(windows)]
mod windows {
    use std::fs::OpenOptions;
    use std::io;
    use std::os::windows::io::AsRawHandle;
    use std::ptr;

    use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
    use windows_sys::Win32::Storage::FileSystem::{FILE_TYPE_UNKNOWN, GetFileType};
    use windows_sys::Win32::System::Console::{
        ATTACH_PARENT_PROCESS, AttachConsole, FreeConsole, GetStdHandle, STD_ERROR_HANDLE,
        STD_INPUT_HANDLE, STD_OUTPUT_HANDLE, SetStdHandle, WriteConsoleW,
    };
    use windows_sys::Win32::UI::HiDpi::{
        DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MB_ICONERROR, MB_OK, MB_SETFOREGROUND, MessageBoxW,
    };

    /// Whether what this process writes to its error output goes anywhere.
    pub fn has_error_output() -> bool {
        // SAFETY: GetStdHandle takes no pointer, and GetFileType only asks about the handle,
        // whatever it holds.
        unsafe {
            let handle = GetStdHandle(STD_ERROR_HANDLE);
            !handle.is_null()
                && handle != INVALID_HANDLE_VALUE
                && GetFileType(handle) != FILE_TYPE_UNKNOWN
        }
    }

    /// Writes `message` to the console of the process that launched this one, and leaves that
    /// console again, so that closing it or Ctrl+C there does not end a gikli that goes on.
    pub fn write_to_parent_console(message: &str) -> io::Result<()> {
        const STANDARD: [u32; 3] = [STD_INPUT_HANDLE, STD_OUTPUT_HANDLE, STD_ERROR_HANDLE];
        // SAFETY: neither call takes a pointer.
        let before = STANDARD.map(|which| unsafe { GetStdHandle(which) });
        // SAFETY: AttachConsole takes no pointer. When it fails there is no console to open below.
        unsafe { AttachConsole(ATTACH_PARENT_PROCESS) };
        let written = write_to_console(message);
        // SAFETY: neither call takes a pointer. Attaching may have set the standard handles to the
        // console's, which leaving it closes: they go back to what they were.
        unsafe {
            FreeConsole();
            for (which, handle) in STANDARD.into_iter().zip(before) {
                SetStdHandle(which, handle);
            }
        }
        written
    }

    /// Writes `message` to the console this process is attached to.
    fn write_to_console(message: &str) -> io::Result<()> {
        let console = OpenOptions::new().write(true).open("CONOUT$")?;
        // The shell did not wait for gikli, so its prompt is already on the line.
        let text: Vec<u16> = format!("\r\n{message}\r\n").encode_utf16().collect();
        let length = u32::try_from(text.len()).map_err(io::Error::other)?;
        let mut taken = 0;
        // SAFETY: `text` holds `length` UTF-16 units, and `taken` lives through the call.
        let written = unsafe {
            WriteConsoleW(
                console.as_raw_handle(),
                text.as_ptr(),
                length,
                &mut taken,
                ptr::null(),
            )
        };
        if written == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    /// Shows `message` in an error dialog, and waits until the user closes it.
    pub fn dialog(message: &str) {
        let text: Vec<u16> = message.encode_utf16().chain([0]).collect();
        let title: Vec<u16> = "gikli".encode_utf16().chain([0]).collect();
        // SAFETY: both strings end in a null and live through the call, which has no owner window.
        unsafe {
            // Tauri says this only as it starts: without it the dialog of a launch that ends here
            // is stretched, and blurred, on a scaled screen.
            SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            MessageBoxW(
                ptr::null_mut(),
                text.as_ptr(),
                title.as_ptr(),
                MB_OK | MB_ICONERROR | MB_SETFOREGROUND,
            );
        }
    }
}
