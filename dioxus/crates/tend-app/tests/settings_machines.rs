//! Settings › Machines, Updates and Storage (A21), over fixture link states from C2.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;

use common::{El, render, render_bare, render_in};
use futures::executor::block_on;
use jiff::SignedDuration;
use serde_json::json;
use tend_app::catalog::conversation::composer::Call;
use tend_app::catalog::press::{Pressing, run};
use tend_app::catalog::setting::SettingView;
use tend_app::catalog::setting::SettingWrites;
use tend_app::catalog::settings::machines::{
    MachinePresses, MachineView, Machines, MachinesProps, floor_bytes, floor_words, link_words, verbs_of, with_machine,
};
use tend_app::catalog::settings::storage::{Storage, StorageProps, StorageView};
use tend_app::catalog::settings::updates::{NO_CHANNEL, UpdatePresses, Updates, UpdatesRow, UpdatesRowProps, UpdatesView};
use tend_view::{BoardPath, Data};
use tend_wire::r#gen::types::MemoryFacts;
use tend_wire::next::{Control, LinkState, MachineLink, MachinePress, MachineVerb, MemoryFloor, Setting, StorageLine};
use tend_world::FakeWorld;

fn every_link(now: tend_view::At) -> Vec<LinkState> {
    vec![
        LinkState::Connected,
        LinkState::Slow,
        LinkState::DevboxBusy,
        LinkState::SignedOut,
        LinkState::Updating,
        LinkState::Down { since: now.checked_sub(SignedDuration::from_mins(3)).unwrap() },
    ]
}

fn machine(name: &str, link: LinkState) -> MachineView {
    MachineView { name: name.to_owned(), link, memory: None }
}

// traces: A21 not "\"Reconnecting\" as the only link word"
#[test]
fn each_link_state_has_its_own_word_and_none_is_reconnecting() {
    let now = FakeWorld::new().world.clock.wall();

    let words: Vec<String> = every_link(now).iter().map(|link| link_words(link, now)).collect();

    assert_eq!(words, ["connected", "slow to answer", "busy", "signed out", "updating", "down for 3 min"]);
    assert_eq!(words.iter().collect::<BTreeSet<_>>().len(), words.len());
    assert!(!words.iter().any(|word| word.to_lowercase().contains("reconnecting")));
}

#[test]
fn machines_draws_each_machine_machines_links_answers_with_its_links_word() {
    let links: Vec<MachineLink> = serde_json::from_str(include_str!("../../tend-wire/fixtures/next/machine-link.json")).unwrap();
    let LinkState::Down { since } = links[2].link else { panic!("{:?}", links[2]) };
    let clock = FakeWorld::starting_at(since.checked_add(SignedDuration::from_mins(5)).unwrap()).world.clock;
    let m = links.into_iter().map(|MachineLink { machine, link, .. }| MachineView { name: machine, link, memory: None }).collect();

    let page = render_in(Machines, MachinesProps { m, linked: BTreeMap::new() }, Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context(clock));

    let rows: Vec<(String, String)> =
        page.with("data-machine").into_iter().map(|row| (row.attr("data-machine").unwrap().to_owned(), row.with("data-link")[0].words())).collect();
    assert_eq!(rows, [("devbox".into(), "connected".into()), ("build-box".into(), "signed out".into()), ("lab".into(), "down for 5 min".into())]);
}

/// The daemon's `memory.configure`: answers each write with `answer`, and keeps what it was sent.
struct Floors {
    answer: Result<(), String>,
    sent: RefCell<Vec<MemoryFloor>>,
}

impl Floors {
    fn answering(answer: Result<(), String>) -> Rc<Floors> {
        Rc::new(Floors { answer, sent: RefCell::new(Vec::new()) })
    }
}

impl MachinePresses for Floors {
    fn set_floor<'a>(&'a self, floor: &'a MemoryFloor) -> Call<'a, ()> {
        self.sent.borrow_mut().push(floor.clone());
        Box::pin(async move { self.answer.clone() })
    }

    fn press<'a>(&'a self, _press: &'a MachinePress) -> Call<'a, ()> {
        Box::pin(async move { self.answer.clone() })
    }
}

// traces: A21 keep "A linked machine's row offers only the presses its link can take"
#[test]
fn a_linked_machine_offers_the_presses_its_link_can_take_and_this_mac_and_an_updating_one_offer_none() {
    let now = FakeWorld::new().world.clock.wall();
    let names = ["up", "slow", "busy", "out", "updating", "down"];
    let m: Vec<MachineView> =
        names.iter().zip(every_link(now)).map(|(name, link)| machine(name, link)).chain([machine("this-mac", LinkState::Connected)]).collect();
    let linked: BTreeMap<String, String> = names.iter().map(|name| ((*name).to_owned(), format!("{name}-host"))).collect();
    let clock = FakeWorld::new().world.clock;

    let page = render_in(Machines, MachinesProps { m, linked }, Data::fixture(), BoardPath::home(), |dom| {
        dom.provide_root_context(clock);
        dom.provide_root_context::<Rc<dyn MachinePresses>>(Floors::answering(Ok(())));
    });

    let offered: Vec<(String, String)> = page
        .with("data-machine")
        .into_iter()
        .map(|row| (row.attr("data-machine").unwrap().to_owned(), row.with("data-link-presses").first().map(|presses| presses.words()).unwrap_or_default()))
        .collect();
    let want = [
        ("up", "Reload Sync"),
        ("slow", "Reload Sync"),
        ("busy", "Reload Sync"),
        ("out", "Reconnect Restart"),
        ("updating", ""),
        ("down", "Reconnect Restart"),
        ("this-mac", ""),
    ];
    assert_eq!(offered, want.map(|(name, words)| (name.to_owned(), words.to_owned())));
    assert_eq!(verbs_of(&LinkState::Updating), []);
    assert_eq!(verbs_of(&LinkState::Connected), [MachineVerb::Reload, MachineVerb::Sync]);
}

#[test]
fn a_machines_presses_are_not_drawn_without_the_daemon_verb_behind_them() {
    let clock = FakeWorld::new().world.clock;
    let linked = BTreeMap::from([("devbox".to_owned(), "devbox-host".to_owned())]);

    let page = render_in(Machines, MachinesProps { m: vec![machine("devbox", LinkState::Connected)], linked }, Data::fixture(), BoardPath::home(), |dom| {
        dom.provide_root_context(clock)
    });

    assert!(page.with("data-link-presses").is_empty());
}

fn shown_with(m: Vec<MachineView>, presses: Rc<Floors>) -> El {
    let clock = FakeWorld::new().world.clock;
    render_in(Machines, MachinesProps { m, linked: BTreeMap::new() }, Data::fixture(), BoardPath::home(), |dom| {
        dom.provide_root_context(clock);
        dom.provide_root_context::<Rc<dyn MachinePresses>>(presses);
    })
}

#[test]
fn a_signed_out_machine_says_so_and_offers_no_sign_in_since_no_daemon_verb_runs_one() {
    let clock = FakeWorld::new().world.clock;
    let m: Vec<MachineView> = every_link(clock.wall()).into_iter().enumerate().map(|(at, link)| machine(&format!("m{at}"), link)).collect();

    let page = shown_with(m, Floors::answering(Ok(())));

    assert_eq!(page.with("data-machine")[3].with("data-link")[0].words(), "signed out");
    assert!(page.tagged("button").is_empty(), "{}", page.words());
}

/// The one settings write, which keeps what it was sent.
#[derive(Default)]
struct Written(RefCell<Vec<(String, serde_json::Value)>>);

impl SettingWrites for Written {
    fn write<'a>(&'a self, id: &'a tend_wire::next::SettingId, _path: &'a [String], value: &'a serde_json::Value) -> Call<'a, ()> {
        self.0.borrow_mut().push((id.to_string(), value.clone()));
        Box::pin(async { Ok(()) })
    }
}

// traces: A21 test "Add machine names a machine and the ssh host that reaches it"
#[test]
fn add_machine_writes_homes_linked_machines_keeping_those_there_and_refuses_an_empty_name_or_host() {
    let linked = BTreeMap::from([("devbox".to_owned(), "devbox-host".to_owned())]);
    let written = Rc::new(Written::default());
    let clock = FakeWorld::new().world.clock;
    let props = || MachinesProps { m: vec![machine("devbox", LinkState::Connected)], linked: linked.clone() };

    let bound = render_in(Machines, props(), Data::fixture(), BoardPath::home(), |dom| {
        dom.provide_root_context(clock.clone());
        dom.provide_root_context::<Rc<dyn SettingWrites>>(written.clone());
    });
    let unbound = render_in(Machines, props(), Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context(clock.clone()));
    let value = with_machine(&linked, " lab ", "lab.example").unwrap();
    block_on(written.write(&"machines.linked".parse().unwrap(), &[], &value)).unwrap();

    assert_eq!(bound.with("data-add-machine")[0].tagged("button")[0].words(), "＋ Add machine");
    assert!(unbound.with("data-add-machine").is_empty(), "Add machine was drawn with no settings write behind it");
    assert_eq!(*written.0.borrow(), [("machines.linked".to_owned(), json!({ "devbox": "devbox-host", "lab": "lab.example" }))]);
    for (name, host) in [("", "h"), ("n", " "), (" ", "")] {
        assert_eq!(with_machine(&linked, name, host), Err("Name the machine and the ssh host that reaches it".to_owned()), "{name:?} {host:?}");
    }
}

fn memory(floor: &str) -> MemoryFacts {
    serde_json::from_value(json!({ "totalBytes": 16e9, "availableBytes": 9e9, "floorBytes": 4e9, "floor": floor, "waiting": 0, "reservedBytes": 0 })).unwrap()
}

#[test]
fn the_memory_floor_says_whether_the_person_set_it_or_it_is_a_quarter_of_the_machine() {
    assert_eq!(floor_words(&memory("derived")), "Keeps 4.0 GB free (a quarter of 16.0 GB); 9.0 GB free now");
    assert_eq!(floor_words(&memory("set")), "Keeps 4.0 GB free (yours); 9.0 GB free now");

    let m = vec![MachineView { memory: Some(memory("set")), ..machine("mac", LinkState::Connected) }];
    let page = render(Machines, MachinesProps { m, linked: BTreeMap::new() }, BoardPath::home());
    assert_eq!(page.with("data-floor")[0].words(), "Keeps 4.0 GB free (yours); 9.0 GB free now");
    assert!(page.with("data-waiting").is_empty(), "no line while no start waits");
}

#[test]
fn the_machine_says_how_many_starts_wait_for_memory() {
    let mut facts = memory("derived");
    facts.waiting = 2.into();
    let m = vec![MachineView { memory: Some(facts), ..machine("mac", LinkState::Connected) }];
    let page = render(Machines, MachinesProps { m, linked: BTreeMap::new() }, BoardPath::home());
    assert_eq!(page.with("data-waiting")[0].words(), "2 starts wait for memory");
}

#[test]
fn the_floor_is_typed_in_gigabytes_and_anything_else_is_refused_before_sending() {
    assert_eq!(floor_bytes("4"), Ok(4_000_000_000));
    assert_eq!(floor_bytes(" 2.5 "), Ok(2_500_000_000));
    assert_eq!(floor_bytes("0"), Ok(0));
    for typed in ["", "-1", "four", "1.0000000001", "1e3"] {
        assert_eq!(floor_bytes(typed), Err("Give the floor in GB, like 4".to_owned()), "{typed:?}");
    }
}

#[test]
fn the_person_sets_a_machines_floor_through_memory_configure_or_hands_it_back_to_a_quarter() {
    let floors = Floors::answering(Ok(()));
    let mut seen = Vec::new();

    block_on(run(floors.set_floor(&MemoryFloor { machine: "mac".into(), floor_bytes: Some(6_000_000_000) }), &mut |now| seen.push(now)));
    block_on(run(floors.set_floor(&MemoryFloor { machine: "mac".into(), floor_bytes: None }), &mut |now| seen.push(now)));

    assert_eq!(floors.sent.borrow().iter().map(|floor| floor.floor_bytes).collect::<Vec<_>>(), [Some(6_000_000_000), None]);
    assert_eq!(seen, [Pressing::Busy, Pressing::Ready, Pressing::Busy, Pressing::Ready]);
}

#[test]
fn a_floor_the_daemon_refuses_shows_why_in_its_words() {
    let floors = Floors::answering(Err("the floor is above the machine's memory".into()));
    let mut seen = Vec::new();

    block_on(run(floors.set_floor(&MemoryFloor { machine: "mac".into(), floor_bytes: Some(64_000_000_000) }), &mut |now| seen.push(now)));

    assert_eq!(seen, [Pressing::Busy, Pressing::Refused("the floor is above the machine's memory".into())]);
}

#[test]
fn only_a_floor_the_person_set_offers_a_quarter_back_and_both_presses_need_the_daemons_verb() {
    let presses = |page: &El| page.tagged("button").into_iter().map(|button| (button.words(), button.attr("disabled").map(str::to_owned))).collect::<Vec<_>>();
    let set = vec![MachineView { memory: Some(memory("set")), ..machine("mac", LinkState::Connected) }];
    let derived = vec![MachineView { memory: Some(memory("derived")), ..machine("mac", LinkState::Connected) }];
    let live = Some("false".to_owned());

    assert_eq!(
        presses(&shown_with(set.clone(), Floors::answering(Ok(())))),
        [("Keep free".into(), live.clone()), ("Keep a quarter free".into(), live.clone())]
    );
    assert_eq!(presses(&shown_with(derived, Floors::answering(Ok(())))), [("Keep free".into(), live)]);
    let unbound = render(Machines, MachinesProps { m: set, linked: BTreeMap::new() }, BoardPath::home());
    assert!(presses(&unbound).iter().all(|(_, disabled)| disabled.as_deref() == Some("true")), "{:?}", presses(&unbound));
    assert_eq!(unbound.tagged("input")[0].attr("disabled"), Some("true"), "nothing to type a floor into without memory.configure");
}

#[derive(Default)]
struct Presses(RefCell<usize>);

impl UpdatePresses for Presses {
    fn install(&self) {
        *self.0.borrow_mut() += 1;
    }
}

fn row(u: UpdatesView) -> El {
    render_in(UpdatesRow, UpdatesRowProps { u }, Data::fixture(), BoardPath::home(), |dom| {
        dom.provide_root_context(Rc::new(Presses::default()) as Rc<dyn UpdatePresses>);
    })
}

#[test]
fn updates_shows_the_updaters_line_with_install_and_restart_once_a_build_is_ready_and_the_version_once_up_to_date() {
    let ready = row(UpdatesView { line: "0.2.0 is ready. You're on 0.1.0.".into(), ready: true, current: None });
    let current = row(UpdatesView { line: "Tend is up to date.".into(), ready: false, current: Some("0.1.0".into()) });
    let waiting = row(UpdatesView { line: "0.2.0 installs once no agent is working.".into(), ready: false, current: None });

    assert_eq!(ready.with("data-update-line")[0].words(), "0.2.0 is ready. You're on 0.1.0.");
    assert_eq!(ready.tagged("button").into_iter().map(El::words).collect::<Vec<_>>(), ["Install and restart"]);
    assert_eq!(ready.tagged("button")[0].attr("disabled"), Some("false"));
    assert!(current.tagged("button").is_empty());
    assert_eq!(current.with("data-st").into_iter().map(El::words).collect::<Vec<_>>(), ["0.1.0"]);
    assert!(waiting.tagged("button").is_empty() && waiting.with("data-st").is_empty());
}

#[test]
fn a_build_with_no_update_channel_says_so_and_offers_nothing() {
    let page = render_bare(Updates);

    assert_eq!(page.with("data-update-line")[0].words(), NO_CHANNEL);
    assert!(page.tagged("button").is_empty());
}
#[test]
fn storage_shows_each_machines_sizes_and_edits_each_lifecycle_timing_as_a_setting() {
    let rest =
        Setting { id: "sessions.rest-after".parse().unwrap(), path: Vec::new(), label: "Rest after idle".into(), value: json!("30m"), control: Control::Text };
    let lines: Vec<StorageLine> = serde_json::from_str(include_str!("../../tend-wire/fixtures/next/storage-line.json")).unwrap();
    let s = StorageView { lines, timings: vec![SettingView { setting: rest, chosen: false }] };

    let page = render(Storage, StorageProps { s }, BoardPath::home());

    let lines: Vec<String> = page.with("data-storage-line").into_iter().map(El::words).collect();
    assert_eq!(
        lines,
        [
            "mac · Sessions and clones: 41 GB of 512 GB · 3 live, 40 archived, 2 worktrees",
            "devbox · Sizes not measured: du ended with exit code 1 · 0 live, 0 archived, 0 worktrees",
            "gpu · Not read: gpu has been away since 09:12",
        ]
    );
    assert_eq!(page.with("data-setting")[0].attr("data-setting"), Some("sessions.rest-after"));
    assert!(page.words().contains("default"));
}

#[test]
fn storage_sizes_read_as_the_design_writes_them() {
    use tend_app::catalog::settings::storage::bytes_words;

    assert_eq!([bytes_words(41_400_000_000), bytes_words(9_400_000_000), bytes_words(512_000_000)], ["41 GB", "9.4 GB", "512 MB"]);
}
