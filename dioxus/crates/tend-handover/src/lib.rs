//! D34 handover: the blue-green swap between two Rust daemons on one install. The newcomer checks
//! its own health first; only once it passes does it ask the old daemon to let go, take the state
//! writer and the socket, and revive every session. A newcomer that fails health touches nothing,
//! so the old daemon keeps the socket and the writer and serves as before. One writer at a time:
//! the newcomer waits for the old writer's lock to free before it serves.
//!
//! The old daemon hears the ask on its handover socket beside the daemon's socket (`Standing`),
//! which only a Rust daemon listens on, so a newcomer never takes over from the TS daemon.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_serve::{ServeFault, Server};
use tend_state::{OpenRefusal, Writer};
use tend_world::{Files, World};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{UnixListener, UnixStream};
use tokio::task::JoinHandle;

/// How long a newcomer waits for the old writer's lock to free once the old daemon let go: the
/// lock frees when the old process ends.
pub const WRITER_PATIENCE: Duration = Duration::from_secs(5);
const WRITER_RETRY: Duration = Duration::from_millis(50);

const ASK: &str = "release";
const ANSWER: &str = "released";

/// Whether the newcomer is ready to serve: D32's hosting-ready phase.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Health {
    Passing,
    Failing { why: String },
}

/// What the revive phase brought back.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Revived {
    pub sessions: usize,
}

/// The newcomer's boot phases the handover drives, in order: health before anything is taken,
/// then revive and release once the newcomer holds the writer and the socket. D32 fills it.
pub trait Parts: Send + Sync {
    fn health(&self) -> BoxFuture<'_, Health>;
    fn revive(&self) -> BoxFuture<'_, Revived>;
    fn release(&self) -> BoxFuture<'_, ()>;
}

#[derive(Debug, thiserror::Error)]
pub enum HandoverFault {
    #[error("the newcomer is not healthy, so the running daemon keeps serving: {why}")]
    Unhealthy { why: String },
    #[error("no Rust daemon answers a handover at {}: {why}", at.display())]
    NoOldDaemon { at: PathBuf, why: io::Error },
    #[error("the running daemon did not let go: {0}")]
    NotReleased(String),
    #[error("the state writer could not be taken: {0}")]
    Writer(OpenRefusal),
    #[error("the daemon's socket could not be taken: {0}")]
    Socket(io::Error),
    #[error(transparent)]
    Serve(ServeFault),
}

/// Where a daemon serving on `socket` hears a newcomer ask it to hand over.
pub fn handover_socket(socket: &Path) -> PathBuf {
    socket.with_extension("handover")
}

/// The daemon a newcomer takes over from, reached on its handover socket.
#[derive(Debug, Clone)]
pub struct OldDaemon {
    at: PathBuf,
}

impl OldDaemon {
    /// The daemon serving on `socket`.
    pub fn on(socket: &Path) -> OldDaemon {
        OldDaemon { at: handover_socket(socket) }
    }

    /// Asks the old daemon to let go and waits until it says it has.
    // shortcut: no patience on the answer, as an old daemon that never answers still serves; bound it once a hung daemon is seen.
    async fn release(&self) -> Result<(), HandoverFault> {
        let mut stream = UnixStream::connect(&self.at).await.map_err(|why| HandoverFault::NoOldDaemon { at: self.at.clone(), why })?;
        let not_released = |e: io::Error| HandoverFault::NotReleased(e.to_string());
        stream.write_all(format!("{ASK}\n").as_bytes()).await.map_err(not_released)?;
        let mut answer = String::new();
        BufReader::new(stream).read_line(&mut answer).await.map_err(not_released)?;
        match answer.trim_end() {
            ANSWER => Ok(()),
            "" => Err(HandoverFault::NotReleased("it hung up without answering".to_owned())),
            other => Err(HandoverFault::NotReleased(format!("it answered {other:?}"))),
        }
    }
}

/// The newcomer's claim on the install's state writer.
pub struct WriterClaim {
    dir: PathBuf,
    w: World,
}

impl WriterClaim {
    /// The writer of the state folder `dir`.
    pub fn new(dir: PathBuf, w: World) -> WriterClaim {
        WriterClaim { dir, w }
    }

    /// Opens the writer, waiting up to `WRITER_PATIENCE` while another holds it.
    ///
    /// # Errors
    /// `Writer` with the open's refusal; `Held` once the patience runs out.
    pub async fn take(self) -> Result<Writer, HandoverFault> {
        let deadline = self.w.clock.now() + WRITER_PATIENCE;
        loop {
            match Writer::open(&self.dir, &self.w).await {
                Err(OpenRefusal::Held { .. }) if self.w.clock.now() < deadline => {
                    self.w.timers.sleep_until(self.w.clock.now() + WRITER_RETRY).await;
                }
                opened => return opened.map(|(writer, _)| writer).map_err(HandoverFault::Writer),
            }
        }
    }
}

/// The newcomer's claim on the install's socket, for the server it serves there.
pub struct SocketClaim {
    socket: PathBuf,
    server: Server,
    files: Arc<dyn Files>,
}

/// The server serving on the daemon's socket, until its socket fails or it is aborted.
pub type Serving = JoinHandle<Result<(), ServeFault>>;

impl SocketClaim {
    pub fn new(socket: PathBuf, server: Server, files: Arc<dyn Files>) -> SocketClaim {
        SocketClaim { socket, server, files }
    }

    /// Binds the server and the handover socket beside each path and moves each over it, so a
    /// caller never finds the path empty. Take it only while holding the writer: whatever is still
    /// listening at the paths stops being reached.
    ///
    /// # Errors
    /// `Socket` when a path cannot be bound or moved; `Serve` when the server fails as it binds.
    pub async fn take(self) -> Result<(Serving, Standing), HandoverFault> {
        let handover = handover_socket(&self.socket);
        let (side, handover_side) = (beside(&self.socket), beside(&handover));
        // A side path left by a newcomer that died mid-take would refuse the bind.
        self.files.remove(&side).await.map_err(HandoverFault::Socket)?;
        self.files.remove(&handover_side).await.map_err(HandoverFault::Socket)?;
        let listener = UnixListener::bind(&handover_side).map_err(HandoverFault::Socket)?;
        let (server, bound) = (self.server, side.clone());
        let mut serving = async move { server.serve(&bound).await }.boxed();
        // The first poll binds the socket.
        match (&mut serving).now_or_never() {
            Some(Err(fault)) => return Err(HandoverFault::Serve(fault)),
            Some(Ok(())) => return Err(HandoverFault::Socket(io::Error::other("the server ended as it started"))),
            None => {}
        }
        self.files.rename(&side, &self.socket).await.map_err(HandoverFault::Socket)?;
        self.files.rename(&handover_side, &handover).await.map_err(HandoverFault::Socket)?;
        Ok((tokio::spawn(serving), Standing { listener }))
    }
}

fn beside(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".next");
    PathBuf::from(name)
}

/// A running daemon's handover socket, where the next newcomer asks it to let go.
pub struct Standing {
    listener: UnixListener,
}

impl Standing {
    /// Resolves when a newcomer asks this daemon to hand over; anything else that connects is
    /// hung up on.
    ///
    /// # Errors
    /// The handover socket stopped taking connections.
    pub async fn asked(&self) -> io::Result<Asked> {
        loop {
            let (stream, _) = self.listener.accept().await?;
            let mut stream = BufReader::new(stream);
            let mut ask = String::new();
            if stream.read_line(&mut ask).await.is_ok() && ask.trim_end() == ASK {
                return Ok(Asked { stream: stream.into_inner() });
            }
        }
    }
}

/// A newcomer's ask, answered once this daemon has stopped serving and let go of its writer.
pub struct Asked {
    stream: UnixStream,
}

impl Asked {
    /// Tells the newcomer this daemon let go; `cut_off` names the work it stopped mid-way, logged
    /// as one warning (the newcomer revives every session). The daemon exits after.
    ///
    /// # Errors
    /// The newcomer hung up before the answer reached it.
    pub async fn released(mut self, cut_off: &[String]) -> io::Result<()> {
        if !cut_off.is_empty() {
            tracing::warn!(cut_off = cut_off.len(), work = %cut_off.join(", "), "a handover cut off work in flight; the new daemon revives every session");
        }
        self.stream.write_all(format!("{ANSWER}\n").as_bytes()).await
    }
}

/// The newcomer once it holds the writer and the socket and has revived its sessions.
pub struct Running {
    pub writer: Writer,
    pub revived: Revived,
    pub serving: Serving,
    pub standing: Standing,
}

/// Takes over from `from`: the newcomer's health first, and only once it passes is the old daemon
/// asked to let go; then the writer, the socket, revive and release.
///
/// # Errors
/// `Unhealthy` before anything is touched; `NoOldDaemon` when no Rust daemon answers; otherwise the
/// claim that failed.
pub async fn take_over(from: &OldDaemon, writer: WriterClaim, sock: SocketClaim, parts: &dyn Parts) -> Result<Running, HandoverFault> {
    if let Health::Failing { why } = parts.health().await {
        return Err(HandoverFault::Unhealthy { why });
    }
    from.release().await?;
    let writer = writer.take().await?;
    let (serving, standing) = sock.take().await?;
    let revived = parts.revive().await;
    parts.release().await;
    tracing::info!(sessions = revived.sessions, "took over from the running daemon");
    Ok(Running { writer, revived, serving, standing })
}
