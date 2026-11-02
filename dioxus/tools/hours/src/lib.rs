//! Working hours: the person's week as a setting shown in Home's settings, `hours.now` for agents,
//! and `now` for rules. Every answer is on the person's local clock, so a day-scoped rule ends at
//! their local midnight, never at the UTC date change (devbox report 81).

use std::sync::{Arc, LazyLock};

use jiff::civil::{Date, Time, Weekday};
use jiff::tz::{TimeZone, TimeZoneDatabase};
use jiff::{ToSpan, Zoned};
use serde::Deserialize;
use serde_json::{Value, json};
use tend_sdk::wire::{Control, Done};
use tend_sdk::{Answer, At, BoxFuture, Cx, Refusal, RefusalKind, Schema, SettingDecl, SettingId, Tool, ToolId, Toolset, ToolsetId};

/// The person's working week, in their own zone.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
struct Week {
    zone: String,
    /// Weekdays worked, 0 for Sunday through 6 for Saturday.
    days: Vec<i8>,
    /// Hours of the day in `zone`, 0 to 24.
    start: i8,
    end: i8,
}

/// The moment as the person lives it, and whether they are working.
#[derive(Debug, Clone, PartialEq)]
pub struct Hours {
    pub working: bool,
    /// When `working` next flips.
    pub next_change: At,
    pub date: Date,
    pub time: Time,
    pub weekday: Weekday,
    /// The IANA zone the week is set in.
    pub zone: String,
    /// The person's next local midnight: when anything scoped to `date` ends.
    pub day_ends: At,
}

impl Hours {
    /// The sentence agents' guidance carries.
    pub fn said(&self) -> String {
        let state = if self.working { "inside" } else { "outside" };
        let (day, time) = (self.date.strftime("%A %Y-%m-%d"), self.time.strftime("%H:%M"));
        format!("It is {day}, {time} in {}, {state} working hours until {}.", self.zone, self.at(self.next_change))
    }

    fn at(&self, moment: At) -> String {
        let zone = TZDB.get(&self.zone).unwrap_or(TimeZone::UTC);
        moment.to_zoned(zone).strftime("%A %Y-%m-%d, %H:%M").to_string()
    }
}

const WEEK: SettingId = SettingId::from_static("hours.week");
const NOW: ToolId = ToolId::from_static("hours.now");
/// No working day in this many days is a week with none.
const SEARCH_DAYS: i32 = 400;

static TZDB: LazyLock<TimeZoneDatabase> = LazyLock::new(TimeZoneDatabase::bundled);

fn invalid(why: String) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why }
}

pub fn toolset() -> Toolset {
    Toolset {
        id: ToolsetId::from_static("hours"),
        tools: vec![Arc::new(NowTool)],
        settings: vec![SettingDecl {
            id: WEEK,
            label: "Working hours: your zone, the weekdays you work (0 is Sunday) and the hours".to_owned(),
            default: json!({ "zone": "UTC", "days": [1, 2, 3, 4, 5], "start": 9, "end": 18 }),
            control: Control::Json,
        }],
        secrets: Vec::new(),
    }
}

/// The person's local moment and whether they are working, from the world's clock and `hours.week`.
///
/// # Errors
///
/// `Invalid` when `hours.week` does not read as a week, names no time zone, no working day, or hours outside 0 to 24.
pub async fn now(cx: &Cx) -> Result<Hours, Refusal> {
    at(cx, cx.world().clock.wall()).await
}

/// The person's local moment at `moment` and whether they work then, from `hours.week`.
///
/// # Errors
///
/// As `now`.
pub async fn at(cx: &Cx, moment: At) -> Result<Hours, Refusal> {
    let week: Week = cx.setting(&WEEK)?;
    hours_at(&week, moment)
}

fn hours_at(week: &Week, at: At) -> Result<Hours, Refusal> {
    let zone = TZDB.get(&week.zone).map_err(|_| invalid(format!("{WEEK} names the zone {}, which is no IANA time zone", week.zone)))?;
    if !(0..week.end).contains(&week.start) || week.end > 24 {
        return Err(invalid(format!("{WEEK} runs from {} to {}; hours run from 0 to 24, start before end", week.start, week.end)));
    }
    let here = at.to_zoned(zone.clone());
    let today = here.date();
    let window = |day: Date| -> Result<(Zoned, Zoned), Refusal> {
        let edge = |hour: i8| {
            let (day, hour) = if hour == 24 { (day.tomorrow(), 0) } else { (Ok(day), hour) };
            day.and_then(|day| day.at(hour, 0, 0, 0).to_zoned(zone.clone())).map_err(|error| invalid(error.to_string()))
        };
        Ok((edge(week.start)?, edge(week.end)?))
    };
    let works = |day: Date| week.days.contains(&day.weekday().to_sunday_zero_offset());
    let mut next_change = None;
    for offset in 0..SEARCH_DAYS {
        let day = today.checked_add(offset.days()).map_err(|error| invalid(error.to_string()))?;
        if !works(day) {
            continue;
        }
        let (start, end) = window(day)?;
        if here < end {
            next_change = Some(if here >= start { end } else { start });
            break;
        }
    }
    let next_change = next_change.ok_or_else(|| invalid(format!("{WEEK} names no working day")))?;
    let midnight = today.tomorrow().and_then(|day| day.to_zoned(zone.clone())).map_err(|error| invalid(error.to_string()))?;
    let working = works(today) && window(today).is_ok_and(|(start, end)| here >= start && here < end);
    Ok(Hours {
        working,
        next_change: next_change.timestamp(),
        date: today,
        time: here.time(),
        weekday: today.weekday(),
        zone: week.zone.clone(),
        day_ends: midnight.timestamp(),
    })
}

struct NowTool;

impl Tool for NowTool {
    fn id(&self) -> ToolId {
        NOW
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": {},
            "additionalProperties": false,
            "description": "The person's local date, time and zone, whether they are working, and when that next changes. Call it before anything that depends on the day.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, _input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match now(cx).await {
                Ok(hours) => Answer::Done(
                    Done::new("working", hours.working)
                        .with("nextChange", hours.next_change.to_string())
                        .with("date", hours.date.to_string())
                        .with("time", hours.time.strftime("%H:%M").to_string())
                        .with("weekday", format!("{:?}", hours.weekday))
                        .with("zone", hours.zone.clone())
                        .with("dayEnds", hours.day_ends.to_string())
                        .with("said", hours.said()),
                ),
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input_mismatches, no_input};

    use super::toolset;

    #[test]
    fn hours_now_declares_no_input() {
        let inputs = [("hours.now", no_input())];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
