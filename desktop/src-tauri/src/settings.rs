//! How each desktop widget is set up: position, board, colour, see-through and what it shows.
//! Kept by window label in `widgets.json` in the app's config folder. The right-click menu and
//! the widget's keys both go through the same checked `Change`.
//! Free of Tauri types so it can be unit tested on its own.

use std::collections::BTreeMap;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::widget::{check_id, Mode};

const FILE_VERSION: u32 = 1;
/// How solid the widget's background can be, in percent.
pub const OPACITIES: [u8; 3] = [100, 85, 70];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Colour {
    #[default]
    Teal,
    Blue,
    Purple,
    Amber,
}

/// Window sizes offered in the menu. The edges can still be dragged to any other size.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Size {
    Small,
    Medium,
    Large,
}

impl Size {
    pub const ALL: [Size; 3] = [Size::Small, Size::Medium, Size::Large];

    /// Width and height in logical pixels.
    pub fn inner(self) -> (f64, f64) {
        match self {
            Size::Small => (170.0, 170.0),
            Size::Medium => (356.0, 170.0),
            Size::Large => (356.0, 372.0),
        }
    }

    /// The offered size a window has now, if it has one of them (to the nearest pixel).
    pub fn of(width: f64, height: f64) -> Option<Size> {
        Size::ALL.into_iter().find(|s| {
            let (w, h) = s.inner();
            (w - width).abs() <= 1.0 && (h - height).abs() <= 1.0
        })
    }
}

/// The parts of the day the widget lists.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Show {
    pub focus: bool,
    pub schedule: bool,
    pub due: bool,
}

impl Default for Show {
    fn default() -> Self {
        Show { focus: true, schedule: true, due: true }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub mode: Mode,
    /// Only this board's items; None is every board.
    pub board: Option<String>,
    pub colour: Colour,
    pub opacity: u8,
    pub show: Show,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { mode: Mode::Top, board: None, colour: Colour::default(), opacity: OPACITIES[0], show: Show::default() }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ShowChange {
    pub focus: Option<bool>,
    pub schedule: Option<bool>,
    pub due: Option<bool>,
}

/// One change from the menu or the keyboard; what is left out stays as it is.
#[derive(Debug, Clone, PartialEq, Eq, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Change {
    pub size: Option<Size>,
    pub mode: Option<Mode>,
    /// A board id, or "" for every board.
    pub board: Option<String>,
    pub colour: Option<Colour>,
    pub opacity: Option<u8>,
    pub show: Option<ShowChange>,
}

impl Settings {
    fn check(self) -> Result<Self, String> {
        if let Some(board) = &self.board {
            check_id(board)?;
        }
        if !OPACITIES.contains(&self.opacity) {
            return Err(format!("opacity is one of {OPACITIES:?}, not {}", self.opacity));
        }
        if !(self.show.focus || self.show.schedule || self.show.due) {
            return Err("the widget has to show something".into());
        }
        Ok(self)
    }

    /// These settings with a change applied, or why the change is refused.
    pub fn with(&self, change: &Change) -> Result<Self, String> {
        let mut next = self.clone();
        if let Some(mode) = change.mode {
            next.mode = mode;
        }
        if let Some(board) = &change.board {
            next.board = Some(board.clone()).filter(|b| !b.is_empty());
        }
        if let Some(colour) = change.colour {
            next.colour = colour;
        }
        if let Some(opacity) = change.opacity {
            next.opacity = opacity;
        }
        if let Some(show) = change.show {
            next.show = Show {
                focus: show.focus.unwrap_or(next.show.focus),
                schedule: show.schedule.unwrap_or(next.show.schedule),
                due: show.due.unwrap_or(next.show.due),
            };
        }
        next.check()
    }
}

#[derive(Serialize, Deserialize)]
struct File {
    version: u32,
    widgets: BTreeMap<String, Settings>,
}

fn parse(text: &str) -> Result<BTreeMap<String, Settings>, String> {
    let file: File = serde_json::from_str(text).map_err(|e| e.to_string())?;
    if file.version != FILE_VERSION {
        return Err(format!("unknown version {}", file.version));
    }
    file.widgets.into_iter().map(|(label, s)| s.check().map(|s| (label, s))).collect()
}

/// `name.json` → `name.json.bad`
fn beside(path: &Path, ending: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(ending);
    name.into()
}

/// Every widget's settings, and the file they are kept in.
pub struct Store {
    path: PathBuf,
    widgets: BTreeMap<String, Settings>,
}

impl Store {
    /// Never fails: a file that cannot be used is set aside as `.bad`, and the defaults apply.
    pub fn load(path: PathBuf) -> Store {
        let widgets = match fs::read_to_string(&path) {
            Ok(text) => parse(&text).unwrap_or_else(|why| {
                eprintln!("{} is not usable ({why}); it is kept as .bad", path.display());
                let _ = fs::rename(&path, beside(&path, ".bad"));
                BTreeMap::new()
            }),
            Err(e) => {
                if e.kind() == ErrorKind::InvalidData {
                    let _ = fs::rename(&path, beside(&path, ".bad")); // not even text
                }
                BTreeMap::new()
            }
        };
        Store { path, widgets }
    }

    pub fn get(&self, label: &str) -> Settings {
        self.widgets.get(label).cloned().unwrap_or_default()
    }

    /// Applies at once; an error means only that it could not be written to disk.
    pub fn set(&mut self, label: &str, settings: Settings) -> Result<(), String> {
        self.widgets.insert(label.into(), settings);
        self.save().map_err(|e| format!("could not save {}: {e}", self.path.display()))
    }

    /// Written next to the file and then swapped in, so a crash never leaves half a file.
    fn save(&self) -> std::io::Result<()> {
        if let Some(folder) = self.path.parent() {
            fs::create_dir_all(folder)?;
        }
        let file = File { version: FILE_VERSION, widgets: self.widgets.clone() };
        let draft = beside(&self.path, ".tmp");
        fs::write(&draft, serde_json::to_string_pretty(&file)?)?;
        fs::rename(&draft, &self.path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn change(json: &str) -> Change {
        serde_json::from_str(json).unwrap()
    }

    /// A folder of its own for each test, removed at the end.
    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Folder {
            let dir = std::env::temp_dir().join(format!("vertex-settings-{name}-{}", std::process::id()));
            fs::create_dir_all(&dir).unwrap();
            Folder(dir)
        }
        fn file(&self) -> PathBuf {
            self.0.join("widgets.json")
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_change_touches_only_what_it_names() {
        let s = Settings::default().with(&change(r#"{"colour":"purple","opacity":85}"#)).unwrap();
        assert_eq!((s.colour, s.opacity, s.mode, s.show), (Colour::Purple, 85, Mode::Top, Show::default()));
        let s = s.with(&change(r#"{"board":"b-1","mode":"desktop","show":{"due":false}}"#)).unwrap();
        assert_eq!((s.colour, s.board.as_deref(), s.mode), (Colour::Purple, Some("b-1"), Mode::Desktop));
        assert_eq!(s.show, Show { focus: true, schedule: true, due: false });
        assert_eq!(s.with(&change(r#"{"board":""}"#)).unwrap().board, None, "an empty board is every board");
        assert_eq!(s.with(&change(r#"{"size":"small"}"#)).unwrap(), s, "the window keeps the size, not the settings");
    }

    #[test]
    fn refuses_what_it_does_not_know() {
        for bad in [r#"{"colour":"pink"}"#, r#"{"size":"huge"}"#, r#"{"mode":"fullscreen"}"#, r#"{"path":"C:/"}"#, r#"{"show":{"notes":true}}"#, r#"{"opacity":-5}"#] {
            assert!(serde_json::from_str::<Change>(bad).is_err(), "accepted {bad}");
        }
        let s = Settings::default();
        for bad in [r#"{"opacity":0}"#, r#"{"board":"../x"}"#, r#"{"show":{"focus":false,"schedule":false,"due":false}}"#] {
            assert!(s.with(&change(bad)).is_err(), "accepted {bad}");
        }
    }

    #[test]
    fn settings_survive_a_restart_for_each_window() {
        let dir = Folder::new("restart");
        let mut store = Store::load(dir.file());
        assert_eq!(store.get("widget"), Settings::default(), "no file yet");
        let s = Settings::default().with(&change(r#"{"colour":"amber","mode":"normal"}"#)).unwrap();
        store.set("widget", s.clone()).unwrap();
        store.set("widget-2", Settings::default()).unwrap();
        let again = Store::load(dir.file());
        assert_eq!((again.get("widget"), again.get("widget-2")), (s, Settings::default()));
        assert!(!beside(&dir.file(), ".tmp").exists(), "the draft was left behind");
    }

    #[test]
    fn a_damaged_file_is_set_aside_and_the_defaults_apply() {
        let dir = Folder::new("damaged");
        let damaged: [&[u8]; 5] = [
            b"{ half a fi",
            br#"{"version":2,"widgets":{}}"#,
            br#"{"version":1,"widgets":{"widget":{"opacity":3}}}"#,
            br#"{"version":1,"widgets":{"widget":{"colour":"pink"}}}"#,
            &[0xff, 0xfe, 0x00, 0xd8],
        ];
        for bytes in damaged {
            fs::write(dir.file(), bytes).unwrap();
            let mut store = Store::load(dir.file());
            assert_eq!(store.get("widget"), Settings::default());
            assert_eq!(fs::read(beside(&dir.file(), ".bad")).unwrap(), bytes, "the damaged file is not kept");
            store.set("widget", Settings::default()).unwrap();
            assert!(parse(&fs::read_to_string(dir.file()).unwrap()).is_ok(), "the new file is not usable");
        }
    }

    #[test]
    fn a_file_without_a_later_setting_keeps_the_rest() {
        let s = parse(r#"{"version":1,"widgets":{"widget":{"mode":"desktop"}}}"#).unwrap();
        assert_eq!(s["widget"], Settings { mode: Mode::Desktop, ..Settings::default() });
    }

    #[test]
    fn sizes_are_recognised_to_the_pixel() {
        assert_eq!(Size::of(170.0, 170.4), Some(Size::Small));
        assert_eq!(Size::of(356.0, 372.0), Some(Size::Large));
        assert_eq!(Size::of(340.0, 470.0), None);
    }
}
