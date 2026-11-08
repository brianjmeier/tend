//! A drawn grid: a `role=grid` with one tab stop that arrows move, a sticky first column holding
//! each row's title with what is drawn beside it, its press and its ⋯ menu, column labels with what
//! is drawn beside them, and every cell through the catalog. Under 640 px each row stacks into a
//! step track. It renders only what the grid carries and reads no plan setting.

use std::collections::BTreeMap;
use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{BoardPath, Data, Dot, resolve};
pub use tend_wire::next::Grid as GridView;
use tend_wire::next::{Chip, GridColumn, GridRow, Press, Subject, View, WorkState};

use super::Show;
use super::press::{Refusal, glyph_path, use_presses};
use crate::face::dot_name;
use crate::kit::menu::{Item, Menu, Section};
use crate::kit::tip::{Shows, Tip};

/// A cell by row and column, `(0, 0)` the first: where the one tab stop sits.
pub type Cell = (usize, usize);

/// Keys that move the tab stop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Move {
    Up,
    Down,
    Left,
    Right,
    RowStart,
    RowEnd,
}

impl Move {
    pub fn of(key: &Key) -> Option<Move> {
        Some(match key {
            Key::ArrowUp => Move::Up,
            Key::ArrowDown => Move::Down,
            Key::ArrowLeft => Move::Left,
            Key::ArrowRight => Move::Right,
            Key::Home => Move::RowStart,
            Key::End => Move::RowEnd,
            _ => return None,
        })
    }
}

/// The tab stop after `step` from `at` in a grid of `rows` by `columns`; it stops at the edges.
pub fn moved((row, column): Cell, step: Move, rows: usize, columns: usize) -> Cell {
    let (last_row, last_column) = (rows.saturating_sub(1), columns.saturating_sub(1));
    match step {
        Move::Up => (row.saturating_sub(1), column),
        Move::Down => ((row + 1).min(last_row), column),
        Move::Left => (row, column.saturating_sub(1)),
        Move::Right => (row, (column + 1).min(last_column)),
        Move::RowStart => (row, 0),
        Move::RowEnd => (row, last_column),
    }
}

#[component]
pub fn Grid(grid: GridView, #[props(default)] corner: String) -> Element {
    let data = use_context::<Signal<Data>>();
    let mut stop = use_signal(|| (0, 0));
    let mut mounted = use_signal(BTreeMap::<Cell, Rc<MountedData>>::new);
    let GridView { columns, rows } = grid;
    let (row_count, column_count) = (rows.len(), columns.len());
    let steps: Vec<String> = columns.iter().map(|column| column.label.clone()).collect();
    rsx! {
        div {
            role: "grid",
            aria_rowcount: "{row_count + 1}",
            aria_colcount: "{column_count + 1}",
            style: "--grid-columns: {column_count}",
            onkeydown: move |event| {
                if let Some(step) = Move::of(&event.key()) {
                    event.prevent_default();
                    let next = moved(stop(), step, row_count, column_count);
                    stop.set(next);
                    if let Some(cell) = mounted.peek().get(&next).cloned() {
                        spawn(async move {
                            let _ = cell.set_focus(true).await;
                        });
                    }
                }
            },
            div { role: "row", "data-grid-head": "",
                div { role: "columnheader", "data-corner": "",
                    if corner.is_empty() {
                        span { class: "sr-only", "Row" }
                    } else {
                        "{corner}"
                    }
                }
                for (at, GridColumn { label, beside }) in columns.into_iter().enumerate() {
                    div { key: "{at}", role: "columnheader", "data-column": "",
                        span { "data-label": "", "{label}" }
                        for view in beside { Show { key: "{view:?}", view } }
                    }
                }
            }
            for (r, GridRow { header, beside, cells, press, menu }) in rows.into_iter().enumerate() {
                div { key: "{r}", role: "row", "data-grid-row": "",
                    div { role: "rowheader", "data-row-head": "",
                        Tip { words: header.clone(), keys: None, shows: Shows::WhenCut,
                            press: {
                                let header = header.clone();
                                move |tipped: Vec<Attribute>| rsx! { span { "data-title": "", ..tipped, "{header}" } }
                            },
                        }
                        span { "data-beside": "",
                            for view in beside { span { "data-beside-mark": "", Show { view } } }
                        }
                        if let Some(press) = press {
                            span { "data-row-press": "", Show { view: View::Press(press) } }
                        }
                        if !menu.is_empty() {
                            RowMenu { row: header.clone(), menu }
                        }
                    }
                    for (c, look, view) in cells.into_iter().enumerate().map(|(c, view)| (c, look_of(&view, &data.read()), view)) {
                        div {
                            key: "{c}",
                            role: "gridcell",
                            "data-cell": look,
                            tabindex: if stop() == (r, c) { "0" } else { "-1" },
                            onfocus: move |_| stop.set((r, c)),
                            onmounted: move |event| {
                                mounted.write().insert((r, c), event.data());
                            },
                            CellEntry { view, step: steps.get(c).cloned().unwrap_or_default() }
                        }
                    }
                }
            }
        }
    }
}

/// How a cell reads at a glance: a wash when it needs the person, muted when it is past or to come.
fn look_of(view: &View, data: &Data) -> &'static str {
    match view {
        View::Chip(Chip { state: WorkState::Done { .. } }) => "done",
        View::Chip(Chip { state: WorkState::Idle | WorkState::Waits { .. } }) => "wait",
        View::Face(face) => match data.agents.iter().find(|agent| agent.session == face.session).map(|agent| resolve(&agent.state).dot) {
            Some(Dot::You) => "you",
            Some(Dot::Stall) => "stall",
            Some(Dot::None) | None => "work",
        },
        _ => "",
    }
}

/// A cell's one entry. A holder's face comes with what it is doing and its name, and opens its board;
/// a cell nothing has reached yet is a dot. Only a phone's row says its step, having no column head.
#[component]
fn CellEntry(view: View, step: String) -> Element {
    let data = use_context::<Signal<Data>>();
    let path = try_use_context::<Signal<BoardPath>>();
    match view {
        View::Chip(Chip { state: WorkState::Idle }) => rsx! { span { "data-view": "chip", "·" } },
        View::Chip(Chip { state }) => rsx! { span { "data-view": "chip", {resolve(&state).word} } },
        View::Face(face) => {
            let holder = data.read().agents.iter().find(|agent| agent.session == face.session).map(|agent| {
                let resolved = resolve(&agent.state);
                let word = if resolved.dot == Dot::You { "asked you".to_owned() } else { resolved.word };
                (word, agent.callsign.clone(), dot_name(resolved.dot))
            });
            let session = face.session.clone();
            rsx! {
                button {
                    r#type: "button",
                    "data-holder": "",
                    onclick: move |_| {
                        if let Some(mut path) = path {
                            path.write().open(Subject::Agent(session.clone()));
                        }
                    },
                    Show { view: View::Face(face) }
                    if let Some((word, callsign, dot)) = holder {
                        span { "data-holder-words": "",
                            span { "data-holder-step": "", "{step}" }
                            span { "data-dot": dot, "{word}" }
                            small { "{callsign}" }
                        }
                    }
                }
            }
        }
        view => rsx! { Show { view } },
    }
}

/// A row's ⋯: what else the row offers, each a press that goes to the daemon for the board it sits
/// on and answers its refusal in the daemon's words.
#[component]
fn RowMenu(row: String, menu: Vec<Press>) -> Element {
    let presses = use_presses();
    let items = menu.iter().map(|press| Item::new(press.label.clone(), press.glyph.map(glyph_path))).collect();
    rsx! {
        span { "data-row-menu": "",
            Menu {
                label: format!("More for {row}"),
                sections: vec![Section::verbs(items)],
                disabled: presses.unready(),
                busy: presses.busy(),
                on_pick: {
                    let presses = presses.clone();
                    move |at: usize| {
                        if let Some(press) = menu.get(at).cloned() {
                            presses.press(press);
                        }
                    }
                },
            }
        }
        Refusal { pressing: presses.pressing }
    }
}

#[component]
pub fn ShowGrid(entry: GridView) -> Element {
    rsx! {
        div { "data-view": "grid",
            Grid { grid: entry }
        }
    }
}
