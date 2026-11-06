//! The world's edge: clock, timers, ids, random bytes, the environment, processes, process groups
//! and the pipes to them, files and HTTP, each a port code receives, never reaches for.
//! `World::fake()` drives them by hand; `World::real()` (feature `real`) is bound once, in a
//! composition root. `contract` holds the one suite both pass. `Install` is the Rust app's
//! identity, which shares no path, label or port with the TS app.

pub mod contract;
mod fake;
mod install;
mod names;
#[cfg(feature = "real")]
mod real;

use std::collections::BTreeMap;
use std::fmt;
use std::io;
use std::ops::Add;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;

pub use bytes::Bytes;
pub use fake::{FakeEnv, FakeHttp, FakeProcesses, FakeWorld, ManualClock, MemFiles, PipedProgram, Script, SeededRandom, SeqIds};
pub use futures::future::BoxFuture;
pub use futures::io::{AsyncRead, AsyncWrite};
pub use install::{Build, BundleId, Configured, Install, Placement, Ports, Version};
pub use names::{Branch, Checkout, CommitId, MachineId, NameError, Push, RefName};

/// A wall-clock moment, the same type the wire carries.
pub type At = jiff::Timestamp;

/// A monotonic moment: how long after its clock began. Only a `Clock` makes one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Instant(Duration);

impl Instant {
    /// How long after `earlier` this is; zero when `earlier` is later.
    pub fn since(self, earlier: Instant) -> Duration {
        self.0.saturating_sub(earlier.0)
    }
}

impl Add<Duration> for Instant {
    type Output = Instant;
    fn add(self, d: Duration) -> Instant {
        Instant(self.0.saturating_add(d))
    }
}

pub trait Clock: Send + Sync {
    fn now(&self) -> Instant;
    fn wall(&self) -> At;
}

pub trait Timers: Send + Sync {
    /// Resolves once the clock reaches `at`; at once when it already has.
    fn sleep_until(&self, at: Instant) -> BoxFuture<'static, ()>;
}

/// A freshly minted id. Every one passes the wire's id grammar.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Id(String);

impl Id {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for Id {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

pub trait Ids: Send + Sync {
    fn mint(&self) -> Id;
}

/// Random bytes, for keys, nonces and jitter.
pub trait Random: Send + Sync {
    /// Fills every byte of `buf`. The real one panics rather than hand back bytes the system did
    /// not draw, which a key could be guessed from.
    fn fill(&self, buf: &mut [u8]);
}

/// The daemon's own environment: what a program port passes on to its program, whole, or layers its
/// own over.
pub trait Env: Send + Sync {
    /// Every variable set whose name and value are text.
    fn vars(&self) -> BTreeMap<String, String>;

    /// The variable's value, when it is set and is text.
    fn var(&self, name: &str) -> Option<String> {
        self.vars().remove(name)
    }
}

/// A program to run. The child gets exactly `env`, nothing inherited.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Command {
    pub program: PathBuf,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub env: Vec<(String, String)>,
    pub stdin: Bytes,
}

impl Command {
    pub fn new(program: impl Into<PathBuf>, cwd: impl Into<PathBuf>) -> Command {
        Command { program: program.into(), args: Vec::new(), cwd: cwd.into(), env: Vec::new(), stdin: Bytes::new() }
    }

    #[must_use]
    pub fn args<I: IntoIterator<Item = S>, S: Into<String>>(mut self, args: I) -> Command {
        self.args.extend(args.into_iter().map(Into::into));
        self
    }

    #[must_use]
    pub fn env(mut self, key: impl Into<String>, value: impl Into<String>) -> Command {
        self.env.push((key.into(), value.into()));
        self
    }
}

/// How a process ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Exit {
    Code(i32),
    Signal(i32),
    /// It never started; the words say why.
    NotStarted(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Output {
    pub exit: Exit,
    pub stdout: Bytes,
    pub stderr: Bytes,
}

impl Output {
    pub fn succeeded(&self) -> bool {
        self.exit == Exit::Code(0)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SpawnFault {
    NotFound(PathBuf),
    Denied(PathBuf),
    Other(String),
}

/// A process group's id: its leader's pid and the boot it was minted in, so an id kept past a
/// reboot never names the group that holds its pgid since. Only `Processes::group` mints one; it is
/// stored as its `Display` text and read back by `parse`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct GroupId {
    pgid: u32,
    boot: i64,
}

impl GroupId {
    pub fn parse(text: &str) -> Result<GroupId, NameError> {
        let read = |(pgid, boot): (&str, &str)| Some(GroupId { pgid: pgid.parse().ok()?, boot: boot.parse().ok()? });
        text.split_once('@').and_then(read).ok_or_else(|| NameError { kind: "process group id", text: text.to_owned() })
    }

    /// The pid of the group's leader, the program `Processes::group` started.
    pub fn leader(&self) -> u32 {
        self.pgid
    }
}

impl fmt::Display for GroupId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}@{}", self.pgid, self.boot)
    }
}

/// What a `Processes` adapter hands a `Group`.
pub(crate) trait GroupHandle: Send {
    fn wait(&mut self) -> BoxFuture<'_, Exit>;
    /// Kills every process in the group, without waiting.
    fn kill_now(&mut self);
}

/// A running process group. Dropping it kills the whole group, so a group never outlives its owner.
pub struct Group {
    id: GroupId,
    handle: Box<dyn GroupHandle>,
}

impl Group {
    pub(crate) fn new(id: GroupId, handle: Box<dyn GroupHandle>) -> Group {
        Group { id, handle }
    }

    pub fn id(&self) -> GroupId {
        self.id
    }

    /// Waits for the group's leader to end.
    pub async fn wait(&mut self) -> Exit {
        self.handle.wait().await
    }

    /// Kills every process in the group and waits for the leader.
    pub async fn kill(mut self) -> Exit {
        self.handle.kill_now();
        self.handle.wait().await
    }
}

impl Drop for Group {
    fn drop(&mut self) {
        self.handle.kill_now();
    }
}

impl fmt::Debug for Group {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Group").field("id", &self.id).finish_non_exhaustive()
    }
}

/// A program started with pipes to speak to it over, as the leader of its own process group.
pub struct Piped {
    pub group: Group,
    /// What the program reads. Closing it ends what the program reads.
    pub input: Box<dyn AsyncWrite + Send + Unpin>,
    /// What the program prints, until it closes its output.
    pub output: Box<dyn AsyncRead + Send + Unpin>,
}

pub trait Processes: Send + Sync {
    /// Runs a program to its end. A program that cannot start ends `Exit::NotStarted`.
    fn run(&self, cmd: Command) -> BoxFuture<'_, Output>;
    /// Starts a program as the leader of a new process group.
    fn group(&self, cmd: Command) -> BoxFuture<'_, Result<Group, SpawnFault>>;
    /// Starts a program as `group` does, with pipes to its standard input and output; what it
    /// prints on its standard error goes nowhere.
    fn pipe(&self, cmd: Command) -> BoxFuture<'_, Result<Piped, SpawnFault>>;
    /// Kills every process in the group with this id, without waiting, and answers whether it
    /// killed a running group. An owner that kept only the id, as one does after a restart, ends
    /// its group so. An id from another boot kills nothing and answers false.
    fn kill(&self, group: &GroupId) -> bool;
}

pub trait Files: Send + Sync {
    fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>>;
    /// Writes the whole file or nothing, creating missing parent folders.
    fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>>;
    /// As `write_atomic`, readable only by the person: the file readable and writable by its owner
    /// alone, inside a folder only its owner can open.
    fn write_private(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>>;
    /// As `write_atomic`, a program the system may run: executable by whoever may read it. A `Files`
    /// that keeps no mode answers `Unsupported`.
    fn write_program(&self, p: &Path, _b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        futures::future::ready(Err(io::Error::new(io::ErrorKind::Unsupported, format!("{} cannot be written as a program here", p.display())))).boxed()
    }
    /// Whether the file `p` is a program the system may run, as `write_program` writes one.
    fn is_program(&self, p: &Path) -> BoxFuture<'_, io::Result<bool>> {
        futures::future::ready(Err(io::Error::new(io::ErrorKind::Unsupported, format!("{} keeps no mode here", p.display())))).boxed()
    }
    /// Makes the folder `p` and each missing folder above it. A folder already there is not an
    /// error; anything else there is.
    fn create_dir_all(&self, p: &Path) -> BoxFuture<'_, io::Result<()>>;
    /// Makes `link` a symlink to `original`, creating missing folders above it. `original` need not
    /// exist, and a relative one is read from `link`'s folder. Anything already at `link` is refused
    /// `AlreadyExists`.
    fn symlink(&self, original: &Path, link: &Path) -> BoxFuture<'_, io::Result<()>>;
    /// The entries directly inside a folder, sorted.
    fn list(&self, p: &Path) -> BoxFuture<'_, io::Result<Vec<PathBuf>>>;
    fn rename(&self, from: &Path, to: &Path) -> BoxFuture<'_, io::Result<()>>;
    /// Removes a file, or a folder and everything in it; a symlink goes itself, never what it points
    /// to. A path already gone is not an error.
    fn remove(&self, p: &Path) -> BoxFuture<'_, io::Result<()>>;
    /// What `p` itself is, the folders above it followed as every call follows them and `p` never:
    /// a symlink answers the path it holds, whatever is there or not. A path through a loop of
    /// symlinks is an error.
    fn kind(&self, p: &Path) -> BoxFuture<'_, io::Result<FileKind>>;
    /// Whether `p` itself is a symlink, as `kind` answers it, so the two never disagree. A write
    /// through a symlinked folder lands where it points, so a caller that must keep its writes
    /// inside a folder asks this first.
    fn is_symlink(&self, p: &Path) -> BoxFuture<'_, io::Result<bool>> {
        self.kind(p).map(|found| found.map(|kind| matches!(kind, FileKind::Symlink { .. }))).boxed()
    }
    /// `p` as the system resolves it: each symlink in it followed, and each `..` taken from the
    /// folder the path has reached by then, after the symlinks before it. A path that is not there,
    /// or that runs through a loop of symlinks, is an error.
    fn canonicalize(&self, p: &Path) -> BoxFuture<'_, io::Result<PathBuf>>;
    /// Takes the file for `holder`, creating it and its folders, and names the holder in it. While
    /// the `Lock` lives, in this process or another, a second holder is refused `Held`; the system
    /// lets the file go when the holder's process ends.
    fn lock(&self, p: &Path, holder: &str) -> BoxFuture<'_, Result<Lock, LockFault>>;
}

/// What a path names, without following it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FileKind {
    File,
    Folder,
    /// A symlink, and the path it holds as written: a relative one is read from the symlink's folder.
    Symlink {
        to: PathBuf,
    },
    /// Something else the system keeps there, such as a socket, a pipe or a device: never read as a file.
    Other,
    /// Nothing, or a path that runs below a file.
    Missing,
}

/// A file one holder has taken. Dropping it lets the next holder take the file.
pub struct Lock {
    _held: Box<dyn Send + Sync>,
}

impl fmt::Debug for Lock {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Lock").finish_non_exhaustive()
    }
}

#[derive(Debug)]
pub enum LockFault {
    /// Another holder has the file; `by` is the name it took the file under.
    Held {
        by: String,
    },
    Io(io::Error),
}

impl From<io::Error> for LockFault {
    fn from(e: io::Error) -> LockFault {
        LockFault::Io(e)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Method {
    Get,
    Post,
    Put,
    Patch,
    Delete,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpRequest {
    pub method: Method,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Bytes,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpResponse {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Bytes,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HttpFault {
    /// No connection could be made.
    Unreachable(String),
    /// A connection was made and then broke, or the answer could not be read.
    Broken(String),
}

pub trait Http: Send + Sync {
    fn send(&self, req: HttpRequest) -> BoxFuture<'_, Result<HttpResponse, HttpFault>>;
}

#[derive(Clone)]
pub struct World {
    pub clock: Arc<dyn Clock>,
    pub timers: Arc<dyn Timers>,
    pub ids: Arc<dyn Ids>,
    pub random: Arc<dyn Random>,
    pub env: Arc<dyn Env>,
    pub processes: Arc<dyn Processes>,
    pub files: Arc<dyn Files>,
    pub http: Arc<dyn Http>,
}

impl World {
    /// The real machine. Call it only in a composition root.
    #[cfg(feature = "real")]
    pub fn real() -> World {
        real::world()
    }

    /// A world driven by hand: a manual clock from `FakeWorld::START`, ids `id-1`, `id-2`, …,
    /// random bytes from seed 0, an environment the test sets, scripted processes and HTTP, and
    /// in-memory files.
    pub fn fake() -> FakeWorld {
        FakeWorld::new()
    }
}
