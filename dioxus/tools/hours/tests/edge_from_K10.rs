//! K10's edge into T1: `hours.now` and `now` run on whatever `Cx` the runtime hands them, read the
//! time only from that `Cx`'s world, answer without waiting on anything, and refuse a bad setting
//! instead of panicking (a panic would end the run `Unreachable`).

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::str::FromStr;
use std::time::Duration;

use futures::FutureExt;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, At, Cx, Hand, RefusalKind};

fn parse<T: FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap()
}

/// From the fake world's start, 2026-01-05T09:00Z, to 2026-01-12T05:50Z: Sunday 21:50 in Los
/// Angeles, with the UTC date already Monday.
const TO_SUNDAY_EVENING: Duration = Duration::from_secs(((6 * 24 + 20) * 60 + 50) * 60);

/// A garden at Sunday 21:50 in Los Angeles, with `week` chosen, and the contexts of a scarf that
/// picks `hours.now` and of one that picks nothing.
fn garden(week: Value) -> (Garden, Cx, Cx) {
    let lander = fixture::scarf("lander", &["hours.now"], Vec::new());
    let plain = fixture::scarf("plain", &[], Vec::new());
    let garden = Garden::new(vec![tool_hours::toolset()], vec![lander, plain]);
    garden.choose(parse("hours.week"), week);
    garden.world().clock.advance(TO_SUNDAY_EVENING);
    let picks = garden.wear_as(&parse("lander"), Hand::Tend).unwrap();
    let plain = garden.wear_as(&parse("plain"), Hand::Tend).unwrap();
    (garden, picks, plain)
}

fn sunday_evenings() -> Value {
    json!({ "zone": "America/Los_Angeles", "days": [0], "start": 20, "end": 23 })
}

#[test]
fn hours_now_through_cx_call_answers_the_local_sunday_when_utc_is_already_monday() {
    let (_garden, cx, _) = garden(sunday_evenings());

    let answer = cx.call(&parse("hours.now"), json!({})).now_or_never().expect("hours.now answers without waiting");

    let Answer::Done(done) = answer else { panic!("hours.now answered {answer:?}") };
    let fields = done.fields();
    assert_eq!(fields.get("date"), Some(&json!("2026-01-11")), "{fields:?}");
    assert!(fields.get("weekday").is_some_and(|day| day.to_string().to_lowercase().contains("sun")), "{fields:?}");
    assert_eq!(fields.get("working"), Some(&json!(true)), "a Sunday-only week still applies at 21:50 local: {fields:?}");
    assert!(fields.get("zone").is_some_and(|zone| zone.to_string().contains("America/Los_Angeles")), "{fields:?}");
}

#[test]
fn now_needs_no_pick_and_ends_the_day_at_local_midnight() {
    let (_garden, _, plain) = garden(sunday_evenings());

    let hours = tool_hours::now(&plain).now_or_never().expect("now answers without waiting").unwrap();

    assert!(hours.working);
    assert_eq!(hours.day_ends, parse::<At>("2026-01-12T08:00:00Z"), "the day ends at midnight in Los Angeles, not at the UTC date change");
    assert_eq!(hours.next_change, parse::<At>("2026-01-12T07:00:00Z"));
}

#[test]
fn now_reads_the_clock_of_the_world_it_is_handed() {
    let (garden, _, plain) = garden(sunday_evenings());
    garden.world().clock.advance(Duration::from_secs(80 * 60));

    let hours = tool_hours::now(&plain).now_or_never().expect("now answers without waiting").unwrap();

    assert!(!hours.working, "23:10 is past a 20–23 week");
    assert_eq!(hours.next_change, parse::<At>("2026-01-19T04:00:00Z"), "the next Sunday at 20:00 in Los Angeles");
}

#[test]
fn a_chosen_zone_that_is_no_zone_is_refused_invalid_naming_the_setting_never_a_panic() {
    let (_garden, cx, _) = garden(json!({ "zone": "Nowhere/Atlantis", "days": [0], "start": 20, "end": 23 }));

    let answer = cx.call(&parse("hours.now"), json!({})).now_or_never().expect("hours.now answers without waiting");

    let Answer::Refused(refusal) = answer else { panic!("hours.now answered {answer:?}") };
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("hours.week"), "{}", refusal.why);
}
