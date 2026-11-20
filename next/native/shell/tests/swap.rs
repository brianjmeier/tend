#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use std::{
    path::{Path, PathBuf},
    process::{Child, Command, ExitStatus, Stdio},
    sync::Arc,
    time::{Duration, Instant},
};

use tend_gardens::{
    door::Door,
    update_hold::{HOLD_KEEPALIVE, hold_when_idle},
    update_stager::running_build_id,
    updater::{Hold, HoldFailure},
};

const BUILD: &str = "0.1.0+aaaaaaaaaaaa";
const BOUND: Duration = Duration::from_secs(30);
const LOOK_EVERY: Duration = Duration::from_millis(50);

struct Daemon {
    child: Child,
    scratch: tempfile::TempDir,
    door: Door,
}

impl Daemon {
    fn stopped_now(&mut self) -> Option<ExitStatus> {
        self.child.try_wait().ok().flatten()
    }

    fn stopped(&mut self) -> Option<ExitStatus> {
        within(|| self.stopped_now())
    }
}

impl Drop for Daemon {
    fn drop(&mut self) {
        if self.stopped_now().is_none() {
            self.child.kill().expect("the daemon is stopped");
            self.child.wait().expect("the daemon is reaped");
        }
    }
}

fn within<T>(mut found: impl FnMut() -> Option<T>) -> Option<T> {
    let until = Instant::now() + BOUND;
    loop {
        if let Some(value) = found() {
            return Some(value);
        }
        if Instant::now() >= until {
            return None;
        }
        std::thread::sleep(LOOK_EVERY);
    }
}

fn repository() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn daemon_from_source() -> Daemon {
    let scratch = tempfile::Builder::new().prefix("tend-swap-").tempdir_in("/tmp").expect("a scratch folder is made");
    let under = scratch.path().join("under");
    let repository = repository();
    let child = Command::new("bun")
        .arg(repository.join("next/apps/daemon/src/tend-daemon.ts"))
        .arg("--under")
        .arg(&under)
        .arg("--code")
        .arg(repository.join("next"))
        .args(["--build", BUILD])
        .current_dir(&repository)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("bun starts the daemon from source");
    let door = Door { socket: under.join("daemon.sock"), credential: under.join("credentials/app") };
    let mut daemon = Daemon { child, scratch, door };
    let credential = daemon.door.credential.clone();
    let ready = within(|| credential.is_file().then_some(()));
    assert!(ready.is_some(), "the daemon wrote no app credential; it ended as {:?}", daemon.stopped_now());
    daemon
}

#[tokio::test]
async fn the_window_reads_a_real_daemons_build_takes_its_hold_and_the_daemon_stops_once_the_window_commits_and_lets_go() {
    let mut daemon = daemon_from_source();
    assert_eq!(running_build_id(&daemon.door.socket, BOUND).ok().as_deref(), Some(BUILD));
    let permit = hold_when_idle(daemon.door.clone(), Hold::WhenIdle, HOLD_KEEPALIVE, Arc::new(|_| {}))
        .await
        .map_err(|failure| format!("{failure:?}"))
        .expect("an idle daemon gives the window its hold");
    assert_eq!(daemon.stopped_now(), None);
    assert_eq!(permit.commit().await, Ok(()));
    drop(permit);
    assert_eq!(daemon.stopped().map(|status| status.success()), Some(true));
}

#[tokio::test]
async fn a_real_daemon_refuses_the_hold_to_a_credential_that_is_not_the_apps_in_its_own_words() {
    let daemon = daemon_from_source();
    let stranger = daemon.scratch.path().join("stranger");
    std::fs::write(&stranger, "0".repeat(64)).expect("a credential the daemon did not draw is written");
    let door = Door { socket: daemon.door.socket.clone(), credential: stranger };
    let refused = hold_when_idle(door, Hold::WhenIdle, HOLD_KEEPALIVE, Arc::new(|_| {})).await.err();
    assert_eq!(refused, Some(HoldFailure::Refused("The update hold is the app's, with its own credential.".into())));
}
