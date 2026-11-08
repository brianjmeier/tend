//! One window drawn from the layout: its tab strip, the active tab's split tree, and in each pane
//! the one route on that pane's own board path. Every window is drawn the same way.

use std::collections::HashMap;
use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{Agent, BoardPath, Data, Dot, Pose, SessionId, Subject, fill, resolve};

use super::bar::BarFacts;
use super::seam::{Drag, Nudge, along, least_of, length_of, moved, nudge_of};
use super::{Edge, Layout, Opening, Piece, Split, Tab, Target, WindowId, torn_off};
use crate::board::{Route, garden_slot, name};
use crate::catalog::conversation::composer::CROSS;
use crate::catalog::floating_tendy::FloatingTendy;
use crate::catalog::garden_card::Tile;
use crate::kit::tip::{Shows, Tip};
use crate::palette::{Command, Palette, command_of, index, keys_of};

const SHEET: &str = include_str!("windows.css");

/// How each agent stood when the person last had its tab open.
pub type Seen = HashMap<SessionId, Pose>;

/// What a tab says of the agents it holds while its pane isn't looked at.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mark {
    Quiet,
    /// One has moved on since the person last had this tab open.
    Unread,
    Waiting,
}

/// The mark for a tab showing `agents`, given how they stood when last `seen`.
pub fn mark_of(agents: &[&Agent], seen: &Seen) -> Mark {
    let states = || agents.iter().map(|agent| (agent, resolve(&agent.state)));
    if states().any(|(_, state)| state.dot == Dot::You) {
        Mark::Waiting
    } else if states().any(|(agent, state)| state.pose != Pose::Working && seen.get(&agent.session).is_some_and(|was| *was != state.pose)) {
        Mark::Unread
    } else {
        Mark::Quiet
    }
}

/// The agents `tab` holds: those its panes have open, and those in the gardens its panes have open.
fn agents_of<'a>(tab: &Tab, data: &'a Data) -> Vec<&'a Agent> {
    let boards = tab.open_boards();
    let shown = |agent: &&Agent| {
        boards.iter().any(|board| match board {
            Subject::Agent(session) => *session == agent.session,
            Subject::Garden(garden) => agent.garden.as_ref() == Some(garden),
            Subject::Home | Subject::Settings | Subject::CodeTendy(_) => false,
        })
    };
    data.agents.iter().filter(shown).collect()
}

/// The window `id` of the root's `Signal<Layout>`: tabs over the active tab's panes. Reads the
/// shipped `Templates`, the data and the wall clock from the root, and the piece being dragged from
/// a `Signal<Option<Piece>>` the root shares between windows (its own when it gives none). A window
/// with no frame of its own, as in a browser.
#[component]
pub fn Window(id: WindowId) -> Element {
    rsx! { FramedWindow { id, full_screen: false, on_title_press: None } }
}

/// [`Window`] in the desktop shell's frame: it says whether the window is in full screen, where the
/// traffic lights' room goes, and takes a press on the bar between its presses as a title bar
/// takes it: to move the window, and twice to zoom it.
#[component]
pub fn FramedWindow(id: WindowId, full_screen: bool, on_title_press: Option<EventHandler<()>>) -> Element {
    let mut layout = use_context::<Signal<Layout>>();
    let data = use_context::<Signal<Data>>();
    let mut dragging = use_hook(|| try_consume_context::<Signal<Option<Piece>>>().unwrap_or_else(|| provide_context(Signal::new(None))));
    let mut palette = use_signal(|| false);
    let mut frame = use_signal(|| None::<Rc<MountedData>>);
    let mut jump = use_signal(|| None::<Rc<MountedData>>);
    let mut entered = use_signal(|| false);
    let mut seen = use_signal(Seen::new);
    use_effect(move || {
        let layout = layout.read();
        let Some(window) = layout.window(id) else { return };
        let data = data.read();
        let mut noted = seen.peek().clone();
        for (at, tab) in window.tabs.iter().enumerate() {
            for agent in agents_of(tab, &data) {
                let pose = resolve(&agent.state).pose;
                if at == window.active {
                    noted.insert(agent.session.clone(), pose);
                } else {
                    noted.entry(agent.session.clone()).or_insert(pose);
                }
            }
        }
        if *seen.peek() != noted {
            seen.set(noted);
        }
    });
    let tear_off = use_callback(move |(piece, at): (Piece, (f64, f64))| {
        let Some(frame) = frame.peek().clone() else { return };
        spawn(async move {
            let size = frame.get_client_rect().await.map(|rect| (rect.width(), rect.height()));
            if size.is_ok_and(|size| torn_off(at, size)) {
                layout.write().move_to(piece, Target::NewWindow);
            }
        });
    });
    let Some(window) = layout.read().window(id).cloned() else { return rsx! {} };
    let active = window.active;
    let tabs: Vec<(String, Option<u16>, Mark, bool)> = window
        .tabs
        .iter()
        .enumerate()
        .map(|(at, tab)| {
            let data = data.read();
            let boards = tab.open_boards();
            let label = boards.iter().map(|subject| name(subject, &data)).collect::<Vec<_>>().join(" + ");
            let tile = boards.iter().find_map(|subject| garden_slot(subject, &data));
            let mark = match mark_of(&agents_of(tab, &data), &seen.read()) {
                Mark::Unread if at == active => Mark::Quiet,
                mark => mark,
            };
            (label, tile, mark, at > 0 || boards != [&Subject::Home])
        })
        .collect();
    let landing = |target: Option<&Subject>| target.map(|subject| name(subject, &data.read()));
    let focused = window.tabs.get(active).and_then(Tab::focused);
    let back_to = focused.and_then(|path| landing(path.back_to(|subject| data.read().holds(subject))));
    let forward_to = focused.and_then(|path| landing(path.forward_to(|subject| data.read().holds(subject))));
    let act = move |command| run(layout, data, id, palette, command);
    let alone = tabs.len() == 1;
    let inside = |event: MouseEvent| event.stop_propagation();
    rsx! {
        style { {SHEET} }
        div {
            "data-window": "{id.0}",
            "data-full-screen": full_screen,
            onmounted: move |event| frame.set(Some(event.data())),
            onkeydown: move |event: KeyboardEvent| {
                let modifiers = event.modifiers();
                let Key::Character(key) = event.key() else { return };
                if !(modifiers.meta() || modifiers.ctrl()) {
                    return;
                }
                if let Some(command) = command_of(&key, modifiers.shift()) {
                    event.prevent_default();
                    act(command);
                }
            },
            div {
                "data-tab-bar": "",
                onmousedown: move |event| {
                    if event.trigger_button() == Some(dioxus::html::input_data::MouseButton::Primary)
                        && let Some(press) = on_title_press
                    {
                        press(());
                    }
                },
                div { "data-bar-presses": "", onmousedown: inside,
                div { "data-history": "",
                    Walk { word: "Back", glyph: "m15 18-6-6 6-6", to: back_to, command: Command::Back, on_walk: act }
                    Walk { word: "Forward", glyph: "m9 18 6-6-6-6", to: forward_to, command: Command::Forward, on_walk: act }
                }
                div { "data-tabs": "",
                div {
                    role: "tablist",
                    "data-tab-list": "",
                    aria_label: "Tabs",
                    ondragover: |event| event.prevent_default(),
                    ondrop: move |_| {
                        if let Some(piece) = dragging.take() {
                            layout.write().move_to(piece, Target::Tab(id));
                        }
                    },
                    for (tab, (label, tile, mark, closes)) in tabs.into_iter().enumerate() {
                        div {
                            key: "{tab}",
                            "data-tab": "",
                            "data-lifted": dragging() == Some(Piece::Tab { window: id, tab }),
                            match mark {
                                Mark::Quiet => rsx! {},
                                Mark::Unread => rsx! { TabMark { mark: "unread", words: "Something new" } },
                                Mark::Waiting => rsx! { TabMark { mark: "waiting", words: "Waiting on you" } },
                            }
                            Tip { words: label.clone(), keys: None, shows: Shows::WhenCut,
                                press: {
                                    let label = label.clone();
                                    move |tipped: Vec<Attribute>| rsx! {
                                        button {
                                            r#type: "button",
                                            role: "tab",
                                            aria_selected: tab == active,
                                            draggable: !alone,
                                            ondragstart: move |_| dragging.set(Some(Piece::Tab { window: id, tab })),
                                            ondragend: move |event: DragEvent| {
                                                let held = dragging.take().is_some();
                                                let at = event.client_coordinates();
                                                if held && event.data_transfer().drop_effect() == "none" {
                                                    tear_off((Piece::Tab { window: id, tab }, (at.x, at.y)));
                                                }
                                            },
                                            onclick: move |_| layout.write().show_tab(id, tab),
                                            ..tipped,
                                            if let Some(slot) = tile {
                                                Tile { slot }
                                            }
                                            "{label}"
                                        }
                                    }
                                },
                            }
                            if closes {
                                Tip { words: format!("Close {label}"), keys: None, shows: Shows::Always,
                                    press: {
                                        let label = label.clone();
                                        move |tipped: Vec<Attribute>| rsx! {
                                            button {
                                                r#type: "button",
                                                "data-tab-close": "",
                                                aria_label: "Close {label}",
                                                onclick: move |_| layout.write().close_tab(id, tab),
                                                ..tipped,
                                                Glyph { path: CROSS }
                                            }
                                        }
                                    },
                                }
                            }
                        }
                    }
                }
                BarPress { words: "New tab on Home", command: Command::NewTab, glyph: "M5 12h14M12 5v14", on_press: act }
                }
                BarPress { words: "Split this pane", command: Command::SplitRight, glyph: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM12 3v18", on_press: act }
                BarPress { words: "New window on Home", command: Command::NewWindow, glyph: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM2 9h20", on_press: act }
                }
                div { "data-bar-presses": "", onmousedown: inside,
                button {
                    r#type: "button",
                    "data-jump": "",
                    aria_label: "Jump to a garden, agent or PR",
                    onmounted: move |event| jump.set(Some(event.data())),
                    onclick: move |_| async move {
                        if let Some(jump) = jump.peek().clone() {
                            let _ = jump.set_focus(true).await;
                        }
                        palette.set(true);
                    },
                    onkeydown: move |event: KeyboardEvent| {
                        if event.key() == Key::Enter {
                            event.prevent_default();
                            entered.set(true);
                        }
                    },
                    onkeyup: move |event: KeyboardEvent| {
                        if event.key() == Key::Enter && entered.replace(false) {
                            palette.set(true);
                        }
                    },
                    Glyph { path: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4" }
                    span { "Jump to a garden, agent or PR" }
                    kbd { "⌘K" }
                }
                BarFacts { id }
                }
            }
            crate::catalog::ask_notices::AskNotices { id }
            if let Some(tab) = window.tabs.get(active) {
                div { "data-tab-body": "",
                    SplitView { window: id, tab: active, at: Vec::new(), split: tab.split.clone(), focus: tab.focus.clone(), palette, tear_off }
                }
            }
        }
    }
}

/// An arrow on the bar: the board it lands on in its name, dim with none.
#[component]
fn Walk(word: &'static str, glyph: &'static str, to: Option<String>, command: Command, on_walk: Callback<Command>) -> Element {
    let named = to.as_ref().map_or_else(|| word.to_owned(), |to| format!("{word} to {to}"));
    rsx! {
        Tip { words: named.clone(), keys: keys_of(command), shows: Shows::Always,
            press: move |tipped: Vec<Attribute>| rsx! {
                button { r#type: "button", "data-press": "", aria_label: "{named}", aria_disabled: to.is_none(), onclick: move |_| on_walk(command), ..tipped,
                    Glyph { path: glyph }
                }
            },
        }
    }
}

/// A press on the bar that does `command`, its keys in its tip.
#[component]
fn BarPress(words: &'static str, command: Command, glyph: &'static str, on_press: Callback<Command>) -> Element {
    rsx! {
        Tip { words, keys: keys_of(command), shows: Shows::Always,
            press: move |tipped: Vec<Attribute>| rsx! {
                button { r#type: "button", "data-press": "", aria_label: words, onclick: move |_| on_press(command), ..tipped,
                    Glyph { path: glyph }
                }
            },
        }
    }
}

/// What a tab says of the agents in it: a dot, its words in its tip.
#[component]
fn TabMark(mark: &'static str, words: &'static str) -> Element {
    rsx! {
        Tip { words, keys: None, shows: Shows::Always,
            press: move |tipped: Vec<Attribute>| rsx! { span { "data-tab-mark": mark, role: "img", aria_label: words, ..tipped } },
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
fn run(mut layout: Signal<Layout>, data: Signal<Data>, id: WindowId, mut palette: Signal<bool>, command: Command) {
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
        Command::NewTab => layout.write().open(id, Subject::Home, Opening::Tab),
        Command::NewWindow => layout.write().open(id, Subject::Home, Opening::Window),
        Command::SplitRight => split(Edge::Right),
        Command::SplitDown => split(Edge::Down),
        Command::NextTab => layout.write().step_tab(id, 1),
        Command::PreviousTab => layout.write().step_tab(id, -1),
        Command::Back => {
            if let Some(path) = layout.write().focused_mut(id) {
                path.go_back(|subject| data.peek().holds(subject));
            }
        }
        Command::Forward => {
            if let Some(path) = layout.write().focused_mut(id) {
                path.go_forward(|subject| data.peek().holds(subject));
            }
        }
    }
}

#[component]
fn SplitView(
    window: WindowId,
    tab: usize,
    at: Vec<usize>,
    split: Split,
    focus: Vec<usize>,
    palette: Signal<bool>,
    tear_off: Callback<(Piece, (f64, f64))>,
) -> Element {
    let mut layout = use_context::<Signal<Layout>>();
    let mut mounted = use_signal(|| None::<Rc<MountedData>>);
    let mut drag = use_signal(|| None::<Drag>);
    let (parts, across) = match split {
        Split::Pane(path) => {
            let focused = at == focus;
            return rsx! {
                Pane { key: "{at:?}", window, tab, at, path, focused, palette, tear_off }
            };
        }
        Split::Row(parts) => (parts, true),
        Split::Column(parts) => (parts, false),
    };
    let (direction, orientation) = if across { ("row", "vertical") } else { ("column", "horizontal") };
    let total: f32 = parts.iter().map(|(_, share)| share).sum();
    let stands: Vec<f32> = parts.iter().scan(0.0, |before, (_, share)| Some(std::mem::replace(before, *before + share) / total.max(f32::EPSILON))).collect();
    let moving = at.clone();
    rsx! {
        div {
            "data-split": direction,
            onmounted: move |event| mounted.set(Some(event.data())),
            for (n, ((part, share), stand)) in parts.into_iter().zip(stands).enumerate() {
                div { key: "{n}", "data-part": "", style: "flex: {share} 1 0",
                    if let Some(seam) = n.checked_sub(1) {
                        PaneSeam { window, tab, at: at.clone(), seam, across, orientation, stand, mounted, drag }
                    }
                    SplitView { window, tab, at: [at.clone(), vec![n]].concat(), split: part, focus: focus.clone(), palette, tear_off }
                }
            }
            if drag().is_some() {
                div {
                    "data-seam-drag": direction,
                    onpointermove: move |event| {
                        let Some(held) = drag() else { return };
                        if event.held_buttons().is_empty() {
                            drag.set(None);
                            return;
                        }
                        let by = (along(event.client_coordinates(), across) - held.from) / held.size.max(1.0);
                        layout.write().set_seam(window, tab, &moving, held.seam, moved(held.pair, by, least_of(held.size)));
                    },
                    onpointerup: move |_| drag.set(None),
                    onpointerleave: move |_| drag.set(None),
                    onpointercancel: move |_| drag.set(None),
                }
            }
        }
    }
}

/// The seam before part `seam + 1` of the split at `at`: it drags, its arrows nudge it, and Home or
/// a double-click evens the split.
#[component]
fn PaneSeam(
    window: WindowId,
    tab: usize,
    at: Vec<usize>,
    seam: usize,
    across: bool,
    orientation: &'static str,
    stand: f32,
    mounted: Signal<Option<Rc<MountedData>>>,
    drag: Signal<Option<Drag>>,
) -> Element {
    let mut layout = use_context::<Signal<Layout>>();
    let mut drag = drag;
    let (pressing, keying, evening) = (at.clone(), at.clone(), at.clone());
    rsx! {
        div {
            role: "separator",
            "data-seam": "",
            "data-dragging": drag().is_some_and(|held| held.seam == seam),
            aria_orientation: orientation,
            aria_label: "Resize panes",
            aria_valuemin: "0",
            aria_valuemax: "100",
            aria_valuenow: "{(stand * 100.0).round()}",
            tabindex: "0",
            onpointerdown: move |event| {
                if event.trigger_button() != Some(dioxus::html::input_data::MouseButton::Primary) {
                    return;
                }
                event.prevent_default();
                let (from, pressing) = (along(event.client_coordinates(), across), pressing.clone());
                spawn(async move {
                    let size = length_of(mounted(), across).await;
                    if let Some(pair) = layout.peek().seam(window, tab, &pressing, seam) {
                        drag.set(Some(Drag { seam, from, pair, size }));
                    }
                });
            },
            onkeydown: move |event| {
                let Some(nudge) = nudge_of(&event.key(), event.modifiers().shift(), across) else { return };
                event.prevent_default();
                match nudge {
                    Nudge::Even => layout.write().even(window, tab, &keying),
                    Nudge::By(by) => {
                        let keying = keying.clone();
                        spawn(async move {
                            let size = length_of(mounted(), across).await;
                            let pair = layout.peek().seam(window, tab, &keying, seam);
                            if let Some(pair) = pair {
                                layout.write().set_seam(window, tab, &keying, seam, moved(pair, by, least_of(size)));
                            }
                        });
                    }
                }
            },
            ondoubleclick: move |_| layout.write().even(window, tab, &evening),
            i {}
        }
    }
}

/// One pane: the route on its own board path, which entries in it read and open boards on as the
/// `Signal<BoardPath>` context; the layout keeps the path.
#[component]
fn Pane(
    window: WindowId,
    tab: usize,
    at: Vec<usize>,
    path: BoardPath,
    focused: bool,
    palette: Signal<bool>,
    tear_off: Callback<(Piece, (f64, f64))>,
) -> Element {
    let mut layout = use_context::<Signal<Layout>>();
    let data = use_context::<Signal<Data>>();
    let templates = crate::board::use_templates();
    let mut dragging = use_context::<Signal<Option<Piece>>>();
    let mut palette = palette;
    let mut over = use_signal(|| false);
    let found = use_memo(move || index(&data.read()));
    let mut own = use_context_provider(|| Signal::new(path.clone()));
    crate::presence::use_looking(own);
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

    let subject = own.read().open_board();
    let board = fill(&subject, templates.opening(&subject, &data.read()), &data.read());
    let tendy = layout.read().window(window).and_then(|held| held.tabs.get(tab)).and_then(|held| held.floating_at(&at, &data.read()).cloned());
    let (focus_at, drag_at, drop_at, close_at) = (at.clone(), at.clone(), at.clone(), at.clone());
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
                ondragend: move |event: DragEvent| {
                    let held = dragging.take();
                    let at = event.client_coordinates();
                    if let Some(piece) = held.filter(|_| event.data_transfer().drop_effect() == "none") {
                        tear_off((piece, (at.x, at.y)));
                    }
                },
            }
            Route { board }
            if let Some(tendy) = tendy {
                FloatingTendy {
                    key: "{tendy}",
                    session: tendy,
                    large: subject == Subject::Home,
                    size: layout.read().tendy_chat(window),
                    on_resize: move |size| layout.write().set_tendy_chat(window, size),
                }
            }
            if !at.is_empty() {
                Tip { words: "Close this pane".to_owned(), keys: keys_of(Command::Close), shows: Shows::Always,
                    press: move |tipped: Vec<Attribute>| rsx! {
                        button { r#type: "button", "data-press": "", "data-pane-close": "", aria_label: "Close this pane",
                            onclick: {
                                let close_at = close_at.clone();
                                move |_| layout.write().close_pane(window, tab, &close_at)
                            },
                            ..tipped,
                            Glyph { path: CROSS }
                        }
                    },
                }
            }
            if over() && dragging().is_some() {
                div { "data-drop": "" }
            }
            if focused {
                Palette {
                    open: palette(),
                    index: found(),
                    on_close: move |()| palette.set(false),
                    on_command: move |command| run(layout, data, window, palette, command),
                }
            }
        }
    }
}
