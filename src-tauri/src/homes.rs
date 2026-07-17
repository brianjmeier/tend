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

/// Argv (after `ssh`) for a plain unix-socket forward. Our ensure loop is the
/// retry mechanism, so this stays plain `ssh`. The relative remote path
/// `.tend/tend.sock` resolves against the remote home directory.
pub(crate) fn tunnel_arguments(local_socket: &Path, host: &str) -> Vec<String> {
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
        format!("{}:.tend/tend.sock", local_socket.to_string_lossy()),
        host.into(),
    ]
}

fn tunnel_command(local_socket: &Path, host: &str) -> std::process::Command {
    daemon::daemon_command(Path::new("ssh"), tunnel_arguments(local_socket, host))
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
    if probe == SocketProbe::Connected {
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
                match tunnel_command(&local_socket, host).spawn() {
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
        forwarded_socket_path, home_ensure_action, parse_home_id, prepare_tunnel_socket,
        should_issue_daemon_start, spawned_tunnel_view, started_daemon_view, tunnel_arguments,
    };
    use crate::daemon::SocketProbe;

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

    #[test]
    fn the_tunnel_forwards_a_unix_socket_without_guessing_an_absolute_remote_home() {
        assert_eq!(
            tunnel_arguments(Path::new("/data/homes/devbox.sock"), "devbox"),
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
                "/data/homes/devbox.sock:.tend/tend.sock",
                "devbox",
            ],
        );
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
            home_ensure_action(SocketProbe::Connected, false, None),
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
