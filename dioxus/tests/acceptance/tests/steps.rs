#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::panic::AssertUnwindSafe;

use acceptance::{DaemonHandle, Daemons, Fakes, Harness, steps};
use futures::FutureExt;
use futures::future::BoxFuture;
use tend_wire::r#gen::types::{SessionsAwaitInputSessionUntil as Until, SessionsTranscriptAnswer};
use tend_wire::next::{Address, SessionId};
use tend_world::{Install, World};

/// Composes daemons that do nothing and listen on no socket.
struct Idle;

impl Harness for Idle {
    fn compose(&self, _: World, _: Install, _: Fakes) -> BoxFuture<'_, DaemonHandle> {
        async { DaemonHandle(Box::new(())) }.boxed()
    }
}

/// Runs each step on a runtime with IO, as a scenario runs, and answers what each one failed with.
fn failures<'a>(runs: Vec<(&'a str, BoxFuture<'a, ()>)>) -> Vec<(&'a str, String)> {
    let runtime = tokio::runtime::Builder::new_current_thread().enable_io().build().unwrap();
    runs.into_iter()
        .map(|(step, run)| {
            let failed = runtime.block_on(AssertUnwindSafe(run).catch_unwind()).expect_err(step);
            (step, failed.downcast_ref::<String>().cloned().unwrap_or_default())
        })
        .collect()
}

#[test]
fn each_step_the_wire_cannot_take_yet_fails_naming_what_it_waits_on() {
    let d = Daemons::one(&Idle);
    let (person, s): (_, SessionId) = (d.client(0), "s-1".parse().unwrap());
    let to = Address::Session(s.clone());
    let owed: Vec<(&str, BoxFuture<'_, ()>)> = vec![
        ("holdings", steps::holdings(&person, &s).map(drop).boxed()),
        ("mail", steps::mail(&d, &s, &to, "the refund webhook is ready").map(drop).boxed()),
        ("raise_ask", steps::raise_ask(&d, &s, "Should refunds go out nightly?").map(drop).boxed()),
        ("hold", steps::hold(&d, "judge").map(drop).boxed()),
        ("cancel", steps::cancel(&d, "judge").boxed()),
        ("settled", steps::settled(&d, "judge").map(drop).boxed()),
        ("logged", steps::logged(&d, 0).map(drop).boxed()),
        ("tools", steps::tools(&d, &s).map(drop).boxed()),
        ("call", steps::call(&d, &s, "files.give").map(drop).boxed()),
        ("launch_inputs", steps::launch_inputs(&d, &s).map(drop).boxed()),
    ];

    for (step, said) in failures(owed) {
        assert!(said.starts_with(&format!("the {step} step waits on ")), "{step}: {said}");
    }
}

#[test]
fn a_person_step_its_daemon_does_not_answer_fails_naming_the_procedure_it_called() {
    let d = Daemons::one(&Idle);
    let (person, s): (_, SessionId) = (d.client(0), "s-1".parse().unwrap());
    let calls: Vec<(&str, BoxFuture<'_, ()>)> = vec![
        ("sessions.spawn", steps::spawn(&person, "builder").map(drop).boxed()),
        ("sessions.prompt", steps::prompt(&person, &s, "build the refund step").boxed()),
        ("sessions.abort", steps::stop(&person, &s).boxed()),
        ("sessions.await", steps::until(&person, &s, Until::Running).boxed()),
        ("sessions.openAsks", steps::open_asks(&person).map(drop).boxed()),
        ("sessions.answerAsk", steps::answer(&person, &s, "ask-1", "Nightly").boxed()),
        ("sessions.delete", steps::end(&person, &s).boxed()),
        ("sessions.transcript", steps::transcript(&person, &s).map(drop).boxed()),
        ("sessions.spawn", steps::spawn_on(&person, "reviewer", "holder").map(drop).boxed()),
        ("sessions.spawn", steps::briefed(&person, "briefed", "read the ledger").map(drop).boxed()),
        ("sessions.move", steps::move_to(&person, &s, "reviewer").boxed()),
        ("sessions.rest", steps::rest(&person, &s).boxed()),
        ("sessions.revive", steps::revive(&person, &s).boxed()),
        ("logs.groups", steps::log_groups(&person).map(drop).boxed()),
    ];

    for (procedure, said) in failures(calls) {
        assert!(said.starts_with(&format!("{procedure}: ")), "{procedure}: {said}");
    }
}

#[test]
fn mentions_counts_the_rows_whose_words_or_notes_say_it_once_each() {
    let says = |text: &str| serde_json::json!({ "kind": "text", "text": text });
    let row = |parts: Vec<serde_json::Value>| serde_json::json!({ "item": { "role": "agent", "parts": parts } });
    let items = vec![
        row(vec![says("the refund webhook is ready")]),
        row(vec![serde_json::json!({ "kind": "note", "text": "mail: the refund webhook is ready" })]),
        row(vec![serde_json::json!({ "kind": "thinking", "text": "the refund webhook is ready" })]),
        row(vec![says("the refund webhook is ready"), says("the refund webhook is ready, again")]),
    ];
    let transcript: SessionsTranscriptAnswer = serde_json::from_value(serde_json::json!({ "items": items })).unwrap();

    assert_eq!(steps::mentions(&transcript, "refund webhook"), 3);
    assert_eq!(steps::mentions(&transcript, "nightly"), 0);
}
