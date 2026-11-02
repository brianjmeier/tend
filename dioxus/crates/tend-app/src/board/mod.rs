//! The one renderer. Every board, Home's included, is a `Filled` drawn by `Board`: each region in
//! the grid area its template gives it, and under 640 px the same DOM stacked in `stacked` order.
//! The top bar over it is the only chrome. The app's `Signal<Data>` and `Signal<BoardPath>` are
//! root context: the breadcrumb names boards from the one and rises through the other.

use dioxus::prelude::*;
use dioxus_primitives::toast::ToastProvider;
use tend_view::{BoardPath, Data, Filled, RegionId, Shown, Subject};

use crate::catalog::comments::Commenting;
use crate::catalog::conversation::composer::NewAgent;
use crate::catalog::{Show, ShowOwn};

/// The board's layout, then the catalog's entries and the face, each reading the kit's tokens.
const SHEETS: [&str; 5] =
    [include_str!("board.css"), include_str!("../catalog/catalog.css"), include_str!("../catalog/regions.css"), crate::face::SHEETS[0], crate::face::SHEETS[1]];
const TOP_BAR: &str = include_str!("top_bar.css");

/// `board`'s regions that show something, in reading order when stacked; a region with nothing to
/// show takes no space.
#[component]
pub fn Board(board: Filled) -> Element {
    use_context_provider(|| Signal::new(Commenting::default()));
    let mut regions: Vec<_> = board
        .template
        .regions
        .iter()
        .filter_map(|region| board.views.iter().find(|(id, _)| *id == region.id).map(|(_, shown)| (region, shown.clone())))
        .collect();
    regions.sort_by_key(|(region, _)| region.stacked);
    let columns = board.template.regions.iter().fold(1, |columns, region| columns.max(region.area.columns.1.saturating_sub(1)));
    rsx! {
        div { "data-board": "{board.template.id}", style: "--board-columns: {columns}",
            style { {SHEETS.concat()} }
            div { "data-grid": "",
                for (region, shown) in regions {
                    div {
                        key: "{region.id}",
                        "data-region": "{region.id}",
                        style: "--columns: {region.area.columns.0} / {region.area.columns.1}; --rows: {region.area.rows.0} / {region.area.rows.1}",
                        Region { id: region.id.clone(), shown }
                    }
                }
            }
        }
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

/// The breadcrumb from Home to the open board, each board above it a press that rises to it, and
/// the counts of open asks and working agents. The asks count opens Home, where every ask is.
#[component]
pub fn TopBar(path: BoardPath, asks: u32, working: u32) -> Element {
    let data = use_context::<Signal<Data>>();
    let mut open = use_context::<Signal<BoardPath>>();
    let crumbs: Vec<(Subject, String)> = path.subjects().iter().map(|subject| (subject.clone(), name(subject, &data.read()))).collect();
    let current = crumbs.len().saturating_sub(1);
    let asks_word = if asks == 1 { "ask" } else { "asks" };
    rsx! {
        style { {TOP_BAR} }
        header { "data-top-bar": "",
            nav { aria_label: "Board path",
                for (depth, (subject, name)) in crumbs.into_iter().enumerate() {
                    if depth == current {
                        span { "data-crumb": "", aria_current: "page", "{name}" }
                    } else {
                        button { "data-crumb": "", r#type: "button", onclick: move |_| open.write().open(subject.clone()), "{name}" }
                    }
                }
            }
            button {
                "data-count": "asks",
                "data-waiting": asks > 0,
                r#type: "button",
                onclick: move |_| open.write().open(Subject::Home),
                "{asks} {asks_word}"
            }
            span { "data-count": "working", "{working} working" }
            NewAgent {}
        }
    }
}

/// The app's one route: the top bar over the board open now, and the toasts any entry raises with
/// `dioxus_primitives::toast::use_toast`. Esc rises to the board it was opened from.
#[component]
pub fn Route(board: Filled, asks: u32, working: u32) -> Element {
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
                TopBar { path: path(), asks, working }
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
