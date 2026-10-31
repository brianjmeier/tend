//! Channels in memory. A test serves a machine and takes the far end of every channel opened to it,
//! or has the machine echo, and says what the machine's shell answers each script run on it; it can
//! refuse opens and runs, stall every channel's bytes both ways, and cut every channel at once, as a
//! dropped connection would. An end that drops its outgoing ends what the other end hears, after
//! everything it sent, as a far end letting go of its connection does.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use futures::channel::mpsc;
use futures::future::ready;
use futures::{FutureExt, StreamExt};

use crate::{BoxFuture, Bytes, Channel, FarEnds, Lane, LinkFault, MachineId, Outgoing, Output, Pipe};

type Shell = Arc<dyn Fn(Bytes) -> Output + Send + Sync>;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

enum Far {
    Served(mpsc::UnboundedSender<(Lane, Channel)>),
    Echo,
}

/// One channel's two ends; end 0 opened it. What an end sends is bytes, or `None` once it lets go.
struct Duplex {
    inboxes: [mpsc::UnboundedSender<Bytes>; 2],
    held: Vec<(usize, Option<Bytes>)>,
    cut: bool,
    echo: bool,
}

fn deliver(inbox: &mpsc::UnboundedSender<Bytes>, sent: Option<Bytes>) -> Result<(), LinkFault> {
    match sent {
        Some(bytes) => inbox.unbounded_send(bytes).map_err(|_| LinkFault::Unreachable),
        None => {
            inbox.close_channel();
            Ok(())
        }
    }
}

#[derive(Default)]
struct Machine {
    far: Option<Far>,
    shell: Option<Shell>,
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
    fn send(&mut self, m: &MachineId, channel: usize, from: usize, sent: Option<Bytes>) -> Result<(), LinkFault> {
        let machine = self.machines.get_mut(m).ok_or(LinkFault::Unreachable)?;
        let stalled = machine.stalled;
        let duplex = machine.channels.get_mut(channel).filter(|duplex| !duplex.cut).ok_or(LinkFault::Unreachable)?;
        let to = if duplex.echo { from } else { 1 - from };
        if stalled {
            duplex.held.push((to, sent));
            return Ok(());
        }
        deliver(&duplex.inboxes[to], sent)
    }
}

#[derive(Default, Clone)]
pub struct FakePipe {
    pipes: Arc<Mutex<Pipes>>,
}

impl FakePipe {
    /// The far end of every channel opened to `m` from now on, with its lane.
    pub fn serve(&self, m: &MachineId) -> FarEnds {
        let (far, ends) = mpsc::unbounded();
        self.machine(m, |machine| machine.far = Some(Far::Served(far)));
        ends.boxed()
    }

    /// Every channel opened to `m` from now on sends back every byte it is sent, and ends once what
    /// it is sent ends.
    pub fn echo(&self, m: &MachineId) {
        self.machine(m, |machine| machine.far = Some(Far::Echo));
    }

    /// Every script run on `m` from now on is answered by `sh`, as `m`'s shell would answer it,
    /// whether or not anything serves `m`'s lanes.
    pub fn shell(&self, m: &MachineId, sh: impl Fn(Bytes) -> Output + Send + Sync + 'static) {
        self.machine(m, |machine| machine.shell = Some(Arc::new(sh)));
    }

    /// Opens to `m` and scripts run on it fail with `fault` until `admit`.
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

    /// Lets everything held through, in the order it was sent, the end of an end that let go last.
    pub fn flow(&self, m: &MachineId) {
        self.machine(m, |machine| {
            machine.stalled = false;
            for duplex in &mut machine.channels {
                for (to, sent) in duplex.held.drain(..) {
                    let _ = deliver(&duplex.inboxes[to], sent);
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
        let ((near_inbox, near), (far_inbox, far)) = (mpsc::unbounded(), mpsc::unbounded());
        let (channel, served) = {
            let mut pipes = lock(&self.pipes);
            let machine = pipes.machines.get_mut(m).ok_or(LinkFault::Unreachable)?;
            if let Some(fault) = &machine.refusing {
                return Err(fault.clone());
            }
            let served = match &machine.far {
                Some(Far::Echo) => None,
                Some(Far::Served(served)) if !served.is_closed() => Some(served.clone()),
                _ => return Err(LinkFault::Unreachable),
            };
            machine.channels.push(Duplex { inboxes: [near_inbox, far_inbox], held: Vec::new(), cut: false, echo: served.is_none() });
            machine.opened.push(lane);
            (machine.channels.len() - 1, served)
        };
        // Outside the lock: a far end the machine no longer takes is dropped here, and its drop locks.
        if let Some(served) = served {
            served.unbounded_send((lane, self.end(m, channel, 1, far))).map_err(|_| LinkFault::Unreachable)?;
        }
        Ok(self.end(m, channel, 0, near))
    }

    fn sh(&self, m: &MachineId) -> Result<Shell, LinkFault> {
        let pipes = lock(&self.pipes);
        let machine = pipes.machines.get(m).ok_or(LinkFault::Unreachable)?;
        if let Some(fault) = &machine.refusing {
            return Err(fault.clone());
        }
        machine.shell.clone().ok_or(LinkFault::Unreachable)
    }
}

impl Pipe for FakePipe {
    fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>> {
        ready(self.dial(m, lane)).boxed()
    }

    fn run(&self, m: &MachineId, script: Bytes) -> BoxFuture<'_, Result<Output, LinkFault>> {
        let m = m.clone();
        // The shell answers outside the lock, so a test's shell may reach this pipe.
        async move { self.sh(&m).map(|sh| sh(script)) }.boxed()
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
        ready(lock(&self.pipes).send(&self.machine, self.channel, self.end, Some(bytes))).boxed()
    }
}

impl Drop for FakeOutgoing {
    fn drop(&mut self) {
        // A channel already cut has ended both ways.
        let _ = lock(&self.pipes).send(&self.machine, self.channel, self.end, None);
    }
}
