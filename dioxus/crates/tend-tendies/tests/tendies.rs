#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
//! D24 over the real D3 runtime and D4 registry, fixture scarves, `tend_sdk::testing`'s fake ports
//! and roster, and a manual clock.

use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use serde_json::json;
use tend_registry::Registry;
use tend_repo::FakeRepo;
use tend_runtime::{Ports, RuleTable, Runtime, ToolTable};
use tend_sdk::testing::{FakeAdmit, FakeJudge, FakeLookup, FakeRoster, FakeVerbs, FakeWords, FakeWorld, fixture};
use tend_sdk::wire::{ActionId, Answered, AnsweredBy, AskId, CodeTendy, GardenId, RefusalKind, ScarfId, TendyId, TendyState};
use tend_sdk::world::Clock;
use tend_sdk::{
    Answer, Condition, Done, Event, EventKind, Hand, MachineId, Outcome, Refusal, RosterEntry, Rule, Scarf, SessionId, Verdict, Waits, WorkState, World,
};
use tend_state::Writer;
use tend_tendies::{Cursor, LogKind, Parts, Tendies};

const EVERY: Duration = Duration::from_secs(60);

fn mac() -> MachineId {
    MachineId::parse("mac").unwrap()
}

/// A code-only scarf running `rules`.
fn code(name: &str, rules: Vec<Arc<dyn Rule>>) -> Scarf {
    Scarf { code_only: true, ..fixture::scarf(name, &[], rules) }
}

/// Every event a rule saw, with the hand it ran as.
#[derive(Clone, Default)]
struct Heard(Arc<Mutex<Vec<(Hand, Event)>>>);

impl Heard {
    /// A rule waking on `kinds` that notes what it heard and then ends as `ends` says.
    fn rule(&self, name: &str, kinds: &[EventKind], ends: fn(&Event) -> Outcome) -> Arc<dyn Rule> {
        let heard = self.clone();
        fixture::rule(name, kinds, move |cx, event| {
            heard.0.lock().unwrap().push((cx.caller().who.clone(), event.clone()));
            let outcome = ends(&event);
            async move { outcome }.boxed()
        })
    }

    fn kinds(&self) -> Vec<EventKind> {
        self.0.lock().unwrap().iter().map(|(_, event)| event.kind()).collect()
    }

    fn all(&self) -> Vec<(Hand, Event)> {
        self.0.lock().unwrap().clone()
    }
}

fn settles(_: &Event) -> Outcome {
    Outcome::Settled
}

struct Bench {
    w: FakeWorld,
    writer: Arc<Writer>,
    roster: FakeRoster,
    tendies: Arc<Tendies>,
    verbs: Arc<FakeVerbs>,
    runner: tokio::task::JoinHandle<()>,
}

impl Drop for Bench {
    fn drop(&mut self) {
        self.runner.abort();
    }
}

impl Bench {
    async fn new(scarves: Vec<Scarf>) -> Bench {
        let w = World::fake();
        let writer = Arc::new(Writer::open(Path::new("/data/state"), &w.world).await.unwrap().0);
        Bench::on(w, writer, scarves, Vec::new()).await
    }

    /// The daemon after a handover: its own world, the same state writer.
    async fn next(&self, scarves: Vec<Scarf>) -> Bench {
        Bench::on(World::fake(), self.writer.clone(), scarves, Vec::new()).await
    }

    async fn on(w: FakeWorld, writer: Arc<Writer>, scarves: Vec<Scarf>, standing: Vec<ScarfId>) -> Bench {
        let roster = FakeRoster::new(Vec::new());
        let verbs = Arc::new(FakeVerbs::answering(Answer::Done(Done::new("done", true))));
        let ports = Ports {
            admit: Arc::new(FakeAdmit::default()),
            judge: Arc::new(FakeJudge::answering(Verdict::Allow { reason: "fits".to_owned(), by: Hand::Tend, words: None })),
            sessions: Arc::new(FakeLookup::new(roster.clone())),
            words: Arc::new(FakeWords::new(roster.clone())),
            repo: Arc::new(FakeRepo::default()),
            verbs: verbs.clone(),
        };
        let runtime = Runtime::new(w.world.clone(), ToolTable::new(Vec::new()), RuleTable::new(scarves.clone(), None).unwrap(), ports, writer.clone());
        runtime.automate(tokio::sync::watch::channel(true).1);
        let book = Arc::new(Registry::new(Vec::new(), scarves).unwrap());
        let home = tend_sdk::GardenId::from_static("home");
        let parts =
            Parts { world: w.world.clone(), writer: writer.clone(), runtime, book, roster: roster.watch(), machine: mac(), every: EVERY, standing, home };
        let tendies = Arc::new(Tendies::new(parts));
        let running = tendies.clone();
        let runner = tokio::spawn(async move { running.run().await });
        settle().await;
        Bench { w, writer, roster, tendies, verbs, runner }
    }

    async fn start(&self, scarf: &str) -> TendyId {
        self.tendies.start(&ScarfId::parse(scarf).unwrap(), &tend_sdk::GardenId::from_static("home"), &mac()).await.unwrap()
    }

    async fn advance(&self, by: Duration) {
        self.w.clock.advance(by);
        settle().await;
    }

    fn state(&self, t: &TendyId) -> TendyState {
        self.tendies.state(t).unwrap()
    }
}

async fn settle() {
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }
}

fn session(name: &str, state: WorkState) -> RosterEntry {
    RosterEntry {
        id: SessionId::parse(name).unwrap(),
        callsign: format!("{name}-sign"),
        scarf: ScarfId::parse("coder").unwrap(),
        garden: GardenId::parse("home").unwrap(),
        host: mac(),
        worktree: None,
        state,
        parent: None,
    }
}

#[tokio::test]
async fn a_code_tendy_runs_its_scarfs_rules_as_its_own_hand_from_started_on() {
    let heard = Heard::default();
    let bench = Bench::new(vec![code("larder", vec![heard.rule("reclaim", &[EventKind::Started], settles)])]).await;

    let t = bench.start("larder").await;

    assert_eq!(heard.all(), vec![(Hand::Tendy(t.clone()), Event::Started)]);
    assert_eq!(bench.state(&t), TendyState::Working { word: "working".to_owned() });
}

#[tokio::test]
async fn a_tendy_starts_only_for_a_code_only_scarf_this_registry_holds_on_this_machine() {
    let bench = Bench::new(vec![fixture::scarf("coder", &[], Vec::new()), code("larder", Vec::new())]).await;

    let agent = bench.tendies.start(&ScarfId::parse("coder").unwrap(), &tend_sdk::GardenId::from_static("home"), &mac()).await;
    let unknown = bench.tendies.start(&ScarfId::parse("pantri").unwrap(), &tend_sdk::GardenId::from_static("home"), &mac()).await;
    let elsewhere =
        bench.tendies.start(&ScarfId::parse("larder").unwrap(), &tend_sdk::GardenId::from_static("home"), &MachineId::parse("devbox").unwrap()).await;

    assert!(matches!(&agent, Err(Refusal { kind: RefusalKind::Invalid, why }) if why.contains("coder")), "{agent:?}");
    assert!(
        matches!(&unknown, Err(Refusal { kind: RefusalKind::Unknown { closest }, why }) if why.contains("pantri") && *closest == ["larder"]),
        "{unknown:?}"
    );
    assert!(matches!(&elsewhere, Err(Refusal { kind: RefusalKind::Invalid, why }) if why.contains("devbox")), "{elsewhere:?}");
}

#[tokio::test]
async fn a_tendy_ticks_once_per_cadence_with_the_wall_time_and_never_before() {
    let heard = Heard::default();
    let bench = Bench::new(vec![code("tunnels", vec![heard.rule("close", &[EventKind::Tick], settles)])]).await;
    let t = bench.start("tunnels").await;

    bench.advance(EVERY - Duration::from_secs(1)).await;
    let early = heard.kinds();
    bench.advance(Duration::from_secs(1)).await;
    let first = bench.w.clock.wall();
    bench.advance(EVERY).await;

    assert_eq!(early, Vec::new());
    let ticks: Vec<(Hand, Event)> = heard.all();
    let at = |n: usize| match &ticks[n].1 {
        Event::Tick { at } => *at,
        other => panic!("{other:?}"),
    };
    assert_eq!(ticks.len(), 2, "{ticks:?}");
    assert_eq!((ticks[0].0.clone(), at(0)), (Hand::Tendy(t), first));
    assert_eq!(at(1), bench.w.clock.wall());
}

// traces: D24 keep "the Safety gate) start in Home at boot"
#[tokio::test]
async fn a_standing_tendy_starts_at_boot_once_and_one_the_person_stopped_stays_stopped() {
    let w = World::fake();
    let writer = Arc::new(Writer::open(Path::new("/data/state"), &w.world).await.unwrap().0);
    let heard = Heard::default();
    let scarves = vec![code("larder", vec![heard.rule("started", &[EventKind::Started], settles)]), code("tunnels", Vec::new())];
    let standing = vec![ScarfId::parse("larder").unwrap(), ScarfId::parse("tunnels").unwrap()];

    let first = Bench::on(w, writer.clone(), scarves.clone(), standing.clone()).await;
    first.tendies.revive().await;
    let listed = first.tendies.list();
    let larder = listed.iter().find(|tendy| tendy.scarf.as_str() == "larder").unwrap().id.clone();
    let tunnels = listed.iter().find(|tendy| tendy.scarf.as_str() == "tunnels").unwrap().id.clone();
    first.tendies.stop(&tunnels).await;

    let second = Bench::on(World::fake(), writer, scarves, standing).await;
    second.tendies.revive().await;
    let again = second.tendies.list();

    assert_eq!(listed.len(), 2, "{listed:?}");
    assert_eq!(heard.kinds(), [EventKind::Started, EventKind::Started], "the standing Tendy did not hear its start, once per daemon");
    assert_eq!(again.len(), 2, "a second boot started more: {again:?}");
    assert!(again.iter().any(|tendy| tendy.id == larder && !matches!(tendy.state, TendyState::Stopped { .. })), "{again:?}");
    assert!(again.iter().any(|tendy| tendy.id == tunnels && matches!(tendy.state, TendyState::Stopped { .. })), "the person's stop did not stand: {again:?}");
}

/// A rule that hears each event and then waits, as a read of a wedged link does, until `freed`.
fn wedges(heard: &Heard, freed: &Arc<tokio::sync::Notify>) -> Arc<dyn Rule> {
    let (heard, freed) = (heard.clone(), freed.clone());
    fixture::rule("read", &[EventKind::Tick, EventKind::SessionChanged], move |cx, event| {
        heard.0.lock().unwrap().push((cx.caller().who.clone(), event));
        let freed = freed.clone();
        async move {
            freed.notified().await;
            Outcome::Settled
        }
        .boxed()
    })
}

// traces: D24 keep "A run that waits holds up its own Tendy alone"
#[tokio::test]
async fn a_tendy_waiting_on_a_wedged_read_holds_up_no_other_tendy_and_keeps_every_change_in_order_for_itself() {
    let (wedged, well, freed) = (Heard::default(), Heard::default(), Arc::new(tokio::sync::Notify::new()));
    let scarves =
        vec![code("upkeep", vec![wedges(&wedged, &freed)]), code("tunnels", vec![well.rule("close", &[EventKind::Tick, EventKind::SessionChanged], settles)])];
    let bench = Bench::new(scarves).await;
    bench.start("upkeep").await;
    bench.start("tunnels").await;

    bench.advance(EVERY).await;
    bench.advance(EVERY).await;
    bench.advance(EVERY).await;
    bench.roster.put(session("s-new", WorkState::Idle));
    settle().await;

    use EventKind::{SessionChanged, Tick};
    assert_eq!(well.kinds(), [Tick, Tick, Tick, SessionChanged], "the well Tendy waited for the wedged one");
    assert_eq!(wedged.kinds(), [Tick], "a run that had not ended heard another event");

    freed.notify_one();
    settle().await;

    assert_eq!(wedged.kinds(), [Tick, SessionChanged], "the wedged Tendy missed a change, or heard a tick it was busy for");
}

#[tokio::test]
async fn a_session_changing_on_the_roster_wakes_the_tendy_and_one_that_left_is_done() {
    let heard = Heard::default();
    let bench = Bench::new(vec![code("larder", vec![heard.rule("release", &[EventKind::SessionChanged], settles)])]).await;
    bench.roster.put(session("s-before", WorkState::Idle));
    settle().await;
    bench.start("larder").await;

    bench.roster.put(session("s-new", WorkState::Working { verb: "working".to_owned() }));
    settle().await;
    bench.roster.remove(&SessionId::parse("s-before").unwrap());
    settle().await;

    let changed: Vec<Event> = heard.all().into_iter().map(|(_, event)| event).collect();
    assert_eq!(
        changed,
        vec![
            Event::SessionChanged { session: SessionId::parse("s-new").unwrap(), state: WorkState::Working { verb: "working".to_owned() } },
            Event::SessionChanged { session: SessionId::parse("s-before").unwrap(), state: WorkState::Done { handed_to: None } },
        ]
    );
}

#[tokio::test]
async fn a_failed_run_is_a_warning_row_and_an_outage_counting_failures_never_a_restart() {
    let heard = Heard::default();
    let fails = |_: &Event| Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: "the pool did not answer".to_owned() });
    let bench = Bench::new(vec![code("larder", vec![heard.rule("reclaim", &[EventKind::Started, EventKind::Tick], fails)])]).await;
    let t = bench.start("larder").await;
    let since = bench.w.clock.wall();

    bench.advance(EVERY).await;

    assert_eq!(heard.kinds(), vec![EventKind::Started, EventKind::Tick], "a failure restarted the Tendy");
    assert_eq!(bench.state(&t), TendyState::Outage { cause: "the pool did not answer".to_owned(), since, failed: 2 });
    let rows = bench.tendies.log(&t, Cursor(0));
    let warnings: Vec<&str> = rows.iter().filter(|row| row.kind == LogKind::Warning).map(|row| row.words.as_str()).collect();
    assert_eq!(warnings.len(), 2, "{rows:?}");
    assert!(warnings.iter().all(|words| words.contains("reclaim") && words.contains("the pool did not answer")), "{warnings:?}");
}

// traces: D24 keep "A Tendy's outage shows in its listing and core hands it on to nobody"
#[tokio::test]
async fn a_tendy_in_an_outage_shows_it_in_the_listing_and_core_hands_nothing_on() {
    let fails = |_: &Event| Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: "the pool did not answer".to_owned() });
    let bench = Bench::new(vec![code("larder", vec![Heard::default().rule("reclaim", &[EventKind::Started, EventKind::Tick], fails)])]).await;
    bench.start("larder").await;

    bench.advance(EVERY).await;
    bench.advance(EVERY).await;

    let listed = bench.tendies.list();
    assert!(matches!(&listed[0].state, TendyState::Outage { cause, .. } if cause == "the pool did not answer"), "{listed:?}");
    assert!(!bench.verbs.asked().iter().any(|(_, verb)| matches!(verb, tend_sdk::Verb::HandOff { .. })), "core handed an outage on");
}

#[tokio::test]
async fn a_run_that_settles_after_an_outage_brings_the_tendy_back_to_working() {
    let fails_on_start = |event: &Event| match event {
        Event::Started => Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: "offline".to_owned() }),
        _ => Outcome::Parked(Condition { waits_for: "the pool".to_owned(), on: Waits::Authored }),
    };
    let bench = Bench::new(vec![code("larder", vec![Heard::default().rule("reclaim", &[EventKind::Started, EventKind::Tick], fails_on_start)])]).await;
    let t = bench.start("larder").await;

    bench.advance(EVERY).await;

    assert_eq!(bench.state(&t), TendyState::Working { word: "working".to_owned() });
}

/// A rule that keeps a count of its starts in its scarf's store, and panics on every tick.
fn crashes_on_tick() -> Arc<dyn Rule> {
    fixture::rule("ledger", &[EventKind::Started, EventKind::Tick], |cx, event| {
        async move {
            match event {
                Event::Started => {
                    cx.store().update("starts", &mut |starts| *starts = Some(json!(starts.as_ref().and_then(|n| n.as_u64()).unwrap_or(0) + 1))).unwrap();
                    Outcome::Settled
                }
                _ => panic!("the ledger is gone"),
            }
        }
        .boxed()
    })
}

// traces: D24 not "Restart forever with backoff"
#[tokio::test]
async fn a_crash_gets_one_restart_keeping_its_id_and_store_and_a_second_stops_it_for_good() {
    let heard = Heard::default();
    let bench = Bench::new(vec![code("ledger", vec![crashes_on_tick(), heard.rule("count", &[EventKind::Started, EventKind::Tick], settles)])]).await;
    let t = bench.start("ledger").await;

    bench.advance(EVERY).await;
    let after_one = (bench.state(&t), heard.all());
    bench.advance(EVERY).await;
    let stopped_at = bench.w.clock.wall();
    bench.advance(10 * EVERY).await;

    let started_as = |all: &[(Hand, Event)]| all.iter().filter(|(_, event)| *event == Event::Started).map(|(who, _)| who.clone()).collect::<Vec<_>>();
    assert_eq!(after_one.0, TendyState::Working { word: "working".to_owned() });
    assert_eq!(started_as(&after_one.1), vec![Hand::Tendy(t.clone()), Hand::Tendy(t.clone())], "the restart was not the same Tendy");
    assert_eq!(bench.state(&t), TendyState::Stopped { since: stopped_at });
    assert_eq!(started_as(&heard.all()).len(), 2, "a stopped Tendy was started again");
    assert_eq!(heard.kinds().iter().filter(|kind| **kind == EventKind::Tick).count(), 2, "a stopped Tendy kept ticking");
    let rows = bench.tendies.log(&t, Cursor(0));
    let faults: Vec<&str> = rows.iter().filter(|row| row.kind == LogKind::Fault).map(|row| row.words.as_str()).collect();
    assert_eq!(faults.len(), 2, "{rows:?}");
    assert!(faults.iter().all(|words| words.contains("the ledger is gone")), "{faults:?}");
    let pressed = bench.tendies.press(&t, &ActionId::parse("reclaim").unwrap(), serde_json::Value::Null).await;
    assert!(matches!(&pressed, Answer::Refused(refusal) if refusal.kind == RefusalKind::Gone), "{pressed:?}");
}

#[tokio::test]
async fn a_rule_that_hands_on_a_tools_panic_refusal_fails_and_is_never_restarted() {
    let heard = Heard::default();
    let hands_on = |_: &Event| Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: "tool `pool` panicked: the pool is gone".to_owned() });
    let bench = Bench::new(vec![code("larder", vec![heard.rule("reclaim", &[EventKind::Started, EventKind::Tick], hands_on)])]).await;
    let t = bench.start("larder").await;

    bench.advance(EVERY).await;
    bench.advance(EVERY).await;

    assert_eq!(heard.kinds(), vec![EventKind::Started, EventKind::Tick, EventKind::Tick], "a failure was counted as a crash");
    assert!(matches!(bench.state(&t), TendyState::Outage { failed: 3, .. }), "{:?}", bench.state(&t));
    assert!(bench.tendies.log(&t, Cursor(0)).iter().all(|row| row.kind != LogKind::Fault));
}

#[tokio::test]
async fn a_press_whose_rule_crashes_is_refused_naming_the_crash_and_spends_the_one_restart() {
    let heard = Heard::default();
    let crashes = fixture::rule("release", &[EventKind::Pressed], |_, _| async { panic!("the pool is gone") }.boxed());
    let bench = Bench::new(vec![code("larder", vec![crashes, heard.rule("count", &[EventKind::Started], settles)])]).await;
    let t = bench.start("larder").await;

    let pressed = bench.tendies.press(&t, &ActionId::parse("release-all").unwrap(), serde_json::Value::Null).await;

    assert!(matches!(&pressed, Answer::Refused(refusal) if refusal.why.contains("the pool is gone")), "{pressed:?}");
    assert_eq!(heard.kinds(), vec![EventKind::Started, EventKind::Started], "the crash did not restart the Tendy");
}

#[tokio::test]
async fn the_restarted_tendy_reads_the_store_its_first_run_wrote() {
    let starts = Arc::new(Mutex::new(Vec::new()));
    let seen = starts.clone();
    let reads = fixture::rule("reads", &[EventKind::Started], move |cx, _| {
        seen.lock().unwrap().push(cx.store().get("starts"));
        async { Outcome::Settled }.boxed()
    });
    let bench = Bench::new(vec![code("ledger", vec![crashes_on_tick(), reads])]).await;
    bench.start("ledger").await;

    bench.advance(EVERY).await;

    let seen = starts.lock().unwrap().clone();
    assert_eq!(seen.len(), 2);
    assert!(seen[1].is_some(), "the restart began on an empty store: {seen:?}");
}

#[tokio::test]
async fn an_ask_the_tendy_raised_waits_on_you_until_the_persons_answer_wakes_its_rules() {
    let heard = Heard::default();
    let bench = Bench::new(vec![code("lander", vec![heard.rule("landed", &[EventKind::Answered], settles)])]).await;
    let t = bench.start("lander").await;
    let ask = AskId::parse("ask-1").unwrap();
    let since = bench.w.clock.wall();

    bench.tendies.asked(&t, ask.clone());
    let waiting = bench.state(&t);
    bench.w.clock.advance(EVERY / 2);
    let answered =
        Answered { ask: ask.clone(), by: AnsweredBy::Person, at: bench.w.clock.wall(), values: vec!["land it".to_owned()], undo_until: bench.w.clock.wall() };
    bench.tendies.answered(&t, answered.clone()).await;

    assert_eq!(waiting, TendyState::WaitingOnYou { ask, since });
    assert_eq!(heard.all(), vec![(Hand::Tendy(t.clone()), Event::Answered(answered))]);
    assert_eq!(bench.state(&t), TendyState::Working { word: "working".to_owned() });
}

#[tokio::test]
async fn an_ask_the_tendy_withdrew_no_longer_holds_it_waiting_and_wakes_no_rule() {
    let heard = Heard::default();
    let bench = Bench::new(vec![code("lander", vec![heard.rule("landed", &[EventKind::Answered], settles)])]).await;
    let t = bench.start("lander").await;
    let ask = AskId::parse("ask-1").unwrap();
    bench.tendies.asked(&t, ask.clone());

    bench.tendies.withdrawn(&t, &ask);

    assert_eq!(bench.state(&t), TendyState::Working { word: "working".to_owned() });
    assert_eq!(heard.all(), Vec::new());
}

#[tokio::test]
async fn the_listing_holds_every_tendy_this_daemon_started_named_for_its_scarf_with_its_state() {
    let bench = Bench::new(vec![code("lander", Vec::new()), code("larder", Vec::new())]).await;
    let lander = bench.start("lander").await;
    let larder = bench.start("larder").await;
    let ask = AskId::parse("ask-1").unwrap();
    let since = bench.w.clock.wall();
    bench.tendies.asked(&larder, ask.clone());

    let mut listed = bench.tendies.list();
    listed.sort_by(|a, b| a.name.cmp(&b.name));

    let tendy = |id: TendyId, scarf: &str, state| CodeTendy {
        id,
        name: scarf.to_owned(),
        scarf: ScarfId::parse(scarf).unwrap(),
        garden: GardenId::parse("home").unwrap(),
        state,
    };
    assert_eq!(
        listed,
        vec![tendy(lander, "lander", TendyState::Working { word: "working".to_owned() }), tendy(larder, "larder", TendyState::WaitingOnYou { ask, since })]
    );
}

#[tokio::test]
async fn a_press_wakes_the_tendys_rules_as_the_persons_and_answers_how_they_ended() {
    let heard = Heard::default();
    let parks = |_: &Event| Outcome::Parked(Condition { waits_for: "the pool".to_owned(), on: Waits::Authored });
    let bench = Bench::new(vec![
        code("larder", vec![heard.rule("release", &[EventKind::Pressed], settles)]),
        code("tunnels", vec![Heard::default().rule("close", &[EventKind::Pressed], parks)]),
        code("quiet", Vec::new()),
    ])
    .await;
    let (larder, tunnels, quiet) = (bench.start("larder").await, bench.start("tunnels").await, bench.start("quiet").await);
    let release = ActionId::parse("release-all").unwrap();

    let pressed = bench.tendies.press(&larder, &release, serde_json::Value::Null).await;
    let parked = bench.tendies.press(&tunnels, &release, serde_json::Value::Null).await;
    let unanswered = bench.tendies.press(&quiet, &release, serde_json::Value::Null).await;
    let unknown = bench.tendies.press(&TendyId::parse(format!("{larder}x")).unwrap(), &release, serde_json::Value::Null).await;

    assert!(matches!(pressed, Answer::Done(_)), "{pressed:?}");
    assert_eq!(heard.all(), vec![(Hand::Tendy(larder.clone()), Event::Pressed { action: release, input: serde_json::Value::Null, by: Hand::Person })]);
    assert_eq!(parked, Answer::Queued(Condition { waits_for: "the pool".to_owned(), on: Waits::Authored }));
    assert!(matches!(&unanswered, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid), "{unanswered:?}");
    assert!(
        matches!(&unknown, Answer::Refused(Refusal { kind: RefusalKind::Unknown { closest }, .. }) if closest.contains(&larder.to_string())),
        "{unknown:?}"
    );
}

#[tokio::test]
async fn the_log_reads_on_from_a_cursor() {
    let fails = |_: &Event| Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: "offline".to_owned() });
    let bench = Bench::new(vec![code("larder", vec![Heard::default().rule("reclaim", &[EventKind::Started, EventKind::Tick], fails)])]).await;
    let t = bench.start("larder").await;
    let before = bench.tendies.log(&t, Cursor(0));

    bench.advance(EVERY).await;

    let after = bench.tendies.log(&t, Cursor(before.len()));
    assert_eq!(after.len(), 1, "{after:?}");
    assert_eq!(after[0].at, bench.w.clock.wall());
    assert_eq!(bench.tendies.log(&t, Cursor(0)).len(), before.len() + 1);
}

#[tokio::test]
async fn after_a_handover_the_tendies_that_ran_run_again_as_themselves_and_the_ones_the_person_stopped_stay_stopped() {
    let heard = Heard::default();
    let scarves = || {
        vec![
            code("larder", vec![heard.rule("reclaim", &[EventKind::Started], settles)]),
            code("gate", vec![heard.rule("hold", &[EventKind::Started], settles)]),
            code("retired", vec![heard.rule("old", &[EventKind::Started], settles)]),
        ]
    };
    let before = Bench::new(scarves()).await;
    let (larder, gate, retired) = (before.start("larder").await, before.start("gate").await, before.start("retired").await);
    let stopped = before.tendies.stop(&gate).await;
    let at = before.w.clock.wall();
    assert!(matches!(stopped, Answer::Done(_)), "{stopped:?}");
    let again = before.tendies.stop(&gate).await;
    assert!(matches!(&again, Answer::Refused(Refusal { kind: RefusalKind::Gone, .. })), "{again:?}");
    let heard_before = heard.all().len();

    let after = before.next(scarves().into_iter().filter(|scarf| scarf.id.as_str() != "retired").collect()).await;
    let again = after.tendies.revive().await;
    settle().await;

    assert_eq!(again, 1, "only larder runs again");
    assert_eq!(heard.all()[heard_before..], [(Hand::Tendy(larder.clone()), Event::Started)], "as the same Tendy, from Started");
    assert_eq!(after.state(&larder), TendyState::Working { word: "working".to_owned() });
    assert!(matches!(after.state(&gate), TendyState::Stopped { since } if since == at), "the person's stop stands");
    assert_eq!(after.tendies.state(&retired), None, "a scarf no longer compiled in brings back no Tendy");
    assert_eq!(
        after.tendies.start(&ScarfId::parse("larder").unwrap(), &tend_sdk::GardenId::from_static("home"), &mac()).await,
        Ok(larder),
        "and it is the one larder runs"
    );
    assert_eq!(after.tendies.revive().await, 0, "a second revive brings back none");
}

// traces: D24 keep "A code Tendy runs in the garden the person starts it in"
#[tokio::test]
async fn a_scarf_runs_once_in_each_garden_each_tendy_acts_in_its_own_and_ending_a_garden_ends_only_its_own() {
    let scarves = || vec![code("larder", Vec::new())];
    let bench = Bench::new(scarves()).await;
    let (billing, docs) = (GardenId::parse("billing").unwrap(), GardenId::parse("docs").unwrap());
    let larder = ScarfId::parse("larder").unwrap();

    let in_billing = bench.tendies.start(&larder, &billing, &mac()).await.unwrap();
    let again = bench.tendies.start(&larder, &billing, &mac()).await.unwrap();
    let in_docs = bench.tendies.start(&larder, &docs, &mac()).await.unwrap();
    let garden_of = |id: &TendyId| bench.tendies.list().into_iter().find(|tendy| tendy.id == *id).map(|tendy| tendy.garden);

    assert_eq!(in_billing, again);
    assert_ne!(in_billing, in_docs);
    assert_eq!((garden_of(&in_billing), garden_of(&in_docs)), (Some(billing.clone()), Some(docs.clone())));

    bench.tendies.end_garden(&billing).await;

    assert_eq!((garden_of(&in_billing), garden_of(&in_docs)), (None, Some(docs)));
    let after = bench.next(scarves()).await;
    after.tendies.revive().await;
    assert_eq!(after.tendies.list().len(), 1, "an ended garden's Tendy came back: {:?}", after.tendies.list());
}

#[tokio::test]
async fn a_tendy_the_person_stopped_starts_again_as_the_same_tendy_on_its_same_board() {
    let bench = Bench::new(vec![code("larder", Vec::new())]).await;
    let first = bench.start("larder").await;
    bench.tendies.stop(&first).await;

    let again = bench.start("larder").await;

    assert_eq!(again, first, "a second Tendy stood beside the stopped one");
    assert_eq!(bench.tendies.list().len(), 1);
    assert_eq!(bench.state(&first), TendyState::Working { word: "working".to_owned() });
}
