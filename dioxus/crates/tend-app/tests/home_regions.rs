//! Home's regions and the Garden roster (A8), rendered on the fixture data.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render};
use dioxus::prelude::*;
use tend_app::catalog::code_tendies::{CodeTendies, CodeTendiesProps, ShowCodeTendies, TendyRow};
use tend_app::catalog::garden_card::{GardenCard, GardenCardProps, GardenCardView, ShowGardens, ShowRoster, ShowRosterProps};
use tend_app::catalog::health::{GroupKind, GroupRow, Health, HealthLog, HealthLogProps, HealthProps, HealthView, LinkRow};
use tend_app::catalog::home_foot::{Foot, FootPart, FootProps, parts_of};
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
fn a_garden_card_wears_its_tile_its_name_opens_it_and_one_word_says_what_most_needs_you() {
    let data = Data::fixture();
    let page = card(payments(&data));

    assert_eq!(page.tagged("button")[0].words(), "Payments");
    assert!(page.tagged("button")[0].attr("onclick").is_some());
    let tile = format!("--gc: var(--color-station-{}-mark)", data.gardens[0].slot);
    assert_eq!(page.with("data-tile")[0].attr("style"), Some(tile.as_str()));
    assert_eq!(page.with("data-st")[0].attr("data-st"), Some("stall"));
    assert_eq!(page.with("data-st")[0].words(), "1 stalled");
    assert_eq!(page.with("data-garden-line")[0].words(), "Refunds go out the day they are asked for");
}

#[test]
fn a_garden_with_a_plan_shows_its_track_and_how_many_shipped_and_on_track_when_nothing_needs_you() {
    use tend_wire::next::{Chip, GardenPlan, Grid, GridRow, View, WorkState};
    let mut data = Data::fixture();
    data.agents.clear();
    let row = |state| GridRow { header: String::new(), beside: Vec::new(), cells: vec![View::Chip(Chip { state })], press: None, menu: Vec::new() };
    let rows = vec![row(WorkState::Done { handed_to: None }), row(WorkState::Idle)];
    data.gardens[0].plan = Some(GardenPlan { corner: String::new(), view: View::Grid(Grid { columns: Vec::new(), rows }), finished: vec![true, false] });

    let page = card(payments(&data));

    assert_eq!(page.with("data-st")[0].words(), "on track");
    assert_eq!(page.with("data-step").len(), 2);
    assert_eq!(page.with("data-step")[0].attr("data-step"), Some("shipped"));
    assert_eq!(page.with("data-garden-meta")[0].words(), "1 of 2 shipped");
    assert!(page.with("data-garden-line").is_empty(), "a track stands where the line would");
}

#[test]
fn asks_take_the_word_when_nothing_has_stalled_and_a_quiet_garden_has_none() {
    let mut data = Data::fixture();
    data.agents.retain(|agent| agent.callsign == "calm-otter");
    assert_eq!(card(payments(&data)).with("data-st")[0].words(), "1 ask");

    data.agents.clear();
    assert!(card(payments(&data)).with("data-st").is_empty());
}

#[test]
fn an_ongoing_garden_says_so_and_one_with_an_end_says_when() {
    let mut data = Data::fixture();
    let mut ongoing = payments(&data);
    ongoing.end_condition = None;
    assert_eq!(card(ongoing).with("data-garden-meta")[0].words(), "ongoing · no end set");

    data.gardens[0].end_met = None;
    assert_eq!(card(payments(&data)).with("data-garden-meta")[0].words(), "Ends when Every refund step ships");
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
fn a_garden_whose_end_is_met_says_why_with_its_two_answers() {
    let data = Data::fixture();
    let page = card(GardenCardView::of(&data.gardens[1], &data));

    assert_eq!(page.with("data-st")[0].words(), "end met");
    assert!(page.with("data-garden-end")[0].words().starts_with("Ends when "));
    let presses: Vec<_> = page.with("data-btn").iter().map(|press| press.words()).collect();
    assert_eq!(presses, ["Confirm and close", "Keep it open"]);
}

#[test]
fn an_end_met_card_names_who_says_so_and_keeps_what_still_needs_you() {
    let mut data = Data::fixture();
    let quiet_heron = "s-quiet-heron".parse().unwrap();
    data.gardens[0].end_met =
        Some(tend_wire::next::EndMet { why: "It all shipped.".to_owned(), by: tend_wire::next::Hand::Session(quiet_heron), at: at("2026-01-05T08:00:00Z") });

    let page = card(payments(&data));

    assert!(page.with("data-garden-end")[0].words().ends_with("quiet-heron says: It all shipped."), "{}", page.with("data-garden-end")[0].words());
    let words: Vec<_> = page.with("data-st").iter().map(|st| st.words()).collect();
    assert_eq!(words, ["end met", "1 stalled", "1 ask"]);
}

#[test]
fn end_met_shows_only_on_a_garden_with_an_end_condition() {
    let mut data = Data::fixture();
    data.gardens[1].end_condition = None;
    let page = card(GardenCardView::of(&data.gardens[1], &data));

    assert!(page.with("data-garden-end").is_empty());
    assert_ne!(page.with("data-st").first().map(|st| st.words()), Some("end met".to_owned()));
}

// traces: A8 keep "A Tendy whose program has no blocking hook shows \"runs ungated\" on its roster row"
#[test]
fn a_tendy_whose_program_has_no_blocking_hook_shows_runs_ungated_on_its_roster_row() {
    let page = render(ShowRoster, ShowRosterProps { garden: "payments".parse().unwrap() }, BoardPath::home());

    let data = Data::fixture();
    let scarf = data.agents.iter().find(|agent| agent.callsign == "swift-wren").unwrap().scarf.to_string();
    let rows = page.with("data-scarf-row");
    let ungated: Vec<_> = rows.iter().filter(|row| !row.with("data-ungated").is_empty()).map(|row| row.attr("data-scarf-row").unwrap()).collect();
    assert_eq!(ungated, [scarf.as_str()]);
    assert_eq!(page.with("data-ungated")[0].words(), "runs ungated");
}

fn gardens(_: ()) -> Element {
    rsx! { ShowGardens { garden: tend_wire::next::HOME } }
}

fn inside_payments(_: ()) -> Element {
    rsx! { ShowGardens { garden: "payments".parse().unwrap() } }
}

// traces: A8 keep "A garden's Gardens region shows a card per garden made just inside it, its faces the agents its Scarves region names"
#[test]
fn a_gardens_own_gardens_region_shows_the_gardens_inside_it_faces_from_its_roster_and_no_new_garden() {
    let mut data = Data::fixture();
    let tax: tend_view::GardenId = "tax".parse().unwrap();
    data.gardens.push(tend_view::Garden { id: tax.clone(), name: "Tax".to_owned(), within: Some("payments".parse().unwrap()), ..data.gardens[1].clone() });
    let standing = data.agents.iter().position(|agent| agent.garden.as_ref() == Some(&"onboarding".parse().unwrap())).unwrap();
    data.agents[standing].garden = Some(tax.clone());
    let roster: Vec<_> = data.agents_in(&tax).map(|agent| agent.session.to_string()).collect();

    let page = common::render_with(inside_payments, (), data.clone(), BoardPath::home());
    let home = common::render_with(gardens, (), data, BoardPath::home());

    let cards: Vec<_> = page.with("data-garden-card").iter().map(|card| card.attr("data-garden-card").unwrap()).collect();
    assert_eq!(cards, ["tax"]);
    assert_eq!(page.with("data-view").iter().filter(|view| view.attr("data-view") == Some("face")).count(), roster.len());
    assert_eq!(roster.len(), 1);
    assert!(page.tagged("button").iter().all(|button| button.words() != "New garden"), "New garden sits only on Home");
    assert!(home.with("data-garden-card").iter().all(|card| card.attr("data-garden-card") != Some("tax")), "Home shows only what sits just inside it");
}

#[test]
fn the_gardens_region_draws_a_card_per_garden_and_a_roster_only_its_gardens_agents() {
    let page = render(gardens, (), BoardPath::home());
    let cards: Vec<_> = page.with("data-garden-card").iter().map(|card| card.attr("data-garden-card").unwrap()).collect();
    assert_eq!(page.with("data-own")[0].attr("data-own"), Some("gardens"));
    assert_eq!(cards, ["payments", "onboarding", "errands"]);
    assert_eq!(page.with("data-btn")[2].words(), "New garden");
    let suggested = page.with("data-garden-new")[0];
    assert_eq!(suggested.with("data-garden-line")[0].words(), "Tendy suggests \"Refund audit\": 3 tasks drafted from your notes on Monday.");
    assert_eq!(suggested.with("data-garden-end")[0].words(), "Every refund since March is checked. Ends when the March batch is checked.");
    assert_eq!(suggested.with("data-garden-meta")[0].words(), "Scarves Builder, Checker · auditor wears Checker");

    let roster = render(ShowRoster, ShowRosterProps { garden: "onboarding".parse().unwrap() }, BoardPath::home());
    assert_eq!(roster.with("data-scarf-row").len(), Data::fixture().gardens[1].scarves.len());
    assert_eq!(roster.with("data-view").iter().filter(|view| view.attr("data-view") == Some("face")).count(), 2, "only its garden's agents");
}

#[test]
fn home_is_not_listed_among_the_gardens() {
    let mut data = Data::fixture();
    let mut home = data.gardens[0].clone();
    home.id = tend_wire::next::HOME;
    data.gardens.push(home);
    let page = common::render_with(gardens, (), data, BoardPath::home());

    assert!(page.with("data-garden-card").iter().all(|card| card.attr("data-garden-card") != Some("home")));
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
    let row = TendyRow::of(&data.code_tendies[0], None);

    assert_eq!(row.tone, tend_view::Tone::Calm);
    let page = render(CodeTendies, CodeTendiesProps { rows: vec![row] }, BoardPath::home());
    assert_eq!(page.tagged("button")[0].words(), "Larder · 3 databases");
    assert!(page.tagged("button")[0].attr("onclick").is_some());
}

// traces: A8 keep "A garden's own code Tendy goes by the garden it tends on Home's Code Tendies, its rules beside it"
#[test]
fn a_gardens_own_code_tendy_goes_by_the_garden_it_tends_with_its_rules_beside_it() {
    let mut data = Data::fixture();
    let payments = data.gardens.iter().find(|garden| garden.name == "Payments").unwrap().id.clone();
    data.code_tendies[0].garden = payments;

    let page = common::render_with(code_tendies, (), data, BoardPath::home());

    let rows: Vec<_> = page.with("data-tendy-row").iter().map(|row| row.tagged("button")[0].words()).collect();
    assert_eq!(rows.last().map(String::as_str), Some("Payments Larder · 3 databases"), "Home's own Tendies come first: {rows:?}");
    assert_eq!(rows[0], "Tunnels · devbox unreachable", "a Tendy standing in Home keeps its own name: {rows:?}");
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
    assert!(page.with("data-groups").is_empty(), "log groups show on Upkeep's board");
    let empty = render(HealthLog, HealthLogProps { groups: Vec::new() }, BoardPath::home());
    assert_eq!(empty.with("data-groups")[0].words(), "Nothing logged since the daemon started");
}

#[test]
fn log_groups_show_newest_first_with_their_count_and_tell_a_refusal_from_a_fault_by_kind() {
    let groups = vec![group(GroupKind::Refused, "plan.claim", "2026-01-05T08:10:00Z", 1), group(GroupKind::Fault, "executor", "2026-01-05T08:50:00Z", 50)];
    let page = render(HealthLog, HealthLogProps { groups }, BoardPath::home());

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

fn foot_said(foot: &tend_wire::next::HealthFoot) -> Vec<FootPart> {
    parts_of(foot, at("2026-01-05T10:42:00Z"), &jiff::tz::TimeZone::UTC)
}

fn all_well() -> tend_wire::next::HealthFoot {
    tend_wire::next::HealthFoot {
        main: Some(tend_wire::next::RungUse::Ready),
        fallback: Some(tend_wire::next::RungUse::Ready),
        links: vec![tend_wire::next::MachineLink { machine: "devbox".to_owned(), link: LinkState::Connected, seen: None }],
        phones: vec![serde_json::from_value(serde_json::json!({ "id": "p", "name": "iPhone", "pairedAt": "2026-01-01T00:00:00Z", "connected": false, "lastSeenAt": "2026-01-05T10:39:00Z" })).unwrap()],
        hours: Some(tend_wire::next::WorkingDay { start: 9, end: 18 }),
    }
}

#[test]
fn the_foot_names_each_thing_in_one_line_and_the_whole_band_opens_settings() {
    let parts = foot_said(&all_well());

    let words: Vec<_> = parts.iter().map(|part| format!("{} {}", part.name, part.words)).collect();
    assert_eq!(words, ["Main ready", "Fallback ready", "Devbox connected", "Phone paired · seen 3m ago", "Your hours 09:00–18:00"]);
    assert!(parts.iter().all(|part| part.tone == Dot::None));
    let page = render(Foot, FootProps { parts }, BoardPath::home());
    let presses = page.tagged("button");
    assert_eq!(presses.len(), 1);
    assert!(presses[0].words().contains("Devbox connected"), "{}", presses[0].words());
    let tip = page.tip_of(presses[0]).unwrap();
    assert_eq!((tip.attr("data-tip"), tip.attr("data-tip-keys")), (Some("Open Settings"), Some("⌘,")));
}

#[test]
fn when_something_is_wrong_the_word_turns_and_the_rest_stays() {
    let mut foot = all_well();
    foot.main = Some(tend_wire::next::RungUse::Spent { until: Some(at("2026-01-05T14:00:00Z")) });
    foot.links[0].link = LinkState::Down { since: at("2026-01-05T10:00:00Z") };

    let parts = foot_said(&foot);

    let word = |name: &str| parts.iter().find(|part| part.name == name).unwrap();
    assert_eq!((word("Main").words.as_str(), word("Main").tone), ("spent · on Fallback", Dot::You));
    assert_eq!(word("Fallback").words, "running");
    assert_eq!((word("Devbox").words.as_str(), word("Devbox").tone), ("unreachable", Dot::Stall));
    assert_eq!(word("Phone").tone, Dot::None);
}

fn word(words: &str, tone: tend_view::Tone) -> tend_view::Word {
    tend_view::Word { words: words.to_owned(), tone }
}

#[test]
fn a_code_tendys_row_says_the_word_it_draws_and_goes_amber_with_no_ask() {
    let mut larder = Data::fixture().code_tendies[0].clone();
    larder.state = tend_wire::next::TendyState::Working { word: "working".to_owned() };

    let row = TendyRow::of(&larder, Some(&word("disk 94%, new leases paused", tend_view::Tone::Amber)));

    assert_eq!(row.line, "disk 94%, new leases paused");
    assert_eq!(row.tone, tend_view::Tone::Amber);
}

#[test]
fn a_code_tendys_health_says_over_its_word_once_it_has_lost_its_rules() {
    let mut larder = Data::fixture().code_tendies[0].clone();
    larder.state = tend_wire::next::TendyState::Stopped { since: at("2026-01-05T08:00:00Z") };

    let row = TendyRow::of(&larder, Some(&word("3 running", tend_view::Tone::Calm)));

    assert_eq!(row.line, "stopped");
    assert_eq!(row.tone, tend_view::Tone::Red);
}
