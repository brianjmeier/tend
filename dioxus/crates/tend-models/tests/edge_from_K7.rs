//! K7's edge into D6 (models), from D11 (sessions): what a session's lifecycle asks of the models at
//! spawn, at each refusal, turn end and wake, on a move landing, on a pin and on a retry, and what
//! must still hold after the daemon restarts.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use tend_models::*;
use tend_programs::{At, CredentialName, ModelId, ModelRefusal, ProgramName, SessionId, WindowName};
use tend_wire::next::{Answer, Hand, ScarfId};
use tend_world::{BoxFuture, Clock, FakeWorld, World};

const HOUR: Duration = Duration::from_hours(1);
const MINUTE: Duration = Duration::from_mins(1);
const KEPT: &str = "/state/models.json";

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

fn pi_first() -> Route {
    route("pi", tag("first-tag"), "anthropic/claude-sonnet")
}

fn pi_second() -> Route {
    route("pi", tag("second-tag"), "deepseek/v4-flash")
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
    ModelRefusal::Spent { window: WindowName::parse("five_hour").unwrap(), resets, reason: None }
}

fn ladder(name: &str, rungs: Vec<Route>, serves: &[&str]) -> Ladder {
    Ladder { name: ladder_name(name), rungs, rules: LadderRules { return_on_reset: true }, on_refusal: None, serves: serves.iter().map(|s| scarf(s)).collect() }
}

fn having(routes: &[Route]) -> Vec<CredentialSetup> {
    routes.iter().map(|on| CredentialSetup { account: Account::of(on), resets: Vec::new() }).collect()
}

fn standing(on: Route, _home: &str) -> Standing {
    Standing { route: on, started_here: false }
}

struct NoCatalog;

impl Catalogs for NoCatalog {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

async fn models_on(world: &World, setup: Setup) -> Models {
    Models::open(world.clone(), PathBuf::from(KEPT), setup, Arc::new(NoCatalog)).await.unwrap()
}

/// D11's sequence when a turn reports a refusal: mark the account it ran on, then ask where to go.
async fn refused(models: &Models, s: &SessionId, sc: &ScarfId, on: &Standing, refusal: &ModelRefusal, now: At) -> Decision {
    models.mark(&Account::of(&on.route), refusal, now).await.unwrap();
    models.decide(s, sc, on, &RoutingEvent::Refused(refusal.clone()))
}

#[tokio::test]
async fn a_spawn_naming_no_program_starts_on_the_first_rung_of_the_ladder_serving_its_scarf() {
    let w = FakeWorld::new();
    let setup = Setup {
        credentials: having(&[claude(), pi_first(), pi_second()]),
        ladders: vec![ladder("other", vec![claude()], &["reviewer"]), ladder("main", vec![pi_first(), claude()], &["coder"])],
        fences: BTreeMap::new(),
    };
    let models = models_on(&w.world, setup).await;

    assert_eq!(models.resolve_spawn(&scarf("coder"), None, None, None), Ok(pi_first()));
}

#[tokio::test]
async fn a_spawn_naming_a_program_but_no_credential_runs_on_that_programs_first_rung_credential() {
    let w = FakeWorld::new();
    let setup = Setup {
        credentials: having(&[claude(), pi_first(), pi_second()]),
        ladders: vec![ladder("main", vec![claude(), pi_second(), pi_first()], &["coder"])],
        fences: BTreeMap::new(),
    };
    let models = models_on(&w.world, setup).await;

    let route = models.resolve_spawn(&scarf("coder"), Some(program("pi")), None, None).unwrap();

    assert_eq!((route.program, route.credential), (program("pi"), tag("second-tag")));
}

#[tokio::test]
async fn a_start_every_rung_refuses_is_refused_alike_each_time_and_named_as_held_for_its_scarf() {
    let w = FakeWorld::new();
    let setup = Setup { credentials: Vec::new(), ladders: vec![ladder("main", vec![pi_first(), pi_second()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup).await;

    let first = models.resolve_spawn(&scarf("coder"), None, None, None);
    let again = models.resolve_spawn(&scarf("coder"), None, None, None);

    assert!(first.is_err(), "a start no rung of which this machine has must be refused: {first:?}");
    assert_eq!(first, again, "D11 holds a start once: the same refusal must come back the same, not as a new failure");
    assert!(models.held(&scarf("coder")).is_some(), "the held start must be named for its scarf");
}

#[tokio::test]
async fn a_scarf_fenced_off_a_program_is_never_spawned_or_moved_onto_it() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let fence = Fence { programs: Some(vec![program("claude-code")]), kinds: BTreeMap::new(), deny_providers: Vec::new() };
    let setup = Setup {
        credentials: having(&[claude(), pi_first()]),
        ladders: vec![ladder("main", vec![claude(), pi_first()], &["coder"])],
        fences: BTreeMap::from([(scarf("coder"), fence)]),
    };
    let models = models_on(&w.world, setup).await;

    assert!(models.resolve_spawn(&scarf("coder"), Some(program("pi")), None, None).is_err());
    let decision = refused(&models, &session("s-1"), &scarf("coder"), &standing(claude(), "main"), &spent(Some(after(now, HOUR))), now).await;
    assert_eq!(decision, Decision::Hold { until: Some(after(now, HOUR)) });
}

#[tokio::test]
async fn a_refusal_moves_to_the_next_free_rung_and_an_idle_after_the_reset_moves_back() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup =
        Setup { credentials: having(&[claude(), pi_first()]), ladders: vec![ladder("main", vec![claude(), pi_first()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup).await;
    let (s, coder) = (session("s-1"), scarf("coder"));
    let refusal = spent(Some(after(now, HOUR)));

    let left = refused(&models, &s, &coder, &standing(claude(), "main"), &refusal, now).await;
    assert_eq!(left, Decision::Move { to: pi_first(), why: Why::Left(refusal) });
    assert_eq!(models.next_wake(), Some(after(now, HOUR)), "D11 arms one timer, at the first mark's end");
    assert_eq!(models.decide(&s, &coder, &standing(pi_first(), "main"), &RoutingEvent::Idle), Decision::Stay);

    w.clock.advance(HOUR + MINUTE);
    let back = models.decide(&s, &coder, &standing(pi_first(), "main"), &RoutingEvent::Idle);
    assert_eq!(back, Decision::Move { to: claude(), why: Why::Freed });
}

#[tokio::test]
async fn every_rung_spent_holds_until_the_first_frees_and_the_one_timer_names_that_end() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup =
        Setup { credentials: having(&[claude(), pi_first()]), ladders: vec![ladder("main", vec![claude(), pi_first()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup).await;
    models.mark(&Account::of(&pi_first()), &spent(Some(after(now, HOUR))), now).await.unwrap();

    let decision = refused(&models, &session("s-1"), &scarf("coder"), &standing(claude(), "main"), &spent(Some(after(now, 2 * HOUR))), now).await;

    assert_eq!(decision, Decision::Hold { until: Some(after(now, HOUR)) });
    assert_eq!(models.next_wake(), Some(after(now, HOUR)));
}

#[tokio::test]
async fn a_signed_out_credential_holds_with_no_end_until_it_signs_in_again() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup = Setup { credentials: having(&[claude()]), ladders: vec![ladder("main", vec![claude()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup).await;
    let (s, coder) = (session("s-1"), scarf("coder"));

    let held = refused(&models, &s, &coder, &standing(claude(), "main"), &ModelRefusal::SignedOut, now).await;
    assert_eq!(held, Decision::Hold { until: None });

    models.signed_in(&Account::of(&claude())).await.unwrap();
    let woken = models.decide(&s, &coder, &standing(claude(), "main"), &RoutingEvent::Wake);
    assert!(!matches!(woken, Decision::Hold { .. }), "a signed-in credential must free the held conversation: {woken:?}");
}

#[tokio::test]
async fn a_pin_moves_the_conversation_at_its_next_idle_survives_a_restart_and_an_unpin_moves_it_home() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup = Setup {
        credentials: having(&[claude(), pi_first(), pi_second()]),
        ladders: vec![ladder("main", vec![claude(), pi_first()], &["coder"]), ladder("spare", vec![pi_second()], &[])],
        fences: BTreeMap::new(),
    };
    let models = models_on(&w.world, setup.clone()).await;
    let (s, coder) = (session("s-1"), scarf("coder"));

    let answer = models.pin(&s, &coder, &ladder_name("spare"), Hand::Person).await.unwrap();
    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(models.pinned(&s), Some(Pinned { ladder: ladder_name("spare"), by: Hand::Person, at: now }));
    let moved = models.decide(&s, &coder, &Standing { route: claude(), started_here: true }, &RoutingEvent::Idle);
    assert!(matches!(&moved, Decision::Move { to, .. } if *to == pi_second()), "{moved:?}");

    let reopened = models_on(&w.world, setup).await;
    assert_eq!(reopened.pinned(&s).map(|p| p.ladder), Some(ladder_name("spare")));

    reopened.unpin(&s, Hand::Person).await.unwrap();
    let home = reopened.decide(&s, &coder, &standing(pi_second(), "spare"), &RoutingEvent::Idle);
    assert!(matches!(&home, Decision::Move { to, .. } if *to == claude()), "{home:?}");
}

#[tokio::test]
async fn a_move_lands_with_what_was_asked_and_what_ran() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup =
        Setup { credentials: having(&[claude(), pi_first()]), ladders: vec![ladder("main", vec![claude(), pi_first()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup).await;
    let s = session("s-1");
    let refusal = spent(Some(after(now, HOUR)));
    let Decision::Move { to, why } = refused(&models, &s, &scarf("coder"), &standing(claude(), "main"), &refusal, now).await else {
        panic!("a spent first rung with a free second must move");
    };

    models.moved(&s, &claude(), &to, &why).await.unwrap();
    let landing = models.land(&s, &to);

    assert_eq!(landing.requested.program, program("claude-code"));
    assert_eq!(landing.landed.program, program("pi"));
}

#[tokio::test]
async fn a_spend_limit_is_never_retried_and_that_decision_survives_a_restart() {
    let w = FakeWorld::new();
    let setup = Setup { credentials: having(&[claude()]), ladders: vec![ladder("main", vec![claude()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup.clone()).await;
    let s = session("s-1");

    let retry = models.retry(&s, &ModelRefusal::SpendLimit, 0).await.unwrap();
    assert!(matches!(retry, Retry::Never(_)), "{retry:?}");

    let reopened = models_on(&w.world, setup).await;
    let kept = reopened.last_retry(&s).expect("the last retry decision must survive a restart");
    assert_eq!(kept.refusal, ModelRefusal::SpendLimit);
    assert!(matches!(kept.decision, Retry::Never(_)));
}

#[tokio::test]
async fn an_overload_retries_later_and_the_fifth_retry_of_a_turn_is_refused() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup = Setup { credentials: having(&[claude()]), ladders: vec![ladder("main", vec![claude()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup).await;
    let s = session("s-1");

    let first = models.retry(&s, &ModelRefusal::Overloaded, 0).await.unwrap();
    assert!(matches!(first, Retry::At(at) if at > now), "{first:?}");
    let fifth = models.retry(&s, &ModelRefusal::Overloaded, RETRIES_PER_TURN).await.unwrap();
    assert!(matches!(fifth, Retry::Never(_)), "{fifth:?}");
}

// Added after reading D6: what D11 meets across a restart and on a refusal that leaves no mark.

#[tokio::test]
async fn a_landing_off_the_asked_route_survives_a_restart() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup =
        Setup { credentials: having(&[claude(), pi_first()]), ladders: vec![ladder("main", vec![claude(), pi_first()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup.clone()).await;
    let s = session("s-1");
    let Decision::Move { to, why } = refused(&models, &s, &scarf("coder"), &standing(claude(), "main"), &spent(Some(after(now, HOUR))), now).await else {
        panic!("a spent first rung with a free second must move");
    };
    models.moved(&s, &claude(), &to, &why).await.unwrap();

    let reopened = models_on(&w.world, setup).await;
    let landing = reopened.land(&s, &to);

    assert_eq!(landing.requested.program, program("claude-code"), "after a restart the landing forgot what was asked: {landing:?}");
}

#[tokio::test]
async fn a_sign_in_survives_a_restart() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup = Setup { credentials: having(&[claude()]), ladders: vec![ladder("main", vec![claude()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup.clone()).await;
    let (s, coder) = (session("s-1"), scarf("coder"));
    refused(&models, &s, &coder, &standing(claude(), "main"), &ModelRefusal::SignedOut, now).await;
    models.signed_in(&Account::of(&claude())).await.unwrap();

    let reopened = models_on(&w.world, setup).await;
    let woken = reopened.decide(&s, &coder, &standing(claude(), "main"), &RoutingEvent::Wake);

    assert!(!matches!(woken, Decision::Hold { .. }), "a credential signed in again was signed out after a restart: {woken:?}");
}

#[tokio::test]
async fn an_overload_on_a_one_rung_ladder_is_not_held_for_a_probe_or_a_sign_in() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup = Setup { credentials: having(&[claude()]), ladders: vec![ladder("main", vec![claude()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup).await;

    let decision = refused(&models, &session("s-1"), &scarf("coder"), &standing(claude(), "main"), &ModelRefusal::Overloaded, now).await;

    assert_ne!(decision, Decision::Hold { until: None }, "an overload backs off and retries; only a probe or a sign-in would free this hold");
}

#[tokio::test]
async fn a_conversation_whose_standing_names_no_home_still_moves_back_up_on_idle_after_the_reset() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup =
        Setup { credentials: having(&[claude(), pi_first()]), ladders: vec![ladder("main", vec![claude(), pi_first()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup).await;
    let (s, coder) = (session("s-1"), scarf("coder"));
    let at_spawn = models.resolve_spawn(&coder, None, None, None).unwrap();
    refused(&models, &s, &coder, &Standing { route: at_spawn.clone(), started_here: true }, &spent(Some(after(now, HOUR))), now).await;

    w.clock.advance(HOUR + MINUTE);
    let back = models.decide(&s, &coder, &Standing { route: pi_first(), started_here: false }, &RoutingEvent::Idle);

    assert_eq!(back, Decision::Move { to: at_spawn, why: Why::Freed }, "resolve_spawn names no ladder, so D11 has no home to put in a standing");
}

// Round two, from the cards as they now stand: D11's `end` has D6 `forget` the session in the same
// pass, a held start waits only until the settings change, and D11 arms the one timer D6 names.

#[tokio::test]
async fn an_ended_session_is_forgotten_whole_and_none_of_it_comes_back_after_a_restart() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup = Setup {
        credentials: having(&[claude(), pi_first(), pi_second()]),
        ladders: vec![ladder("main", vec![claude(), pi_first()], &["coder"]), ladder("spare", vec![pi_second()], &[])],
        fences: BTreeMap::new(),
    };
    let models = models_on(&w.world, setup.clone()).await;
    let (s, coder) = (session("s-1"), scarf("coder"));
    let Decision::Move { to, why } = refused(&models, &s, &coder, &standing(claude(), "main"), &spent(Some(after(now, HOUR))), now).await else {
        panic!("a spent first rung with a free second must move");
    };
    models.moved(&s, &claude(), &to, &why).await.unwrap();
    models.retry(&s, &ModelRefusal::SpendLimit, 0).await.unwrap();
    models.pin(&s, &coder, &ladder_name("spare"), Hand::Person).await.unwrap();

    models.forget(&s).await.unwrap();
    let reopened = models_on(&w.world, setup).await;

    for kept in [&models, &reopened] {
        assert_eq!(kept.pinned(&s), None, "an ended session's pin came back");
        assert!(kept.last_retry(&s).is_none(), "an ended session's last retry decision came back");
        let landing = kept.land(&s, &to);
        assert_eq!(landing.requested, landing.landed, "an ended session's landing still names what it left: {landing:?}");
    }
}

#[tokio::test]
async fn forgetting_one_session_leaves_the_others_pin_and_every_credentials_marks_alone() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup = Setup {
        credentials: having(&[claude(), pi_first(), pi_second()]),
        ladders: vec![ladder("main", vec![claude(), pi_first()], &["coder"]), ladder("spare", vec![pi_second()], &[])],
        fences: BTreeMap::new(),
    };
    let models = models_on(&w.world, setup.clone()).await;
    let (ending, staying, coder) = (session("s-1"), session("s-2"), scarf("coder"));
    models.pin(&staying, &coder, &ladder_name("spare"), Hand::Person).await.unwrap();
    refused(&models, &ending, &coder, &standing(claude(), "main"), &spent(Some(after(now, HOUR))), now).await;
    let spent_until = models.free_at(&Account::of(&claude()));

    models.forget(&ending).await.unwrap();
    let reopened = models_on(&w.world, setup).await;

    assert_eq!(reopened.pinned(&staying).map(|p| p.ladder), Some(ladder_name("spare")), "ending one session dropped another's pin");
    assert_eq!(reopened.free_at(&Account::of(&claude())), spent_until, "a credential's mark counts for every session on it, not the one that ended");
}

#[tokio::test]
async fn a_held_start_is_let_through_once_the_settings_change() {
    let w = FakeWorld::new();
    let setup = Setup { credentials: having(&[claude()]), ladders: vec![ladder("main", vec![pi_first()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup).await;
    let coder = scarf("coder");
    assert!(models.resolve_spawn(&coder, None, None, None).is_err());

    let written = models.write_ladder(ladder("main", vec![pi_first(), claude()], &["coder"]));

    assert!(matches!(written, Answer::Done(_)), "{written:?}");
    assert_eq!(models.held(&coder), None, "a held start waits only until the settings change");
    assert_eq!(models.resolve_spawn(&coder, None, None, None), Ok(claude()));
}

#[tokio::test]
async fn the_one_timer_wakes_a_conversation_for_the_retry_d6_chose_for_it() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup = Setup { credentials: having(&[claude()]), ladders: vec![ladder("main", vec![claude()], &["coder"])], fences: BTreeMap::new() };
    let models = models_on(&w.world, setup).await;
    let (s, coder) = (session("s-1"), scarf("coder"));
    assert_eq!(refused(&models, &s, &coder, &standing(claude(), "main"), &ModelRefusal::Overloaded, now).await, Decision::Stay);

    let Retry::At(retry_at) = models.retry(&s, &ModelRefusal::Overloaded, 0).await.unwrap() else {
        panic!("an overload backs off and retries");
    };

    let wake = models.next_wake();
    assert!(wake.is_some_and(|at| at <= retry_at), "D11 arms one timer, at next_wake(); it must fire by the retry at {retry_at:?}, not {wake:?}");
}

// Added after reading D6 at 06ac4f539: the landing D11's run shows after a climb that stops short of
// the asked rung, and a spawn naming a program whose first rung this machine cannot walk.

#[tokio::test]
async fn a_climb_back_that_stops_short_of_the_asked_rung_still_lands_off_it() {
    let w = FakeWorld::new();
    let now = w.clock.wall();
    let setup = Setup {
        credentials: having(&[claude(), pi_first(), pi_second()]),
        ladders: vec![ladder("main", vec![claude(), pi_first(), pi_second()], &["coder"])],
        fences: BTreeMap::new(),
    };
    let models = models_on(&w.world, setup).await;
    let (s, coder) = (session("s-1"), scarf("coder"));
    let Decision::Move { to, why } = refused(&models, &s, &coder, &standing(claude(), "main"), &spent(Some(after(now, 2 * HOUR))), now).await else {
        panic!("a spent first rung with a free second must move");
    };
    models.moved(&s, &claude(), &to, &why).await.unwrap();
    let Decision::Move { to, why } = refused(&models, &s, &coder, &standing(pi_first(), "main"), &spent(Some(after(now, HOUR))), now).await else {
        panic!("a spent second rung with a free third must move");
    };
    models.moved(&s, &pi_first(), &to, &why).await.unwrap();

    w.clock.advance(HOUR + MINUTE);
    let Decision::Move { to, why } = models.decide(&s, &coder, &standing(pi_second(), "main"), &RoutingEvent::Idle) else {
        panic!("the second rung freed, so an idle climbs to it");
    };
    assert_eq!(to, pi_first());
    models.moved(&s, &pi_second(), &to, &why).await.unwrap();

    let landing = models.land(&s, &to);
    assert_eq!(landing.requested.program, program("claude-code"), "still off the asked rung, yet the landing reads as asked: {landing:?}");
}

#[tokio::test]
async fn a_spawn_naming_a_program_passes_over_a_rung_whose_credential_this_machine_lacks() {
    let w = FakeWorld::new();
    let setup = Setup {
        credentials: having(&[claude(), pi_first()]),
        ladders: vec![ladder("main", vec![claude(), pi_second(), pi_first()], &["coder"])],
        fences: BTreeMap::new(),
    };
    let models = models_on(&w.world, setup).await;

    let route = models.resolve_spawn(&scarf("coder"), Some(program("pi")), None, None);

    assert_eq!(route.map(|on| on.credential), Ok(tag("first-tag")), "a rung whose credential this machine does not have is passed over");
}
