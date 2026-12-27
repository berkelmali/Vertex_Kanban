//! Links in the app window (task descriptions, comments) open in the person's own browser.
//!
//! The text can come from other people, so only plain web addresses are handed to Windows:
//! any other scheme could start a program.

use tauri::Url;

fn is_web_address(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https") && url.username().is_empty() && url.password().is_none()
}

/// Opens a web address in the default browser; anything else is ignored.
pub fn open(url: &Url) {
    if !is_web_address(url) {
        return;
    }
    let address = url.as_str().to_owned();
    // Off the main thread: Windows may take a moment to start the browser.
    std::thread::spawn(move || shell_open(&address));
}

#[cfg(windows)]
fn shell_open(address: &str) {
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};
    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(reserved: *mut c_void, model: u32) -> i32;
        fn CoUninitialize();
    }
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(hwnd: *mut c_void, verb: *const u16, file: *const u16, args: *const u16, dir: *const u16, show: i32) -> isize;
    }
    const COINIT_APARTMENTTHREADED: u32 = 0x2;
    const COINIT_DISABLE_OLE1DDE: u32 = 0x4;
    const SW_SHOWNORMAL: i32 = 1;
    let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
    let (verb, file) = (wide("open"), wide(address));
    // SAFETY: NUL-terminated strings that outlive the call; COM is set up and left on this thread only.
    unsafe {
        let com = CoInitializeEx(null_mut(), COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        ShellExecuteW(null_mut(), verb.as_ptr(), file.as_ptr(), null(), null(), SW_SHOWNORMAL);
        if com >= 0 {
            CoUninitialize();
        }
    }
}

#[cfg(not(windows))]
fn shell_open(_: &str) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_web_addresses_are_opened() {
        let ok = |s: &str| is_web_address(&Url::parse(s).unwrap());
        assert!(ok("https://example.com/a?b=1#c"));
        assert!(ok("http://localhost:3000/"));
        for s in [
            "file:///C:/Windows/System32/calc.exe",
            "ms-settings:privacy",
            "javascript:alert(1)",
            "data:text/html,x",
            "about:blank",
            "mailto:a@b.test",
            "https://bank.test@evil.test/",
            "https://user:pass@evil.test/",
        ] {
            assert!(!ok(s), "{s}");
        }
    }
}
