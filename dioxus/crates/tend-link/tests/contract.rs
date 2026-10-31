#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::panic::AssertUnwindSafe;
use std::pin::pin;
use std::time::Duration;

use futures::future::{Either, select};
use futures::{FutureExt, StreamExt};
use tend_link::{BoxFuture, Bytes, Channel, FakePipe, Lane, LinkFault, MachineId, Output, Pipe, World, contract};
use tend_world::{Exit, FakeWorld};

fn devbox() -> MachineId {
    MachineId::parse("devbox").unwrap()
}

fn message(payload: Box<dyn std::any::Any + Send>) -> String {
    payload.downcast_ref::<String>().cloned().or_else(|| payload.downcast_ref::<&str>().map(|text| (*text).to_owned())).unwrap_or_default()
}

/// devbox's shell, as far as the suite reaches it: the suite's script answered as `sh` answers it,
/// any other script as one `sh` could not run.
fn sh(script: Bytes) -> Output {
    match script == contract::SCRIPT {
        true => Output { exit: Exit::Code(3), stdout: Bytes::from_static(b"tend-contract out\n"), stderr: Bytes::from_static(b"tend-contract err\n") },
        false => Output { exit: Exit::Code(127), stdout: Bytes::new(), stderr: Bytes::from_static(b"sh: not the script the suite runs\n") },
    }
}

fn shelled() -> FakePipe {
    let pipe = FakePipe::default();
    pipe.shell(&devbox(), sh);
    pipe
}

async fn shell_broken_by(pipe: &dyn Pipe) -> String {
    let w = FakeWorld::new();
    message(AssertUnwindSafe(contract::shell(pipe, &devbox(), &w.world)).catch_unwind().await.unwrap_err())
}

const PATIENCE: Duration = Duration::from_secs(5);

/// A pipe that retires a channel once nothing has come back on it for `PATIENCE`.
struct Impatient {
    pipe: FakePipe,
    world: World,
}

impl Pipe for Impatient {
    fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>> {
        let opened = self.pipe.open(m, lane);
        async move {
            let Channel { incoming, outgoing } = opened.await?;
            let deadline = self.world.clock.now() + PATIENCE;
            let incoming = futures::stream::unfold((incoming, self.world.clone(), deadline), |(mut incoming, world, deadline)| async move {
                if world.clock.now() >= deadline {
                    return None;
                }
                let bytes = incoming.next().await?;
                let deadline = world.clock.now() + PATIENCE;
                Some((bytes, (incoming, world, deadline)))
            })
            .boxed();
            Ok(Channel { incoming, outgoing })
        }
        .boxed()
    }

    fn run(&self, m: &MachineId, script: Bytes) -> BoxFuture<'_, Result<Output, LinkFault>> {
        self.pipe.run(m, script)
    }
}

/// A pipe whose incoming goes on after the other end lets go, as one that never reads that end would.
struct Lingering(FakePipe);

impl Pipe for Lingering {
    fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>> {
        let opened = self.0.open(m, lane);
        async move {
            let Channel { incoming, outgoing } = opened.await?;
            Ok(Channel { incoming: incoming.chain(futures::stream::pending()).boxed(), outgoing })
        }
        .boxed()
    }

    fn run(&self, m: &MachineId, script: Bytes) -> BoxFuture<'_, Result<Output, LinkFault>> {
        self.0.run(m, script)
    }
}

/// A pipe that answers a script that fails as a fault, as one reading every failure as its link's would.
struct Faulting(FakePipe);

impl Pipe for Faulting {
    fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>> {
        self.0.open(m, lane)
    }

    fn run(&self, m: &MachineId, script: Bytes) -> BoxFuture<'_, Result<Output, LinkFault>> {
        let ran = self.0.run(m, script);
        async move {
            let output = ran.await?;
            if output.succeeded() { Ok(output) } else { Err(LinkFault::Unreachable) }
        }
        .boxed()
    }
}

/// A pipe that hands back what a script printed on both its streams as one.
struct Merging(FakePipe);

impl Pipe for Merging {
    fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>> {
        self.0.open(m, lane)
    }

    fn run(&self, m: &MachineId, script: Bytes) -> BoxFuture<'_, Result<Output, LinkFault>> {
        let ran = self.0.run(m, script);
        async move {
            let Output { exit, stdout, stderr } = ran.await?;
            Ok(Output { exit, stdout: Bytes::from([stdout, stderr].concat()), stderr: Bytes::new() })
        }
        .boxed()
    }
}

async fn served(pipe: &FakePipe, lane: Lane) -> (Channel, Channel) {
    let mut far = pipe.serve(&devbox());
    let near = pipe.open(&devbox(), lane).await.unwrap();
    let (opened_on, far_end) = far.next().await.unwrap();
    assert_eq!(opened_on, lane);
    (near, far_end)
}

#[tokio::test]
async fn the_fake_pipe_passes_the_contract() {
    let w = FakeWorld::new();
    let pipe = FakePipe::default();
    pipe.echo(&devbox());

    contract::pipe(&pipe, &devbox(), &w.world, async |by| w.clock.advance(by)).await;
}

#[tokio::test]
async fn the_fake_pipes_shell_passes_the_contract() {
    let w = FakeWorld::new();

    contract::shell(&shelled(), &devbox(), &w.world).await;
}

#[tokio::test]
async fn the_contract_fails_a_pipe_that_answers_a_script_that_fails_as_a_fault() {
    let failed = shell_broken_by(&Faulting(shelled())).await;

    assert!(failed.contains("failed as Unreachable"), "{failed}");
}

#[tokio::test]
async fn the_contract_fails_a_pipe_that_hands_back_both_streams_of_a_script_as_one() {
    let failed = shell_broken_by(&Merging(shelled())).await;

    assert!(failed.contains("did not come back as its shell ran it"), "{failed}");
}

#[tokio::test]
async fn a_run_on_a_machine_with_no_shell_is_unreachable_and_a_refused_one_says_why() {
    let pipe = FakePipe::default();
    let script = Bytes::from_static(b"true\n");
    let run = || pipe.run(&devbox(), script.clone());

    assert_eq!(run().await, Err(LinkFault::Unreachable));
    pipe.shell(&devbox(), sh);
    pipe.refuse(&devbox(), LinkFault::SignedOut);
    assert_eq!(run().await, Err(LinkFault::SignedOut), "a signed-out machine runs nothing");
    pipe.admit(&devbox());
    assert_eq!(run().await, Ok(sh(script.clone())), "a machine's shell answers with no far end serving it");
}

// traces: C7 not "KI-6: liveness from a slow request"
#[tokio::test]
async fn the_contract_fails_a_pipe_that_retires_a_channel_for_going_quiet() {
    let w = FakeWorld::new();
    let pipe = FakePipe::default();
    pipe.echo(&devbox());
    let impatient = Impatient { pipe, world: w.world.clone() };

    let failed = AssertUnwindSafe(contract::pipe(&impatient, &devbox(), &w.world, async |by| w.clock.advance(by))).catch_unwind().await.unwrap_err();

    assert!(message(failed).contains("the Control channel ended"));
}

#[tokio::test]
async fn the_contract_fails_a_pipe_whose_incoming_goes_on_after_the_other_end_lets_go() {
    let w = FakeWorld::new();
    let pipe = FakePipe::default();
    pipe.echo(&devbox());
    let (lingering, echo) = (Lingering(pipe), devbox());
    let suite = AssertUnwindSafe(contract::pipe(&lingering, &echo, &w.world, async |by| w.clock.advance(by))).catch_unwind();
    let clock = async {
        loop {
            tokio::task::yield_now().await;
            w.clock.advance(contract::WAIT);
        }
    };

    let Either::Left((finished, _)) = select(pin!(suite), pin!(clock)).await;

    assert!(message(finished.unwrap_err()).contains("the Control channel did not end"));
}

#[tokio::test]
async fn a_far_end_that_lets_go_of_its_channel_ends_the_near_ends_incoming_once_it_has_what_was_sent() {
    let pipe = FakePipe::default();
    let (mut near, mut far) = served(&pipe, Lane::Control).await;

    far.outgoing.send(Bytes::from_static(b"answer")).await.unwrap();
    drop(far);

    assert_eq!(near.incoming.next().await, Some(Bytes::from_static(b"answer")));
    assert_eq!(near.incoming.next().now_or_never(), Some(None), "the near end still hears a far end that let go");
}

#[tokio::test]
async fn an_end_that_stops_sending_ends_what_the_other_end_hears_and_still_hears_it() {
    let pipe = FakePipe::default();
    let (near, mut far) = served(&pipe, Lane::Streams).await;
    let Channel { mut incoming, outgoing } = near;

    drop(outgoing);
    far.outgoing.send(Bytes::from_static(b"frame")).await.unwrap();

    assert_eq!(far.incoming.next().now_or_never(), Some(None), "the far end still hears a near end that stopped sending");
    assert_eq!(incoming.next().await, Some(Bytes::from_static(b"frame")));
}

#[tokio::test]
async fn an_end_that_lets_go_on_a_stalled_machine_ends_the_other_only_after_what_was_held() {
    let pipe = FakePipe::default();
    let (mut near, mut far) = served(&pipe, Lane::Control).await;
    pipe.stall(&devbox());

    far.outgoing.send(Bytes::from_static(b"held")).await.unwrap();
    drop(far);
    let while_stalled = near.incoming.next().now_or_never();
    pipe.flow(&devbox());

    assert_eq!(while_stalled, None, "the stall let the far end's bytes or its end through");
    assert_eq!(near.incoming.next().await, Some(Bytes::from_static(b"held")));
    assert_eq!(near.incoming.next().now_or_never(), Some(None));
}

// traces: C7 not "KI-6: liveness from a slow request"
#[tokio::test]
async fn a_stalled_channel_is_slow_not_dead_and_delivers_what_it_held_once_it_flows() {
    let pipe = FakePipe::default();
    let (mut near, mut far) = served(&pipe, Lane::Control).await;
    pipe.stall(&devbox());

    near.outgoing.send(Bytes::from_static(b"request")).await.unwrap();

    assert_eq!(far.incoming.next().now_or_never(), None);
    pipe.flow(&devbox());
    assert_eq!(far.incoming.next().await, Some(Bytes::from_static(b"request")));
    far.outgoing.send(Bytes::from_static(b"answer")).await.unwrap();
    assert_eq!(near.incoming.next().await, Some(Bytes::from_static(b"answer")));
}

#[tokio::test]
async fn a_cut_drops_every_channel_to_the_machine_and_a_redial_gets_a_fresh_one() {
    let pipe = FakePipe::default();
    let mut far = pipe.serve(&devbox());
    let mut control = pipe.open(&devbox(), Lane::Control).await.unwrap();
    let mut bulk = pipe.open(&devbox(), Lane::Bulk).await.unwrap();

    pipe.cut(&devbox());

    assert_eq!(control.incoming.next().await, None);
    assert_eq!(bulk.outgoing.send(Bytes::from_static(b"upload")).await, Err(LinkFault::Unreachable));
    let mut redialled = pipe.open(&devbox(), Lane::Control).await.unwrap();
    let ends: Vec<(Lane, Channel)> = far.by_ref().take(3).collect().await;
    let (_, mut fresh) = ends.into_iter().last().unwrap();
    redialled.outgoing.send(Bytes::from_static(b"hello again")).await.unwrap();
    assert_eq!(fresh.incoming.next().await, Some(Bytes::from_static(b"hello again")));
}

#[tokio::test]
async fn an_open_to_a_machine_no_one_serves_is_unreachable_and_a_refused_one_says_why() {
    let pipe = FakePipe::default();

    assert!(matches!(pipe.open(&devbox(), Lane::Control).await, Err(LinkFault::Unreachable)));
    let _far = pipe.serve(&devbox());
    pipe.refuse(&devbox(), LinkFault::SignedOut);
    assert!(matches!(pipe.open(&devbox(), Lane::Control).await, Err(LinkFault::SignedOut)));
    pipe.admit(&devbox());
    assert!(pipe.open(&devbox(), Lane::Control).await.is_ok());
}

#[tokio::test]
async fn a_machine_that_stopped_serving_is_unreachable_and_no_lane_opens() {
    let pipe = FakePipe::default();
    drop(pipe.serve(&devbox()));

    assert!(matches!(pipe.open(&devbox(), Lane::Streams).await, Err(LinkFault::Unreachable)));
    assert_eq!(pipe.opened(&devbox()), []);
}

#[tokio::test]
async fn every_lane_opened_is_kept_in_order() {
    let pipe = FakePipe::default();
    pipe.echo(&devbox());

    for lane in [Lane::Bulk, Lane::Control, Lane::Bulk] {
        pipe.open(&devbox(), lane).await.unwrap();
    }

    assert_eq!(pipe.opened(&devbox()), vec![Lane::Bulk, Lane::Control, Lane::Bulk]);
}
