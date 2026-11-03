#![allow(clippy::unwrap_used, clippy::expect_used)]

use tend_view::fixture::templates;
use tend_view::{At, Data, Filled, Own, Shown, Subject, Template, Templates, View, fill};
use tend_wire::next::{AskEntry, Asker, Card, Conversation, Desk, Face, Opens, Prose, Row, Stack};

/// Twenty minutes after the fixture's tunnels outage began.
fn now() -> At {
    "2026-01-05T09:00:00Z".parse().unwrap()
}

fn board(subject: Subject) -> Filled {
    let shipped = Templates::new(templates()).unwrap();
    fill(&subject, shipped.for_subject(&subject), &Data::fixture(), now())
}

fn region(filled: &Filled, id: &str) -> Option<View> {
    filled.views.iter().find(|(region, _)| region.as_str() == id).map(|(_, shown)| match shown {
        Shown::View(view) => view.clone(),
        Shown::Own(own) => panic!("{id} shows the app's own {own:?}"),
    })
}

fn own(filled: &Filled, id: &str) -> Option<Own> {
    filled.views.iter().find(|(region, _)| region.as_str() == id).and_then(|(_, shown)| match shown {
        Shown::Own(own) => Some(own.clone()),
        Shown::View(_) => None,
    })
}

#[test]
fn each_settings_section_shows_the_apps_own_section_region_beside_the_refusals_and_the_logs() {
    let filled = board(Subject::Settings);

    let sections: Vec<Own> = filled.views.iter().filter_map(|(id, _)| own(&filled, id.as_str())).collect();

    assert!(!sections.is_empty(), "the Settings board showed no section");
    assert!(sections.iter().all(|own| matches!(own, Own::Section(_) | Own::Refusals | Own::Logs)), "{sections:?}");
    assert_eq!(sections.iter().filter(|own| matches!(own, Own::Refusals | Own::Logs)).count(), 2, "{sections:?}");
}

fn filled_regions(filled: &Filled) -> Vec<&str> {
    filled.views.iter().map(|(region, _)| region.as_str()).collect()
}

fn agent(callsign: &str) -> Subject {
    Subject::Agent(format!("s-{callsign}").parse().unwrap())
}

fn face(callsign: &str) -> View {
    View::Face(Face { session: format!("s-{callsign}").parse().unwrap() })
}

fn ask(callsign: &str, id: &str) -> View {
    View::Ask(AskEntry { from: Asker::Session(format!("s-{callsign}").parse().unwrap()), ask: id.parse().unwrap() })
}

fn prose(markdown: &str) -> View {
    View::Prose(Prose { markdown: markdown.to_owned() })
}

fn opens(label: &str, subject: Subject) -> View {
    View::Opens(Opens { label: label.to_owned(), subject })
}

fn stack(items: Vec<View>) -> View {
    View::Stack(Stack { items })
}

fn row(items: Vec<View>) -> View {
    View::Row(Row { items })
}

#[test]
fn a_filled_board_keeps_its_template_and_fills_only_regions_it_has_something_for() {
    let filled = board(Subject::Home);

    assert_eq!(filled.template.id.as_str(), "home");
    assert_eq!(filled_regions(&filled), ["standup", "asks", "gardens", "code-tendies", "chat", "settings", "health"]);
}

#[test]
fn homes_chat_region_shows_the_home_tendys_conversation() {
    let filled = board(Subject::Home);

    assert_eq!(region(&filled, "chat"), Some(View::Conversation(Conversation { session: "s-tendy".parse().unwrap() })));
}

#[test]
fn home_without_a_tendy_the_data_holds_leaves_its_chat_region_empty() {
    let home = |home_tendy: Option<&str>| {
        let data = Data { home_tendy: home_tendy.map(|session| session.parse().unwrap()), ..Data::fixture() };
        region(&fill(&Subject::Home, &templates()[0], &data, now()), "chat")
    };

    assert_eq!(home(None), None);
    assert_eq!(home(Some("s-gone")), None);
}

#[test]
fn homes_asks_region_collects_every_open_ask_a_code_tendys_among_them() {
    let filled = board(Subject::Home);

    let landers = View::Ask(AskEntry { from: Asker::Tendy("lander".parse().unwrap()), ask: "ask-9".parse().unwrap() });
    assert_eq!(region(&filled, "asks"), Some(stack(vec![ask("calm-otter", "ask-7"), ask("bold-finch", "ask-8"), landers])));
}

#[test]
fn an_agents_asks_region_holds_only_its_own_asks() {
    let asking = board(agent("calm-otter"));
    let quiet = board(agent("swift-wren"));

    assert_eq!(region(&asking, "asks"), Some(stack(vec![ask("calm-otter", "ask-7")])));
    assert_eq!(region(&quiet, "asks"), None);
}

#[test]
fn each_garden_card_opens_its_garden_and_shows_its_goal_and_its_roster() {
    let filled = board(Subject::Home);

    let Some(View::Stack(Stack { items: cards })) = region(&filled, "gardens") else { panic!("no garden cards") };
    let payments = Subject::Garden("payments".parse().unwrap());
    let faces = row(["calm-otter", "bold-finch", "quiet-heron", "swift-wren"].map(face).to_vec());
    assert_eq!(cards.len(), 3);
    assert_eq!(cards[0], View::Card(Card { items: vec![opens("Payments", payments), prose("Refunds go out the day they are asked for"), faces] }));
}

#[test]
fn homes_code_tendies_region_is_the_apps_own() {
    let filled = board(Subject::Home);

    let shown = filled.views.iter().find(|(id, _)| id.as_str() == "code-tendies").map(|(_, shown)| shown);
    assert_eq!(shown, Some(&Shown::Own(Own::CodeTendies)));
}

#[test]
fn every_code_tendy_state_reads_as_one_line() {
    let lines: Vec<View> = ["pantry", "tunnels", "upkeep", "safety-gate", "lander"]
        .into_iter()
        .map(|id| region(&board(Subject::CodeTendy(id.parse().unwrap())), "state").unwrap())
        .collect();

    assert_eq!(lines, ["3 databases", "devbox unreachable for 20 min", "restarting for 2 min", "stopped for 1 h", "waiting on you"].map(prose));
}

#[test]
fn homes_settings_band_opens_the_settings_board() {
    let filled = board(Subject::Home);

    assert_eq!(region(&filled, "settings"), Some(opens("Settings", Subject::Settings)));
}

#[test]
fn an_agents_board_holds_its_face_its_chat_its_desk_and_what_it_drew() {
    let finch = board(agent("bold-finch"));
    let session = || "s-bold-finch".parse().unwrap();

    assert_eq!(filled_regions(&finch), ["header", "asks", "chat", "card", "desk"]);
    assert_eq!(own(&finch, "header"), Some(Own::Header(session())));
    assert_eq!(region(&finch, "chat"), Some(View::Conversation(Conversation { session: session() })));
    assert_eq!(region(&finch, "desk"), Some(View::Desk(Desk { session: session() })));
    assert_eq!(region(&finch, "card"), Some(Data::fixture().drawn[0].view.clone()));
}

#[test]
fn what_one_agent_drew_never_shows_on_another_agents_board() {
    let otter = board(agent("calm-otter"));

    assert_eq!(region(&otter, "card"), None);
}

#[test]
fn a_gardens_roster_shows_its_agents_faces_grouped_by_scarf_in_the_gardens_order() {
    let filled = board(Subject::Garden("payments".parse().unwrap()));

    let by_scarf = row(["calm-otter", "bold-finch", "quiet-heron", "swift-wren"].map(face).to_vec());
    assert_eq!(filled_regions(&filled), ["goal", "roster"]);
    assert_eq!(region(&filled, "roster"), Some(by_scarf));
}

#[test]
fn a_board_whose_subject_the_data_no_longer_holds_fills_nothing_it_would_read_from_it() {
    let gone_garden = board(Subject::Garden("archived".parse().unwrap()));
    let gone_tendy = board(Subject::CodeTendy("retired".parse().unwrap()));

    assert!(gone_garden.views.is_empty());
    assert!(gone_tendy.views.is_empty());
}

#[test]
fn a_regions_source_decides_what_fills_it_whichever_board_it_sits_on() {
    let template: Template = serde_json::from_value(serde_json::json!({
        "id": "test-only",
        "locked": false,
        "regions": [
            { "id": "mine", "source": { "asks": "thisAgent" }, "area": { "columns": [1, 2], "rows": [1, 2] }, "stacked": 0 },
            { "id": "band", "source": "settingsBand", "area": { "columns": [2, 3], "rows": [1, 2] }, "stacked": 1 }
        ]
    }))
    .unwrap();

    let filled = fill(&agent("calm-otter"), &template, &Data::fixture(), now());

    assert_eq!(
        filled.views,
        [
            ("mine".parse().unwrap(), Shown::View(stack(vec![ask("calm-otter", "ask-7")]))),
            ("band".parse().unwrap(), Shown::View(opens("Settings", Subject::Settings)))
        ]
    );
}

#[test]
fn text_from_the_data_is_escaped_before_it_becomes_prose() {
    let mut data = Data::fixture();
    data.gardens[0].goal = "1. Refunds <script>alert(1)</script> & *[more](javascript:x)*".to_owned();

    let filled = fill(&Subject::Home, &templates()[0], &data, now());

    let Some(View::Stack(Stack { items })) = region(&filled, "gardens") else { panic!("no garden cards") };
    let View::Card(Card { items: card }) = &items[0] else { panic!("not a card") };
    assert_eq!(card[1], prose(r"1\. Refunds \<script\>alert\(1\)\<\/script\> \& \*\[more\]\(javascript\:x\)\*"));
}

// traces: D21 keep "A code Tendy draws on its own board"
#[test]
fn a_code_tendys_buttons_show_what_it_drew_on_its_own_board_alone() {
    let mut data = Data::fixture();
    let (mine, other) = (data.code_tendies[0].id.clone(), data.code_tendies[1].id.clone());
    let press = View::Press(tend_wire::next::Press { label: "Reclaim".to_owned(), action: "reclaim".parse().unwrap(), input: serde_json::Value::Null });
    data.tendy_drawn.push(tend_view::TendyDrawn { tendy: mine.clone(), region: "buttons".parse().unwrap(), view: press.clone() });
    let shipped = Templates::new(templates()).unwrap();
    let shown = |tendy: tend_view::TendyId| {
        let subject = Subject::CodeTendy(tendy);
        fill(&subject, shipped.for_subject(&subject), &data, now()).views
    };

    assert!(shown(mine).iter().any(|(_, view)| *view == Shown::View(press.clone())));
    assert!(!shown(other).iter().any(|(_, view)| *view == Shown::View(press.clone())));
}
