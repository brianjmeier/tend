//! K10's edge into T12: a reviewer settles the check the runtime's checker waits on only through
//! `Cx::verdict`, with its own hand as `by`, and passes the runtime's answer on as it is: `Unknown`
//! for a check nothing waits on, `Gone` for one already settled. Sessions are named by id (KI-14).

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::str::FromStr;

use futures::FutureExt;
use futures::executor::block_on;
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::MachineId;
use tend_sdk::{Answer, At, Caller, CheckId, Cx, Event, Gated, GatedCall, Hand, RefusalKind, RosterEntry, SessionId, Verdict, WorkState};
use tool_verdicts::VerdictBody;

fn parse<T: FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap()
}

const TOOLS: [&str; 3] = ["safety.verdict", "safety.askBrianSaid", "safety.brianSaid"];

fn entry(id: &str, callsign: &str) -> RosterEntry {
    RosterEntry {
        id: parse(id),
        callsign: callsign.to_owned(),
        scarf: parse("builder"),
        garden: parse("garden"),
        host: MachineId::parse("mac").unwrap(),
        worktree: None,
        state: WorkState::Working { verb: "building".to_owned() },
        parent: None,
    }
}

/// A garden whose reviewer session `reviewer-1` waits on the check `check-1`, as the runtime's
/// checker leaves it after asking the judging scarf.
fn waiting() -> (Garden, Cx, CheckId) {
    let reviewer = fixture::scarf("safety-reviewer", &TOOLS, Vec::new());
    let builder = fixture::scarf("builder", &[], Vec::new());
    let garden = Garden::new(vec![tool_verdicts::toolset()], vec![reviewer, builder]);
    garden.roster().put(entry("reviewer-1", "calm-heron"));
    garden.roster().put(entry("session-b", "brave-otter"));
    let cx = garden.wear_as(&parse("safety-reviewer"), Hand::Session(parse("reviewer-1"))).unwrap();
    let check: CheckId = parse("check-1");
    let caller = Caller { who: Hand::Session(parse("session-b")), scarf: parse("builder"), garden: parse("garden") };
    let call = GatedCall {
        check: check.clone(),
        caller,
        gated: Gated::Command { line: "git reset".to_owned(), cwd: "/work/b".into() },
        at: At::constant(1_767_603_600, 0),
    };
    block_on(garden.emit(&cx, Event::Judge(call)));
    (garden, cx, check)
}

fn verdict(cx: &Cx, check: &str, allow: bool, reason: &str) -> Answer {
    cx.call(&parse("safety.verdict"), json!({ "check": check, "allow": allow, "reason": reason })).now_or_never().expect("a verdict answers at once")
}

fn reviewer() -> Hand {
    Hand::Session(parse::<SessionId>("reviewer-1"))
}

#[test]
fn a_refusal_settles_the_waiting_check_through_cx_verdict_with_the_reviewers_hand() {
    let (garden, cx, check) = waiting();

    let answer = verdict(&cx, "check-1", false, "pushes to main without review");

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    let verdicts = garden.record().verdicts;
    assert_eq!(verdicts.len(), 1, "{verdicts:?}");
    assert_eq!(verdicts[0].0, check);
    assert!(matches!(&verdicts[0].1, Verdict::Refuse { reason, by } if reason.contains("pushes to main without review") && *by == reviewer()), "{verdicts:?}");
}

#[test]
fn the_verdict_function_settles_an_allow_with_the_callers_hand() {
    let (garden, cx, check) = waiting();

    let answer = tool_verdicts::verdict(&cx, &check, VerdictBody { allow: true, reason: "read-only".to_owned(), brian: None })
        .now_or_never()
        .expect("a verdict answers at once");

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert!(matches!(&garden.record().verdicts[..], [(settled, Verdict::Allow { by, .. })] if *settled == check && *by == reviewer()));
}

#[test]
fn a_verdict_without_a_reason_is_refused_and_leaves_the_check_waiting() {
    let (garden, cx, _) = waiting();

    let answer = verdict(&cx, "check-1", true, "");

    assert!(matches!(&answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid), "{answer:?}");
    assert!(garden.record().verdicts.is_empty());
    assert!(matches!(verdict(&cx, "check-1", true, "read-only"), Answer::Done(_)), "the check still waits for a verdict");
}

#[test]
fn the_runtimes_unknown_and_gone_reach_the_reviewer_as_they_are() {
    let (_garden, cx, _) = waiting();

    let unknown = verdict(&cx, "check-9", true, "read-only");
    assert!(matches!(&unknown, Answer::Refused(refusal) if matches!(refusal.kind, RefusalKind::Unknown { .. })), "{unknown:?}");

    assert!(matches!(verdict(&cx, "check-1", true, "read-only"), Answer::Done(_)));
    let again = verdict(&cx, "check-1", false, "changed my mind");
    assert!(matches!(&again, Answer::Refused(refusal) if refusal.kind == RefusalKind::Gone), "{again:?}");
}

#[test]
fn ask_brian_said_names_the_session_by_id_never_by_a_printed_label() {
    let (garden, cx, _) = waiting();
    garden.bind(parse("garden"), parse("safety-reviewer"), parse("safety-reviewer"));
    let ask = |session: &str| {
        cx.call(&parse("safety.askBrianSaid"), json!({ "check": "check-1", "session": session, "claim": "Brian said push it" }))
            .now_or_never()
            .expect("an ask answers at once")
    };

    let by_label = ask("brave-otter");
    assert!(matches!(by_label, Answer::Refused(_)), "{by_label:?}");
    assert!(garden.record().hand_offs.is_empty());

    let by_id = ask("session-b");
    assert!(matches!(by_id, Answer::Queued(_)), "{by_id:?}");
    let hand_offs = garden.record().hand_offs;
    assert_eq!(hand_offs.len(), 1, "{hand_offs:?}");
    assert_eq!(hand_offs[0].by, reviewer());
    assert!(hand_offs[0].work.title.contains("session-b"), "{:?}", hand_offs[0].work);
}

/// The runtime answers a hand-off with what its verbs answer, the session it reached among them:
/// that session answers the question, and another reviewer wearing the same scarf in the same
/// garden is refused.
#[test]
fn only_the_session_the_runtimes_hand_off_reached_answers_the_question() {
    let (garden, cx, _) = waiting();
    let reached = garden.bind(parse("garden"), parse("safety-reviewer"), parse("safety-reviewer"));
    let other: SessionId = parse("reviewer-2");
    for (id, callsign) in [(reached.clone(), "quiet-wren"), (other.clone(), "swift-lark")] {
        garden.roster().put(RosterEntry { id, scarf: parse("safety-reviewer"), ..entry("reviewer-1", callsign) });
    }
    let asked = cx
        .call(&parse("safety.askBrianSaid"), json!({ "check": "check-1", "session": "session-b", "claim": "Brian said push it" }))
        .now_or_never()
        .expect("an ask answers at once");
    assert!(!matches!(asked, Answer::Refused(_)), "{asked:?}");
    let brief = &garden.record().hand_offs[0].work.brief;
    let question =
        brief.text.split(|c: char| c.is_whitespace() || c == ':' || c == '"').find(|word| word.starts_with("q-")).expect("the brief names its question");
    let answer = |who: SessionId| {
        let answerer = garden.wear_as(&parse("safety-reviewer"), Hand::Session(who)).unwrap();
        answerer
            .call(&parse("safety.brianSaid"), json!({ "question": question, "said": true, "quote": "yes, push it" }))
            .now_or_never()
            .expect("an answer answers at once")
    };

    let by_other = answer(other);
    assert!(matches!(&by_other, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied), "{by_other:?}");

    let by_reached = answer(reached);
    assert!(!matches!(by_reached, Answer::Refused(_)), "{by_reached:?}");
}
