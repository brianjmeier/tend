//! The Agent header and the Code Tendy template's log and buttons (A12).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::rc::Rc;

use common::{El, render, render_in};
use futures::executor::block_on;
use serde_json::{Value, json};
use tend_app::catalog::code_tendy::{ShowLog, ShowLogProps};
use tend_app::catalog::code_tendy::{TendyLog, TendyLogProps};
use tend_app::catalog::conversation::composer::Call;
use tend_app::catalog::header::{
    Download, Header, HeaderProps, HeaderView, Hosting, Life, Pin, SessionVerbs, ShowHeader, ShowHeaderProps, Station, Verb, life_presses, press,
};
use tend_app::catalog::press::{Actions, Pressing, ShowPress, ShowPressProps, run};
use tend_view::{At, BoardPath, Data, SessionId};
use tend_wire::next::SessionHosting;
use tend_wire::next::{ActionId, GardenId, Press};
use tend_wire::next::{TendyLogKind as LogKind, TendyLogLine as LogRow};

fn session() -> SessionId {
    "s-bold-finch".parse().unwrap()
}

fn header(life: Life, pin: Pin) -> HeaderView {
    HeaderView {
        session: session(),
        callsign: "bold-finch".to_owned(),
        word: "building".to_owned(),
        hosting: Some(Hosting { life, pin, name: "bold-finch".to_owned(), revision: 0, moves: Vec::new() }),
        downloads: vec![Download { name: "report.pdf".to_owned(), href: "tend://downloads/report.pdf".to_owned() }],
    }
}

/// The daemon's session verbs and actions: each refuses with the words it was given.
#[derive(Default)]
struct Daemon {
    refuse: Option<String>,
    pressed: RefCell<Vec<(SessionId, Verb)>>,
    invoked: RefCell<Vec<(ActionId, Value)>>,
}

impl SessionVerbs for Daemon {
    fn press<'a>(&'a self, session: &'a SessionId, verb: &'a Verb) -> Call<'a, ()> {
        Box::pin(async move {
            self.pressed.borrow_mut().push((session.clone(), verb.clone()));
            self.refuse.clone().map_or(Ok(()), Err)
        })
    }

    fn hosting<'a>(&'a self, _session: &'a SessionId) -> Call<'a, SessionHosting> {
        Box::pin(async move { Err("not read here".to_owned()) })
    }
}

impl Actions for Daemon {
    fn invoke<'a>(&'a self, _board: &'a tend_wire::next::Subject, action: &'a ActionId, input: &'a Value) -> Call<'a, ()> {
        Box::pin(async move {
            self.invoked.borrow_mut().push((action.clone(), input.clone()));
            self.refuse.clone().map_or(Ok(()), Err)
        })
    }
}

fn shown(view: HeaderView) -> El {
    render(Header, HeaderProps { h: view }, BoardPath::home())
}

fn connected(view: HeaderView) -> El {
    let verbs: Rc<dyn SessionVerbs> = Rc::new(Daemon::default());
    render_in(Header, HeaderProps { h: view }, Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context(verbs.clone()))
}

fn buttons(page: &El) -> Vec<String> {
    page.tagged("button").iter().map(|button| button.words()).collect()
}

#[test]
fn the_header_shows_the_agents_face_callsign_and_state_word() {
    let page = shown(header(Life::Running, Pin::Pinned { ladder: "fast".to_owned() }));

    assert_eq!(page.with("data-callsign")[0].words(), "bold-finch");
    assert_eq!(page.with("data-state-word")[0].words(), "building");
    assert_eq!(page.with("data-face")[0].attr("aria-label"), Some("bold-finch, Builder, building"));
}

#[test]
fn an_agent_boards_header_region_reads_the_agent_from_the_data_and_offers_no_life_or_pin_nothing_serves() {
    let page = render(ShowHeader, ShowHeaderProps { session: "s-quiet-heron".parse().unwrap() }, BoardPath::home());

    assert_eq!(page.with("data-own")[0].attr("data-own"), Some("header"));
    assert_eq!(page.with("data-callsign")[0].words(), "quiet-heron");
    assert_eq!(
        page.with("data-state-word")[0].words(),
        Data::fixture().agents.iter().find(|agent| agent.callsign == "quiet-heron").map(|agent| tend_view::resolve(&agent.state).word).unwrap()
    );
    assert_eq!(buttons(&page), ["Rename", "End"]);
    assert!(page.with("data-pin").is_empty());

    let gone = render(ShowHeader, ShowHeaderProps { session: "s-nobody".parse().unwrap() }, BoardPath::home());
    assert_eq!(gone.with("data-state-word")[0].words(), "gone");
}

#[test]
fn a_code_tendy_boards_log_region_shows_its_log() {
    let page = render(ShowLog, ShowLogProps { tendy: "larder".parse().unwrap() }, BoardPath::home());

    assert_eq!(page.with("data-own")[0].attr("data-tendy"), Some("larder"));
    assert_eq!(page.with("data-tendy-log")[0].words(), "Nothing yet today.");
}

#[test]
fn a_running_agent_offers_take_over_rest_and_restart_now_and_a_resting_one_revive() {
    assert_eq!(life_presses(Life::Running), [Verb::TakeOver, Verb::Rest, Verb::Restart]);
    assert_eq!(life_presses(Life::Resting), [Verb::Revive]);

    let page = connected(header(Life::Resting, Pin::Pinned { ladder: "fast".to_owned() }));
    assert_eq!(buttons(&page), ["Revive", "Rename", "End", "Unpin"]);
}

// traces: A12 keep "The header shows a pin with Unpin, or a Pin press listing the hosting machine's ladders"
#[test]
fn the_header_shows_a_pin_with_unpin_or_a_pin_press_listing_the_hosting_machines_ladders() {
    let pinned = connected(header(Life::Running, Pin::Pinned { ladder: "fast".to_owned() }));
    assert_eq!(pinned.with("data-pin")[0].words(), "Pinned to fast");
    assert!(buttons(&pinned).contains(&"Unpin".to_owned()));

    let unpinned = connected(header(Life::Running, Pin::Unpinned { ladders: vec!["fast".to_owned(), "careful".to_owned()] }));
    let menu = &unpinned.with("data-pin")[0];
    assert_eq!(menu.tagged("summary")[0].words(), "Pin");
    assert_eq!(menu.tagged("button").iter().map(|button| button.words()).collect::<Vec<_>>(), ["fast", "careful"]);
}

#[test]
fn rename_is_a_field_holding_the_callsign_and_downloads_are_links_to_save() {
    let page = connected(header(Life::Running, Pin::Unpinned { ladders: Vec::new() }));

    assert_eq!(page.with("data-rename")[0].tagged("input")[0].attr("value"), Some("bold-finch"));
    let link = &page.with("data-downloads")[0].tagged("a")[0];
    assert_eq!((link.attr("href"), link.attr("download")), (Some("tend://downloads/report.pdf"), Some("report.pdf")));
}

#[test]
fn without_the_daemons_verbs_every_header_press_is_disabled() {
    let page = shown(header(Life::Running, Pin::Pinned { ladder: "fast".to_owned() }));

    assert!(page.tagged("button").iter().all(|button| button.attr("disabled") == Some("true")));
}

#[test]
fn a_header_press_reaches_the_daemon_for_this_session_and_answers_its_refusal_in_its_words() {
    let daemon = Daemon { refuse: Some("the devbox is unreachable".to_owned()), ..Daemon::default() };

    let refused = block_on(press(&daemon, &session(), &Verb::Pin("careful".to_owned())));

    assert_eq!(refused.as_deref(), Some("the devbox is unreachable"));
    assert_eq!(*daemon.pressed.borrow(), [(session(), Verb::Pin("careful".to_owned()))]);
    assert_eq!(block_on(press(&Daemon::default(), &session(), &Verb::Rename { name: "calm-finch".to_owned(), revision: 3 })), None);
}

fn served(alive: bool, pinned: Option<&str>) -> SessionHosting {
    SessionHosting {
        display_name: "Refund builder".to_owned(),
        identity_revision: 2,
        alive,
        scarf: "builder".parse().unwrap(),
        pinned: pinned.map(str::to_owned),
        ladders: vec!["agents".to_owned(), "careful".to_owned()],
    }
}

#[test]
fn the_header_reads_its_life_pin_name_and_the_stations_it_can_move_to_from_what_the_daemon_hosts() {
    let data = Data::fixture();

    let at_home = "s-home".parse().unwrap();
    let running = Hosting::of(served(true, None), &at_home, &data);
    let resting = Hosting::of(served(false, Some("careful")), &at_home, &data);

    assert_eq!((running.life, running.name.as_str(), running.revision), (Life::Running, "Refund builder", 2));
    assert_eq!(running.pin, Pin::Unpinned { ladders: vec!["agents".to_owned(), "careful".to_owned()] });
    assert_eq!((resting.life, resting.pin), (Life::Resting, Pin::Pinned { ladder: "careful".to_owned() }));
    let moves: Vec<&str> = running.moves.iter().map(|station| station.scarf.as_str()).collect();
    assert_eq!(moves, ["home", "checker", "spec-writer"], "at Home, every agent scarf but the one it wears, never a code-only one");
}

#[test]
fn a_tendy_in_a_garden_is_offered_only_the_scarves_its_garden_picks() {
    let mut data = Data::fixture();
    let garden: GardenId = "reviewers".parse().unwrap();
    let mut reviewers = data.gardens[0].clone();
    reviewers.id = garden.clone();
    reviewers.scarves = vec!["checker".parse().unwrap(), "builder".parse().unwrap()];
    data.gardens.push(reviewers);
    let mut agent = data.agents[0].clone();
    agent.session = "s-reviewer".parse().unwrap();
    agent.garden = Some(garden);
    data.agents.push(agent);

    let hosting = Hosting::of(served(true, None), &"s-reviewer".parse().unwrap(), &data);

    let moves: Vec<&str> = hosting.moves.iter().map(|station| station.scarf.as_str()).collect();
    assert_eq!(moves, ["checker"], "only what the garden picks, never Home's or the one it wears");
}

#[test]
fn a_renamed_agent_shows_its_name_beside_its_callsign_and_offers_a_move_to_each_station() {
    let mut view = header(Life::Running, Pin::Unpinned { ladders: Vec::new() });
    if let Some(hosting) = view.hosting.as_mut() {
        hosting.name = "Refund builder".to_owned();
        hosting.moves = vec![Station { scarf: "checker".parse().unwrap(), name: "Checker".to_owned() }];
    }

    let page = connected(view);

    assert_eq!(page.with("data-display-name")[0].words(), "Refund builder");
    assert_eq!(page.with("data-rename")[0].tagged("input")[0].attr("value"), Some("Refund builder"), "a rename starts from the name the person reads");
    let menu = &page.with("data-move")[0];
    assert_eq!((menu.tagged("summary")[0].words(), menu.tagged("button")[0].words()), ("Move".to_owned(), "Checker".to_owned()));
}

fn at(text: &str) -> At {
    text.parse().unwrap()
}

#[test]
fn a_code_tendys_log_shows_newest_first_each_row_marked_by_its_kind() {
    let rows = vec![
        LogRow { at: at("2026-01-05T08:00:00Z"), kind: LogKind::Did, words: "leased db-3".to_owned() },
        LogRow { at: at("2026-01-05T08:30:00Z"), kind: LogKind::Fault, words: "devbox unreachable".to_owned() },
    ];

    let page = render(TendyLog, TendyLogProps { rows }, BoardPath::home());

    let logged = page.with("data-log");
    assert_eq!(logged.iter().map(|row| row.attr("data-log").unwrap()).collect::<Vec<_>>(), ["fault", "did"]);
    assert_eq!(logged[0].words(), "08:30 devbox unreachable");
}

#[test]
fn an_empty_log_says_so() {
    assert_eq!(render(TendyLog, TendyLogProps { rows: Vec::new() }, BoardPath::home()).words(), "Nothing yet today.");
}

fn larder_button() -> Press {
    Press { label: "Lease a database".to_owned(), action: "lease".parse().unwrap(), input: json!({ "pool": "main" }), glyph: None }
}

#[test]
fn a_drawn_button_invokes_its_action_with_its_input_and_is_busy_until_the_daemon_answers() {
    let daemon = Daemon::default();
    let mut seen = Vec::new();

    let press = larder_button();
    block_on(run(daemon.invoke(&tend_wire::next::Subject::Home, &press.action, &press.input), &mut |now| seen.push(now)));

    assert_eq!(seen, [Pressing::Busy, Pressing::Ready]);
    assert_eq!(*daemon.invoked.borrow(), [("lease".parse().unwrap(), json!({ "pool": "main" }))]);
}

#[test]
fn a_refused_button_shows_the_daemons_words() {
    let daemon = Daemon { refuse: Some("the pool is empty".to_owned()), ..Daemon::default() };
    let mut seen = Vec::new();

    let press = larder_button();
    block_on(run(daemon.invoke(&tend_wire::next::Subject::Home, &press.action, &press.input), &mut |now| seen.push(now)));

    assert_eq!(seen, [Pressing::Busy, Pressing::Refused("the pool is empty".to_owned())]);
}

#[test]
fn a_drawn_button_is_enabled_on_the_daemons_actions_and_disabled_without_them() {
    let actions: Rc<dyn Actions> = Rc::new(Daemon::default());
    let page =
        render_in(ShowPress, ShowPressProps { entry: larder_button() }, Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context(actions.clone()));
    assert_eq!(page.tagged("button")[0].words(), "Lease a database");
    assert_eq!(page.tagged("button")[0].attr("disabled"), Some("false"));

    let page = render(ShowPress, ShowPressProps { entry: larder_button() }, BoardPath::home());
    assert_eq!(page.tagged("button")[0].attr("disabled"), Some("true"));
}
