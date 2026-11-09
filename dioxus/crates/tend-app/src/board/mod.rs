//! The one renderer. Every board, Home's included, is a `Filled` drawn by `Board`: each region in
//! the columns its template gives it, stacked with the regions above and below it as one column, so
//! a tall region in one column never pushes another column's regions apart; and under 640 px the
//! same DOM stacked in `stacked` order.
//! A pane's head over it holds the path. The app's `Signal<Data>` and `Signal<BoardPath>` are root
//! context: the breadcrumb names boards from the one and rises through the other.

pub mod pages;

use std::rc::Rc;

use dioxus::html::input_data::MouseButton;
use dioxus::prelude::*;
use dioxus_primitives::toast::ToastProvider;
use tend_view::{BoardPath, Data, Filled, Own, RegionId, Shown, Subject};
use tend_wire::next::{AskScope, Owners, Region as TemplateRegion, SettingsSection, Source};

use crate::catalog::comments::Commenting;
use crate::catalog::garden_card::{Glyph, Tile};
use crate::catalog::{Show, ShowOwn};
use crate::kit::tip::{Shows, Tip};
use crate::windows::Layout;
use crate::windows::seam::{Drag, Nudge, along, least_of, length_of, moved, nudge_of};

/// The templates boards open on: the live set a window keeps current as the daemon serves it, else
/// the fixed set the fixture or a test provides.
pub fn use_templates() -> tend_view::Templates {
    match try_consume_context::<Signal<tend_view::Templates>>() {
        Some(live) => live.read().clone(),
        None => consume_context::<tend_view::Templates>(),
    }
}

/// The board's layout, the catalog's entries and the face, each reading the kit's tokens, and last
/// what a phone changes of them.
const SHEETS: [&str; 6] = [
    include_str!("board.css"),
    include_str!("../catalog/catalog.css"),
    include_str!("../catalog/regions.css"),
    crate::face::SHEETS[0],
    crate::face::SHEETS[1],
    include_str!("phone.css"),
];
const PANE_HEAD: &str = include_str!("pane_head.css");

/// One column of a board: the regions in `span`, top to bottom, on the board's row `band`.
struct Stack<'a> {
    band: usize,
    span: (u8, u8),
    regions: Vec<(&'a TemplateRegion, Shown)>,
}

/// `regions` in stacks. A row no region crosses starts a new band; inside a band, regions whose
/// columns overlap share a stack, so what a template stacks in a column reads as that stack. A stack
/// alone in its band fills the board's `columns`: a region with nothing to show takes no space.
fn stacks(mut regions: Vec<(&TemplateRegion, Shown)>, columns: u8) -> Vec<Stack<'_>> {
    regions.sort_by_key(|(region, _)| (region.area.rows.0, region.area.columns.0));
    let (mut stacks, mut band, mut band_ends): (Vec<Stack>, usize, u8) = (Vec::new(), 0, 0);
    for (region, shown) in regions {
        let (columns, rows) = (region.area.columns, region.area.rows);
        if rows.0 >= band_ends {
            band += 1;
        }
        band_ends = if rows.0 >= band_ends { rows.1 } else { band_ends.max(rows.1) };
        let (mut crossed, kept): (Vec<_>, Vec<_>) =
            stacks.into_iter().partition(|stack: &Stack| stack.band == band && stack.span.0 < columns.1 && columns.0 < stack.span.1);
        stacks = kept;
        let joined = crossed.iter().fold(columns, |joined, stack| (joined.0.min(stack.span.0), joined.1.max(stack.span.1)));
        let mut held: Vec<_> = crossed.iter_mut().flat_map(|stack| stack.regions.drain(..)).collect();
        held.push((region, shown));
        held.sort_by_key(|(region, _)| region.area.rows.0);
        stacks.push(Stack { band, span: joined, regions: held });
    }
    stacks.sort_by_key(|stack| (stack.band, stack.span.0));
    let bands: Vec<usize> = stacks.iter().map(|stack| stack.band).collect();
    for stack in &mut stacks {
        if bands.iter().filter(|band| **band == stack.band).count() == 1 {
            stack.span = (1, columns + 1);
        }
    }
    stacks
}

/// `board`'s regions that show something: on one grid, or, where its template places them on pages,
/// a page at a time beside the list of pages.
#[component]
pub fn Board(board: Filled) -> Element {
    use_context_provider(|| Signal::new(Commenting::default()));
    let pages = pages::of(&board.template);
    if pages.is_empty() {
        rsx! { Grid { board } }
    } else {
        rsx! { pages::Paged { board, pages } }
    }
}

/// `board`'s regions that show something, each in its stack; a region with nothing to show takes no
/// space.
#[component]
fn Grid(board: Filled) -> Element {
    let data = use_context::<Signal<Data>>();
    let regions: Vec<_> = board
        .template
        .regions
        .iter()
        .filter_map(|region| board.views.iter().find(|(id, _)| *id == region.id).map(|(_, shown)| (region, shown.clone())))
        .collect();
    let columns = board.template.regions.iter().fold(1, |columns, region| columns.max(region.area.columns.1.saturating_sub(1)));
    let (foot, regions): (Vec<_>, Vec<_>) = regions.into_iter().partition(|(region, _)| region.source == Source::SettingsBand);
    let drawn = stacks(regions, columns);
    let layout = try_use_context::<Signal<Layout>>();
    let subject = try_use_context::<Signal<BoardPath>>().map(|path| path.read().open_board());
    let seam = layout.zip(subject).and_then(|(layout, subject)| chat_seam(&drawn, columns).map(|line| (layout, subject, line)));
    let mut mounted = use_signal(|| None::<Rc<MountedData>>);
    let mut drag = use_signal(|| None::<Drag>);
    let held = seam.as_ref().map(|(layout, subject, line)| {
        let before = f32::from(line.at - 1);
        (layout.read().board_share(subject).unwrap_or(before / f32::from(columns)), before)
    });
    let track = held.map_or_else(String::new, |(share, before)| {
        let after = f32::from(columns) - before;
        format!("--board-track: repeat({before}, minmax(0, {}fr)) repeat({after}, minmax(0, {}fr))", share / before, (1.0 - share) / after)
    });
    let ending = seam.clone();
    let chat_at = drawn.iter().find(|stack| holds_chat(stack)).map(|stack| (stack.band, stack.span.0));
    let bands = drawn.iter().map(|stack| stack.band).max().unwrap_or(0);
    let rows = chat_at.map_or_else(String::new, |(band, _)| format!("--board-rows: {}", fill_rows(band, bands)));
    rsx! {
        div { "data-board": "{board.template.id}", "data-fills": chat_at.is_some(), style: "--board-columns: {columns}",
            style { {SHEETS.concat()} }
            div {
                "data-grid": "",
                style: "{track}; {rows}",
                onmounted: move |event| mounted.set(Some(event.data())),
                for stack in drawn {
                    div {
                        key: "{stack.band}-{stack.span.0}",
                        "data-stack": "",
                        "data-holds-chat": chat_at == Some((stack.band, stack.span.0)),
                        style: "--columns: {stack.span.0} / {stack.span.1}; --rows: {stack.band}",
                        if let (Some((layout, subject, line)), Some((share, _))) = (seam.clone(), held)
                            && line.stack == (stack.band, stack.span.0)
                        {
                            BoardSeam { layout, subject, edge: line.edge, share, mounted, drag }
                        }
                        for (region, shown) in stack.regions {
                            Placed { key: "{region.id}", n: count(&region.source, &shown, &data.read()), region: region.clone(), shown }
                        }
                    }
                }
            }
            if let (Some((mut layout, subject, _)), Some(held)) = (ending, drag()) {
                div {
                    "data-seam-drag": "row",
                    onpointermove: move |event| {
                        if event.held_buttons().is_empty() {
                            drag.set(None);
                            return;
                        }
                        let by = (along(event.client_coordinates(), true) - held.from) / held.size.max(1.0);
                        layout.write().set_board_share(subject.clone(), moved(held.pair, by, least_of(held.size)).0);
                    },
                    onpointerup: move |_| drag.set(None),
                    onpointerleave: move |_| drag.set(None),
                    onpointercancel: move |_| drag.set(None),
                }
            }
            for (region, shown) in foot {
                div { key: "{region.id}", "data-region": "{region.id}", "data-foot": "",
                    Region { id: region.id.clone(), shown }
                }
            }
        }
    }
}

/// One region in its stack: its head, when its source has a title, and what it shows.
#[component]
fn Placed(region: TemplateRegion, shown: Shown, n: Option<usize>) -> Element {
    rsx! {
        div {
            "data-region": "{region.id}",
            "data-chat": region.source == Source::Chat,
            "data-line": region.source == Source::Header,
            style: "--stacked: {region.stacked}",
            if let Some(title) = title(&region.source) {
                header { "data-region-head": "",
                    h3 { "{title}" }
                    if let Some(n) = n {
                        span { "data-n": "", "{n}" }
                    }
                }
            }
            Region { id: region.id.clone(), shown }
        }
    }
}

/// Which side of the chat's stack its seam stands on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Edge {
    /// Its leading edge: the drawn part stands before the chat.
    Before,
    /// Its trailing edge: the chat stands before the drawn part.
    After,
}

/// The seam between a board's chat and the drawn part beside it: the chat's stack, by band and first
/// column, the column line the seam stands on and the chat's edge there.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Seam {
    stack: (usize, u8),
    at: u8,
    edge: Edge,
}

/// The board's rows when the chat's band, `band` of `bands`, takes what the pane has left.
pub fn fill_rows(band: usize, bands: usize) -> String {
    (1..=bands).map(|at| if at == band { "minmax(0, 1fr)" } else { "auto" }).collect::<Vec<_>>().join(" ")
}

fn holds_chat(stack: &Stack) -> bool {
    stack.regions.iter().any(|(region, _)| region.source == Source::Chat)
}

/// Where the chat meets the stacks beside it in its band; none when the chat fills its band or the
/// board holds no chat.
fn chat_seam(stacks: &[Stack], columns: u8) -> Option<Seam> {
    let chat = stacks.iter().find(|stack| holds_chat(stack))?;
    let stack = (chat.band, chat.span.0);
    match chat.span {
        (start, _) if start > 1 => Some(Seam { stack, at: start, edge: Edge::Before }),
        (_, end) if end <= columns => Some(Seam { stack, at: end, edge: Edge::After }),
        _ => None,
    }
}

/// The handle on the chat's edge: it drags, its arrows nudge it, and Home or a double-click puts
/// the board back on its template's split. `share` is what stands before it.
#[component]
fn BoardSeam(
    layout: Signal<Layout>,
    subject: Subject,
    edge: Edge,
    share: f32,
    mounted: Signal<Option<Rc<MountedData>>>,
    drag: Signal<Option<Drag>>,
) -> Element {
    let (mut layout, mut drag) = (layout, drag);
    let (keying, evening) = (subject.clone(), subject.clone());
    let side = match edge {
        Edge::Before => "before",
        Edge::After => "after",
    };
    rsx! {
        div {
            role: "separator",
            "data-board-seam": side,
            "data-dragging": drag().is_some(),
            aria_orientation: "vertical",
            aria_label: "Resize the chat",
            aria_valuemin: "0",
            aria_valuemax: "100",
            aria_valuenow: "{(share * 100.0).round()}",
            tabindex: "0",
            onpointerdown: move |event| {
                if event.trigger_button() == Some(MouseButton::Primary) {
                    event.prevent_default();
                    let from = along(event.client_coordinates(), true);
                    spawn(async move {
                        let size = length_of(mounted(), true).await;
                        drag.set(Some(Drag { seam: 0, from, pair: (share, 1.0 - share), size }));
                    });
                }
            },
            onkeydown: move |event| {
                let Some(nudge) = nudge_of(&event.key(), event.modifiers().shift(), true) else { return };
                event.prevent_default();
                match nudge {
                    Nudge::Even => layout.write().even_board(&keying),
                    Nudge::By(by) => {
                        let keying = keying.clone();
                        spawn(async move {
                            let size = length_of(mounted(), true).await;
                            layout.write().set_board_share(keying, moved((share, 1.0 - share), by, least_of(size)).0);
                        });
                    }
                }
            },
            ondoubleclick: move |_| layout.write().even_board(&evening),
            i {}
        }
    }
}

/// How many a region's head counts, where the design counts them.
fn count(source: &Source, shown: &Shown, data: &Data) -> Option<usize> {
    match (source, shown) {
        (Source::PlanGrid, Shown::Own(Own::Plan(id))) => Some(data.plan_track(id).map_or(0, |track| track.len())),
        (Source::Notes, Shown::Own(Own::Notes(id))) => data.garden(id).map(|garden| garden.notes.len()),
        (Source::Roster, Shown::Own(Own::Roster(id))) => data.garden(id).map(|garden| data.roster_of(garden).len()),
        (Source::Helpers, Shown::Own(Own::Helpers(session))) => Some(data.helpers_of(session).count()),
        (Source::Gardens, Shown::Own(Own::Gardens(id))) => Some(data.gardens_in(id).count()),
        (Source::Safety, _) => Some(data.gardens.len()),
        (Source::Asks(AskScope::Everyone), _) => Some(data.asks.len()),
        (Source::Section(SettingsSection::HomeScarves), _) => Some(data.home_code_tendies().count()),
        (Source::Section(SettingsSection::BaseScarves), _) => Some(data.base_scarves().count()),
        _ => None,
    }
}

/// The tile beside `subject`'s name: a garden's alone.
pub(crate) fn garden_slot(subject: &Subject, data: &Data) -> Option<u16> {
    match subject {
        Subject::Garden(id) => data.gardens.iter().find(|garden| garden.id == *id).map(|garden| garden.slot),
        Subject::Home | Subject::Settings | Subject::Agent(_) | Subject::CodeTendy(_) => None,
    }
}

/// What a region's head calls it; a drawn region, a desk or a Settings section heads itself.
fn title(source: &Source) -> Option<&'static str> {
    match source {
        Source::Goal => Some("Goal"),
        Source::Standup => Some("Stand-up"),
        Source::Gardens => Some("Gardens"),
        Source::CodeTendies => Some("Code Tendies"),
        Source::Asks(AskScope::Everyone) => Some("Asks"),
        Source::Asks(AskScope::ThisAgent) => Some("Asks you"),
        Source::Chat => Some("Chat"),
        Source::SettingsBand => None,
        Source::PlanGrid => Some("Plan"),
        Source::Roster => Some("Scarves"),
        Source::Helpers => Some("Helpers"),
        Source::Notes => Some("Notes"),
        Source::State => Some("State"),
        Source::Log => Some("Log"),
        Source::Buttons => Some("Buttons"),
        Source::Health => Some("Health"),
        Source::Desk => Some("Files"),
        Source::Refusals => Some("Refused calls"),
        Source::Logs => Some("Log groups"),
        Source::Reports => Some("Reports"),
        Source::Safety => Some("Gardens"),
        Source::Section(SettingsSection::Owned { owners: Owners::Scarves, .. }) => Some("Each scarf's own settings"),
        Source::Section(SettingsSection::Owned { .. }) => None,
        Source::Section(section) => Some(section_title(section)),
        Source::Header | Source::Drawn | Source::Scarf | Source::Tendy(_) => None,
    }
}

fn section_title(section: &SettingsSection) -> &'static str {
    match section {
        SettingsSection::Accounts => "Agent programs",
        SettingsSection::Models => "Models",
        SettingsSection::HomeScarves => "Home's scarves",
        SettingsSection::Phone => "Phone",
        SettingsSection::Secrets => "Integrations",
        SettingsSection::Hours => "Your hours",
        SettingsSection::NewGardens => "New gardens",
        SettingsSection::ThisMac => "This Mac",
        SettingsSection::Machines => "Machines",
        SettingsSection::BaseScarves => "Base scarves",
        SettingsSection::Agents => "Each scarf's settings",
        SettingsSection::Appearance => "Appearance",
        SettingsSection::Updates => "Updates",
        SettingsSection::Storage => "Storage",
        SettingsSection::Owned { .. } => "Settings",
    }
}

/// What one region shows, under its id as context, so an entry knows the region it is in (the
/// comments on a page name it).
#[component]
fn Region(id: RegionId, shown: Shown) -> Element {
    use_context_provider(|| id);
    match shown {
        Shown::View(view) => rsx! { Show { view } },
        Shown::Own(own) => rsx! { ShowOwn { own } },
    }
}

/// A pane's head: the breadcrumb from Home to the open board, each board above it a press that
/// rises to it.
#[component]
pub fn PaneHead(path: BoardPath) -> Element {
    let data = use_context::<Signal<Data>>();
    let mut open = use_context::<Signal<BoardPath>>();
    let crumbs: Vec<(Subject, String, Option<u16>)> =
        path.subjects().iter().map(|subject| (subject.clone(), name(subject, &data.read()), garden_slot(subject, &data.read()))).collect();
    let current = crumbs.len().saturating_sub(1);
    let above = current.checked_sub(1).and_then(|at| crumbs.get(at)).map(|(_, name, _)| name.clone());
    rsx! {
        style { {PANE_HEAD} }
        header { "data-pane-head": "",
            if let Some(above) = above {
                Tip { words: format!("Back to {above}"), keys: None, shows: Shows::Always,
                    press: move |tipped: Vec<Attribute>| rsx! {
                        button { "data-pane-back": "", r#type: "button", aria_label: "Back to {above}", onclick: move |_| open.write().rise(), ..tipped,
                            Glyph { d: "m15 18-6-6 6-6" }
                        }
                    },
                }
            }
            nav { aria_label: "Board path",
                for (depth, (subject, name, tile)) in crumbs.into_iter().enumerate() {
                    Tip { key: "{depth}", words: name.clone(), keys: None, shows: Shows::WhenCut,
                        press: move |tipped: Vec<Attribute>| if depth == current {
                            rsx! {
                                span { "data-crumb": "", aria_current: "page", ..tipped,
                                    if let Some(slot) = tile {
                                        Tile { slot }
                                    }
                                    "{name}"
                                }
                            }
                        } else {
                            let subject = subject.clone();
                            rsx! {
                                button { "data-crumb": "", r#type: "button", onclick: move |_| open.write().open(subject.clone()), ..tipped,
                                    if let Some(slot) = tile {
                                        Tile { slot }
                                    }
                                    "{name}"
                                }
                            }
                        },
                    }
                }
            }
        }
    }
}

/// The app's one route: the pane's head over the board open now, and the toasts any entry raises
/// with `dioxus_primitives::toast::use_toast`. Esc rises to the board it was opened from.
#[component]
pub fn Route(board: Filled) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    rsx! {
        ToastProvider { "data-toasts": "",
            div {
                "data-route": "",
                onkeydown: move |event| {
                    if event.key() == Key::Escape {
                        path.write().rise();
                    }
                },
                PaneHead { path: path() }
                Board { key: "{path.read().subjects().last():?}", board }
            }
        }
    }
}

/// What the breadcrumb calls `subject`: its name in `data`, or its id once `data` no longer holds it.
pub(crate) fn name(subject: &Subject, data: &Data) -> String {
    match subject {
        Subject::Home => "Home".to_owned(),
        Subject::Settings => "Settings".to_owned(),
        Subject::Garden(id) => data.gardens.iter().find(|garden| garden.id == *id).map_or_else(|| id.to_string(), |garden| garden.name.clone()),
        Subject::Agent(id) => data.agents.iter().find(|agent| agent.session == *id).map_or_else(|| id.to_string(), |agent| agent.callsign.clone()),
        Subject::CodeTendy(id) => data.code_tendies.iter().find(|tendy| tendy.id == *id).map_or_else(|| id.to_string(), |tendy| tendy.name.clone()),
    }
}
