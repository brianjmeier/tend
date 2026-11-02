#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, Mailed, fixture};
use tend_sdk::wire::Wait;
use tend_sdk::{Answer, Asker, Condition, Cx, GardenId, Hand, MachineId, RefusalKind, RosterEntry, ScarfId, SessionId, ToolId, Waits, WorkState};

fn garden() -> Garden {
    let garden =
        Garden::new(vec![tool_messages::toolset()], vec![fixture::scarf("builder", &["messages.mail", "messages.ask", "messages.withdraw"], Vec::new())]);
    garden.roster().put(RosterEntry {
        id: SessionId::from_static("s-receiver"),
        callsign: "receiver".to_owned(),
        scarf: ScarfId::from_static("builder"),
        garden: GardenId::from_static("garden"),
        host: MachineId::parse("mac").unwrap(),
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    });
    garden
}

fn sender(garden: &Garden) -> Cx {
    garden.wear_as(&ScarfId::from_static("builder"), Hand::Session(SessionId::from_static("s-sender"))).unwrap()
}

fn call(cx: &Cx, tool: &str, input: Value) -> Answer {
    block_on(cx.call(&ToolId::parse(tool).unwrap(), input))
}

fn refused_as(answer: &Answer) -> Option<&RefusalKind> {
    match answer {
        Answer::Refused(refusal) => Some(&refusal.kind),
        Answer::Done(_) | Answer::Queued(_) => None,
    }
}

// traces: T15 keep "An agent's mail and ask go through `Cx::mail` and `Cx::ask` as the calling session"
#[test]
fn an_agents_mail_goes_to_the_session_it_names_as_the_agents_own() {
    let garden = garden();

    let mailed = call(&sender(&garden), "messages.mail", json!({ "to": "s-receiver", "body": "the refund webhook is ready" }));
    let nobody = call(&sender(&garden), "messages.mail", json!({ "to": "s-nobody", "body": "hello" }));
    let unread = call(&sender(&garden), "messages.mail", json!({ "to": "s-receiver" }));

    assert!(matches!(mailed, Answer::Done(_)), "{mailed:?}");
    let by = Hand::Session(SessionId::from_static("s-sender"));
    let expected = Mailed { by, to: SessionId::from_static("s-receiver"), body: "the refund webhook is ready".to_owned() };
    assert_eq!(garden.record().mails, vec![expected]);
    assert!(matches!(refused_as(&nobody), Some(RefusalKind::Unknown { .. })), "mail to no session was not refused as unknown: {nobody:?}");
    assert_eq!(refused_as(&unread), Some(&RefusalKind::Invalid), "mail with no body was sent: {unread:?}");
}

// traces: T15 keep "an ask is the caller's own, whatever its input names, and waits on the person"
#[test]
fn an_agents_ask_is_its_own_and_waits_on_the_person() {
    let garden = garden();
    let question = json!({ "question": "Should refunds go out nightly?", "options": [] });

    let asked = call(&sender(&garden), "messages.ask", json!({ "context": "choosing when refunds go out", "questions": [question], "wait": "blocks" }));

    let raised = garden.record().asks;
    assert_eq!(raised.len(), 1, "{raised:?}");
    assert_eq!(raised[0].from, Asker::Session(SessionId::from_static("s-sender")));
    assert_eq!(raised[0].wait, Wait::Blocks);
    assert!(raised[0].answer_by > raised[0].raised_at, "the ask is due as it is raised");
    assert!(matches!(&asked, Answer::Queued(Condition { on: Waits::Ask(id), .. }) if *id == raised[0].id), "{asked:?}");
}

#[test]
fn an_agent_withdraws_its_own_ask_saying_why_and_a_withdrawal_with_no_reason_is_refused() {
    let garden = garden();
    let question = json!({ "question": "Should refunds go out nightly?", "options": [] });
    call(&sender(&garden), "messages.ask", json!({ "context": "refunds", "questions": [question], "wait": "blocks" }));
    let ask = garden.record().asks[0].id.to_string();

    let unsaid = call(&sender(&garden), "messages.withdraw", json!({ "ask": ask }));
    let withdrawn = call(&sender(&garden), "messages.withdraw", json!({ "ask": ask, "why": "the person said nightly in chat" }));

    assert_eq!(refused_as(&unsaid), Some(&RefusalKind::Invalid), "{unsaid:?}");
    assert!(matches!(withdrawn, Answer::Done(_)), "{withdrawn:?}");
}

// traces: T15 keep "another session's that went stale or was answered elsewhere"
#[test]
fn an_agent_closes_another_sessions_ask_answered_elsewhere_passing_the_answer_on() {
    let garden = garden();
    let receiver = garden.wear_as(&ScarfId::from_static("builder"), Hand::Session(SessionId::from_static("s-receiver"))).unwrap();
    let question = json!({ "question": "Should refunds go out nightly?", "options": [] });
    call(&receiver, "messages.ask", json!({ "context": "refunds", "questions": [question], "wait": "blocks" }));
    let ask = garden.record().asks[0].id.clone();

    let closed = call(&sender(&garden), "messages.withdraw", json!({ "ask": ask, "why": "the person said nightly in chat", "answeredElsewhere": "Nightly" }));

    assert!(matches!(closed, Answer::Done(_)), "{closed:?}");
    assert_eq!(garden.record().closes, [(ask, "the person said nightly in chat".to_owned(), Some("Nightly".to_owned()))]);
}
