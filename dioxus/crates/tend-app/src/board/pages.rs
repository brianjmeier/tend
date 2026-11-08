//! A board whose template places its regions on pages, as Settings' does: the list of pages on the
//! left, and the page open now on its own grid. A region's page is its Settings section's, or the
//! one an `Owned` region names; the pages come in the order their first regions stack.

use dioxus::prelude::*;
use dioxus_primitives::tabs::{TabContent, TabList, TabTrigger, Tabs};
use tend_view::{Data, Filled};
use tend_wire::next::{SettingsSection, Source, Template};

use super::{Placed, SHEETS, count, stacks};

/// The page a region of `source` sits on, when a board has pages.
pub fn page_of(source: &Source) -> Option<&str> {
    let Source::Section(section) = source else {
        return matches!(source, Source::Health).then_some("This Mac");
    };
    Some(match section {
        SettingsSection::Hours | SettingsSection::Appearance | SettingsSection::Phone | SettingsSection::Secrets => "General",
        SettingsSection::ThisMac | SettingsSection::Machines | SettingsSection::Storage => "This Mac",
        SettingsSection::Accounts | SettingsSection::Models => "Models",
        SettingsSection::HomeScarves | SettingsSection::BaseScarves | SettingsSection::NewGardens | SettingsSection::Agents => "Scarves",
        SettingsSection::Updates => "Updates",
        SettingsSection::Owned { page, .. } => page,
    })
}

/// `template`'s pages in the order their first regions stack; none for a board with no Settings
/// section, which is drawn on one grid.
pub fn of(template: &Template) -> Vec<String> {
    if !template.regions.iter().any(|region| matches!(region.source, Source::Section(_))) {
        return Vec::new();
    }
    let mut regions: Vec<_> = template.regions.iter().collect();
    regions.sort_by_key(|region| region.stacked);
    let mut pages: Vec<String> = Vec::new();
    for page in regions.iter().filter_map(|region| page_of(&region.source)) {
        if !pages.iter().any(|known| known == page) {
            pages.push(page.to_owned());
        }
    }
    pages
}

#[component]
pub fn Paged(board: Filled, pages: Vec<String>) -> Element {
    let data = use_context::<Signal<Data>>();
    let first = pages.first().cloned().unwrap_or_default();
    let columns = board.template.regions.iter().fold(1, |columns, region| columns.max(region.area.columns.1.saturating_sub(1)));
    rsx! {
        div { "data-board": "{board.template.id}", style: "--board-columns: {columns}",
            style { {SHEETS.concat()} }
            style { {include_str!("pages.css")} }
            Tabs { "data-pages": "", default_value: first, horizontal: false,
                TabList { aria_label: "Settings sections", aria_orientation: "vertical", "data-page-list": "",
                    for (index, page) in pages.iter().enumerate() {
                        TabTrigger { key: "{page}", value: page.clone(), index, "{page}" }
                    }
                }
                for (index, page) in pages.iter().enumerate() {
                    TabContent { key: "{page}", value: page.clone(), index, "data-page": "{page}",
                        div { "data-grid": "",
                            for stack in stacks(on_page(&board, page), columns) {
                                div {
                                    key: "{stack.band}-{stack.span.0}",
                                    "data-stack": "",
                                    style: "--columns: {stack.span.0} / {stack.span.1}; --rows: {stack.band}",
                                    for (region, shown) in stack.regions {
                                        Placed { key: "{region.id}", n: count(&region.source, &shown, &data.read()), region: region.clone(), shown }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/// The regions on `page` that show something, each with what it shows.
fn on_page<'a>(board: &'a Filled, page: &str) -> Vec<(&'a tend_wire::next::Region, tend_view::Shown)> {
    board
        .template
        .regions
        .iter()
        .filter(|region| page_of(&region.source) == Some(page))
        .filter_map(|region| board.views.iter().find(|(id, _)| *id == region.id).map(|(_, shown)| (region, shown.clone())))
        .collect()
}
