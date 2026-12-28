//! Vertex for Windows: the web app in a native window, a tray icon, and the
//! Today / Tomorrow desktop widget that only the desktop app has.
//!
//! Data never leaves the app window: it builds the widget's feed from what the
//! signed-in person can already see and publishes it here; the widget only reads
//! that feed and sends back a few validated actions (see `widget.rs`).

#[cfg(windows)]
mod desktop_layer;
mod links;
mod menu;
mod settings;
mod widget;

use std::sync::Mutex;

use serde_json::Value;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::NewWindowResponse,
    AppHandle, Emitter, LogicalPosition, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_window_state::StateFlags;

const MAIN: &str = "main";
const WIDGET: &str = "widget";
/// Started by Windows at sign-in: stay in the tray.
const MINIMIZED_ARG: &str = "--minimized";

const FEED_EVENT: &str = "widget://feed";
const ACTION_EVENT: &str = "widget://action";
const VISIBLE_EVENT: &str = "widget://visible";
const SETTINGS_EVENT: &str = "widget://settings";
const KEYS_EVENT: &str = "widget://keys";

/// The latest feed, so a widget opened later gets it at once.
#[derive(Default)]
struct WidgetFeed(Mutex<Option<Value>>);

/// How each widget is set up, by window label.
struct WidgetSettings(Mutex<settings::Store>);

impl WidgetSettings {
    fn of(&self, label: &str) -> Result<settings::Settings, String> {
        Ok(self.0.lock().map_err(|_| "settings lock poisoned")?.get(label))
    }
}

/* ── Commands (granted per window in capabilities/) ── */

/// App window → widget: the person's today / tomorrow.
#[tauri::command]
fn widget_publish(app: AppHandle, state: State<'_, WidgetFeed>, feed: String) -> Result<(), String> {
    let value = widget::validate_feed(&feed)?;
    *state.0.lock().map_err(|_| "feed lock poisoned")? = Some(value.clone());
    app.emit_to(WIDGET, FEED_EVENT, value).map_err(|e| e.to_string())
}

/// Widget → its current feed (None until the app window has published one).
#[tauri::command]
fn widget_feed(state: State<'_, WidgetFeed>) -> Result<Option<Value>, String> {
    Ok(state.0.lock().map_err(|_| "feed lock poisoned")?.clone())
}

// Commands that create, show or move windows are async: a synchronous command runs on
// the main thread, and creating a WebView2 window there deadlocks the app on Windows.

/// Widget → app window: tick a block or a Top 3 item, add a task, open a task, open the app.
#[tauri::command]
async fn widget_action(app: AppHandle, action: widget::Action) -> Result<(), String> {
    action.validate()?;
    if action.shows_main() {
        show_main_window(&app);
    }
    app.emit_to(MAIN, ACTION_EVENT, &action).map_err(|e| e.to_string())
}

/// Shows or hides the widget (toggles when `open` is not given). Returns whether it is now shown.
#[tauri::command]
async fn widget_toggle(app: AppHandle, open: Option<bool>) -> Result<bool, String> {
    toggle_widget(&app, open)
}

/// Widget → how it is set up.
#[tauri::command]
fn widget_settings(window: WebviewWindow, state: State<'_, WidgetSettings>) -> Result<settings::Settings, String> {
    state.of(window.label())
}

/// Widget → change how it is set up: size, position, board, colour, opacity, what it shows.
#[tauri::command]
async fn widget_configure(window: WebviewWindow, change: settings::Change) -> Result<settings::Settings, String> {
    configure(&window, &change)
}

/// Widget → its menu, at this point of the window. Returns once the menu is closed.
#[tauri::command]
async fn widget_menu(window: WebviewWindow, x: f64, y: f64) -> Result<(), String> {
    let app = window.app_handle();
    let now = app.state::<WidgetSettings>().of(window.label())?;
    let boards = menu::boards(app.state::<WidgetFeed>().0.lock().map_err(|_| "feed lock poisoned")?.as_ref());
    let menu = menu::build(app, &menu::plan(&now, &boards, offered_size(&window))).map_err(|e| e.to_string())?;
    window.popup_menu_at(&menu, LogicalPosition::new(x, y)).map_err(|e| e.to_string())
}

/// A choice in a widget's menu. Runs off the main thread, like the commands.
fn menu_choice(app: AppHandle, choice: menu::Choice) {
    tauri::async_runtime::spawn(async move {
        let done = match choice {
            menu::Choice::Change(change) => match app.get_webview_window(WIDGET) {
                Some(w) => configure(&w, &change).map(|_| ()),
                None => Ok(()),
            },
            menu::Choice::Keys => app.emit_to(WIDGET, KEYS_EVENT, ()).map_err(|e| e.to_string()),
            menu::Choice::Open => {
                show_main_window(&app);
                Ok(())
            }
            menu::Choice::Hide => set_widget_visible(&app, false).map(|_| ()),
        };
        if let Err(why) = done {
            eprintln!("widget menu: {why}");
        }
    });
}

/// Applies a change to the window, remembers it and tells the page. The menu and the page both end here.
fn configure(w: &WebviewWindow, change: &settings::Change) -> Result<settings::Settings, String> {
    let _one_at_a_time = LAYER_LOCK.lock().map_err(|_| "layer lock poisoned")?;
    let state = w.state::<WidgetSettings>();
    let next = state.of(w.label())?.with(change)?;
    if let Some(size) = change.size {
        resize(w, size)?;
    }
    if change.mode.is_some() {
        set_layer(w, next.mode)?;
    }
    let saved = state.0.lock().map_err(|_| "settings lock poisoned")?.set(w.label(), next.clone());
    w.emit_to(w.label(), SETTINGS_EVENT, &next).map_err(|e| e.to_string())?;
    saved.map(|_| next)
}

/// The menu size the window has now, if any.
fn offered_size(w: &WebviewWindow) -> Option<settings::Size> {
    let size = w.inner_size().ok()?.to_logical::<f64>(w.scale_factor().ok()?);
    settings::Size::of(size.width, size.height)
}

/// One of the menu's sizes, moved just enough to stay on its screen.
fn resize(w: &WebviewWindow, size: settings::Size) -> Result<(), String> {
    let text = |e: tauri::Error| e.to_string();
    let scale = w.scale_factor().map_err(text)?;
    let (width, height) = size.inner();
    let new = PhysicalSize::new((width * scale).round() as u32, (height * scale).round() as u32);
    let at = w.outer_position().map_err(text)?;
    if let Some(monitor) = w.current_monitor().map_err(text)? {
        let area = monitor.work_area();
        let x = widget::keep_inside(at.x, new.width, area.position.x, area.size.width);
        let y = widget::keep_inside(at.y, new.height, area.position.y, area.size.height);
        if (x, y) != (at.x, at.y) {
            w.set_position(PhysicalPosition::new(x, y)).map_err(text)?;
        }
    }
    w.set_size(new).map_err(text)
}

/// One change at a time: async commands run in parallel, and two interleaved layer
/// changes would leave the widget in a mix of both.
static LAYER_LOCK: Mutex<()> = Mutex::new(());

/// Above other windows, on the desktop, or like a normal window. Call it with LAYER_LOCK held.
fn set_layer(w: &WebviewWindow, mode: widget::Mode) -> Result<(), String> {
    let (top, bottom) = mode.layers();
    // Off the desktop first: an owned window follows its owner's layer.
    on_desktop(w, false)?;
    // tao's flags: "always on bottom" also keeps the widget down when it is clicked.
    // Clear both before setting one (tao handles only one of the two at a time).
    w.set_always_on_bottom(false).map_err(|e| e.to_string())?;
    w.set_always_on_top(false).map_err(|e| e.to_string())?;
    if top {
        w.set_always_on_top(true).map_err(|e| e.to_string())?;
    }
    if bottom {
        w.set_always_on_bottom(true).map_err(|e| e.to_string())?;
    }
    if mode.on_desktop() {
        on_desktop(w, true)?;
    }
    settle_layer(w, mode)
}

/// Puts the widget on the desktop (it stays there through Win+D) or takes it off.
#[cfg(windows)]
fn on_desktop(w: &WebviewWindow, on: bool) -> Result<(), String> {
    let hwnd = w.hwnd().map_err(|e| e.to_string())?.0 as *mut std::ffi::c_void;
    if on {
        desktop_layer::enter(hwnd)
    } else {
        desktop_layer::leave(hwnd);
        Ok(())
    }
}

#[cfg(not(windows))]
fn on_desktop(_: &WebviewWindow, _: bool) -> Result<(), String> {
    Ok(())
}

/// Puts the window in its layer now and for certain. tao sends its z-order changes to
/// Windows asynchronously (SWP_ASYNCWINDOWPOS), and Windows can leave such a request
/// pending or drop it when another follows; the widget then stays in the wrong layer while
/// tao believes otherwise. A synchronous call from this (non-UI) thread settles it.
#[cfg(windows)]
fn settle_layer(w: &WebviewWindow, mode: widget::Mode) -> Result<(), String> {
    use std::ffi::c_void;
    #[link(name = "user32")]
    extern "system" {
        fn SetWindowPos(hwnd: *mut c_void, insert_after: isize, x: i32, y: i32, cx: i32, cy: i32, flags: u32) -> i32;
    }
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_NOOWNERZORDER: u32 = 0x0200;
    let hwnd = w.hwnd().map_err(|e| e.to_string())?.0 as *mut c_void;
    let flags = SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOOWNERZORDER;
    // SAFETY: hwnd is this live window's handle; only its z-order changes.
    let ok = unsafe { SetWindowPos(hwnd, mode.insert_after(), 0, 0, 0, 0, flags) };
    if ok == 0 {
        Err(format!("could not move the widget to the {mode:?} layer"))
    } else {
        Ok(())
    }
}

#[cfg(not(windows))]
fn settle_layer(_: &WebviewWindow, _: widget::Mode) -> Result<(), String> {
    Ok(())
}

/* ── Windows ── */

/// The app window, as tauri.conf.json describes it ("create": false leaves making it to us).
/// A link that asks for a new window goes to the person's browser instead.
fn create_main_window(app: &tauri::App) -> tauri::Result<()> {
    let config = app.config().app.windows.iter().find(|w| w.label == MAIN).expect("tauri.conf.json has the main window");
    WebviewWindowBuilder::from_config(app, config)?
        .on_new_window(|url, _| {
            links::open(&url);
            NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
}

fn show_main_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// The widget window, created on first use (top-right of the main screen).
fn widget_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(w) = app.get_webview_window(WIDGET) {
        return Ok(w);
    }
    let (width, height) = settings::Size::Large.inner();
    let (min_width, min_height) = settings::Size::Small.inner();
    let mut builder = WebviewWindowBuilder::new(app, WIDGET, WebviewUrl::App("desktop/widget.html".into()))
        .title("Vertex · Today & Tomorrow")
        .inner_size(width, height)
        .min_inner_size(min_width, min_height)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .resizable(true)
        .visible(false);
    if let Ok(Some(monitor)) = app.primary_monitor() {
        // Saved positions (window-state plugin) win over this first-run default.
        let scale = monitor.scale_factor();
        let area = monitor.size();
        let x = area.width as f64 - (width + 28.0) * scale;
        let y = 72.0 * scale;
        builder = builder.position(x / scale, y / scale);
    }
    builder.build()
}

fn toggle_widget(app: &AppHandle, open: Option<bool>) -> Result<bool, String> {
    let shown = app.get_webview_window(WIDGET).map(|w| w.is_visible().unwrap_or(false)).unwrap_or(false);
    let visible = set_widget_visible(app, open.unwrap_or(!shown))?;
    // Toggled by the person (not reopened at start-up): ready for the keyboard at once.
    if visible && open.is_none() {
        if let Some(w) = app.get_webview_window(WIDGET) {
            let _ = w.set_focus();
        }
    }
    Ok(visible)
}

fn set_widget_visible(app: &AppHandle, visible: bool) -> Result<bool, String> {
    let new = app.get_webview_window(WIDGET).is_none();
    if new && !visible {
        return Ok(false); // nothing to hide: made when it is first shown, which also puts it in its place
    }
    let w = widget_window(app).map_err(|e| e.to_string())?;
    if visible {
        w.show().map_err(|e| e.to_string())?;
        if new {
            // Where it was when Vertex last ran.
            let _one_at_a_time = LAYER_LOCK.lock().map_err(|_| "layer lock poisoned")?;
            set_layer(&w, app.state::<WidgetSettings>().of(WIDGET)?.mode)?;
        }
    } else {
        w.hide().map_err(|e| e.to_string())?;
    }
    let _ = app.emit_to(MAIN, VISIBLE_EVENT, visible);
    Ok(visible)
}

/* ── Tray ── */

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Vertex", true, None::<&str>)?;
    let widget = MenuItem::with_id(app, "widget", "Show / hide desktop widget", true, None::<&str>)?;
    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(app, "autostart", "Start with Windows", true, autostart_on, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Vertex", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &open,
            &widget,
            &PredefinedMenuItem::separator(app)?,
            &autostart,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;

    let autostart_item = autostart.clone();
    let mut tray = TrayIconBuilder::with_id("vertex")
        .tooltip("Vertex")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "open" => show_main_window(app),
            "widget" => {
                // Off the main thread, for the same reason the commands are async.
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = toggle_widget(&app, None);
                });
            }
            "autostart" => {
                let launcher = app.autolaunch();
                let enable = !launcher.is_enabled().unwrap_or(false);
                let result = if enable { launcher.enable() } else { launcher.disable() };
                let now = launcher.is_enabled().unwrap_or(result.is_ok() && enable);
                let _ = autostart_item.set_checked(now);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // First: a second launch focuses the running app instead of opening another.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main_window(app)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![MINIMIZED_ARG])))
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .build(),
        )
        .manage(WidgetFeed::default())
        .invoke_handler(tauri::generate_handler![
            widget_publish,
            widget_feed,
            widget_action,
            widget_toggle,
            widget_settings,
            widget_configure,
            widget_menu
        ])
        .on_menu_event(|app, event| {
            if let Some(choice) = menu::choice(event.id().as_ref()) {
                menu_choice(app.clone(), choice);
            }
        })
        .setup(|app| {
            let file = app.path().app_config_dir()?.join("widgets.json");
            app.manage(WidgetSettings(Mutex::new(settings::Store::load(file))));
            create_main_window(app)?;
            build_tray(app)?;
            let minimized = std::env::args().any(|a| a == MINIMIZED_ARG);
            if !minimized {
                show_main_window(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing hides: Vertex keeps running in the tray (Quit is in the tray menu).
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                if window.label() == WIDGET {
                    let _ = window.app_handle().emit_to(MAIN, VISIBLE_EVENT, false);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Vertex");
}
