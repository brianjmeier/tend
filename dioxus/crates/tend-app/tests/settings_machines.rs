//! Settings › Machines, Updates and Storage (A21), over fixture link states from C2.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::collections::BTreeSet;
use std::rc::Rc;

use common::{El, render, render_in};
use futures::executor::block_on;
use jiff::SignedDuration;
use serde_json::json;
use tend_app::catalog::conversation::composer::Call;
use tend_app::catalog::press::Pressing;
use tend_app::catalog::setting::SettingView;
use tend_app::catalog::settings::machines::{MachinePresses, MachineView, Machines, MachinesProps, floor_words, link_words};
use tend_app::catalog::settings::storage::{Storage, StorageProps, StorageView};
use tend_app::catalog::settings::updates::{UpdatePress, UpdatePresses, Updates, UpdatesProps, UpdatesView, run};
use tend_view::{BoardPath, Data};
use tend_wire::r#gen::types::MemoryFacts;
use tend_wire::next::{Control, LinkState, Setting};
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
fn only_a_signed_out_machine_offers_sign_in_again() {
    let clock = FakeWorld::new().world.clock;
    let m: Vec<MachineView> = every_link(clock.wall()).into_iter().enumerate().map(|(at, link)| machine(&format!("m{at}"), link)).collect();
    let page = render_in(Machines, MachinesProps { m }, Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context(clock));

    let offering: Vec<&str> = page
        .with("data-machine")
        .into_iter()
        .filter(|row| row.tagged("button").iter().any(|button| button.words() == "Sign in again"))
        .filter_map(|row| row.attr("data-machine"))
        .collect();
    assert_eq!(offering, ["m3"]);
}

struct Signer(Result<(), String>);

impl MachinePresses for Signer {
    fn sign_in<'a>(&'a self, _machine: &'a str) -> Call<'a, ()> {
        Box::pin(async move { self.0.clone() })
    }
}

#[test]
fn sign_in_again_is_live_once_the_daemons_sign_in_is_bound() {
    let presses: Rc<dyn MachinePresses> = Rc::new(Signer(Ok(())));
    let page = render_in(Machines, MachinesProps { m: vec![machine("devbox", LinkState::SignedOut)] }, Data::fixture(), BoardPath::home(), |dom| {
        dom.provide_root_context(presses)
    });

    assert_eq!(page.tagged("button")[0].attr("disabled"), Some("false"));
}

fn memory(floor: &str) -> MemoryFacts {
    serde_json::from_value(json!({ "totalBytes": 16e9, "availableBytes": 9e9, "floorBytes": 4e9, "floor": floor, "waiting": 0, "reservedBytes": 0 })).unwrap()
}

#[test]
fn the_memory_floor_says_whether_the_person_set_it_or_it_is_a_quarter_of_the_machine() {
    assert_eq!(floor_words(&memory("derived")), "Keeps 4.0 GB free (a quarter of 16.0 GB); 9.0 GB free now");
    assert_eq!(floor_words(&memory("set")), "Keeps 4.0 GB free (yours); 9.0 GB free now");

    let m = vec![MachineView { memory: Some(memory("set")), ..machine("mac", LinkState::Connected) }];
    let page = render(Machines, MachinesProps { m }, BoardPath::home());
    assert_eq!(page.with("data-floor")[0].words(), "Keeps 4.0 GB free (yours); 9.0 GB free now");
}

struct Updater(Result<(), String>);

impl UpdatePresses for Updater {
    fn press(&self, _press: UpdatePress) -> Call<'_, ()> {
        Box::pin(async move { self.0.clone() })
    }
}

fn pressed(updater: &Updater, press: UpdatePress) -> Vec<Pressing> {
    let mut seen = Vec::new();
    block_on(run(updater, press, &mut |now| seen.push(now)));
    seen
}

#[test]
fn an_update_press_is_busy_until_the_daemon_answers_and_shows_a_refusal_in_its_words() {
    assert_eq!(pressed(&Updater(Ok(())), UpdatePress::Install), [Pressing::Busy, Pressing::Ready]);
    assert_eq!(pressed(&Updater(Err("no build is ready".into())), UpdatePress::SwitchNow), [Pressing::Busy, Pressing::Refused("no build is ready".into())]);
}

#[test]
fn updates_shows_its_line_and_the_one_press_the_build_allows() {
    let words = |u: UpdatesView| {
        let page = render(Updates, UpdatesProps { u }, BoardPath::home());
        (page.with("data-update-line")[0].words(), page.tagged("button").into_iter().map(El::words).collect::<Vec<_>>())
    };

    assert_eq!(words(UpdatesView { line: "alpha.86 ready".into(), press: Some(UpdatePress::Install) }), ("alpha.86 ready".into(), vec!["Install".into()]));
    assert_eq!(
        words(UpdatesView { line: "alpha.86 waits: 1 conversation".into(), press: Some(UpdatePress::SwitchNow) }),
        ("alpha.86 waits: 1 conversation".into(), vec!["Switch now".into()])
    );
    assert_eq!(words(UpdatesView { line: "alpha.85 is running".into(), press: None }), ("alpha.85 is running".into(), Vec::new()));
}

#[test]
fn storage_shows_its_line_and_edits_each_lifecycle_timing_as_a_setting() {
    let rest =
        Setting { id: "sessions.rest-after".parse().unwrap(), path: Vec::new(), label: "Rest after idle".into(), value: json!("30m"), control: Control::Text };
    let s = StorageView { line: "12 worktrees use 3.2 GB".into(), timings: vec![SettingView { setting: rest, chosen: false }] };

    let page = render(Storage, StorageProps { s }, BoardPath::home());

    assert_eq!(page.with("data-storage-line")[0].words(), "12 worktrees use 3.2 GB");
    assert_eq!(page.with("data-setting")[0].attr("data-setting"), Some("sessions.rest-after"));
    assert!(page.words().contains("default"));
}
