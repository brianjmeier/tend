//! A drawn grid: a `role=grid` with one tab stop that arrows move, a sticky first column holding
//! each row's title with what is drawn beside it, its press and its ⋯ menu, column labels with what
//! is drawn beside them, and every cell through the catalog. Under 640 px each row stacks into a
//! step track. It renders only what the grid carries and reads no plan setting.

use std::collections::BTreeMap;
use std::rc::Rc;

use dioxus::prelude::*;
pub use tend_wire::next::Grid as GridView;
use tend_wire::next::{GridColumn, GridRow, Press, View};

use super::Show;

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
pub fn Grid(grid: GridView) -> Element {
    let mut stop = use_signal(|| (0, 0));
    let mut mounted = use_signal(BTreeMap::<Cell, Rc<MountedData>>::new);
    let GridView { columns, rows } = grid;
    let (row_count, column_count) = (rows.len(), columns.len());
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
                div { role: "columnheader", "data-corner": "" }
                for (at, GridColumn { label, beside }) in columns.into_iter().enumerate() {
                    div { key: "{at}", role: "columnheader", "data-column": "",
                        span { "data-label": "", "{label}" }
                        for view in beside { Show { view } }
                    }
                }
            }
            for (r, GridRow { header, beside, cells, press, menu }) in rows.into_iter().enumerate() {
                div { key: "{r}", role: "row", "data-grid-row": "",
                    div { role: "rowheader", "data-row-head": "",
                        span { "data-title": "", title: "{header}", "{header}" }
                        span { "data-beside": "",
                            for view in beside { span { "data-drop": "", Show { view } } }
                        }
                        if let Some(press) = press {
                            span { "data-row-press": "", Show { view: View::Press(press) } }
                        }
                        if !menu.is_empty() {
                            RowMenu { menu }
                        }
                    }
                    for (c, view) in cells.into_iter().enumerate() {
                        div {
                            key: "{c}",
                            role: "gridcell",
                            tabindex: if stop() == (r, c) { "0" } else { "-1" },
                            onfocus: move |_| stop.set((r, c)),
                            onmounted: move |event| {
                                mounted.write().insert((r, c), event.data());
                            },
                            Show { view }
                        }
                    }
                }
            }
        }
    }
}

/// A row's ⋯: what else the row offers, each a press.
#[component]
fn RowMenu(menu: Vec<Press>) -> Element {
    rsx! {
        details { "data-row-menu": "",
            summary { aria_label: "More", "⋯" }
            for (at, press) in menu.into_iter().enumerate() {
                Show { key: "{at}", view: View::Press(press) }
            }
        }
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
