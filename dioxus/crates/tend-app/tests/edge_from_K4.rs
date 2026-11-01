//! K4's edge into A4 `board`: A23 `phone` opens a board path from a deep link and runs at phone
//! width; A22 `pairing` raises its notices under the route. What K4 needs from the board, from its
//! card and K2's ledger alone.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render};
use tend_app::board::{Board, Route, TopBar};
use tend_view::{BoardPath, Filled, Shown, Subject, Template, View};
use tend_wire::next::Heading;

fn subject(text: &str) -> Subject {
    serde_json::from_value(serde_json::json!(text)).unwrap_or_else(|_| panic!("{text} is not a subject"))
}

fn garden(id: &str) -> Subject {
    Subject::Garden(id.parse().unwrap())
}

fn agent(session: &str) -> Subject {
    Subject::Agent(session.parse().unwrap())
}

/// What a deep link to `subjects` leaves on the root path: Home, then each board in turn.
fn deep_link(subjects: &[Subject]) -> BoardPath {
    let mut path = BoardPath::home();
    subjects.iter().cloned().for_each(|s| path.open(s));
    path
}

fn heading(text: &str) -> View {
    View::Heading(Heading { text: text.to_owned(), level: 2 })
}

/// Three regions listed `wide`, `side`, `foot`, which stack `foot`, `wide`, `side`.
fn phone_template() -> Template {
    serde_json::from_value(serde_json::json!({
        "id": "edge-phone",
        "locked": false,
        "regions": [
            { "id": "wide", "source": "drawn", "area": { "columns": [1, 3], "rows": [1, 2] }, "stacked": 2 },
            { "id": "side", "source": "drawn", "area": { "columns": [3, 4], "rows": [1, 2] }, "stacked": 3 },
            { "id": "foot", "source": "drawn", "area": { "columns": [1, 4], "rows": [2, 3] }, "stacked": 1 },
        ]
    }))
    .unwrap()
}

fn filled(template: Template, regions: &[&str]) -> Filled {
    let views = regions.iter().map(|id| (id.parse().unwrap(), Shown::View(heading(id)))).collect();
    Filled { template, views }
}

fn regions(page: &El) -> Vec<String> {
    page.with("data-region").iter().map(|el| el.attr("data-region").unwrap().to_owned()).collect()
}

fn crumbs(page: &El) -> Vec<&El> {
    page.with("data-crumb")
}

#[test]
fn a_deep_link_to_an_agent_shows_home_its_garden_and_the_agent_as_crumbs() {
    let path = deep_link(&[garden("payments"), agent("s-bold-finch")]);
    let page = render(TopBar, tend_app::board::TopBarProps { path: path.clone(), asks: 0, working: 0 }, path);
    let crumbs = crumbs(&page);
    let words: Vec<String> = crumbs.iter().map(|el| el.words()).collect();
    assert_eq!(words, ["Home", "Payments", "bold-finch"]);
    assert_eq!(crumbs[2].attr("aria-current"), Some("page"), "the deep-linked board is the open one");
    assert!(crumbs[..2].iter().all(|el| el.tag == "button"), "each board above the linked one rises when pressed");
}

#[test]
fn a_deep_link_to_a_board_the_data_does_not_hold_still_draws_its_crumb() {
    let path = deep_link(&[agent("s-long-gone")]);
    let page = render(TopBar, tend_app::board::TopBarProps { path: path.clone(), asks: 0, working: 0 }, path);
    let words: Vec<String> = crumbs(&page).iter().map(|el| el.words()).collect();
    assert_eq!(words.len(), 2);
    assert!(words[1].contains("s-long-gone"), "a linked board the phone has no data for is named by its id, got {words:?}");
}

#[test]
fn a_deep_link_to_a_board_already_on_the_path_rises_to_it() {
    let mut path = deep_link(&[garden("payments"), agent("s-bold-finch")]);
    path.open(garden("payments"));
    assert_eq!(path.subjects(), [Subject::Home, garden("payments")]);
    path.open(Subject::Home);
    assert_eq!(path.subjects(), [Subject::Home]);
}

#[test]
fn a_deep_link_to_home_or_settings_is_a_path_like_any_other() {
    let path = deep_link(&[subject("settings")]);
    assert_eq!(path.subjects(), [Subject::Home, Subject::Settings]);
    assert_eq!(deep_link(&[subject("home")]).subjects(), [Subject::Home]);
}

#[test]
fn the_route_shows_the_board_path_a_deep_link_wrote_to_the_root_context() {
    let path = deep_link(&[garden("payments")]);
    let page = render(Route, tend_app::board::RouteProps { board: filled(phone_template(), &["wide"]), asks: 0, working: 0 }, path);
    let open: Vec<&El> = crumbs(&page).into_iter().filter(|el| el.attr("aria-current") == Some("page")).collect();
    assert_eq!(open.len(), 1);
    assert_eq!(open[0].words(), "Payments", "the route's top bar reads the root path, the one place a deep link writes");
}

#[test]
fn the_route_holds_the_toasts_pairing_raises() {
    let page = render(Route, tend_app::board::RouteProps { board: filled(phone_template(), &["wide"]), asks: 0, working: 0 }, BoardPath::home());
    assert!(!page.with("data-toasts").is_empty(), "a notice raised with use_toast() under the route has somewhere to show");
}

#[test]
fn a_phone_reads_the_regions_in_their_stacked_order() {
    let page = render(Board, tend_app::board::BoardProps { board: filled(phone_template(), &["wide", "side", "foot"]) }, BoardPath::home());
    assert_eq!(regions(&page), ["foot", "wide", "side"]);
}

#[test]
fn an_empty_region_takes_no_space_on_a_phone() {
    let page = render(Board, tend_app::board::BoardProps { board: filled(phone_template(), &["side", "nowhere"]) }, BoardPath::home());
    assert_eq!(regions(&page), ["side"], "a region with no view is not drawn and a view for no region is dropped");
}

#[test]
fn the_board_stacks_into_one_column_under_640_px() {
    let page = render(Board, tend_app::board::BoardProps { board: filled(phone_template(), &["wide"]) }, BoardPath::home());
    let sheets: String = page.tagged("style").iter().map(|el| el.text.as_str()).collect();
    assert!(sheets.contains("@container") && sheets.contains("640px"), "the board ships the container query a phone relies on");
}

/// K4's edge into A6 `desktop-shell` (N1 -> A6): what N1 `supervise` needs from the one caller of
/// its `Supervisor`. Written from the A6 and N1 cards and both ledgers (`connect(sup, install, files,
/// build) -> Result<Client, Unreached>`) before reading A6.
///
/// The daemon is D2's real `Server` on a real Unix socket; launchd is the fake `Processes`. Time moves
/// only by the fake clock.
#[cfg(not(target_arch = "wasm32"))]
mod desktop_shell {
    use std::future::Future;
    use std::path::{Path, PathBuf};
    use std::pin::pin;
    use std::sync::Arc;
    use std::task::Poll;

    use serde_json::json;
    use tend_app::desktop::daemon::{Unreached, connect};
    use tend_serve::{BuildId, Server, Snapshot, Speakers};
    use tend_supervise::{Daemon, Health, POLL, STARTUP, Supervisor};
    use tend_wire::next::SessionId;
    use tend_world::{Bytes, Exit, FakeWorld, Files, Install, Output, Script};
    use tokio::sync::watch;
    use tokio::task::JoinHandle;

    const BUILD: &str = "b-2026.10.29";
    const OTHER: &str = "b-2026.10.01";
    const LAUNCHCTL: &str = "/bin/launchctl";
    const CREDENTIAL: &str = "c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1";

    struct NoSessions;

    impl Speakers for NoSessions {
        fn speaker(&self, _credential: &str) -> Option<SessionId> {
            None
        }
    }

    struct Setup {
        fw: FakeWorld,
        install: Install,
        sup: Supervisor,
        _dir: tempfile::TempDir,
    }

    fn launchctl_answers(fw: &FakeWorld, code: i32, stderr: &str) {
        fw.processes.script(LAUNCHCTL, Script::Ends(Output { exit: Exit::Code(code), stdout: Bytes::new(), stderr: Bytes::from(stderr.as_bytes().to_vec()) }));
    }

    fn setup() -> Setup {
        let dir = tempfile::tempdir().unwrap();
        let install = Install::under(dir.path());
        let daemon = Daemon {
            program: PathBuf::from("/Applications/Tend.app/Contents/MacOS/tend-daemon"),
            args: vec!["serve".to_owned()],
            build: BUILD.to_owned(),
            agents: dir.path().join("LaunchAgents"),
            domain: "gui/501".to_owned(),
        };
        let fw = FakeWorld::new();
        launchctl_answers(&fw, 0, "");
        let sup = Supervisor::new(install.clone(), daemon, fw.world.clone());
        Setup { fw, install, sup, _dir: dir }
    }

    fn build(text: &str) -> BuildId {
        text.parse().unwrap()
    }

    /// D2's daemon on a socket, taking `CREDENTIAL` from the app, until it drops (its socket file stays).
    struct Serving {
        task: JoinHandle<()>,
        _board: watch::Sender<Snapshot>,
    }

    impl Drop for Serving {
        fn drop(&mut self) {
            self.task.abort();
        }
    }

    impl Serving {
        /// The daemon dies and its listener is gone; the socket file stays behind.
        async fn stop(mut self) {
            self.task.abort();
            let _ = (&mut self.task).await;
        }
    }

    /// Waits until the daemon on `socket` takes connections.
    async fn listening(socket: &Path) {
        while tokio::net::UnixStream::connect(socket).await.is_err() {
            tokio::task::yield_now().await;
        }
    }

    fn serve(socket: &Path, build_id: &str) -> Serving {
        let mut server = Server::new(build(build_id), CREDENTIAL.to_owned(), Arc::new(NoSessions));
        let (board, watching) = watch::channel(Snapshot { revision: 1, stations: json!([]) });
        server.stream(watching);
        let socket = socket.to_path_buf();
        let task = tokio::spawn(async move {
            let _ = server.serve(&socket).await;
        });
        Serving { task, _board: board }
    }

    async fn write_credential(files: Arc<dyn Files>, at: PathBuf) {
        files.create_dir_all(at.parent().unwrap()).await.unwrap();
        files.write_private(&at, Bytes::from(CREDENTIAL.as_bytes().to_vec())).await.unwrap();
    }

    fn kickstarted(fw: &FakeWorld) -> bool {
        fw.processes.ran().iter().any(|cmd| cmd.program == Path::new(LAUNCHCTL) && cmd.args.iter().any(|arg| arg == "kickstart"))
    }

    fn launchd_asked(fw: &FakeWorld) -> bool {
        fw.processes.ran().iter().any(|cmd| cmd.program == Path::new(LAUNCHCTL))
    }

    fn words<T>(reached: &Result<T, Unreached>) -> String {
        reached.as_ref().map_or_else(ToString::to_string, |_| "a client".to_owned())
    }

    fn listens(socket: &Path) -> bool {
        std::os::unix::net::UnixStream::connect(socket).is_ok()
    }

    /// Polls `fut` to completion, letting real socket work run between polls and moving the fake
    /// clock by `POLL` at a time, never further than twice `STARTUP`. `tick` runs between polls.
    /// Once a daemon listens on `socket`, the clock moves once more, when N1 sleeps, to wake its
    /// poll, and then stands still: the health read that follows never races its own deadline.
    async fn drive<T>(fw: &FakeWorld, socket: &Path, fut: impl Future<Output = T>, mut tick: impl FnMut()) -> T {
        let mut fut = pin!(fut);
        let ticks = 2 * STARTUP.as_millis() / POLL.as_millis();
        for _ in 0..ticks {
            for _ in 0..256 {
                if let Poll::Ready(value) = futures::poll!(fut.as_mut()) {
                    return value;
                }
                tick();
                if listens(socket) {
                    return woken_once(fw, fut).await;
                }
                tokio::task::yield_now().await;
            }
            fw.clock.advance(POLL);
        }
        panic!("connect was still waiting at twice STARTUP");
    }

    async fn woken_once<T>(fw: &FakeWorld, mut fut: std::pin::Pin<&mut impl Future<Output = T>>) -> T {
        loop {
            if let Poll::Ready(value) = futures::poll!(fut.as_mut()) {
                return value;
            }
            if fw.clock.sleeping() > 0 {
                fw.clock.advance(POLL);
                return fut.await;
            }
            tokio::task::yield_now().await;
        }
    }

    #[test]
    fn connect_can_run_on_the_apps_tasks() {
        fn send<T: Send>(_: &T) {}
        let s = setup();
        let files = s.fw.world.files.clone();
        let connecting = connect(&s.sup, &s.install, files.as_ref(), build(BUILD));
        send(&connecting);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_daemon_of_the_apps_build_is_joined_through_ensure_and_its_client_reaches_it() {
        let s = setup();
        let _daemon = serve(&s.install.socket, BUILD);
        listening(&s.install.socket).await;
        write_credential(s.fw.world.files.clone(), s.install.app_credential()).await;
        let health = s.sup.health();

        let reached = connect(&s.sup, &s.install, s.fw.world.files.as_ref(), build(BUILD)).await;

        let (client, _checked) = reached.unwrap_or_else(|why| panic!("connect refused a daemon of the app's build: {why}"));
        let mut board = client.board().await.expect("the client connect answers carries the app's credential");
        board.next().await.unwrap();
        assert_eq!(board.build_id(), Some(&build(BUILD)));
        assert_eq!(*health.borrow(), Health::Ready, "connect asks N1, so N1's health reads the daemon it joined");
        assert!(!launchd_asked(&s.fw), "joining a running daemon of the app's build never touches launchd");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_credential_is_read_after_ensure_starts_the_daemon_that_writes_it() {
        // At a first launch the credential is not there until the daemon N1 starts writes it.
        let s = setup();
        let mut started: Option<Serving> = None;
        let fw = &s.fw;

        let reached = drive(fw, &s.install.socket, connect(&s.sup, &s.install, fw.world.files.as_ref(), build(BUILD)), || {
            if started.is_none() && kickstarted(fw) {
                futures::executor::block_on(write_credential(fw.world.files.clone(), s.install.app_credential()));
                started = Some(serve(&s.install.socket, BUILD));
            }
        })
        .await;

        assert!(reached.is_ok(), "connect read the credential before N1 had started the daemon: {}", words(&reached));
        assert_eq!(*s.sup.health().borrow(), Health::Ready);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_daemon_n1_cannot_bring_up_reads_as_n1s_fault_in_n1s_words() {
        let s = setup();
        launchctl_answers(&s.fw, 5, "Bootstrap failed: 5: Input/output error");
        write_credential(s.fw.world.files.clone(), s.install.app_credential()).await;

        let reached = drive(&s.fw, &s.install.socket, connect(&s.sup, &s.install, s.fw.world.files.as_ref(), build(BUILD)), || {}).await;

        let line = words(&reached);
        let Err(Unreached::Down(fault)) = reached else {
            panic!("a daemon launchd will not start must read as N1's Down, got {line}");
        };
        assert_eq!(*s.sup.health().borrow(), Health::Down(fault.clone()), "A6 shows the fault N1's health holds, not one of its own");
        assert!(line.contains(&fault.to_string()), "the line A6 shows carries N1's words: {line}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_hello_naming_another_build_than_the_apps_is_skew() {
        // N1 joined the daemon by its health; the stream's hello is what A6 compares with the app's
        // own build. Here they differ, as after a swap behind ensure's back.
        let s = setup();
        let _daemon = serve(&s.install.socket, BUILD);
        listening(&s.install.socket).await;
        write_credential(s.fw.world.files.clone(), s.install.app_credential()).await;

        let reached = connect(&s.sup, &s.install, s.fw.world.files.as_ref(), build(OTHER)).await;

        assert!(matches!(reached, Err(Unreached::Skew { .. })), "got {}", words(&reached));
        assert!(!kickstarted(&s.fw), "skew is A6's warning; the daemon N1 joined is not replaced behind the person's back");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn connect_again_after_the_daemon_died_has_n1_start_it_again() {
        // A6 re-ensures when its stream ends; the dead daemon's socket file stays behind.
        let s = setup();
        write_credential(s.fw.world.files.clone(), s.install.app_credential()).await;
        let first = serve(&s.install.socket, BUILD);
        listening(&s.install.socket).await;
        let reached = connect(&s.sup, &s.install, s.fw.world.files.as_ref(), build(BUILD)).await;
        assert!(reached.is_ok(), "{}", words(&reached));
        first.stop().await;

        let mut restarted: Option<Serving> = None;
        let fw = &s.fw;
        let again = drive(fw, &s.install.socket, connect(&s.sup, &s.install, fw.world.files.as_ref(), build(BUILD)), || {
            if restarted.is_none() && kickstarted(fw) {
                let _ = std::fs::remove_file(&s.install.socket);
                restarted = Some(serve(&s.install.socket, BUILD));
            }
        })
        .await;

        assert!(again.is_ok(), "{}", words(&again));
        assert!(kickstarted(&s.fw));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn no_credential_once_the_daemon_is_up_reads_as_credential_not_as_n1s_fault() {
        let s = setup();
        let _daemon = serve(&s.install.socket, BUILD);
        listening(&s.install.socket).await;

        let reached = connect(&s.sup, &s.install, s.fw.world.files.as_ref(), build(BUILD)).await;

        assert!(matches!(reached, Err(Unreached::Credential { .. })), "got {}", words(&reached));
        assert_eq!(*s.sup.health().borrow(), Health::Ready, "the daemon is up; only the app's credential is missing");
    }

    // Step 2, second round: `connect` now answers `(Client, BoardStream)`, the stream the hello was read from.

    #[tokio::test(flavor = "multi_thread")]
    async fn the_stream_connect_answers_already_holds_the_first_board_and_the_apps_build_and_carries_the_next() {
        let s = setup();
        let daemon = serve(&s.install.socket, BUILD);
        listening(&s.install.socket).await;
        write_credential(s.fw.world.files.clone(), s.install.app_credential()).await;

        let reached = connect(&s.sup, &s.install, s.fw.world.files.as_ref(), build(BUILD)).await;

        let (_client, mut checked) = reached.unwrap_or_else(|why| panic!("connect refused a daemon of the app's build: {why}"));
        assert_eq!(checked.build_id(), Some(&build(BUILD)), "the stream handed back is the one whose hello was checked");
        assert_eq!(checked.latest().map(|board| board.revision), Some(1), "its first board is there before any next()");
        daemon._board.send_replace(Snapshot { revision: 2, stations: json!([]) });
        let next = checked.next().await.unwrap().map(|board| board.revision);
        assert_eq!(next, Some(2), "the checked stream is live, not a closed probe");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn skew_names_the_apps_build_and_the_build_the_daemons_hello_named() {
        let s = setup();
        let _daemon = serve(&s.install.socket, BUILD);
        listening(&s.install.socket).await;
        write_credential(s.fw.world.files.clone(), s.install.app_credential()).await;

        let reached = connect(&s.sup, &s.install, s.fw.world.files.as_ref(), build(OTHER)).await;

        let line = words(&reached);
        let Err(Unreached::Skew { app, daemon }) = reached else {
            panic!("expected Skew, got {line}");
        };
        assert_eq!((app, daemon), (build(OTHER), build(BUILD)));
        assert_eq!(*s.sup.health().borrow(), Health::Ready, "skew is A6's warning; N1's health still reads the daemon as up");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_credential_that_is_not_text_reads_as_credential_not_as_n1s_fault() {
        let s = setup();
        let _daemon = serve(&s.install.socket, BUILD);
        listening(&s.install.socket).await;
        let files = s.fw.world.files.clone();
        let at = s.install.app_credential();
        files.create_dir_all(at.parent().unwrap()).await.unwrap();
        files.write_private(&at, Bytes::from(vec![0xff, 0xfe, 0x41])).await.unwrap();

        let reached = connect(&s.sup, &s.install, s.fw.world.files.as_ref(), build(BUILD)).await;

        assert!(matches!(reached, Err(Unreached::Credential(_))), "got {}", words(&reached));
        assert_eq!(*s.sup.health().borrow(), Health::Ready);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_credential_the_daemon_refuses_reads_as_stream_and_leaves_n1_ready() {
        let s = setup();
        let _daemon = serve(&s.install.socket, BUILD);
        listening(&s.install.socket).await;
        let files = s.fw.world.files.clone();
        let at = s.install.app_credential();
        files.create_dir_all(at.parent().unwrap()).await.unwrap();
        files.write_private(&at, Bytes::from(b"not-the-daemons-credential".to_vec())).await.unwrap();

        let reached = connect(&s.sup, &s.install, s.fw.world.files.as_ref(), build(BUILD)).await;

        assert!(matches!(reached, Err(Unreached::Stream(_))), "got {}", words(&reached));
        assert_eq!(*s.sup.health().borrow(), Health::Ready, "a refused bearer is the stream's, never N1's Down");
        assert!(!launchd_asked(&s.fw), "a refused credential never restarts the daemon");
    }
}

/// K4's edge into A17 `take-over`: the N4 adapter (R1's) fills A17's `Attaches` port from
/// `tend_attach::attach`. What N4's side needs from the port, from A17's card and K3's ledger alone:
/// input reaches the adapter in the order made, leaving the terminal ends the input (the adapter's
/// `detach`) while the screen still runs, the daemon closing the screen ends the take over, and a
/// fault reaches the person in N4's words as they are.
mod take_over {
    use std::cell::RefCell;

    use futures::channel::{mpsc, oneshot};
    use futures::executor::block_on;
    use futures::{FutureExt, StreamExt};
    use tend_app::catalog::conversation::composer::Call;
    use tend_app::catalog::terminal::{Attached, Attaches, Input, Keys, Taking, take_over};
    use tend_view::SessionId;

    fn session() -> SessionId {
        "s-bold-finch".parse().unwrap()
    }

    /// The N4 adapter as A17 sees it: whatever `attach` answered, once.
    struct Adapter {
        answer: RefCell<Option<Result<Attached, String>>>,
    }

    impl Attaches for Adapter {
        fn attach<'a>(&'a self, _session: &'a SessionId) -> Call<'a, Attached> {
            let answer = self.answer.borrow_mut().take().unwrap();
            Box::pin(async move { answer })
        }
    }

    /// The daemon's side of an attachment: a screen it holds open until the test closes it, and the
    /// input the adapter would drain into N4's `Keys::send`/`resize`.
    struct Daemon {
        screen: mpsc::UnboundedSender<Vec<u8>>,
        input: mpsc::UnboundedReceiver<Input>,
    }

    fn attached() -> (Adapter, Daemon) {
        let (screen, printed) = mpsc::unbounded();
        let (sent, input) = mpsc::unbounded();
        let adapter = Adapter { answer: RefCell::new(Some(Ok(Attached { screen: printed.boxed_local(), input: sent }))) };
        (adapter, Daemon { screen, input })
    }

    /// Where a take over stood, without the `Keys` an attached one carries.
    #[derive(Debug, PartialEq)]
    enum Stood {
        Attaching,
        Attached,
        Ended,
        Refused(String),
    }

    /// Runs a take over beside `daemon`, which gets the only `Keys` the person holds once attached.
    fn run(adapter: &Adapter, daemon: impl AsyncFnOnce(Keys)) -> (Vec<Stood>, Vec<Vec<u8>>) {
        let (hand, keys) = oneshot::channel();
        let mut stood = Vec::new();
        let mut shown = Vec::new();
        let session = session();
        let taking = async {
            let mut hand = Some(hand);
            let mut set = |now| {
                stood.push(match now {
                    Taking::Attaching => Stood::Attaching,
                    Taking::Attached(keys) => {
                        hand.take().unwrap().send(keys).unwrap();
                        Stood::Attached
                    }
                    Taking::Ended => Stood::Ended,
                    Taking::Refused(why) => Stood::Refused(why),
                });
            };
            take_over(adapter, &session, &mut set, async |bytes| shown.push(bytes)).await;
        };
        let side = async move {
            if let Ok(keys) = keys.await {
                daemon(keys).await;
            }
        };
        block_on(futures::future::join(taking, side));
        (stood, shown)
    }

    #[test]
    fn keys_and_resizes_reach_the_attach_adapter_in_the_order_the_person_made_them() {
        let (adapter, Daemon { screen, input }) = attached();
        let mut got = Vec::new();
        run(&adapter, async |keys| {
            assert!(keys.send(Input::Resize { cols: 80, rows: 24 }));
            assert!(keys.send(Input::Keys(b"ls".to_vec())));
            assert!(keys.send(Input::Resize { cols: 120, rows: 40 }));
            assert!(keys.send(Input::Keys(b"\r".to_vec())));
            drop(keys);
            got = input.collect::<Vec<_>>().await;
            drop(screen);
        });
        assert_eq!(
            got,
            vec![Input::Resize { cols: 80, rows: 24 }, Input::Keys(b"ls".to_vec()), Input::Resize { cols: 120, rows: 40 }, Input::Keys(b"\r".to_vec()),]
        );
    }

    #[test]
    fn leaving_the_terminal_ends_the_input_while_the_daemon_still_holds_the_screen_open() {
        let (adapter, Daemon { screen, mut input }) = attached();
        let mut detached = false;
        run(&adapter, async |keys| {
            drop(keys);
            detached = input.next().now_or_never() == Some(None);
            drop(screen);
        });
        assert!(detached, "the last Keys dropped must end the input, so the adapter calls N4's detach");
    }

    #[test]
    fn what_the_daemon_prints_is_shown_in_order_and_its_close_ends_the_take_over() {
        let (adapter, Daemon { screen, input }) = attached();
        let (stood, shown) = run(&adapter, async |_keys| {
            screen.unbounded_send(b"$ ".to_vec()).unwrap();
            screen.unbounded_send(b"ls\r\n".to_vec()).unwrap();
            drop(screen);
            drop(input);
        });
        assert_eq!(shown, vec![b"$ ".to_vec(), b"ls\r\n".to_vec()]);
        assert_eq!(stood, vec![Stood::Attached, Stood::Ended]);
    }

    #[test]
    fn an_attach_fault_reaches_the_person_in_the_adapters_words_as_they_are() {
        let words = "the daemon refused the attachment: not the app's credential";
        let adapter = Adapter { answer: RefCell::new(Some(Err(words.to_owned()))) };
        let (stood, shown) = run(&adapter, async |_keys| {});
        assert_eq!(stood, vec![Stood::Refused(words.to_owned())]);
        assert!(shown.is_empty());
    }

    #[test]
    fn keys_sent_after_the_adapter_lets_go_do_not_read_as_delivered() {
        let (adapter, Daemon { screen, input }) = attached();
        let mut sent = true;
        run(&adapter, async |keys| {
            drop(input);
            sent = keys.send(Input::Keys(b"x".to_vec()));
            drop(screen);
        });
        assert!(!sent, "once N4's stream is gone the person's keys must not read as delivered");
    }
}
