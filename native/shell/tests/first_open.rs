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

const STANDARD: u32 = 20;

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
        start(&run, &Domain { label: &self.label, uid: self.uid }, application, false, &|_| None, &place, self.home.path())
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

    // Whether the daemon, and a program it starts with taskpolicy as Tend starts its agents, run above a Standard job.
    fn are_raised(&self) -> [bool; 2] {
        let path = self.home.path().join("priorities");
        let until = Instant::now() + Duration::from_secs(8);
        while Instant::now() < until {
            let told = std::fs::read_to_string(&path).unwrap_or_default();
            if let [own, agent] = told.split_whitespace().map(|one| one.parse().unwrap()).collect::<Vec<u32>>()[..] {
                return [own > STANDARD, agent > STANDARD];
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("the daemon told no priorities")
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

fn write_daemon(application: &Path) {
    let daemon = application.join("Contents/MacOS/tend-daemon");
    std::fs::create_dir_all(daemon.parent().unwrap()).unwrap();
    std::fs::write(&daemon, "#!/bin/sh\n: > \"$2/../priorities\"\nps -o pri= -p $$ >> \"$2/../priorities\"\n/usr/sbin/taskpolicy -c utility /bin/sh -c 'ps -o pri= -p $$; :' >> \"$2/../priorities\"\nexec /usr/bin/nc -lkU \"$2/s\"\n").unwrap();
    std::fs::set_permissions(&daemon, std::fs::Permissions::from_mode(0o755)).unwrap();
}

#[test]
fn launchd_runs_the_daemon_on_a_first_open_again_after_a_stop_and_from_where_the_app_was_moved_to() {
    let home = tempfile::tempdir().unwrap();
    let uid = std::os::unix::fs::MetadataExt::uid(&std::fs::metadata(home.path()).unwrap());
    let agent = Agent { label: format!("dev.tend.test.first-open-{}", std::process::id()), uid, home };
    let [downloads, applications] = ["Downloads", "Applications"].map(|folder| agent.home.path().join(folder));
    write_daemon(&downloads.join("Tend.app"));
    for folder in [&applications, &agent.home.path().join("d")] {
        std::fs::create_dir_all(folder).unwrap();
    }

    agent.open(&downloads.join("Tend.app")).unwrap();
    assert!(agent.answers(), "the first open");
    let plist = agent.home.path().join(format!("Library/LaunchAgents/{}.plist", agent.label));
    let first = std::fs::read_to_string(&plist).unwrap();

    agent.stop();
    agent.open(&downloads.join("Tend.app")).unwrap();
    assert!(agent.answers(), "an open after a stop");
    assert_eq!(std::fs::read_to_string(&plist).unwrap(), first);

    agent.stop();
    std::fs::rename(downloads.join("Tend.app"), applications.join("Tend.app")).unwrap();
    agent.open(&applications.join("Tend.app")).unwrap();
    assert!(agent.answers(), "an open from where the app was moved to");
    assert!(std::fs::read_to_string(&plist).unwrap().contains("/Applications/Tend.app/"));

    assert!(Command::new("/usr/bin/plutil").args(["-remove", "AssociatedBundleIdentifiers"]).arg(&plist).status().unwrap().success());
    agent.open(&applications.join("Tend.app")).unwrap();
    assert!(std::fs::read_to_string(&plist).unwrap().contains("<string>dev.tend.window</string>"));
}

#[test]
fn an_agent_an_earlier_tend_installed_is_raised_the_next_time_launchd_loads_it_and_what_it_starts_for_agents_is_not() {
    let home = tempfile::tempdir().unwrap();
    let uid = std::os::unix::fs::MetadataExt::uid(&std::fs::metadata(home.path()).unwrap());
    let agent = Agent { label: format!("dev.tend.test.raised-{}", std::process::id()), uid, home };
    let application = agent.home.path().join("Applications/Tend.app");
    write_daemon(&application);
    std::fs::create_dir_all(agent.home.path().join("d")).unwrap();
    agent.open(&application).unwrap();
    assert!(agent.answers());
    agent.stop();

    let plist = agent.home.path().join(format!("Library/LaunchAgents/{}.plist", agent.label));
    let raised = std::fs::read_to_string(&plist).unwrap();
    let earlier = raised.replace("<string>Interactive</string>", "<string>Standard</string>");
    assert_ne!(raised, earlier);
    std::fs::write(&plist, &earlier).unwrap();
    assert!(Command::new("/bin/launchctl").args(["bootstrap", &format!("gui/{uid}")]).arg(&plist).status().unwrap().success());
    assert!(agent.answers());
    assert_eq!(agent.are_raised(), [false, false], "as an earlier Tend left it");

    agent.open(&application).unwrap();
    assert_eq!(std::fs::read_to_string(&plist).unwrap(), raised);
    assert_eq!(agent.are_raised(), [false, false], "an open leaves the daemon that runs alone");
    assert!(agent.launchctl("print"));

    agent.stop();
    agent.open(&application).unwrap();
    assert!(agent.answers());
    assert_eq!(agent.are_raised(), [true, false], "once launchd loads it again");
}

#[test]
fn an_agent_a_power_loss_left_empty_zeroed_or_cut_off_is_written_again_and_runs() {
    let home = tempfile::tempdir().unwrap();
    let uid = std::os::unix::fs::MetadataExt::uid(&std::fs::metadata(home.path()).unwrap());
    let agent = Agent { label: format!("dev.tend.test.damaged-{}", std::process::id()), uid, home };
    let application = agent.home.path().join("Applications/Tend.app");
    write_daemon(&application);
    std::fs::create_dir_all(agent.home.path().join("d")).unwrap();
    agent.open(&application).unwrap();
    assert!(agent.answers());
    let plist = agent.home.path().join(format!("Library/LaunchAgents/{}.plist", agent.label));
    let whole = std::fs::read(&plist).unwrap();
    for left in [&b""[..], &[0; 900], &whole[..whole.len() / 2]] {
        agent.stop();
        std::fs::write(&plist, left).unwrap();
        agent.open(&application).unwrap();
        assert!(agent.answers(), "{} bytes were left", left.len());
        assert_eq!(std::fs::read(&plist).unwrap(), whole);
    }
}
