//! `hours.now` and `now` in a fake garden whose clock the test moves.

use std::time::Duration;

use futures::FutureExt;
use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, At, Cx, Event, EventKind, Outcome, RefusalKind, ScarfId, SettingId, ToolId};

const LA: &str = "America/Los_Angeles";

fn id<T: std::str::FromStr<Err = tend_sdk::wire::IdError>>(text: &str) -> T {
    text.parse().unwrap_or_else(|error| panic!("{error}"))
}

fn at(text: &str) -> At {
    text.parse().unwrap_or_else(|error| panic!("{error}"))
}

/// A garden with the hours tool, a scarf that picks it, and a Sunday-only rule that reads `now`.
fn garden() -> (Garden, Cx) {
    let sunday_only = fixture::rule("sunday-only", &[EventKind::Tick], |cx, _| {
        async move {
            match tool_hours::now(cx).await {
                Ok(hours) if hours.weekday == jiff::civil::Weekday::Sunday => Outcome::Settled,
                Ok(_) => Outcome::Parked(tend_sdk::Condition { waits_for: "Sunday".to_owned(), on: tend_sdk::Waits::Authored }),
                Err(refusal) => Outcome::Failed(refusal),
            }
        }
        .boxed()
    });
    let garden = Garden::new(vec![tool_hours::toolset()], vec![fixture::scarf("keeper", &["hours.now"], vec![sunday_only])]);
    garden.choose(id("hours.week"), json!({ "zone": LA, "days": [1, 2, 3, 4, 5], "start": 9, "end": 18 }));
    let cx = garden.wear(&id::<ScarfId>("keeper")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    (garden, cx)
}

/// Moves the garden's clock, which starts at 2026-01-05T09:00Z, to `to`.
fn move_to(garden: &Garden, to: &str) {
    let by = at(to).duration_since(tend_sdk::testing::FakeWorld::START);
    garden.world().clock.advance(Duration::try_from(by).unwrap_or_else(|error| panic!("{error}")));
}

fn done(answer: Answer) -> serde_json::Map<String, Value> {
    match answer {
        Answer::Done(done) => done.fields().clone(),
        other => panic!("expected done, got {other:?}"),
    }
}

// traces: T1 keep "`hours.now` answers the person's local date, time and zone"
#[test]
fn hours_now_answers_the_persons_local_date_time_and_zone() {
    let (garden, cx) = garden();
    move_to(&garden, "2026-01-06T18:30:00Z");
    let fields = done(block_on(cx.call(&id::<ToolId>("hours.now"), json!({}))));
    assert_eq!(fields["date"], "2026-01-06");
    assert_eq!(fields["time"], "10:30");
    assert_eq!(fields["weekday"], "Tuesday");
    assert_eq!(fields["zone"], LA);
    assert_eq!(fields["working"], true);
    assert_eq!(fields["nextChange"], "2026-01-07T02:00:00Z");
}

// traces: T1 keep "and agents' guidance carries them"
#[test]
fn the_guidance_line_names_the_local_date_time_zone_and_the_next_change() {
    let (garden, cx) = garden();
    move_to(&garden, "2026-01-06T03:00:00Z");
    let fields = done(block_on(cx.call(&id::<ToolId>("hours.now"), json!({}))));
    assert_eq!(fields["working"], false);
    assert_eq!(fields["said"], "It is Monday 2026-01-05, 19:00 in America/Los_Angeles, outside working hours until Tuesday 2026-01-06, 09:00.");
}

// traces: T1 keep "a day-scoped rule ends at the person's local midnight, never at the UTC date change"
// traces: T1 test "At 21:50 local on a Sunday, with the UTC date already Monday"
#[test]
fn at_2150_on_a_local_sunday_the_day_is_still_sunday_until_local_midnight() {
    let (garden, cx) = garden();
    move_to(&garden, "2026-01-12T05:50:00Z");
    let hours = block_on(tool_hours::now(&cx)).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    assert_eq!(hours.weekday, jiff::civil::Weekday::Sunday);
    assert_eq!(hours.date.to_string(), "2026-01-11");
    assert_eq!(hours.day_ends, at("2026-01-12T08:00:00Z"));
    assert_eq!(done(block_on(cx.call(&id::<ToolId>("hours.now"), json!({}))))["weekday"], "Sunday");
    let ruled = block_on(garden.emit(&cx, Event::Tick { at: at("2026-01-12T05:50:00Z") }));
    assert_eq!(ruled[0].1, Outcome::Settled);

    garden.world().clock.advance(Duration::from_secs(2 * 3600 + 10 * 60));
    let ruled = block_on(garden.emit(&cx, Event::Tick { at: at("2026-01-12T08:00:00Z") }));
    assert!(matches!(ruled[0].1, Outcome::Parked(_)), "{ruled:?}");
}

// traces: T1 not "Hours in station config"
#[test]
fn the_hours_are_the_persons_setting_shown_in_home_never_a_scarfs_config() {
    let set = tool_hours::toolset();
    assert!(set.settings.iter().any(|setting| setting.id == id::<SettingId>("hours.week")));
    let (garden, cx) = garden();
    move_to(&garden, "2026-01-11T18:00:00Z");
    assert!(!block_on(tool_hours::now(&cx)).unwrap_or_else(|r| panic!("{r:?}")).working);
    garden.choose(id("hours.week"), json!({ "zone": LA, "days": [0], "start": 9, "end": 17 }));
    let hours = block_on(tool_hours::now(&cx)).unwrap_or_else(|r| panic!("{r:?}"));
    assert!(hours.working);
    assert_eq!(hours.next_change, at("2026-01-12T01:00:00Z"));
}

#[test]
fn a_zone_that_is_no_time_zone_is_refused_naming_the_setting() {
    let (garden, cx) = garden();
    garden.choose(id("hours.week"), json!({ "zone": "Mars/Olympus", "days": [1], "start": 9, "end": 18 }));
    let refusal = block_on(tool_hours::now(&cx)).err().unwrap_or_else(|| panic!("a bad zone answered"));
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("hours.week") && refusal.why.contains("Mars/Olympus"), "{}", refusal.why);
}

#[test]
fn a_week_typed_as_text_is_refused_naming_the_setting_never_read_as_the_default() {
    let (garden, cx) = garden();
    garden.choose(id("hours.week"), json!("America/Los_Angeles, Mon-Fri 9-18"));
    let refusal = block_on(tool_hours::now(&cx)).err().unwrap_or_else(|| panic!("a week in text answered"));
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("hours.week"), "{}", refusal.why);
}

#[test]
fn a_week_with_no_working_day_is_refused() {
    let (garden, cx) = garden();
    garden.choose(id("hours.week"), json!({ "zone": LA, "days": [], "start": 9, "end": 18 }));
    let refusal = block_on(tool_hours::now(&cx)).err().unwrap_or_else(|| panic!("an empty week answered"));
    assert_eq!(refusal.kind, RefusalKind::Invalid);
}

#[test]
fn a_working_day_ending_at_24_runs_to_local_midnight() {
    let (garden, cx) = garden();
    garden.choose(id("hours.week"), json!({ "zone": LA, "days": [1], "start": 20, "end": 24 }));
    move_to(&garden, "2026-01-06T05:00:00Z");
    let hours = block_on(tool_hours::now(&cx)).unwrap_or_else(|r| panic!("{r:?}"));
    assert!(hours.working);
    assert_eq!(hours.next_change, at("2026-01-06T08:00:00Z"));
}
