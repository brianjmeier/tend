//! D32 boot: a daemon starts in written phases, never in the order its modules happen to load
//! (KI-8). Hosting is ready before anything is taken; the state is composed over the writer the
//! boot or the handover took; every session comes back from its record; then the release. The same
//! phases are the `Parts` D34's handover drives, since every scarf update is a handover and every
//! handover restarts every agent.
//!
//! The revive first marks every session that rested, worked or stalled as stopped by the daemon, in
//! one pass, so mail meeting it waits for its revive (D26 holds mail for that state). Then each one
//! is relaunched on its own conversation: a working or stalled one is told to continue through D5's
//! delivery like any words (KI-C), and its turn moves it back to working, so mail held meanwhile
//! queues behind it; a resting one is revived to rest. A handed-off one keeps its state. A session
//! that cannot relaunch waits stopped, with its reason in the log, until the next boot.

use std::sync::Arc;

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_handover::{Parts, SocketClaim, WriterClaim};
use tend_programs::LaunchRefusal;
use tend_sdk::{Hand, SessionId, SessionLookup, SessionRef};
use tend_sessions::{Event, SessionState, Sessions};
use tend_state::Writer;
use tend_turns::{Conversations, Delivered, Delivery, When};

pub use tend_handover::{HandoverFault as BootFault, Health, Revived, Running};

/// What a session that was working when the daemon stopped is told once it is back.
pub const CONTINUE: &str = "Continue the interrupted work.";

/// The daemon's own steps around the revive, which R2 fills: whether hosting is ready, what it
/// composes over the state writer, and what it releases once every session is back.
pub trait Phases: Send + Sync {
    fn hosting_ready(&self) -> BoxFuture<'_, Health>;
    fn compose(&self, writer: Arc<Writer>) -> BoxFuture<'_, Revival>;
    fn release(&self) -> BoxFuture<'_, ()>;
}

/// Brings a session's program back: launched on its route, continuing its own conversation, with
/// its conversation started and kept as a spawn's is.
pub trait Relaunch: Send + Sync {
    fn relaunch(&self, s: &SessionId) -> BoxFuture<'_, Result<(), LaunchRefusal>>;
}

/// What the revive works over, composed over the state writer.
pub struct Revival {
    pub sessions: Arc<Sessions>,
    pub conversations: Conversations,
    pub relaunch: Arc<dyn Relaunch>,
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
        async move { revive(&self.phases.compose(writer).await).await }.boxed()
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

/// Stops every live session in one pass, then brings each back to the state it was in.
async fn revive(r: &Revival) -> Revived {
    let entries = r.sessions.watch().borrow().entries.clone();
    let mut stopped = Vec::with_capacity(entries.len());
    for entry in entries {
        let Some(view) = r.sessions.get(&SessionRef::from(&entry.id)) else { continue };
        if matches!(view.state, SessionState::Resting | SessionState::Working | SessionState::Stalled)
            && let Err(refused) = r.sessions.apply(&view.id, view.version, Event::DaemonStopped).await
        {
            tracing::warn!(session = view.id.as_str(), ?refused, "a session was not marked stopped by the daemon");
            continue;
        }
        stopped.push((view.id, view.state));
    }
    let mut sessions = 0;
    for (id, prior) in stopped {
        sessions += usize::from(back(r, &id, prior).await);
    }
    tracing::info!(sessions, "revived");
    Revived { sessions }
}

/// Relaunches `id` and returns it to `prior`; whether it is back.
// shortcut: a session already stopped by the daemon at boot revives to rest, its prior state unknown; keep the prior state in its record if a crash mid-revive is seen.
async fn back(r: &Revival, id: &SessionId, prior: SessionState) -> bool {
    let Some(view) = r.sessions.get(&SessionRef::from(id)).filter(|view| view.ended.is_none()) else {
        tracing::info!(session = id.as_str(), "removed before its revive");
        return false;
    };
    if let Err(refusal) = r.relaunch.relaunch(id).await {
        tracing::warn!(session = id.as_str(), ?refusal, "not relaunched; it waits stopped by the daemon until the next boot");
        return false;
    }
    match prior {
        SessionState::Working | SessionState::Stalled => {
            let words = Delivery { words: CONTINUE.to_owned(), from: Hand::Tend, when: When::Queue };
            match r.conversations.deliver(id, words).await {
                Ok(Delivered::Refused(refusal)) | Err(refusal) => {
                    tracing::warn!(session = id.as_str(), why = refusal.why, "its revive was refused; it waits stopped by the daemon until the next boot");
                    false
                }
                Ok(_) => true,
            }
        }
        SessionState::HandedOff => true,
        SessionState::Resting | SessionState::StoppedByDaemon | SessionState::Archived => match r.sessions.apply(id, view.version, Event::Revived).await {
            Ok(_) => true,
            Err(refused) => {
                tracing::warn!(session = id.as_str(), ?refused, "not revived; it waits stopped by the daemon until the next boot");
                false
            }
        },
    }
}
