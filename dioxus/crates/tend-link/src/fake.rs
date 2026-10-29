//! Channels in memory. A test serves a machine and takes the far end of every channel opened to it,
//! or has the machine echo; it can refuse opens, stall every channel's bytes both ways, and cut every
//! channel at once, as a dropped connection would.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use futures::channel::mpsc;
use futures::future::ready;
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};

use crate::{BoxFuture, Bytes, Channel, Lane, LinkFault, MachineId, Outgoing, Pipe};

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

enum Far {
    Served(mpsc::UnboundedSender<(Lane, Channel)>),
    Echo,
}

/// One channel's two ends; end 0 opened it.
struct Duplex {
    inboxes: [mpsc::UnboundedSender<Bytes>; 2],
    held: Vec<(usize, Bytes)>,
    cut: bool,
    echo: bool,
}

#[derive(Default)]
struct Machine {
    far: Option<Far>,
    refusing: Option<LinkFault>,
    stalled: bool,
    channels: Vec<Duplex>,
    opened: Vec<Lane>,
}

#[derive(Default)]
struct Pipes {
    machines: BTreeMap<MachineId, Machine>,
}

impl Pipes {
    fn send(&mut self, m: &MachineId, channel: usize, from: usize, bytes: Bytes) -> Result<(), LinkFault> {
        let machine = self.machines.get_mut(m).ok_or(LinkFault::Unreachable)?;
        let stalled = machine.stalled;
        let duplex = machine.channels.get_mut(channel).filter(|duplex| !duplex.cut).ok_or(LinkFault::Unreachable)?;
        let to = if duplex.echo { from } else { 1 - from };
        if stalled {
            duplex.held.push((to, bytes));
            return Ok(());
        }
        duplex.inboxes[to].unbounded_send(bytes).map_err(|_| LinkFault::Unreachable)
    }
}

#[derive(Default, Clone)]
pub struct FakePipe {
    pipes: Arc<Mutex<Pipes>>,
}

impl FakePipe {
    /// The far end of every channel opened to `m` from now on, with its lane.
    pub fn serve(&self, m: &MachineId) -> BoxStream<'static, (Lane, Channel)> {
        let (far, ends) = mpsc::unbounded();
        self.machine(m, |machine| machine.far = Some(Far::Served(far)));
        ends.boxed()
    }

    /// Every channel opened to `m` from now on sends back every byte it is sent.
    pub fn echo(&self, m: &MachineId) {
        self.machine(m, |machine| machine.far = Some(Far::Echo));
    }

    /// Opens to `m` fail with `fault` until `admit`.
    pub fn refuse(&self, m: &MachineId, fault: LinkFault) {
        self.machine(m, |machine| machine.refusing = Some(fault));
    }

    pub fn admit(&self, m: &MachineId) {
        self.machine(m, |machine| machine.refusing = None);
    }

    /// Bytes on every channel to `m`, either way, are held until `flow`; the channels stay open.
    pub fn stall(&self, m: &MachineId) {
        self.machine(m, |machine| machine.stalled = true);
    }

    /// Lets every held byte through, in the order it was sent.
    pub fn flow(&self, m: &MachineId) {
        self.machine(m, |machine| {
            machine.stalled = false;
            for duplex in &mut machine.channels {
                for (to, bytes) in duplex.held.drain(..) {
                    let _ = duplex.inboxes[to].unbounded_send(bytes);
                }
            }
        });
    }

    /// Every channel open to `m` drops: both ends' incoming end, and their sends answer `Unreachable`.
    /// What was held is lost. Opens after it get new channels.
    pub fn cut(&self, m: &MachineId) {
        self.machine(m, |machine| {
            for duplex in &mut machine.channels {
                duplex.cut = true;
                duplex.held.clear();
                duplex.inboxes.iter().for_each(mpsc::UnboundedSender::close_channel);
            }
        });
    }

    /// Every lane opened to `m`, in order.
    pub fn opened(&self, m: &MachineId) -> Vec<Lane> {
        lock(&self.pipes).machines.get(m).map(|machine| machine.opened.clone()).unwrap_or_default()
    }

    fn machine(&self, m: &MachineId, change: impl FnOnce(&mut Machine)) {
        change(lock(&self.pipes).machines.entry(m.clone()).or_default());
    }

    fn end(&self, m: &MachineId, channel: usize, end: usize, incoming: mpsc::UnboundedReceiver<Bytes>) -> Channel {
        let outgoing = FakeOutgoing { pipes: self.pipes.clone(), machine: m.clone(), channel, end };
        Channel { incoming: incoming.boxed(), outgoing: Box::new(outgoing) }
    }

    fn dial(&self, m: &MachineId, lane: Lane) -> Result<Channel, LinkFault> {
        let mut pipes = lock(&self.pipes);
        let machine = pipes.machines.get_mut(m).ok_or(LinkFault::Unreachable)?;
        if let Some(fault) = &machine.refusing {
            return Err(fault.clone());
        }
        let echo = match &machine.far {
            Some(Far::Echo) => true,
            Some(Far::Served(far)) if !far.is_closed() => false,
            _ => return Err(LinkFault::Unreachable),
        };
        let ((near_inbox, near), (far_inbox, far)) = (mpsc::unbounded(), mpsc::unbounded());
        let channel = machine.channels.len();
        machine.channels.push(Duplex { inboxes: [near_inbox, far_inbox], held: Vec::new(), cut: false, echo });
        machine.opened.push(lane);
        if let Some(Far::Served(served)) = &machine.far {
            served.unbounded_send((lane, self.end(m, channel, 1, far))).map_err(|_| LinkFault::Unreachable)?;
        }
        Ok(self.end(m, channel, 0, near))
    }
}

impl Pipe for FakePipe {
    fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>> {
        ready(self.dial(m, lane)).boxed()
    }
}

struct FakeOutgoing {
    pipes: Arc<Mutex<Pipes>>,
    machine: MachineId,
    channel: usize,
    end: usize,
}

impl Outgoing for FakeOutgoing {
    fn send(&mut self, bytes: Bytes) -> BoxFuture<'_, Result<(), LinkFault>> {
        ready(lock(&self.pipes).send(&self.machine, self.channel, self.end, bytes)).boxed()
    }
}
