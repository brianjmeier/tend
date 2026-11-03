//! A code Tendy's board (A8): state, buttons, log and scarf, rendered on fixture data.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::render_with;
use tend_app::catalog::code_tendy::{
    ScarfRegion, ScarfRegionProps, ShowButtons, ShowButtonsProps, ShowTendyState, ShowTendyStateProps, TendyLog, TendyLogProps,
};
use tend_view::{BoardPath, Data, RegionId, TendyDrawn, Tone, View, Word};
use tend_wire::next::{Prose, Row, ScarfWords, Stack, TendyLogKind, TendyLogLine, TendyState};

fn larder(data: &Data) -> tend_view::TendyId {
    data.code_tendies[0].id.clone()
}

fn drew(data: &mut Data, region: &str, view: View) {
    let (tendy, region): (_, RegionId) = (larder(data), region.parse().unwrap());
    data.tendy_drawn.push(TendyDrawn { tendy, region, view });
}

#[test]
fn its_state_says_its_word_in_tone_then_the_facts_it_drew_and_no_composer() {
    let mut data = Data::fixture();
    let fact = View::Row(Row { items: vec![View::Prose(Prose { markdown: "Leases".to_owned() }), View::Prose(Prose { markdown: "14 live".to_owned() })] });
    drew(&mut data, "state", View::Stack(Stack { items: vec![View::Word(Word { words: "disk 94%".to_owned(), tone: Tone::Amber }), fact] }));
    let tendy = larder(&data);

    let page = render_with(ShowTendyState, ShowTendyStateProps { tendy }, data, BoardPath::home());

    assert_eq!(page.with("data-face")[0].attr("data-edition"), Some("grey"));
    assert_eq!(page.tagged("h2")[0].words(), "Larder");
    assert_eq!(page.with("data-st")[0].attr("data-st"), Some("you"));
    assert_eq!(page.with("data-st")[0].words(), "disk 94%");
    assert!(page.with("data-tendy-facts")[0].words().contains("14 live"));
    assert!(page.tagged("textarea").is_empty());
}

#[test]
fn a_stopped_tendy_offers_start_it_again_and_no_pause() {
    let mut data = Data::fixture();
    data.code_tendies[0].state = TendyState::Stopped { since: "2026-01-05T08:00:00Z".parse().unwrap() };
    let tendy = larder(&data);

    let state = render_with(ShowTendyState, ShowTendyStateProps { tendy: tendy.clone() }, data.clone(), BoardPath::home());
    let buttons = render_with(ShowButtons, ShowButtonsProps { tendy }, data, BoardPath::home());

    assert_eq!(state.tagged("button")[0].words(), "Start it again");
    assert!(buttons.tagged("button").is_empty());
}

#[test]
fn its_buttons_are_what_it_drew_and_pausing_it() {
    let mut data = Data::fixture();
    data.code_tendies[0].state = TendyState::Working { word: "working".to_owned() };
    let press = tend_wire::next::Press { label: "Clear".to_owned(), action: "clear".parse().unwrap(), input: serde_json::json!({}), glyph: None };
    drew(&mut data, "buttons", View::Stack(Stack { items: vec![View::Press(press)] }));
    let tendy = larder(&data);

    let page = render_with(ShowButtons, ShowButtonsProps { tendy }, data, BoardPath::home());

    let presses: Vec<_> = page.tagged("button").iter().map(|press| press.words()).collect();
    assert_eq!(presses, ["Clear", "Pause Larder"]);
}

#[test]
fn the_safety_gate_cannot_be_paused_from_its_board() {
    let data = Data::fixture();
    let gate = data.code_tendies.iter().find(|tendy| tendy.scarf.as_str() == "safety-gate").unwrap().clone();
    let mut data = data;
    data.code_tendies.iter_mut().for_each(|tendy| {
        if tendy.id == gate.id {
            tendy.state = TendyState::Working { word: "on".to_owned() };
        }
    });

    let page = render_with(ShowButtons, ShowButtonsProps { tendy: gate.id }, data, BoardPath::home());

    assert!(page.tagged("button").is_empty());
}

#[test]
fn its_log_reads_newest_first_a_warning_told_by_its_kind() {
    let line = |at: &str, kind, words: &str| TendyLogLine { at: at.parse().unwrap(), kind, words: words.to_owned() };
    let rows = vec![line("2026-01-05T09:00:00Z", TendyLogKind::Did, "Morning check"), line("2026-01-05T10:42:00Z", TendyLogKind::Warning, "Disk 94%")];

    let page = render_with(TendyLog, TendyLogProps { rows }, Data::fixture(), BoardPath::home());

    let lines = page.with("data-log");
    assert_eq!(lines[0].attr("data-log"), Some("warning"));
    assert!(lines[0].words().starts_with("10:42"));
    assert_eq!(lines[1].attr("data-log"), Some("did"));
}

#[test]
fn its_scarf_lists_tools_and_rules_in_words() {
    let words = ScarfWords { tools: vec!["Seed a lease".to_owned()], rules: vec!["One lease per agent".to_owned()] };

    let page = render_with(ScarfRegion, ScarfRegionProps { garden: "Home".to_owned(), words }, Data::fixture(), BoardPath::home());

    assert_eq!(page.with("data-scarf-where")[0].words(), "Home");
    assert_eq!(page.tagged("li").iter().map(|li| li.words()).collect::<Vec<_>>(), ["Seed a lease", "One lease per agent"]);
}
