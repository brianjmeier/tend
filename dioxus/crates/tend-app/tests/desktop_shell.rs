//! A6 desktop-shell: the window's frame kept in the app's own data folder, one app per install,
//! and the person's client to a daemon of the app's build. The daemon is D2's real server; launchd
//! is the fake `Processes`; frames live in fake `Files`; the single-instance lock and its knock run on a
//! temp-dir `Install`.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use std::path::{Path, PathBuf};
use std::pin::pin;
use std::sync::Arc;
use std::task::Poll;

use common::{El, render};
use tend_app::desktop::daemon::{DaemonLine, DaemonLineProps, Unreached, connect};
use tend_app::desktop::shell::{FIRST, Frame, Launch, SMALLEST, claim, save_frame, saved_frame};
use tend_client::{BoardStream, Client};
use tend_serve::{Server, Snapshot, Speakers};
use tend_supervise::{Daemon, POLL, Supervisor};
use tend_view::{BoardPath, SessionId};
use tend_wire::stream::BuildId;
use tend_world::{Bytes, Exit, FakeWorld, Files, Install, MemFiles, Output, Script, World};
use tokio::sync::watch;

const BUILD: &str = "b-2026.10.29";
const OTHER: &str = "b-2026.10.01";
const CREDENTIAL: &str = "app-credential-1";

fn frame(x: f64, y: f64, width: f64, height: f64) -> Frame {
    Frame { x, y, width, height }
}

#[tokio::test]
async fn a_first_launch_opens_the_window_at_the_first_frame() {
    let dir = tempfile::tempdir().unwrap();

    assert_eq!(saved_frame(&Install::under(dir.path()), &MemFiles::default()).await, FIRST);
}

#[tokio::test]
async fn the_frame_kept_when_the_window_hides_is_where_the_next_launch_opens() {
    let dir = tempfile::tempdir().unwrap();
    let (install, files) = (Install::under(dir.path()), MemFiles::default());

    save_frame(&install, &files, frame(40.0, 60.0, 1500.0, 900.0)).await.unwrap();

    assert_eq!(saved_frame(&install, &files).await, frame(40.0, 60.0, 1500.0, 900.0));
}

#[tokio::test]
async fn each_install_keeps_its_own_frame_inside_its_own_data_folder() {
    let (one, two) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let (one, two, files) = (Install::under(one.path()), Install::under(two.path()), MemFiles::default());

    save_frame(&one, &files, frame(40.0, 60.0, 1500.0, 900.0)).await.unwrap();

    assert_eq!(saved_frame(&two, &files).await, FIRST);
    assert_eq!(files.list(&one.data_dir).await.unwrap().len(), 1);
}

#[tokio::test]
async fn a_frame_smaller_than_the_board_lays_out_in_grows_to_it() {
    let dir = tempfile::tempdir().unwrap();
    let (install, files) = (Install::under(dir.path()), MemFiles::default());

    save_frame(&install, &files, frame(40.0, 60.0, 300.0, 200.0)).await.unwrap();

    assert_eq!(saved_frame(&install, &files).await, frame(40.0, 60.0, SMALLEST.0, SMALLEST.1));
}

#[tokio::test]
async fn a_frame_file_the_app_cannot_read_opens_at_the_first_frame() {
    let dir = tempfile::tempdir().unwrap();
    let (install, files) = (Install::under(dir.path()), MemFiles::default());
    files.write_atomic(&install.data_dir.join("window.json"), Bytes::from_static(b"{\"x\": \"left\"}")).await.unwrap();

    assert_eq!(saved_frame(&install, &files).await, FIRST);
}

fn real_files() -> Arc<dyn Files> {
    World::real().files
}

#[tokio::test]
async fn a_second_launch_on_the_same_install_is_later_and_brings_the_first_forward() {
    let dir = tempfile::tempdir().unwrap();
    let (install, files) = (Install::under(dir.path()), real_files());
    let Launch::First(arrivals) = claim(&install, files.as_ref()).await.unwrap() else { panic!("the first launch was told it is later") };

    let second = claim(&install, files.as_ref()).await.unwrap();

    assert!(matches!(second, Launch::Later));
    arrivals.next().await.unwrap();
}

#[tokio::test]
async fn a_launch_after_the_first_ended_is_first_again() {
    let dir = tempfile::tempdir().unwrap();
    let (install, files) = (Install::under(dir.path()), real_files());
    let first = claim(&install, files.as_ref()).await.unwrap();
    drop(first);

    let again = claim(&install, files.as_ref()).await.unwrap();

    assert!(matches!(again, Launch::First(_)));
}

#[tokio::test]
async fn launches_on_two_installs_are_each_first() {
    let (one, two) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let files = real_files();

    let one = claim(&Install::under(one.path()), files.as_ref()).await.unwrap();
    let two = claim(&Install::under(two.path()), files.as_ref()).await.unwrap();

    assert!(matches!((one, two), (Launch::First(_), Launch::First(_))));
}

struct Nobody;

impl Speakers for Nobody {
    fn speaker(&self, _credential: &str) -> Option<SessionId> {
        None
    }
}

struct Setup {
    fw: FakeWorld,
    install: Install,
    _dir: tempfile::TempDir,
}

fn setup() -> Setup {
    let dir = tempfile::tempdir().unwrap();
    Setup { fw: FakeWorld::new(), install: Install::under(dir.path()), _dir: dir }
}

impl Setup {
    fn supervisor(&self) -> Supervisor {
        let daemon = Daemon {
            program: PathBuf::from("/Applications/Tend.app/Contents/MacOS/tend-daemon"),
            args: vec!["serve".to_owned()],
            build: BUILD.to_owned(),
            agents: self.install.data_dir.join("LaunchAgents"),
            domain: "gui/501".to_owned(),
        };
        Supervisor::new(self.install.clone(), daemon, self.fw.world.clone())
    }

    /// The daemon's credential for the app, where the install names it.
    async fn keep_credential(&self, credential: &str) {
        self.fw.files.write_private(&self.install.app_credential(), Bytes::from(credential.to_owned())).await.unwrap();
    }

    /// D2's server of `build`, holding `CREDENTIAL` as the app's, with a board at revision 1.
    fn serve(&self, build: &str) -> tokio::task::JoinHandle<()> {
        let mut server = Server::new(BuildId::parse(build).unwrap(), CREDENTIAL.to_owned(), Arc::new(Nobody));
        let (board, boards) = watch::channel(Snapshot { revision: 1, stations: serde_json::json!([]) });
        server.stream(boards);
        let socket = self.install.socket.clone();
        tokio::spawn(async move {
            let _board = board;
            let _ = server.serve(&socket).await;
        })
    }

    async fn connect(&self) -> Result<(Client, BoardStream), Unreached> {
        connect(&self.supervisor(), &self.install, self.fw.files.as_ref(), BuildId::parse(BUILD).unwrap()).await
    }
}

async fn until_listening(socket: &Path) {
    for _ in 0..100_000 {
        if tokio::net::UnixStream::connect(socket).await.is_ok() {
            return;
        }
        tokio::task::yield_now().await;
    }
    panic!("the daemon never listened");
}

fn line(why: &str) -> El {
    render(DaemonLine, DaemonLineProps { why: why.to_owned() }, BoardPath::home())
}

#[tokio::test(flavor = "multi_thread")]
async fn connect_answers_the_persons_client_and_the_board_stream_it_checked_holding_its_first_board() {
    let s = setup();
    let _daemon = s.serve(BUILD);
    until_listening(&s.install.socket).await;
    s.keep_credential(CREDENTIAL).await;

    let (_client, board) = s.connect().await.unwrap();

    assert_eq!(board.build_id(), Some(&BuildId::parse(BUILD).unwrap()));
    assert_eq!(board.latest().map(|board| board.revision), Some(1), "the shell draws this board without asking the daemon for another");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_credential_the_daemon_does_not_hold_is_refused_in_words() {
    let s = setup();
    let _daemon = s.serve(BUILD);
    until_listening(&s.install.socket).await;
    s.keep_credential("someone-else").await;

    let refused = s.connect().await.err().unwrap();

    assert!(matches!(refused, Unreached::Stream(_)), "{refused:?}");
    assert!(line(&refused.to_string()).words().contains("the board stream answers only the person's app"), "{refused}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_daemon_with_no_credential_for_the_app_is_named_as_that() {
    let s = setup();
    let _daemon = s.serve(BUILD);
    until_listening(&s.install.socket).await;

    let refused = s.connect().await.err().unwrap();

    assert!(matches!(refused, Unreached::Credential(_)), "{refused:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_credential_that_is_not_text_is_named_as_an_unreadable_key() {
    let s = setup();
    let _daemon = s.serve(BUILD);
    until_listening(&s.install.socket).await;
    s.fw.files.write_private(&s.install.app_credential(), Bytes::from_static(b"\xffapp-credential-1")).await.unwrap();

    let refused = s.connect().await.err().unwrap();

    assert!(matches!(refused, Unreached::Credential(_)), "{refused:?}");
    assert!(line(&refused.to_string()).words().starts_with("Tend could not read its local service's key"), "{refused}");
}

#[test]
fn a_skewed_daemon_shows_the_skew_warning_as_an_alert() {
    let skew = Unreached::Skew { app: BuildId::parse(BUILD).unwrap(), daemon: BuildId::parse(OTHER).unwrap() };

    let shown = line(&skew.to_string());

    assert_eq!(shown.with("role")[0].attr("role"), Some("alert"));
    assert_eq!(shown.words(), "Tend’s local service runs a different Tend build. Quit Tend and open it again to replace it.");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_daemon_launchd_will_not_start_shows_n1s_words() {
    let s = setup();
    let refusal = Output { exit: Exit::Code(5), stdout: Bytes::new(), stderr: Bytes::from_static(b"Bootstrap failed: 5: Input/output error") };
    s.fw.processes.script("/bin/launchctl", Script::Ends(refusal));

    let sup = s.supervisor();
    let mut connecting = pin!(connect(&sup, &s.install, s.fw.files.as_ref(), BuildId::parse(BUILD).unwrap()));
    let refused = loop {
        if let Poll::Ready(answer) = futures::poll!(connecting.as_mut()) {
            break answer.err().unwrap();
        }
        tokio::task::yield_now().await;
        s.fw.clock.advance(POLL);
    };

    assert!(matches!(refused, Unreached::Down(_)), "{refused:?}");
    assert!(line(&refused.to_string()).words().starts_with("launchd refused the daemon:"), "{refused}");
}

#[test]
fn the_self_check_passes_said_words_only_once_an_agent_turn_came_after_the_send() {
    use tend_app::desktop::answered;
    let echoed = serde_json::json!({ "answers": 1, "said": ["earlier answer", "hello"] });
    assert!(!answered(&echoed, "hello", 1), "the person's own row is not an answer");
    let replied = serde_json::json!({ "answers": 2, "said": ["earlier answer", "hello", "hi back"] });
    assert!(answered(&replied, "hello", 1));
    assert!(!answered(&replied, "goodbye", 1), "an answer to other words does not count");
}

#[tokio::test]
async fn the_self_check_gives_up_at_its_deadline_whatever_the_page_does_naming_what_it_last_saw() {
    use std::time::Duration;
    use tend_app::desktop::overran;
    let fake = FakeWorld::new();
    let seen = Arc::new(std::sync::Mutex::new(None));
    let mut deadline = pin!(overran(&fake.world, Duration::from_secs(60), seen.clone()));
    assert!(futures::poll!(deadline.as_mut()).is_pending());
    *seen.lock().unwrap() = Some(serde_json::json!({ "said": ["which word did I ask you to remember?"] }));
    fake.clock.advance(Duration::from_secs(59));
    assert!(futures::poll!(deadline.as_mut()).is_pending(), "it gave up before its deadline");
    fake.clock.advance(Duration::from_secs(1));
    let Poll::Ready(said) = futures::poll!(deadline.as_mut()) else { panic!("it outlived its deadline") };
    assert!(said.contains("60s") && said.contains("which word did I ask you to remember?"), "{said}");
}
