//! D34 handover: the blue-green swap between two Rust daemons on one install. The newcomer checks
//! its own health first; only once it passes does it reach the old daemon and bind its own
//! listeners beside the daemon's paths, so a newcomer that fails health, finds no Rust daemon or
//! cannot bind touches nothing and the old daemon serves as before. Then it moves its listeners over
//! the paths (callers reach the newcomer from here on), asks the old daemon to let go, takes the
//! state writer, and revives every session. One writer at a time: the newcomer waits for the old
//! writer's lock to free.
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
/// then revive and release once the newcomer holds the writer and the socket. Revive is handed the
/// writer the handover took, since everything that reads a session's record is built over it. D32
/// fills it.
pub trait Parts: Send + Sync {
    fn health(&self) -> BoxFuture<'_, Health>;
    fn revive(&self, writer: Arc<Writer>) -> BoxFuture<'_, Revived>;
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

/// Where a daemon serving on `socket` hears a newcomer ask it to hand over: `<socket>.handover`.
pub fn handover_socket(socket: &Path) -> PathBuf {
    beside(socket, "handover")
}

fn beside(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".");
    name.push(suffix);
    PathBuf::from(name)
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

    /// Reaches the old daemon's handover socket, which only a Rust daemon listens on.
    async fn reach(&self) -> Result<Reached, HandoverFault> {
        UnixStream::connect(&self.at).await.map(Reached).map_err(|why| HandoverFault::NoOldDaemon { at: self.at.clone(), why })
    }
}

/// The old daemon reached and not yet asked: dropping it asks nothing.
struct Reached(UnixStream);

impl Reached {
    /// Asks the old daemon to let go and waits until it says it has.
    // shortcut: no patience on the answer, as an old daemon that never answers still serves; bound it once a hung daemon is seen.
    async fn release(mut self) -> Result<(), HandoverFault> {
        let not_released = |e: io::Error| HandoverFault::NotReleased(e.to_string());
        self.0.write_all(format!("{ASK}\n").as_bytes()).await.map_err(not_released)?;
        let mut answer = String::new();
        BufReader::new(self.0).read_line(&mut answer).await.map_err(not_released)?;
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

    /// Binds and moves in at once: a first boot's claim. Take it only while holding the writer:
    /// whatever is still listening at the paths stops being reached.
    ///
    /// # Errors
    /// `Socket` when a path cannot be bound or moved; `Serve` when the server fails as it binds.
    pub async fn take(self) -> Result<(Serving, Standing), HandoverFault> {
        self.bind().await?.take().await
    }

    /// Binds the server and the handover listener beside their paths (`<path>.next`), moving
    /// nothing yet, so a failure here leaves whatever serves the paths serving.
    async fn bind(self) -> Result<Bound, HandoverFault> {
        let handover = handover_socket(&self.socket);
        let (side, handover_side) = (beside(&self.socket, "next"), beside(&handover, "next"));
        // A side path left by a newcomer that died mid-take would refuse the bind.
        self.files.remove(&side).await.map_err(HandoverFault::Socket)?;
        self.files.remove(&handover_side).await.map_err(HandoverFault::Socket)?;
        let listener = UnixListener::bind(&handover_side).map_err(HandoverFault::Socket)?;
        let (server, bound) = (self.server, side.clone());
        let mut serve = async move { server.serve(&bound).await }.boxed();
        // The first poll binds the socket.
        match (&mut serve).now_or_never() {
            Some(Err(fault)) => return Err(HandoverFault::Serve(fault)),
            Some(Ok(())) => return Err(HandoverFault::Socket(io::Error::other("the server ended as it started"))),
            None => {}
        }
        let moves = [(side, self.socket), (handover_side, handover)];
        Ok(Bound { moves, files: self.files, serve, standing: Standing { listener } })
    }
}

/// The newcomer's listeners, bound beside the paths they move over.
struct Bound {
    moves: [(PathBuf, PathBuf); 2],
    files: Arc<dyn Files>,
    serve: BoxFuture<'static, Result<(), ServeFault>>,
    standing: Standing,
}

impl Bound {
    /// Moves each listener over its path, so a caller never finds the path empty, and serves.
    async fn take(self) -> Result<(Serving, Standing), HandoverFault> {
        for (side, path) in &self.moves {
            self.files.rename(side, path).await.map_err(HandoverFault::Socket)?;
        }
        Ok((tokio::spawn(self.serve), self.standing))
    }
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
    pub writer: Arc<Writer>,
    pub revived: Revived,
    pub serving: Serving,
    pub standing: Standing,
}

/// Takes over from `from`: the newcomer's health first; only once it passes, the old daemon reached
/// and the newcomer's listeners bound, does it move them in and ask the old daemon to let go; then
/// the writer, revive and release. Callers reach the newcomer from the moment it moves in, so the
/// socket answers throughout.
///
/// # Errors
/// `Unhealthy`, `NoOldDaemon` and a bind fault leave the old daemon serving; after the ask, a
/// `NotReleased` or `Writer` fault stops the newcomer serving too.
pub async fn take_over(from: &OldDaemon, writer: WriterClaim, sock: SocketClaim, parts: &dyn Parts) -> Result<Running, HandoverFault> {
    if let Health::Failing { why } = parts.health().await {
        return Err(HandoverFault::Unhealthy { why });
    }
    let old = from.reach().await?;
    let (serving, standing) = sock.bind().await?.take().await?;
    let claimed = async {
        old.release().await?;
        writer.take().await
    };
    let writer = match claimed.await {
        Ok(writer) => Arc::new(writer),
        Err(fault) => {
            serving.abort();
            let _stopped = serving.await;
            return Err(fault);
        }
    };
    let revived = parts.revive(writer.clone()).await;
    parts.release().await;
    tracing::info!(sessions = revived.sessions, "took over from the running daemon");
    Ok(Running { writer, revived, serving, standing })
}
