//! Vertex for Windows: the web app in a native window, a tray icon, and the
//! desktop widgets (up to four) that only the desktop app has.
//!
//! Data never leaves the app window: it builds the widgets' feed from what the
//! signed-in person can already see and publishes it here; a widget only reads
//! that feed and sends back a few validated actions (see `widget.rs`).

#[cfg(windows)]
mod desktop_layer;
mod links;
mod menu;
mod settings;
mod widget;

use std::sync::{Mutex, MutexGuard};

use serde_json::Value;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::NewWindowResponse,
    AppHandle, Emitter, LogicalPosition, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

const MAIN: &str = "main";
/// Started by Windows at sign-in: stay in the tray.
const MINIMIZED_ARG: &str = "--minimized";

const FEED_EVENT: &str = "widget://feed";
const ACTION_EVENT: &str = "widget://action";
const VISIBLE_EVENT: &str = "widget://visible";
const SETTINGS_EVENT: &str = "widget://settings";
const KEYS_EVENT: &str = "widget://keys";

/// What is remembered of each window's place: all but whether it was visible (the tray, W and the app decide that).
fn window_state() -> StateFlags {
    StateFlags::all() & !StateFlags::VISIBLE
}

/// The latest feed, so a widget opened later gets it at once.
#[derive(Default)]
struct WidgetFeed(Mutex<Option<Value>>);

/// Which widgets there are and how each is set up, by window label.
struct WidgetSettings(Mutex<settings::Store>);

impl WidgetSettings {
    fn store(&self) -> Result<MutexGuard<'_, settings::Store>, String> {
        self.0.lock().map_err(|_| "settings lock poisoned".into())
    }

    fn labels(&self) -> Result<Vec<&'static str>, String> {
        Ok(self.store()?.labels())
    }

    /// Refused for a widget that was removed (its window may still ask).
    fn of(&self, label: &str) -> Result<settings::Settings, String> {
        let store = self.store()?;
        if store.labels().contains(&label) { Ok(store.get(label)) } else { Err(format!("there is no widget {label:?}")) }
    }
}

/* ── Commands (granted per window in capabilities/) ── */

/// App window → every widget: the person's today / tomorrow.
#[tauri::command]
fn widget_publish(app: AppHandle, state: State<'_, WidgetFeed>, feed: String) -> Result<(), String> {
    let value = widget::validate_feed(&feed)?;
    *state.0.lock().map_err(|_| "feed lock poisoned")? = Some(value.clone());
    // A label without a window is passed over; one that fails does not keep the feed from the others.
    let sent: Vec<_> = settings::LABELS.iter().map(|label| app.emit_to(*label, FEED_EVENT, &value)).collect();
    sent.into_iter().collect::<Result<(), _>>().map_err(|e| e.to_string())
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

/// Shows or hides the widgets, all together (toggles when `open` is not given). Returns whether they are now shown.
#[tauri::command]
async fn widget_toggle(app: AppHandle, open: Option<bool>) -> Result<bool, String> {
    toggle_widgets(&app, open)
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
    let state = app.state::<WidgetSettings>();
    let (now, count) = (state.of(window.label())?, state.labels()?.len());
    let boards = menu::boards(app.state::<WidgetFeed>().0.lock().map_err(|_| "feed lock poisoned")?.as_ref());
    let menu = menu::build(app, &menu::plan(window.label(), &now, &boards, offered_size(&window), count)).map_err(|e| e.to_string())?;
    window.popup_menu_at(&menu, LogicalPosition::new(x, y)).map_err(|e| e.to_string())
}

/// A choice in a widget's menu. Runs off the main thread, like the commands.
fn menu_choice(app: AppHandle, label: &'static str, choice: menu::Choice) {
    tauri::async_runtime::spawn(async move {
        let done = match choice {
            menu::Choice::Change(change) => match app.get_webview_window(label) {
                Some(w) => configure(&w, &change).map(|_| ()),
                None => Ok(()),
            },
            menu::Choice::Add(kind) => add_widget(&app, kind, label),
            menu::Choice::Remove => remove_widget(&app, label),
            menu::Choice::Keys => app.emit_to(label, KEYS_EVENT, ()).map_err(|e| e.to_string()),
            menu::Choice::Open => {
                show_main_window(&app);
                Ok(())
            }
            menu::Choice::Hide => set_widgets_visible(&app, false).map(|_| ()),
        };
        if let Err(why) = done {
            eprintln!("widget menu: {why}");
        }
    });
}

/// Applies a change to the window, remembers it and tells the page. The menu and the page both end here.
fn configure(w: &WebviewWindow, change: &settings::Change) -> Result<settings::Settings, String> {
    let _one_at_a_time = widget_lock()?;
    let state = w.state::<WidgetSettings>();
    let next = state.of(w.label())?.with(change)?;
    if let Some(size) = change.size {
        resize(w, size)?;
    }
    if change.mode.is_some() {
        set_layer(w, next.mode)?;
    }
    let saved = state.store()?.set(w.label(), next.clone());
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

/// One change to the widgets at a time: async commands run in parallel, and two interleaved layer
/// changes would leave a widget in a mix of both, or two openings make the same window twice.
/// Never taken on the main thread, which the work under it waits for.
fn widget_lock() -> Result<MutexGuard<'static, ()>, String> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().map_err(|_| "widget lock poisoned".into())
}

/// Above other windows, on the desktop, or like a normal window. Call it with the widget lock held.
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

/// A window's place on the screen.
fn area_of(w: &WebviewWindow) -> Option<widget::Area> {
    let (at, size) = (w.outer_position().ok()?, w.outer_size().ok()?);
    Some(widget::Area { x: at.x, y: at.y, width: size.width, height: size.height })
}

/// Makes a widget's window and shows it, in its layer. Call it with the widget lock held.
/// Where it was when Vertex last ran (window-state plugin) wins over the place picked here, except
/// for a widget that was just added: what is remembered under its label is from a removed one.
fn open_widget(app: &AppHandle, label: &str, added_from: Option<&str>) -> Result<WebviewWindow, String> {
    let text = |e: tauri::Error| e.to_string();
    let setup = app.state::<WidgetSettings>().of(label)?;
    let (width, height) = setup.kind.first_size().inner();
    let (min_width, min_height) = settings::Size::Small.inner();
    let mut builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App("desktop/widget.html".into()))
        .title(setup.kind.window_title())
        .inner_size(width, height)
        .min_inner_size(min_width, min_height)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .resizable(true)
        .visible(false);

    // Next to the widget it was added from, or else to any other; the first one goes to the top right of the main screen.
    let mut others: Vec<WebviewWindow> = settings::LABELS.iter().filter_map(|l| app.get_webview_window(l)).collect();
    others.sort_by_key(|w| Some(w.label()) != added_from);
    let monitor = match others.first() {
        Some(w) => w.current_monitor().map_err(text)?,
        None => None,
    };
    let monitor = monitor.or(app.primary_monitor().map_err(text)?);
    let mut place = None;
    if let Some(monitor) = monitor {
        let scale = monitor.scale_factor();
        let size = PhysicalSize::new((width * scale).round() as u32, (height * scale).round() as u32);
        let area = monitor.work_area();
        let screen = widget::Area { x: area.position.x, y: area.position.y, width: area.size.width, height: area.size.height };
        let taken: Vec<_> = others.iter().filter_map(area_of).collect();
        let (x, y) = widget::free_spot(size.width, size.height, &taken, screen).unwrap_or_else(|| {
            let x = f64::from(monitor.position().x) + f64::from(monitor.size().width) - (width + 28.0) * scale;
            (x.round() as i32, monitor.position().y + (72.0 * scale).round() as i32)
        });
        builder = builder.position(f64::from(x) / scale, f64::from(y) / scale);
        place = Some((PhysicalPosition::new(x, y), size));
    }

    let w = builder.build().map_err(text)?;
    if let (Some(_), Some((at, size))) = (added_from, place) {
        w.set_position(at).map_err(text)?;
        w.set_size(size).map_err(text)?;
    }
    w.show().map_err(text)?;
    set_layer(&w, setup.mode)?;
    Ok(w)
}

/// One more widget, next to the one it was added from and looking like it.
fn add_widget(app: &AppHandle, kind: settings::Kind, from: &str) -> Result<(), String> {
    let _one_at_a_time = widget_lock()?;
    let state = app.state::<WidgetSettings>();
    let (label, saved) = state.store()?.add(kind, from)?;
    match open_widget(app, label, Some(from)) {
        Ok(w) => {
            let _ = w.set_focus();
        }
        Err(why) => {
            if let Some(w) = app.get_webview_window(label) {
                close_widget(&w);
            }
            let _ = state.store()?.remove(label);
            return Err(why);
        }
    }
    remember_places(app);
    saved
}

/// Takes a widget away, with its settings. The last one is refused.
fn remove_widget(app: &AppHandle, label: &str) -> Result<(), String> {
    let _one_at_a_time = widget_lock()?;
    let saved = app.state::<WidgetSettings>().store()?.remove(label)?;
    if let Some(w) = app.get_webview_window(label) {
        close_widget(&w);
    }
    saved
}

/// Closes a widget's window for good (a plain close only hides it).
fn close_widget(w: &WebviewWindow) {
    let _ = on_desktop(w, false); // the desktop must not keep a window that is gone
    if let Err(why) = w.destroy() {
        eprintln!("widget {}: {why}", w.label());
    }
}

/// Writes down where the windows are, which otherwise happens only when Vertex quits. On the main
/// thread: the plugin holds a lock meanwhile that the main thread also takes when a window moves.
fn remember_places(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Err(why) = handle.save_window_state(window_state()) {
            eprintln!("window places: {why}");
        }
    });
}

fn toggle_widgets(app: &AppHandle, open: Option<bool>) -> Result<bool, String> {
    let windows = || settings::LABELS.iter().filter_map(|l| app.get_webview_window(l));
    let shown = windows().any(|w| w.is_visible().unwrap_or(false));
    let visible = set_widgets_visible(app, open.unwrap_or(!shown))?;
    // Toggled by the person (not reopened at start-up): ready for the keyboard at once.
    if visible && open.is_none() {
        if let Some(w) = windows().next() {
            let _ = w.set_focus();
        }
    }
    Ok(visible)
}

/// Shows or hides every widget. One that cannot be opened does not keep the others away.
fn set_widgets_visible(app: &AppHandle, visible: bool) -> Result<bool, String> {
    let _one_at_a_time = widget_lock()?;
    let mut shown = false;
    let mut failed = None;
    for label in app.state::<WidgetSettings>().labels()? {
        let done = match app.get_webview_window(label) {
            Some(w) => if visible { w.show() } else { w.hide() }.map_err(|e| e.to_string()),
            None if visible => open_widget(app, label, None).map(|_| ()),
            None => Ok(()), // nothing to hide: made when it is first shown, which also puts it in its place
        };
        match done {
            Ok(()) => shown |= visible,
            Err(why) => {
                eprintln!("widget {label}: {why}");
                failed = Some(why);
            }
        }
    }
    let _ = app.emit_to(MAIN, VISIBLE_EVENT, shown);
    match failed {
        Some(why) if !shown => Err(why),
        _ => Ok(shown),
    }
}

/* ── Tray ── */

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Vertex", true, None::<&str>)?;
    let widget = MenuItem::with_id(app, "widget", "Show / hide desktop widgets", true, None::<&str>)?;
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
                    let _ = toggle_widgets(&app, None);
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
                .with_state_flags(window_state())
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
            if let Some((label, choice)) = menu::choice(event.id().as_ref()) {
                menu_choice(app.clone(), label, choice);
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
                if window.label() == MAIN {
                    let _ = window.hide();
                    return;
                }
                // The widgets come and go together (W, tray). Off the main thread, like the commands.
                let app = window.app_handle().clone();
                tauri::async_runtime::spawn(async move {
                    let _ = set_widgets_visible(&app, false);
                });
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Vertex");
}
