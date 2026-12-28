//! Rules for what passes between the app window and the desktop widget.
//! Kept free of Tauri types so it can be unit tested on its own.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Largest feed the app window may publish (two days of tasks fit easily).
pub const MAX_FEED_BYTES: usize = 256 * 1024;
/// Feed layout version the widget understands.
pub const FEED_VERSION: u64 = 1;
/// Longest line the widget's quick add may send (the app's own field has the same limit).
pub const MAX_QUICK_ADD_CHARS: usize = 240;

/// Longest title a Top 3 tick may name (it is only compared, never stored).
pub const MAX_TITLE_CHARS: usize = 1000;

/// Checks a feed published by the app window: bounded size, JSON object, known version.
pub fn validate_feed(raw: &str) -> Result<Value, String> {
    if raw.len() > MAX_FEED_BYTES {
        return Err(format!("feed is {} bytes, the limit is {MAX_FEED_BYTES}", raw.len()));
    }
    let value: Value = serde_json::from_str(raw).map_err(|e| format!("feed is not JSON: {e}"))?;
    match value.get("version").and_then(Value::as_u64) {
        Some(FEED_VERSION) if value.is_object() => Ok(value),
        Some(v) => Err(format!("unknown feed version {v}")),
        None => Err("feed has no version".into()),
    }
}

/// What the widget may ask the app window to do.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Action {
    /// Tick or untick a time block in the person's own day plan.
    ToggleBlock {
        date: String,
        #[serde(rename = "blockId")]
        block_id: String,
        done: bool,
    },
    /// Tick or untick a Top 3 item in the person's own day plan; `title` is what the widget showed there.
    ToggleFocus { date: String, slot: u8, title: String, done: bool },
    /// Add a task to the person's own board, from one line of text; `day` is its due date unless the text has one.
    QuickAdd {
        #[serde(rename = "requestId")]
        request_id: String,
        day: String,
        text: String,
    },
    /// Bring the app forward with this task open.
    OpenTask {
        #[serde(rename = "taskId")]
        task_id: String,
    },
    /// Bring the app forward. (A struct variant: serde ignores deny_unknown_fields on unit variants.)
    OpenApp {},
}

impl Action {
    pub fn validate(&self) -> Result<(), String> {
        match self {
            Action::ToggleBlock { date, block_id, .. } => {
                if !is_day(date) {
                    return Err(format!("not a YYYY-MM-DD date: {date:?}"));
                }
                check_id(block_id)
            }
            Action::ToggleFocus { date, slot, title, .. } => {
                if !is_day(date) {
                    return Err(format!("not a YYYY-MM-DD date: {date:?}"));
                }
                if *slot > 2 {
                    return Err(format!("the Top 3 has no slot {slot}"));
                }
                if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
                    return Err("a Top 3 tick names the item's title".into());
                }
                Ok(())
            }
            Action::QuickAdd { request_id, day, text } => {
                if !is_day(day) {
                    return Err(format!("not a YYYY-MM-DD date: {day:?}"));
                }
                if text.trim().is_empty() {
                    return Err("nothing to add".into());
                }
                if text.chars().count() > MAX_QUICK_ADD_CHARS || text.chars().any(char::is_control) {
                    return Err("quick add takes one line of up to 240 characters".into());
                }
                check_id(request_id)
            }
            Action::OpenTask { task_id } => check_id(task_id),
            Action::OpenApp {} => Ok(()),
        }
    }

    /// Actions that should bring the app window to the front.
    pub fn shows_main(&self) -> bool {
        matches!(self, Action::OpenTask { .. } | Action::OpenApp {})
    }
}

fn is_day(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

/// Ids are UUIDs or Firestore ids: short, letters, digits, '-' and '_'.
pub fn check_id(id: &str) -> Result<(), String> {
    let ok = !id.is_empty()
        && id.len() <= 128
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok { Ok(()) } else { Err(format!("not an id: {id:?}")) }
}

/// Where the widget sits relative to other windows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Above other windows.
    #[default]
    Top,
    /// Behind other windows, like a desktop gadget.
    Desktop,
    /// An ordinary window.
    Normal,
}

impl Mode {
    /// (always on top, always on bottom)
    pub fn layers(self) -> (bool, bool) {
        match self {
            Mode::Top => (true, false),
            Mode::Desktop => (false, true),
            Mode::Normal => (false, false),
        }
    }

    /// Whether the widget belongs to the desktop (shown with it on Win+D), like a gadget.
    pub fn on_desktop(self) -> bool {
        self == Mode::Desktop
    }

    /// The Win32 `SetWindowPos` insert-after handle that puts a window in this layer.
    pub fn insert_after(self) -> isize {
        match self {
            Mode::Top => HWND_TOPMOST,
            Mode::Desktop => HWND_BOTTOM,
            Mode::Normal => HWND_NOTOPMOST,
        }
    }
}

/// Where a window of this length starts so that it ends on the screen: moved as little as
/// possible, and never past the screen's own start (one axis, in physical pixels).
pub fn keep_inside(at: i32, length: u32, screen_at: i32, screen_length: u32) -> i32 {
    let last = i64::from(screen_at) + i64::from(screen_length) - i64::from(length);
    i64::from(at).min(last).max(i64::from(screen_at)) as i32
}

/// A window or a screen, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

impl Area {
    fn right(&self) -> i32 {
        self.x + self.width as i32
    }
    fn bottom(&self) -> i32 {
        self.y + self.height as i32
    }
    fn covers(&self, other: &Area) -> bool {
        self.x < other.right() && other.x < self.right() && self.y < other.bottom() && other.y < self.bottom()
    }
    fn holds(&self, other: &Area) -> bool {
        other.x >= self.x && other.right() <= self.right() && other.y >= self.y && other.bottom() <= self.bottom()
    }
}

/// Where a new widget of this size goes: next to a widget that is there (the first of `taken` is asked
/// first), on the screen and covering none. If there is no such place, just off the first one.
pub fn free_spot(width: u32, height: u32, taken: &[Area], screen: Area) -> Option<(i32, i32)> {
    let (w, h) = (width as i32, height as i32);
    let next_to = |t: &Area| [(t.right() - w, t.bottom()), (t.x - w, t.y), (t.right(), t.y), (t.right() - w, t.y - h)];
    let free = taken.iter().flat_map(next_to).find(|&(x, y)| {
        let spot = Area { x, y, width, height };
        screen.holds(&spot) && !taken.iter().any(|t| t.covers(&spot))
    });
    free.or_else(|| taken.first().map(|t| (keep_inside(t.x - 32, width, screen.x, screen.width), keep_inside(t.y + 32, height, screen.y, screen.height))))
}

// Values from WinUser.h.
pub const HWND_TOPMOST: isize = -1;
pub const HWND_NOTOPMOST: isize = -2;
pub const HWND_BOTTOM: isize = 1;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_a_versioned_feed() {
        let v = validate_feed(r#"{"version":1,"signedIn":false,"days":[]}"#).unwrap();
        assert_eq!(v["signedIn"], false);
    }

    #[test]
    fn rejects_bad_feeds() {
        assert!(validate_feed("not json").is_err());
        assert!(validate_feed("[1,2]").is_err(), "arrays are not feeds");
        assert!(validate_feed(r#"{"days":[]}"#).is_err(), "missing version");
        assert!(validate_feed(r#"{"version":2}"#).is_err(), "future version");
        let huge = format!(r#"{{"version":1,"pad":"{}"}}"#, "x".repeat(MAX_FEED_BYTES));
        assert!(validate_feed(&huge).unwrap_err().contains("limit"));
    }

    #[test]
    fn parses_widget_actions() {
        let a: Action = serde_json::from_str(r#"{"kind":"toggle-block","date":"2026-12-07","blockId":"b-1","done":true}"#).unwrap();
        assert_eq!(a, Action::ToggleBlock { date: "2026-12-07".into(), block_id: "b-1".into(), done: true });
        assert!(a.validate().is_ok());
        assert!(!a.shows_main());

        let o: Action = serde_json::from_str(r#"{"kind":"open-task","taskId":"abc_DEF-123"}"#).unwrap();
        assert!(o.validate().is_ok() && o.shows_main());
        let app: Action = serde_json::from_str(r#"{"kind":"open-app"}"#).unwrap();
        assert!(app.validate().is_ok() && app.shows_main());
    }

    #[test]
    fn a_top_3_tick_names_its_day_slot_and_title() {
        let a: Action = serde_json::from_str(r#"{"kind":"toggle-focus","date":"2026-12-07","slot":2,"title":"Ship it","done":true}"#).unwrap();
        assert!(a.validate().is_ok() && !a.shows_main());
        let tick = |date: &str, slot: u8, title: &str| Action::ToggleFocus { date: date.into(), slot, title: title.into(), done: true }.validate();
        assert!(tick("2026-12-07", 0, &"ş".repeat(1000)).is_ok());
        assert!(tick("today", 0, "x").is_err());
        assert!(tick("2026-12-07", 3, "x").is_err());
        assert!(tick("2026-12-07", 0, "").is_err());
        assert!(tick("2026-12-07", 0, &"x".repeat(1001)).is_err());
        assert!(serde_json::from_str::<Action>(r#"{"kind":"toggle-focus","date":"2026-12-07","slot":-1,"title":"x","done":true}"#).is_err());
    }

    #[test]
    fn rejects_unknown_or_malformed_actions() {
        assert!(serde_json::from_str::<Action>(r#"{"kind":"delete-everything"}"#).is_err());
        assert!(serde_json::from_str::<Action>(r#"{"kind":"open-app","extra":1}"#).is_err());
        let bad_date = Action::ToggleBlock { date: "07.12.2026".into(), block_id: "b".into(), done: true };
        assert!(bad_date.validate().is_err());
        for id in ["", "../etc", "a b", "<script>", &"x".repeat(129)] {
            assert!(Action::OpenTask { task_id: id.to_string() }.validate().is_err(), "accepted {id:?}");
        }
    }

    #[test]
    fn quick_add_is_one_bounded_line() {
        let add = |id: &str, day: &str, text: &str| Action::QuickAdd { request_id: id.into(), day: day.into(), text: text.into() }.validate();
        let a: Action = serde_json::from_str(r#"{"kind":"quick-add","requestId":"r-1","day":"2026-12-24","text":"Call the bank !high"}"#).unwrap();
        assert!(a.validate().is_ok());
        assert!(!a.shows_main(), "adding from the widget must not bring the app forward");
        assert!(add("r", "2026-12-24", &"ş".repeat(240)).is_ok(), "the limit counts characters, not bytes");
        assert!(add("r", "2026-12-24", &"x".repeat(241)).is_err());
        assert!(add("r", "2026-12-24", "  ").is_err());
        assert!(add("r", "2026-12-24", "two\nlines").is_err());
        assert!(add("r", "tomorrow", "x").is_err());
        assert!(add("", "2026-12-24", "x").is_err());
    }

    #[test]
    fn a_growing_widget_stays_on_its_screen() {
        assert_eq!(keep_inside(100, 356, 0, 1920), 100, "nothing to do");
        assert_eq!(keep_inside(1722, 356, 0, 1920), 1564, "grown past the right edge");
        assert_eq!(keep_inside(-20, 170, 0, 1920), 0);
        assert_eq!(keep_inside(-300, 356, -1920, 1920), -356, "a screen left of the main one");
        assert_eq!(keep_inside(10, 900, 0, 700), 0, "larger than the screen");
    }

    #[test]
    fn a_new_widget_goes_next_to_the_others_and_covers_none() {
        let screen = Area { x: 0, y: 0, width: 1920, height: 1040 };
        let day = Area { x: 1536, y: 72, width: 356, height: 372 };
        assert_eq!(free_spot(170, 170, &[], screen), None, "nothing to go next to");
        assert_eq!(free_spot(170, 170, &[day], screen), Some((1722, 444)), "below, at its right edge");
        // Three more: each on the screen, none over another.
        let mut taken = vec![day];
        for (width, height) in [(170, 170), (356, 170), (356, 372)] {
            let (x, y) = free_spot(width, height, &taken, screen).unwrap();
            let new = Area { x, y, width, height };
            assert!(screen.holds(&new) && !taken.iter().any(|t| t.covers(&new)), "{new:?} over {taken:?}");
            taken.push(new);
        }
        // At the bottom left there is room to the right only, or above.
        assert_eq!(free_spot(356, 170, &[Area { x: 0, y: 870, width: 170, height: 170 }], screen), Some((170, 870)));
        // A screen that is full: still on it, and not exactly over the first.
        assert_eq!(free_spot(356, 372, &[Area { x: 0, y: 0, width: 400, height: 400 }], Area { x: 0, y: 0, width: 420, height: 420 }), Some((0, 32)));
    }

    #[test]
    fn modes_map_to_window_layers() {
        assert_eq!(Mode::Top.layers(), (true, false));
        assert_eq!(Mode::Desktop.layers(), (false, true));
        assert_eq!(Mode::Normal.layers(), (false, false));
        assert_eq!(serde_json::from_str::<Mode>(r#""desktop""#).unwrap(), Mode::Desktop);
        assert!(serde_json::from_str::<Mode>(r#""fullscreen""#).is_err());
    }

    #[test]
    fn modes_map_to_win32_z_order() {
        assert_eq!(Mode::Top.insert_after(), -1, "HWND_TOPMOST");
        assert_eq!(Mode::Desktop.insert_after(), 1, "HWND_BOTTOM");
        assert_eq!(Mode::Normal.insert_after(), -2, "HWND_NOTOPMOST");
    }

    #[test]
    fn only_desktop_mode_belongs_to_the_desktop() {
        assert!(Mode::Desktop.on_desktop());
        assert!(!Mode::Top.on_desktop());
        assert!(!Mode::Normal.on_desktop());
    }
}
