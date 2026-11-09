//! The catalog: `Show` draws any `View`, with one arm per entry, and `ShowOwn` each of the app's
//! own regions, with one arm per region. Each entry and region lives in its own file, owned by the
//! cluster that builds it, and is a stub until then. Every entry's root element carries `data-view`
//! naming its kind, `unknown` for a draw this build cannot read, and every own region's `data-own`
//! naming the region, so a board and its tests can tell what a region shows.

pub mod ask;
pub mod ask_notices;
pub mod asks_region;
pub mod away;
mod board;
mod card;
mod chip;
pub mod code_tendies;
pub mod code_tendy;
pub mod comments;
pub mod conversation;
pub mod desk;
mod face;
pub mod floating_tendy;
pub mod garden_card;
pub mod goal;
pub mod grid;
pub mod header;
mod heading;
pub mod health;
pub mod home_foot;
mod list;
pub mod logs;
pub mod new_garden;
mod note;
mod opens;
pub mod page;
pub mod plan;
pub mod press;
mod progress;
mod prose;
pub mod refusals;
pub mod reports;
mod row;
pub mod safety;
pub mod setting;
pub mod settings;
mod stack;
pub mod standup;
pub mod time_left;
mod unknown;
pub mod workflow;

use dioxus::prelude::*;
use tend_view::Own;
use tend_wire::next::View;

/// Draws `view`. An entry reads the app's live data, the open board's path, the composer's ports,
/// the wall clock and the daemon's verbs from the context the app root provides
/// (`use_context::<Signal<tend_view::Data>>()`, `Signal<tend_view::BoardPath>`,
/// `conversation::composer::ComposerPorts`, `Arc<dyn tend_world::Clock>`, `Rc<dyn ask::Answers>`,
/// `Rc<dyn press::Actions>`, `Rc<dyn header::SessionVerbs>`, `Rc<dyn desk::DeskFiles>`): a face
/// finds its session's state, callsign and scarf in the data, and an `Opens` press opens its board
/// on the path.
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
        View::Desk(entry) => rsx! { desk::ShowDesk { entry } },
        View::Setting(entry) => rsx! { setting::ShowSetting { entry } },
        View::Press(entry) => rsx! { press::ShowPress { entry } },
        View::TimeLeft(entry) => rsx! { time_left::ShowTimeLeft { entry } },
        View::Opens(entry) => rsx! { opens::ShowOpens { entry } },
        View::Page(entry) => rsx! { page::ShowPage { entry } },
        View::Word(entry) => rsx! { code_tendy::ShowWord { entry } },
        View::Placed(_) => rsx! { div { "data-view": "placed", hidden: true } },
        View::Unknown(value) => rsx! { unknown::ShowUnknown { value } },
    }
}

/// Draws one of the app's own regions from the root context `Show`'s entries read, for the asker,
/// garden, session, code Tendy or Settings section `fill` resolved it to.
#[component]
pub fn ShowOwn(own: Own) -> Element {
    match own {
        Own::Goal(garden) => rsx! { goal::ShowGoal { garden } },
        Own::Standup => rsx! { standup::ShowStandup {} },
        Own::Gardens(garden) => rsx! { garden_card::ShowGardens { garden } },
        Own::CodeTendies => rsx! { code_tendies::ShowCodeTendies {} },
        Own::Asks(asker) => rsx! { asks_region::ShowAsks { asker } },
        Own::Roster(garden) => rsx! { garden_card::ShowRoster { garden } },
        Own::Helpers(session) => rsx! { garden_card::ShowHelpers { session } },
        Own::Plan(garden) => rsx! { plan::ShowPlan { garden } },
        Own::Notes(garden) => rsx! { plan::ShowNotes { garden } },
        Own::Header(session) => rsx! { header::ShowHeader { session } },
        Own::Drawn(session, view) => rsx! { header::ShowDrawn { session, view: *view } },
        Own::Log(tendy) => rsx! { code_tendy::ShowLog { tendy } },
        Own::TendyState(tendy) => rsx! { code_tendy::ShowTendyState { tendy } },
        Own::TendyButtons(tendy) => rsx! { code_tendy::ShowButtons { tendy } },
        Own::Scarf(tendy) => rsx! { code_tendy::ShowScarf { tendy } },
        Own::Section(section) => rsx! { settings::SettingsSection { section } },
        Own::Health => rsx! { health::ShowHealth {} },
        Own::Refusals => rsx! { refusals::ShowRefusals {} },
        Own::Logs => rsx! { logs::ShowLogs {} },
        Own::Reports => rsx! { reports::ShowReports {} },
        Own::Safety => rsx! { safety::ShowSafety {} },
        Own::Foot => rsx! { home_foot::ShowFoot {} },
    }
}
