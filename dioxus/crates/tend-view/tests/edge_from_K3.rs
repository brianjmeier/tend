//! What K3's regions (A8 home regions, A9 asks, A10 transcript, A11 composer, A12 agent header,
//! A13 desk, A15 plan grid, A20/A21 settings, A25 workflow) need from A2's view-model: the template
//! each board opens, what `fill` puts in the regions they draw, the resolved face values, the
//! roll-up behind "N working", and the board path a press opens.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

use tend_view::fixture::templates;
use tend_view::{At, BoardPath, Data, Dot, Filled, Own, Pose, Shown, Subject, Templates, View, WorkState, fill, resolve, roll_up};
use tend_wire::next::Asker;

fn at(text: &str) -> At {
    text.parse().unwrap_or_else(|_| panic!("{text} is not a time"))
}

fn now() -> At {
    at("2026-01-05T09:00:00Z")
}

fn board(subject: Subject) -> Filled {
    let templates = Templates::new(templates()).unwrap();
    fill(&subject, templates.for_subject(&subject), &Data::fixture(), now())
}

fn region<'a>(filled: &'a Filled, id: &str) -> Option<&'a View> {
    filled.views.iter().find(|(region, _)| region.as_str() == id).map(|(_, shown)| match shown {
        Shown::View(view) => view,
        Shown::Own(own) => panic!("{id} shows the app's own {own:?}"),
    })
}

fn all(view: &View) -> Vec<&View> {
    let nested: Vec<&View> = match view {
        View::Stack(v) => v.items.iter().collect(),
        View::Row(v) => v.items.iter().collect(),
        View::Card(v) => v.items.iter().collect(),
        View::List(v) => v.items.iter().collect(),
        View::Grid(v) => {
            v.columns.iter().flat_map(|column| column.beside.iter()).chain(v.rows.iter().flat_map(|row| row.beside.iter().chain(&row.cells))).collect()
        }
        _ => Vec::new(),
    };
    std::iter::once(view).chain(nested.into_iter().flat_map(all)).collect()
}

fn opened(view: &View) -> Vec<Subject> {
    all(view)
        .into_iter()
        .filter_map(|v| match v {
            View::Opens(opens) => Some(opens.subject.clone()),
            _ => None,
        })
        .collect()
}

fn session(text: &str) -> tend_view::SessionId {
    text.parse().unwrap()
}

#[test]
fn each_subject_opens_its_shipped_template() {
    let templates = Templates::new(templates()).unwrap();
    let cases = [
        (Subject::Home, "home"),
        (Subject::Garden("payments".parse().unwrap()), "garden"),
        (Subject::Agent(session("s-bold-finch")), "agent"),
        (Subject::CodeTendy("pantry".parse().unwrap()), "code-tendy"),
        (Subject::Settings, "settings"),
    ];
    for (subject, id) in cases {
        assert_eq!(templates.for_subject(&subject).id.as_str(), id, "{subject:?}");
    }
}

#[test]
fn a_filled_board_only_names_regions_its_template_has_and_each_once() {
    for subject in [Subject::Home, Subject::Agent(session("s-calm-otter")), Subject::Garden("payments".parse().unwrap()), Subject::Settings] {
        let filled = board(subject.clone());
        let mut seen = Vec::new();
        for (id, _) in &filled.views {
            assert!(filled.template.regions.iter().any(|r| &r.id == id), "{subject:?}: {id:?} is not a region of its template");
            assert!(!seen.contains(&id), "{subject:?}: {id:?} filled twice");
            seen.push(id);
        }
    }
}

#[test]
fn home_gardens_region_is_the_apps_own_and_lists_every_garden_but_home() {
    let filled = board(Subject::Home);
    assert!(filled.views.iter().any(|(id, shown)| id.as_str() == "gardens" && *shown == Shown::Own(Own::Gardens)));

    let mut data = Data::fixture();
    let listed = data.gardens.len();
    let mut home = data.gardens[0].clone();
    home.id = tend_wire::next::HOME;
    data.gardens.push(home);
    assert_eq!(data.listed_gardens().count(), listed);
}

#[test]
fn a_garden_keeps_one_colour_of_the_six_for_life() {
    for id in ["payments", "onboarding", "errands", "a-very-long-garden-name-indeed"] {
        let id = id.parse().unwrap();
        let slot = tend_wire::next::Garden::slot_of(&id);
        assert!((1..=6).contains(&slot));
        assert_eq!(slot, tend_wire::next::Garden::slot_of(&id));
    }
}

#[test]
fn home_code_tendies_region_is_the_apps_own_row_per_code_tendy() {
    let filled = board(Subject::Home);
    let shown = filled.views.iter().find(|(id, _)| id.as_str() == "code-tendies").map(|(_, shown)| shown);
    assert_eq!(shown, Some(&Shown::Own(Own::CodeTendies)));
}

#[test]
fn home_settings_band_opens_settings() {
    let filled = board(Subject::Home);
    let band = region(&filled, "settings").expect("Home's settings band is filled");
    assert_eq!(opened(band), vec![Subject::Settings]);
}

/// The id of whoever asks: a session's or a code Tendy's.
fn asker(from: &Asker) -> String {
    match from {
        Asker::Session(session) => session.to_string(),
        Asker::Tendy(tendy) => tendy.to_string(),
    }
}

fn asks_in(view: &View) -> Vec<(String, String)> {
    all(view)
        .into_iter()
        .filter_map(|v| match v {
            View::Ask(entry) => Some((asker(&entry.from), entry.ask.as_str().to_owned())),
            _ => None,
        })
        .collect()
}

#[test]
fn home_asks_region_holds_every_open_ask_once() {
    let filled = board(Subject::Home);
    let asks = asks_in(region(&filled, "asks").expect("Home's asks region is filled"));
    let mut expected: Vec<(String, String)> = Data::fixture().asks.iter().map(|a| (asker(&a.from), a.id.as_str().to_owned())).collect();
    let mut got = asks.clone();
    expected.sort();
    got.sort();
    assert_eq!(got, expected);
}

#[test]
fn an_agents_asks_region_holds_only_that_agents_asks() {
    let filled = board(Subject::Agent(session("s-calm-otter")));
    let asks = asks_in(region(&filled, "asks").expect("calm-otter has an open ask"));
    assert!(!asks.is_empty());
    assert!(asks.iter().all(|(s, _)| s == "s-calm-otter"), "{asks:?}");
}

#[test]
fn an_agent_with_no_ask_leaves_its_asks_region_empty() {
    let filled = board(Subject::Agent(session("s-swift-wren")));
    assert!(region(&filled, "asks").is_none(), "an empty asks region takes no space");
}

#[test]
fn an_agent_board_names_its_own_session_in_header_chat_and_desk() {
    let me = session("s-bold-finch");
    let filled = board(Subject::Agent(me.clone()));
    let header = filled.views.iter().find(|(region, _)| region.as_str() == "header").map(|(_, shown)| shown);
    assert_eq!(header, Some(&Shown::Own(Own::Header(me.clone()))), "the header is the app's own header region, which draws the agent's face");
    assert!(matches!(region(&filled, "chat"), Some(View::Conversation(c)) if c.session == me));
    assert!(matches!(region(&filled, "desk"), Some(View::Desk(d)) if d.session == me));
}

#[test]
fn homes_standup_is_what_the_home_tendy_drew_and_no_other_session() {
    let mut data = Data::fixture();
    assert!(matches!(data.standup(), Some(View::Note(note)) if note.text.contains("Overnight")));

    data.home_tendy = Some("s-bold-finch".parse().unwrap());
    assert_eq!(data.standup(), None);
}

#[test]
fn homes_chat_is_the_home_tendys_conversation() {
    let filled = board(Subject::Home);
    let tendy = Data::fixture().home_tendy.unwrap();
    assert!(matches!(region(&filled, "chat"), Some(View::Conversation(c)) if c.session == tendy));
}

#[test]
fn a_garden_roster_shows_a_face_for_each_of_its_agents_and_no_other() {
    let data = Data::fixture();
    let garden = "payments".parse().unwrap();
    let filled = board(Subject::Garden(garden));
    let roster = region(&filled, "roster").expect("roster filled");
    let mut faces: Vec<String> = all(roster)
        .into_iter()
        .filter_map(|v| match v {
            View::Face(face) => Some(face.session.as_str().to_owned()),
            _ => None,
        })
        .collect();
    let mut expected: Vec<String> =
        data.agents.iter().filter(|a| a.garden.as_ref().map(|g| g.as_str()) == Some("payments")).map(|a| a.session.as_str().to_owned()).collect();
    faces.sort();
    expected.sort();
    assert_eq!(faces, expected);
}

#[test]
fn a_code_tendy_state_line_reads_its_since_against_now() {
    let filled = board(Subject::CodeTendy("tunnels".parse().unwrap()));
    let state = region(&filled, "state").expect("state filled");
    let words = format!("{state:?}");
    assert!(words.contains("20 min"), "an outage since 08:40 read at 09:00: {words}");
}

#[test]
fn resolve_gives_each_state_its_dot_and_pose() {
    let working = resolve(&WorkState::Working { verb: "building".to_owned() });
    assert_eq!((working.dot, working.pose), (Dot::None, Pose::Working));
    assert!(working.word.contains("building"));

    let stalled = resolve(&WorkState::Stalled { silent_for: Duration::from_secs(18 * 60) });
    assert_eq!(stalled.dot, Dot::Stall);
    assert!(stalled.word.contains("18"), "{}", stalled.word);

    let waiting = resolve(&WorkState::WaitingOnYou { ask: "ask-7".parse().unwrap(), since: now() });
    assert_eq!((waiting.dot, waiting.pose), (Dot::You, Pose::Attentive));

    let done = resolve(&WorkState::Done { handed_to: None });
    assert_eq!((done.dot, done.pose), (Dot::None, Pose::Presenting));

    for quiet in [WorkState::Idle, WorkState::Waits { for_step: "spec".to_owned() }] {
        let r = resolve(&quiet);
        assert_eq!(r.dot, Dot::None, "{quiet:?}");
        assert!(!r.word.is_empty(), "{quiet:?} has a word");
    }
}

#[test]
fn roll_up_counts_each_kind_and_red_beats_amber() {
    let cells = [
        WorkState::Working { verb: "a".to_owned() },
        WorkState::Working { verb: "b".to_owned() },
        WorkState::Stalled { silent_for: Duration::from_secs(60) },
        WorkState::WaitingOnYou { ask: "ask-1".parse().unwrap(), since: now() },
        WorkState::Idle,
    ];
    let attention = roll_up(&cells);
    assert_eq!((attention.working, attention.stalled, attention.waiting), (2, 1, 1));
    assert_eq!(attention.dot(), Dot::Stall);
    assert_eq!(roll_up(&cells[3..]).dot(), Dot::You);
    assert_eq!(roll_up(&[]).dot(), Dot::None);
}

#[test]
fn a_press_on_a_node_opens_its_board_and_rising_returns() {
    let mut path = BoardPath::home();
    assert_eq!(path.subjects(), &[Subject::Home]);
    let garden = Subject::Garden("payments".parse().unwrap());
    let agent = Subject::Agent(session("s-bold-finch"));
    path.open(garden.clone());
    path.open(agent.clone());
    assert_eq!(path.subjects().last(), Some(&agent));
    path.rise();
    assert_eq!(path.subjects().last(), Some(&garden));
    path.rise();
    path.rise();
    assert_eq!(path.subjects(), &[Subject::Home], "Home stays open");
}

#[test]
fn opening_a_board_already_on_the_path_rises_to_it() {
    let mut path = BoardPath::home();
    path.open(Subject::Garden("payments".parse().unwrap()));
    path.open(Subject::Agent(session("s-bold-finch")));
    path.open(Subject::Home);
    assert_eq!(path.subjects(), &[Subject::Home]);
}
