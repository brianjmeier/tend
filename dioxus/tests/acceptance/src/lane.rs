//! The real-process lane: two daemon binaries, built beside this test (`cargo build -p tend-daemon
//! -p tend-helper`), take turns on one temp install. The first serves and holds a session; the
//! second takes over from it: the first exits, the second serves the same session to the app's same
//! credential, and stops when asked, taking the credential with it. Each step waits on what a
//! daemon says or does, never on time.

use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;

use tend_client::Client;
use tend_wire::r#gen::types::SessionsAwaitInputSessionUntil as Until;
use tend_world::Install;

use crate::steps;

/// What a daemon says once it serves.
const SERVING: &str = "tend-daemon serving";

/// A binary this lane runs, built beside the test binary.
fn built(name: &str) -> PathBuf {
    let exe = std::env::current_exe().unwrap_or_else(|error| panic!("this test's own path: {error}"));
    let beside = exe.parent().and_then(Path::parent).map(|dir| dir.join(name)).unwrap_or_else(|| panic!("{} has no build folder", exe.display()));
    assert!(beside.is_file(), "{} is not built: run `cargo build -p tend-daemon -p tend-helper` first", beside.display());
    beside
}

/// A daemon binary on `under`, and every line it writes to stderr.
struct Running {
    child: Child,
    said: mpsc::Receiver<String>,
}

impl Running {
    fn start(under: &Path) -> Running {
        let mut child =
            Command::new(built("tend-daemon")).arg("--under").arg(under).stderr(Stdio::piped()).spawn().unwrap_or_else(|error| panic!("tend-daemon: {error}"));
        let stderr = child.stderr.take().unwrap_or_else(|| panic!("tend-daemon has no stderr"));
        let (says, said) = mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                let _ = says.send(line);
            }
        });
        Running { child, said }
    }

    /// Waits until the daemon says it serves; panics with what it said when it ends first.
    fn serving(&self) {
        let mut heard = Vec::new();
        for line in &self.said {
            if line.contains(SERVING) {
                return;
            }
            heard.push(line);
        }
        panic!("the daemon ended before it served: {}", heard.join("\n"));
    }

    /// Waits for the daemon to exit, and whether it succeeded.
    fn exited(&mut self) -> bool {
        self.child.wait().unwrap_or_else(|error| panic!("tend-daemon: {error}")).success()
    }

    /// Asks the daemon to stop, as the system does.
    fn terminate(&self) {
        let sent = Command::new("kill").arg("-TERM").arg(self.child.id().to_string()).status();
        assert!(sent.as_ref().is_ok_and(|status| status.success()), "kill -TERM {}: {sent:?}", self.child.id());
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn credential(install: &Install) -> Option<String> {
    std::fs::read_to_string(install.app_credential()).ok()
}

pub fn handover_two_binaries() {
    // Named without a dot, so no install path has a dot-folder segment D15's worktree root refuses.
    let under = tempfile::Builder::new().prefix("tend-").tempdir().unwrap_or_else(|error| panic!("a folder for the install: {error}"));
    let install = Install::under(under.path());
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap_or_else(|error| panic!("a runtime: {error}"));

    let mut first = Running::start(under.path());
    first.serving();
    let app = credential(&install).unwrap_or_else(|| panic!("the first daemon wrote no app credential"));
    let person = Client::for_app(install.socket.clone(), &app).unwrap_or_else(|error| panic!("the app's credential: {error}"));
    let s = runtime.block_on(async {
        let s = steps::spawn(&person, "kept").await;
        steps::until(&person, &s, Until::Alive).await;
        s
    });

    let mut second = Running::start(under.path());
    assert!(first.exited(), "the first daemon did not exit cleanly once it handed over");
    second.serving();
    runtime.block_on(steps::until(&person, &s, Until::Alive));
    assert_eq!(credential(&install), Some(app), "the app's credential changed across the handover");

    second.terminate();
    assert!(second.exited(), "the second daemon did not exit cleanly when asked to stop");
    assert_eq!(credential(&install), None, "a stopped daemon left the app's credential");
}
