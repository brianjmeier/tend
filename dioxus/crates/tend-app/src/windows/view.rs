//! One window drawn from the layout: its tab strip, the active tab's split tree, and in each pane
//! the one route on that pane's own board path. Every window is drawn the same way.

use std::sync::Arc;

use dioxus::prelude::*;
use tend_view::{BoardPath, Data, Subject, Templates, fill, roll_up};
use tend_world::Clock;

use super::{Edge, Layout, Opening, Piece, Split, Target, WindowId};
use crate::board::{Route, name};
use crate::palette::{Command, Palette, command_of, index};

const SHEET: &str = include_str!("windows.css");

/// The window `id` of the root's `Signal<Layout>`: tabs over the active tab's panes. Reads the
/// shipped `Templates`, the data and the wall clock from the root, and the piece being dragged from
/// a `Signal<Option<Piece>>` the root shares between windows (its own when it gives none).
#[component]
pub fn Window(id: WindowId) -> Element {
    let mut layout = use_context::<Signal<Layout>>();
    let data = use_context::<Signal<Data>>();
    let mut dragging = use_hook(|| try_consume_context::<Signal<Option<Piece>>>().unwrap_or_else(|| provide_context(Signal::new(None))));
    let palette = use_signal(|| false);
    let Some(window) = layout.read().window(id).cloned() else { return rsx! {} };
    let active = window.active;
    let tabs: Vec<String> = window
        .tabs
        .iter()
        .map(|tab| tab.focused().and_then(|path| path.subjects().last()).map_or_else(String::new, |subject| name(subject, &data.read())))
        .collect();
    rsx! {
        style { {SHEET} }
        div {
            "data-window": "{id.0}",
            onkeydown: move |event: KeyboardEvent| {
                let modifiers = event.modifiers();
                let Key::Character(key) = event.key() else { return };
                if !(modifiers.meta() || modifiers.ctrl()) {
                    return;
                }
                if let Some(command) = command_of(&key, modifiers.shift()) {
                    event.prevent_default();
                    run(layout, id, palette, command);
                }
            },
            div { "data-tab-bar": "",
                div {
                    role: "tablist",
                    "data-tabs": "",
                    aria_label: "Tabs",
                    ondragover: |event| event.prevent_default(),
                    ondrop: move |_| {
                        if let Some(piece) = dragging.take() {
                            layout.write().move_to(piece, Target::Tab(id));
                        }
                    },
                    for (tab, label) in tabs.into_iter().enumerate() {
                        div {
                            key: "{tab}",
                            "data-tab": "",
                            "data-lifted": dragging() == Some(Piece::Tab { window: id, tab }),
                            button {
                                r#type: "button",
                                role: "tab",
                                aria_selected: tab == active,
                                draggable: true,
                                ondragstart: move |_| dragging.set(Some(Piece::Tab { window: id, tab })),
                                ondragend: move |_| dragging.set(None),
                                onclick: move |_| layout.write().show_tab(id, tab),
                                "{label}"
                            }
                            button {
                                r#type: "button",
                                aria_label: "Close {label}",
                                onclick: move |_| layout.write().close_tab(id, tab),
                                Glyph { path: "M18 6 6 18M6 6l12 12" }
                            }
                        }
                    }
                    button {
                        r#type: "button",
                        "data-press": "",
                        aria_label: "New tab",
                        onclick: move |_| layout.write().open(id, Subject::Home, Opening::Tab),
                        Glyph { path: "M5 12h14M12 5v14" }
                    }
                }
                button {
                    r#type: "button",
                    "data-press": "",
                    aria_label: "Split",
                    onclick: move |_| run(layout, id, palette, Command::SplitRight),
                    Glyph { path: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM12 3v18" }
                }
                button {
                    r#type: "button",
                    "data-press": "",
                    aria_label: "New window",
                    onclick: move |_| run(layout, id, palette, Command::NewWindow),
                    Glyph { path: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM2 9h20" }
                }
            }
            if dragging().is_some() {
                div {
                    "data-new-window": "",
                    ondragover: |event| event.prevent_default(),
                    ondrop: move |_| {
                        if let Some(piece) = dragging.take() {
                            layout.write().move_to(piece, Target::NewWindow);
                        }
                    },
                    "Drop here for a new window"
                }
            }
            if let Some(tab) = window.tabs.get(active) {
                div { "data-tab-body": "",
                    SplitView { window: id, tab: active, at: Vec::new(), split: tab.split.clone(), focus: tab.focus.clone(), palette }
                }
            }
        }
    }
}

/// A press's mark, from the design's icon set.
#[component]
fn Glyph(path: &'static str) -> Element {
    rsx! {
        svg { "data-glyph": "", "aria-hidden": "true", view_box: "0 0 24 24",
            path { d: path }
        }
    }
}

/// Does `command` in the window `id`.
fn run(mut layout: Signal<Layout>, id: WindowId, mut palette: Signal<bool>, command: Command) {
    let mut split = move |edge| {
        let path = layout.peek().focused(id).cloned();
        if let Some(path) = path {
            layout.write().split(id, path, edge);
        }
    };
    match command {
        Command::Palette => palette.toggle(),
        Command::Settings => layout.write().open(id, Subject::Settings, Opening::Here),
        Command::Close => layout.write().close(id),
        Command::NewWindow => layout.write().open(id, Subject::Home, Opening::Window),
        Command::SplitRight => split(Edge::Right),
        Command::SplitDown => split(Edge::Down),
        Command::NextTab => layout.write().step_tab(id, 1),
        Command::PreviousTab => layout.write().step_tab(id, -1),
        Command::Rise => {
            if let Some(path) = layout.write().focused_mut(id) {
                path.rise();
            }
        }
    }
}

#[component]
fn SplitView(window: WindowId, tab: usize, at: Vec<usize>, split: Split, focus: Vec<usize>, palette: Signal<bool>) -> Element {
    let (parts, direction) = match split {
        Split::Pane(path) => {
            let focused = at == focus;
            return rsx! {
                Pane { key: "{at:?}", window, tab, at, path, focused, palette }
            };
        }
        Split::Row(parts) => (parts, "row"),
        Split::Column(parts) => (parts, "column"),
    };
    rsx! {
        div { "data-split": direction,
            for (n, (part, share)) in parts.into_iter().enumerate() {
                div { key: "{n}", style: "flex: {share} 1 0",
                    SplitView { window, tab, at: [at.clone(), vec![n]].concat(), split: part, focus: focus.clone(), palette }
                }
            }
        }
    }
}

/// One pane: the route on its own board path, which entries in it read and open boards on as the
/// `Signal<BoardPath>` context; the layout keeps the path.
#[component]
fn Pane(window: WindowId, tab: usize, at: Vec<usize>, path: BoardPath, focused: bool, palette: Signal<bool>) -> Element {
    let mut layout = use_context::<Signal<Layout>>();
    let data = use_context::<Signal<Data>>();
    let clock = use_context::<Arc<dyn Clock>>();
    let templates = use_context::<Templates>();
    let mut dragging = use_context::<Signal<Option<Piece>>>();
    let mut palette = palette;
    let mut over = use_signal(|| false);
    let mut own = use_context_provider(|| Signal::new(path.clone()));
    use_effect(use_reactive!(|path| {
        if *own.peek() != path {
            own.set(path);
        }
    }));
    let kept = at.clone();
    use_effect(move || {
        let now = own.read().clone();
        if layout.peek().pane(window, tab, &kept) != Some(&now) {
            layout.write().set_pane(window, tab, &kept, now);
        }
    });

    let subject = own.read().subjects().last().cloned().unwrap_or(Subject::Home);
    let board = fill(&subject, templates.for_subject(&subject), &data.read(), clock.wall());
    let asks = u32::try_from(data.read().asks.len()).unwrap_or(u32::MAX);
    let working = roll_up(&data.read().agents.iter().map(|agent| agent.state.clone()).collect::<Vec<_>>()).working;
    let (focus_at, drag_at, drop_at) = (at.clone(), at.clone(), at.clone());
    rsx! {
        div {
            "data-pane": "",
            "data-focused": focused,
            tabindex: "-1",
            onfocusin: move |_| {
                if !focused {
                    layout.write().focus(window, focus_at.clone());
                }
            },
            ondragover: move |event| {
                event.prevent_default();
                if !over() {
                    over.set(true);
                }
            },
            ondragleave: move |_| over.set(false),
            ondrop: move |_| {
                over.set(false);
                if let Some(piece) = dragging.take() {
                    layout.write().move_to(piece, Target::Beside { window, tab, at: drop_at.clone(), edge: Edge::Right });
                }
            },
            button {
                r#type: "button",
                "data-pane-handle": "",
                aria_label: "Move this pane",
                draggable: true,
                ondragstart: move |_| dragging.set(Some(Piece::Split { window, tab, at: drag_at.clone() })),
                ondragend: move |_| dragging.set(None),
            }
            Route { board, asks, working }
            if over() && dragging().is_some() {
                div { "data-drop": "" }
            }
            if focused && palette() {
                Palette { index: index(&data.read()), on_close: move |()| palette.set(false), on_command: move |command| run(layout, window, palette, command) }
            }
        }
    }
}
