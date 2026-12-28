//! Which desktop widgets there are, and how each is set up: position, board, colour, see-through and what it shows.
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
/// The widgets' window labels, so at most this many. The first is the one from before there were
/// several: its place on the screen is remembered under this name.
pub const LABELS: [&str; 4] = ["widget", "widget-2", "widget-3", "widget-4"];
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

/// What a widget is for. Chosen when it is added; it stays that way.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// The one thing up next.
    Next,
    /// Today's Top 3.
    Focus,
    /// What is overdue or due today.
    Due,
    /// The whole day: tabs, Top 3, schedule, due and quick add.
    #[default]
    Day,
}

impl Kind {
    pub const ALL: [Kind; 4] = [Kind::Next, Kind::Focus, Kind::Due, Kind::Day];

    /// As it is written in ids and in the file.
    pub fn id(self) -> &'static str {
        match self {
            Kind::Next => "next",
            Kind::Focus => "focus",
            Kind::Due => "due",
            Kind::Day => "day",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Kind::Next => "Up next",
            Kind::Focus => "Top 3",
            Kind::Due => "Due",
            Kind::Day => "Day",
        }
    }

    pub fn window_title(self) -> &'static str {
        match self {
            Kind::Next => "Vertex · Up next",
            Kind::Focus => "Vertex · Top 3",
            Kind::Due => "Vertex · Due",
            Kind::Day => "Vertex · Today & Tomorrow",
        }
    }

    /// The sizes its menu offers.
    pub fn sizes(self) -> &'static [Size] {
        match self {
            Kind::Next | Kind::Focus => &[Size::Small, Size::Medium],
            Kind::Due | Kind::Day => &[Size::Medium, Size::Large],
        }
    }

    /// The size it has when it is added.
    pub fn first_size(self) -> Size {
        match self {
            Kind::Next | Kind::Focus => Size::Small,
            Kind::Due => Size::Medium,
            Kind::Day => Size::Large,
        }
    }
}

/// The parts of the day a Day widget lists.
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
    pub kind: Kind,
    pub mode: Mode,
    /// Only this board's items; None is every board.
    pub board: Option<String>,
    pub colour: Colour,
    pub opacity: u8,
    pub show: Show,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { kind: Kind::Day, mode: Mode::Top, board: None, colour: Colour::default(), opacity: OPACITIES[0], show: Show::default() }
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
        if let Some(size) = change.size.filter(|s| !self.kind.sizes().contains(s)) {
            return Err(format!("a {} widget is not offered {size:?}", self.kind.name()));
        }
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
    file.widgets.into_iter().filter(|(label, _)| LABELS.contains(&label.as_str())).map(|(label, s)| s.check().map(|s| (label, s))).collect()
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

    /// The widgets there are, in the order they get their labels. There is always one: the Day widget to begin with.
    pub fn labels(&self) -> Vec<&'static str> {
        let there: Vec<_> = LABELS.into_iter().filter(|l| self.widgets.contains_key(*l)).collect();
        if there.is_empty() { vec![LABELS[0]] } else { there }
    }

    /// One more widget, looking like the one it was added from. Its label, and why it could not be written to disk.
    pub fn add(&mut self, kind: Kind, like: &str) -> Result<(&'static str, Result<(), String>), String> {
        let there = self.labels();
        let label = LABELS.into_iter().find(|l| !there.contains(l)).ok_or_else(|| format!("there can be {} widgets", LABELS.len()))?;
        for l in there {
            self.widgets.entry(l.into()).or_default(); // the first one may never have been changed
        }
        let Settings { mode, colour, opacity, .. } = self.get(like);
        Ok((label, self.set(label, Settings { kind, mode, colour, opacity, ..Settings::default() })))
    }

    /// Forgets a widget. The last one stays: without it there would be no menu to add another from.
    pub fn remove(&mut self, label: &str) -> Result<Result<(), String>, String> {
        let there = self.labels();
        if !there.contains(&label) {
            return Err(format!("there is no widget {label:?}"));
        }
        if there.len() == 1 {
            return Err("the last widget can only be hidden".into());
        }
        self.widgets.remove(label);
        Ok(self.saved())
    }

    /// Applies at once; an error means only that it could not be written to disk.
    pub fn set(&mut self, label: &str, settings: Settings) -> Result<(), String> {
        self.widgets.insert(label.into(), settings);
        self.saved()
    }

    fn saved(&self) -> Result<(), String> {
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
        assert_eq!(s.with(&change(r#"{"size":"medium"}"#)).unwrap(), s, "the window keeps the size, not the settings");
    }

    #[test]
    fn refuses_what_it_does_not_know() {
        for bad in [r#"{"colour":"pink"}"#, r#"{"size":"huge"}"#, r#"{"mode":"fullscreen"}"#, r#"{"path":"C:/"}"#, r#"{"show":{"notes":true}}"#, r#"{"opacity":-5}"#, r#"{"kind":"due"}"#] {
            assert!(serde_json::from_str::<Change>(bad).is_err(), "accepted {bad}");
        }
        let s = Settings::default();
        assert!(s.with(&change(r#"{"size":"small"}"#)).is_err(), "a Day widget is medium or large");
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
    fn a_widget_from_before_there_were_kinds_is_a_day_widget() {
        let dir = Folder::new("before");
        fs::write(dir.file(), r#"{"version":1,"widgets":{"widget":{"colour":"blue"}}}"#).unwrap();
        let store = Store::load(dir.file());
        assert_eq!((store.labels(), store.get("widget").kind, store.get("widget").colour), (vec!["widget"], Kind::Day, Colour::Blue));
        // Labels nobody uses do not count as widgets.
        fs::write(dir.file(), r#"{"version":1,"widgets":{"main":{},"widget-9":{}}}"#).unwrap();
        assert_eq!(Store::load(dir.file()).labels(), ["widget"]);
    }

    #[test]
    fn up_to_four_widgets_each_its_own() {
        let dir = Folder::new("four");
        let mut store = Store::load(dir.file());
        assert_eq!(store.labels(), ["widget"], "there is one to begin with");
        store.set("widget", Settings::default().with(&change(r#"{"colour":"amber","opacity":85,"board":"b-1","mode":"desktop"}"#)).unwrap()).unwrap();
        for (kind, label) in [(Kind::Next, "widget-2"), (Kind::Focus, "widget-3"), (Kind::Due, "widget-4")] {
            assert_eq!(store.add(kind, "widget").unwrap(), (label, Ok(())));
        }
        assert!(store.add(Kind::Day, "widget").is_err(), "a fifth widget");
        let s = store.get("widget-2");
        assert_eq!((s.kind, s.colour, s.opacity, s.mode, s.board), (Kind::Next, Colour::Amber, 85, Mode::Desktop, None), "it looks like the one it was added from");
        let again = Store::load(dir.file());
        assert_eq!((again.labels(), again.get("widget-4").kind), (LABELS.to_vec(), Kind::Due));
    }

    #[test]
    fn a_removed_widget_leaves_its_place_but_the_last_one_stays() {
        let dir = Folder::new("remove");
        let mut store = Store::load(dir.file());
        assert!(store.remove("widget").is_err(), "the only widget was removed");
        store.add(Kind::Next, "widget").unwrap().1.unwrap(); // the first one was never changed: it has to stay
        assert_eq!(Store::load(dir.file()).labels(), ["widget", "widget-2"]);
        assert!(store.remove("widget-3").is_err(), "removed one that is not there");
        store.remove("widget").unwrap().unwrap();
        assert_eq!(Store::load(dir.file()).labels(), ["widget-2"], "the first one can go too");
        assert!(store.remove("widget-2").is_err());
        assert_eq!(store.add(Kind::Due, "widget-2").unwrap().0, "widget");
        assert_eq!(store.get("widget"), Settings { kind: Kind::Due, ..Settings::default() }, "it kept something of the one before");
    }

    #[test]
    fn kinds_are_written_as_their_ids_and_start_at_a_size_they_offer() {
        for kind in Kind::ALL {
            assert_eq!(serde_json::to_value(kind).unwrap(), kind.id());
            assert!(kind.sizes().contains(&kind.first_size()));
        }
    }

    #[test]
    fn sizes_are_recognised_to_the_pixel() {
        assert_eq!(Size::of(170.0, 170.4), Some(Size::Small));
        assert_eq!(Size::of(356.0, 372.0), Some(Size::Large));
        assert_eq!(Size::of(340.0, 470.0), None);
    }
}
