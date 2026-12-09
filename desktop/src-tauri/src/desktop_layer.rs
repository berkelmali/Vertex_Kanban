//! "On the desktop" for the widget on Windows: it belongs to the desktop, like a gadget.
//!
//! The widget is owned by the desktop window (Progman). Windows keeps an owned window above
//! its owner, so when Win+D / Show desktop brings the desktop forward the widget comes with it
//! and stays clickable, and an owned window is left out of the taskbar and Alt+Tab. tao's
//! "always on bottom" keeps it just above the desktop when it is clicked; `HWND_BOTTOM` puts an
//! owned window right above its owner, never below it.
//!
//! Show desktop can end with the widget above other windows, so a foreground hook puts it back
//! down whenever a window comes forward. The same hook ties it to the new desktop window if
//! Explorer has restarted.

use std::ffi::c_void;
use std::ptr::null_mut;
use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::Once;

type Hwnd = *mut c_void;
type WinEventProc = unsafe extern "system" fn(*mut c_void, u32, Hwnd, i32, i32, u32, u32);

#[link(name = "user32")]
extern "system" {
    fn FindWindowW(class: *const u16, title: *const u16) -> Hwnd;
    fn GetWindow(hwnd: Hwnd, cmd: u32) -> Hwnd;
    fn IsWindow(hwnd: Hwnd) -> i32;
    fn SetWindowLongPtrW(hwnd: Hwnd, index: i32, value: isize) -> isize;
    fn SetWindowPos(hwnd: Hwnd, insert_after: isize, x: i32, y: i32, cx: i32, cy: i32, flags: u32) -> i32;
    fn SetWinEventHook(min: u32, max: u32, module: *mut c_void, callback: WinEventProc, pid: u32, tid: u32, flags: u32) -> *mut c_void;
    fn GetMessageW(msg: *mut c_void, hwnd: Hwnd, min: u32, max: u32) -> i32;
}

const GWLP_HWNDPARENT: i32 = -8; // for a top-level window: its owner
const GW_OWNER: u32 = 4;
const EVENT_SYSTEM_FOREGROUND: u32 = 0x0003;
const WINEVENT_OUTOFCONTEXT: u32 = 0x0000;
const SWP_NOSIZE: u32 = 0x0001;
const SWP_NOMOVE: u32 = 0x0002;
const SWP_NOACTIVATE: u32 = 0x0010;
const SWP_NOOWNERZORDER: u32 = 0x0200;
const SINK: u32 = SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOOWNERZORDER;

/// The widget while it is on the desktop; 0 otherwise.
static ON_DESKTOP: AtomicIsize = AtomicIsize::new(0);
static WATCH: Once = Once::new();

fn desktop_window() -> Hwnd {
    let class: Vec<u16> = "Progman\0".encode_utf16().collect();
    // SAFETY: a NUL-terminated class name and no title.
    unsafe { FindWindowW(class.as_ptr(), std::ptr::null()) }
}

/// Owned by the current desktop window, right above it.
fn tie(hwnd: Hwnd, desktop: Hwnd) {
    // SAFETY: hwnd is a live window of this process; only its owner and z-order change.
    unsafe {
        if GetWindow(hwnd, GW_OWNER) != desktop {
            SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, desktop as isize);
        }
        SetWindowPos(hwnd, super::widget::HWND_BOTTOM, 0, 0, 0, 0, SINK);
    }
}

/// Puts the widget on the desktop, and keeps it there until `leave`.
pub fn enter(hwnd: Hwnd) -> Result<(), String> {
    let desktop = desktop_window();
    if desktop.is_null() {
        return Err("the desktop window was not found (is Explorer running?)".into());
    }
    ON_DESKTOP.store(hwnd as isize, Ordering::SeqCst);
    tie(hwnd, desktop);
    WATCH.call_once(|| {
        std::thread::spawn(watch_foreground);
    });
    Ok(())
}

/// Takes the widget off the desktop: an ordinary, unowned window again.
pub fn leave(hwnd: Hwnd) {
    let _ = ON_DESKTOP.compare_exchange(hwnd as isize, 0, Ordering::SeqCst, Ordering::SeqCst);
    // SAFETY: hwnd is a live window of this process; an owner of 0 means none.
    unsafe {
        if !GetWindow(hwnd, GW_OWNER).is_null() {
            SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
        }
    }
}

/// Runs on its own thread: out-of-context WinEvent callbacks arrive while it waits for messages.
fn watch_foreground() {
    // SAFETY: plain Win32 calls; the hook lives as long as the thread, the thread as long as the app.
    unsafe {
        let hook = SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            null_mut(),
            on_foreground,
            0,
            0,
            WINEVENT_OUTOFCONTEXT,
        );
        if hook.is_null() {
            return;
        }
        let mut msg = [0usize; 8]; // room for a MSG
        while GetMessageW(msg.as_mut_ptr().cast(), null_mut(), 0, 0) > 0 {}
    }
}

/// Another window came forward (or the desktop did): back down, onto the current desktop.
unsafe extern "system" fn on_foreground(_: *mut c_void, _: u32, _: Hwnd, _: i32, _: i32, _: u32, _: u32) {
    let widget = ON_DESKTOP.load(Ordering::SeqCst) as Hwnd;
    if widget.is_null() || IsWindow(widget) == 0 {
        return;
    }
    let desktop = desktop_window();
    if !desktop.is_null() {
        tie(widget, desktop);
    }
}
