//! Upkeep's code Tendy in a fake garden over fixture reports, landed fixes and a build.

use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::wire::Done;
use tend_sdk::world::Bytes;
use tend_sdk::{Answer, Cx, Event, MachineId, Outcome, RefusalKind, RosterEntry, SessionId, WorkState};

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap_or_else(|error| panic!("{error:?}"))
}

struct Upkeep {
    garden: Garden,
    cx: Cx,
    machines: Arc<Mutex<Value>>,
}

impl Upkeep {
    fn new() -> Upkeep {
        let machines = Arc::new(Mutex::new(json!([])));
        let read = machines.clone();
        let reach = fixture::tool("overseer.machines", move |_, _| {
            let read = read.lock().unwrap_or_else(|error| panic!("{error}")).clone();
            async move { Answer::Done(Done::new("machines", read)) }.boxed()
        });
        let garden = Garden::new(vec![fixture::toolset(vec![reach])], vec![scarf_upkeep::scarf(), fixture::scarf("keeper", &[], Vec::new())]);
        garden.choose(id("upkeep.root"), json!("/upkeep"));
        let cx = garden.wear(&id("upkeep")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
        garden.bind(cx.caller().garden.clone(), id("keeper"), id("keeper"));
        let upkeep = Upkeep { garden, cx, machines };
        for reporter in ["session-7", "session-8"] {
            upkeep.reporter(reporter);
        }
        upkeep
    }

    /// A session that reported something, on the roster in another garden.
    fn reporter(&self, session: &str) {
        self.garden.roster().put(RosterEntry {
            id: id(session),
            callsign: format!("{session} callsign"),
            scarf: id("keeper"),
            garden: id("workers"),
            host: MachineId::parse("mac").unwrap_or_else(|error| panic!("{error}")),
            worktree: None,
            state: WorkState::Working { verb: "building".to_owned() },
            parent: None,
        });
    }

    fn write(&self, path: &str, file: &Value) {
        self.write_raw(path, &file.to_string());
    }

    fn write_raw(&self, path: &str, text: &str) {
        block_on(self.garden.world().world.files.write_atomic(Path::new(path), Bytes::from(text.to_owned()))).unwrap_or_else(|error| panic!("{error}"));
    }

    /// One tick, and how each rule's run ended.
    fn tick(&self) -> Vec<(String, Outcome)> {
        let at = self.cx.world().clock.wall();
        block_on(self.garden.emit(&self.cx, Event::Tick { at })).into_iter().map(|(rule, outcome)| (rule.as_str().to_owned(), outcome)).collect()
    }

    fn filed(&self) -> Vec<String> {
        self.garden.record().hand_offs.into_iter().map(|handed| handed.work.title).collect()
    }

    fn mails(&self) -> Vec<(SessionId, String)> {
        self.garden.record().mails.into_iter().map(|mail| (mail.to, mail.body)).collect()
    }
}

fn report(group: &str, level: &str, minutes_ago: u64) -> Value {
    let last = FakeWorld::START.checked_sub(Duration::from_secs(minutes_ago * 60)).unwrap_or_else(|error| panic!("{error}"));
    json!({ "group": group, "level": level, "summary": format!("{group} failed"), "firstSeen": last.to_string(), "lastSeen": last.to_string(), "count": 3 })
}

fn settled(outcomes: &[(String, Outcome)]) -> bool {
    outcomes.iter().all(|(_, outcome)| *outcome == Outcome::Settled)
}

fn installed_settled(outcomes: &[(String, Outcome)]) -> bool {
    outcomes.iter().any(|(rule, outcome)| rule == "upkeep.installed" && *outcome == Outcome::Settled)
}

fn failed(outcomes: &[(String, Outcome)], rule: &str) -> String {
    match outcomes.iter().find(|(id, _)| id == rule) {
        Some((_, Outcome::Failed(refusal))) => refusal.why.clone(),
        other => panic!("{rule} did not fail: {other:?}"),
    }
}

#[test]
fn a_group_still_erroring_is_filed_to_the_keeper_once() {
    let upkeep = Upkeep::new();
    upkeep.write("/upkeep/reports/a.json", &report("action|timeout|prs.fix", "error", 2));
    assert!(settled(&upkeep.tick()));
    assert!(settled(&upkeep.tick()));
    assert_eq!(upkeep.filed(), vec!["action|timeout|prs.fix failed"]);
    let handed = upkeep.garden.record().hand_offs;
    assert_eq!((&handed[0].garden, handed[0].to.as_str()), (&upkeep.cx.caller().garden, "keeper"), "the keeper of Upkeep's own garden");
    assert!(handed[0].work.brief.text.contains("3 times"), "{}", handed[0].work.brief.text);
}

#[test]
fn only_live_errors_are_filed_not_refusals_warnings_or_errors_gone_quiet() {
    let upkeep = Upkeep::new();
    upkeep.write("/upkeep/reports/refused.json", &report("action|refused|pool.reclaim", "refusal", 1));
    upkeep.write("/upkeep/reports/cut.json", &report("shutdown|cut-off|pass", "warning", 1));
    upkeep.write("/upkeep/reports/quiet.json", &report("action|timeout|old", "error", 16));
    upkeep.write("/upkeep/reports/live.json", &report("action|timeout|new", "error", 15));
    upkeep.tick();
    assert_eq!(upkeep.filed(), vec!["action|timeout|new failed"]);
}

#[test]
fn a_report_that_cannot_be_read_is_named_the_rest_are_filed_and_the_next_tick_files_it() {
    let upkeep = Upkeep::new();
    upkeep.write("/upkeep/reports/a.json", &report("a", "error", 1));
    upkeep.write_raw("/upkeep/reports/b.json", "{ half");
    let why = failed(&upkeep.tick(), "upkeep.watch");
    assert!(why.contains("b.json"), "{why}");
    assert_eq!(upkeep.filed(), vec!["a failed"]);
    upkeep.write("/upkeep/reports/b.json", &report("b", "error", 1));
    assert!(settled(&upkeep.tick()));
    assert_eq!(upkeep.filed(), vec!["a failed", "b failed"]);
}

fn fixes(reporters: &[&str]) -> Value {
    json!([{ "report": "report-12", "commit": "c51f4eb", "reporters": reporters }])
}

#[test]
fn a_landed_fix_is_known_installed_once_the_running_build_holds_its_commit() {
    let upkeep = Upkeep::new();
    upkeep.write("/upkeep/fixes.json", &fixes(&["session-7", "session-8"]));
    upkeep.write("/upkeep/build.json", &json!({ "commits": ["a1b2c3d"] }));
    assert!(installed_settled(&upkeep.tick()));
    assert!(upkeep.mails().is_empty());
    upkeep.write("/upkeep/build.json", &json!({ "commits": ["a1b2c3d", "c51f4eb"] }));
    upkeep.tick();
    upkeep.tick();
    let said = "The fix for your report report-12 is installed: the running build holds c51f4eb.".to_owned();
    assert_eq!(upkeep.mails(), vec![(id("session-7"), said.clone()), (id("session-8"), said)]);
}

#[test]
fn a_reporter_whose_session_has_gone_is_skipped_and_the_others_are_told_once() {
    let upkeep = Upkeep::new();
    upkeep.write("/upkeep/fixes.json", &fixes(&["session-6", "session-7"]));
    upkeep.write("/upkeep/build.json", &json!({ "commits": ["c51f4eb"] }));
    assert!(installed_settled(&upkeep.tick()));
    upkeep.reporter("session-6");
    assert!(installed_settled(&upkeep.tick()));
    let said = "The fix for your report report-12 is installed: the running build holds c51f4eb.".to_owned();
    assert_eq!(upkeep.mails(), vec![(id("session-7"), said)]);
}

#[test]
fn a_build_that_cannot_be_read_is_named_and_the_next_check_tries_again() {
    let upkeep = Upkeep::new();
    upkeep.write("/upkeep/fixes.json", &fixes(&["session-7"]));
    let why = failed(&upkeep.tick(), "upkeep.installed");
    assert!(why.contains("build.json") && why.ends_with("Upkeep tries again at the next check."), "{why}");
    upkeep.write("/upkeep/build.json", &json!({ "commits": ["c51f4eb"] }));
    assert!(installed_settled(&upkeep.tick()));
    assert_eq!(upkeep.mails().len(), 1);
}

// traces: S19 not "a health run past the grace"
#[test]
fn each_tick_is_one_run_that_ends_and_what_it_cannot_reach_waits_for_the_next_tick() {
    let upkeep = Upkeep::new();
    let why = failed(&upkeep.tick(), "upkeep.watch");
    assert!(why.contains("/upkeep/reports"), "{why}");
    upkeep.write("/upkeep/reports/a.json", &report("a", "error", 0));
    upkeep.garden.world().clock.advance(Duration::from_secs(60));
    assert!(settled(&upkeep.tick()));
    assert_eq!(upkeep.filed(), vec!["a failed"]);
}

#[test]
fn without_its_folder_set_upkeep_reads_nothing_and_says_which_setting() {
    let upkeep = Upkeep::new();
    upkeep.garden.choose(id("upkeep.root"), Value::Null);
    let outcomes = upkeep.tick();
    for (_, outcome) in outcomes.iter().filter(|(rule, _)| rule != "upkeep.outages") {
        let Outcome::Failed(refusal) = outcome else { panic!("{outcome:?}") };
        assert_eq!(refusal.kind, RefusalKind::Invalid);
        assert!(refusal.why.contains("upkeep.root"), "{}", refusal.why);
    }
}

fn outage(tendy: &str, since: &str) -> Value {
    json!({ "id": tendy, "name": "pantry", "scarf": "pantry", "garden": "home", "state": { "state": "outage", "cause": "the pool is full", "since": since, "failed": 3 } })
}

// traces: S19 keep "`upkeep.outages` reads every machine"
#[test]
fn each_new_outage_on_any_machine_reaches_the_gardens_keeper_once_and_a_silent_machine_waits() {
    let upkeep = Upkeep::new();
    let healthy = json!({ "id": "t-3", "name": "gate", "scarf": "gate", "garden": "home", "state": { "state": "working", "word": "working" } });
    *upkeep.machines.lock().unwrap() = json!([
        { "read": { "machine": "devbox", "tendies": [outage("t-1", "2026-11-02T06:00:00Z"), healthy], "groups": [] } },
        { "unread": { "machine": "laptop", "why": "it is asleep" } },
    ]);

    upkeep.write("/upkeep/reports/quiet.json", &report("gone quiet", "warning", 1));

    assert!(settled(&upkeep.tick()), "a silent machine failed the tick");
    assert!(settled(&upkeep.tick()));
    assert_eq!(upkeep.filed(), ["pantry Tendy t-1 is failing"]);
    let handed = upkeep.garden.record().hand_offs;
    assert_eq!((handed[0].garden.clone(), handed[0].to.as_str()), (upkeep.cx.caller().garden.clone(), "keeper"));
    assert!(handed[0].work.brief.text.as_str().contains("on devbox"), "{:?}", handed[0].work.brief);

    *upkeep.machines.lock().unwrap() = json!([{ "read": { "machine": "devbox", "tendies": [outage("t-1", "2026-11-02T08:00:00Z")], "groups": [] } }]);
    upkeep.tick();
    assert_eq!(upkeep.filed().len(), 2, "a new outage of the same Tendy was not handed on");
}

#[test]
fn upkeep_and_its_keeper_reach_every_machine_through_the_tool_their_scarves_pick() {
    for scarf in scarf_upkeep::scarves() {
        assert!(scarf.tools.iter().any(|tool| tool.as_str() == "overseer.machines"), "{} does not pick it", scarf.id);
    }
}
