#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::panic::AssertUnwindSafe;

use acceptance::{DaemonHandle, Daemons, Fakes, Harness, steps};
use futures::FutureExt;
use futures::future::BoxFuture;
use tend_wire::r#gen::types::SessionsAwaitInputSessionUntil as Until;
use tend_wire::next::SessionId;
use tend_wire::transcript::{Item, Part, Row, Transcript};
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
    let owed: Vec<(&str, BoxFuture<'_, ()>)> = vec![
        ("holdings", steps::holdings(&person, &s).map(drop).boxed()),
        ("mail", steps::mail(&d, &s, &s, "the refund webhook is ready").boxed()),
        ("raise_ask", steps::raise_ask(&d, &s, "Should refunds go out nightly?").map(drop).boxed()),
        ("hold", steps::hold(&d, "judge").map(drop).boxed()),
        ("cancel", steps::cancel(&d, "judge").boxed()),
        ("settled", steps::settled(&d, "judge").map(drop).boxed()),
        ("hand_over", steps::hand_over(&d, 0).boxed()),
        ("logged", steps::logged(&d, 0).map(drop).boxed()),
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
    ];

    for (procedure, said) in failures(calls) {
        assert!(said.starts_with(&format!("{procedure}: ")), "{procedure}: {said}");
    }
}

fn row(parts: Vec<Part>) -> Row {
    Row { item: Item { role: "agent".to_owned(), parts, at: None }, cursor: None }
}

#[test]
fn mentions_counts_the_rows_whose_words_or_notes_say_it_once_each() {
    let says = |text: &str| Part::Text { text: text.to_owned() };
    let transcript = Transcript {
        epoch: 1,
        revision: 4,
        status: "idle".to_owned(),
        busy: None,
        status_line: None,
        items: vec![
            row(vec![says("the refund webhook is ready")]),
            row(vec![Part::Note { text: "mail: the refund webhook is ready".to_owned(), note: None }]),
            row(vec![Part::Thinking { text: "the refund webhook is ready".to_owned() }]),
            row(vec![says("the refund webhook is ready"), says("the refund webhook is ready, again")]),
        ],
    };

    assert_eq!(steps::mentions(&transcript, "refund webhook"), 3);
    assert_eq!(steps::mentions(&transcript, "nightly"), 0);
}
