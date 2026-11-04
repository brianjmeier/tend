//! The real machine, on tokio. The one place that reads the clock, sleeps, draws random bytes,
//! spawns, touches files and opens connections; everything else receives these through `World`.

use std::collections::BTreeMap;
use std::fs::TryLockError;
use std::io::{self, Read as _, Write as _};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::process::ExitStatusExt;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::process::{ExitStatus, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::task::{Context, Poll, ready};

use futures::FutureExt;
use rustix::process::{Pid, Signal, kill_process_group};
use rustix::time::{ClockId, clock_gettime};
use tokio::io::{AsyncRead as _, AsyncWrite as _, AsyncWriteExt};
use tokio::process::{ChildStdin, ChildStdout};

use crate::{
    At, BoxFuture, Bytes, Clock, Command, Env, Exit, FileKind, Files, Group, GroupHandle, GroupId, Http, HttpFault, HttpRequest, HttpResponse, Id, Ids,
    Instant, Lock, LockFault, Method, Output, Piped, Processes, Random, SpawnFault, Timers, World,
};

pub(crate) fn world() -> World {
    let time = Arc::new(RealTime { origin: std::time::Instant::now() });
    World {
        clock: time.clone(),
        timers: time,
        ids: Arc::new(RealIds),
        random: Arc::new(RealRandom),
        env: Arc::new(RealEnv),
        processes: Arc::new(RealProcesses { boot: boot() }),
        files: Arc::new(RealFiles { written: AtomicU64::new(0) }),
        http: Arc::new(RealHttp { client: reqwest::Client::new() }),
    }
}

struct RealTime {
    origin: std::time::Instant,
}

impl Clock for RealTime {
    fn now(&self) -> Instant {
        Instant(self.origin.elapsed())
    }

    fn wall(&self) -> At {
        At::now()
    }
}

impl Timers for RealTime {
    fn sleep_until(&self, at: Instant) -> BoxFuture<'static, ()> {
        // tokio rounds a deadline up to its next tick, so a moment already reached is answered here.
        if at <= self.now() {
            return futures::future::ready(()).boxed();
        }
        tokio::time::sleep_until(tokio::time::Instant::from_std(self.origin + at.0)).boxed()
    }
}

struct RealIds;

impl Ids for RealIds {
    fn mint(&self) -> Id {
        Id(uuid::Uuid::new_v4().to_string())
    }
}

struct RealRandom;

impl Random for RealRandom {
    fn fill(&self, buf: &mut [u8]) {
        getrandom::fill(buf).unwrap_or_else(|error| panic!("the system's random source failed: {error}"));
    }
}

struct RealEnv;

impl Env for RealEnv {
    fn vars(&self) -> BTreeMap<String, String> {
        std::env::vars_os().filter_map(|(name, value)| Some((name.into_string().ok()?, value.into_string().ok()?))).collect()
    }
}

struct RealProcesses {
    /// When this machine booted, in seconds since the epoch, read once.
    boot: i64,
}

/// How far two readings of one boot may differ: each is the wall clock less the time since boot,
/// and the wall clock may be stepped between them.
const BOOT_JITTER_S: u64 = 5;

/// When this machine booted, in seconds since the epoch: the wall clock less the time since boot,
/// sleep included (Apple's monotonic clock counts sleep; elsewhere the boot-time clock does).
fn boot() -> i64 {
    #[cfg(target_vendor = "apple")]
    const SINCE_BOOT: ClockId = ClockId::Monotonic;
    #[cfg(not(target_vendor = "apple"))]
    const SINCE_BOOT: ClockId = ClockId::Boottime;
    clock_gettime(ClockId::Realtime).tv_sec - clock_gettime(SINCE_BOOT).tv_sec
}

fn command(cmd: &Command) -> tokio::process::Command {
    let mut command = tokio::process::Command::new(&cmd.program);
    command.args(&cmd.args).current_dir(&cmd.cwd).env_clear().envs(cmd.env.iter().map(|(k, v)| (k, v)));
    command
}

fn exit_of(status: ExitStatus) -> Exit {
    match (status.code(), status.signal()) {
        (Some(code), _) => Exit::Code(code),
        (None, Some(signal)) => Exit::Signal(signal),
        (None, None) => Exit::NotStarted(format!("ended with no code or signal: {status}")),
    }
}

fn fault_of(program: &Path, error: &io::Error) -> SpawnFault {
    match error.kind() {
        io::ErrorKind::NotFound => SpawnFault::NotFound(program.to_path_buf()),
        io::ErrorKind::PermissionDenied => SpawnFault::Denied(program.to_path_buf()),
        _ => SpawnFault::Other(format!("{}: {error}", program.display())),
    }
}

async fn run(cmd: Command) -> Output {
    let not_started = |why: String| Output { exit: Exit::NotStarted(why), stdout: Bytes::new(), stderr: Bytes::new() };
    let spawned = command(&cmd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true).spawn();
    let mut child = match spawned {
        Ok(child) => child,
        Err(error) => return not_started(format!("{}: {error}", cmd.program.display())),
    };
    if let Some(mut stdin) = child.stdin.take() {
        // A program that exits without reading its input is not a failure to run it.
        let _ = stdin.write_all(&cmd.stdin).await;
    }
    match child.wait_with_output().await {
        Ok(output) => Output { exit: exit_of(output.status), stdout: Bytes::from(output.stdout), stderr: Bytes::from(output.stderr) },
        Err(error) => not_started(format!("{}: {error}", cmd.program.display())),
    }
}

struct RealGroup {
    child: tokio::process::Child,
    leader: Option<Pid>,
}

impl GroupHandle for RealGroup {
    fn wait(&mut self) -> BoxFuture<'_, Exit> {
        async move {
            match self.child.wait().await {
                Ok(status) => exit_of(status),
                Err(error) => Exit::NotStarted(format!("lost the group: {error}")),
            }
        }
        .boxed()
    }

    fn kill_now(&mut self) {
        if let Some(leader) = self.leader {
            // A group already gone answers ESRCH, which is the outcome asked for.
            let _ = kill_process_group(leader, Signal::KILL);
        }
    }
}

/// The pid the group with this id is signalled through. Never pid 1: `kill(-1)` signals every process.
fn leader(group: &GroupId) -> Option<Pid> {
    i32::try_from(group.pgid).ok().and_then(Pid::from_raw).filter(|pid| !pid.is_init())
}

/// A child's standard input. tokio's shutdown leaves the pipe open, so closing drops it, and the
/// program reads to its end; tokio writes it unbuffered, so nothing waits to be flushed.
struct Stdin(Option<ChildStdin>);

impl futures::io::AsyncWrite for Stdin {
    fn poll_write(mut self: Pin<&mut Self>, cx: &mut Context<'_>, buf: &[u8]) -> Poll<io::Result<usize>> {
        match &mut self.0 {
            Some(stdin) => Pin::new(stdin).poll_write(cx, buf),
            None => Poll::Ready(Err(io::ErrorKind::BrokenPipe.into())),
        }
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        match &mut self.0 {
            Some(stdin) => Pin::new(stdin).poll_flush(cx),
            None => Poll::Ready(Ok(())),
        }
    }

    fn poll_close(mut self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        self.0 = None;
        Poll::Ready(Ok(()))
    }
}

/// A child's standard output.
struct Stdout(ChildStdout);

impl futures::io::AsyncRead for Stdout {
    fn poll_read(mut self: Pin<&mut Self>, cx: &mut Context<'_>, buf: &mut [u8]) -> Poll<io::Result<usize>> {
        let mut read = tokio::io::ReadBuf::new(buf);
        ready!(Pin::new(&mut self.0).poll_read(cx, &mut read))?;
        Poll::Ready(Ok(read.filled().len()))
    }
}

impl RealProcesses {
    /// Spawns `cmd` as the leader of a new process group, with pipes to its standard input and
    /// output when `piped`; its standard error goes nowhere.
    fn start(&self, cmd: &Command, piped: bool) -> Result<(Group, Option<ChildStdin>, Option<ChildStdout>), SpawnFault> {
        let stdio = || if piped { Stdio::piped() } else { Stdio::null() };
        let spawned = command(cmd).process_group(0).stdin(stdio()).stdout(stdio()).stderr(Stdio::null()).spawn();
        let mut child = spawned.map_err(|error| fault_of(&cmd.program, &error))?;
        let pid = child.id().ok_or_else(|| SpawnFault::Other(format!("{} ended before it had a pid", cmd.program.display())))?;
        let id = GroupId { pgid: pid, boot: self.boot };
        let (input, output) = (child.stdin.take(), child.stdout.take());
        Ok((Group::new(id, Box::new(RealGroup { child, leader: leader(&id) })), input, output))
    }
}

impl Processes for RealProcesses {
    fn run(&self, cmd: Command) -> BoxFuture<'_, Output> {
        run(cmd).boxed()
    }

    fn group(&self, cmd: Command) -> BoxFuture<'_, Result<Group, SpawnFault>> {
        async move { self.start(&cmd, false).map(|(group, ..)| group) }.boxed()
    }

    fn pipe(&self, cmd: Command) -> BoxFuture<'_, Result<Piped, SpawnFault>> {
        async move {
            let (group, Some(input), Some(output)) = self.start(&cmd, true)? else {
                return Err(SpawnFault::Other(format!("{} started without its pipes", cmd.program.display())));
            };
            Ok(Piped { group, input: Box::new(Stdin(Some(input))), output: Box::new(Stdout(output)) })
        }
        .boxed()
    }

    fn kill(&self, group: &GroupId) -> bool {
        group.boot.abs_diff(self.boot) <= BOOT_JITTER_S && leader(group).is_some_and(|leader| kill_process_group(leader, Signal::KILL).is_ok())
    }
}

struct RealFiles {
    written: AtomicU64,
}

/// Who may read a written file: anyone the person's umask lets, or its owner alone (the file
/// `0600` inside a `0700` folder).
#[derive(Clone, Copy)]
enum Access {
    Shared,
    Owner,
    Program,
}

impl Access {
    /// The mode a new file takes, where the system's default is not it.
    fn mode(&self) -> Option<u32> {
        match self {
            Access::Shared => None,
            Access::Owner => Some(0o600),
            Access::Program => Some(0o755),
        }
    }
}

impl RealFiles {
    /// Writes a draft beside `p` and renames it over `p`, so a reader sees the whole file or the old one.
    fn write(&self, p: &Path, b: Bytes, access: Access) -> impl Future<Output = io::Result<()>> + use<> {
        let p = p.to_path_buf();
        let n = self.written.fetch_add(1, Ordering::Relaxed);
        async move {
            let parent = p.parent().ok_or_else(|| io::Error::other(format!("{} has no folder", p.display())))?;
            tokio::fs::create_dir_all(parent).await?;
            if let Access::Owner = access {
                tokio::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700)).await?;
            }
            let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let draft = parent.join(format!(".{name}.{}.{n}.tmp", std::process::id()));
            let written = async {
                let mut open = tokio::fs::OpenOptions::new();
                open.write(true).create_new(true);
                if let Some(mode) = access.mode() {
                    open.mode(mode);
                }
                let mut file = open.open(&draft).await?;
                file.write_all(&b).await?;
                file.flush().await?;
                drop(file);
                tokio::fs::rename(&draft, &p).await
            }
            .await;
            if written.is_err() {
                let _ = tokio::fs::remove_file(&draft).await;
            }
            written
        }
    }
}

/// Takes `p` for `holder`, or reads who holds it. The lock is the system's own on the open file,
/// so it ends when the `Lock` drops or its process does, and a holder that crashed never locks the
/// next one out. A second holder that reads between the lock and the name may see the name before.
fn take(p: &Path, holder: &str) -> Result<Lock, LockFault> {
    if let Some(folder) = p.parent() {
        std::fs::create_dir_all(folder)?;
    }
    let mut file = std::fs::OpenOptions::new().read(true).write(true).create(true).truncate(false).open(p)?;
    match file.try_lock() {
        Ok(()) => {
            file.set_len(0)?;
            file.write_all(holder.as_bytes())?;
            Ok(Lock { _held: Box::new(file) })
        }
        Err(TryLockError::WouldBlock) => {
            let mut by = String::new();
            file.read_to_string(&mut by)?;
            Err(LockFault::Held { by })
        }
        Err(TryLockError::Error(error)) => Err(error.into()),
    }
}

async fn remove(p: PathBuf) -> io::Result<()> {
    let removed = match tokio::fs::symlink_metadata(&p).await {
        Ok(meta) if meta.is_dir() => tokio::fs::remove_dir_all(&p).await,
        Ok(_) => tokio::fs::remove_file(&p).await,
        Err(error) => Err(error),
    };
    match removed {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}

impl Files for RealFiles {
    fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>> {
        let p = p.to_path_buf();
        async move { tokio::fs::read(p).await.map(Bytes::from) }.boxed()
    }

    fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        self.write(p, b, Access::Shared).boxed()
    }

    fn write_private(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        self.write(p, b, Access::Owner).boxed()
    }

    fn write_program(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        self.write(p, b, Access::Program).boxed()
    }

    fn is_program(&self, p: &Path) -> BoxFuture<'_, io::Result<bool>> {
        let p = p.to_path_buf();
        async move { tokio::fs::metadata(p).await.map(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0) }.boxed()
    }

    fn create_dir_all(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        tokio::fs::create_dir_all(p.to_path_buf()).boxed()
    }

    fn symlink(&self, original: &Path, link: &Path) -> BoxFuture<'_, io::Result<()>> {
        let (original, link) = (original.to_path_buf(), link.to_path_buf());
        async move {
            if let Some(folder) = link.parent() {
                tokio::fs::create_dir_all(folder).await?;
            }
            tokio::fs::symlink(original, link).await
        }
        .boxed()
    }

    fn list(&self, p: &Path) -> BoxFuture<'_, io::Result<Vec<PathBuf>>> {
        let p = p.to_path_buf();
        async move {
            let mut entries = tokio::fs::read_dir(p).await?;
            let mut listed = Vec::new();
            while let Some(entry) = entries.next_entry().await? {
                listed.push(entry.path());
            }
            listed.sort();
            Ok(listed)
        }
        .boxed()
    }

    fn rename(&self, from: &Path, to: &Path) -> BoxFuture<'_, io::Result<()>> {
        let (from, to) = (from.to_path_buf(), to.to_path_buf());
        async move { tokio::fs::rename(from, to).await }.boxed()
    }

    fn remove(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        remove(p.to_path_buf()).boxed()
    }

    fn kind(&self, p: &Path) -> BoxFuture<'_, io::Result<FileKind>> {
        let p = p.to_path_buf();
        async move {
            let found = match tokio::fs::symlink_metadata(&p).await {
                Ok(meta) => meta.file_type(),
                Err(error) if matches!(error.kind(), io::ErrorKind::NotFound | io::ErrorKind::NotADirectory) => return Ok(FileKind::Missing),
                Err(error) => return Err(error),
            };
            Ok(match found {
                found if found.is_symlink() => FileKind::Symlink { to: tokio::fs::read_link(&p).await? },
                found if found.is_dir() => FileKind::Folder,
                found if found.is_file() => FileKind::File,
                _ => FileKind::Other,
            })
        }
        .boxed()
    }

    fn canonicalize(&self, p: &Path) -> BoxFuture<'_, io::Result<PathBuf>> {
        tokio::fs::canonicalize(p.to_path_buf()).boxed()
    }

    fn lock(&self, p: &Path, holder: &str) -> BoxFuture<'_, Result<Lock, LockFault>> {
        let (p, holder) = (p.to_path_buf(), holder.to_owned());
        async move { tokio::task::spawn_blocking(move || take(&p, &holder)).await.unwrap_or_else(|error| Err(io::Error::other(error).into())) }.boxed()
    }
}

struct RealHttp {
    client: reqwest::Client,
}

fn method_of(method: Method) -> reqwest::Method {
    match method {
        Method::Get => reqwest::Method::GET,
        Method::Post => reqwest::Method::POST,
        Method::Put => reqwest::Method::PUT,
        Method::Patch => reqwest::Method::PATCH,
        Method::Delete => reqwest::Method::DELETE,
    }
}

fn http_fault(error: &reqwest::Error) -> HttpFault {
    if error.is_connect() { HttpFault::Unreachable(error.to_string()) } else { HttpFault::Broken(error.to_string()) }
}

impl Http for RealHttp {
    fn send(&self, req: HttpRequest) -> BoxFuture<'_, Result<HttpResponse, HttpFault>> {
        async move {
            let mut builder = self.client.request(method_of(req.method), &req.url).body(req.body);
            for (name, value) in &req.headers {
                builder = builder.header(name, value);
            }
            let response = builder.send().await.map_err(|error| http_fault(&error))?;
            let status = response.status().as_u16();
            let headers = response.headers().iter().map(|(name, value)| (name.to_string(), String::from_utf8_lossy(value.as_bytes()).into_owned())).collect();
            let body = response.bytes().await.map_err(|error| http_fault(&error))?;
            Ok(HttpResponse { status, headers, body })
        }
        .boxed()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Through the port, a guard that let pid 1 by would signal every process this user owns.
    #[test]
    fn no_group_is_signalled_through_pid_0_pid_1_or_a_pid_that_cannot_be() {
        assert_eq!([0, 1, u32::MAX].map(|pgid| leader(&GroupId { pgid, boot: 0 })), [None, None, None]);
        assert!(leader(&GroupId { pgid: 4242, boot: 0 }).is_some());
    }
}
