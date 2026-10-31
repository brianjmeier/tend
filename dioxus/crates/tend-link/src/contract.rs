//! The suite every `Pipe` adapter passes, `pipe` for its lanes and `shell` for its scripts, against
//! `FakePipe` on every run and against a real machine when a person runs it by hand. It panics,
//! naming the clause, on the first one an adapter breaks.

use std::time::Duration;

use futures::StreamExt;
use futures::future::{Either, select};
use tend_world::Exit;

use crate::{Bytes, Channel, Lane, MachineId, Output, Pipe, World};

/// How long the suite waits for bytes to come back before it fails the adapter.
pub const WAIT: Duration = Duration::from_secs(30);

/// Longer than any request's deadline: a channel quiet this long is still open (KI-6).
pub const QUIET: Duration = Duration::from_secs(5 * 60);

/// What `shell` runs: a line on each of its two streams, then a failure of its own.
pub const SCRIPT: &str = "printf 'tend-contract out\\n'\nprintf 'tend-contract err\\n' >&2\nexit 3\n";

async fn round_trip(channel: &mut Channel, lane: Lane, w: &World) {
    let sent: Vec<Bytes> = (1..=3).map(|n| Bytes::from(format!("tend-contract {n}\n"))).collect();
    for bytes in &sent {
        if let Err(fault) = channel.outgoing.send(bytes.clone()).await {
            panic!("the {lane:?} channel would not send: {fault:?}");
        }
    }
    let wanted = sent.concat();
    let mut back = Vec::new();
    while back.len() < wanted.len() {
        match select(channel.incoming.next(), w.timers.sleep_until(w.clock.now() + WAIT)).await {
            Either::Left((Some(bytes), _)) => back.extend_from_slice(&bytes),
            Either::Left((None, _)) => panic!("the {lane:?} channel ended"),
            Either::Right(_) => panic!("the {lane:?} channel sent nothing back within {} s", WAIT.as_secs()),
        }
    }
    assert_eq!(back, wanted, "the {lane:?} channel did not carry bytes whole and in order");
}

/// Sends a last line and drops the outgoing: the line still comes back, and then the incoming ends,
/// since the echo lets go once what it hears ends.
async fn let_go(Channel { incoming, mut outgoing }: Channel, lane: Lane, w: &World) {
    let last = Bytes::from_static(b"tend-contract last\n");
    if let Err(fault) = outgoing.send(last.clone()).await {
        panic!("the {lane:?} channel would not send: {fault:?}");
    }
    drop(outgoing);
    match select(incoming.collect::<Vec<Bytes>>(), w.timers.sleep_until(w.clock.now() + WAIT)).await {
        Either::Left((back, _)) => assert_eq!(back.concat(), last, "the {lane:?} channel ended without sending back what was sent"),
        Either::Right(_) => panic!("the {lane:?} channel did not end within {} s of letting go", WAIT.as_secs()),
    }
}

/// Every lane to `echo`, a machine whose far end sends back every byte and lets go once what it
/// hears ends, opens, carries bytes whole and in order, and still does after a quiet spell longer
/// than any request's deadline; once the near end stops sending, it still hears what it sent and
/// then its incoming ends. `pass` lets the given amount of time pass on `w`'s clock, as
/// `tend_world::contract::time`'s does.
pub async fn pipe(p: &dyn Pipe, echo: &MachineId, w: &World, pass: impl AsyncFn(Duration)) {
    for lane in [Lane::Control, Lane::Streams, Lane::Bulk] {
        let mut channel = match p.open(echo, lane).await {
            Ok(channel) => channel,
            Err(fault) => panic!("the {lane:?} channel to {echo} would not open: {fault:?}"),
        };
        round_trip(&mut channel, lane, w).await;
        pass(QUIET).await;
        round_trip(&mut channel, lane, w).await;
        let_go(channel, lane, w).await;
    }
}

/// `SCRIPT` run on `sh`, a machine whose shell is `sh`, comes back as its shell ran it: what it
/// printed on each stream, whole and apart, and how it ended; a script that fails is answered, never
/// a fault.
pub async fn shell(p: &dyn Pipe, sh: &MachineId, w: &World) {
    let ran = Output { exit: Exit::Code(3), stdout: Bytes::from_static(b"tend-contract out\n"), stderr: Bytes::from_static(b"tend-contract err\n") };
    match select(p.run(sh, Bytes::from_static(SCRIPT.as_bytes())), w.timers.sleep_until(w.clock.now() + WAIT)).await {
        Either::Left((Ok(output), _)) => assert_eq!(output, ran, "the script run on {sh} did not come back as its shell ran it"),
        Either::Left((Err(fault), _)) => panic!("the script run on {sh} failed as {fault:?}, where a script that fails is answered"),
        Either::Right(_) => panic!("the script run on {sh} was not answered within {} s", WAIT.as_secs()),
    }
}
