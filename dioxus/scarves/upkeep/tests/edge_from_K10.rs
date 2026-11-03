//! K10's edge into S19: the runtime indexes a scarf's rules once by the events they wake on and
//! runs each under its deadline, so Upkeep's rules wake only on ticks, never judge, and each tick's
//! run is one short pass that ends without waiting on anything (KI-D).

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::str::FromStr;

use futures::FutureExt;
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::wire::Done;
use tend_sdk::{Answer, At, Event, EventKind, Hand, Outcome};

/// Upkeep over a reach that finds no Tendy on any machine.
fn upkeep() -> Garden {
    let reach = fixture::tool("overseer.machines", |_, _| async { Answer::Done(Done::new("machines", json!([]))) }.boxed());
    Garden::new(vec![fixture::toolset(vec![reach])], vec![scarf_upkeep::scarf()])
}

fn parse<T: FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap()
}

#[test]
fn upkeeps_rules_wake_only_on_ticks_and_none_judges() {
    let scarf = scarf_upkeep::scarf();

    assert!(!scarf.rules.is_empty());
    for rule in &scarf.rules {
        assert_eq!(rule.wakes_on(), &[EventKind::Tick], "{}", rule.id());
    }
}

#[test]
fn mail_wakes_no_upkeep_rule() {
    let garden = upkeep();
    garden.choose(parse("upkeep.root"), json!("/upkeep"));
    let cx = garden.wear_as(&parse("upkeep"), Hand::Tend).unwrap();

    let outcomes =
        garden.emit(&cx, Event::Mail { from: Hand::Person, body: "check now".to_owned() }).now_or_never().expect("an emit with no rule ends at once");

    assert!(outcomes.is_empty(), "{outcomes:?}");
}

#[test]
fn a_tick_over_an_empty_root_ends_every_run_at_once_and_files_nothing() {
    let garden = upkeep();
    garden.choose(parse("upkeep.root"), json!("/upkeep"));
    let cx = garden.wear_as(&parse("upkeep"), Hand::Tend).unwrap();

    let tick = Event::Tick { at: At::constant(1_767_603_600, 0) };
    let outcomes = garden.emit(&cx, tick).now_or_never().expect("each tick's run is one pass that does not wait");

    assert_eq!(outcomes.len(), scarf_upkeep::scarf().rules.len(), "{outcomes:?}");
    assert!(outcomes.iter().all(|(_, outcome)| !matches!(outcome, Outcome::Parked(_))), "a tick's run never parks: {outcomes:?}");
    let record = garden.record();
    assert!(record.hand_offs.is_empty() && record.mails.is_empty(), "{record:?}");
}

// traces: S19 test "The keeper is an agent's scarf"
#[test]
fn the_keeper_is_an_agents_scarf_that_mails_and_asks_through_tend() {
    let keeper = scarf_upkeep::keeper();

    assert_eq!((keeper.id.as_str(), keeper.code_only), ("keeper", false));
    let picks: Vec<&str> = keeper.tools.iter().map(|tool| tool.as_str()).collect();
    assert_eq!(picks, ["messages.mail", "messages.ask", "messages.withdraw", "overseer.machines"]);
}
