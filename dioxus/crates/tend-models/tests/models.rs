#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use jiff::civil::time;
use tend_models::*;
use tend_programs::{At, CredentialName, Effort, ModelId, ModelRefusal, ProgramName, SessionId, WindowName};
use tend_wire::next::{Answer, Hand, LandingReason, RefusalKind, ScarfId, TimeZone, Until};
use tend_world::{BoxFuture, Clock, FakeWorld, World};

const HOUR: Duration = Duration::from_hours(1);
const MINUTE: Duration = Duration::from_mins(1);

fn program(name: &str) -> ProgramName {
    ProgramName::parse(name).unwrap()
}

fn route(on: &str, credential: Credential, model: &str) -> Route {
    Route { program: program(on), credential, model: Some(ModelId::parse(model).unwrap()), effort: None }
}

fn tag(name: &str) -> Credential {
    Credential::Tag(CredentialName::parse(name).unwrap())
}

fn claude() -> Route {
    route("claude-code", Credential::Own, "opus")
}

fn pi_base() -> Route {
    route("pi", tag("tend-base"), "anthropic/claude-sonnet")
}

fn pi_backup() -> Route {
    route("pi", tag("tend-backup"), "deepseek/v4-flash")
}

fn window(name: &str) -> WindowName {
    WindowName::parse(name).unwrap()
}

fn scarf(name: &str) -> ScarfId {
    ScarfId::parse(name).unwrap()
}

fn ladder_name(name: &str) -> LadderName {
    LadderName::parse(name).unwrap()
}

fn session(name: &str) -> SessionId {
    SessionId::parse(name).unwrap()
}

fn after(at: At, by: Duration) -> At {
    at.checked_add(by).unwrap()
}

fn spent(resets: Option<At>) -> ModelRefusal {
    ModelRefusal::Spent { window: window("five_hour"), resets, reason: None }
}

fn ladder(name: &str, rungs: Vec<Route>, serves: &[&str]) -> Ladder {
    Ladder { name: ladder_name(name), rungs, rules: LadderRules { return_on_reset: true }, on_refusal: None, serves: serves.iter().map(|s| scarf(s)).collect() }
}

fn walk(rungs: Vec<Route>) -> Walk {
    Walk { rungs, return_on_reset: true, on_refusal: None, fence: Fence::default() }
}

fn ledger(at: At, marks: Vec<Mark>) -> Ledger {
    Ledger { at, marks }
}

fn mark(on: &Route, until: Option<At>) -> Mark {
    Mark { account: Account::of(on), window: window("five_hour"), until }
}

/// A conversation a move took off the route it started on.
fn standing(on: Route) -> Standing {
    Standing { route: on, started_here: false }
}

fn has(credentials: &[Route]) -> Vec<CredentialSetup> {
    credentials.iter().map(|on| CredentialSetup { account: Account::of(on), resets: Vec::new() }).collect()
}

struct Listed(Mutex<Result<Catalog, String>>);

impl Catalogs for Listed {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        let read = self.0.lock().unwrap().clone();
        async move { read }.boxed()
    }
}

const KEPT: &str = "/state/models.json";

async fn models_on(world: &World, setup: Setup) -> Models {
    let catalogs = Arc::new(Listed(Mutex::new(Ok(Catalog::default()))));
    Models::open(world.clone(), PathBuf::from(KEPT), setup, catalogs).await.unwrap()
}

fn setup(ladders: Vec<Ladder>) -> Setup {
    Setup { credentials: has(&[claude(), pi_base(), pi_backup()]), ladders, fences: BTreeMap::new() }
}

// traces: D6 keep "On a reason, move to the first free rung other than the current, else hold until the first frees (None when only a probe or a sign-in can tell)"
#[test]
fn a_refused_conversation_moves_to_the_first_free_rung_else_holds_until_the_first_frees() {
    let now = FakeWorld::START;
    let rungs = walk(vec![claude(), pi_base(), pi_backup()]);
    let reason = RoutingEvent::Refused(spent(None));
    let moved = decide(&standing(claude()), &reason, &rungs, &ledger(now, vec![mark(&claude(), Some(after(now, HOUR)))]));
    assert_eq!(moved, Decision::Move { to: pi_base(), why: Why::Left(spent(None)) });

    let base_spent = vec![mark(&claude(), Some(after(now, 3 * HOUR))), mark(&pi_base(), Some(after(now, HOUR)))];
    assert_eq!(decide(&standing(claude()), &reason, &rungs, &ledger(now, base_spent)).clone(), Decision::Move { to: pi_backup(), why: Why::Left(spent(None)) });

    let all = vec![mark(&claude(), Some(after(now, 3 * HOUR))), mark(&pi_base(), Some(after(now, HOUR))), mark(&pi_backup(), Some(after(now, 2 * HOUR)))];
    assert_eq!(decide(&standing(claude()), &reason, &rungs, &ledger(now, all)), Decision::Hold { until: Some(after(now, HOUR)) });

    let signed_out = vec![mark(&claude(), None), mark(&pi_base(), None), mark(&pi_backup(), None)];
    assert_eq!(decide(&standing(claude()), &reason, &rungs, &ledger(now, signed_out)), Decision::Hold { until: None });
}

// traces: D6 keep "On idle or wake, move to the best free rung ranked above the current"
#[test]
fn a_conversation_that_fell_back_climbs_to_the_best_rung_that_frees_at_its_next_idle_or_wake() {
    let now = FakeWorld::START;
    let rungs = walk(vec![claude(), pi_base(), pi_backup()]);
    let freed = ledger(now, vec![mark(&claude(), Some(now))]);
    for event in [RoutingEvent::Idle, RoutingEvent::Wake] {
        assert_eq!(decide(&standing(pi_backup()), &event, &rungs, &freed), Decision::Move { to: claude(), why: Why::Freed });
    }
    let still_spent = ledger(now, vec![mark(&claude(), Some(after(now, HOUR)))]);
    assert_eq!(
        decide(&standing(pi_backup()), &RoutingEvent::Idle, &rungs, &still_spent),
        Decision::Move { to: pi_base(), why: Why::Freed },
        "not only the rung it left"
    );
    assert_eq!(decide(&standing(claude()), &RoutingEvent::Idle, &rungs, &freed), Decision::Stay);
}

// traces: D6 keep "On idle or wake, move to the best free rung ranked above the current"
#[test]
fn a_conversation_on_the_route_it_was_started_on_stays_at_its_idle_and_wake_until_its_account_is_spent() {
    let now = FakeWorld::START;
    let rungs = walk(vec![claude(), pi_base()]);
    let free = ledger(now, Vec::new());
    for started_on in [pi_base(), pi_backup()] {
        let started = Standing { route: started_on.clone(), started_here: true };
        for event in [RoutingEvent::Idle, RoutingEvent::Wake] {
            assert_eq!(decide(&started, &event, &rungs, &free), Decision::Stay, "{started_on:?} was moved up at {event:?}");
        }
    }
    let spent = ledger(now, vec![mark(&pi_base(), Some(after(now, HOUR)))]);
    let started = Standing { route: pi_base(), started_here: true };
    assert_eq!(decide(&started, &RoutingEvent::Wake, &rungs, &spent), Decision::Move { to: claude(), why: Why::Freed });
}

// traces: D6 keep "One timer for held, released and running conversations"
#[tokio::test]
async fn one_timer_wakes_at_the_next_moment_any_mark_ends() {
    let fake = World::fake();
    let models = models_on(&fake.world, setup(Vec::new())).await;
    let now = fake.clock.wall();
    assert_eq!(models.next_wake(), None);
    models.mark(&Account::of(&claude()), &spent(Some(after(now, 3 * HOUR))), now).await.unwrap();
    models.mark(&Account::of(&pi_base()), &ModelRefusal::RateLimited { resets: None }, now).await.unwrap();
    models.mark(&Account::of(&pi_backup()), &ModelRefusal::SignedOut, now).await.unwrap();
    assert_eq!(models.next_wake(), Some(after(now, 5 * MINUTE)));
    fake.clock.advance(5 * MINUTE);
    assert_eq!(models.next_wake(), Some(after(now, 3 * HOUR)));
}

// traces: D6 keep "Moves release through one queue per target credential, two at a time"
#[test]
fn moves_onto_one_credential_go_two_at_a_time_and_the_next_goes_as_one_lands() {
    let mut releases = Releases::default();
    for name in ["s-a", "s-b", "s-c"] {
        releases.queue(session(name), claude());
    }
    releases.queue(session("s-d"), pi_base());
    let first: Vec<SessionId> = releases.release().into_iter().map(|(s, _)| s).collect();
    assert_eq!(first, [session("s-a"), session("s-b"), session("s-d")]);
    assert!(releases.release().is_empty(), "two already move onto Claude Code");
    releases.landed(&session("s-a"));
    assert_eq!(releases.release(), [(session("s-c"), claude())]);
}

// traces: D6 keep "The run records home and left_from (80559029c, UPK-203)"
#[tokio::test]
async fn the_landing_record_names_what_was_asked_where_it_landed_why_and_until_when() {
    let fake = World::fake();
    let models = models_on(&fake.world, setup(Vec::new())).await;
    let now = fake.clock.wall();
    let reset = after(now, 2 * HOUR);
    models.mark(&Account::of(&claude()), &spent(Some(reset)), now).await.unwrap();
    let s = session("s-quiet-heron");
    assert_eq!(models.land(&s, &claude()).reason, LandingReason::AsAsked);
    models.moved(&s, &claude(), &pi_base(), &Why::Left(spent(Some(reset)))).await.unwrap();
    models.moved(&s, &pi_base(), &pi_backup(), &Why::Left(ModelRefusal::RateLimited { resets: None })).await.unwrap();
    let landing = models.land(&s, &pi_backup());
    assert_eq!((landing.requested.program.as_str(), landing.landed.program.as_str()), ("claude-code", "pi"), "the request is where it first left from");
    assert_eq!((landing.reason, landing.landed.model.as_str()), (LandingReason::RateLimited, "deepseek/v4-flash"));
    models.moved(&s, &pi_backup(), &claude(), &Why::Freed).await.unwrap();
    assert_eq!(models.land(&s, &claude()).reason, LandingReason::AsAsked, "back home");
}

// traces: D6 keep "`forget(s)` drops all this crate keeps for session `s` (its pin, its last retry decision, its landing record), on disk as in memory, so none of it comes back after a restart."
#[tokio::test]
async fn a_forgotten_session_leaves_no_pin_retry_or_landing_behind_after_a_restart() {
    let fake = World::fake();
    let home = setup(vec![ladder("main", vec![claude(), pi_base()], &["builder"]), ladder("spare", vec![pi_backup()], &[])]);
    let models = models_on(&fake.world, home.clone()).await;
    let (gone, kept) = (session("s-gone"), session("s-kept"));
    for s in [&gone, &kept] {
        models.pin(s, &scarf("builder"), &ladder_name("spare"), Hand::Person).await.unwrap();
        models.retry(s, &ModelRefusal::SpendLimit, 0).await.unwrap();
        models.moved(s, &claude(), &pi_base(), &Why::Left(spent(None))).await.unwrap();
    }

    models.forget(&gone).await.unwrap();

    let reopened = models_on(&fake.world, home).await;
    let left = |s: &SessionId| (reopened.pinned(s).is_some(), reopened.last_retry(s).is_some(), reopened.land(s, &pi_base()).reason);
    assert_eq!(left(&gone), (false, false, LandingReason::AsAsked), "the forgotten session came back after a restart");
    assert_eq!(left(&kept), (true, true, LandingReason::BudgetSpent), "another session's record went with it");
}

// traces: D6 keep "A mark ends at the reported reset, else the credential's declared daily reset for that window (a spend within 10 min of the last reset holds 5 min), else a probe; rate_limited holds 5 min; free_at is the latest end over a credential's marks"
#[test]
fn a_mark_ends_at_the_reported_reset_else_the_declared_daily_reset_else_a_probe() {
    let now = FakeWorld::START; // 09:00 UTC
    let account = Account::of(&pi_base());
    let daily = [Reset { window: window("daily"), at: time(8, 55, 0, 0), zone: TimeZone::UTC }];
    let reported = after(now, 90 * MINUTE);
    assert_eq!(mark_of(&account, &spent(Some(reported)), now, &daily).unwrap().until, Some(reported));
    let day = ModelRefusal::Spent { window: window("daily"), resets: None, reason: None };
    assert_eq!(mark_of(&account, &day, now, &daily).unwrap().until, Some(after(now, 5 * MINUTE)), "5 min after the 08:55 reset it may not be in effect yet");
    let later = after(now, HOUR);
    assert_eq!(mark_of(&account, &day, later, &daily).unwrap().until, Some(after(now, 24 * HOUR - 5 * MINUTE)), "tomorrow's 08:55");
    assert_eq!(mark_of(&account, &spent(None), now, &daily).unwrap().until, None, "no declared reset for the window: a probe decides");
    assert_eq!(mark_of(&account, &ModelRefusal::RateLimited { resets: None }, now, &[]).unwrap().until, Some(after(now, 5 * MINUTE)));
    assert_eq!(mark_of(&account, &ModelRefusal::Overloaded, now, &[]), None, "an overload spends nothing");

    let both = ledger(
        now,
        vec![
            Mark { account: account.clone(), window: window("a"), until: Some(after(now, HOUR)) },
            Mark { account: account.clone(), window: window("b"), until: Some(after(now, 2 * HOUR)) },
        ],
    );
    assert_eq!(both.free_at(&account), Some(after(now, 2 * HOUR)));
}

// traces: D6 test "A weekly mark survives a later five-hour mark on the same credential"
#[tokio::test]
async fn a_weekly_mark_survives_a_later_five_hour_mark_on_the_same_credential() {
    let fake = World::fake();
    let models = models_on(&fake.world, setup(Vec::new())).await;
    let now = fake.clock.wall();
    let account = Account::of(&claude());
    let weekly = after(now, 100 * HOUR);
    models.mark(&account, &ModelRefusal::Spent { window: window("seven_day"), resets: Some(weekly), reason: None }, now).await.unwrap();
    models.mark(&account, &spent(Some(after(now, 2 * HOUR))), now).await.unwrap();
    assert_eq!(models.free_at(&account), Some(weekly));
}

// traces: D6 keep "a Pi pick with no credential runs on own"
// traces: D6 keep "A spawn naming a program but no credential takes the credential of its serving ladder's first rung on that program (own if none); a spawn naming no program starts on that ladder's first rung, never the default ladder"
#[tokio::test]
async fn a_spawn_takes_its_serving_ladders_first_rung_or_its_credential_on_the_program_it_names() {
    let fake = World::fake();
    let default = ladder("default", vec![claude()], &[]);
    let main = ladder("main", vec![pi_backup(), pi_base(), claude()], &["builder"]);
    let models = models_on(&fake.world, setup(vec![default, main])).await;
    let builder = scarf("builder");
    assert_eq!(models.resolve_spawn(&builder, None, None, None).unwrap(), pi_backup(), "the serving ladder's first rung, not the default ladder");
    assert_eq!(models.resolve_spawn(&builder, Some(program("pi")), None, None).unwrap().credential, tag("tend-backup"));
    assert_eq!(models.resolve_spawn(&builder, Some(program("codex")), None, None).unwrap().credential, Credential::Own);
    assert_eq!(
        models.resolve_spawn(&scarf("scout"), Some(program("pi")), None, None).unwrap().credential,
        Credential::Own,
        "a pi pick with no ladder runs on its own sign-in"
    );
}

#[tokio::test]
async fn a_spawn_naming_a_program_and_model_a_rung_runs_on_starts_on_that_rung_whole() {
    let fake = World::fake();
    let deep = Route { effort: Some(Effort::parse("high").unwrap()), ..pi_backup() };
    let models = models_on(&fake.world, setup(vec![ladder("main", vec![pi_base(), deep.clone()], &["builder"])])).await;
    let builder = scarf("builder");
    let picked = |model: &str| models.resolve_spawn(&builder, Some(program("pi")), None, Some(ModelId::parse(model).unwrap())).unwrap();

    assert_eq!(picked("deepseek/v4-flash"), deep, "the rung that runs the pick, its credential and effort with it");
    assert_eq!(picked("openai/gpt-5"), route("pi", tag("tend-base"), "openai/gpt-5"), "no rung runs it: the program's first rung's credential");
}

// traces: D6 keep "a bare on_refusal keeps the current credential on the same program and is refused at write on another program"
#[tokio::test]
async fn a_bare_refusal_route_keeps_the_current_credential_and_is_refused_at_write_on_another_program() {
    let bare = OnRefusal { program: program("pi"), credential: None, model: Some(ModelId::parse("deepseek/v4-flash").unwrap()), effort: None };
    assert_eq!(bare.from(&pi_base()).unwrap().credential, tag("tend-base"));
    let fake = World::fake();
    let models = models_on(&fake.world, setup(Vec::new())).await;
    let crossing = Ladder { on_refusal: Some(bare), ..ladder("mixed", vec![claude(), pi_base()], &[]) };
    assert!(
        matches!(models.write_ladder(crossing), Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid && refusal.why.contains("names no credential"))
    );
}

// traces: D6 keep "a spent tag walks to the next rung and returns at its reset"
#[test]
fn a_spent_tag_walks_to_the_next_rung_and_returns_at_its_reset() {
    let now = FakeWorld::START;
    let rungs = walk(vec![pi_base(), pi_backup()]);
    let reset = after(now, HOUR);
    let marked = ledger(now, vec![mark(&pi_base(), Some(reset))]);
    assert_eq!(
        decide(&standing(pi_base()), &RoutingEvent::Refused(spent(Some(reset))), &rungs, &marked),
        Decision::Move { to: pi_backup(), why: Why::Left(spent(Some(reset))) }
    );
    let at_reset = ledger(reset, vec![mark(&pi_base(), Some(reset))]);
    assert_eq!(decide(&standing(pi_backup()), &RoutingEvent::Wake, &rungs, &at_reset), Decision::Move { to: pi_base(), why: Why::Freed });
}

// traces: D6 keep "sessions.pin {id, ladder} records pinned {ladder, by, at} on the run (D11); a pinned conversation walks only that ladder's rungs until sessions.unpin; either moves it at its next idle"
#[tokio::test]
async fn a_pinned_conversation_walks_only_its_pinned_ladder_until_unpinned() {
    let fake = World::fake();
    let main = ladder("main", vec![claude(), pi_base()], &["builder"]);
    let us_only = ladder("us-only", vec![pi_base(), pi_backup()], &[]);
    let models = models_on(&fake.world, setup(vec![main, us_only])).await;
    let (s, builder) = (session("s-bold-finch"), scarf("builder"));
    let pinned = models.pin(&s, &builder, &ladder_name("us-only"), Hand::Person).await.unwrap();
    assert!(matches!(pinned, Answer::Done(_)), "{pinned:?}");
    let record = models.pinned(&s).unwrap();
    assert_eq!((record.ladder.as_str(), record.by, record.at), ("us-only", Hand::Person, fake.clock.wall()));

    let idle = models.decide(&s, &builder, &standing(claude()), &RoutingEvent::Idle);
    assert_eq!(idle, Decision::Move { to: pi_base(), why: Why::Freed }, "a pin moves it onto its ladder at its next idle");
    models.mark(&Account::of(&pi_base()), &spent(None), fake.clock.wall()).await.unwrap();
    models.mark(&Account::of(&pi_backup()), &spent(None), fake.clock.wall()).await.unwrap();
    let refused = models.decide(&s, &builder, &standing(pi_base()), &RoutingEvent::Refused(spent(None)));
    assert_eq!(refused, Decision::Hold { until: None }, "never back to Claude Code while pinned");

    assert!(matches!(models.unpin(&s, Hand::Person).await.unwrap(), Answer::Done(_)));
    let unpinned = models.decide(&s, &builder, &standing(pi_base()), &RoutingEvent::Refused(spent(None)));
    assert_eq!(unpinned, Decision::Move { to: claude(), why: Why::Left(spent(None)) });
}

// traces: D6 keep "the ladders a pin may name are the hosting machine's, read there and carried unchanged across the link"
// traces: D6 keep "Fences (F9): decide, pins and spawn resolution take the scarf's fence from Home settings; no rung outside it is ever walked, pinned or spawned on"
#[tokio::test]
async fn no_rung_outside_a_scarfs_fence_is_walked_pinned_or_spawned_on() {
    let fake = World::fake();
    let mut home = setup(vec![ladder("main", vec![claude(), pi_base()], &["safety"]), ladder("anthropic", vec![claude()], &[])]);
    home.fences.insert(scarf("safety"), Fence { programs: Some(vec![program("pi")]), ..Fence::default() });
    let models = models_on(&fake.world, home).await;
    let safety = scarf("safety");
    assert_eq!(models.resolve_spawn(&safety, None, None, None).unwrap(), pi_base(), "the fenced-off first rung is passed over");
    assert!(matches!(models.resolve_spawn(&safety, Some(program("claude-code")), None, None), Err(refusal) if refusal.kind == RefusalKind::Denied));
    models.mark(&Account::of(&pi_base()), &spent(None), fake.world.clock.wall()).await.unwrap();
    let refused = models.decide(&session("s-a"), &safety, &standing(pi_base()), &RoutingEvent::Refused(spent(None)));
    assert_eq!(refused, Decision::Hold { until: None }, "Claude Code is never walked");
    assert_eq!(models.pinnable(&safety), Vec::<LadderName>::new(), "both ladders put Claude Code inside the fence's way");
    let pin = models.pin(&session("s-a"), &safety, &ladder_name("anthropic"), Hand::Person).await.unwrap();
    assert!(matches!(pin, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied && refusal.why.contains("safety")));
}

// traces: D6 keep "A rung whose credential this machine does not have is passed over; a start that every rung refuses is held once, naming the setting that refuses it, until the settings change"
#[tokio::test]
async fn a_start_every_rung_refuses_is_held_naming_the_setting_until_the_settings_change() {
    let fake = World::fake();
    let elsewhere = route("pi", tag("devbox-only"), "deepseek/v4-flash");
    let models = models_on(&fake.world, setup(vec![ladder("main", vec![elsewhere.clone(), pi_base()], &["builder"])])).await;
    let builder = scarf("builder");
    assert_eq!(models.resolve_spawn(&builder, None, None, None).unwrap(), pi_base(), "the devbox's tag is passed over");

    models.write_ladder(ladder("main", vec![elsewhere], &["builder"]));
    let held = models.resolve_spawn(&builder, None, None, None).unwrap_err();
    assert!(held.why.contains("main") && held.why.contains("Settings"), "{}", held.why);
    assert_eq!(models.held(&builder), Some(held.why.clone()));
    models.write_ladder(ladder("main", vec![pi_base()], &["builder"]));
    assert_eq!(models.held(&builder), None, "the settings changed");
    assert_eq!(models.resolve_spawn(&builder, None, None, None).unwrap(), pi_base());
}

// traces: D6 keep "Retries follow the failure: an overload backs off doubling, a server error starts at one minute, and a subscription limit retries just after the reset the provider reports, with injected jitter so sessions spent together do not wake together. At most four retries per turn; a credit or spend limit never retries"
#[test]
fn retries_follow_the_failure_and_stop_after_four_a_turn() {
    let now = FakeWorld::START;
    let jitter = 30 * Duration::from_secs(1);
    let overloads: Vec<Retry> = (0..4).map(|n| retry_of(&ModelRefusal::Overloaded, n, now, jitter)).collect();
    let gaps: Vec<i64> = overloads.iter().map(|retry| if let Retry::At(at) = retry { at.as_second() - now.as_second() } else { -1 }).collect();
    assert!(gaps.windows(2).all(|pair| pair[1] == 2 * pair[0]), "{gaps:?}");
    assert_eq!(retry_of(&ModelRefusal::ServerError, 0, now, jitter), Retry::At(after(now, MINUTE)));
    let reset = after(now, HOUR);
    assert_eq!(retry_of(&spent(Some(reset)), 0, now, jitter), Retry::At(after(reset, jitter)));
    assert!(matches!(retry_of(&ModelRefusal::Overloaded, RETRIES_PER_TURN, now, jitter), Retry::Never(_)));
    assert!(matches!(retry_of(&ModelRefusal::SpendLimit, 0, now, jitter), Retry::Never(_)));
}

// traces: D6 keep "The last retry decision for each session, including a retry it chose not to make and why, is kept across restarts and shown on the session's diagnostics (D7)"
// traces: D6 test "A spend-limit failure is never retried, and the session's diagnostics say why"
#[tokio::test]
async fn the_last_retry_decision_survives_a_restart_and_a_spend_limit_says_why_it_was_not_retried() {
    let fake = World::fake();
    let s = session("s-calm-otter");
    let models = models_on(&fake.world, setup(Vec::new())).await;
    let decided = models.retry(&s, &ModelRefusal::SpendLimit, 0).await.unwrap();
    assert!(matches!(&decided, Retry::Never(why) if why.contains("spend limit")));
    drop(models);

    let restarted = models_on(&fake.world, setup(Vec::new())).await;
    let kept = restarted.last_retry(&s).unwrap();
    assert_eq!((kept.decision, kept.refusal, kept.at), (decided, ModelRefusal::SpendLimit, fake.clock.wall()));
}

// traces: D6 test "Ten sessions spent on one credential with one reported reset wake spread over the jitter window, never in the same instant (seeded random)"
#[tokio::test]
async fn ten_sessions_spent_together_wake_spread_over_the_jitter_window() {
    let fake = World::fake();
    let models = models_on(&fake.world, setup(Vec::new())).await;
    let reset = after(fake.clock.wall(), HOUR);
    let mut wakes = BTreeSet::new();
    for n in 0..10 {
        let Retry::At(at) = models.retry(&session(&format!("s-{n}")), &spent(Some(reset)), 0).await.unwrap() else { panic!("a reported reset is retried") };
        assert!(at >= reset && at < after(reset, JITTER), "{at}");
        wakes.insert(at);
    }
    assert_eq!(wakes.len(), 10, "never two in the same instant");
}

// traces: D6 test "A ladder written across a scarf's fence is refused naming the scarf, ladder, rung and why; the same crossing found at boot or after a migration rung shows on the scarf's Tendy and in Settings › Models"
#[tokio::test]
async fn a_ladder_across_a_scarfs_fence_is_refused_at_write_and_listed_when_found_later() {
    let fake = World::fake();
    let mut home = setup(vec![ladder("main", vec![pi_base(), claude()], &["safety"])]);
    home.fences.insert(scarf("safety"), Fence { deny_providers: vec!["anthropic".to_owned()], ..Fence::default() });
    let models = models_on(&fake.world, home).await;
    let found = models.crossings();
    assert_eq!(found.len(), 1);
    let words = found[0].words();
    for named in ["main", "safety", "rung 1", "anthropic"] {
        assert!(words.contains(named), "{words}");
    }
    let written = models.write_ladder(ladder("fast", vec![pi_base()], &["safety"]));
    assert!(matches!(written, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied && refusal.why == words.replace("main", "fast")));
}

#[tokio::test]
async fn a_fence_written_from_homes_settings_finds_the_ladder_it_crosses_and_a_fence_taken_away_finds_none() {
    let fake = World::fake();
    let models = models_on(&fake.world, setup(vec![ladder("main", vec![pi_base(), claude()], &["safety"])])).await;
    assert!(models.crossings().is_empty());

    let fence: Fence = serde_json::from_value(serde_json::json!({ "denyProviders": ["anthropic"] })).unwrap();
    models.write_fences(BTreeMap::from([(scarf("safety"), fence)]));
    assert_eq!(models.crossings().len(), 1);
    assert_eq!(models.ladders()[0].name, ladder_name("main"));

    models.write_fences(BTreeMap::new());
    assert!(models.crossings().is_empty());
}

// traces: D6 test "Configuring a scarf onto a ladder takes it off the seeded default ladder; re-applying the same configuration succeeds and changes nothing (report 203)"
#[tokio::test]
async fn serving_a_scarf_from_a_ladder_takes_it_off_the_default_and_again_changes_nothing() {
    let fake = World::fake();
    let models = models_on(&fake.world, setup(vec![ladder("default", vec![claude()], &["builder"]), ladder("cheap", vec![pi_backup()], &[])])).await;
    let builder = scarf("builder");
    for _ in 0..2 {
        assert!(matches!(models.serve(&builder, &ladder_name("cheap")), Answer::Done(_)));
        assert_eq!(models.resolve_spawn(&builder, None, None, None).unwrap(), pi_backup());
    }
    assert_eq!(
        models.resolve_spawn(&scarf("other"), None, None, None).map_err(|refusal| refusal.kind),
        Err(RefusalKind::Invalid),
        "the default serves nothing now"
    );
}

// traces: D6 keep "A ladder serving `rest` serves every scarf no other ladder names whose fence it does not cross; a ladder naming the scarf still wins"
#[tokio::test]
async fn a_ladder_serving_the_rest_serves_every_scarf_no_other_ladder_names_inside_its_fence() {
    let fake = World::fake();
    let rest = ladder("default", vec![claude(), pi_base()], &[REST.as_str()]);
    let main = ladder("main", vec![pi_backup()], &["builder"]);
    let mut home = setup(vec![rest, main]);
    home.fences.insert(scarf("fenced"), Fence { programs: Some(vec![program("pi")]), ..Fence::default() });
    let models = models_on(&fake.world, home).await;
    assert_eq!(models.resolve_spawn(&scarf("builder"), None, None, None).unwrap(), pi_backup(), "a named ladder still wins");
    assert_eq!(models.resolve_spawn(&scarf("new-scarf"), None, None, None).unwrap(), claude(), "a scarf no ladder names keeps a fallback");
    assert_eq!(
        models.resolve_spawn(&scarf("fenced"), None, None, None).map_err(|refusal| refusal.kind),
        Err(RefusalKind::Invalid),
        "the rest ladder serves no scarf whose fence it crosses"
    );
    assert_eq!(
        models.decide(&session("s-1"), &scarf("new-scarf"), &standing(pi_base()), &RoutingEvent::Idle),
        Decision::Move { to: claude(), why: Why::Freed },
        "a conversation of a scarf the rest ladder serves walks its rungs"
    );
    assert!(models.crossings().is_empty(), "the rest ladder crosses no fence it does not serve");
}

// traces: D6 not "Brian's credentials, tags and reset times in core: they are his setup (46b45d128, UPK-221)"
#[tokio::test]
async fn core_ships_no_credentials_ladders_or_fences() {
    assert_eq!(Setup::default(), Setup { credentials: Vec::new(), ladders: Vec::new(), fences: BTreeMap::new() });
    let fake = World::fake();
    let models = models_on(&fake.world, Setup::default()).await;
    assert!(models.resolve_spawn(&scarf("builder"), None, None, None).is_err());
}

// traces: D6 not "KI-12: wording derived per surface"
#[tokio::test]
async fn the_landing_is_one_record_whose_until_says_sign_in_when_only_a_sign_in_frees_it() {
    let fake = World::fake();
    let models = models_on(&fake.world, setup(Vec::new())).await;
    let s = session("s-a");
    models.mark(&Account::of(&claude()), &ModelRefusal::SignedOut, fake.clock.wall()).await.unwrap();
    models.moved(&s, &claude(), &pi_base(), &Why::Left(ModelRefusal::SignedOut)).await.unwrap();
    let landing = models.land(&s, &pi_base());
    assert_eq!((landing.reason, landing.until), (LandingReason::SignedOut, Until::SignIn));
    models.signed_in(&Account::of(&claude())).await.unwrap();
    assert_eq!(models.free_at(&Account::of(&claude())), Some(fake.clock.wall()));
}

#[tokio::test]
async fn the_catalog_reads_as_it_last_did_when_it_cannot_be_read_now() {
    let fake = World::fake();
    let listed = Arc::new(Listed(Mutex::new(Ok(Catalog { models: vec![(program("pi"), ModelId::parse("deepseek/v4-flash").unwrap())] }))));
    let models = Models::open(fake.world.clone(), PathBuf::from(KEPT), Setup::default(), listed.clone()).await.unwrap();
    let first = models.catalog().await;
    *listed.0.lock().unwrap() = Err("Pi is not running".to_owned());
    assert_eq!(models.catalog().await, first);
    assert_eq!(first.models.len(), 1);
}

#[tokio::test]
async fn a_start_naming_a_model_starts_on_it_and_its_scarfs_fence_still_holds() {
    let fake = World::fake();
    let mut home = setup(vec![ladder("main", vec![claude(), pi_base()], &["builder", "safety"])]);
    home.fences.insert(scarf("safety"), Fence { programs: Some(vec![program("pi")]), ..Fence::default() });
    let models = models_on(&fake.world, home).await;
    let chosen = ModelId::parse("haiku").unwrap();

    let route = models.resolve_spawn(&scarf("builder"), None, None, Some(chosen.clone())).unwrap();
    assert_eq!((route.program, route.model), (program("claude-code"), Some(chosen.clone())));

    let refused = models.resolve_spawn(&scarf("safety"), Some(program("claude-code")), None, Some(chosen));
    assert!(refused.is_err(), "the fence refuses the program whatever the model");
}

#[test]
fn a_refused_request_goes_to_the_ladders_refusal_route_and_a_limit_still_walks_the_rungs() {
    let at = "2026-11-03T10:00:00Z".parse().unwrap();
    let fallback =
        OnRefusal { program: program("pi"), credential: Some(tag("tend-base")), model: Some(ModelId::parse("anthropic/claude-sonnet").unwrap()), effort: None };
    let with_route = Walk { on_refusal: Some(fallback), ..walk(vec![claude(), pi_backup()]) };

    let refused = decide(&standing(claude()), &RoutingEvent::Refused(ModelRefusal::ContentRefused), &with_route, &ledger(at, Vec::new()));
    assert!(matches!(refused, Decision::Move { to, .. } if to == pi_base()));

    let spent = decide(&standing(claude()), &RoutingEvent::Refused(ModelRefusal::SpendLimit), &with_route, &ledger(at, Vec::new()));
    assert!(matches!(spent, Decision::Move { to, .. } if to == pi_backup()), "only a refused request takes the refusal route");

    let bare = decide(&standing(claude()), &RoutingEvent::Refused(ModelRefusal::ContentRefused), &walk(vec![claude(), pi_backup()]), &ledger(at, Vec::new()));
    assert!(matches!(bare, Decision::Move { to, .. } if to == pi_backup()), "a ladder with no refusal route walks its rungs");
}

#[test]
fn a_refusal_route_the_scarf_may_not_walk_is_passed_over_for_the_rungs() {
    let at = "2026-11-03T10:00:00Z".parse().unwrap();
    let route =
        OnRefusal { program: program("pi"), credential: Some(tag("tend-base")), model: Some(ModelId::parse("anthropic/claude-sonnet").unwrap()), effort: None };
    let ladder = Ladder { on_refusal: Some(route), ..ladder("main", vec![claude(), route_on_codex()], &["builder"]) };
    let refused = |walk: &Walk| decide(&standing(claude()), &RoutingEvent::Refused(ModelRefusal::ContentRefused), walk, &ledger(at, Vec::new()));

    let everything = Walk::new(&ladder, &Fence::default(), |_| true);
    assert!(matches!(refused(&everything), Decision::Move { to, .. } if to == pi_base()), "free to walk, it takes the route");

    let fenced = Fence { programs: Some(vec![program("claude-code"), program("codex")]), ..Fence::default() };
    let walled = Walk::new(&ladder, &fenced, |_| true);
    assert!(matches!(refused(&walled), Decision::Move { to, .. } if to == route_on_codex()), "the fence refuses the route");

    let without_its_account = Walk::new(&ladder, &Fence::default(), |account| *account != Account::of(&pi_base()));
    assert!(matches!(refused(&without_its_account), Decision::Move { to, .. } if to == route_on_codex()), "this machine has no such account");
}

fn route_on_codex() -> Route {
    route("codex", Credential::Own, "gpt")
}
