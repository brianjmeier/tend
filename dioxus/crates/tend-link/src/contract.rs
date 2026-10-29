//! The suite every `Pipe` adapter passes, against `FakePipe` on every run and against a real machine
//! when a person runs it by hand. It panics, naming the clause, on the first one an adapter breaks.

use std::time::Duration;

use futures::StreamExt;
use futures::future::{Either, select};

use crate::{Bytes, Channel, Lane, MachineId, Pipe, World};

/// How long the suite waits for bytes to come back before it fails the adapter.
pub const WAIT: Duration = Duration::from_secs(30);

/// Longer than any request's deadline: a channel quiet this long is still open (KI-6).
pub const QUIET: Duration = Duration::from_secs(5 * 60);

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

/// Every lane to `echo`, a machine whose far end sends back every byte, opens, carries bytes whole
/// and in order, and still does after a quiet spell longer than any request's deadline. `pass` lets
/// the given amount of time pass on `w`'s clock, as `tend_world::contract::time`'s does.
pub async fn pipe(p: &dyn Pipe, echo: &MachineId, w: &World, pass: impl AsyncFn(Duration)) {
    for lane in [Lane::Control, Lane::Streams, Lane::Bulk] {
        let mut channel = match p.open(echo, lane).await {
            Ok(channel) => channel,
            Err(fault) => panic!("the {lane:?} channel to {echo} would not open: {fault:?}"),
        };
        round_trip(&mut channel, lane, w).await;
        pass(QUIET).await;
        round_trip(&mut channel, lane, w).await;
    }
}
