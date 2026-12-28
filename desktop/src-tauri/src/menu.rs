//! The widget's right-click menu, a native Windows menu (the widget can be smaller than its menu).
//! What it holds is plain data (`plan`), and every choice is an id that `choice` reads back.

use serde_json::Value;
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Wry};

use super::settings::{Change, Colour, Kind, Settings, ShowChange, Size, LABELS, OPACITIES};
use super::widget::{check_id, Mode};

/// Tray and widget menu events arrive at the same listeners, without the window they came from:
/// a widget's ids are this, its label, and what was chosen (`w:widget-2:colour:blue`).
const PREFIX: &str = "w:";
const MAX_NAME_CHARS: usize = 48;

#[derive(Debug, Clone, PartialEq)]
pub enum Entry {
    Sub(&'static str, Vec<Entry>),
    Check { id: String, label: String, checked: bool, enabled: bool },
    Item { id: String, label: &'static str, enabled: bool },
    Line,
}

/// What a menu id asks for.
#[derive(Debug, Clone, PartialEq)]
pub enum Choice {
    Change(Change),
    Add(Kind),
    Remove,
    Keys,
    Open,
    Hide,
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

/// Everything the menu shows for the widget `label` with these settings and this size, one of `count`.
pub fn plan(label: &str, s: &Settings, boards: &[(String, String)], size: Option<Size>, count: usize) -> Vec<Entry> {
    let id = |what: &str| format!("{PREFIX}{label}:{what}");
    let check = |what: &str, value: &str, label: &str, checked: bool| Entry::Check { id: id(&format!("{what}:{value}")), label: label.into(), checked, enabled: true };
    let item = |what: &str, label: &'static str, enabled: bool| Entry::Item { id: id(what), label, enabled };

    let sizes = s.kind.sizes().iter().map(|v| {
        let (value, label) = match v {
            Size::Small => ("small", "Small"),
            Size::Medium => ("medium", "Medium"),
            Size::Large => ("large", "Large"),
        };
        check("size", value, label, size == Some(*v))
    });
    let colours = [(Colour::Teal, "teal", "Teal"), (Colour::Blue, "blue", "Blue"), (Colour::Purple, "purple", "Purple"), (Colour::Amber, "amber", "Amber")];
    let modes = [(Mode::Top, "top", "On top of other windows"), (Mode::Desktop, "desktop", "On the desktop"), (Mode::Normal, "normal", "Like a normal window")];

    let shown = [("focus", "Top 3", s.show.focus), ("schedule", "Schedule", s.show.schedule), ("due", "Due", s.show.due)];
    let only_one = shown.iter().filter(|(_, _, on)| *on).count() == 1;
    let show = shown.into_iter().map(|(part, label, on)| Entry::Check {
        id: id(&format!("show:{part}:{}", if on { "off" } else { "on" })),
        label: label.into(),
        checked: on,
        enabled: !(on && only_one), // something has to be shown
    });

    // A board that was deleted or left counts as every board, like in the widget itself.
    let chosen = s.board.as_deref().filter(|id| boards.iter().any(|(b, _)| b == id));
    let mut board_items = vec![check("board", "", "All boards", chosen.is_none())];
    if !boards.is_empty() {
        board_items.push(Entry::Line);
    }
    board_items.extend(boards.iter().map(|(id, name)| check("board", id, &menu_text(name), chosen == Some(id))));

    let add = Kind::ALL.into_iter().map(|k| item(&format!("add:{}", k.id()), k.name(), count < LABELS.len()));

    let mut menu = vec![Entry::Sub("Size", sizes.collect())];
    if s.kind == Kind::Day {
        menu.push(Entry::Sub("Show", show.collect()));
    }
    menu.extend([
        Entry::Sub("Board", board_items),
        Entry::Sub("Colour", colours.into_iter().map(|(v, id, l)| check("colour", id, l, s.colour == v)).collect()),
        Entry::Sub("Opacity", OPACITIES.into_iter().map(|v| check("opacity", &v.to_string(), &format!("{v}%"), s.opacity == v)).collect()),
        Entry::Sub("Position", modes.into_iter().map(|(v, id, l)| check("mode", id, l, s.mode == v)).collect()),
        Entry::Line,
        Entry::Sub("Add widget", add.collect()),
        item("remove", "Remove this widget", count > 1),
        Entry::Line,
        item("keys", "Keyboard shortcuts", true),
        item("open", "Open Vertex", true),
        item("hide", if count > 1 { "Hide all widgets" } else { "Hide widget" }, true),
    ]);
    menu
}

/// The widget and the choice behind a menu id; None for ids that are not a widget's.
pub fn choice(id: &str) -> Option<(&'static str, Choice)> {
    let (label, id) = id.strip_prefix(PREFIX)?.split_once(':')?;
    let label = LABELS.into_iter().find(|l| *l == label)?;
    let Some((what, value)) = id.split_once(':') else {
        let choice = match id {
            "remove" => Choice::Remove,
            "keys" => Choice::Keys,
            "open" => Choice::Open,
            "hide" => Choice::Hide,
            _ => return None,
        };
        return Some((label, choice));
    };
    let mut change = Change::default();
    match what {
        "add" => return Some((label, Choice::Add(parse(value)?))),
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
    Some((label, Choice::Change(change)))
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
                Entry::Item { id, label, enabled } => Box::new(MenuItem::with_id(app, id, label, *enabled, None::<&str>)?),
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

    fn of(kind: Kind) -> Settings {
        Settings { kind, ..Settings::default() }
    }

    #[test]
    fn every_choice_in_every_menu_does_something_for_that_widget() {
        for kind in Kind::ALL {
            for entry in flat(&plan("widget-3", &of(kind), &sample(), None, 3)) {
                let id = match entry {
                    Entry::Check { id, .. } | Entry::Item { id, .. } => id,
                    _ => continue,
                };
                let (label, chosen) = choice(&id).unwrap_or_else(|| panic!("{id} does nothing"));
                assert_eq!(label, "widget-3", "{id} is for another widget");
                if let Choice::Change(c) = chosen {
                    assert_ne!(c, Change::default(), "{id} changes nothing");
                    of(kind).with(&c).unwrap_or_else(|e| panic!("{id} is refused: {e}"));
                }
            }
        }
    }

    #[test]
    fn the_ticks_are_the_settings() {
        let s = Settings::default().with(&Change { board: Some("b-2".into()), colour: Some(Colour::Blue), opacity: Some(70), ..Change::default() }).unwrap();
        assert_eq!(ticked(&plan("widget", &s, &sample(), Some(Size::Medium), 1)),
            ["w:widget:size:medium", "w:widget:show:focus:off", "w:widget:show:schedule:off", "w:widget:show:due:off", "w:widget:board:b-2", "w:widget:colour:blue", "w:widget:opacity:70", "w:widget:mode:top"]);
    }

    #[test]
    fn only_a_day_widget_has_parts_to_show() {
        let has = |kind| plan("widget", &of(kind), &[], None, 1).iter().any(|e| matches!(e, Entry::Sub("Show", _)));
        assert_eq!(Kind::ALL.map(has), [false, false, false, true]);
    }

    #[test]
    fn a_board_that_is_gone_is_every_board() {
        let s = Settings { board: Some("gone".into()), ..Settings::default() };
        assert!(ticked(&plan("widget", &s, &sample(), None, 1)).contains(&"w:widget:board:".to_string()));
        assert_eq!(choice("w:widget:board:"), Some(("widget", Choice::Change(Change { board: Some(String::new()), ..Change::default() }))));
    }

    /// The ids that are there but cannot be chosen.
    fn locked(plan: &[Entry]) -> Vec<String> {
        flat(plan).into_iter().filter_map(|e| match e {
            Entry::Check { id, enabled: false, .. } | Entry::Item { id, enabled: false, .. } => Some(id),
            _ => None,
        }).collect()
    }

    #[test]
    fn the_last_part_and_the_last_widget_stay_and_four_are_enough() {
        let s = Settings { show: super::super::settings::Show { focus: false, schedule: true, due: false }, ..Settings::default() };
        assert_eq!(locked(&plan("widget", &s, &[], None, 1)), ["w:widget:show:schedule:off", "w:widget:remove"]);
        assert_eq!(locked(&plan("widget", &Settings::default(), &[], None, 2)), [""; 0]);
        assert_eq!(locked(&plan("widget-4", &Settings::default(), &[], None, 4)),
            ["w:widget-4:add:next", "w:widget-4:add:focus", "w:widget-4:add:due", "w:widget-4:add:day"]);
    }

    #[test]
    fn board_names_are_shown_as_written() {
        assert_eq!(menu_text("R&D\tteam"), "R&&D team");
        assert_eq!(menu_text(&"ş".repeat(60)).chars().count(), MAX_NAME_CHARS + 1);
    }

    #[test]
    fn ids_of_other_menus_and_damaged_ones_do_nothing() {
        for id in ["open", "widget", "quit", "w:", "w:open", "w:widget", "w:widget:quit", "w:widget-5:open", "w:main:hide", "w:widget:size:huge", "w:widget:mode:",
            "w:widget:show:notes:on", "w:widget:show:due", "w:widget:opacity:x", "w:widget:add:clock", "w:widget:add"] {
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
