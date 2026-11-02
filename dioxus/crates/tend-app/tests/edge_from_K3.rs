//! What K3's regions (A8 home regions, A9 asks, A10 transcript, A12 agent header, A13 desk, A15
//! plan grid, A20/A21 settings, A25 workflow) need from K2's A1 tokens, A3 catalog, A4 board and A5
//! face: the tokens they style on, the entries they compose, the region a view lands in, the counts
//! in the top bar, toasts under the route, and a face drawn from live data.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render, render_with};
use serde_json::json;
use tend_app::board::{Board, BoardProps, Route, RouteProps, TopBar, TopBarProps};
use tend_app::catalog::{Show, ShowProps};
use tend_app::face::{Face, FaceProps};
use tend_view::fixture::templates;
use tend_view::{At, BoardPath, Data, Dot, Filled, Pose, Resolved, Subject, Templates, View, fill};
use tend_wire::next::{Opens, Prose};

fn now() -> At {
    "2026-01-05T09:00:00Z".parse().unwrap_or_else(|_| panic!("not a time"))
}

fn filled(subject: &Subject) -> Filled {
    let templates = Templates::new(templates()).unwrap();
    fill(subject, templates.for_subject(subject), &Data::fixture(), now())
}

fn show(view: View) -> El {
    render(Show, ShowProps { view }, BoardPath::home())
}

fn by<'a>(page: &'a El, name: &str, value: &str) -> Vec<&'a El> {
    page.all().into_iter().filter(|el| el.attr(name) == Some(value)).collect()
}

#[test]
fn the_board_draws_a_region_for_each_filled_view_and_none_for_an_empty_one() {
    let board = filled(&Subject::Home);
    let page = render(Board, BoardProps { board: board.clone() }, BoardPath::home());
    let drawn: Vec<&str> = page.with("data-region").iter().filter_map(|el| el.attr("data-region")).collect();
    let mut expected: Vec<(u8, &str)> =
        board.template.regions.iter().filter(|r| board.views.iter().any(|(id, _)| id == &r.id)).map(|r| (r.stacked, r.id.as_str())).collect();
    expected.sort();
    assert_eq!(drawn, expected.iter().map(|(_, id)| *id).collect::<Vec<_>>(), "filled regions in stacked order, empty ones absent");
    for region in page.with("data-region") {
        let held = !region.with("data-view").is_empty() || !region.with("data-own").is_empty();
        assert!(held, "{:?} holds its view or the app's own region", region.attr("data-region"));
    }
}

#[test]
fn an_agent_board_lands_desk_and_chat_in_their_regions() {
    let board = filled(&Subject::Agent("s-bold-finch".parse().unwrap()));
    let page = render(Board, BoardProps { board }, BoardPath::home());
    for (region, kind) in [("chat", "conversation"), ("desk", "desk"), ("header", "face")] {
        let el = by(&page, "data-region", region);
        assert_eq!(el.len(), 1, "one {region} region");
        assert!(!by(el[0], "data-view", kind).is_empty(), "{region} holds a {kind}");
    }
}

#[test]
fn the_top_bar_counts_asks_and_working_in_words() {
    let page = render(TopBar, TopBarProps { path: BoardPath::home(), asks: 2, working: 3 }, BoardPath::home());
    let counts: Vec<String> = page.with("data-count").iter().map(|el| el.words()).collect();
    assert!(counts.iter().any(|w| w == "2 asks"), "{counts:?}");
    assert!(counts.iter().any(|w| w == "3 working"), "{counts:?}");
    let one = render(TopBar, TopBarProps { path: BoardPath::home(), asks: 1, working: 0 }, BoardPath::home());
    assert!(one.with("data-count").iter().any(|el| el.words() == "1 ask"));
}

#[test]
fn the_route_puts_a_toast_host_over_the_board() {
    let page = render(Route, RouteProps { board: filled(&Subject::Home), asks: 0, working: 0 }, BoardPath::home());
    assert!(!page.with("data-toasts").is_empty(), "an entry under the route can raise a toast");
    assert!(!page.with("data-top-bar").is_empty());
    assert!(!page.with("data-board").is_empty());
}

#[test]
fn a_face_entry_reads_its_agent_from_live_data() {
    let page = show(View::Face(tend_wire::next::Face { session: "s-quiet-heron".parse().unwrap() }));
    let face = page.with("data-face");
    assert_eq!(face.len(), 1);
    assert_eq!(face[0].attr("role"), Some("img"));
    let name = face[0].attr("aria-label").unwrap_or_default();
    assert!(name.contains("quiet-heron") && name.contains("Builder"), "{name}");
    assert_eq!(face[0].with("data-state-dot").first().and_then(|el| el.attr("data-state-dot")), Some("stall"));
}

#[test]
fn a_face_for_a_session_the_data_lacks_still_draws() {
    let mut data = Data::fixture();
    data.agents.clear();
    let page = render_with(Show, ShowProps { view: View::Face(tend_wire::next::Face { session: "s-gone".parse().unwrap() }) }, data, BoardPath::home());
    assert_eq!(page.with("data-face").len(), 1, "never a blank where a face was");
}

fn face(slot: u8, dot: Dot) -> El {
    let resolved = Resolved { dot, pose: Pose::Quiet, word: "idle".to_owned() };
    render(Face, FaceProps { callsign: "bold-finch".to_owned(), scarf: "Builder".to_owned(), scarf_slot: slot, resolved }, BoardPath::home())
}

#[test]
fn a_face_wears_its_slot_ring_and_a_dot_only_when_there_is_one() {
    let plain = face(2, Dot::None);
    assert!(plain.with("data-state-dot").is_empty());
    let styles: String = plain.all().iter().filter_map(|el| el.attr("style")).collect();
    assert!(styles.contains("--color-station-2-mark"), "{styles}");
    assert_eq!(face(2, Dot::You).with("data-state-dot")[0].attr("data-state-dot"), Some("you"));
    let grey: String = face(0, Dot::None).all().iter().filter_map(|el| el.attr("style")).collect();
    assert!(!grey.contains("--color-station-"), "slot 0 wears no station colour: {grey}");
}

#[test]
fn an_unknown_entry_is_the_cant_show_this_box() {
    let page = show(View::Unknown(json!({ "kind": "sparkle", "x": 1 })));
    let note = by(&page, "role", "note");
    assert_eq!(note.len(), 1);
    assert!(note[0].words().contains("Can't show this"), "{}", note[0].words());
}

#[test]
fn prose_shows_raw_html_as_text_and_links_only_on_safe_schemes() {
    let markdown = "<script>alert(1)</script>\n\n[bad](javascript:alert(1)) and [good](https://example.com) ![logo](https://example.com/x.png)";
    let page = show(View::Prose(Prose { markdown: markdown.to_owned() }));
    assert!(page.tagged("script").is_empty());
    assert!(page.tagged("img").is_empty(), "an image fetches nothing");
    assert!(page.words().contains("<script>"), "{}", page.words());
    let links: Vec<Option<&str>> = page.tagged("a").iter().map(|a| a.attr("href")).collect();
    assert_eq!(links, vec![Some("https://example.com")]);
    assert!(page.words().contains("logo"));
}

#[test]
fn an_opens_entry_is_a_button_named_by_its_label() {
    let page = show(View::Opens(Opens { label: "Payments".to_owned(), subject: Subject::Garden("payments".parse().unwrap()) }));
    let buttons = page.tagged("button");
    assert_eq!(buttons.len(), 1);
    assert!(buttons[0].words().contains("Payments"));
}

#[test]
fn the_tokens_carry_every_station_slot_colour_the_regions_style_on() {
    let sheet = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/tailwind.css")).unwrap();
    for slot in 1..=6 {
        assert!(sheet.contains(&format!("--color-station-{slot}-mark")), "slot {slot}");
    }
    for token in ["--color-ink", "--color-line-strong", "--color-card"] {
        assert!(sheet.contains(token), "{token}");
    }
}
