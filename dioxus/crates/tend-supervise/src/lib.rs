//! The desktop app's daemon supervision: the daemon runs as a LaunchAgent under the Rust app's own
//! launchd label, and `ensure` answers the socket once a daemon of the app's own build answers on
//! it, writing the agent's definition, bootstrapping it and kickstarting it as needed. launchd's
//! `KeepAlive` restarts a daemon that exits; the supervisor never spawns one itself.

mod build;

use std::fmt;
use std::path::PathBuf;
use std::time::Duration;

use futures::future::Either;
use tend_world::{Bytes, Command, Install, Output, World};
use tokio::sync::watch;

pub use build::{BuildRead, HEALTH_PATIENCE, read_build};

/// How long `ensure` waits for a started daemon to answer as the app's build.
pub const STARTUP: Duration = Duration::from_secs(15);
/// How often it asks while it waits.
pub const POLL: Duration = Duration::from_millis(200);

const LAUNCHCTL: &str = "/bin/launchctl";
/// Where the daemon finds programs when the person's login shell does not say, and what it adds
/// to what the shell says.
const DAEMON_PATH: &str = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";
/// How long the login shell has to tell its `PATH`.
pub const SHELL_PATIENCE: Duration = Duration::from_secs(10);
const MARK: &str = "__TEND_LAUNCH_PATH__";

pub type SocketPath = PathBuf;

/// The daemon the app supervises, as the app's root resolves it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Daemon {
    pub program: PathBuf,
    pub args: Vec<String>,
    /// The build the app ships; a daemon naming another is replaced.
    pub build: String,
    /// The person's LaunchAgents folder (`~/Library/LaunchAgents`).
    pub agents: PathBuf,
    /// The launchd domain the agent runs in (`gui/<uid>`).
    pub domain: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SuperviseFault {
    /// launchd refused the agent; its words.
    Launchd(String),
    /// The agent's definition could not be written.
    Definition(String),
    /// Something answers the socket that is not a daemon this app can read.
    Unreadable(BuildRead),
    /// No daemon of the app's build answered within `STARTUP`; the last read says what was there.
    NoAnswer { last: Result<String, BuildRead> },
}

impl fmt::Display for SuperviseFault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Launchd(words) => write!(f, "launchd refused the daemon: {words}"),
            Self::Definition(why) => write!(f, "the daemon's launchd definition could not be written: {why}"),
            Self::Unreadable(read) => write!(f, "something on the daemon's socket is not a daemon this app can read; {read}"),
            Self::NoAnswer { last: Ok(build) } => {
                write!(f, "after {} s the daemon still runs build {build}, not this app's", STARTUP.as_secs())
            }
            Self::NoAnswer { last: Err(read) } => write!(f, "no daemon answered within {} s; {read}", STARTUP.as_secs()),
        }
    }
}

impl std::error::Error for SuperviseFault {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Health {
    Unknown,
    Starting,
    Ready,
    Down(SuperviseFault),
}

pub struct Supervisor {
    install: Install,
    daemon: Daemon,
    w: World,
    health: watch::Sender<Health>,
}

fn said(output: &Output) -> String {
    let words = String::from_utf8_lossy(&output.stderr).trim().to_owned();
    if words.is_empty() { format!("launchctl ended {:?}", output.exit) } else { words }
}

fn escape(value: &str) -> String {
    value.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

impl Supervisor {
    pub fn new(install: Install, daemon: Daemon, w: World) -> Self {
        Supervisor { install, daemon, w, health: watch::Sender::new(Health::Unknown) }
    }

    pub fn health(&self) -> watch::Receiver<Health> {
        self.health.subscribe()
    }

    /// The socket, once a daemon of the app's build answers on it.
    pub async fn ensure(&self) -> Result<SocketPath, SuperviseFault> {
        let ensured = self.bring_up().await;
        self.health.send_replace(match &ensured {
            Ok(()) => Health::Ready,
            Err(fault) => Health::Down(fault.clone()),
        });
        ensured.map(|()| self.install.socket.clone())
    }

    async fn bring_up(&self) -> Result<(), SuperviseFault> {
        let replace = match read_build(&self.install.socket, &self.w).await {
            Ok(build) if build == self.daemon.build => return Ok(()),
            Ok(_) => true,
            Err(BuildRead::Connect(_)) => false,
            Err(other) => return Err(SuperviseFault::Unreadable(other)),
        };
        self.health.send_replace(Health::Starting);
        self.apply().await?;
        let service = format!("{}/{}", self.daemon.domain, self.install.launchd_label);
        let kick = if replace { vec!["kickstart", "-k", &service] } else { vec!["kickstart", &service] };
        let kicked = self.launchctl(&kick).await;
        if !kicked.succeeded() {
            return Err(SuperviseFault::Launchd(said(&kicked)));
        }
        self.answered().await
    }

    async fn answered(&self) -> Result<(), SuperviseFault> {
        let until = self.w.clock.now() + STARTUP;
        loop {
            let last = read_build(&self.install.socket, &self.w).await;
            if last.as_deref() == Ok(self.daemon.build.as_str()) {
                return Ok(());
            }
            if self.w.clock.now() >= until {
                return Err(SuperviseFault::NoAnswer { last });
            }
            self.w.timers.sleep_until(self.w.clock.now() + POLL).await;
        }
    }

    /// Writes the agent's definition when it changed and loads it; a changed definition replaces
    /// the loaded one, waiting out launchd's bootout, which returns before the old job is gone.
    async fn apply(&self) -> Result<(), SuperviseFault> {
        let plist = self.daemon.agents.join(format!("{}.plist", self.install.launchd_label));
        let desired = Bytes::from(self.definition(&self.launch_path().await));
        let path = plist.to_string_lossy().into_owned();
        let changed = self.w.files.read(&plist).await.ok().as_ref() != Some(&desired);
        if !changed {
            // Already loaded is the usual answer; kickstart says whether the job is there.
            self.launchctl(&["bootstrap", &self.daemon.domain, &path]).await;
            return Ok(());
        }
        self.w.files.write_atomic(&plist, desired).await.map_err(|error| SuperviseFault::Definition(error.to_string()))?;
        let service = format!("{}/{}", self.daemon.domain, self.install.launchd_label);
        self.launchctl(&["bootout", &service]).await;
        let until = self.w.clock.now() + STARTUP;
        loop {
            let loaded = self.launchctl(&["bootstrap", &self.daemon.domain, &path]).await;
            if loaded.succeeded() {
                return Ok(());
            }
            if self.w.clock.now() >= until {
                return Err(SuperviseFault::Launchd(said(&loaded)));
            }
            self.w.timers.sleep_until(self.w.clock.now() + POLL).await;
        }
    }

    async fn launchctl(&self, args: &[&str]) -> Output {
        self.w.processes.run(Command::new(LAUNCHCTL, "/").args(args.iter().copied())).await
    }

    /// The person's login shell's `PATH` with the system's after it, or the system's alone when
    /// no shell is named or it does not answer within `SHELL_PATIENCE`.
    // shortcut: a shell that misses its budget leaves the system PATH until the definition is next
    // written (a new build); ask again on every ensure if that bites.
    async fn launch_path(&self) -> String {
        let Some(shell) = self.w.env.var("SHELL") else { return DAEMON_PATH.to_owned() };
        let passed = ["HOME", "USER", "LOGNAME", "TMPDIR"].into_iter().filter_map(|name| Some((name, self.w.env.var(name)?)));
        let ask =
            passed.fold(Command::new(&shell, "/").args(["-ilc", &format!("printf '{MARK}%s{MARK}' \"$PATH\"")]), |ask, (name, value)| ask.env(name, value));
        let asked = self.w.processes.run(ask);
        let patience = self.w.timers.sleep_until(self.w.clock.now() + SHELL_PATIENCE);
        let Either::Left((told, _)) = futures::future::select(asked, patience).await else { return DAEMON_PATH.to_owned() };
        let told = String::from_utf8_lossy(&told.stdout).split(MARK).nth(1).unwrap_or_default().to_owned();
        let mut path: Vec<&str> = Vec::new();
        for dir in told.split(':').chain(DAEMON_PATH.split(':')).filter(|dir| !dir.is_empty()) {
            if !path.contains(&dir) {
                path.push(dir);
            }
        }
        path.join(":")
    }

    fn definition(&self, path: &str) -> String {
        let path = escape(path);
        let label = escape(&self.install.launchd_label);
        let log = escape(&self.install.data_dir.join("daemon.log").to_string_lossy());
        let words: String = std::iter::once(self.daemon.program.to_string_lossy().into_owned())
            .chain(self.daemon.args.iter().cloned())
            .map(|word| format!("    <string>{}</string>\n", escape(&word)))
            .collect();
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{label}</string>
  <key>ProgramArguments</key>
  <array>
{words}  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>{path}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  <string>Standard</string>
  <key>StandardOutPath</key>
  <string>{log}</string>
  <key>StandardErrorPath</key>
  <string>{log}</string>
</dict>
</plist>
"#
        )
    }
}
