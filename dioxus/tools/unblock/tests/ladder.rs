#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

use futures::executor::block_on;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::wire::AnsweredBy;
use tend_sdk::world::Clock;
use tend_sdk::{Answered, AskId, Cx, Event, ScarfId};
use unblock::{Cleared, Holder, Rung, StuckReason, WorkRef, clear, step};

fn scarf(id: &str) -> ScarfId {
    id.parse().unwrap()
}

/// A lander that picks the unblock tools.
fn garden() -> (Garden, Cx) {
    let garden = Garden::new(vec![unblock::toolset()], vec![fixture::scarf("lander", &["unblock.step", "unblock.clear"], Vec::new())]);
    let cx = garden.wear(&scarf("lander")).unwrap();
    (garden, cx)
}

fn item(head: &str) -> WorkRef {
    WorkRef { item: "o/r#4101".to_owned(), head: head.to_owned(), holder: None }
}

fn climb(cx: &Cx, item: &WorkRef, why: &StuckReason, steps: usize) -> Vec<Rung> {
    (0..steps).map(|_| block_on(step(cx, item, why.clone())).unwrap()).collect()
}

fn failed(why: &str) -> StuckReason {
    StuckReason::Failed { why: why.to_owned() }
}

#[test]
fn a_stall_is_aborted_retried_three_times_given_back_then_asked_home_once() {
    let (garden, cx) = garden();

    let rungs = climb(&cx, &item("a1"), &StuckReason::Stalled, 7);

    let retry = |attempt| Rung::Retry { attempt };
    assert_eq!(rungs, vec![Rung::Abort, retry(1), retry(2), retry(3), Rung::GiveBack, Rung::ToHome, Rung::ToHome]);
    let asks = garden.record().asks;
    assert_eq!(asks.len(), 1);
    assert_eq!(asks[0].context, "o/r#4101 at a1 is stuck: it stalled. Nothing on the ladder moved it.");
}

#[test]
fn a_failed_attempt_is_retried_without_an_abort() {
    let (_, cx) = garden();

    let rungs = climb(&cx, &item("a1"), &failed("CI red"), 5);

    assert_eq!(rungs[0], Rung::Retry { attempt: 1 });
    assert_eq!(rungs[4], Rung::ToHome);
}

#[test]
fn a_moved_head_starts_the_climb_again_and_may_ask_again() {
    let (garden, cx) = garden();
    climb(&cx, &item("a1"), &StuckReason::Stalled, 6);

    let rungs = climb(&cx, &item("b2"), &StuckReason::Stalled, 6);

    assert_eq!(rungs[0], Rung::Abort);
    assert_eq!(garden.record().asks.len(), 2);
}

#[test]
fn a_new_reason_starts_the_climb_again() {
    let (_, cx) = garden();
    climb(&cx, &item("a1"), &failed("CI red"), 2);

    let rungs = climb(&cx, &item("a1"), &failed("conflicts"), 1);

    assert_eq!(rungs, vec![Rung::Retry { attempt: 1 }]);
}

// traces: T5 not "The ladder's own question machinery"
#[test]
fn the_last_rung_is_one_plain_ask_and_nothing_else() {
    let (garden, cx) = garden();

    climb(&cx, &item("a1"), &failed("CI red"), 5);

    let record = garden.record();
    assert_eq!(record.asks.len(), 1);
    assert!(record.hand_offs.is_empty() && record.draws.is_empty() && record.briefs.is_empty());
}

/// Climbs `item` to its ask for `why` and answers that ask's id.
fn asked(garden: &Garden, cx: &Cx, item: &WorkRef, why: &StuckReason) -> AskId {
    climb(cx, item, why, 6);
    garden.record().asks.last().unwrap().id.clone()
}

// traces: T5 keep "A stall ask is withdrawn by the one that raised it, with a why, once the item's head moves"
#[test]
fn a_stall_ask_is_withdrawn_by_its_raiser_once_the_head_moves() {
    let (garden, cx) = garden();
    let ask = asked(&garden, &cx, &item("a1"), &StuckReason::Stalled);

    block_on(step(&cx, &item("b2"), StuckReason::Stalled)).unwrap();

    assert_eq!(garden.record().withdrawals, vec![(ask, "no longer needed: o/r#4101 moved from a1 to b2".to_owned())]);
}

// traces: T5 keep "it is no longer stuck for that reason"
#[test]
fn a_stall_ask_is_withdrawn_once_the_item_is_no_longer_stuck_for_that_reason() {
    let (garden, cx) = garden();
    let ask = asked(&garden, &cx, &item("a1"), &failed("CI red"));

    block_on(clear(&cx, &item("a1"), failed("CI red"), Cleared::Unstuck)).unwrap();

    assert_eq!(garden.record().withdrawals, vec![(ask, "no longer needed: o/r#4101 is no longer stuck on CI red".to_owned())]);
}

// traces: T5 keep "or the rule did what it asked"
#[test]
fn a_stall_ask_is_withdrawn_once_the_rule_did_what_it_asked() {
    let (garden, cx) = garden();
    let ask = asked(&garden, &cx, &item("a1"), &failed("no reviewer asked"));

    block_on(clear(&cx, &item("a1"), failed("no reviewer asked"), Cleared::Acted)).unwrap();

    assert_eq!(garden.record().withdrawals, vec![(ask, "no longer needed: the rule did what o/r#4101's ask asked".to_owned())]);
}

// traces: T5 keep "items still on it are asked again on an ask of their own (UPK-194)"
#[test]
fn an_item_still_stuck_keeps_an_ask_of_its_own_when_another_is_cleared() {
    let (garden, cx) = garden();
    let why = failed("no reviewer asked");
    let other = WorkRef { item: "o/r#4107".to_owned(), ..item("c3") };
    let cleared = asked(&garden, &cx, &item("a1"), &why);
    let kept = asked(&garden, &cx, &other, &why);

    block_on(clear(&cx, &item("a1"), why.clone(), Cleared::Acted)).unwrap();
    climb(&cx, &other, &why, 2);

    let record = garden.record();
    assert_ne!(cleared, kept);
    assert_eq!(record.withdrawals.iter().map(|(ask, _)| ask).collect::<Vec<_>>(), vec![&cleared]);
    assert_eq!(record.asks.len(), 2);
}

#[test]
fn a_cleared_item_climbs_from_the_first_rung_and_may_ask_again() {
    let (garden, cx) = garden();
    asked(&garden, &cx, &item("a1"), &StuckReason::Stalled);
    block_on(clear(&cx, &item("a1"), StuckReason::Stalled, Cleared::Unstuck)).unwrap();

    let rungs = climb(&cx, &item("a1"), &StuckReason::Stalled, 6);

    assert_eq!((rungs[0].clone(), rungs[5].clone()), (Rung::Abort, Rung::ToHome));
    assert_eq!(garden.record().asks.len(), 2);
}

#[test]
fn an_answered_stall_ask_stays_answered_when_its_item_is_cleared() {
    let (garden, cx) = garden();
    let ask = asked(&garden, &cx, &item("a1"), &StuckReason::Stalled);
    let at = garden.world().clock.wall();
    let answered = Answered { ask, by: AnsweredBy::Person, at, values: vec!["leave it".to_owned()], undo_until: at };
    block_on(garden.emit(&cx, Event::Answered(answered)));

    block_on(clear(&cx, &item("a1"), StuckReason::Stalled, Cleared::Unstuck)).unwrap();

    assert!(garden.record().withdrawals.is_empty());
}

#[test]
fn clearing_an_item_that_never_climbed_withdraws_nothing() {
    let (garden, cx) = garden();

    block_on(clear(&cx, &item("a1"), StuckReason::Stalled, Cleared::Unstuck)).unwrap();

    assert!(garden.record().withdrawals.is_empty());
}

/// Every sequence of steps over two items, three reasons and head moves: each step moves the
/// item (a rung that acts) or it has asked, and between two head moves it asks at most once per
/// reason.
#[test]
fn every_item_moves_or_asks_once_per_reason() {
    let reasons = [StuckReason::Stalled, failed("CI red"), failed("conflicts")];
    let moves = [(0, 0, "a"), (0, 1, "a"), (0, 2, "a"), (1, 0, "a"), (0, 0, "b"), (1, 2, "b")];
    for seed in 0..moves.len().pow(4) {
        let (garden, cx) = garden();
        let mut asked = std::collections::BTreeMap::new();
        let mut heads = std::collections::BTreeMap::new();
        let mut code = seed;
        for _ in 0..4 {
            let (which, reason, head) = moves[code % moves.len()];
            code /= moves.len();
            let work = WorkRef { item: format!("item-{which}"), head: head.to_owned(), holder: None };
            if heads.insert(which, head).is_some_and(|was| was != head) {
                asked.retain(|(item, _), _| *item != which);
            }
            for _ in 0..7 {
                let before = garden.record().asks.len();
                let rung = block_on(step(&cx, &work, reasons[reason].clone())).unwrap();
                let handed = garden.record().asks.len() - before;
                assert!(matches!(rung, Rung::Abort | Rung::Retry { .. } | Rung::GiveBack | Rung::ToHome), "seed {seed}: {rung:?}");
                let times: &mut usize = asked.entry((which, reason)).or_default();
                *times += handed;
                assert!(*times <= 1, "seed {seed}: asked twice for one reason");
            }
        }
    }
}

fn holder(idle_since: tend_sdk::At, briefed_at: &str) -> Holder {
    Holder {
        session: "session-9".parse().unwrap(),
        running: false,
        reported: false,
        open_ask: false,
        parked: false,
        idle_since,
        briefed_at: briefed_at.to_owned(),
    }
}

fn held(head: &str, holder: Holder) -> WorkRef {
    WorkRef { holder: Some(holder), ..item(head) }
}

// traces: T5 test "its head moved past the brief settles it as pushed"
// traces: T5 not "settling a holder only on a running→idle transition seen between two reads"
#[test]
fn a_quiet_holder_never_seen_running_whose_head_moved_settles_as_pushed() {
    let (garden, cx) = garden();
    let briefed = garden.world().clock.wall();
    garden.world().clock.advance(Duration::from_secs(10 * 60));

    let rung = block_on(step(&cx, &held("b2", holder(briefed, "a1")), StuckReason::Quiet)).unwrap();

    assert_eq!(rung, Rung::Pushed);
    assert!(garden.record().asks.is_empty());
}

// traces: T5 test "A holder idle, unreported, with no open ask and not parked for 10 min is settled from state each pass"
// traces: T5 test "an unmoved head asks once and no further brief goes to it"
#[test]
fn a_quiet_holder_on_an_unmoved_head_asks_once() {
    let (garden, cx) = garden();
    let briefed = garden.world().clock.wall();
    garden.world().clock.advance(Duration::from_secs(10 * 60));
    let quiet = held("a1", holder(briefed, "a1"));

    let rungs: Vec<Rung> = (0..3).map(|_| block_on(step(&cx, &quiet, StuckReason::Quiet)).unwrap()).collect();

    assert_eq!(rungs, vec![Rung::ToHome; 3]);
    let asks = garden.record().asks;
    assert_eq!(asks.len(), 1);
    assert_eq!(asks[0].context, "o/r#4101 at a1 is stuck: its worker went quiet without reporting. Nothing on the ladder moved it. Its holder is session-9.");
}

// traces: T5 test "a running holder is never settled"
#[test]
fn a_running_holder_is_never_settled() {
    let (garden, cx) = garden();
    let briefed = garden.world().clock.wall();
    garden.world().clock.advance(Duration::from_secs(24 * 60 * 60));

    let rung = block_on(step(&cx, &held("b2", Holder { running: true, ..holder(briefed, "a1") }), StuckReason::Quiet)).unwrap();

    assert_eq!(rung, Rung::Wait);
}

#[test]
fn a_holder_idle_under_ten_minutes_waits() {
    let (garden, cx) = garden();
    let briefed = garden.world().clock.wall();
    garden.world().clock.advance(Duration::from_secs(9 * 60));

    let rung = block_on(step(&cx, &held("a1", holder(briefed, "a1")), StuckReason::Quiet)).unwrap();

    assert_eq!(rung, Rung::Wait);
}

#[test]
fn a_holder_that_reported_waits_on_an_ask_or_is_parked_waits() {
    let (garden, cx) = garden();
    let quiet = holder(garden.world().clock.wall(), "a1");
    garden.world().clock.advance(Duration::from_secs(60 * 60));
    let cases = [Holder { reported: true, ..quiet.clone() }, Holder { open_ask: true, ..quiet.clone() }, Holder { parked: true, ..quiet }];

    let rungs: Vec<Rung> = cases.into_iter().map(|case| block_on(step(&cx, &held("a1", case), StuckReason::Quiet)).unwrap()).collect();

    assert_eq!(rungs, vec![Rung::Wait; 3]);
    assert!(garden.record().asks.is_empty());
}

#[test]
fn a_quiet_item_without_a_holder_is_refused() {
    let (_, cx) = garden();

    let refusal = block_on(step(&cx, &item("a1"), StuckReason::Quiet)).unwrap_err();

    assert_eq!(refusal.why, "o/r#4101 has no holder to be quiet");
}
