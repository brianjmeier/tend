//! D32 boot: a daemon starts in written phases, never in the order its modules happen to load
//! (KI-8). Hosting is ready before anything is taken; the state is composed over the writer the
//! boot or the handover took; every session comes back from its record; then the release. The same
//! phases are the `Parts` D34's handover drives, since every scarf update is a handover and every
//! handover restarts every agent.
//!
//! The revive first marks every session that rested, worked, stalled or was handed off as stopped by
//! the daemon, in one pass, and only then are the composed parts served, so mail meeting a session
//! waits for its revive (D26 holds mail for that state). Then each one is relaunched on its own
//! conversation and returned to the state its record says it was stopped from: a working or stalled
//! one is told to continue through D5's delivery like any words (KI-C), and its turn moves it back to
//! working, so mail held meanwhile queues behind it; a resting or handed-off one is revived to that
//! state. A session that cannot relaunch waits stopped, with its reason in the log, and the next boot
//! returns it to the same state. Sessions come back one at a time and apart from the boot, so one
//! stuck mid-start does not hold it up: past `WAIT_FOR_SESSIONS` the boot goes on and those still to
//! come finish when they finish. Then D24 revives the code Tendies that ran, as themselves, and keeps the ones the
//! person stopped stopped.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_handover::{Parts, SocketClaim, WriterClaim};
use tend_programs::LaunchRefusal;
use tend_sdk::{Hand, SessionId, SessionLookup, SessionRef, World};
use tend_sessions::{Event, SessionState, Sessions};
use tend_state::Writer;
use tend_tendies::Tendies;
use tend_turns::{Conversations, Delivered, Delivery, When};

pub use tend_handover::{HandoverFault as BootFault, Health, Revived, Running};

/// What a session that was working when the daemon stopped is told once it is back.
pub const CONTINUE: &str = "Continue the interrupted work.";

/// How long a boot waits for its sessions to come back before it goes on without those still coming.
pub const WAIT_FOR_SESSIONS: Duration = Duration::from_secs(30);

/// The daemon's own steps around the revive, which R2 fills: whether hosting is ready, what it
/// composes over the state writer, when it serves what it composed, and what it releases once
/// every session is back.
pub trait Phases: Send + Sync {
    fn hosting_ready(&self) -> BoxFuture<'_, Health>;
    /// Builds the daemon's parts over `writer`, serving none of them yet.
    fn compose(&self, writer: Arc<Writer>) -> BoxFuture<'_, Revival>;
    /// Hands the server the handlers composed over the state, once every session the revive brings
    /// back reads stopped by the daemon, and stands whoever must stand from the first boot on.
    fn serve(&self) -> BoxFuture<'_, ()>;
    fn release(&self) -> BoxFuture<'_, ()>;
}

/// Brings a session's program back: launched on its route, continuing its own conversation, with
/// its conversation started and kept as a spawn's is.
pub trait Relaunch: Send + Sync {
    fn relaunch(&self, s: &SessionId) -> BoxFuture<'_, Result<(), LaunchRefusal>>;
}

/// What the revive works over, composed over the state writer.
pub struct Revival {
    pub world: World,
    pub sessions: Arc<Sessions>,
    pub conversations: Conversations,
    pub relaunch: Arc<dyn Relaunch>,
    pub tendies: Arc<Tendies>,
}

/// A daemon's phases, as its own boot and a handover to it run them.
pub struct Booted {
    phases: Arc<dyn Phases>,
}

impl Booted {
    pub fn new(phases: Arc<dyn Phases>) -> Booted {
        Booted { phases }
    }
}

impl Parts for Booted {
    fn health(&self) -> BoxFuture<'_, Health> {
        self.phases.hosting_ready()
    }

    fn revive(&self, writer: Arc<Writer>) -> BoxFuture<'_, Revived> {
        async move { revive(&*self.phases, Arc::new(self.phases.compose(writer).await)).await }.boxed()
    }

    fn release(&self) -> BoxFuture<'_, ()> {
        self.phases.release()
    }
}

/// What a daemon boots on when no daemon runs before it.
pub struct BootParts {
    pub phases: Arc<dyn Phases>,
    pub writer: WriterClaim,
    pub socket: SocketClaim,
}

/// A daemon's own boot: hosting ready, then the writer and the socket, revive, release.
///
/// # Errors
/// `Unhealthy` when hosting is not ready, and nothing is taken; `Writer` or `Socket` when either
/// cannot be taken, and no session is revived.
pub async fn boot(parts: BootParts) -> Result<Running, BootFault> {
    let BootParts { phases, writer, socket } = parts;
    let booted = Booted::new(phases);
    if let Health::Failing { why } = booted.health().await {
        return Err(BootFault::Unhealthy { why });
    }
    let writer = Arc::new(writer.take().await?);
    let (serving, standing) = socket.take().await?;
    let revived = booted.revive(writer.clone()).await;
    booted.release().await;
    Ok(Running { writer, revived, serving, standing })
}

/// Stops every live session in one pass, serves the composed parts, brings each session back to
/// the state it was stopped from, then the code Tendies.
async fn revive(phases: &dyn Phases, r: Arc<Revival>) -> Revived {
    let ids: Vec<SessionId> = r.sessions.watch().borrow().entries.iter().map(|entry| entry.id.clone()).collect();
    for id in &ids {
        stop(&r, id).await;
    }
    phases.serve().await;
    let sessions = Arc::new(AtomicUsize::new(0));
    let returning = {
        let (r, sessions) = (r.clone(), sessions.clone());
        tokio::spawn(async move {
            for id in &ids {
                sessions.fetch_add(usize::from(back(&r, id).await), Ordering::SeqCst);
            }
        })
    };
    let mut stopped_with_the_boot = StoppedWithTheBoot(Some(returning.abort_handle()));
    let waited = r.world.clock.now() + WAIT_FOR_SESSIONS;
    tokio::select! {
        _ = returning => {}
        () = r.world.timers.sleep_until(waited) => tracing::warn!("a session is still coming back; the boot goes on without it"),
    }
    stopped_with_the_boot.0 = None;
    let sessions = sessions.load(Ordering::SeqCst);
    let tendies = r.tendies.revive().await;
    tracing::info!(sessions, tendies, "revived");
    Revived { sessions }
}

/// A boot dropped while its sessions come back takes their revive with it, and the state it holds.
struct StoppedWithTheBoot(Option<tokio::task::AbortHandle>);

impl Drop for StoppedWithTheBoot {
    fn drop(&mut self) {
        if let Some(revive) = &self.0 {
            revive.abort();
        }
    }
}

/// Marks `id` stopped by the daemon when it rested, worked, stalled or was handed off.
async fn stop(r: &Revival, id: &SessionId) {
    let Some(view) = r.sessions.get(&SessionRef::from(id)) else { return };
    if matches!(view.state, SessionState::Resting | SessionState::Working | SessionState::Stalled | SessionState::HandedOff)
        && let Err(refused) = r.sessions.apply(id, view.version, Event::DaemonStopped).await
    {
        tracing::warn!(session = id.as_str(), ?refused, "a session was not marked stopped by the daemon");
    }
}

/// Relaunches `id` and returns it to the state it was stopped from; whether it is back.
async fn back(r: &Revival, id: &SessionId) -> bool {
    let live = || r.sessions.get(&SessionRef::from(id)).filter(|view| view.ended.is_none());
    let Some(view) = live() else {
        tracing::info!(session = id.as_str(), "removed before its revive");
        return false;
    };
    if !matches!(view.state, SessionState::StoppedByDaemon | SessionState::HandedOff) {
        return false;
    }
    if let Err(refusal) = r.relaunch.relaunch(id).await {
        tracing::warn!(session = id.as_str(), ?refusal, "not relaunched; it waits stopped by the daemon until the next boot");
        return false;
    }
    let Some(view) = live() else {
        tracing::info!(session = id.as_str(), "removed during its relaunch");
        return false;
    };
    match view.stopped_from {
        None => true,
        Some(SessionState::Working | SessionState::Stalled) => {
            let words = Delivery { words: CONTINUE.to_owned(), from: Hand::Tend, when: When::Queue, files: Vec::new() };
            match r.conversations.deliver(id, words).await {
                Ok(Delivered::Refused(refusal)) | Err(refusal) => {
                    tracing::warn!(session = id.as_str(), why = refusal.why, "its revive was refused; it waits stopped by the daemon until the next boot");
                    false
                }
                Ok(_) => true,
            }
        }
        Some(_) => match r.sessions.apply(id, view.version, Event::Revived).await {
            Ok(_) => true,
            Err(refused) => {
                tracing::warn!(session = id.as_str(), ?refused, "not revived; it waits stopped by the daemon until the next boot");
                false
            }
        },
    }
}
