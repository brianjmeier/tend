//! The shell's word to the daemon that the world moved: a wake from sleep
//! and a network-path change, each a `connections.rearm` so every redial
//! the daemon keeps starts over from its first rung instead of sitting out
//! a thirty-second cap it armed before the lid closed.
//!
//! Neither signal needs a platform API. Sleep is read off the clock — a
//! tick that took far longer than it was asked to is a machine that was
//! not running — and the network path off the address the kernel would
//! route a packet from: a UDP socket "connected" to a public address (no
//! packet is sent) answers with the local address of the interface that
//! would carry it, and that address changes on a Wi-Fi→LTE roam, a VPN
//! coming up, or a cable pulled. Both run on every desktop platform the
//! shell builds for; the native notifications (`NSWorkspace`'s wake,
//! `nw_path_monitor`) are a later refinement, not a prerequisite. The
//! detectors are pure and tested; the thread that drives them is thin.
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::path::Path;
use std::time::{Duration, Instant};

use crate::desktop::uds::{round_trip, DaemonMethod, DaemonRequest};

/// How often the watch looks.
pub const TICK: Duration = Duration::from_secs(5);
/// A tick late by this much is a machine that slept, not a busy one.
pub const SLEEP_GAP: Duration = Duration::from_secs(30);

/// Why the daemon is told to start over — the vocabulary of
/// `connections.rearm` (`REARM_REASONS` in `connection-state.ts`).
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RearmReason {
    Wake,
    NetworkPath,
}

impl RearmReason {
    pub fn as_str(self) -> &'static str {
        match self {
            RearmReason::Wake => "wake",
            RearmReason::NetworkPath => "network-path",
        }
    }
}

/// Reads sleep off the clock: each observation is compared with the last,
/// and a gap beyond the tick plus `SLEEP_GAP` is a wake.
#[derive(Debug)]
pub struct WakeDetector {
    last: Instant,
    tick: Duration,
    gap: Duration,
}

impl WakeDetector {
    pub fn new(now: Instant, tick: Duration, gap: Duration) -> Self {
        Self { last: now, tick, gap }
    }

    /// The time the machine was away, when this tick says it slept.
    pub fn observe(&mut self, now: Instant) -> Option<Duration> {
        let elapsed = now.saturating_duration_since(self.last);
        self.last = now;
        (elapsed > self.tick + self.gap).then_some(elapsed)
    }
}

/// Reads a network-path change off the address the kernel routes from.
#[derive(Debug, Default)]
pub struct NetworkPathDetector {
    last: Option<Option<IpAddr>>,
}

impl NetworkPathDetector {
    /// Whether the route changed since the last observation. The first
    /// observation is a baseline; losing every route is not a change (there
    /// is nothing to redial on), the route coming back or moving is.
    pub fn observe(&mut self, current: Option<IpAddr>) -> bool {
        let changed = match (self.last, current) {
            (None, _) => false,
            (Some(previous), Some(now)) => previous != Some(now),
            (Some(_), None) => false,
        };
        self.last = Some(current);
        changed
    }
}

/// The local address of the interface that would carry a packet to the
/// public internet; `None` with no route at all. Nothing is sent.
pub fn route_address() -> Option<IpAddr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect(SocketAddr::from(([1, 1, 1, 1], 53))).ok()?;
    socket.local_addr().ok().map(|address| address.ip())
}

/// `connections.rearm` on the daemon's socket, blocking; a refusal is
/// reported and otherwise let go — the daemon may be restarting, and the
/// next reason will find it.
pub fn rearm_daemon(socket_path: &Path, reason: RearmReason) {
    let request = DaemonRequest {
        method: DaemonMethod::Post,
        path: "/v1/rpc/connections.rearm".to_string(),
        body: Some(format!("{{\"reason\":\"{}\"}}", reason.as_str()).into_bytes()),
        diagnostics: Default::default(),
    };
    match round_trip(socket_path, &request) {
        Ok(response) if response.status == 200 => {}
        Ok(response) => eprintln!("[tend shell] connections.rearm ({}) was answered {}", reason.as_str(), response.status),
        Err(issue) => eprintln!("[tend shell] connections.rearm ({}) did not reach the daemon: {}", reason.as_str(), issue.message),
    }
}

/// One thread for the life of the shell: every `TICK` it reads both
/// detectors and tells the daemon what it saw.
pub fn spawn_rearm_watch(socket_path: std::path::PathBuf) {
    std::thread::Builder::new()
        .name("tend-rearm-watch".into())
        .spawn(move || {
            let mut wake = WakeDetector::new(Instant::now(), TICK, SLEEP_GAP);
            let mut path = NetworkPathDetector::default();
            path.observe(route_address());
            loop {
                std::thread::sleep(TICK);
                let now = Instant::now();
                if let Some(away) = wake.observe(now) {
                    eprintln!("[tend shell] the machine was away for {} s; re-arming every connection", away.as_secs());
                    rearm_daemon(&socket_path, RearmReason::Wake);
                    /* A wake moves the route too; the baseline is what it is now. */
                    path.observe(route_address());
                    continue;
                }
                if path.observe(route_address()) {
                    eprintln!("[tend shell] the network path changed; re-arming every connection");
                    rearm_daemon(&socket_path, RearmReason::NetworkPath);
                }
            }
        })
        .map(|_| ())
        .unwrap_or_else(|error| eprintln!("[tend shell] the re-arm watch could not start: {error}"));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tick_that_took_far_too_long_is_a_wake_and_an_ordinary_one_is_not() {
        let start = Instant::now();
        let mut wake = WakeDetector::new(start, Duration::from_secs(5), Duration::from_secs(30));
        assert_eq!(wake.observe(start + Duration::from_secs(5)), None);
        assert_eq!(wake.observe(start + Duration::from_secs(12)), None, "a busy tick is not a nap");
        let slept = wake.observe(start + Duration::from_secs(12 + 3_600));
        assert_eq!(slept, Some(Duration::from_secs(3_600)));
        assert_eq!(wake.observe(start + Duration::from_secs(12 + 3_600 + 5)), None, "the wake is reported once");
    }

    #[test]
    fn the_route_moving_is_a_change_and_the_first_reading_or_a_lost_route_is_not() {
        let mut path = NetworkPathDetector::default();
        let wifi = Some("192.168.0.2".parse().unwrap());
        let lte = Some("10.20.30.40".parse().unwrap());
        assert!(!path.observe(wifi), "the first reading is the baseline");
        assert!(!path.observe(wifi));
        assert!(path.observe(lte), "a roam moves the route");
        assert!(!path.observe(None), "no route at all is nothing to redial on");
        assert!(path.observe(lte), "the route coming back is a change");
        assert!(!path.observe(lte));
    }

    #[test]
    fn the_reasons_are_the_daemons_vocabulary() {
        assert_eq!(RearmReason::Wake.as_str(), "wake");
        assert_eq!(RearmReason::NetworkPath.as_str(), "network-path");
        let request = format!("{{\"reason\":\"{}\"}}", RearmReason::Wake.as_str());
        let parsed: serde_json::Value = serde_json::from_str(&request).unwrap();
        assert_eq!(parsed["reason"], "wake");
    }
}
