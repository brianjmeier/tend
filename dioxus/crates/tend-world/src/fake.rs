//! The world driven by hand. Time moves only by `ManualClock::advance`; processes and HTTP answer
//! only what a test scripted; the environment holds only what a test set; files live in memory.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::io;
use std::path::{Component, Path, PathBuf};
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::task::{Context, Poll};
use std::time::Duration;

use futures::channel::{mpsc, oneshot};
use futures::{FutureExt, TryStreamExt};

use crate::{
    AsyncRead, AsyncWrite, At, BoxFuture, Bytes, Clock, Command, Env, Exit, FileKind, Files, Group, GroupHandle, GroupId, Http, HttpFault, HttpRequest,
    HttpResponse, Id, Ids, Instant, Lock, LockFault, Method, Output, Piped, Processes, Random, SpawnFault, Timers, World,
};

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A clock and its timers, moved only by `advance`.
#[derive(Clone)]
pub struct ManualClock {
    state: Arc<Mutex<ClockState>>,
}

struct ClockState {
    start: At,
    elapsed: Duration,
    sleepers: Vec<(Duration, oneshot::Sender<()>)>,
}

impl ManualClock {
    pub fn starting_at(start: At) -> ManualClock {
        ManualClock { state: Arc::new(Mutex::new(ClockState { start, elapsed: Duration::ZERO, sleepers: Vec::new() })) }
    }

    /// Moves time on and wakes every sleep now due.
    pub fn advance(&self, by: Duration) {
        let due = {
            let mut state = lock(&self.state);
            state.elapsed = state.elapsed.saturating_add(by);
            let now = state.elapsed;
            let (due, waiting) = std::mem::take(&mut state.sleepers).into_iter().partition(|(at, _)| *at <= now);
            state.sleepers = waiting;
            due
        };
        for (_, wake) in due {
            let _ = wake.send(());
        }
    }

    /// How many sleeps wait for a later moment. A sleep whose future was dropped, as a lost race
    /// drops one, waits for nothing.
    pub fn sleeping(&self) -> usize {
        lock(&self.state).sleepers.iter().filter(|(_, wake)| !wake.is_canceled()).count()
    }
}

impl Clock for ManualClock {
    fn now(&self) -> Instant {
        Instant(lock(&self.state).elapsed)
    }

    fn wall(&self) -> At {
        let state = lock(&self.state);
        state.start.checked_add(state.elapsed).unwrap_or(At::MAX)
    }
}

impl Timers for ManualClock {
    fn sleep_until(&self, at: Instant) -> BoxFuture<'static, ()> {
        let mut state = lock(&self.state);
        if at.0 <= state.elapsed {
            return futures::future::ready(()).boxed();
        }
        let (wake, woken) = oneshot::channel();
        state.sleepers.push((at.0, wake));
        async move {
            // A clock dropped before the moment never wakes the sleep: time did not pass.
            if woken.await.is_err() {
                futures::future::pending::<()>().await;
            }
        }
        .boxed()
    }
}

/// Ids `id-1`, `id-2`, … in order.
#[derive(Default)]
pub struct SeqIds {
    next: AtomicU64,
}

impl Ids for SeqIds {
    fn mint(&self) -> Id {
        Id(format!("id-{}", self.next.fetch_add(1, Ordering::Relaxed) + 1))
    }
}

/// Random bytes from a seed: the same seed draws the same bytes in every run.
pub struct SeededRandom {
    state: AtomicU64,
}

impl SeededRandom {
    pub fn new(seed: u64) -> SeededRandom {
        SeededRandom { state: AtomicU64::new(seed) }
    }
}

/// SplitMix64's step.
const GAMMA: u64 = 0x9E37_79B9_7F4A_7C15;

impl Random for SeededRandom {
    fn fill(&self, buf: &mut [u8]) {
        for chunk in buf.chunks_mut(8) {
            let mut z = self.state.fetch_add(GAMMA, Ordering::Relaxed).wrapping_add(GAMMA);
            z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
            z ^= z >> 31;
            chunk.copy_from_slice(&z.to_le_bytes()[..chunk.len()]);
        }
    }
}

/// An environment that holds only the variables a test set.
#[derive(Default)]
pub struct FakeEnv {
    vars: Mutex<BTreeMap<String, String>>,
}

impl FakeEnv {
    pub fn set(&self, name: impl Into<String>, value: impl Into<String>) {
        lock(&self.vars).insert(name.into(), value.into());
    }
}

impl Env for FakeEnv {
    fn vars(&self) -> BTreeMap<String, String> {
        lock(&self.vars).clone()
    }
}

/// What a scripted program does.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Script {
    /// Ends at once with this output.
    Ends(Output),
    /// Runs until it is killed or a test ends it: a group by `FakeProcesses::end`, a `run` once its
    /// program and the arguments its script starts with are scripted to `Ends`.
    Runs,
}

/// A program, and the start of the arguments its script answers for; empty for the program's own.
type Key = (PathBuf, Vec<String>);

/// Programs that do only what a test scripted, recording each command they were given.
#[derive(Default)]
pub struct FakeProcesses {
    state: Arc<Mutex<ProcessState>>,
}

#[derive(Default)]
struct ProcessState {
    scripts: HashMap<Key, Script>,
    ran: Vec<Command>,
    /// The runs each `Runs` script holds, until the same program and arguments are scripted to end.
    held: HashMap<Key, Vec<oneshot::Sender<Output>>>,
    groups: BTreeMap<GroupId, GroupState>,
    next_group: u32,
    boot: i64,
    /// Piped programs no test has taken yet, and the tests waiting for the next one.
    piped: VecDeque<PipedProgram>,
    takers: VecDeque<oneshot::Sender<PipedProgram>>,
}

/// The ends a test plays a piped program through: what the program was sent, where it says what it
/// says (all of it once `says` closes or drops), and its group, to end it by.
pub struct PipedProgram {
    pub group: GroupId,
    pub sent: Box<dyn AsyncRead + Send + Unpin>,
    pub says: Box<dyn AsyncWrite + Send + Unpin>,
}

/// One end of an in-memory pipe: what it writes, the other end reads, until it closes or drops.
struct PipeEnd(mpsc::UnboundedSender<io::Result<Vec<u8>>>);

fn pipe() -> (PipeEnd, impl AsyncRead + Send + Unpin) {
    let (writes, reads) = mpsc::unbounded();
    (PipeEnd(writes), reads.into_async_read())
}

impl AsyncWrite for PipeEnd {
    fn poll_write(self: Pin<&mut Self>, _: &mut Context<'_>, buf: &[u8]) -> Poll<io::Result<usize>> {
        Poll::Ready(self.0.unbounded_send(Ok(buf.to_vec())).map(|()| buf.len()).map_err(|_| io::ErrorKind::BrokenPipe.into()))
    }

    fn poll_flush(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        Poll::Ready(Ok(()))
    }

    fn poll_close(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        self.0.close_channel();
        Poll::Ready(Ok(()))
    }
}

#[derive(Default)]
struct GroupState {
    exit: Option<Exit>,
    waiters: Vec<oneshot::Sender<Exit>>,
}

const KILLED: i32 = 9;

impl FakeProcesses {
    /// What `program` does from now on, for every run no script of its arguments answers.
    pub fn script(&self, program: impl Into<PathBuf>, script: Script) {
        self.script_args(program, Vec::<String>::new(), script);
    }

    /// What `program` does from now on when its arguments start with `args`; a run follows the
    /// script for the longest start of its arguments. Scripted to `Ends`, every run the same
    /// program and arguments still hold ends with that output.
    pub fn script_args<I: IntoIterator<Item = S>, S: Into<String>>(&self, program: impl Into<PathBuf>, args: I, script: Script) {
        let key = (program.into(), args.into_iter().map(Into::into).collect());
        let mut state = lock(&self.state);
        if let Script::Ends(output) = &script {
            for run in state.held.remove(&key).unwrap_or_default() {
                let _ = run.send(output.clone());
            }
        }
        state.scripts.insert(key, script);
    }

    /// Every command run or started, in order.
    pub fn ran(&self) -> Vec<Command> {
        lock(&self.state).ran.clone()
    }

    /// The groups still running.
    pub fn live(&self) -> Vec<GroupId> {
        lock(&self.state).groups.iter().filter(|(_, group)| group.exit.is_none()).map(|(id, _)| *id).collect()
    }

    /// A running group's leader ends with `exit`.
    pub fn end(&self, group: GroupId, exit: Exit) {
        finish(&self.state, group, exit);
    }

    /// The machine restarts: every running group ends by the kill signal, and the new boot hands
    /// out pgids from the start again, so an id kept from before names none of its groups.
    pub fn reboot(&self) {
        for group in self.live() {
            finish(&self.state, group, Exit::Signal(KILLED));
        }
        let mut state = lock(&self.state);
        state.boot += 1;
        state.next_group = 0;
    }

    /// The next program started with pipes that no test has taken yet, once there is one: a test
    /// plays it through the ends this hands over.
    pub fn piped(&self) -> BoxFuture<'static, PipedProgram> {
        let mut state = lock(&self.state);
        if let Some(program) = state.piped.pop_front() {
            return futures::future::ready(program).boxed();
        }
        let (taker, taken) = oneshot::channel();
        state.takers.push_back(taker);
        async move {
            match taken.await {
                Ok(program) => program,
                // Processes dropped before a program started with pipes never start one.
                Err(_) => futures::future::pending().await,
            }
        }
        .boxed()
    }

    /// Starts `cmd` as the leader of a new group, which the script says is running or has ended.
    fn start(&self, cmd: Command) -> Result<(Group, Script), SpawnFault> {
        let mut state = lock(&self.state);
        let script = state.script_for(&cmd).map(|(_, script)| script).ok_or_else(|| SpawnFault::NotFound(cmd.program.clone()));
        state.ran.push(cmd);
        let script = script?;
        state.next_group += 1;
        let id = GroupId { pgid: state.next_group, boot: state.boot };
        let exit = match &script {
            Script::Ends(output) => Some(output.exit.clone()),
            Script::Runs => None,
        };
        state.groups.insert(id, GroupState { exit, waiters: Vec::new() });
        Ok((Group::new(id, Box::new(FakeGroup { id, state: self.state.clone() })), script))
    }

    /// Hands a piped program to the test waiting longest for one, or keeps it for the next to ask.
    fn hand(&self, mut program: PipedProgram) {
        let mut state = lock(&self.state);
        while let Some(taker) = state.takers.pop_front() {
            match taker.send(program) {
                Ok(()) => return,
                Err(untaken) => program = untaken,
            }
        }
        state.piped.push_back(program);
    }
}

impl ProcessState {
    /// The script `cmd` follows, with its key: the one for the longest start of its arguments.
    fn script_for(&self, cmd: &Command) -> Option<(Key, Script)> {
        self.scripts
            .iter()
            .filter(|((program, args), _)| *program == cmd.program && cmd.args.starts_with(args))
            .max_by_key(|((_, args), _)| args.len())
            .map(|(key, script)| (key.clone(), script.clone()))
    }
}

fn finish(state: &Mutex<ProcessState>, group: GroupId, exit: Exit) -> bool {
    let waiters = {
        let mut state = lock(state);
        let Some(entry) = state.groups.get_mut(&group).filter(|entry| entry.exit.is_none()) else { return false };
        entry.exit = Some(exit.clone());
        std::mem::take(&mut entry.waiters)
    };
    for waiter in waiters {
        let _ = waiter.send(exit.clone());
    }
    true
}

struct FakeGroup {
    id: GroupId,
    state: Arc<Mutex<ProcessState>>,
}

impl GroupHandle for FakeGroup {
    fn wait(&mut self) -> BoxFuture<'_, Exit> {
        let ended = {
            let mut state = lock(&self.state);
            match state.groups.get_mut(&self.id) {
                Some(GroupState { exit: Some(exit), .. }) => Ok(exit.clone()),
                Some(group) => {
                    let (tell, told) = oneshot::channel();
                    group.waiters.push(tell);
                    Err(told)
                }
                None => Ok(Exit::Signal(KILLED)),
            }
        };
        async move {
            match ended {
                Ok(exit) => exit,
                Err(told) => told.await.unwrap_or(Exit::Signal(KILLED)),
            }
        }
        .boxed()
    }

    fn kill_now(&mut self) {
        finish(&self.state, self.id, Exit::Signal(KILLED));
    }
}

impl Processes for FakeProcesses {
    /// A held run waits on its program's script under the same lock that read it, so a script that
    /// ends the program cannot slip between the two.
    fn run(&self, cmd: Command) -> BoxFuture<'_, Output> {
        let program = cmd.program.clone();
        let mut state = lock(&self.state);
        let script = state.script_for(&cmd);
        state.ran.push(cmd);
        match script {
            Some((_, Script::Ends(output))) => futures::future::ready(output).boxed(),
            Some((key, Script::Runs)) => {
                let (end, ended) = oneshot::channel();
                state.held.entry(key).or_default().push(end);
                ended.map(|ended| ended.unwrap_or_else(|_| Output { exit: Exit::Signal(KILLED), stdout: Bytes::new(), stderr: Bytes::new() })).boxed()
            }
            None => futures::future::ready(Output {
                exit: Exit::NotStarted(format!("no program at {}", program.display())),
                stdout: Bytes::new(),
                stderr: Bytes::new(),
            })
            .boxed(),
        }
    }

    fn group(&self, cmd: Command) -> BoxFuture<'_, Result<Group, SpawnFault>> {
        futures::future::ready(self.start(cmd).map(|(group, _)| group)).boxed()
    }

    /// A program scripted to end has printed its output; a running one is played by the test that
    /// takes it from `piped`.
    fn pipe(&self, cmd: Command) -> BoxFuture<'_, Result<Piped, SpawnFault>> {
        let piped = self.start(cmd).map(|(group, script)| {
            let (input, sent) = pipe();
            let (says, output) = pipe();
            match script {
                Script::Ends(ended) => {
                    let _ = says.0.unbounded_send(Ok(ended.stdout.to_vec()));
                }
                Script::Runs => self.hand(PipedProgram { group: group.id(), sent: Box::new(sent), says: Box::new(says) }),
            }
            Piped { group, input: Box::new(input), output: Box::new(output) }
        });
        futures::future::ready(piped).boxed()
    }

    fn kill(&self, group: &GroupId) -> bool {
        finish(&self.state, *group, Exit::Signal(KILLED))
    }
}

/// Files in memory, folders and symlinks included, behaving as the real file system does for the
/// port: a path through a symlink reaches where it points. No other process sees them, so a lock
/// holds its file against the other holders in this one.
#[derive(Default)]
pub struct MemFiles {
    entries: Mutex<BTreeMap<PathBuf, Entry>>,
    /// Each file a `Lock` holds, and the name its holder took it under.
    held: Arc<Mutex<BTreeMap<PathBuf, String>>>,
}

/// Lets its file go when dropped.
struct MemLock {
    held: Arc<Mutex<BTreeMap<PathBuf, String>>>,
    file: PathBuf,
}

impl Drop for MemLock {
    fn drop(&mut self) {
        lock(&self.held).remove(&self.file);
    }
}

#[derive(Clone)]
enum Entry {
    File(Bytes),
    /// A file the system may run.
    Program(Bytes),
    Folder,
    /// A symlink, and the path it points to: from the symlink's own folder when relative.
    Link(PathBuf),
}

fn not_found(p: &Path) -> io::Error {
    io::Error::new(io::ErrorKind::NotFound, format!("{} does not exist", p.display()))
}

fn other(p: &Path, why: &str) -> io::Error {
    io::Error::other(format!("{}: {why}", p.display()))
}

/// How many symlinks one path may pass through before it is refused, as the system refuses a loop.
const MOST_LINKS: usize = 40;

/// Where `p` is once each symlink among the folders above it is followed, and `p` itself too when
/// `whole`, each `..` taken from the folder reached before it. A `..` after anything but a folder
/// stays in the path, as the system finds nothing there.
fn reach(entries: &BTreeMap<PathBuf, Entry>, p: &Path, whole: bool) -> io::Result<PathBuf> {
    let mut left: Vec<_> = p.components().rev().collect();
    let mut at = PathBuf::new();
    let mut links = 0;
    while let Some(part) = left.pop() {
        match part {
            Component::CurDir => {}
            Component::ParentDir if matches!(entries.get(&at), Some(Entry::Folder)) => {
                at.pop();
            }
            part => {
                at.push(part);
                if let Some(Entry::Link(to)) = entries.get(&at)
                    && (whole || !left.is_empty())
                {
                    links += 1;
                    if links > MOST_LINKS {
                        return Err(other(p, "passes through too many symlinks"));
                    }
                    at.pop();
                    left.extend(to.components().rev());
                }
            }
        }
    }
    Ok(at)
}

impl MemFiles {
    /// `Files::symlink`, answered at once, so a test sets a symlink up without awaiting one.
    pub fn symlink(&self, original: impl AsRef<Path>, link: impl AsRef<Path>) -> io::Result<()> {
        self.put(link.as_ref(), Entry::Link(original.as_ref().to_path_buf()))
    }

    /// Puts `entry` at `p`, creating the folders above it. A file takes the place of a file or
    /// symlink there; a folder or symlink goes only where nothing is, and a folder already there is
    /// the folder asked for.
    // shortcut: a `..` after a folder that is not there yet stays in the path, so the entry lands in
    // a folder named `..` inside that one, where the system's lands beside it; upgrade when a caller
    // writes through a `..`.
    // shortcut: a folder asked for at a symlink to a folder is refused, where the system's finds it
    // made; upgrade when a caller asks for a folder at a symlink's own path.
    fn put(&self, p: &Path, entry: Entry) -> io::Result<()> {
        let mut entries = lock(&self.entries);
        let at = reach(&entries, p, false)?;
        for folder in at.ancestors().skip(1).filter(|a| !a.as_os_str().is_empty()) {
            match entries.get(folder) {
                Some(Entry::File(_) | Entry::Program(_)) => return Err(other(folder, "is a file")),
                Some(_) => {}
                None => {
                    entries.insert(folder.to_path_buf(), Entry::Folder);
                }
            }
        }
        match (entries.get(&at), &entry) {
            (Some(Entry::Folder), Entry::Folder) => Ok(()),
            (Some(_), Entry::Folder | Entry::Link(_)) => Err(io::Error::new(io::ErrorKind::AlreadyExists, format!("{} is there already", p.display()))),
            (Some(Entry::Folder), Entry::File(_) | Entry::Program(_)) => Err(other(p, "is a folder")),
            _ => {
                entries.insert(at, entry);
                Ok(())
            }
        }
    }

    fn take(&self, p: &Path, holder: &str) -> Result<Lock, LockFault> {
        let file = reach(&lock(&self.entries), p, true)?;
        let mut held = lock(&self.held);
        if let Some(by) = held.get(&file) {
            return Err(LockFault::Held { by: by.clone() });
        }
        self.put(&file, Entry::File(Bytes::copy_from_slice(holder.as_bytes())))?;
        held.insert(file.clone(), holder.to_owned());
        Ok(Lock { _held: Box::new(MemLock { held: self.held.clone(), file }) })
    }

    fn move_tree(&self, from: &Path, to: &Path) -> io::Result<()> {
        let mut entries = lock(&self.entries);
        let (from, to) = (reach(&entries, from, false)?, reach(&entries, to, false)?);
        if !entries.contains_key(&from) {
            return Err(not_found(&from));
        }
        if let Some(parent) = to.parent().filter(|p| !p.as_os_str().is_empty() && *p != Path::new("/"))
            && !matches!(entries.get(parent), Some(Entry::Folder))
        {
            return Err(not_found(parent));
        }
        let moving: Vec<PathBuf> = entries.keys().filter(|k| k.starts_with(&from)).cloned().collect();
        for old in moving {
            if let (Some(entry), Ok(rest)) = (entries.remove(&old), old.strip_prefix(&from)) {
                let new = if rest.as_os_str().is_empty() { to.clone() } else { to.join(rest) };
                entries.insert(new, entry);
            }
        }
        Ok(())
    }
}

impl Files for MemFiles {
    fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>> {
        let entries = lock(&self.entries);
        let read = reach(&entries, p, true).and_then(|at| match entries.get(&at) {
            Some(Entry::File(bytes) | Entry::Program(bytes)) => Ok(bytes.clone()),
            Some(_) => Err(other(p, "is a folder")),
            None => Err(not_found(p)),
        });
        futures::future::ready(read).boxed()
    }

    fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        futures::future::ready(self.put(p, Entry::File(b))).boxed()
    }

    fn write_private(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        futures::future::ready(self.put(p, Entry::File(b))).boxed()
    }

    fn write_program(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        futures::future::ready(self.put(p, Entry::Program(b))).boxed()
    }

    fn is_program(&self, p: &Path) -> BoxFuture<'_, io::Result<bool>> {
        let entries = lock(&self.entries);
        let found = reach(&entries, p, true).and_then(|at| match entries.get(&at) {
            Some(entry) => Ok(matches!(entry, Entry::Program(_))),
            None => Err(not_found(p)),
        });
        futures::future::ready(found).boxed()
    }

    fn create_dir_all(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        futures::future::ready(self.put(p, Entry::Folder)).boxed()
    }

    fn symlink(&self, original: &Path, link: &Path) -> BoxFuture<'_, io::Result<()>> {
        futures::future::ready(MemFiles::symlink(self, original, link)).boxed()
    }

    fn list(&self, p: &Path) -> BoxFuture<'_, io::Result<Vec<PathBuf>>> {
        let entries = lock(&self.entries);
        let listed = reach(&entries, p, true).and_then(|at| match entries.get(&at) {
            Some(Entry::Folder) => {
                Ok(entries.keys().filter(|k| k.parent() == Some(at.as_path())).filter_map(|k| k.file_name()).map(|name| p.join(name)).collect())
            }
            Some(_) => Err(other(p, "is a file")),
            None => Err(not_found(p)),
        });
        futures::future::ready(listed).boxed()
    }

    fn rename(&self, from: &Path, to: &Path) -> BoxFuture<'_, io::Result<()>> {
        futures::future::ready(self.move_tree(from, to)).boxed()
    }

    fn remove(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        let mut entries = lock(&self.entries);
        let removed = reach(&entries, p, false).map(|at| entries.retain(|k, _| !k.starts_with(&at)));
        futures::future::ready(removed).boxed()
    }

    fn kind(&self, p: &Path) -> BoxFuture<'_, io::Result<FileKind>> {
        let entries = lock(&self.entries);
        let kind = reach(&entries, p, false).map(|at| match entries.get(&at) {
            Some(Entry::File(_) | Entry::Program(_)) => FileKind::File,
            Some(Entry::Folder) => FileKind::Folder,
            Some(Entry::Link(to)) => FileKind::Symlink { to: to.clone() },
            None => FileKind::Missing,
        });
        futures::future::ready(kind).boxed()
    }

    fn canonicalize(&self, p: &Path) -> BoxFuture<'_, io::Result<PathBuf>> {
        let entries = lock(&self.entries);
        let resolved = reach(&entries, p, true).and_then(|at| Some(at).filter(|at| entries.contains_key(at)).ok_or_else(|| not_found(p)));
        futures::future::ready(resolved).boxed()
    }

    fn lock(&self, p: &Path, holder: &str) -> BoxFuture<'_, Result<Lock, LockFault>> {
        futures::future::ready(self.take(p, holder)).boxed()
    }
}

/// HTTP that answers only what a test scripted, each scripted answer once, in order.
#[derive(Default)]
pub struct FakeHttp {
    state: Mutex<HttpState>,
}

/// What one scripted request answers: at once, or never.
type Scripted = BoxFuture<'static, Result<HttpResponse, HttpFault>>;

#[derive(Default)]
struct HttpState {
    answers: HashMap<(Method, String), VecDeque<Scripted>>,
    sent: Vec<HttpRequest>,
}

impl FakeHttp {
    pub fn respond(&self, method: Method, url: impl Into<String>, answer: Result<HttpResponse, HttpFault>) {
        lock(&self.state).answers.entry((method, url.into())).or_default().push_back(futures::future::ready(answer).boxed());
    }

    /// The next `method` request to `url` is sent and never answered, as a read that stalls: only
    /// its caller's own deadline ends the wait.
    pub fn respond_never(&self, method: Method, url: impl Into<String>) {
        lock(&self.state).answers.entry((method, url.into())).or_default().push_back(futures::future::pending().boxed());
    }

    /// Every request sent, in order.
    pub fn sent(&self) -> Vec<HttpRequest> {
        lock(&self.state).sent.clone()
    }
}

impl Http for FakeHttp {
    fn send(&self, req: HttpRequest) -> BoxFuture<'_, Result<HttpResponse, HttpFault>> {
        let mut state = lock(&self.state);
        let key = (req.method, req.url.clone());
        let answer = state
            .answers
            .get_mut(&key)
            .and_then(VecDeque::pop_front)
            .unwrap_or_else(|| futures::future::ready(Err(HttpFault::Unreachable(format!("nothing answers {:?} {}", key.0, key.1)))).boxed());
        state.sent.push(req);
        answer
    }
}

/// `World::fake()`: the world and a handle on each fake in it.
pub struct FakeWorld {
    pub world: World,
    pub clock: ManualClock,
    pub ids: Arc<SeqIds>,
    pub random: Arc<SeededRandom>,
    pub env: Arc<FakeEnv>,
    pub processes: Arc<FakeProcesses>,
    pub files: Arc<MemFiles>,
    pub http: Arc<FakeHttp>,
}

impl FakeWorld {
    /// Where every fake clock starts: 2026-01-05T09:00:00Z.
    pub const START: At = At::constant(1_767_603_600, 0);

    pub fn new() -> FakeWorld {
        FakeWorld::starting_at(FakeWorld::START)
    }

    pub fn starting_at(start: At) -> FakeWorld {
        let clock = ManualClock::starting_at(start);
        let ids = Arc::new(SeqIds::default());
        let random = Arc::new(SeededRandom::new(0));
        let env = Arc::new(FakeEnv::default());
        let processes = Arc::new(FakeProcesses::default());
        let files = Arc::new(MemFiles::default());
        let http = Arc::new(FakeHttp::default());
        let world = World {
            clock: Arc::new(clock.clone()),
            timers: Arc::new(clock.clone()),
            ids: ids.clone(),
            random: random.clone(),
            env: env.clone(),
            processes: processes.clone(),
            files: files.clone(),
            http: http.clone(),
        };
        FakeWorld { world, clock, ids, random, env, processes, files, http }
    }
}

impl Default for FakeWorld {
    fn default() -> Self {
        FakeWorld::new()
    }
}
