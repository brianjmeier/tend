//! The real machine, on tokio. The one place that reads the clock, sleeps, draws random bytes,
//! spawns, touches files and opens connections; everything else receives these through `World`.

use std::io;
use std::os::unix::fs::PermissionsExt;
use std::os::unix::process::ExitStatusExt;
use std::path::{Path, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use futures::FutureExt;
use rustix::process::{Pid, Signal, kill_process_group};
use rustix::time::{ClockId, clock_gettime};
use tokio::io::AsyncWriteExt;

use crate::{
    At, BoxFuture, Bytes, Clock, Command, Exit, Files, Group, GroupHandle, GroupId, Http, HttpFault, HttpRequest, HttpResponse, Id, Ids, Instant, Method,
    Output, Processes, Random, SpawnFault, Timers, World,
};

pub(crate) fn world() -> World {
    let time = Arc::new(RealTime { origin: std::time::Instant::now() });
    World {
        clock: time.clone(),
        timers: time,
        ids: Arc::new(RealIds),
        random: Arc::new(RealRandom),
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

impl Processes for RealProcesses {
    fn run(&self, cmd: Command) -> BoxFuture<'_, Output> {
        run(cmd).boxed()
    }

    fn group(&self, cmd: Command) -> BoxFuture<'_, Result<Group, SpawnFault>> {
        async move {
            let spawned = command(&cmd).process_group(0).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn();
            let child = spawned.map_err(|error| fault_of(&cmd.program, &error))?;
            let pid = child.id().ok_or_else(|| SpawnFault::Other(format!("{} ended before it had a pid", cmd.program.display())))?;
            let id = GroupId { pgid: pid, boot: self.boot };
            Ok(Group::new(id, Box::new(RealGroup { child, leader: leader(&id) })))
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
                if let Access::Owner = access {
                    open.mode(0o600);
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
