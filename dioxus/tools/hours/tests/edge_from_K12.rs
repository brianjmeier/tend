//! K12's edge into T1 `hours`: what S6 `lander` needs from `now(cx)` and `hours.now`. The Lander
//! wears `hours.now` and asks, from a rule, whether the person is working now and when that next
//! changes; a day-scoped rule must end at the person's local midnight, never at UTC's.

use std::time::Duration;

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, At, Cx, RefusalKind, ScarfId, SettingId, ToolId};

const START: At = tend_sdk::testing::FakeWorld::START;
const WEEK: SettingId = SettingId::from_static("hours.week");
const LANDER: ScarfId = ScarfId::from_static("lander");
const HOURS_NOW: ToolId = ToolId::from_static("hours.now");

fn lander() -> (Garden, Cx) {
    let garden = Garden::new(vec![tool_hours::toolset()], vec![fixture::scarf("lander", &["hours.now"], vec![])]);
    let cx = garden.wear(&LANDER).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    (garden, cx)
}

fn at(seconds_after_start: i64) -> At {
    At::from_second(START.as_second() + seconds_after_start).unwrap_or_else(|error| panic!("{error}"))
}

const HOUR: i64 = 3600;
const DAY: i64 = 24 * HOUR;

#[test]
fn edge_hours_default_week_is_working_on_a_monday_morning_until_six() {
    let (_garden, cx) = lander();
    let hours = block_on(tool_hours::now(&cx)).expect("the default week is valid");
    assert!(hours.working, "Monday 09:00 UTC is inside the default Mon–Fri 9–18 week");
    assert_eq!(hours.next_change, at(9 * HOUR), "working ends at 18:00");
}

#[test]
fn edge_hours_saturday_is_off_until_monday_morning() {
    let (garden, cx) = lander();
    garden.world().clock.advance(Duration::from_secs(5 * DAY as u64));
    let hours = block_on(tool_hours::now(&cx)).expect("the default week is valid");
    assert!(!hours.working, "Saturday is not a working day");
    assert_eq!(hours.next_change, at(7 * DAY), "the next working start is Monday 09:00");
}

#[test]
fn edge_hours_sunday_evening_in_new_york_stays_sunday_when_utc_is_monday() {
    let (garden, cx) = lander();
    garden.choose(WEEK, json!({ "zone": "America/New_York", "days": [0], "start": 9, "end": 23 }));
    // Sunday 2026-01-11 21:50 EST is Monday 2026-01-12 02:50 UTC.
    garden.world().clock.advance(Duration::from_secs((6 * DAY + 17 * HOUR + 50 * 60) as u64));

    let hours = block_on(tool_hours::now(&cx)).expect("the chosen week is valid");

    assert!(hours.working, "a Sunday-only week still applies at 21:50 local on Sunday");
    assert_eq!(format!("{:?}", hours.weekday), "Sunday");
    assert_eq!(hours.date.to_string(), "2026-01-11");
    assert_eq!(hours.zone, "America/New_York");
    assert_eq!(hours.next_change, at(6 * DAY + 19 * HOUR), "working ends at 23:00 local, 04:00 UTC");
    assert_eq!(hours.day_ends, at(6 * DAY + 20 * HOUR), "the day ends at local midnight, 05:00 UTC, not at UTC's date change");
    let said = hours.said();
    assert!(said.contains("Sunday") && said.contains("America/New_York"), "guidance carries the local day and zone: {said}");
}

#[test]
fn edge_hours_a_zone_that_is_no_zone_is_refused_naming_the_setting() {
    let (garden, cx) = lander();
    garden.choose(WEEK, json!({ "zone": "Mars/Olympus", "days": [1, 2, 3, 4, 5], "start": 9, "end": 18 }));
    let refusal = block_on(tool_hours::now(&cx)).expect_err("no such zone");
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("hours.week"), "the refusal names the setting to fix: {}", refusal.why);
}

#[test]
fn edge_hours_now_tool_answers_what_now_answers() {
    let (_garden, cx) = lander();
    let hours = block_on(tool_hours::now(&cx)).expect("the default week is valid");
    let Answer::Done(done) = block_on(cx.call(&HOURS_NOW, json!({}))) else { panic!("hours.now answers done") };
    let fields = done.fields();
    assert_eq!(fields.get("working"), Some(&Value::Bool(hours.working)));
    assert_eq!(fields.get("said"), Some(&Value::String(hours.said())));
}

#[test]
fn edge_hours_a_week_chosen_as_text_is_refused_naming_the_setting_never_read_as_the_default() {
    let (garden, cx) = lander();
    garden.choose(WEEK, json!("Mon-Fri 9-17 Europe/Berlin"));

    let refusal = block_on(tool_hours::now(&cx)).expect_err("a week typed as text is no week");

    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("hours.week"), "the Lander's failure names the setting: {}", refusal.why);
    let answer = block_on(cx.call(&HOURS_NOW, json!({})));
    assert!(matches!(&answer, Answer::Refused(r) if r.why.contains("hours.week")), "hours.now refuses too: {answer:?}");
}
