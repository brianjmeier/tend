//! K10's edge into S17, as the gate (D28) and its checker (D3) meet it: the gate hands the judging
//! scarf one `Judge` event per check, as `Hand::Tend`, and waits for that check's verdict. So the
//! rule settles what code can decide at once, by the event's own check id, hands the rest to a
//! reviewer it mailed and returns, and fails (the gate then fails closed) when it can do neither:
//! no check is left with nobody to settle it. Repeats and stretches are the gate's: S17 keeps none.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;
use std::str::FromStr;

use futures::FutureExt;
use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Files, MachineId};
use tend_sdk::{
    Answer, At, Caller, CheckId, Cx, Event, EventKind, Gated, GatedCall, Hand, Outcome, RosterEntry, RuleId, ScarfId, SessionId, Verdict, WorkState,
};

fn parse<T: FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap()
}

const VERDICT_TOOLS: [&str; 3] = ["safety.verdict", "safety.askBrianSaid", "safety.brianSaid"];
const RULES: &str = "/rules/permissions.json";

fn entry(id: &str, scarf: &str) -> RosterEntry {
    RosterEntry {
        id: parse(id),
        callsign: format!("{id}-callsign"),
        scarf: parse(scarf),
        garden: parse("garden"),
        host: MachineId::parse("mac").unwrap(),
        worktree: None,
        state: WorkState::Working { verb: "building".to_owned() },
        parent: None,
    }
}

/// The garden the daemon runs S17 in: the real T1, T11 and T12, a reviewer scarf picking the
/// verdict tools (when `with_reviewer`), an agent session `session-1`, and a rules file that allows
/// `ls`, denies a hard reset and leaves the rest to a check.
fn garden(with_reviewer: bool) -> Garden {
    let mut scarves = vec![scarf_safety_gate::scarf(), fixture::scarf("builder", &[], Vec::new())];
    if with_reviewer {
        scarves.push(fixture::scarf("safety-reviewer", &VERDICT_TOOLS, Vec::new()));
    }
    let garden = Garden::new(vec![tool_hours::toolset(), tool_safety_rules::toolset(), tool_verdicts::toolset()], scarves);
    garden.world().env.set("HOME", "/home/k10");
    garden.choose(parse("safety.rulesFile"), json!(RULES));
    let rules = r#"{ "bash": { "allow": ["ls*"], "deny": ["git reset --hard*"] } }"#;
    garden.world().files.write_atomic(Path::new(RULES), rules.into()).now_or_never().unwrap().unwrap();
    garden.roster().put(entry("session-1", "builder"));
    garden
}

/// The judging scarf as D3's checker wears it: Tend's hand, in the caller's garden.
fn judge(garden: &Garden) -> Cx {
    garden.wear_as(&parse("safety-gate"), Hand::Tend).unwrap()
}

fn gated(check: &str, who: Hand, scarf: &str, gated: Gated) -> GatedCall {
    let caller = Caller { who, scarf: parse(scarf), garden: parse("garden") };
    GatedCall { check: parse(check), caller, gated, at: At::constant(1_767_603_600, 0) }
}

fn command(check: &str, line: &str) -> GatedCall {
    gated(check, Hand::Session(parse("session-1")), "builder", Gated::Command { line: line.to_owned(), cwd: "/work/a".into() })
}

fn emit(garden: &Garden, call: GatedCall) -> Vec<(RuleId, Outcome)> {
    block_on(garden.emit(&judge(garden), Event::Judge(call)))
}

fn failed(outcomes: &[(RuleId, Outcome)]) -> bool {
    outcomes.iter().any(|(_, outcome)| matches!(outcome, Outcome::Failed(_)))
}

fn verdict_of(garden: &Garden, check: &str) -> Option<Verdict> {
    let check: CheckId = parse(check);
    garden.record().verdicts.into_iter().find(|(settled, _)| settled == &check).map(|(_, verdict)| verdict)
}

fn mails_naming(garden: &Garden, check: &str) -> Vec<SessionId> {
    garden.record().mails.into_iter().filter(|mail| mail.body.contains(check)).map(|mail| mail.to).collect()
}

/// The reviewer the gate started for `session-1`, once its session works.
fn reviewer(garden: &Garden) -> SessionId {
    let changed = Event::SessionChanged { session: parse("session-1"), state: WorkState::Working { verb: "building".to_owned() } };
    let outcomes = block_on(garden.emit(&judge(garden), changed));
    assert!(!failed(&outcomes), "{outcomes:?}");
    let reviewer: ScarfId = parse("safety-reviewer");
    garden.record().starts.into_iter().find(|start| start.scarf == reviewer).map(|start| start.session).expect("a reviewer started for session-1")
}

fn verdict_input(check: &str, allow: bool, reason: &str) -> Value {
    json!({ "check": check, "allow": allow, "reason": reason })
}

/// The reviewer's own `safety.verdict` call, as the gate judges it before the tool runs.
fn verdict_call(check: &str, who: &SessionId, scarf: &str, input: Value) -> GatedCall {
    gated(check, Hand::Session(who.clone()), scarf, Gated::Tool { tool: parse("safety.verdict"), input })
}

/// The reviewer's call reaches the tool only when the gate allowed it.
fn settle_as_reviewer(garden: &Garden, reviewer: &SessionId, gate_check: &str, check: &str, allow: bool) -> Answer {
    let input = verdict_input(check, allow, "the reviewer's reason");
    emit(garden, verdict_call(gate_check, reviewer, "safety-reviewer", input.clone()));
    assert!(matches!(verdict_of(garden, gate_check), Some(Verdict::Allow { .. })), "the reviewer's own verdict call on {check} is allowed at once");
    let cx = garden.wear_as(&parse("safety-reviewer"), Hand::Session(reviewer.clone())).unwrap();
    block_on(cx.call(&parse("safety.verdict"), input))
}

#[test]
fn the_safety_gate_is_a_code_scarf_with_exactly_one_rule_waking_on_the_judge_event() {
    let scarf = scarf_safety_gate::scarf();

    let judging = scarf.rules.iter().filter(|rule| rule.wakes_on().contains(&EventKind::Judge)).count();

    assert_eq!(scarf.id, parse::<ScarfId>("safety-gate"));
    assert!(scarf.code_only);
    assert_eq!(judging, 1);
}

#[test]
fn a_call_the_rules_deny_is_refused_from_the_rule_run_by_its_own_check_id_with_a_reason_and_nobody_is_mailed() {
    let garden = garden(true);

    let outcomes = emit(&garden, command("check-1", "git reset --hard origin"));

    assert!(!failed(&outcomes), "{outcomes:?}");
    let Some(Verdict::Refuse { reason, .. }) = verdict_of(&garden, "check-1") else { panic!("{:?}", garden.record().verdicts) };
    assert!(!reason.trim().is_empty());
    assert!(mails_naming(&garden, "check-1").is_empty(), "{:?}", garden.record().mails);
}

#[test]
fn a_call_the_rules_allow_is_allowed_from_the_rule_run_resting_on_no_words_of_the_person() {
    let garden = garden(true);

    let outcomes = emit(&garden, command("check-1", "ls -la"));

    assert!(!failed(&outcomes), "{outcomes:?}");
    let Some(Verdict::Allow { reason, words, .. }) = verdict_of(&garden, "check-1") else { panic!("{:?}", garden.record().verdicts) };
    assert!(!reason.trim().is_empty());
    assert_eq!(words, None, "code never claims the person's words");
}

#[test]
fn a_call_left_to_a_check_is_mailed_to_its_sessions_reviewer_naming_the_check_and_the_rule_returns_unsettled() {
    let garden = garden(true);
    let reviewer = reviewer(&garden);

    let outcomes = emit(&garden, command("check-1", "curl https://example.com"));

    assert!(!failed(&outcomes), "{outcomes:?}");
    assert_eq!(verdict_of(&garden, "check-1"), None, "only the reviewer settles it");
    assert_eq!(mails_naming(&garden, "check-1"), vec![reviewer.clone()]);

    let answer = settle_as_reviewer(&garden, &reviewer, "check-r1", "check-1", false);

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    let Some(Verdict::Refuse { by, .. }) = verdict_of(&garden, "check-1") else { panic!("{:?}", garden.record().verdicts) };
    assert_eq!(by, Hand::Session(reviewer));
}

#[test]
fn a_check_from_a_session_whose_reviewer_has_not_started_yet_still_reaches_one() {
    let garden = garden(true);

    let outcomes = emit(&garden, command("check-1", "curl https://example.com"));

    let reached = mails_naming(&garden, "check-1").into_iter().any(|to| garden.roster().roster().get(&to).is_some());
    assert!(reached || failed(&outcomes) || verdict_of(&garden, "check-1").is_some(), "check-1 waits with nobody to settle it: {outcomes:?}");
}

/// The gate asks again after the person speaks, and while an earlier check still waits; each check
/// is its own, and S17 refuses nothing from memory of an earlier verdict.
#[test]
fn identical_calls_are_each_their_own_check_settled_only_by_their_own_id_and_never_refused_from_an_earlier_verdict() {
    let garden = garden(true);
    let reviewer = reviewer(&garden);
    emit(&garden, command("check-1", "curl https://example.com"));
    assert!(matches!(settle_as_reviewer(&garden, &reviewer, "check-r1", "check-1", false), Answer::Done(_)));

    emit(&garden, command("check-2", "curl https://example.com"));
    emit(&garden, command("check-3", "curl https://example.com"));

    assert_eq!(verdict_of(&garden, "check-2"), None, "the gate repeats a refusal, not S17");
    assert_eq!(mails_naming(&garden, "check-2"), vec![reviewer.clone()]);
    assert_eq!(mails_naming(&garden, "check-3"), vec![reviewer.clone()]);

    assert!(matches!(settle_as_reviewer(&garden, &reviewer, "check-r3", "check-3", true), Answer::Done(_)));
    assert_eq!(verdict_of(&garden, "check-2"), None, "settling check-3 leaves check-2 waiting");
    assert!(matches!(settle_as_reviewer(&garden, &reviewer, "check-r2", "check-2", false), Answer::Done(_)));
    assert!(matches!(verdict_of(&garden, "check-2"), Some(Verdict::Refuse { .. })));
}

#[test]
fn another_sessions_verdict_call_on_a_mailed_check_is_refused_at_the_gate_and_the_check_still_waits() {
    let garden = garden(true);
    let reviewer = reviewer(&garden);
    emit(&garden, command("check-1", "curl https://example.com"));
    garden.roster().put(entry("session-2", "safety-reviewer"));

    let outcomes = emit(&garden, verdict_call("check-x", &parse("session-2"), "safety-reviewer", verdict_input("check-1", true, "fine")));

    assert!(!failed(&outcomes), "{outcomes:?}");
    assert!(matches!(verdict_of(&garden, "check-x"), Some(Verdict::Refuse { .. })), "{:?}", garden.record().verdicts);
    assert_eq!(verdict_of(&garden, "check-1"), None);
    assert!(matches!(settle_as_reviewer(&garden, &reviewer, "check-r1", "check-1", true), Answer::Done(_)));
}

/// D3 turns a failed judging rule into `Unavailable`, on which the gate fails closed and counts
/// nothing; the session hears of the outage once.
#[test]
fn a_reviewer_that_cannot_start_fails_the_rule_settles_nothing_and_the_session_hears_of_it_once() {
    let garden = garden(false);
    let session: SessionId = parse("session-1");

    let first = emit(&garden, command("check-1", "curl https://example.com"));
    let second = emit(&garden, command("check-2", "curl https://example.com"));

    assert!(failed(&first), "{first:?}");
    assert!(failed(&second), "{second:?}");
    assert_eq!(verdict_of(&garden, "check-1"), None);
    assert_eq!(verdict_of(&garden, "check-2"), None);
    let told = garden.record().mails.into_iter().filter(|mail| mail.to == session).count();
    assert_eq!(told, 1, "{:?}", garden.record().mails);
}

/// The gate judges a rule's or the person's own calls too (no session, no queue); S17 has no
/// reviewer for them, so it must decide them or fail, never leave them waiting.
#[test]
fn a_check_from_a_hand_that_is_no_session_is_decided_or_failed_never_left_waiting() {
    for who in [Hand::Tend, Hand::Person, Hand::Tendy(parse("upkeep"))] {
        let garden = garden(true);
        let call = gated("check-1", who.clone(), "builder", Gated::Tool { tool: parse("overseer.press"), input: json!({ "station": "prs" }) });

        let outcomes = emit(&garden, call);

        let reached = mails_naming(&garden, "check-1").into_iter().any(|to| garden.roster().roster().get(&to).is_some());
        assert!(reached || failed(&outcomes) || verdict_of(&garden, "check-1").is_some(), "{who:?}'s check-1 waits with nobody to settle it: {outcomes:?}");
    }
}

fn tendy_call(check: &str, tool: &str, input: Value) -> GatedCall {
    gated(check, Hand::Tendy(parse("t-upkeep")), "upkeep", Gated::Tool { tool: parse(tool), input })
}

/// A garden whose shared rules deny one tool outright, and say nothing of the rest.
fn denying(tool: &str) -> Garden {
    let garden = garden(true);
    let rules = json!({ "tend": { "tend": { "deny": [format!("{tool}*")] } } }).to_string();
    garden.world().files.write_atomic(Path::new(RULES), rules.into()).now_or_never().unwrap().unwrap();
    garden
}

// traces: S17 keep "A code Tendy's call the shared rules leave to judgment is allowed in code"
#[test]
fn a_code_tendys_call_the_rules_leave_to_judgment_is_decided_in_code_with_no_reviewer_or_mail() {
    let garden = denying("pool.reclaim");

    let outcomes = emit(&garden, tendy_call("check-1", "overseer.machines", json!({})));

    assert!(!failed(&outcomes), "{outcomes:?}");
    assert!(matches!(verdict_of(&garden, "check-1"), Some(Verdict::Allow { words: None, .. })), "{:?}", garden.record().verdicts);
    assert!(garden.record().starts.is_empty(), "a code Tendy's call started a reviewer: {:?}", garden.record().starts);
    assert!(garden.record().mails.is_empty(), "a code Tendy's call was mailed: {:?}", garden.record().mails);
}

// traces: S17 keep "A code Tendy's call the shared rules leave to judgment is allowed in code"
#[test]
fn a_code_tendys_call_the_shared_rules_deny_stays_refused() {
    let garden = denying("pool.reclaim");

    let outcomes = emit(&garden, tendy_call("check-1", "pool.reclaim", json!({})));

    assert!(!failed(&outcomes), "{outcomes:?}");
    assert!(matches!(verdict_of(&garden, "check-1"), Some(Verdict::Refuse { .. })), "{:?}", garden.record().verdicts);
}

// traces: S17 keep "A code Tendy's call the shared rules leave to judgment is allowed in code"
#[test]
fn a_code_tendy_answers_no_check_and_requests_no_review() {
    let garden = denying("pool.reclaim");

    let verdict = emit(&garden, tendy_call("check-1", "safety.verdict", json!({ "check": "check-9", "allow": true, "reason": "fits" })));
    let request = emit(&garden, tendy_call("check-2", "pr.request_review", json!({ "pr": 7, "reviewers": ["someone"] })));

    assert!(!failed(&verdict), "{verdict:?}");
    assert!(matches!(verdict_of(&garden, "check-1"), Some(Verdict::Refuse { .. })), "{:?}", garden.record().verdicts);
    assert!(failed(&request), "a code Tendy's review request was decided without Brian's words: {request:?}");
    assert_eq!(verdict_of(&garden, "check-2"), None);
}

// traces: S17 keep "A code Tendy's call the shared rules leave to judgment is allowed in code"
#[test]
fn any_other_hand_with_no_session_still_finds_no_reviewer_and_fails_closed() {
    for who in [Hand::Tend, Hand::Machine("devbox".to_owned())] {
        let garden = denying("pool.reclaim");

        let outcomes = emit(&garden, gated("check-1", who.clone(), "home", Gated::Tool { tool: parse("pr.auto_merge"), input: json!({}) }));

        assert!(failed(&outcomes), "{who:?}: {outcomes:?}");
        assert_eq!(verdict_of(&garden, "check-1"), None, "{who:?}");
    }
}

// A press on a garden's board is the person's own act, so no reviewer stands for them; the rules' deny still does.
// traces: S17 keep "The person's own press skips the reviewer"
#[test]
fn the_persons_own_press_is_allowed_in_code_and_the_rules_deny_still_refuses_it() {
    let garden = denying("pool.reclaim");

    let pressed = emit(&garden, gated("check-1", Hand::Person, "home", Gated::Tool { tool: parse("pr.auto_merge"), input: json!({}) }));
    let refused = emit(&garden, gated("check-2", Hand::Person, "home", Gated::Tool { tool: parse("pool.reclaim"), input: json!({}) }));

    assert!(!failed(&pressed), "{pressed:?}");
    assert!(matches!(verdict_of(&garden, "check-1"), Some(Verdict::Allow { .. })), "{:?}", garden.record().verdicts);
    assert!(!failed(&refused), "{refused:?}");
    assert!(matches!(verdict_of(&garden, "check-2"), Some(Verdict::Refuse { .. })), "{:?}", garden.record().verdicts);
}
