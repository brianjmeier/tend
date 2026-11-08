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

/// A binary this lane runs, built beside the test binary from this tree as it stands: `cargo test`
/// builds neither binary, so one built before the tree changed would run code the test is not.
fn built(name: &str) -> PathBuf {
    let exe = std::env::current_exe().unwrap_or_else(|error| panic!("this test's own path: {error}"));
    let beside = exe.parent().and_then(Path::parent).map(|dir| dir.join(name)).unwrap_or_else(|| panic!("{} has no build folder", exe.display()));
    let build = "run `cargo build -p tend-daemon -p tend-helper` first";
    assert!(beside.is_file(), "{} is not built: {build}", beside.display());
    let modified = |path: &Path| std::fs::metadata(path).and_then(|meta| meta.modified()).ok();
    let made = modified(&beside).unwrap_or_else(|| panic!("{} has no time it was built", beside.display()));
    let dep_info = beside.with_extension("d");
    let sources = std::fs::read_to_string(&dep_info).unwrap_or_else(|error| panic!("{}: {error}: {build}", dep_info.display()));
    if let Some(newer) = newer_source(&sources, made, modified) {
        panic!("{} is older than {}, which it is built from: {build}", beside.display(), newer.display());
    }
    beside
}

/// The first file cargo's `dep_info` names a binary built from that changed after `built`, or is
/// gone: cargo would build that binary again.
pub fn newer_source(dep_info: &str, built: std::time::SystemTime, modified: impl Fn(&Path) -> Option<std::time::SystemTime>) -> Option<PathBuf> {
    let sources = dep_info.lines().next().and_then(|line| line.split_once(": ")).map_or("", |(_, sources)| sources);
    let escaped = sources.replace("\\ ", "\u{0}");
    let mut paths = escaped.split_whitespace().map(|path| PathBuf::from(path.replace('\u{0}', " ")));
    paths.find(|path| modified(path).is_none_or(|changed| changed > built))
}

/// A daemon binary on `under`, and every line it writes to stderr.
struct Running {
    child: Child,
    said: mpsc::Receiver<String>,
}

impl Running {
    fn start(under: &Path) -> Running {
        let mut daemon = Command::new(built("tend-daemon"));
        daemon.arg("--under").arg(under);
        Running::spawn(daemon)
    }

    /// Runs `daemon` with no model key or account of the person's in its environment, so no test
    /// daemon, nor a far one it starts, can reach a model with them.
    fn spawn(mut daemon: Command) -> Running {
        let keyed = |name: &str| ["ANTHROPIC", "CLAUDE", "LITELLM"].iter().any(|start| name.starts_with(start)) || name.ends_with("API_KEY");
        for (name, _) in std::env::vars_os() {
            if name.to_str().is_none_or(keyed) {
                daemon.env_remove(&name);
            }
        }
        let mut child = daemon.stderr(Stdio::piped()).spawn().unwrap_or_else(|error| panic!("tend-daemon: {error}"));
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

/// What stands in for `ssh` on this Mac: it drops ssh's options, the `--` and the host, and runs the
/// far command from the far machine's home folder, `TEND_FAR_HOME`, as that home's own.
const SSH: &str =
    "#!/bin/sh\nwhile [ \"$1\" != -- ]; do shift; done\nshift 2\ncd \"$TEND_FAR_HOME\" || exit 255\nHOME=\"$TEND_FAR_HOME\" exec /bin/sh -c \"$*\"\n";

/// How many times the lane reads the far machine's link, `LINK_EVERY` apart, before it gives up.
const LINK_READS: usize = 1_800;
const LINK_EVERY: std::time::Duration = std::time::Duration::from_millis(50);
/// How long the lane waits for a session spawned far away to come onto Home's board.
const ON_BOARD_WITHIN: std::time::Duration = std::time::Duration::from_secs(30);

/// Two daemon binaries on this Mac, Home on a temp install and the far machine in a temp home
/// folder of its own that a stand-in `ssh` reaches: the person adds the far machine in Home's
/// settings, Home starts its daemon and links to it, a session spawned there through Home shows on
/// Home's board. The far machine restarts (its daemon is killed): Home starts its daemon again and
/// the link connects. Taken out of Home's settings, the machine is
/// unlinked at once. The far daemon stops once a daemon started there by hand takes over from it.
/// Home serving on a temp install, linked to `devbox`: a far machine in a temp home folder of its
/// own that a stand-in `ssh` reaches, whose staged build is the one beside this test.
struct TwoMachines {
    far: tempfile::TempDir,
    _near: tempfile::TempDir,
    _bin: tempfile::TempDir,
    path: String,
    home: Running,
    person: Client,
    runtime: tokio::runtime::Runtime,
}

impl TwoMachines {
    fn linked() -> TwoMachines {
        use std::os::unix::fs::PermissionsExt;
        let made = |prefix: &str| tempfile::Builder::new().prefix(prefix).tempdir_in("/tmp").unwrap_or_else(|error| panic!("a folder for {prefix}: {error}"));
        let (near, far, bin) = (made("tend-near-"), made("tend-far-"), made("tend-ssh-"));
        let ssh = bin.path().join("ssh");
        std::fs::write(&ssh, SSH).unwrap_or_else(|error| panic!("the stand-in ssh: {error}"));
        std::fs::set_permissions(&ssh, std::fs::Permissions::from_mode(0o755)).unwrap_or_else(|error| panic!("the stand-in ssh: {error}"));
        let staged = far.path().join(".local/share/dev.tend");
        std::fs::create_dir_all(&staged).unwrap_or_else(|error| panic!("the far machine's data folder: {error}"));
        std::os::unix::fs::symlink(build_folder(), staged.join("current")).unwrap_or_else(|error| panic!("the far machine's staged build: {error}"));
        let path = format!("{}:{}", bin.path().display(), std::env::var("PATH").unwrap_or_default());
        let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap_or_else(|error| panic!("a runtime: {error}"));

        let mut daemon = Command::new(built("tend-daemon"));
        daemon.arg("--under").arg(near.path()).env("PATH", &path).env("TEND_FAR_HOME", far.path());
        let home = Running::spawn(daemon);
        home.serving();
        let install = Install::under(near.path());
        let app = credential(&install).unwrap_or_else(|| panic!("Home wrote no app credential"));
        let person = Client::for_app(install.socket.clone(), &app).unwrap_or_else(|error| panic!("the app's credential: {error}"));
        runtime.block_on(async {
            steps::link(&person, "devbox", "devbox").await;
            connected(&person, "devbox").await;
        });
        TwoMachines { far, _near: near, _bin: bin, path, home, person, runtime }
    }

    /// The far daemon's command line, as its staged build runs it.
    fn far_daemon(&self) -> String {
        format!("{}/.local/share/dev.tend/current/tend-daemon --link-credential-on-stdin", self.far.path().display())
    }

    /// The far daemons running now.
    fn far_pids(&self) -> String {
        let out = Command::new("pgrep").arg("-f").arg(self.far_daemon()).output().map(|out| out.stdout).unwrap_or_default();
        String::from_utf8_lossy(&out).trim().to_owned()
    }

    fn kill_far(&self) -> bool {
        Command::new("pkill").arg("-KILL").arg("-f").arg(self.far_daemon()).status().is_ok_and(|status| status.success())
    }
}

/// The folder of the build beside this test.
fn build_folder() -> PathBuf {
    built("tend-daemon").parent().map(Path::to_path_buf).unwrap_or_else(|| panic!("the build has no folder"))
}

pub fn link_two_binaries() {
    let mut two = TwoMachines::linked();
    let (person, runtime) = (&two.person, &two.runtime);

    // The far machine restarts: its daemon ends at once, and nothing starts it there.
    assert!(two.kill_far(), "no far daemon ran to restart");
    runtime.block_on(async {
        down(person, "devbox").await;
        connected(person, "devbox").await;
        let s = steps::spawn_there(person, "devbox", "far-worker").await;
        let mut board = person.board().await.unwrap_or_else(|error| panic!("Home's board: {error}"));
        let real = tend_world::World::real();
        let gave_up = real.timers.sleep_until(real.clock.now() + ON_BOARD_WITHIN);
        let showing = async {
            loop {
                let snapshot = board.next().await.unwrap_or_else(|error| panic!("Home's board: {error}")).unwrap_or_else(|| panic!("Home's board ended"));
                if let Some(row) = snapshot.stations.iter().flat_map(|station| station.sessions.iter()).find(|row| row.id == s.as_str()) {
                    break row.machine.clone();
                }
            }
        };
        let futures::future::Either::Left((shown, _)) = futures::future::select(Box::pin(showing), gave_up).await else {
            panic!("the session spawned on the far machine never came onto Home's board")
        };
        assert_eq!(shown, "devbox", "the session spawned on the far machine is not on Home's board as the far machine's");
        steps::configure(person, "machines", "linked", serde_json::json!({})).await;
        let links = person.call::<tend_wire::next::MachinesLinks>(&tend_wire::r#gen::types::NoInput {}).await;
        assert!(links.is_ok_and(|links| links.is_empty()), "the far machine taken out of Home's settings stayed linked");
    });

    two.home.terminate();
    assert!(two.home.exited(), "Home did not exit cleanly when asked to stop");
    let mut by_hand = Command::new(built("tend-daemon"));
    by_hand.env("HOME", two.far.path()).env("PATH", &two.path);
    let mut taken = Running::spawn(by_hand);
    taken.serving();
    taken.terminate();
    assert!(taken.exited(), "the far daemon taken over by hand did not exit cleanly when asked to stop");
    let left = two.far_pids();
    two.kill_far();
    assert!(left.is_empty(), "a far daemon Home started was left running once another took over from it");
}

/// The person's presses on a linked machine against a far daemon binary: Reload has a new far daemon
/// take over and the link connects again; a far daemon killed reads down, Restart brings it back,
/// and Restart is refused while it runs; Sync moves the far machine onto Home's build, staged there,
/// and the link connects on it; Reconnect answers. Every daemon runs with no model key.
pub fn machine_presses_two_binaries() {
    use tend_wire::next::{Answer, LinkState, MachinePress, MachineVerb, MachinesPress};
    let mut two = TwoMachines::linked();
    let press = |verb| {
        let pressed = two.runtime.block_on(two.person.call::<MachinesPress>(&MachinePress { machine: "devbox".to_owned(), verb }));
        pressed.unwrap_or_else(|error| panic!("machines.press {verb:?}: {error}"))
    };
    let first = two.far_pids();
    assert!(!first.is_empty(), "no far daemon ran");

    let reloaded = press(MachineVerb::Reload);
    assert!(matches!(reloaded, Answer::Done(_)), "Reload: {reloaded:?}");
    two.runtime.block_on(connected(&two.person, "devbox"));
    let reloaded_pids = two.far_pids();
    assert!(!reloaded_pids.is_empty() && reloaded_pids != first, "Reload left the far daemon it found: {first} then {reloaded_pids}");

    assert!(two.kill_far(), "no far daemon ran to kill");
    two.runtime.block_on(down(&two.person, "devbox"));
    let restarted = press(MachineVerb::Restart);
    assert!(matches!(restarted, Answer::Done(_)), "Restart: {restarted:?}");
    two.runtime.block_on(connected(&two.person, "devbox"));
    let Answer::Refused(running) = press(MachineVerb::Restart) else { panic!("Restart ran on a daemon that runs") };
    assert_eq!(running.why, "devbox's daemon is running: Reload starts it again");

    let build = two.runtime.block_on(async {
        let mut board = two.person.board().await.unwrap_or_else(|error| panic!("Home's board: {error}"));
        board.next().await.unwrap_or_else(|error| panic!("Home's board: {error}"));
        board.build_id().map(|build| build.as_str().to_owned()).unwrap_or_else(|| panic!("Home's board names no build"))
    });
    let data = two.far.path().join(".local/share/dev.tend");
    let Answer::Refused(unstaged) = press(MachineVerb::Sync) else { panic!("Sync ran onto a build the far machine has not staged") };
    assert!(unstaged.why.contains(&format!("build {build} is not staged")), "{}", unstaged.why);
    two.runtime.block_on(link_until(&two.person, "devbox", |link| *link == LinkState::Connected));
    std::fs::create_dir_all(data.join("builds")).unwrap_or_else(|error| panic!("the far machine's builds: {error}"));
    std::os::unix::fs::symlink(build_folder(), data.join("builds").join(&build)).unwrap_or_else(|error| panic!("staging Home's build: {error}"));
    let synced = press(MachineVerb::Sync);
    assert!(matches!(synced, Answer::Done(_)), "Sync: {synced:?}");
    assert_eq!(std::fs::read_link(data.join("current")).ok(), Some(PathBuf::from(format!("builds/{build}"))));
    two.runtime.block_on(connected(&two.person, "devbox"));

    assert!(matches!(press(MachineVerb::Reconnect), Answer::Done(_)));
    two.runtime.block_on(connected(&two.person, "devbox"));

    two.home.terminate();
    assert!(two.home.exited(), "Home did not exit cleanly when asked to stop");
    two.kill_far();
}

/// Waits until Home's link to `machine` connects.
async fn connected(person: &Client, machine: &str) {
    link_until(person, machine, |link| *link == tend_wire::next::LinkState::Connected).await;
}

/// Waits until Home's link to `machine` is down.
async fn down(person: &Client, machine: &str) {
    link_until(person, machine, |link| matches!(link, tend_wire::next::LinkState::Down { .. })).await;
}

/// Reads Home's link to `machine` every `LINK_EVERY` until it is as `wanted` says. Home starts a
/// far daemon again only once its link has stayed down a while, so this one waits on time.
async fn link_until(person: &Client, machine: &str, wanted: impl Fn(&tend_wire::next::LinkState) -> bool) {
    let real = tend_world::World::real();
    let mut last = None;
    for _ in 0..LINK_READS {
        let links = person.call::<tend_wire::next::MachinesLinks>(&tend_wire::r#gen::types::NoInput {}).await;
        let link = links.ok().and_then(|links| links.into_iter().find(|link| link.machine == machine)).map(|link| link.link);
        if link.as_ref().is_some_and(&wanted) {
            return;
        }
        last = link;
        real.timers.sleep_until(real.clock.now() + LINK_EVERY).await;
    }
    panic!("Home's link to {machine} never became what the lane waits for: {last:?}");
}

/// A phone through the door a real daemon opens: Settings' two presses over the app's socket, a real
/// WebSocket to the port the status names, the seal to the fingerprint it names, a pairing, then the
/// home's own routes over the line on the credential minted; signed out, the line says so.
pub fn phone_pairs_with_the_binary() {
    use serde_json::{Value, json};
    use std::sync::Arc;
    use tend_line::{Line, LineConfig, Request, WebSocketDial, bridge};
    use tend_wire::r#gen::types::{DevicesRevokeInput, GatewayConfigureInput, NoInput};
    use tend_wire::r#gen::{devices, gateway};
    use tend_wire::next::LinkState;
    use tend_world::Bytes;

    let home = tempfile::Builder::new().prefix("tend-phone-").tempdir_in("/tmp").unwrap_or_else(|error| panic!("a folder: {error}"));
    let mut daemon = Command::new(built("tend-daemon"));
    daemon.arg("--under").arg(home.path());
    let running = Running::spawn(daemon);
    running.serving();
    let install = Install::under(home.path());
    let app = credential(&install).unwrap_or_else(|| panic!("Home wrote no app credential"));
    let person = Client::for_app(install.socket.clone(), &app).unwrap_or_else(|error| panic!("the app's credential: {error}"));
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap_or_else(|error| panic!("a runtime: {error}"));
    runtime.block_on(async {
        let off = person.call::<gateway::Status>(&NoInput {}).await.unwrap_or_else(|error| panic!("gateway.status: {error}"));
        assert!(off.lines.is_empty() && !off.listening, "a fresh daemon faces nobody: {off:?}");
        person.call::<gateway::Configure>(&GatewayConfigureInput { enabled: true }).await.unwrap_or_else(|error| panic!("gateway.configure: {error}"));
        let mut status = person.call::<devices::Pair>(&NoInput {}).await.unwrap_or_else(|error| panic!("devices.pair: {error}"));
        while !status.listening {
            tokio::task::yield_now().await;
            status = person.call::<gateway::Status>(&NoInput {}).await.unwrap_or_else(|error| panic!("gateway.status: {error}"));
        }
        let door = status.lines.first().map(|line| line.url.clone()).unwrap_or_else(|| panic!("a door listens, unlisted: {status:?}"));
        assert!(door.starts_with("ws://127.0.0.1:"), "an install under a folder stays on this computer: {door}");
        let code = status.code.map(|code| code.code).unwrap_or_else(|| panic!("no code showing"));
        let fingerprint = status.fingerprint.unwrap_or_else(|| panic!("no fingerprint"));

        let world = tend_world::World::real();
        let cfg = LineConfig::standard(vec![door], fingerprint, Arc::new(WebSocketDial));
        let line = Arc::new(Line::open(cfg, &world).await.unwrap_or_else(|error| panic!("the line: {error}")));
        let offer = Request {
            method: "POST".to_owned(),
            path: "/v1/pair".to_owned(),
            headers: vec![("content-type".to_owned(), "application/json".to_owned())],
            body: Some(Bytes::from(json!({ "code": code, "name": "Test phone" }).to_string())),
        };
        let mut answer = line.request(offer).await.unwrap_or_else(|error| panic!("the pairing: {error}"));
        let mut body = Vec::new();
        while let Some(chunk) = answer.body.next().await {
            body.extend_from_slice(&chunk.unwrap_or_else(|error| panic!("the pairing's answer: {error}")));
        }
        assert_eq!(answer.status, 200, "{}", String::from_utf8_lossy(&body));
        let minted: Value = serde_json::from_slice(&body).unwrap_or_else(|error| panic!("the pairing's answer: {error}"));
        let (phone, minted_credential) =
            (minted["deviceId"].as_str().unwrap_or_default().to_owned(), minted["credential"].as_str().unwrap_or_default().to_owned());

        let at = home.path().join("line.sock");
        let _bridged = bridge(line.clone(), &at).unwrap_or_else(|error| panic!("the bridge: {error}"));
        let over_the_line = Client::for_app(at, &minted_credential).unwrap_or_else(|error| panic!("the credential: {error}"));
        let mut board = over_the_line.board().await.unwrap_or_else(|error| panic!("the board over the line: {error}"));
        board.next().await.unwrap_or_else(|error| panic!("the board over the line: {error}"));
        assert!(board.build_id().is_some(), "the home's board names its build over the line");
        let listed = person.call::<gateway::Status>(&NoInput {}).await.unwrap_or_else(|error| panic!("gateway.status: {error}"));
        assert_eq!(listed.devices.iter().map(|device| device.name.as_str()).collect::<Vec<_>>(), ["Test phone"]);

        person.call::<devices::Revoke>(&DevicesRevokeInput { id: phone }).await.unwrap_or_else(|error| panic!("devices.revoke: {error}"));
        let mut state = line.state();
        state.wait_for(|state| *state == LinkState::SignedOut).await.unwrap_or_else(|error| panic!("the line's state: {error}"));
    });
}

/// A development build's daemon handed its checkout serves on that checkout's install, not the
/// person's, so two worktrees' builds run beside each other and beside the installed app.
pub fn checkout_daemon_runs_on_its_checkouts_install() {
    let home = tempfile::Builder::new().prefix("t-").tempdir_in("/tmp").unwrap_or_else(|error| panic!("a home folder: {error}"));
    let checkout = Path::new("/Users/someone/dev/tend/.claude/worktrees/quiet-heron");
    let mut daemon = Command::new(built("tend-daemon"));
    daemon.arg("--checkout").arg(checkout).env("HOME", home.path());
    let running = Running::spawn(daemon);
    running.serving();

    let install = Install::for_checkout(home.path(), checkout);
    assert!(install.socket.exists(), "no socket at {}", install.socket.display());
    assert!(!Install::for_home(home.path()).data_dir.exists(), "the person's install was touched");
}
