//! Home's regions and the Garden roster (A8), rendered on the fixture data.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render};
use dioxus::prelude::*;
use tend_app::catalog::code_tendies::{CodeTendies, CodeTendiesProps, ShowCodeTendies, TendyRow};
use tend_app::catalog::garden_card::{GardenCard, GardenCardProps, GardenCardView, ShowGardens, ShowRoster, ShowRosterProps};
use tend_app::catalog::health::{GroupKind, GroupRow, Health, HealthProps, HealthView, LinkRow};
use tend_app::catalog::standup::ShowStandup;
use tend_app::options::Options;
use tend_view::{At, BoardPath, Data, Dot};
use tend_wire::next::LinkState;

fn at(text: &str) -> At {
    text.parse().unwrap()
}

fn payments(data: &Data) -> GardenCardView {
    GardenCardView::of(&data.gardens[0], data)
}

fn card(view: GardenCardView) -> El {
    render(GardenCard, GardenCardProps { card: view }, BoardPath::home())
}

#[test]
fn a_garden_card_names_its_garden_and_goal_and_rolls_its_agents_up_in_words() {
    let page = card(payments(&Data::fixture()));

    let button = &page.tagged("button")[0];
    assert_eq!(button.words(), "Payments");
    assert_eq!(page.with("data-goal")[0].words(), "Refunds go out the day they are asked for");
    assert_eq!(page.with("data-attention")[0].words(), "1 working · 1 stalled · 1 waiting on you");
    assert_eq!(page.with("data-state-dot")[0].attr("data-state-dot"), Some("stall"));
}

#[test]
fn a_garden_cards_roster_groups_faces_by_scarf_in_the_gardens_order() {
    let view = payments(&Data::fixture());

    let callsigns: Vec<_> = view.roster.iter().map(ToString::to_string).collect();
    assert_eq!(callsigns, ["s-calm-otter", "s-bold-finch", "s-quiet-heron", "s-swift-wren"]);
    let page = card(view);
    assert_eq!(page.with("data-face").len(), 4);
}

#[test]
fn a_garden_whose_end_is_met_says_so_and_a_quiet_garden_shows_no_dot_or_count() {
    let data = Data::fixture();
    let page = card(GardenCardView::of(&data.gardens[1], &data));

    assert_eq!(page.with("data-end-met")[0].words(), "end met");
    assert!(page.with("data-state-dot").is_empty());
    assert!(page.with("data-attention").is_empty());
}

#[test]
fn a_garden_card_draws_no_colour_of_its_own_only_its_faces_wear_scarves() {
    let page = card(payments(&Data::fixture()));

    assert!(page.all().iter().all(|el| el.attr("data-edition").is_none() || el.attr("data-face").is_some()));
    assert!(page.with("data-garden-card")[0].attr("style").is_none());
}

// traces: A8 keep "A Tendy whose program has no blocking hook shows \"runs ungated\" on its roster row"
#[test]
fn a_tendy_whose_program_has_no_blocking_hook_shows_runs_ungated_on_its_roster_row() {
    let page = render(ShowRoster, ShowRosterProps { garden: "payments".parse().unwrap() }, BoardPath::home());

    let rows = page.with("data-roster-row");
    let ungated: Vec<_> = rows.iter().filter(|row| !row.with("data-ungated").is_empty()).map(|row| row.attr("data-roster-row").unwrap()).collect();
    assert_eq!(rows.len(), 4);
    assert_eq!(ungated, ["s-swift-wren"]);
    assert_eq!(page.with("data-ungated")[0].words(), "runs ungated");
}

fn gardens(_: ()) -> Element {
    rsx! { ShowGardens {} }
}

#[test]
fn the_gardens_region_draws_a_card_per_garden_and_a_roster_only_its_gardens_agents() {
    let page = render(gardens, (), BoardPath::home());
    let cards: Vec<_> = page.with("data-garden-card").iter().map(|card| card.attr("data-garden-card").unwrap()).collect();
    assert_eq!(page.with("data-own")[0].attr("data-own"), Some("gardens"));
    assert_eq!(cards, ["payments", "onboarding", "errands"]);

    let roster = render(ShowRoster, ShowRosterProps { garden: "onboarding".parse().unwrap() }, BoardPath::home());
    let rows: Vec<_> = roster.with("data-roster-row").iter().map(|row| row.attr("data-roster-row").unwrap()).collect();
    assert_eq!(rows, ["s-still-moth", "s-brave-lark"]);
}

fn code_tendies(_: ()) -> Element {
    rsx! { ShowCodeTendies {} }
}

#[test]
fn code_tendies_each_name_their_state_in_one_line_with_no_face_and_a_tone_when_needed() {
    let page = render(code_tendies, (), BoardPath::home());

    let lines: Vec<_> = page.with("data-state-line").iter().map(|el| el.words()).collect();
    assert_eq!(lines, ["· 3 databases", "· devbox unreachable", "· restarting", "· stopped, all tools refused", "· waiting on you"]);
    let tones: Vec<_> = page.with("data-state-line").iter().map(|el| el.attr("data-tone").unwrap()).collect();
    assert_eq!(tones, ["none", "stall", "none", "stall", "you"]);
    assert!(page.with("data-face").is_empty(), "a code row wears no face");
    let presses = page.with("data-tendy-row").iter().filter(|row| row.tagged("button")[0].attr("onclick").is_some()).count();
    assert_eq!(presses, Data::fixture().code_tendies.len(), "every row opens its Tendy's board");
}

#[test]
fn a_code_tendy_row_opens_its_board_by_its_name() {
    let data = Data::fixture();
    let row = TendyRow::of(&data.code_tendies[0]);

    assert_eq!(row.dot, Dot::None);
    let page = render(CodeTendies, CodeTendiesProps { rows: vec![row] }, BoardPath::home());
    assert_eq!(page.tagged("button")[0].words(), "Pantry · 3 databases");
    assert!(page.tagged("button")[0].attr("onclick").is_some());
}

fn standup(_: ()) -> Element {
    rsx! { ShowStandup {} }
}

#[test]
fn the_standup_is_signed_by_tendy_over_the_words_it_drew() {
    let page = render(standup, (), BoardPath::home());

    assert_eq!(page.with("data-standup-by")[0].words(), "Drawn by Tendy at 09:00");
    assert_eq!(page.tagged("li").len(), 2);
    assert_eq!(page.tagged("h4")[0].words(), "Overnight");
    assert_eq!(page.tagged("p").last().unwrap().words(), "One agent finished.");
}

#[test]
fn before_tendy_has_drawn_the_standup_says_when_it_will() {
    let mut waiting = Data::fixture();
    waiting.drawn.clear();
    let page = common::render_with(standup, (), waiting, BoardPath::home());

    assert_eq!(page.with("data-standup")[0].words(), "Tendy draws this at 09:00.");
    assert!(page.with("data-standup-by").is_empty());
}

fn group(kind: GroupKind, subject: &str, last: &str, count: u32) -> GroupRow {
    GroupRow {
        kind,
        reason: "bad input".to_owned(),
        subject: subject.to_owned(),
        count,
        first: at("2026-01-05T08:00:00Z"),
        last: at(last),
        words: "the last words".to_owned(),
    }
}

fn health(groups: Vec<GroupRow>) -> El {
    let links = vec![
        LinkRow { machine: "mac".to_owned(), state: LinkState::Connected },
        LinkRow { machine: "devbox".to_owned(), state: LinkState::Down { since: at("2026-01-05T08:40:00Z") } },
    ];
    render(Health, HealthProps { h: HealthView { build: "abc1234".to_owned(), links, groups, held: Vec::new() } }, BoardPath::home())
}

#[test]
fn the_health_region_shows_the_build_and_each_link_in_words() {
    let page = health(Vec::new());

    assert_eq!(page.with("data-build")[0].words(), "Build abc1234");
    let links: Vec<_> = page.with("data-link").iter().map(|el| el.words()).collect();
    assert_eq!(links, ["mac: connected", "devbox: down since 2026-01-05T08:40:00Z"]);
    assert_eq!(page.with("data-groups")[0].words(), "Nothing logged since the daemon started");
}

#[test]
fn log_groups_show_newest_first_with_their_count_and_tell_a_refusal_from_a_fault_by_kind() {
    let page =
        health(vec![group(GroupKind::Refused, "plan.claim", "2026-01-05T08:10:00Z", 1), group(GroupKind::Fault, "executor", "2026-01-05T08:50:00Z", 50)]);

    let groups = page.with("data-group");
    assert_eq!(groups.iter().map(|el| el.attr("data-group").unwrap()).collect::<Vec<_>>(), ["fault", "refused"]);
    assert!(groups[0].words().starts_with("fault: executor, bad input · 50 times, last"));
    assert!(groups[1].words().contains("once"));
}

#[test]
fn while_automations_are_off_health_lists_what_they_hold_and_nothing_when_none_is_held() {
    let held = vec!["Lander: start reviewer".to_owned(), "Lander: pushing to refs/heads/totals".to_owned()];
    let page = render(Health, HealthProps { h: HealthView { build: "abc1234".to_owned(), links: Vec::new(), groups: Vec::new(), held } }, BoardPath::home());

    let shown = page.with("data-held");
    assert!(shown[0].words().starts_with("Automations are off"), "{}", shown[0].words());
    assert!(shown[0].words().contains("Lander: start reviewer") && shown[0].words().contains("pushing to refs/heads/totals"));
    assert!(health(Vec::new()).with("data-held").is_empty());
}

// traces: A8 not "A diagnose command"
#[test]
fn the_app_takes_no_diagnose_command_its_health_region_shows_what_diagnose_printed() {
    let refused = Options::parse(vec!["diagnose".to_owned()], Some("/tmp/tend.sock".to_owned()));

    assert_eq!(refused, Err("unknown argument diagnose".to_owned()));
}
