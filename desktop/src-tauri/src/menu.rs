//! The widget's right-click menu, a native Windows menu (the widget can be smaller than its menu).
//! What it holds is plain data (`plan`), and every choice is an id that `choice` reads back.

use serde_json::Value;
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Wry};

use super::settings::{Change, Colour, Settings, ShowChange, Size, OPACITIES};
use super::widget::{check_id, Mode};

/// Tray and widget menu events arrive at the same listeners: the widget's ids start with this.
const PREFIX: &str = "w:";
const MAX_NAME_CHARS: usize = 48;

#[derive(Debug, Clone, PartialEq)]
pub enum Entry {
    Sub(&'static str, Vec<Entry>),
    Check { id: String, label: String, checked: bool, enabled: bool },
    Item { id: String, label: &'static str },
    Line,
}

/// What a menu id asks for.
#[derive(Debug, Clone, PartialEq)]
pub enum Choice {
    Change(Change),
    Keys,
    Open,
    Hide,
}

fn check(what: &str, value: &str, label: impl Into<String>, checked: bool) -> Entry {
    Entry::Check { id: format!("{PREFIX}{what}:{value}"), label: label.into(), checked, enabled: true }
}

fn item(what: &str, label: &'static str) -> Entry {
    Entry::Item { id: format!("{PREFIX}{what}"), label }
}

/// A board's name as a menu shows it: "&" would underline the next letter, a tab would start a shortcut.
fn menu_text(name: &str) -> String {
    let mut text: String = name.chars().map(|c| if c.is_control() { ' ' } else { c }).take(MAX_NAME_CHARS).collect();
    if name.chars().count() > MAX_NAME_CHARS {
        text.push('…');
    }
    text.replace('&', "&&")
}

/// The boards the app window published: (id, name).
pub fn boards(feed: Option<&Value>) -> Vec<(String, String)> {
    let list = feed.and_then(|f| f.get("boards")).and_then(Value::as_array);
    list.into_iter()
        .flatten()
        .filter_map(|b| Some((b.get("id")?.as_str()?.to_owned(), b.get("name")?.as_str()?.to_owned())))
        .filter(|(id, _)| check_id(id).is_ok())
        .collect()
}

/// Everything the menu shows for a widget with these settings and this size.
pub fn plan(s: &Settings, boards: &[(String, String)], size: Option<Size>) -> Vec<Entry> {
    let sizes = [(Size::Small, "small", "Small"), (Size::Medium, "medium", "Medium"), (Size::Large, "large", "Large")];
    let colours = [(Colour::Teal, "teal", "Teal"), (Colour::Blue, "blue", "Blue"), (Colour::Purple, "purple", "Purple"), (Colour::Amber, "amber", "Amber")];
    let modes = [(Mode::Top, "top", "On top of other windows"), (Mode::Desktop, "desktop", "On the desktop"), (Mode::Normal, "normal", "Like a normal window")];

    let shown = [("focus", "Top 3", s.show.focus), ("schedule", "Schedule", s.show.schedule), ("due", "Due", s.show.due)];
    let only_one = shown.iter().filter(|(_, _, on)| *on).count() == 1;
    let show = shown
        .into_iter()
        .map(|(part, label, on)| Entry::Check {
            id: format!("{PREFIX}show:{part}:{}", if on { "off" } else { "on" }),
            label: label.into(),
            checked: on,
            enabled: !(on && only_one), // something has to be shown
        })
        .collect();

    // A board that was deleted or left counts as every board, like in the widget itself.
    let chosen = s.board.as_deref().filter(|id| boards.iter().any(|(b, _)| b == id));
    let mut board_items = vec![check("board", "", "All boards", chosen.is_none())];
    if !boards.is_empty() {
        board_items.push(Entry::Line);
    }
    board_items.extend(boards.iter().map(|(id, name)| check("board", id, menu_text(name), chosen == Some(id))));

    vec![
        Entry::Sub("Size", sizes.into_iter().map(|(v, id, l)| check("size", id, l, size == Some(v))).collect()),
        Entry::Sub("Show", show),
        Entry::Sub("Board", board_items),
        Entry::Sub("Colour", colours.into_iter().map(|(v, id, l)| check("colour", id, l, s.colour == v)).collect()),
        Entry::Sub("Opacity", OPACITIES.into_iter().map(|v| check("opacity", &v.to_string(), format!("{v}%"), s.opacity == v)).collect()),
        Entry::Sub("Position", modes.into_iter().map(|(v, id, l)| check("mode", id, l, s.mode == v)).collect()),
        Entry::Line,
        item("keys", "Keyboard shortcuts"),
        item("open", "Open Vertex"),
        item("hide", "Hide widget"),
    ]
}

/// The choice behind a menu id; None for ids that are not the widget's.
pub fn choice(id: &str) -> Option<Choice> {
    let id = id.strip_prefix(PREFIX)?;
    let Some((what, value)) = id.split_once(':') else {
        return match id {
            "keys" => Some(Choice::Keys),
            "open" => Some(Choice::Open),
            "hide" => Some(Choice::Hide),
            _ => None,
        };
    };
    let mut change = Change::default();
    match what {
        "size" => change.size = Some(parse(value)?),
        "mode" => change.mode = Some(parse(value)?),
        "colour" => change.colour = Some(parse(value)?),
        "opacity" => change.opacity = Some(value.parse().ok()?),
        "board" => change.board = Some(value.into()),
        "show" => {
            let (part, on) = value.split_once(':')?;
            let on = Some(on == "on");
            let mut show = ShowChange::default();
            match part {
                "focus" => show.focus = on,
                "schedule" => show.schedule = on,
                "due" => show.due = on,
                _ => return None,
            }
            change.show = Some(show);
        }
        _ => return None,
    }
    Some(Choice::Change(change))
}

/// A lowercase name as the matching enum value.
fn parse<T: serde::de::DeserializeOwned>(name: &str) -> Option<T> {
    serde_json::from_value(Value::String(name.into())).ok()
}

/// The native menu for a plan.
pub fn build(app: &AppHandle, plan: &[Entry]) -> tauri::Result<Menu<Wry>> {
    let items = items(app, plan)?;
    Menu::with_items(app, &refs(&items))
}

fn refs(items: &[Box<dyn IsMenuItem<Wry>>]) -> Vec<&dyn IsMenuItem<Wry>> {
    items.iter().map(|i| i.as_ref()).collect()
}

fn items(app: &AppHandle, plan: &[Entry]) -> tauri::Result<Vec<Box<dyn IsMenuItem<Wry>>>> {
    plan.iter()
        .map(|entry| -> tauri::Result<Box<dyn IsMenuItem<Wry>>> {
            Ok(match entry {
                Entry::Sub(label, inside) => Box::new(Submenu::with_items(app, label, true, &refs(&items(app, inside)?))?),
                Entry::Check { id, label, checked, enabled } => Box::new(CheckMenuItem::with_id(app, id, label, *enabled, *checked, None::<&str>)?),
                Entry::Item { id, label } => Box::new(MenuItem::with_id(app, id, label, true, None::<&str>)?),
                Entry::Line => Box::new(PredefinedMenuItem::separator(app)?),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample() -> Vec<(String, String)> {
        vec![("b-1".into(), "Finance".into()), ("b-2".into(), "R&D\tteam".into())]
    }

    /// Every entry, submenus included.
    fn flat(plan: &[Entry]) -> Vec<Entry> {
        plan.iter().flat_map(|e| if let Entry::Sub(_, inside) = e { flat(inside) } else { vec![e.clone()] }).collect()
    }

    fn ticked(plan: &[Entry]) -> Vec<String> {
        flat(plan).into_iter().filter_map(|e| if let Entry::Check { id, checked: true, .. } = e { Some(id) } else { None }).collect()
    }

    #[test]
    fn every_choice_in_the_menu_does_something() {
        for entry in flat(&plan(&Settings::default(), &sample(), None)) {
            let id = match entry {
                Entry::Check { id, .. } | Entry::Item { id, .. } => id,
                _ => continue,
            };
            match choice(&id).unwrap_or_else(|| panic!("{id} does nothing")) {
                Choice::Change(c) => {
                    assert_ne!(c, Change::default(), "{id} changes nothing");
                    Settings::default().with(&c).unwrap_or_else(|e| panic!("{id} is refused: {e}"));
                }
                other => assert!(matches!(other, Choice::Keys | Choice::Open | Choice::Hide)),
            }
        }
    }

    #[test]
    fn the_ticks_are_the_settings() {
        let s = Settings::default().with(&Change { board: Some("b-2".into()), colour: Some(Colour::Blue), opacity: Some(70), ..Change::default() }).unwrap();
        assert_eq!(ticked(&plan(&s, &sample(), Some(Size::Medium))),
            ["w:size:medium", "w:show:focus:off", "w:show:schedule:off", "w:show:due:off", "w:board:b-2", "w:colour:blue", "w:opacity:70", "w:mode:top"]);
    }

    #[test]
    fn a_board_that_is_gone_is_every_board() {
        let s = Settings { board: Some("gone".into()), ..Settings::default() };
        assert!(ticked(&plan(&s, &sample(), None)).contains(&"w:board:".to_string()));
        assert_eq!(choice("w:board:"), Some(Choice::Change(Change { board: Some(String::new()), ..Change::default() })));
    }

    #[test]
    fn the_last_part_cannot_be_hidden() {
        let s = Settings { show: super::super::settings::Show { focus: false, schedule: true, due: false }, ..Settings::default() };
        let locked: Vec<_> = flat(&plan(&s, &[], None)).into_iter().filter(|e| matches!(e, Entry::Check { enabled: false, .. })).collect();
        assert_eq!(locked, [Entry::Check { id: "w:show:schedule:off".into(), label: "Schedule".into(), checked: true, enabled: false }]);
    }

    #[test]
    fn board_names_are_shown_as_written() {
        assert_eq!(menu_text("R&D\tteam"), "R&&D team");
        assert_eq!(menu_text(&"ş".repeat(60)).chars().count(), MAX_NAME_CHARS + 1);
    }

    #[test]
    fn ids_of_other_menus_and_damaged_ones_do_nothing() {
        for id in ["open", "widget", "quit", "w:", "w:quit", "w:size:huge", "w:mode:", "w:show:notes:on", "w:show:due", "w:opacity:x"] {
            assert_eq!(choice(id), None, "{id}");
        }
    }

    #[test]
    fn boards_come_from_the_feed() {
        let feed = json!({ "boards": [{ "id": "b-1", "name": "Home" }, { "id": "../x", "name": "Bad" }, { "name": "No id" }, 7] });
        assert_eq!(boards(Some(&feed)), [("b-1".to_string(), "Home".to_string())]);
        assert!(boards(Some(&json!({ "signedIn": false }))).is_empty() && boards(None).is_empty());
    }
}
