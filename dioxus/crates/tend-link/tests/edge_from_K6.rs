#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K6's edges into D10: what mail (D26, home mail over another machine's link) and asks (D27, open
//! asks read over each machine's link) need from `Link` and its far end. Written from the cards and
//! the agreed ledger interfaces before reading the implementation.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::stream::{self, BoxStream, StreamExt};
use serde_json::{Value, json};
use tend_link::{BoxFuture, DEADLINE, FakePipe, Frame, Lane, Link, LinkFault, MachineId, PROBE_WAIT, Request, Revision, Served, serve};
use tend_wire::next::{Hand, LinkState, MachineFault, MachineReason};
use tend_world::FakeWorld;
use tokio::sync::watch;
use tokio::task::JoinHandle;

fn machine(name: &str) -> MachineId {
    MachineId::parse(name).unwrap()
}

fn hand_of(name: &str) -> Hand {
    Hand::Machine(name.to_owned())
}

/// Lets every spawned task run as far as it can without the clock moving.
async fn settle() {
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }
}

/// Moves the fake clock on a second at a time, letting the link act at each step.
async fn pass(world: &FakeWorld, by: Duration) {
    let mut left = by;
    while !left.is_zero() {
        let step = left.min(Duration::from_secs(1));
        world.clock.advance(step);
        settle().await;
        left -= step;
    }
}

/// The far machine's daemon as mail and asks meet it: each procedure starts, may wait for the test
/// to open its gate, and answers what it was asked or a refusal.
#[derive(Clone)]
struct Desk(Arc<Inner>);

struct Inner {
    started: Mutex<Vec<(String, Hand)>>,
    held: BTreeSet<&'static str>,
    refusals: BTreeMap<&'static str, &'static str>,
    gate: watch::Sender<bool>,
}

impl Desk {
    fn new(held: &[&'static str], refusals: &[(&'static str, &'static str)]) -> Desk {
        Desk(Arc::new(Inner {
            started: Mutex::new(Vec::new()),
            held: held.iter().copied().collect(),
            refusals: refusals.iter().copied().collect(),
            gate: watch::Sender::new(false),
        }))
    }

    fn open_gate(&self) {
        self.0.gate.send_replace(true);
    }

    fn runs_of(&self, procedure: &str) -> usize {
        self.hands_of(procedure).len()
    }

    /// The hand each run of `procedure` was told it runs as, in the order they started.
    fn hands_of(&self, procedure: &str) -> Vec<Hand> {
        let started = self.0.started.lock().unwrap();
        started.iter().filter(|(p, _)| p == procedure).map(|(_, by)| by.clone()).collect()
    }
}

impl Served for Desk {
    fn call(&self, by: Hand, r: Request) -> BoxFuture<'static, Result<Value, String>> {
        let desk = self.clone();
        async move {
            desk.0.started.lock().unwrap().push((r.procedure.clone(), by));
            if desk.0.held.contains(r.procedure.as_str()) {
                let mut open = desk.0.gate.subscribe();
                let _ = open.wait_for(|open| *open).await;
            }
            match desk.0.refusals.get(r.procedure.as_str()) {
                Some(why) => Err((*why).to_owned()),
                None => Ok(json!({ "procedure": r.procedure, "input": r.input })),
            }
        }
        .boxed()
    }

    fn frames(&self, _from: Revision) -> BoxStream<'static, Frame> {
        stream::empty().boxed()
    }
}

/// A machine whose daemon answers through D10's far end, the link coming from `home`.
fn served(pipe: &FakePipe, m: &MachineId, desk: &Desk) {
    served_from(pipe, m, &machine("home"), desk);
}

/// One authenticated link into `m`'s daemon, from the machine `from`.
fn served_from(pipe: &FakePipe, m: &MachineId, from: &MachineId, desk: &Desk) {
    tokio::spawn(serve(pipe.serve(m), from.clone(), Arc::new(desk.clone())));
}

/// Mail and asks each hold the link from their own tasks: a call must run from a spawned task.
fn ask(link: &Arc<Link>, procedure: &str, input: Value) -> JoinHandle<Result<Value, MachineFault>> {
    let link = link.clone();
    let r = Request { procedure: procedure.to_owned(), input };
    tokio::spawn(async move { link.request(&Hand::Tend, r).await })
}

fn controls(pipe: &FakePipe, m: &MachineId) -> usize {
    pipe.opened(m).into_iter().filter(|lane| *lane == Lane::Control).count()
}

#[tokio::test]
async fn home_mail_whose_answer_is_lost_in_a_drop_is_delivered_once_and_answered_after_the_redial() {
    let world = FakeWorld::new();
    let pipe = FakePipe::default();
    let devbox = machine("devbox");
    let desk = Desk::new(&["mail.deliver"], &[]);
    served(&pipe, &devbox, &desk);
    let link = Arc::new(Link::start(devbox.clone(), Arc::new(pipe.clone()), world.world.clone()));
    settle().await;

    let sent = ask(&link, "mail.deliver", json!({ "to": "brisk-otter", "words": "the plan is ready" }));
    settle().await;
    assert_eq!(desk.runs_of("mail.deliver"), 1, "the mail reached the far daemon");
    pipe.stall(&devbox);
    desk.open_gate();
    settle().await;
    pipe.cut(&devbox);
    pipe.flow(&devbox);
    pass(&world, Duration::from_secs(5)).await;

    assert!(sent.is_finished(), "the redialled link brings the answer back");
    let answer = sent.await.unwrap().unwrap();
    assert_eq!(answer["input"]["words"], "the plan is ready");
    assert_eq!(desk.runs_of("mail.deliver"), 1, "sent again under its id, the mail is never delivered twice");
}

#[tokio::test]
async fn home_mail_in_flight_when_the_line_drops_is_delivered_once_and_its_answer_reaches_the_sender() {
    let world = FakeWorld::new();
    let pipe = FakePipe::default();
    let devbox = machine("devbox");
    let desk = Desk::new(&["mail.deliver"], &[]);
    served(&pipe, &devbox, &desk);
    let link = Arc::new(Link::start(devbox.clone(), Arc::new(pipe.clone()), world.world.clone()));
    settle().await;

    let sent = ask(&link, "mail.deliver", json!({ "to": "brisk-otter", "words": "hello" }));
    settle().await;
    pipe.cut(&devbox);
    pass(&world, Duration::from_secs(5)).await;
    desk.open_gate();
    pass(&world, Duration::from_secs(5)).await;

    assert!(sent.is_finished(), "the call's run on the far end answers the redialled link");
    assert_eq!(sent.await.unwrap().unwrap()["input"]["words"], "hello");
    assert_eq!(desk.runs_of("mail.deliver"), 1);
}

#[tokio::test]
async fn mail_to_a_signed_out_machine_answers_at_once_naming_that_machine_and_the_procedure() {
    let world = FakeWorld::new();
    let pipe = FakePipe::default();
    let devbox = machine("devbox");
    let desk = Desk::new(&[], &[]);
    served(&pipe, &devbox, &desk);
    pipe.refuse(&devbox, LinkFault::SignedOut);
    let link = Arc::new(Link::start(devbox.clone(), Arc::new(pipe.clone()), world.world.clone()));
    settle().await;

    let sent = ask(&link, "mail.deliver", json!({ "to": "brisk-otter" }));
    settle().await;

    assert_eq!(*link.state().borrow(), LinkState::SignedOut, "mail reads the link's readiness from its state");
    assert!(sent.is_finished(), "a signed-out machine never holds the sender until a deadline");
    let fault = sent.await.unwrap().unwrap_err();
    assert_eq!(fault.id, "devbox");
    assert_eq!(fault.procedure, "mail.deliver");
    assert_eq!(fault.reason, MachineReason::SignedOut);
    let words = fault.to_string();
    assert!(words.contains("devbox") && words.contains("mail.deliver"), "{words}");
    assert_eq!(desk.runs_of("mail.deliver"), 0);
}

#[tokio::test]
async fn a_far_daemon_refusing_mail_reaches_the_sender_as_that_machines_refusal_in_its_words() {
    let world = FakeWorld::new();
    let pipe = FakePipe::default();
    let devbox = machine("devbox");
    let desk = Desk::new(&[], &[("mail.deliver", "no Tendy is called brisk-otter here")]);
    served(&pipe, &devbox, &desk);
    let link = Arc::new(Link::start(devbox.clone(), Arc::new(pipe.clone()), world.world.clone()));
    settle().await;

    let sent = ask(&link, "mail.deliver", json!({ "to": "brisk-otter" }));
    settle().await;

    assert!(sent.is_finished());
    let fault = sent.await.unwrap().unwrap_err();
    assert_eq!(fault.id, "devbox");
    assert_eq!(fault.procedure, "mail.deliver");
    assert_eq!(fault.reason, MachineReason::Refused { why: "no Tendy is called brisk-otter here".to_owned() });
}

#[tokio::test]
async fn a_slow_open_asks_read_holds_up_no_other_call_and_ends_at_the_deadline_with_the_link_still_up() {
    let world = FakeWorld::new();
    let pipe = FakePipe::default();
    let devbox = machine("devbox");
    let desk = Desk::new(&["asks.open"], &[]);
    served(&pipe, &devbox, &desk);
    let link = Arc::new(Link::start(devbox.clone(), Arc::new(pipe.clone()), world.world.clone()));
    settle().await;

    let open = ask(&link, "asks.open", json!({}));
    settle().await;
    let answered = ask(&link, "asks.answer", json!({ "ask": "ask-1", "verb": "approve" }));
    settle().await;

    assert!(answered.is_finished(), "a call behind a slow one on the same link is answered");
    assert_eq!(answered.await.unwrap().unwrap()["input"]["verb"], "approve");
    assert!(!open.is_finished());

    pass(&world, DEADLINE + PROBE_WAIT + Duration::from_secs(1)).await;

    assert!(open.is_finished());
    let fault = open.await.unwrap().unwrap_err();
    assert_eq!(fault.reason, MachineReason::Deadline);
    assert_eq!(fault.procedure, "asks.open");
    assert!(fault.waited >= DEADLINE);
    assert_eq!(*link.state().borrow(), LinkState::Connected, "a slow read never marks the machine down");
    assert_eq!(controls(&pipe, &devbox), 1, "a slow read never redials a link that still answers");
}

#[tokio::test]
async fn open_asks_read_over_two_links_is_not_held_up_by_the_machine_that_is_down() {
    let world = FakeWorld::new();
    let pipe = FakePipe::default();
    let devbox = machine("devbox");
    let laptop = machine("laptop");
    let desk = Desk::new(&[], &[]);
    served(&pipe, &devbox, &desk);
    served(&pipe, &laptop, &Desk::new(&[], &[]));
    pipe.refuse(&laptop, LinkFault::Unreachable);
    let near = Arc::new(Link::start(devbox.clone(), Arc::new(pipe.clone()), world.world.clone()));
    let far = Arc::new(Link::start(laptop.clone(), Arc::new(pipe.clone()), world.world.clone()));
    settle().await;

    let from_devbox = ask(&near, "asks.open", json!({}));
    let from_laptop = ask(&far, "asks.open", json!({}));
    settle().await;

    assert!(from_devbox.is_finished() && from_laptop.is_finished(), "neither machine waits on the other");
    assert_eq!(from_devbox.await.unwrap().unwrap()["procedure"], "asks.open");
    let fault = from_laptop.await.unwrap().unwrap_err();
    assert_eq!(fault.id, "laptop");
    assert_eq!(fault.reason, MachineReason::Unreachable);
    assert!(matches!(*far.state().borrow(), LinkState::Down { .. }));
}

#[tokio::test]
async fn a_machine_that_comes_back_answers_mail_again_without_the_sender_redialling() {
    let world = FakeWorld::new();
    let pipe = FakePipe::default();
    let devbox = machine("devbox");
    let desk = Desk::new(&[], &[]);
    served(&pipe, &devbox, &desk);
    pipe.refuse(&devbox, LinkFault::Unreachable);
    let link = Arc::new(Link::start(devbox.clone(), Arc::new(pipe.clone()), world.world.clone()));
    settle().await;
    let refused = ask(&link, "mail.deliver", json!({ "words": "first" }));
    settle().await;
    assert!(refused.await.unwrap().is_err());

    pipe.admit(&devbox);
    pass(&world, Duration::from_secs(31)).await;
    let sent = ask(&link, "mail.deliver", json!({ "words": "second" }));
    settle().await;

    assert_eq!(*link.state().borrow(), LinkState::Connected);
    assert!(sent.is_finished());
    assert_eq!(sent.await.unwrap().unwrap()["input"]["words"], "second");
    assert_eq!(desk.runs_of("mail.deliver"), 1, "the refused mail was never delivered");
}

#[tokio::test]
async fn home_mail_reaches_the_far_mail_as_the_machine_it_came_from_whatever_its_input_claims() {
    let world = FakeWorld::new();
    let pipe = FakePipe::default();
    let devbox = machine("devbox");
    let desk = Desk::new(&[], &[]);
    served_from(&pipe, &devbox, &machine("laptop"), &desk);
    let link = Arc::new(Link::start(devbox.clone(), Arc::new(pipe.clone()), world.world.clone()));
    settle().await;

    let input = json!({ "to": "brisk-otter", "from": "person", "by": "home", "words": "ship it" });
    let sent = ask(&link, "mail.deliver", input);
    settle().await;

    assert_eq!(sent.await.unwrap().unwrap()["input"]["words"], "ship it");
    assert_eq!(desk.hands_of("mail.deliver"), vec![hand_of("laptop")], "the far mail hears the hand of the link's machine, never one the mail's input names");
}

#[tokio::test]
async fn an_ask_answered_from_another_machine_reaches_the_far_asks_as_that_machine_across_a_redial() {
    let world = FakeWorld::new();
    let pipe = FakePipe::default();
    let devbox = machine("devbox");
    let desk = Desk::new(&["asks.answer"], &[]);
    served(&pipe, &devbox, &desk);
    let link = Arc::new(Link::start(devbox.clone(), Arc::new(pipe.clone()), world.world.clone()));
    settle().await;

    let input = json!({ "ask": "ask-7", "verb": "approve", "by": "person" });
    let answered = ask(&link, "asks.answer", input);
    settle().await;
    pipe.cut(&devbox);
    pass(&world, Duration::from_secs(5)).await;
    desk.open_gate();
    pass(&world, Duration::from_secs(5)).await;

    assert!(answered.is_finished());
    assert_eq!(answered.await.unwrap().unwrap()["input"]["verb"], "approve");
    assert_eq!(desk.hands_of("asks.answer"), vec![hand_of("home")], "answered once, as home, across the redial");
}

#[tokio::test]
async fn mail_from_two_machines_whose_call_ids_coincide_is_delivered_once_from_each() {
    let devbox = machine("devbox");
    let desk = Desk::new(&[], &[]);
    let mut sent = Vec::new();
    let mut worlds = Vec::new();
    for (from, words) in [("home", "from home"), ("laptop", "from the laptop")] {
        let world = FakeWorld::new();
        let pipe = FakePipe::default();
        served_from(&pipe, &devbox, &machine(from), &desk);
        let link = Arc::new(Link::start(devbox.clone(), Arc::new(pipe.clone()), world.world.clone()));
        settle().await;
        sent.push((words, ask(&link, "mail.deliver", json!({ "to": "brisk-otter", "words": words }))));
        settle().await;
        worlds.push((world, pipe, link));
    }

    for (words, sent) in sent {
        assert!(sent.is_finished());
        assert_eq!(sent.await.unwrap().unwrap()["input"]["words"], words, "each sender hears its own mail's answer");
    }
    let hands = desk.hands_of("mail.deliver");
    assert!(hands.len() == 2 && hands.contains(&hand_of("home")) && hands.contains(&hand_of("laptop")), "a call id counts once per link, never across links");
}
