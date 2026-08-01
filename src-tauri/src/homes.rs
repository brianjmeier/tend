use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    process::Child,
    sync::Mutex,
    time::{Duration, Instant},
};

use serde::Serialize;

use crate::daemon::{self, SocketProbe};

const HOME_DAEMON_UNREACHABLE_MESSAGE: &str = "The Tend daemon on this host is unreachable.";
const HOME_TUNNEL_UNAVAILABLE_MESSAGE: &str = "The SSH tunnel to this host is unavailable.";
const HOME_STARTUP_GRACE: Duration = Duration::from_secs(5);
/// After this many consecutive tunnel deaths the home is *reported* as
/// tunnel-unavailable. It is a reporting threshold, not a retry cap: every
/// ensure keeps respawning the tunnel so a home reconnects on its own once
/// the network returns.
const MAX_TUNNEL_FAILURES: u32 = 3;
/// Same reporting-threshold idea for the self-heal daemon start: after this
/// many one-shot start attempts without a join, the home is *reported* as
/// daemon-unreachable (so a broken or unprovisioned daemon surfaces instead of
/// showing "connecting" forever) while ensure keeps retrying underneath.
const MAX_DAEMON_START_FAILURES: u32 = 3;

/// A homeId is `"local"` or `"ssh:<host>"`. The host is a literal SSH alias
/// already constrained by `settings::is_valid_home_host`.
pub(crate) fn parse_home_id(home: &str) -> Option<&str> {
    home.strip_prefix("ssh:")
        .filter(|host| crate::settings::is_valid_home_host(host))
}

pub(crate) fn forwarded_socket_path(homes_directory: &Path, host: &str) -> PathBuf {
    homes_directory.join(format!("{host}.sock"))
}

/// The remote home directory, out of whatever the resolving command printed.
///
/// **Read by sentinel prefix, not by position.** A positional read — "the last
/// non-empty line" — survives noise that arrives before the value and not noise
/// that arrives after it, and noise is unordered: a trailing banner, a `cd`
/// message, a version print at the end of an rc file. This mattered more than
/// it looked: sshd's non-login bash sources `~/.bashrc`, measured on the
/// container by planting an echo above Debian's non-interactive guard, after
/// which `ssh host -- echo "$HOME"` answers the banner *and* the path. That
/// guard is a convention rather than a promise, and nvm's installer writes
/// above it.
///
/// The value then becomes the right-hand side of an `-L` forward, so it is
/// believed only when it cannot corrupt one: a colon would silently re-split
/// the specification into a different *valid* forward, whitespace would split
/// the argument, and a relative answer is the very bug this resolution exists
/// to remove.
pub(crate) const REMOTE_HOME_SENTINEL: &str = "TEND_HOME=";

pub(crate) fn parse_remote_home(stdout: &str) -> Option<String> {
    let candidate = stdout
        .lines()
        .find_map(|line| line.trim().strip_prefix(REMOTE_HOME_SENTINEL))
        .map(str::trim)?;
    let usable = candidate.starts_with('/')
        && candidate.len() <= 4096
        && !candidate.contains(':')
        && !candidate.contains('\0')
        && !candidate.chars().any(char::is_whitespace);
    usable.then(|| candidate.to_owned())
}

/// Argv (after `ssh`) for a plain unix-socket forward. Our ensure loop is the
/// retry mechanism, so this stays plain `ssh`.
///
/// The cheapest proof of that, if it is ever doubted again: put a socket at
/// `/tmp/x.sock` on the far side and forward to the *relative* `tmp/x.sock`.
/// It works — which it can only do if sshd resolved the relative path against
/// `/`. No root, and nothing written to the filesystem root, unlike proving it
/// by symlinking `/.tend`.
///
/// The remote path must be **absolute**. sshd resolves a relative remote socket
/// path against its own working directory, `/`, not against the user's home —
/// so `.tend/tend.sock` forwarded to `/.tend/tend.sock` and every remote home
/// was unreachable while looking merely unlucky.
pub(crate) fn tunnel_arguments(
    local_socket: &Path,
    host: &str,
    remote_home: &str,
) -> Vec<String> {
    vec![
        "-N".into(),
        "-o".into(),
        "BatchMode=yes".into(),
        "-o".into(),
        "ExitOnForwardFailure=yes".into(),
        "-o".into(),
        "ServerAliveInterval=15".into(),
        "-o".into(),
        "ServerAliveCountMax=2".into(),
        "-o".into(),
        "StreamLocalBindUnlink=yes".into(),
        "-L".into(),
        format!(
            "{}:{}/.tend/tend.sock",
            local_socket.to_string_lossy(),
            // `$HOME` of `/` would otherwise produce `//.tend/…`, which is not
            // the same path to every sshd.
            remote_home.trim_end_matches('/'),
        ),
        host.into(),
    ]
}

fn tunnel_command(
    local_socket: &Path,
    host: &str,
    remote_home: &str,
) -> std::process::Command {
    daemon::daemon_command(
        Path::new("ssh"),
        tunnel_arguments(local_socket, host, remote_home),
    )
}

/// Asks the host where its home directory is.
///
/// `echo "$HOME"` rather than `pwd`: `$HOME` comes from the account and cannot
/// be moved by a `cd` in someone's shell rc, and the quotes reach the remote
/// shell intact because nothing local ever interprets this argv. `ConnectTimeout`
/// is explicit here and not in `ssh::remote_arguments` because this call blocks
/// an ensure pass, where provisioning's calls do not.
fn resolve_remote_home_command(host: &str) -> std::process::Command {
    let mut arguments = vec!["-o".to_owned(), "ConnectTimeout=10".to_owned()];
    /* Non-login *and* sentinel, deliberately both. Non-login skips `.profile`;
       it does not skip `.bashrc`, which sshd's bash sources for a remote
       command. The sentinel is what makes the answer findable whatever else
       either of them prints. */
    arguments.extend(crate::ssh::remote_arguments(
        host,
        &["printf", "'TEND_HOME=%s\\n'", "\"$HOME\""],
    ));
    let mut command = daemon::daemon_command(Path::new("ssh"), arguments);
    command.stdout(std::process::Stdio::piped());
    command
}

fn resolve_remote_home(host: &str) -> Option<String> {
    let output = resolve_remote_home_command(host).output().ok()?;
    if !output.status.success() {
        return None;
    }
    parse_remote_home(&String::from_utf8_lossy(&output.stdout))
}

/// Create the homes directory and remove any stale forwarded-socket file left by
/// a previous tunnel so `StreamLocalBindUnlink` never contends with our own.
fn prepare_tunnel_socket(homes_directory: &Path, host: &str) -> std::io::Result<PathBuf> {
    fs::create_dir_all(homes_directory)?;
    let socket = forwarded_socket_path(homes_directory, host);
    match fs::remove_file(&socket) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    Ok(socket)
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum HomeAction {
    Join,
    SpawnTunnel,
    WaitForSpawn,
    DaemonUnreachable,
}

fn home_ensure_action(
    probe: SocketProbe,
    tunnel_alive: bool,
    elapsed_since_spawn: Option<Duration>,
) -> HomeAction {
    /* Skew and all. A home's outdated daemon is not the shell's to retire —
       it is a process on someone else's box, reached through a tunnel, and its
       fix is `home-daemon-outdated`'s: re-run Set up, which pushes the binary
       again. Only the local daemon, whose pid lock this machine can read and
       whose socket this machine owns, is ever replaced. */
    if matches!(probe, SocketProbe::Connected(_)) {
        return HomeAction::Join;
    }
    if !tunnel_alive {
        return HomeAction::SpawnTunnel;
    }
    match elapsed_since_spawn {
        Some(elapsed) if elapsed < HOME_STARTUP_GRACE => HomeAction::WaitForSpawn,
        _ => HomeAction::DaemonUnreachable,
    }
}

/// Whether the tunnel-alive-but-daemon-unreachable arm should issue the one-shot
/// start-daemon ssh command again. Only once per `HOME_STARTUP_GRACE` window, so
/// a provisioned home self-heals after a remote reboot without ever spamming ssh
/// (and never killing anything). `None` means no attempt yet — issue now.
fn should_issue_daemon_start(last_start_elapsed: Option<Duration>) -> bool {
    last_start_elapsed.map_or(true, |elapsed| elapsed >= HOME_STARTUP_GRACE)
}

/// What the daemon-unreachable arm reports: `spawned` while start attempts are
/// still plausibly a slow boot, `daemon-unreachable` once they have repeatedly
/// failed to produce a join — while ensure keeps issuing the one-shot start
/// each grace window either way.
fn started_daemon_view(host: &str, daemon_start_failures: u32) -> HomeView {
    if daemon_start_failures > MAX_DAEMON_START_FAILURES {
        HomeView::unavailable(host, HomeIssue::daemon_unreachable())
    } else {
        HomeView::spawned(host)
    }
}

/// The remote start-daemon command, spawned detached exactly like the tunnel.
/// The argv is shared with the provisioning pipeline so the ensure loop and a
/// manual "Set up" start the daemon identically.
fn start_daemon_command(host: &str) -> std::process::Command {
    daemon::daemon_command(
        Path::new("ssh"),
        crate::provision::start_daemon_arguments(host),
    )
}

/// What a successful tunnel (re)spawn reports: `spawned` while deaths are
/// still plausibly startup noise, `tunnel-unavailable` once the tunnel has
/// died repeatedly — while ensure keeps retrying underneath either way.
fn spawned_tunnel_view(host: &str, tunnel_failures: u32) -> HomeView {
    if tunnel_failures >= MAX_TUNNEL_FAILURES {
        HomeView::unavailable(host, HomeIssue::tunnel_unavailable())
    } else {
        HomeView::spawned(host)
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum HomeStatus {
    Joined,
    Spawned,
    Unavailable,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeIssue {
    pub code: &'static str,
    pub message: &'static str,
}

impl HomeIssue {
    fn daemon_unreachable() -> Self {
        Self {
            code: "home-daemon-unreachable",
            message: HOME_DAEMON_UNREACHABLE_MESSAGE,
        }
    }

    fn tunnel_unavailable() -> Self {
        Self {
            code: "home-tunnel-unavailable",
            message: HOME_TUNNEL_UNAVAILABLE_MESSAGE,
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeView {
    pub host: String,
    pub status: HomeStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issue: Option<HomeIssue>,
}

impl HomeView {
    fn joined(host: &str) -> Self {
        Self {
            host: host.to_owned(),
            status: HomeStatus::Joined,
            issue: None,
        }
    }

    fn spawned(host: &str) -> Self {
        Self {
            host: host.to_owned(),
            status: HomeStatus::Spawned,
            issue: None,
        }
    }

    fn unavailable(host: &str, issue: HomeIssue) -> Self {
        Self {
            host: host.to_owned(),
            status: HomeStatus::Unavailable,
            issue: Some(issue),
        }
    }
}

#[derive(Default)]
struct HomeRuntime {
    tunnel: Option<Child>,
    /// Where this host's home directory is, asked once per app run.
    ///
    /// It is a property of the account rather than of the connection, so a
    /// tunnel dying is no reason to ask again — and re-asking on every death
    /// would spend an ssh round trip precisely when the network is the thing
    /// that is unreliable. `retain` drops it with the rest of the runtime when
    /// a home leaves settings, and a `$HOME` that genuinely moves mid-run is
    /// resolved by restarting Tend.
    remote_home: Option<String>,
    last_spawn_attempt: Option<Instant>,
    last_daemon_start_attempt: Option<Instant>,
    tunnel_failures: u32,
    daemon_start_failures: u32,
}

#[derive(Default)]
pub struct HomeManager {
    runtimes: Mutex<HashMap<String, HomeRuntime>>,
}

impl HomeManager {
    /// Ensure one remote home's tunnel + daemon reachability, mirroring the
    /// local daemon ensure loop: probe → spawn tunnel → grace → classify.
    pub fn ensure(&self, homes_directory: &Path, host: &str) -> HomeView {
        let Ok(mut runtimes) = self.runtimes.lock() else {
            return HomeView::unavailable(host, HomeIssue::daemon_unreachable());
        };
        let runtime = runtimes.entry(host.to_owned()).or_default();

        if let Some(tunnel) = runtime.tunnel.as_mut() {
            let exited = match tunnel.try_wait() {
                Ok(status) => status.is_some(),
                Err(_) => true,
            };
            if exited {
                runtime.tunnel = None;
                runtime.tunnel_failures += 1;
            }
        }
        let tunnel_alive = runtime.tunnel.is_some();

        let socket = forwarded_socket_path(homes_directory, host);
        let probe = daemon::probe_tend_health(&socket);
        let elapsed = runtime.last_spawn_attempt.as_ref().map(Instant::elapsed);

        match home_ensure_action(probe, tunnel_alive, elapsed) {
            HomeAction::Join => {
                runtime.last_spawn_attempt = None;
                runtime.last_daemon_start_attempt = None;
                runtime.tunnel_failures = 0;
                runtime.daemon_start_failures = 0;
                HomeView::joined(host)
            }
            HomeAction::WaitForSpawn => HomeView::spawned(host),
            HomeAction::SpawnTunnel => {
                let Ok(local_socket) = prepare_tunnel_socket(homes_directory, host) else {
                    return HomeView::unavailable(host, HomeIssue::tunnel_unavailable());
                };
                /* The forward needs an absolute remote path, so the host has to
                   be asked before the tunnel can be built. Asked here rather
                   than on every ensure because this is the only branch that
                   needs it, and it is the branch already about to open an ssh
                   connection anyway. */
                if runtime.remote_home.is_none() {
                    runtime.remote_home = resolve_remote_home(host);
                }
                let Some(remote_home) = runtime.remote_home.clone() else {
                    // Could not reach the host to ask. That is the same failure
                    // the tunnel itself would report, named the same way.
                    return HomeView::unavailable(host, HomeIssue::tunnel_unavailable());
                };
                match tunnel_command(&local_socket, host, &remote_home).spawn() {
                    Ok(child) => {
                        runtime.tunnel = Some(child);
                        runtime.last_spawn_attempt = Some(Instant::now());
                        spawned_tunnel_view(host, runtime.tunnel_failures)
                    }
                    Err(_) => HomeView::unavailable(host, HomeIssue::tunnel_unavailable()),
                }
            }
            HomeAction::DaemonUnreachable => {
                // Tunnel is alive but the daemon is down. Issue the one-shot
                // start-daemon ssh command (at most once per grace window) so a
                // provisioned home comes back on its own, and report Spawned
                // while it starts. The command guards on the remote socket lock
                // and never kills anything.
                let elapsed = runtime
                    .last_daemon_start_attempt
                    .as_ref()
                    .map(Instant::elapsed);
                if should_issue_daemon_start(elapsed) {
                    let _ = start_daemon_command(host).spawn();
                    runtime.last_daemon_start_attempt = Some(Instant::now());
                    runtime.daemon_start_failures =
                        runtime.daemon_start_failures.saturating_add(1);
                }
                started_daemon_view(host, runtime.daemon_start_failures)
            }
        }
    }

    /// Kill and forget tunnels for hosts that are no longer configured, so a
    /// removed home does not leave an ssh process running until app exit.
    pub fn retain(&self, hosts: &[String]) {
        if let Ok(mut runtimes) = self.runtimes.lock() {
            runtimes.retain(|host, runtime| {
                if hosts.iter().any(|entry| entry == host) {
                    return true;
                }
                if let Some(mut tunnel) = runtime.tunnel.take() {
                    let _ = tunnel.kill();
                    let _ = tunnel.wait();
                }
                false
            });
        }
    }

    pub fn shutdown(&self) {
        self.retain(&[]);
    }
}

#[cfg(test)]
mod tests {
    use std::{path::Path, time::Duration};

    use super::{
        HOME_STARTUP_GRACE, HomeAction, HomeIssue, HomeManager, HomeRuntime, HomeView, MAX_TUNNEL_FAILURES,
        forwarded_socket_path, home_ensure_action, parse_home_id, parse_remote_home,
        prepare_tunnel_socket, resolve_remote_home_command,
        should_issue_daemon_start, spawned_tunnel_view, started_daemon_view, tunnel_arguments,
    };
    use crate::daemon::{BuildVerdict, SocketProbe};

    #[test]
    fn only_ssh_prefixed_valid_hosts_parse_as_home_ids() {
        assert_eq!(parse_home_id("ssh:devbox"), Some("devbox"));
        assert_eq!(parse_home_id("ssh:ci.box_1"), Some("ci.box_1"));
        for invalid in ["local", "devbox", "ssh:", "ssh:user@devbox", "ssh:dev box"] {
            assert_eq!(parse_home_id(invalid), None, "accepted {invalid}");
        }
    }

    #[test]
    fn the_forwarded_socket_lives_under_the_homes_directory() {
        assert_eq!(
            forwarded_socket_path(Path::new("/data/homes"), "devbox"),
            Path::new("/data/homes/devbox.sock"),
        );
    }

    /// The old name of this test was `…_without_guessing_an_absolute_remote_home`
    /// and it pinned `-L <local>:.tend/tend.sock`, on the phase-1 brief's word
    /// that "the relative remote path resolves against the remote home
    /// directory". It does not. **sshd resolves a relative remote socket path
    /// against its own working directory, `/`** — so every home has been
    /// forwarding to `/.tend/tend.sock`, which exists nowhere.
    ///
    /// Measured against a real sshd, one variable at a time: the relative form
    /// gets the connection closed with no reply, the absolute form answers
    /// `status: ready`, and the relative form starts working the instant a
    /// symlink exists at `/.tend` — the path, not the syntax.
    ///
    /// Nothing caught it because the *local* bind succeeds either way, so
    /// `ExitOnForwardFailure` never trips: the tunnel process stays alive and
    /// healthy-looking while the probe is refused, and the ensure loop settles
    /// on `home-daemon-unreachable` for a daemon that is answering perfectly
    /// well on the far side. A live box reported as a corpse.
    #[test]
    fn the_tunnel_forwards_to_an_absolute_remote_socket_path() {
        assert_eq!(
            tunnel_arguments(
                Path::new("/data/homes/devbox.sock"),
                "devbox",
                "/home/brian",
            ),
            vec![
                "-N",
                "-o",
                "BatchMode=yes",
                "-o",
                "ExitOnForwardFailure=yes",
                "-o",
                "ServerAliveInterval=15",
                "-o",
                "ServerAliveCountMax=2",
                "-o",
                "StreamLocalBindUnlink=yes",
                "-L",
                "/data/homes/devbox.sock:/home/brian/.tend/tend.sock",
                "devbox",
            ],
        );
    }

    /// The question asked of the host, pinned as argv because that is the only
    /// part of the resolution that can be tested without an sshd. `$HOME` is
    /// quoted so the *remote* shell expands it — nothing local interprets this
    /// argv, so the quotes travel — and `ConnectTimeout` is present because
    /// this call blocks an ensure pass.
    #[test]
    fn the_host_is_asked_where_its_home_is_with_a_bounded_connect() {
        let command = resolve_remote_home_command("devbox");
        let arguments: Vec<_> = command
            .get_args()
            .map(|argument| argument.to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            arguments,
            vec![
                "-o",
                "ConnectTimeout=10",
                "-o",
                "BatchMode=yes",
                "devbox",
                "--",
                "printf",
                "'TEND_HOME=%s\\n'",
                "\"$HOME\"",
            ],
        );
    }

    /// Noise *after* the value is what kills a positional read, and it is not
    /// hypothetical: sshd's non-login bash sources `~/.bashrc`, measured on the
    /// container by putting an echo above Debian's non-interactive guard —
    /// `ssh host -- echo "$HOME"` then answers
    /// `[bashrc] sourced above the guard\n/home/brian_theoai_ai`. The guard is
    /// the only reason the plain form ever looked clean, and nvm's installer
    /// writes above it. A trailing banner is the same hazard with the order
    /// reversed, and a prefix does not care where the line lands.
    #[test]
    fn the_home_is_found_by_its_sentinel_wherever_the_noise_falls() {
        for noisy in [
            "TEND_HOME=/home/brian\n",
            "[bashrc] loaded\nTEND_HOME=/home/brian\n",
            "TEND_HOME=/home/brian\n[profile] goodbye\n",
            "[nvm] loaded\nTEND_HOME=/home/brian\nyou have mail\n",
        ] {
            assert_eq!(
                parse_remote_home(noisy),
                Some("/home/brian".into()),
                "missed the sentinel in {noisy:?}",
            );
        }
    }

    /// A home directory with a trailing slash must not produce a doubled one:
    /// `//.tend/tend.sock` is a different path to sshd on some systems, and
    /// `$HOME=/` is exactly the shape that would produce it.
    #[test]
    fn a_trailing_slash_on_the_remote_home_does_not_double() {
        let arguments = tunnel_arguments(Path::new("/l.sock"), "devbox", "/");
        assert!(
            arguments.contains(&"/l.sock:/.tend/tend.sock".to_owned()),
            "{arguments:?}"
        );
    }

    /// What may be believed as a remote home directory. The value becomes the
    /// right-hand side of an `-L` forward, so a colon would silently re-split
    /// the specification into a different forward, and a newline would end the
    /// argument. A relative answer is the bug this whole change is about, so it
    /// is refused rather than joined onto.
    #[test]
    fn only_a_usable_absolute_home_directory_is_believed() {
        assert_eq!(
            parse_remote_home("TEND_HOME=  /home/brian  \n"),
            Some("/home/brian".into()),
        );
        // Noise on *both* sides of the answer, which is the half a positional
        // read can never survive. These are measured bytes, not an invented
        // shape: with a `trap "echo …" EXIT` in `.bashrc` — what direnv, conda
        // and ssh-agent cleanups all install, and which bash runs even for a
        // non-login remote command — this host answered exactly this. Taking
        // the last non-empty line yields `[direnv] unloading`, which is not
        // absolute, so the home would be refused a tunnel outright and in
        // silence, with a healthy daemon behind it.
        assert_eq!(
            parse_remote_home(
                "[bashrc] sourced above the guard\nTEND_HOME=/home/brian\n[direnv] unloading\n"
            ),
            Some("/home/brian".into()),
        );
        for refused in [
            // No sentinel at all: a host that answered something else entirely,
            // which is not a home directory just because it is the only line.
            "",
            "   ",
            "/home/brian\n",
            "[bashrc] loaded\n",
            // Sentinel present, value unusable.
            "TEND_HOME=",
            "TEND_HOME=.tend",
            "TEND_HOME=home/brian",
            // A colon would re-split the -L specification into a different,
            // *valid* forward — the same silent shape as the bug this resolution
            // exists to remove.
            "TEND_HOME=/home/bri:an",
            // Internal whitespace splits the -L argument in two.
            "TEND_HOME=/home/bri an",
            "TEND_HOME=/home/bri\tan",
            "TEND_HOME=/home/brian\u{0}x",
            "TEND_HOME=$HOME",
        ] {
            assert_eq!(parse_remote_home(refused), None, "accepted {refused:?}");
        }
    }

    #[test]
    fn preparing_the_tunnel_socket_removes_a_stale_socket_file() {
        let directory = std::env::temp_dir().join(format!(
            "tend-native-home-stale-{}",
            std::process::id(),
        ));
        let _ = std::fs::remove_dir_all(&directory);
        let socket = forwarded_socket_path(&directory, "devbox");
        std::fs::create_dir_all(&directory).expect("create homes fixture");
        std::fs::write(&socket, b"stale").expect("write stale socket file");

        let prepared = prepare_tunnel_socket(&directory, "devbox").expect("prepare tunnel socket");

        assert_eq!(prepared, socket);
        assert!(!socket.exists());
        assert!(directory.is_dir());

        std::fs::remove_dir_all(directory).expect("remove homes fixture");
    }

    #[test]
    fn a_connectable_home_joins_regardless_of_tunnel_bookkeeping() {
        assert_eq!(
            home_ensure_action(SocketProbe::Connected(BuildVerdict::Match), false, None),
            HomeAction::Join,
        );
    }

    /// A home running another build is joined, not retired. The local shell can
    /// read a pid lock and signal a process on *this* machine; a home's daemon
    /// is behind a tunnel on someone else's, and its fix is the one the renderer
    /// already offers for `home-daemon-outdated` — Set up again, which pushes
    /// the binary. Replacing the local daemon must not quietly grow into
    /// reaching across a tunnel.
    #[test]
    fn a_home_running_another_build_is_still_joined() {
        assert_eq!(
            home_ensure_action(SocketProbe::Connected(BuildVerdict::Mismatch), false, None),
            HomeAction::Join,
        );
    }

    #[test]
    fn a_missing_tunnel_is_always_respawned() {
        assert_eq!(
            home_ensure_action(SocketProbe::Refused, false, None),
            HomeAction::SpawnTunnel,
        );
    }

    #[test]
    fn a_repeatedly_dying_tunnel_is_reported_unavailable_while_still_retrying() {
        assert_eq!(spawned_tunnel_view("devbox", 0), HomeView::spawned("devbox"));
        assert_eq!(spawned_tunnel_view("devbox", 2), HomeView::spawned("devbox"));
        assert_eq!(
            spawned_tunnel_view("devbox", 3),
            HomeView::unavailable("devbox", HomeIssue::tunnel_unavailable()),
        );
    }

    #[test]
    fn a_live_tunnel_waits_through_grace_then_reports_the_daemon_unreachable() {
        assert_eq!(
            home_ensure_action(SocketProbe::Refused, true, Some(Duration::from_millis(20))),
            HomeAction::WaitForSpawn,
        );
        assert_eq!(
            home_ensure_action(SocketProbe::Refused, true, Some(Duration::from_secs(9))),
            HomeAction::DaemonUnreachable,
        );
        assert_eq!(
            home_ensure_action(SocketProbe::Ambiguous, true, None),
            HomeAction::DaemonUnreachable,
        );
    }

    #[test]
    fn the_start_daemon_command_is_issued_at_most_once_per_grace_window() {
        // No attempt yet, or a stale one past the grace window, issues the
        // one-shot start; a recent attempt waits it out.
        assert!(should_issue_daemon_start(None));
        assert!(!should_issue_daemon_start(Some(Duration::from_millis(20))));
        assert!(!should_issue_daemon_start(Some(Duration::from_secs(4))));
        assert!(should_issue_daemon_start(Some(Duration::from_secs(5))));
        assert!(should_issue_daemon_start(Some(Duration::from_secs(9))));
    }

    #[test]
    fn a_repeatedly_failed_daemon_start_is_reported_unreachable_while_still_retrying() {
        // Up to the threshold a slow boot just looks like "spawned"; past it the
        // home surfaces daemon-unreachable so a broken or unprovisioned daemon
        // never shows "connecting" forever. Ensure keeps issuing the one-shot
        // start each grace window regardless of what is reported.
        assert_eq!(started_daemon_view("devbox", 1), HomeView::spawned("devbox"));
        assert_eq!(started_daemon_view("devbox", 3), HomeView::spawned("devbox"));
        assert_eq!(
            started_daemon_view("devbox", 4),
            HomeView::unavailable("devbox", HomeIssue::daemon_unreachable()),
        );
    }

    #[test]
    fn the_ensure_loop_starts_the_daemon_with_the_provision_pipeline_argv() {
        // The ensure loop and provisioning must start the daemon identically.
        assert_eq!(
            super::start_daemon_command("devbox")
                .get_args()
                .collect::<Vec<_>>(),
            crate::provision::start_daemon_arguments("devbox")
                .iter()
                .map(std::ffi::OsString::from)
                .collect::<Vec<_>>(),
        );
    }

    #[test]
    fn retaining_homes_forgets_runtimes_for_removed_hosts() {
        let manager = HomeManager::default();
        manager
            .runtimes
            .lock()
            .expect("runtimes lock")
            .extend([
                ("devbox".to_owned(), HomeRuntime::default()),
                ("ci-box".to_owned(), HomeRuntime::default()),
            ]);

        manager.retain(&["devbox".to_owned()]);

        let runtimes = manager.runtimes.lock().expect("runtimes lock");
        assert!(runtimes.contains_key("devbox"));
        assert!(!runtimes.contains_key("ci-box"));
    }

    #[test]
    fn a_home_view_serializes_status_and_optional_issue() {
        assert_eq!(
            serde_json::to_value(HomeView::joined("devbox")).expect("serialize joined"),
            serde_json::json!({ "host": "devbox", "status": "joined" }),
        );
        assert_eq!(
            serde_json::to_value(HomeView::unavailable(
                "devbox",
                HomeIssue::daemon_unreachable(),
            ))
            .expect("serialize unavailable"),
            serde_json::json!({
                "host": "devbox",
                "status": "unavailable",
                "issue": {
                    "code": "home-daemon-unreachable",
                    "message": "The Tend daemon on this host is unreachable.",
                },
            }),
        );
    }

    #[test]
    fn a_dead_tunnel_is_still_respawned_at_the_unavailable_reporting_threshold() {
        // Regression (tunnel-latch): once the tunnel has died enough times to be
        // *reported* unavailable, ensure must keep respawning it — the reporting
        // threshold is not a retry cap, so a home reconnects on its own once the
        // network returns. The action decision is independent of the failure
        // count: a dead tunnel always yields SpawnTunnel, while the post-spawn
        // view reports unavailable past the threshold.
        assert_eq!(
            home_ensure_action(SocketProbe::Refused, false, None),
            HomeAction::SpawnTunnel,
        );
        assert_eq!(
            spawned_tunnel_view("devbox", MAX_TUNNEL_FAILURES),
            HomeView::unavailable("devbox", HomeIssue::tunnel_unavailable()),
        );
        assert_eq!(
            spawned_tunnel_view("devbox", MAX_TUNNEL_FAILURES + 5),
            HomeView::unavailable("devbox", HomeIssue::tunnel_unavailable()),
        );
    }

    #[test]
    fn interleaved_ensures_issue_the_daemon_start_at_most_once_per_grace_window() {
        // Driving `HomeManager::ensure` directly is not feasible in a unit test:
        // it spawns a real `ssh` tunnel and the one-shot start-daemon `ssh`
        // command. Concurrency safety instead rests on two facts proven here plus
        // the runtime `Mutex`: every `ensure` serializes on that lock and stamps
        // `last_daemon_start_attempt` *before* releasing it, and the gate below
        // only re-issues once the stamp is a full grace window old. So N ensures
        // racing inside one window see the first stamp and all decline.
        let grace = HOME_STARTUP_GRACE;
        // First ensure in the window: no prior attempt, issues once.
        assert!(should_issue_daemon_start(None));
        // Every subsequent ensure inside the same window sees the fresh stamp.
        for elapsed in [Duration::ZERO, grace / 4, grace / 2, grace - Duration::from_millis(1)] {
            assert!(
                !should_issue_daemon_start(Some(elapsed)),
                "re-issued inside the grace window at {elapsed:?}",
            );
        }
        // Only once the window has fully elapsed does the next ensure re-issue.
        assert!(should_issue_daemon_start(Some(grace)));
    }
}
