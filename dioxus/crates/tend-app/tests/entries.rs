//! The generic catalog entries (A3), each drawn through `Show` as a board would draw it.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::collections::BTreeSet;
use std::time::Duration;

use common::{El, render};
use tend_app::catalog::{Show, ShowProps};
use tend_view::{BoardPath, Subject, View, WorkState};
use tend_wire::next::{Card, Chip, Heading, List, Opens, Progress, Prose, Row, Stack};

fn show(view: View) -> El {
    render(Show, ShowProps { view }, BoardPath::home())
}

/// The kind each element on the page says it shows, outermost first.
fn kinds(page: &El) -> Vec<&str> {
    page.with("data-view").iter().map(|el| el.attr("data-view").unwrap()).collect()
}

fn heading(text: &str, level: u8) -> View {
    View::Heading(Heading { text: text.to_owned(), level })
}

fn prose(html: &str) -> View {
    View::Prose(Prose { html: html.to_owned() })
}

// traces: A3 not "KI-27: a page drawing its own primitive"
#[test]
fn a_container_draws_every_item_through_the_catalog_in_its_order() {
    let items = || vec![heading("Refund webhook", 2), prose("<p>2 of 6 steps shipped</p>")];
    let containers = [
        (View::Stack(Stack { items: items() }), "stack"),
        (View::Row(Row { items: items() }), "row"),
        (View::Card(Card { items: items() }), "card"),
        (View::List(List { items: items() }), "list"),
    ];

    for (container, kind) in containers {
        let page = show(container);

        assert_eq!(kinds(&page), [kind, "heading", "prose"]);
    }
}

#[test]
fn a_list_holds_each_item_in_its_own_list_item() {
    let page = show(View::List(List { items: vec![heading("One", 3), heading("Two", 3)] }));

    let list = page.tagged("ul");
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].children.iter().map(|item| (item.tag, item.words())).collect::<Vec<_>>(), [("li", "One".to_owned()), ("li", "Two".to_owned())]);
}

#[test]
fn a_heading_is_the_html_heading_of_its_level_kept_between_one_and_six() {
    let tag = |level| show(heading("Payments", level)).with("data-view")[0].tag;

    assert_eq!([0, 1, 2, 3, 4, 5, 6, 9].map(tag), ["h1", "h1", "h2", "h3", "h4", "h5", "h6", "h6"]);
    assert_eq!(show(heading("Payments", 2)).words(), "Payments");
}

#[test]
fn prose_shows_the_html_the_daemon_rendered_as_markup() {
    let page = show(prose("<p>2 of <em>6</em> shipped</p>"));

    let el = page.with("data-view")[0];
    assert_eq!(el.attr("dangerous_inner_html"), Some("<p>2 of <em>6</em> shipped</p>"));
    assert_eq!(el.words(), "");
}

#[test]
fn a_chip_shows_its_states_word_and_colours_only_what_needs_the_person() {
    let chip = |state| {
        let page = show(View::Chip(Chip { state }));
        let el = page.with("data-view")[0];
        (el.words(), el.attr("data-dot").unwrap().to_owned())
    };

    assert_eq!(chip(WorkState::Working { verb: "building".to_owned() }), ("building".to_owned(), "none".to_owned()));
    assert_eq!(chip(WorkState::Stalled { silent_for: Duration::from_secs(18 * 60) }), ("silent 18 min".to_owned(), "stall".to_owned()));
    assert_eq!(
        chip(WorkState::WaitingOnYou { ask: "ask-7".parse().unwrap(), since: "2026-01-05T08:02:00Z".parse().unwrap() }),
        ("waiting on you".to_owned(), "you".to_owned())
    );
}

#[test]
fn progress_shows_a_bar_and_says_how_far_in_words() {
    let page = show(View::Progress(Progress { value: 2, max: 6 }));

    let bar = page.tagged("progress");
    assert_eq!(bar.len(), 1);
    assert_eq!((bar[0].attr("value"), bar[0].attr("max")), (Some("2"), Some("6")));
    assert_eq!(page.words(), "2 of 6");
}

#[test]
fn an_opens_entry_is_a_button_named_by_its_label() {
    let page = show(View::Opens(Opens { label: "Payments".to_owned(), subject: Subject::Garden("payments".parse().unwrap()) }));

    let press = page.with("data-view")[0];
    let glyph = &press.children[0];
    assert_eq!((press.tag, press.attr("type"), press.text.as_str()), ("button", Some("button"), "Payments"));
    assert_eq!((glyph.attr("aria-hidden"), glyph.words()), (Some("true"), "→".to_owned()));
    assert!(press.attr("onclick").is_some());
}

#[test]
fn a_draw_this_build_cannot_show_says_so_and_names_what_it_was() {
    let unknown = show(View::from_value(serde_json::json!({ "kind": "sparkline", "points": [1, 2] })));
    let unreadable = show(View::from_value(serde_json::json!({ "kind": "heading", "text": "no level" })));
    let unnamed = show(View::from_value(serde_json::json!({ "items": [] })));

    assert_eq!([&unknown, &unreadable, &unnamed].map(El::words), ["Can't show this sparkline", "Can't show this heading", "Can't show this"]);
    assert_eq!(kinds(&unknown), ["unknown"]);
}

/// Every arm of `View`. The match has no wildcard, so a new arm fails to build here until it is
/// listed, and listing it makes the next test ask for its fixture.
fn arm(view: &View) -> &'static str {
    match view {
        View::Stack(_) => "stack",
        View::Row(_) => "row",
        View::Card(_) => "card",
        View::Heading(_) => "heading",
        View::Prose(_) => "prose",
        View::List(_) => "list",
        View::Chip(_) => "chip",
        View::Face(_) => "face",
        View::Grid(_) => "grid",
        View::Ask(_) => "ask",
        View::Note(_) => "note",
        View::Progress(_) => "progress",
        View::Board(_) => "board",
        View::Conversation(_) => "conversation",
        View::Terminal(_) => "terminal",
        View::Desk(_) => "desk",
        View::Setting(_) => "setting",
        View::Press(_) => "press",
        View::TimeLeft(_) => "timeLeft",
        View::Opens(_) => "opens",
        View::Page(_) => "page",
        View::Unknown(_) => "unknown",
    }
}

const ARMS: [&str; 22] = [
    "stack",
    "row",
    "card",
    "heading",
    "prose",
    "list",
    "chip",
    "face",
    "grid",
    "ask",
    "note",
    "progress",
    "board",
    "conversation",
    "terminal",
    "desk",
    "setting",
    "press",
    "timeLeft",
    "opens",
    "page",
    "unknown",
];

const FIXTURE: &str = include_str!("../../tend-wire/fixtures/next/view.json");

fn fixture_views(view: View, into: &mut Vec<View>) {
    let nested = match &view {
        View::Stack(Stack { items }) | View::Row(Row { items }) | View::Card(Card { items }) | View::List(List { items }) => items.clone(),
        View::Grid(grid) => grid.rows.iter().flat_map(|row| row.cells.clone()).collect(),
        _ => Vec::new(),
    };
    into.push(view);
    nested.into_iter().for_each(|view| fixture_views(view, into));
}

// traces: A3 test "a new arm without a fixture fails the suite"
#[test]
fn every_arm_of_the_catalog_has_a_fixture_that_draws_through_it() {
    let mut views = Vec::new();
    serde_json::from_str::<Vec<View>>(FIXTURE).unwrap().into_iter().for_each(|view| fixture_views(view, &mut views));

    let drawn: BTreeSet<&str> = views.iter().map(arm).collect();
    let shown: BTreeSet<String> = views.into_iter().map(|view| kinds(&show(view))[0].to_owned()).collect();

    assert_eq!(drawn, ARMS.into_iter().collect(), "an arm with no fixture in tend-wire/fixtures/next/view.json");
    assert_eq!(shown, ARMS.into_iter().map(str::to_owned).collect());
}
