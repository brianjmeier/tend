//! The catalog: `Show` draws any `View`, with one arm per entry. Each entry lives in its own file,
//! owned by the cluster that builds it, and is a stub until then. Every entry's root element carries
//! `data-view` naming its kind, `unknown` for a draw this build cannot read, so a board and its
//! tests can tell what a region shows.

mod ask;
mod board;
mod card;
mod chip;
pub mod conversation;
mod desk;
mod face;
mod grid;
mod heading;
mod list;
mod note;
mod opens;
mod page;
mod press;
mod progress;
mod prose;
mod row;
mod setting;
mod stack;
mod terminal;
mod time_left;
mod unknown;

use dioxus::prelude::*;
use tend_wire::next::View;

/// Draws `view`. An entry reads the app's live data and the open board's path from the context the
/// app root provides (`use_context::<Signal<tend_view::Data>>()`, `Signal<tend_view::BoardPath>`):
/// a face finds its session's state, callsign and scarf in the data, and an `Opens` press opens its
/// board on the path.
#[component]
pub fn Show(view: View) -> Element {
    match view {
        View::Stack(entry) => rsx! { stack::ShowStack { entry } },
        View::Row(entry) => rsx! { row::ShowRow { entry } },
        View::Card(entry) => rsx! { card::ShowCard { entry } },
        View::Heading(entry) => rsx! { heading::ShowHeading { entry } },
        View::Prose(entry) => rsx! { prose::ShowProse { entry } },
        View::List(entry) => rsx! { list::ShowList { entry } },
        View::Chip(entry) => rsx! { chip::ShowChip { entry } },
        View::Face(entry) => rsx! { face::ShowFace { entry } },
        View::Grid(entry) => rsx! { grid::ShowGrid { entry } },
        View::Ask(entry) => rsx! { ask::ShowAsk { entry } },
        View::Note(entry) => rsx! { note::ShowNote { entry } },
        View::Progress(entry) => rsx! { progress::ShowProgress { entry } },
        View::Board(entry) => rsx! { board::ShowBoard { entry } },
        View::Conversation(entry) => rsx! { conversation::ShowConversation { entry } },
        View::Terminal(entry) => rsx! { terminal::ShowTerminal { entry } },
        View::Desk(entry) => rsx! { desk::ShowDesk { entry } },
        View::Setting(entry) => rsx! { setting::ShowSetting { entry } },
        View::Press(entry) => rsx! { press::ShowPress { entry } },
        View::TimeLeft(entry) => rsx! { time_left::ShowTimeLeft { entry } },
        View::Opens(entry) => rsx! { opens::ShowOpens { entry } },
        View::Page(entry) => rsx! { page::ShowPage { entry } },
        View::Unknown(value) => rsx! { unknown::ShowUnknown { value } },
    }
}
