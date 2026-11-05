//! Each session's program in a memory share of its own, on Linux with systemd's user manager
//! (R-448, TS 462beb6772): the program a session launches runs in a transient scope whose
//! `MemoryHigh` and `MemoryMax` come from the machine's memory and its floor, and the session is
//! told once when its scope is slowed down or has a process killed for going over. Without systemd,
//! launches are unchanged and one line says so.
//!
//! The programs spawn through the world's `Processes`; `ScopedProcesses` wraps it, so the one
//! program a session's launch starts in its folder is the one placed in the scope, and every port
//! stays as it is.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use futures::FutureExt;
use tend_turns::Conversations;
use tend_wire::next::SessionId;
use tend_world::{BoxFuture, Command, Exit, Group, GroupId, Output, Piped, Processes, SpawnFault, World};
use tokio::sync::OnceCell;

use crate::sessions::lock;

/// How often each scope's memory events are read.
pub const WATCH_EVERY: Duration = Duration::from_secs(10);
const MIB: u64 = 1024 * 1024;
const GIB: u64 = 1024 * MIB;
const ADVICE: &str = "run fewer test files at once or use --max-concurrency.";

/// A session's share of the machine: half of what the floor leaves, slowed down at three quarters
/// of that.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Share {
    pub high: u64,
    pub max: u64,
}

impl Share {
    pub fn of(total: u64, floor: u64) -> Share {
        let max = total.saturating_sub(floor) / 2;
        Share { high: max / 4 * 3, max }
    }
}

/// What a scope's `memory.events` counts.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct Events {
    oom_kills: u64,
    high: u64,
}

struct Placed {
    session: SessionId,
    unit: String,
    share: Share,
}

struct Watch {
    cgroup: Option<PathBuf>,
    share: Share,
    last: Events,
    slowed: bool,
}

/// The scopes this machine's sessions run in.
pub struct Scopes {
    w: World,
    /// Whether this machine may have systemd's user manager at all.
    linux: bool,
    runner: OnceCell<Result<PathBuf, String>>,
    /// The next program launched in each folder, and the scope it goes in.
    pending: Mutex<HashMap<PathBuf, Placed>>,
    watched: Mutex<BTreeMap<SessionId, Watch>>,
}

impl Scopes {
    /// The scopes of a machine; on one that is not Linux every launch stays as it is.
    pub fn new(w: World, linux: bool) -> Scopes {
        Scopes { w, linux, runner: OnceCell::new(), pending: Mutex::default(), watched: Mutex::default() }
    }

    /// Asks systemd once whether a program can be placed in a scope of its own, and says once when
    /// it cannot.
    async fn runner(&self) -> Option<PathBuf> {
        let found = self
            .runner
            .get_or_init(|| async {
                let runner = PathBuf::from("systemd-run");
                let mut probe = Command::new(&runner, "/").args(["--user", "--scope", "--quiet", "--collect", "--", "true"]);
                probe.env.extend(self.bus());
                let ran = self.w.processes.run(probe).await;
                let found = match ran.exit {
                    Exit::Code(0) => Ok(runner),
                    exit => Err(format!("systemd-run --user ended {exit:?}: {}", String::from_utf8_lossy(&ran.stderr).trim())),
                };
                if let Err(why) = &found {
                    tracing::warn!(%why, "sessions run without their own memory share on this machine");
                }
                found
            })
            .await;
        found.as_ref().ok().cloned()
    }

    /// What reaching the user manager needs from the daemon's environment.
    fn bus(&self) -> Vec<(String, String)> {
        ["XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"].into_iter().filter_map(|name| self.w.env.var(name).map(|value| (name.to_owned(), value))).collect()
    }

    /// The next program launched in `cwd` runs in a scope of its own for `session`, sized `share`;
    /// without systemd nothing changes.
    pub async fn expect(&self, session: &SessionId, cwd: &Path, share: Share) {
        if !self.linux || self.runner().await.is_none() {
            return;
        }
        let word = |text: &str| text.chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' }).collect::<String>();
        let minted = word(self.w.ids.mint().as_str());
        let unit = format!("tend-{}-{}.scope", word(session.as_str()), &minted[..minted.len().min(12)]);
        lock(&self.pending).insert(cwd.to_path_buf(), Placed { session: session.clone(), unit, share });
    }

    /// `cmd` as its scope runs it, when a launch expects one in its folder; else as it was.
    fn placed(&self, cmd: Command) -> Command {
        let Some(placed) = lock(&self.pending).remove(&cmd.cwd) else { return cmd };
        let Some(Ok(runner)) = self.runner.get() else { return cmd };
        let megabytes = |bytes: u64| format!("{}M", bytes / MIB);
        let mut args = vec![
            "--user".to_owned(),
            "--scope".to_owned(),
            "--quiet".to_owned(),
            "--collect".to_owned(),
            format!("--unit={}", placed.unit),
            "-p".to_owned(),
            format!("MemoryHigh={}", megabytes(placed.share.high)),
            "-p".to_owned(),
            format!("MemoryMax={}", megabytes(placed.share.max)),
            "--".to_owned(),
            cmd.program.display().to_string(),
        ];
        args.extend(cmd.args);
        let mut env = cmd.env;
        env.extend(self.bus());
        lock(&self.watched).insert(placed.session, Watch { cgroup: None, share: placed.share, last: Events::default(), slowed: false });
        Command { program: runner.clone(), args, cwd: cmd.cwd, env, stdin: cmd.stdin }
    }

    /// The session's program came up as `pid`: its scope is watched from its events now. A launch
    /// that never came up lets its scope go.
    pub async fn running(&self, session: &SessionId, pid: Option<u32>) {
        if !lock(&self.watched).contains_key(session) {
            return;
        }
        let Some(pid) = pid else { return self.ended(session) };
        let Ok(text) = self.w.files.read(Path::new(&format!("/proc/{pid}/cgroup"))).await else { return };
        let Some(path) = String::from_utf8_lossy(&text).lines().find_map(|line| line.strip_prefix("0::").map(str::to_owned)) else { return };
        let cgroup = Path::new("/sys/fs/cgroup").join(path.trim_start_matches('/'));
        let last = self.events(&cgroup).await.unwrap_or_default();
        if let Some(watch) = lock(&self.watched).get_mut(session) {
            watch.cgroup = Some(cgroup);
            watch.last = last;
        }
    }

    /// The session's program is gone: its scope is no longer watched.
    pub fn ended(&self, session: &SessionId) {
        lock(&self.watched).remove(session);
    }

    async fn events(&self, cgroup: &Path) -> Option<Events> {
        let text = self.w.files.read(&cgroup.join("memory.events")).await.ok()?;
        let text = String::from_utf8_lossy(&text);
        let count = |name: &str| text.lines().find_map(|line| line.strip_prefix(name)?.strip_prefix(' ')?.trim().parse::<u64>().ok()).unwrap_or(0);
        Some(Events { oom_kills: count("oom_kill"), high: count("high") })
    }

    /// Reads each watched scope's events once, and answers what each session whose scope went over
    /// since is to be told: a kill each time one happens, a slowdown once.
    pub async fn check(&self) -> Vec<(SessionId, String)> {
        let cgroups: Vec<(SessionId, PathBuf)> =
            lock(&self.watched).iter().filter_map(|(session, watch)| Some((session.clone(), watch.cgroup.clone()?))).collect();
        let mut told = Vec::new();
        for (session, cgroup) in cgroups {
            let Some(now) = self.events(&cgroup).await else { continue };
            let mut watched = lock(&self.watched);
            let Some(watch) = watched.get_mut(&session) else { continue };
            let gigabytes = |bytes: u64| bytes.div_ceil(GIB);
            if now.oom_kills > watch.last.oom_kills {
                told.push((
                    session,
                    format!("Your test run used more than this session's memory share ({} GB) and was stopped; {ADVICE}", gigabytes(watch.share.max)),
                ));
            } else if now.high > watch.last.high && !watch.slowed {
                watch.slowed = true;
                told.push((
                    session,
                    format!("Your test run used more than this session's memory share ({} GB), so it was slowed down; {ADVICE}", gigabytes(watch.share.high)),
                ));
            }
            watch.last = now;
        }
        told
    }
}

/// Reads every watched scope each `WATCH_EVERY` and tells each session whose scope went over, for
/// as long as the scopes are held.
pub(crate) async fn watch_shares(shares: Weak<Scopes>, conversations: Conversations, w: World) {
    loop {
        w.timers.sleep_until(w.clock.now() + WATCH_EVERY).await;
        let Some(shares) = shares.upgrade() else { return };
        for (session, words) in shares.check().await {
            if let Err(refusal) = conversations.notify(&session, words).await {
                tracing::warn!(session = session.as_str(), why = refusal.why, "a session was not told it went over its memory share");
            }
        }
    }
}

/// The world's processes, with the program a session's launch expects placed in its scope.
pub struct ScopedProcesses {
    pub inner: Arc<dyn Processes>,
    pub scopes: Arc<Scopes>,
}

impl Processes for ScopedProcesses {
    fn run(&self, cmd: Command) -> BoxFuture<'_, Output> {
        self.inner.run(cmd)
    }

    fn group(&self, cmd: Command) -> BoxFuture<'_, Result<Group, SpawnFault>> {
        let cmd = self.scopes.placed(cmd);
        self.inner.group(cmd).boxed()
    }

    fn pipe(&self, cmd: Command) -> BoxFuture<'_, Result<Piped, SpawnFault>> {
        let cmd = self.scopes.placed(cmd);
        self.inner.pipe(cmd).boxed()
    }

    fn kill(&self, group: &GroupId) -> bool {
        self.inner.kill(group)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use std::path::Path;
    use std::sync::Arc;

    use tend_wire::next::SessionId;
    use tend_world::{Bytes, Command, Exit, FakeWorld, Output, Processes, Script};

    use super::{GIB, ScopedProcesses, Scopes, Share};

    const SCOPE: &str = "/sys/fs/cgroup/user.slice/user-1000.slice/user@1000.service/app.slice/tend-s-work-id-1.scope";

    fn ends(code: i32) -> Script {
        Script::Ends(Output { exit: Exit::Code(code), stdout: Bytes::new(), stderr: Bytes::new() })
    }

    fn session() -> SessionId {
        SessionId::from_static("s-work")
    }

    fn placed(fake: &FakeWorld, linux: bool) -> (Arc<Scopes>, ScopedProcesses) {
        let scopes = Arc::new(Scopes::new(fake.world.clone(), linux));
        (scopes.clone(), ScopedProcesses { inner: fake.world.processes.clone(), scopes })
    }

    fn program() -> Command {
        Command::new("/usr/bin/claude", "/work").args(["--print"])
    }

    // traces: D16 keep "A Linux launch with systemd --user runs the program in a transient scope sized from the floor (462beb6772)"
    #[tokio::test]
    async fn a_linux_launch_runs_its_program_in_a_scope_sized_from_the_floor_and_only_that_program() {
        let fake = FakeWorld::new();
        fake.processes.script("systemd-run", ends(0));
        fake.processes.script("/usr/bin/claude", Script::Runs);
        let (scopes, processes) = placed(&fake, true);

        scopes.expect(&session(), Path::new("/work"), Share::of(16 * GIB, 4 * GIB)).await;
        processes.group(program()).await.unwrap();
        processes.group(program()).await.unwrap();

        let ran = fake.processes.ran();
        let scoped = &ran[ran.len() - 2];
        assert_eq!(scoped.program, Path::new("systemd-run"));
        let args = [
            "--user",
            "--scope",
            "--quiet",
            "--collect",
            "--unit=tend-s-work-id-1.scope",
            "-p",
            "MemoryHigh=4608M",
            "-p",
            "MemoryMax=6144M",
            "--",
            "/usr/bin/claude",
            "--print",
        ];
        assert_eq!(scoped.args, args);
        assert_eq!(ran.last().unwrap().program, Path::new("/usr/bin/claude"), "a second program in the folder is not the launch's");
    }

    // traces: D16 keep "Without systemd a launch is unchanged and one line says so (462beb6772)"
    #[tokio::test]
    async fn without_systemd_or_off_linux_a_launch_is_unchanged() {
        for linux in [true, false] {
            let fake = FakeWorld::new();
            fake.processes.script("systemd-run", ends(1));
            fake.processes.script("/usr/bin/claude", Script::Runs);
            let (scopes, processes) = placed(&fake, linux);

            scopes.expect(&session(), Path::new("/work"), Share::of(16 * GIB, 4 * GIB)).await;
            processes.group(program()).await.unwrap();

            let ran = fake.processes.ran();
            assert_eq!(ran.last().unwrap().program, Path::new("/usr/bin/claude"), "linux {linux}");
            assert_eq!(ran.iter().filter(|cmd| cmd.program == Path::new("systemd-run")).count(), usize::from(linux), "systemd is asked only on Linux");
        }
    }

    async fn events(fake: &FakeWorld, oom_kills: u64, high: u64) {
        let text = format!("low 0\nhigh {high}\nmax 0\noom 0\noom_kill {oom_kills}\n");
        fake.world.files.write_atomic(&Path::new(SCOPE).join("memory.events"), text.into_bytes().into()).await.unwrap();
    }

    // traces: D16 keep "A kill in a session's scope tells that session, and a slowdown tells it once (462beb6772)"
    #[tokio::test]
    async fn a_kill_in_a_sessions_scope_tells_it_and_a_slowdown_tells_it_once() {
        let fake = FakeWorld::new();
        fake.processes.script("systemd-run", ends(0));
        fake.processes.script("/usr/bin/claude", Script::Runs);
        let (scopes, processes) = placed(&fake, true);
        scopes.expect(&session(), Path::new("/work"), Share::of(16 * GIB, 4 * GIB)).await;
        processes.group(program()).await.unwrap();
        let cgroup = format!("0::{}\n", SCOPE.trim_start_matches("/sys/fs/cgroup"));
        fake.world.files.write_atomic(Path::new("/proc/42/cgroup"), cgroup.into_bytes().into()).await.unwrap();
        events(&fake, 0, 0).await;
        scopes.running(&session(), Some(42)).await;

        let quiet = scopes.check().await;
        events(&fake, 0, 3).await;
        let slowed = scopes.check().await;
        events(&fake, 0, 9).await;
        let slowed_again = scopes.check().await;
        events(&fake, 1, 9).await;
        let killed = scopes.check().await;

        assert_eq!(quiet, Vec::new());
        assert_eq!(slowed.len(), 1);
        assert!(slowed[0].1.contains("(5 GB), so it was slowed down"), "{slowed:?}");
        assert_eq!(slowed_again, Vec::new(), "a slowdown tells once");
        assert_eq!(killed.len(), 1);
        assert!(killed[0].1.contains("(6 GB) and was stopped"), "{killed:?}");
        scopes.ended(&session());
        events(&fake, 2, 9).await;
        assert_eq!(scopes.check().await, Vec::new(), "an ended session's scope is watched no more");
    }
}
