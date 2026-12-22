#![cfg(target_os = "macos")]
#![allow(clippy::unwrap_used, clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant};

use tend_window::daemon_start::Stopped;
use tend_window::daemon_start::launchd::{Domain, start};
use tend_window::place::Place;
use tend_window::update_stager::{Run, run_bounded};

struct Agent {
    label: String,
    uid: u32,
    home: tempfile::TempDir,
}

impl Agent {
    fn service(&self) -> String {
        format!("gui/{}/{}", self.uid, self.label)
    }

    fn launchctl(&self, verb: &str) -> bool {
        Command::new("/bin/launchctl").args([verb, &self.service()]).output().unwrap().status.success()
    }

    fn open(&self, application: &Path) -> Result<(), Stopped> {
        let place = Place { data: "d".into(), socket: "s".into(), credential: "c".into(), worktrees: "w".into(), log: "l/daemon.log".into() };
        let run: Run = Arc::new(run_bounded);
        start(&run, &Domain { label: &self.label, uid: self.uid }, application, false, &|| None, &place, self.home.path())
    }

    fn socket(&self) -> PathBuf {
        self.home.path().join("d/s")
    }

    fn answers(&self) -> bool {
        let until = Instant::now() + Duration::from_secs(8);
        while Instant::now() < until {
            if UnixStream::connect(self.socket()).is_ok() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        false
    }

    fn stop(&self) {
        assert!(self.launchctl("bootout"));
        let until = Instant::now() + Duration::from_secs(8);
        while self.launchctl("print") && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(50));
        }
        std::fs::remove_file(self.socket()).unwrap();
    }
}

impl Drop for Agent {
    fn drop(&mut self) {
        self.launchctl("bootout");
    }
}

#[test]
fn launchd_runs_the_daemon_on_a_first_open_again_after_a_stop_and_from_where_the_app_was_moved_to() {
    let home = tempfile::tempdir().unwrap();
    let uid = std::os::unix::fs::MetadataExt::uid(&std::fs::metadata(home.path()).unwrap());
    let agent = Agent { label: format!("dev.tend.test.first-open-{}", std::process::id()), uid, home };
    let [downloads, applications] = ["Downloads", "Applications"].map(|folder| agent.home.path().join(folder));
    let programs = downloads.join("Tend.app/Contents/MacOS");
    for folder in [&programs, &applications, &agent.home.path().join("d")] {
        std::fs::create_dir_all(folder).unwrap();
    }
    let daemon = programs.join("tend-daemon");
    std::fs::write(&daemon, "#!/bin/sh\nexec /usr/bin/nc -lkU \"$2/s\"\n").unwrap();
    std::fs::set_permissions(&daemon, std::fs::Permissions::from_mode(0o755)).unwrap();

    agent.open(&downloads.join("Tend.app")).unwrap();
    assert!(agent.answers(), "the first open");
    let plist = agent.home.path().join(format!("Library/LaunchAgents/{}.plist", agent.label));
    let first = std::fs::read_to_string(&plist).unwrap();

    let plutil = |arguments: &[&str]| assert!(Command::new("/usr/bin/plutil").args(arguments).arg(&plist).status().unwrap().success());
    plutil(&["-remove", "AssociatedBundleIdentifiers"]);
    agent.open(&downloads.join("Tend.app")).unwrap();
    plutil(&["-extract", "AssociatedBundleIdentifiers", "raw", "-expect", "string", "-o", "-"]);
    std::fs::write(&plist, &first).unwrap();

    agent.stop();
    agent.open(&downloads.join("Tend.app")).unwrap();
    assert!(agent.answers(), "an open after a stop");
    assert_eq!(std::fs::read_to_string(&plist).unwrap(), first);

    agent.stop();
    std::fs::rename(downloads.join("Tend.app"), applications.join("Tend.app")).unwrap();
    agent.open(&applications.join("Tend.app")).unwrap();
    assert!(agent.answers(), "an open from where the app was moved to");
    assert!(std::fs::read_to_string(&plist).unwrap().contains("/Applications/Tend.app/"));
}
