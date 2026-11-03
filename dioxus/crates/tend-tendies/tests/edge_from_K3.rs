#![allow(clippy::unwrap_used, clippy::expect_used)]
//! D24 -> A8: what Home's code Tendies card reads of a Tendy. A8 draws a row per Tendy from its
//! `TendyState` alone: an amber dot while it waits on the person, red when it is out or stopped,
//! its times read against the clock. These run D24 over the real D3 runtime and D4 registry with
//! `tend_sdk::testing`'s fake ports and a manual clock.

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use tend_registry::Registry;
use tend_repo::FakeRepo;
use tend_runtime::{Ports, RuleTable, Runtime, ToolTable};
use tend_sdk::testing::{FakeAdmit, FakeJudge, FakeLookup, FakeRoster, FakeVerbs, FakeWords, FakeWorld, fixture};
use tend_sdk::wire::{Answered, AnsweredBy, AskId, RefusalKind, ScarfId, TendyId, TendyState};
use tend_sdk::world::Clock;
use tend_sdk::{Answer, Done, Event, EventKind, Hand, MachineId, Outcome, Refusal, Rule, Scarf, Verdict, World};
use tend_state::Writer;
use tend_tendies::{Parts, Tendies};

const EVERY: Duration = Duration::from_secs(60);

fn mac() -> MachineId {
    MachineId::parse("mac").unwrap()
}

fn code(name: &str, rules: Vec<Arc<dyn Rule>>) -> Scarf {
    Scarf { code_only: true, ..fixture::scarf(name, &[], rules) }
}

fn rule(name: &str, kinds: &[EventKind], ends: fn(&Event) -> Outcome) -> Arc<dyn Rule> {
    fixture::rule(name, kinds, move |_, event| {
        let outcome = ends(&event);
        async move { outcome }.boxed()
    })
}

fn settles(_: &Event) -> Outcome {
    Outcome::Settled
}

fn fails(_: &Event) -> Outcome {
    Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: "the pool did not answer".to_owned() })
}

struct Bench {
    w: FakeWorld,
    tendies: Arc<Tendies>,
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
        let roster = FakeRoster::new(Vec::new());
        let ports = Ports {
            admit: Arc::new(FakeAdmit::default()),
            judge: Arc::new(FakeJudge::answering(Verdict::Allow { reason: "fits".to_owned(), by: Hand::Tend, words: None })),
            sessions: Arc::new(FakeLookup::new(roster.clone())),
            words: Arc::new(FakeWords::new(roster.clone())),
            repo: Arc::new(FakeRepo::default()),
            verbs: Arc::new(FakeVerbs::answering(Answer::Done(Done::new("done", true)))),
        };
        let writer = Arc::new(Writer::open(Path::new("/data/state"), &w.world).await.unwrap().0);
        let runtime = Runtime::new(w.world.clone(), ToolTable::new(Vec::new()), RuleTable::new(scarves.clone(), None).unwrap(), ports, writer.clone());
        let book = Arc::new(Registry::new(Vec::new(), scarves).unwrap());
        let parts = Parts {
            world: w.world.clone(),
            writer,
            runtime,
            book,
            roster: roster.watch(),
            machine: mac(),
            every: EVERY,
            standing: Vec::new(),
            home: tend_sdk::GardenId::from_static("home"),
        };
        let tendies = Arc::new(Tendies::new(parts));
        let running = tendies.clone();
        let runner = tokio::spawn(async move { running.run().await });
        settle().await;
        Bench { w, tendies, runner }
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

    fn answer(&self, ask: &AskId) -> Answered {
        let at = self.w.clock.wall();
        Answered { ask: ask.clone(), by: AnsweredBy::Person, at, values: vec!["yes".to_owned()], undo_until: at }
    }
}

async fn settle() {
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }
}

#[tokio::test]
async fn a_tendy_with_two_open_asks_still_waits_on_you_after_one_is_answered() {
    let bench = Bench::new(vec![code("lander", vec![rule("landed", &[EventKind::Answered], settles)])]).await;
    let t = bench.start("lander").await;
    let (first, second) = (AskId::parse("ask-1").unwrap(), AskId::parse("ask-2").unwrap());
    let first_at = bench.w.clock.wall();
    bench.tendies.asked(&t, first.clone());
    bench.w.clock.advance(EVERY / 2);
    bench.tendies.asked(&t, second.clone());

    bench.tendies.answered(&t, bench.answer(&second)).await;

    assert_eq!(bench.state(&t), TendyState::WaitingOnYou { ask: first, since: first_at }, "Home lost the amber dot while ask-1 still waits");
}

#[tokio::test]
async fn an_answer_to_an_ask_it_is_not_waiting_on_leaves_the_tendy_waiting() {
    let bench = Bench::new(vec![code("lander", vec![rule("landed", &[EventKind::Answered], settles)])]).await;
    let t = bench.start("lander").await;
    let ask = AskId::parse("ask-1").unwrap();
    let since = bench.w.clock.wall();
    bench.tendies.asked(&t, ask.clone());

    bench.tendies.answered(&t, bench.answer(&AskId::parse("ask-9").unwrap())).await;

    assert_eq!(bench.state(&t), TendyState::WaitingOnYou { ask, since });
}

#[tokio::test]
async fn a_tendy_waiting_on_you_reads_waiting_while_its_ticks_fail_and_is_still_out_once_an_unrelated_rule_settles_the_answer() {
    let bench = Bench::new(vec![code("lander", vec![rule("reclaim", &[EventKind::Tick], fails), rule("landed", &[EventKind::Answered], settles)])]).await;
    let t = bench.start("lander").await;
    let ask = AskId::parse("ask-1").unwrap();
    let since = bench.w.clock.wall();
    bench.tendies.asked(&t, ask.clone());

    bench.advance(EVERY).await;
    let failing_at = bench.w.clock.wall();
    let waiting = bench.state(&t);
    bench.tendies.answered(&t, bench.answer(&ask)).await;

    assert_eq!(waiting, TendyState::WaitingOnYou { ask, since });
    assert!(
        matches!(bench.state(&t), TendyState::Outage { cause, since, failed: 1 } if cause == "the pool did not answer" && since == failing_at),
        "{:?}",
        bench.state(&t)
    );
}

#[tokio::test]
async fn an_outage_reads_since_its_first_failure_so_home_says_how_long_it_has_been_out() {
    let bench = Bench::new(vec![code("larder", vec![rule("reclaim", &[EventKind::Tick], fails)])]).await;
    let t = bench.start("larder").await;

    bench.advance(EVERY).await;
    let first = bench.w.clock.wall();
    for _ in 0..3 {
        bench.advance(EVERY).await;
    }

    assert_eq!(bench.state(&t), TendyState::Outage { cause: "the pool did not answer".to_owned(), since: first, failed: 4 });
}

#[tokio::test]
async fn a_tendy_this_daemon_never_started_has_no_state_so_home_draws_no_row_for_it() {
    let bench = Bench::new(vec![code("larder", vec![rule("reclaim", &[EventKind::Tick], settles)])]).await;
    bench.start("larder").await;

    assert_eq!(bench.tendies.state(&TendyId::parse("t-elsewhere").unwrap()), None);
}
