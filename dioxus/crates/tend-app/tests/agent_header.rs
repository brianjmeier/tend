//! The Agent header and the Code Tendy template's log and buttons (A12).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::rc::Rc;

use common::{El, render, render_in};
use futures::executor::block_on;
use serde_json::{Value, json};
use std::time::Duration;
use tend_app::catalog::code_tendy::{ShowLog, ShowLogProps};
use tend_app::catalog::code_tendy::{TendyLog, TendyLogProps};
use tend_app::catalog::conversation::composer::Call;
use tend_app::catalog::header::{
    Does, Download, Group, Header, HeaderProps, HeaderView, Hosting, Life, SessionVerbs, ShowHeader, ShowHeaderProps, Verb, Wearable, menu_rows, press,
    row_presses,
};
use tend_app::catalog::press::{Actions, Pressing, ShowPress, ShowPressProps, run};

use tend_view::{At, BoardPath, Data, SessionId, Subject, WorkState};
use tend_wire::next::SessionHosting;
use tend_wire::next::{ActionId, GardenId, Press};
use tend_wire::next::{TendyLogKind as LogKind, TendyLogLine as LogRow};

fn session() -> SessionId {
    "s-bold-finch".parse().unwrap()
}

fn working() -> WorkState {
    WorkState::Working { verb: "building".to_owned() }
}

fn stalled() -> WorkState {
    WorkState::Stalled { silent_for: Duration::from_secs(18 * 60) }
}

fn hosted(life: Life, pinned: Option<&str>, ladders: &[&str]) -> Hosting {
    Hosting {
        life,
        wears: "builder".parse().unwrap(),
        pinned: pinned.map(str::to_owned),
        ladders: ladders.iter().map(|ladder| (*ladder).to_owned()).collect(),
        name: "bold-finch".to_owned(),
        revision: 0,
        wearable: vec![
            Wearable { scarf: "builder".parse().unwrap(), name: "Builder".to_owned() },
            Wearable { scarf: "checker".parse().unwrap(), name: "Checker".to_owned() },
        ],
    }
}

fn header(hosting: Hosting, state: WorkState) -> HeaderView {
    HeaderView {
        session: session(),
        callsign: "bold-finch".to_owned(),
        scarf: "Builder".to_owned(),
        garden: Subject::Home,
        state,
        word: "building".to_owned(),
        facts: vec!["Retry webhook deliveries".to_owned(), "devbox".to_owned()],
        hosting: Some(hosting),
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
    let page = shown(header(hosted(Life::Running, Some("fast"), &[]), working()));

    assert_eq!(page.with("data-callsign")[0].words(), "bold-finch");
    assert_eq!(page.with("data-chip")[0].words(), "Builder");
    assert_eq!(page.with("data-state-word")[0].words(), "building");
    assert_eq!(page.with("data-facts")[0].words(), "Retry webhook deliveries · devbox");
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
    assert!(buttons(&page).is_empty());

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
fn take_over_stands_on_the_row_restart_joins_it_once_stalled_and_a_resting_agent_offers_revive() {
    let done = WorkState::Done { handed_to: None };
    assert_eq!(row_presses(Life::Running, &working()), [Verb::TakeOver]);
    assert_eq!(row_presses(Life::Running, &stalled()), [Verb::TakeOver, Verb::Restart]);
    assert_eq!(row_presses(Life::Resting, &WorkState::Idle), [Verb::Revive]);
    assert!(row_presses(Life::Running, &done).is_empty());
}

#[test]
fn stalled_take_over_fills_and_at_any_other_state_it_stays_quiet() {
    let word_of = |state| {
        connected(header(hosted(Life::Running, None, &[]), state))
            .tagged("button")
            .iter()
            .find(|button| button.words() == "Take over")
            .and_then(|button| button.attr("data-btn").map(str::to_owned))
    };

    assert_eq!(word_of(working()).as_deref(), Some("quiet"));
    assert_eq!(word_of(stalled()).as_deref(), Some(""));
}

#[test]
fn what_is_not_on_the_row_sits_in_the_menu_with_no_word_move() {
    let words = |hosting: &Hosting, state: &WorkState| menu_rows(hosting, state).into_iter().map(|row| row.words).collect::<Vec<_>>();
    let running = hosted(Life::Running, None, &[]);

    assert_eq!(words(&running, &working()), ["Rest", "Restart now", "Rename", "Builder", "Checker", "End"]);
    assert_eq!(words(&running, &stalled()), ["Rest", "Rename", "Builder", "Checker", "End"], "Restart now stands on the row");
    assert_eq!(words(&hosted(Life::Resting, None, &[]), &WorkState::Idle), ["Rename", "Builder", "Checker", "End"], "Revive stands on the row");
    assert_eq!(words(&hosted(Life::Resting, None, &[]), &WorkState::Done { handed_to: None }), ["Revive", "Rename", "Builder", "Checker", "End"]);

    let scarf = menu_rows(&running, &working());
    let scarf: Vec<_> = scarf.iter().filter(|row| row.group == Group::Scarf).collect();
    assert!(scarf[0].chosen, "it wears the first");
    assert_eq!(scarf[1].does, Does::Press(Verb::ChangeScarf("checker".parse().unwrap())));
}

#[test]
fn with_no_other_scarf_to_wear_the_menu_offers_none() {
    let mut alone = hosted(Life::Running, None, &[]);
    alone.wearable.truncate(1);

    assert!(menu_rows(&alone, &working()).iter().all(|row| row.group != Group::Scarf));
}

// traces: A12 keep "The header shows a pin with Unpin, or a Pin press listing the hosting machine's ladders"
#[test]
fn the_header_shows_a_pin_with_unpin_or_a_pin_press_listing_the_hosting_machines_ladders() {
    let pin_rows = |hosting: Hosting| {
        menu_rows(&hosting, &working()).into_iter().filter(|row| row.group == Group::Pin).map(|row| (row.words, row.chosen, row.does)).collect::<Vec<_>>()
    };

    let unpinned = pin_rows(hosted(Life::Running, None, &["fast", "careful"]));
    assert_eq!(
        unpinned,
        [
            ("Not pinned".to_owned(), true, Does::Press(Verb::Unpin)),
            ("fast".to_owned(), false, Does::Press(Verb::Pin("fast".to_owned()))),
            ("careful".to_owned(), false, Does::Press(Verb::Pin("careful".to_owned()))),
        ]
    );
    let pinned = pin_rows(hosted(Life::Running, Some("fast"), &["fast"]));
    assert_eq!(pinned[0], ("Not pinned".to_owned(), false, Does::Press(Verb::Unpin)));
    assert!(pinned[1].1, "it is pinned to fast");
    assert!(pin_rows(hosted(Life::Running, None, &[])).is_empty(), "with no ladder there is nothing to pin to");
}

#[test]
fn downloads_are_links_to_save() {
    let page = connected(header(hosted(Life::Running, None, &[]), working()));

    let link = &page.with("data-downloads")[0].tagged("a")[0];
    assert_eq!((link.attr("href"), link.attr("download")), (Some("tend://downloads/report.pdf"), Some("report.pdf")));
}

#[test]
fn without_the_daemons_verbs_every_header_press_is_disabled() {
    let page = shown(header(hosted(Life::Running, Some("fast"), &[]), working()));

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
        worktree: false,
    }
}

#[test]
fn the_header_reads_its_life_pin_name_and_the_scarves_it_can_wear_from_what_the_daemon_hosts() {
    let data = Data::fixture();

    let at_home = "s-home".parse().unwrap();
    let running = Hosting::of(served(true, None), &at_home, &data);
    let resting = Hosting::of(served(false, Some("careful")), &at_home, &data);

    assert_eq!((running.life, running.name.as_str(), running.revision), (Life::Running, "Refund builder", 2));
    assert_eq!(running.pinned, None);
    assert_eq!((resting.life, resting.pinned.as_deref()), (Life::Resting, Some("careful")));
    let wearable: Vec<&str> = running.wearable.iter().map(|wearable| wearable.scarf.as_str()).collect();
    assert_eq!(wearable, ["home", "builder", "checker", "spec-writer"], "at Home, every agent scarf, never a code-only one");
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

    let wearable: Vec<&str> = hosting.wearable.iter().map(|wearable| wearable.scarf.as_str()).collect();
    assert_eq!(wearable, ["builder", "checker"], "only what the garden picks, never Home's");
}

#[test]
fn a_header_names_the_garden_its_agent_ends_up_in() {
    let mut data = Data::fixture();
    let agent = data.agents[0].session.clone();
    let zone = jiff::tz::TimeZone::UTC;
    data.agents[0].garden = Some(GardenId::from_static("errands"));
    assert_eq!(HeaderView::of(&agent, &data, &zone).garden, Subject::Garden(GardenId::from_static("errands")));
    data.agents[0].garden = None;
    assert_eq!(HeaderView::of(&agent, &data, &zone).garden, Subject::Home, "an agent no garden names stands in Home");
    data.agents[0].garden = Some(tend_wire::next::HOME);
    assert_eq!(HeaderView::of(&agent, &data, &zone).garden, Subject::Home, "Home's own agent rises to Home");
}

// traces: A12 keep "End rises to the agent's garden"
#[test]
fn ending_an_agent_rises_to_its_garden_wherever_it_was_opened_from() {
    let errands = Subject::Garden(GardenId::from_static("errands"));
    let agent = Subject::Agent(session());
    let mut under_its_garden = BoardPath::home();
    under_its_garden.open(errands.clone());
    under_its_garden.open(agent.clone());
    under_its_garden.leave_for(errands.clone());
    assert_eq!(under_its_garden.subjects(), [Subject::Home, errands.clone()]);

    let mut from_home = BoardPath::home();
    from_home.open(agent.clone());
    from_home.leave_for(errands.clone());
    assert_eq!(from_home.subjects(), [Subject::Home, errands], "the ended agent stays on no path");

    let mut in_home = BoardPath::home();
    in_home.open(agent);
    in_home.leave_for(Subject::Home);
    assert_eq!(in_home.subjects(), [Subject::Home]);
}

#[test]
fn a_renamed_agent_shows_its_name_beside_its_callsign() {
    let mut hosting = hosted(Life::Running, None, &[]);
    hosting.name = "Refund builder".to_owned();

    let page = connected(header(hosting, working()));

    assert_eq!(page.with("data-display-name")[0].words(), "Refund builder");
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
