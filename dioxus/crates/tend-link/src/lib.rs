//! The pipe port a machine is reached through: duplex channels to it, one per lane, so bulk
//! transfers never queue in front of requests, and one-shot scripts run in its shell. A channel's
//! incoming ends only when its connection drops or the other end lets go; the pipe never retires
//! one for being slow or quiet, since liveness belongs to the link above it, read from bytes seen
//! (KI-6). `contract` is the suite every adapter passes; `FakePipe` is the fake.

pub mod contract;
mod fake;
mod link;

use std::collections::BTreeMap;
use std::sync::Arc;

use futures::stream::BoxStream;
pub use tend_world::{BoxFuture, Bytes, MachineId, Output, World};
use tokio::sync::watch;

pub use fake::FakePipe;
pub use link::{DEADLINE, Frame, Link, LinkCredential, PROBE_WAIT, Request, Revision, SLOW_AFTER, Served, serve};

pub trait Pipe: Send + Sync {
    fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>>;
    /// Runs `script` once in `m`'s shell, `sh` reading it on its standard input, and answers how it
    /// ended and what it printed, a script that fails among them. A run whose connection drops
    /// before its answer is `Unreachable`, and the script may have run.
    fn run(&self, m: &MachineId, script: Bytes) -> BoxFuture<'_, Result<Output, LinkFault>>;
}

/// Each lane rides its own connection: control carries requests and answers, streams what sessions
/// and boards send as it happens, bulk uploads and downloads.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Lane {
    Control,
    Streams,
    Bulk,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LinkFault {
    /// The machine's sign-in has run out; it cannot be reached until the person signs in again.
    SignedOut,
    /// The machine cannot be reached now.
    Unreachable,
    /// The machine answered and refused; the words say why.
    Refused(String),
}

/// One channel: what the other end sends, until it lets go or the connection drops, and a way to
/// send to it.
pub struct Channel {
    pub incoming: BoxStream<'static, Bytes>,
    pub outgoing: Box<dyn Outgoing>,
}

/// How a machine receives the channels opened to it, each with its lane: every adapter delivers
/// them on the machine it reaches (`FakePipe::serve`, ssh-iap's far end), and the link's far end
/// answers them.
pub type FarEnds = BoxStream<'static, (Lane, Channel)>;

/// This daemon's link to each machine it reaches, as they are now: D16 starts a machine's `Link`
/// when it adds the machine and drops it when it removes one, through the sender R2 hands it, and
/// whoever reaches another machine (mail, asks, machine work, R2's forwarding) reads its link here.
pub type Links = watch::Receiver<BTreeMap<MachineId, Arc<Link>>>;

/// Dropping it, alone or with its channel, is letting go: the other end's incoming ends once it has
/// everything sent before, and this end's incoming still hears the other end until it lets go too.
pub trait Outgoing: Send {
    /// Sends `bytes` whole and after everything sent before; a dropped channel answers `Unreachable`.
    fn send(&mut self, bytes: Bytes) -> BoxFuture<'_, Result<(), LinkFault>>;
}
