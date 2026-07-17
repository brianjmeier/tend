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
    tunnel_failures: u32,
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
                runtime.tunnel_failures = 0;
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
                HomeView::unavailable(host, HomeIssue::daemon_unreachable())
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
        HomeAction, HomeIssue, HomeManager, HomeRuntime, HomeStatus, HomeView,
        forwarded_socket_path, home_ensure_action, parse_home_id, prepare_tunnel_socket,
        spawned_tunnel_view, tunnel_arguments,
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
        assert_eq!(HomeStatus::Spawned, HomeStatus::Spawned);
    }
}
