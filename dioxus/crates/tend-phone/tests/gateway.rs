//! The gateway as a phone meets it: N2's `Line` through N2's in-process relay, sealed end to end,
//! onto D17's door, whose paired requests reach D2 served for real on a temp socket.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tend_client::{Client, ClientError};
use tend_line::seal::{HomeSeal, Opener, PhoneHello, Plain, Sealer, decode_plain, encode_control};
use tend_line::{Bridge, Deadlines, Dial, FakeRelay, Frame, Heartbeat, Line, LineConfig, LineFault, Request, Socket, bridge};
use tend_phone::{Daemon, DeviceId, Gateway, IN_FLIGHT, PairOffer, SIGNED_OUT};
use tend_serve::{BuildId, Server, Snapshot, Speakers};
use tend_wire::r#gen::host;
use tend_wire::r#gen::types::{Empty, HostReleaseInput};
use tend_wire::next::{Answer, LinkState, RefusalKind, SessionId};
use tend_world::{Bytes, FakeWorld, SeededRandom};
use tokio::sync::watch;
use tokio::task::JoinHandle;

const BUILD: &str = "build-7";
const APP: &str = "a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0";
const DOOR: &str = "wss://relay.test/home";

struct NoSessions;

impl Speakers for NoSessions {
    fn speaker(&self, _: &str) -> Option<SessionId> {
        None
    }
}

/// The home: its daemon served on a temp socket, its gateway on, and every pipe the relay opens
/// answered by the gateway's door.
struct Home {
    dir: tempfile::TempDir,
    fake: FakeWorld,
    gateway: Gateway,
    state: Arc<tend_state::Writer>,
    relay: FakeRelay,
    board: watch::Sender<Snapshot>,
    release: watch::Sender<bool>,
    entered: watch::Receiver<usize>,
    tasks: Vec<JoinHandle<()>>,
}

impl Drop for Home {
    fn drop(&mut self) {
        self.tasks.iter().for_each(JoinHandle::abort);
    }
}

fn board(revision: u64) -> Snapshot {
    Snapshot { revision, stations: json!([]) }
}

/// A daemon whose `host.release` answers the person's app only; when `held`, only once `release` opens.
async fn home_holding(held: bool) -> Home {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("daemon.sock");
    let (board_sender, watching) = watch::channel(board(3));
    let release = watch::Sender::new(false);
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(NoSessions));
    server.stream(watching);
    let (entering, entered) = watch::channel(0);
    let opened = release.subscribe();
    server.handle::<host::Release>(move |_: HostReleaseInput| {
        let mut opened = opened.clone();
        entering.send_modify(|count| *count += 1);
        async move {
            if held {
                let _ = opened.wait_for(|open| *open).await;
            }
            Ok(Empty {})
        }
    });
    let at = socket.clone();
    let serving = tokio::spawn(async move { server.serve(&at).await.unwrap() });
    while tokio::net::UnixStream::connect(&socket).await.is_err() {
        tokio::task::yield_now().await;
    }
    let fake = FakeWorld::new();
    let state = Arc::new(tend_state::Writer::open(std::path::Path::new("/state"), &fake.world).await.unwrap().0);
    let gateway = Gateway::open(fake.world.clone(), Daemon { socket, app: APP.to_owned() }, 7520, state.clone()).await;
    gateway.configure(true).await.unwrap();
    let relay = FakeRelay::default();
    let mut homes = relay.homes();
    let doors = gateway.clone();
    let answering = tokio::spawn(async move {
        while let Some(socket) = homes.next().await {
            let door = doors.clone();
            tokio::spawn(async move { door.door(socket).await });
        }
    });
    Home { dir, fake, gateway, state, relay, board: board_sender, release, entered, tasks: vec![serving, answering] }
}

async fn home() -> Home {
    home_holding(false).await
}

impl Home {
    fn fingerprint(&self) -> String {
        self.gateway.status().fingerprint.unwrap()
    }

    /// A phone's line to this home, on its own world.
    async fn line(&self) -> Result<Line, LineFault> {
        self.line_to(self.fingerprint()).await
    }

    async fn line_to(&self, fingerprint: String) -> Result<Line, LineFault> {
        let phone = FakeWorld::new();
        let cfg = LineConfig {
            doors: vec![DOOR.to_owned()],
            fingerprint,
            dial: Arc::new(self.relay.clone()),
            heartbeat: Heartbeat::STANDARD,
            deadlines: Deadlines::STANDARD,
        };
        Line::open(cfg, &phone.world).await
    }

    fn code(&self) -> String {
        self.gateway.show_code().code.unwrap().code
    }

    /// Pairs a phone over its own line and hands back the line and its credential.
    async fn paired(&self) -> (Arc<Line>, String) {
        let line = Arc::new(self.line().await.unwrap());
        let code = self.code();
        let (status, answer) = offer(&line, &code, "Pixel").await;
        assert_eq!(status, 200, "{answer}");
        (line, answer["credential"].as_str().unwrap().to_owned())
    }

    fn bridged(&self, line: Arc<Line>, name: &str) -> (Bridge, PathBuf) {
        let at = self.dir.path().join(name);
        (bridge(line, &at).unwrap(), at)
    }
}

async fn read(line: &Line, r: Request) -> (u16, Value) {
    let mut answer = line.request(r).await.unwrap();
    let mut body = Vec::new();
    while let Some(chunk) = answer.body.next().await {
        body.extend_from_slice(&chunk.unwrap());
    }
    (answer.status, serde_json::from_slice(&body).unwrap_or(Value::Null))
}

async fn offer(line: &Line, code: &str, name: &str) -> (u16, Value) {
    let body = Bytes::from(json!({ "code": code, "name": name }).to_string());
    read(line, Request { method: "POST".into(), path: "/v1/pair".into(), headers: Vec::new(), body: Some(body) }).await
}

fn release_as(bearer: &str) -> Request {
    let body = Bytes::from(json!({ "stationId": "home" }).to_string());
    Request {
        method: "POST".into(),
        path: "/v1/rpc/host.release".into(),
        headers: vec![("authorization".into(), format!("Bearer {bearer}"))],
        body: Some(body),
    }
}

async fn signed_out(line: &Line) {
    line.state().wait_for(|state| *state == LinkState::SignedOut).await.unwrap();
}

/// A phone speaking the sealed pipe by hand, so a test picks every request's id.
struct RawPhone {
    socket: Socket,
    sealer: Sealer,
    opener: Opener,
}

impl RawPhone {
    async fn open(home: &Home) -> RawPhone {
        let phone = FakeWorld::new();
        let mut socket = home.relay.dial(DOOR).await.unwrap();
        let hello = PhoneHello::new(&home.fingerprint(), phone.world.random.as_ref()).unwrap();
        socket.send.send(Frame::Binary(Bytes::copy_from_slice(hello.hello()))).await.unwrap();
        let Some(Frame::Binary(welcome)) = socket.recv.next().await else { panic!("the home sent no welcome") };
        let (sealer, opener) = hello.finish(&welcome).unwrap();
        RawPhone { socket, sealer, opener }
    }

    /// Asks `host.release` as request `id`, carrying `bearer` when one is given.
    async fn release(&mut self, id: u32, bearer: Option<&str>) {
        let headers = bearer.map_or_else(|| json!({}), |bearer| json!({ "authorization": format!("Bearer {bearer}") }));
        let body = STANDARD.encode(json!({ "stationId": "home" }).to_string());
        let control = json!({ "t": "req", "id": id, "method": "POST", "path": "/v1/rpc/host.release", "headers": headers, "body": body });
        let frame = self.sealer.seal(&encode_control(&control.to_string())).unwrap();
        self.socket.send.send(Frame::Binary(frame.into())).await.unwrap();
    }

    /// The next control the home sends, past any body chunk.
    async fn control(&mut self) -> Value {
        loop {
            let Some(Frame::Binary(sealed)) = self.socket.recv.next().await else { panic!("the pipe closed") };
            let plain = self.opener.open(&sealed).unwrap();
            if let Some(Plain::Control(text)) = decode_plain(&plain) {
                return serde_json::from_str(text).unwrap();
            }
        }
    }

    /// The id and status of the next answer the home starts.
    async fn answer(&mut self) -> (u64, u64) {
        loop {
            let control = self.control().await;
            if control["t"] == "res" {
                return (control["id"].as_u64().unwrap(), control["status"].as_u64().unwrap());
            }
        }
    }

    /// Reads on until answer `id` has ended.
    async fn ended(&mut self, id: u32) {
        while self.control().await != json!({ "t": "end", "id": id }) {}
    }
}

#[tokio::test]
async fn a_phone_paired_with_the_code_shown_reaches_the_homes_daemon_as_the_persons_app() {
    let home = home().await;
    let (line, credential) = home.paired().await;
    let (_bridge, at) = home.bridged(line, "phone.sock");
    let phone = Client::for_app(&at, &credential).unwrap();

    assert_eq!(phone.health().await.unwrap().build_id, BUILD);
    assert_eq!(phone.call::<host::Release>(&HostReleaseInput { station_id: "home".into() }).await.unwrap(), Empty {});
}

#[tokio::test]
async fn an_unpaired_phone_reads_the_homes_health_and_is_answered_unpaired_for_anything_else() {
    let home = home().await;
    let line = Arc::new(home.line().await.unwrap());
    let state = line.state();
    let (_bridge, at) = home.bridged(line, "phone.sock");
    let phone = Client::new(&at);

    assert_eq!(phone.health().await.unwrap().build_id, BUILD);
    let refused = phone.call::<host::Release>(&HostReleaseInput { station_id: "home".into() }).await.unwrap_err();
    assert!(matches!(&refused, ClientError::Status(status, words) if status.as_u16() == 401 && words.contains("not paired")), "{refused:?}");
    assert_eq!(*state.borrow(), LinkState::Connected);
}

#[tokio::test]
async fn a_wrong_code_is_refused_and_the_fifth_burns_the_code_shown() {
    let home = home().await;
    let line = home.line().await.unwrap();
    let code = home.code();

    for _ in 1..5 {
        let (status, answer) = offer(&line, "AAAA-AAAA", "Pixel").await;
        assert_eq!((status, answer["error"]["message"].as_str().unwrap()), (403, "That is not the code Tend shows."));
    }
    let (_, burnt) = offer(&line, "AAAA-AAAA", "Pixel").await;
    let (_, after) = offer(&line, &code, "Pixel").await;

    assert_eq!(burnt["error"]["message"], "Too many wrong codes; show a new one on the Mac.");
    assert_eq!(after["error"]["message"], "Tend shows no pairing code now; show one on the Mac.");
    assert!(home.gateway.status().devices.is_empty());
}

#[tokio::test]
async fn a_code_pairs_once_however_it_is_typed() {
    let home = home().await;
    let line = home.line().await.unwrap();
    let typed = home.code().to_lowercase().replace('-', " ");

    let (first, _) = offer(&line, &typed, "Pixel").await;
    let (again, _) = offer(&line, &typed, "Pixel").await;

    assert_eq!((first, again), (200, 403));
    assert_eq!(home.gateway.status().devices.len(), 1);
}

#[tokio::test]
async fn a_code_shown_ten_minutes_ago_no_longer_pairs() {
    let home = home().await;
    let line = home.line().await.unwrap();
    let code = home.code();
    home.fake.clock.advance(Duration::from_secs(10 * 60));

    let (status, answer) = offer(&line, &code, "Pixel").await;

    assert_eq!(status, 403);
    assert_eq!(answer["error"]["message"], "Tend shows no pairing code now; show one on the Mac.");
    assert_eq!(home.gateway.status().code, None);
}

#[tokio::test]
async fn a_phone_pairs_only_with_a_name() {
    let home = home().await;
    let code = home.code();

    let answer = home.gateway.pair(PairOffer { code: code.clone(), name: "  ".into() }).await;

    assert!(matches!(answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid));
    assert!(matches!(home.gateway.pair(PairOffer { code, name: "Pixel".into() }).await, Answer::Done(_)));
}

#[tokio::test]
async fn revoking_a_phone_signs_its_open_line_out_in_the_homes_sealed_words() {
    let home = home().await;
    let (line, credential) = home.paired().await;
    assert_eq!(read(&line, release_as(&credential)).await.0, 200);
    let id = home.gateway.status().devices[0].id.clone();

    assert!(matches!(home.gateway.revoke(&DeviceId::new(id)).await, Answer::Done(_)));
    signed_out(&line).await;

    assert_eq!(line.request(release_as(&credential)).await.err(), Some(LineFault::Refused(SIGNED_OUT.to_owned())));
    assert!(home.gateway.status().devices.is_empty());
}

#[tokio::test]
async fn revoking_a_phone_that_is_not_paired_is_refused_naming_the_paired_ones() {
    let home = home().await;
    home.paired().await;
    let paired = home.gateway.status().devices[0].id.clone();

    let answer = home.gateway.revoke(&DeviceId::new("nobody")).await;

    assert!(matches!(answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Unknown { closest: vec![paired.clone()] }));
}

#[tokio::test]
async fn a_credential_no_phone_holds_signs_the_line_out_sealed() {
    let home = home().await;
    let line = home.line().await.unwrap();

    let refused = line.request(release_as(&"f".repeat(64))).await.err();

    assert_eq!(refused, Some(LineFault::Refused(SIGNED_OUT.to_owned())));
    assert_eq!(*line.state().borrow(), LinkState::SignedOut);
}

#[tokio::test]
async fn a_phone_pinning_another_home_is_dropped_unsealed_and_never_signed_out() {
    let home = home().await;
    let other = HomeSeal::new(&SeededRandom::new(99)).fingerprint();

    let refused = home.line_to(other).await.err().unwrap();

    assert!(!matches!(refused, LineFault::Refused(_)), "{refused:?}");
}

// traces: D17 not "Whole-snapshot restarts"
#[tokio::test]
async fn a_phone_resumes_the_board_from_the_revision_it_holds() {
    let home = home().await;
    let (line, credential) = home.paired().await;
    let feed = Request {
        method: "GET".into(),
        path: "/v1/board/stream?from=3".into(),
        headers: vec![("authorization".into(), format!("Bearer {credential}"))],
        body: None,
    };
    let mut answer = line.request(feed).await.unwrap();
    let mut lines = Vec::new();
    let mut next = async || loop {
        if let Some(end) = lines.iter().position(|byte| *byte == b'\n') {
            return serde_json::from_slice::<Value>(&lines.drain(..=end).collect::<Vec<u8>>()).unwrap();
        }
        lines.extend_from_slice(&answer.body.next().await.unwrap().unwrap());
    };
    assert_eq!(next().await["type"], "hello");

    home.board.send(board(4)).unwrap();

    assert_eq!(next().await["snapshot"]["revision"], 4);
}

#[tokio::test]
async fn turning_phone_access_off_closes_open_lines_without_signing_them_out() {
    let home = home().await;
    let (line, credential) = home.paired().await;
    assert_eq!(read(&line, release_as(&credential)).await.0, 200);

    home.gateway.configure(false).await.unwrap();
    line.state().wait_for(|state| matches!(state, LinkState::Down { .. })).await.unwrap();

    let refused = line.request(release_as(&credential)).await.err().unwrap();
    assert!(!matches!(refused, LineFault::Refused(_)), "{refused:?}");
}

#[tokio::test]
async fn rekeying_forgets_every_phone_and_changes_the_fingerprint() {
    let home = home().await;
    home.paired().await;
    let before = home.fingerprint();

    let status = home.gateway.rekey().await.unwrap();

    assert_ne!(status.fingerprint.unwrap(), before);
    assert!(status.devices.is_empty());
    assert!(home.line_to(before).await.is_err());
}

#[tokio::test]
async fn the_status_lists_each_paired_phone_and_whether_a_line_holds_it() {
    let home = home().await;
    let (line, credential) = home.paired().await;
    assert_eq!(read(&line, release_as(&credential)).await.0, 200);

    let open = home.gateway.status().devices.remove(0);
    drop(line);
    while home.gateway.status().devices[0].connected {
        tokio::task::yield_now().await;
    }

    assert_eq!((open.name.as_str(), open.connected), ("Pixel", true));
    assert_eq!(open.last_seen_at, Some(FakeWorld::START.to_string()));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_phone_past_its_requests_in_flight_is_answered_busy() {
    let home = home_holding(true).await;
    let (line, credential) = home.paired().await;
    let held: Vec<_> = (0..IN_FLIGHT)
        .map(|_| {
            let (line, credential) = (line.clone(), credential.clone());
            tokio::spawn(async move { read(&line, release_as(&credential)).await.0 })
        })
        .collect();
    let mut entered = home.entered.clone();
    entered.wait_for(|count| *count == IN_FLIGHT).await.unwrap();

    let (status, answer) = read(&line, release_as(&credential)).await;

    assert_eq!((status, answer["error"]["code"].as_str()), (503, Some("busy")));
    home.release.send_replace(true);
    for request in held {
        assert_eq!(request.await.unwrap(), 200);
    }
}

#[tokio::test]
async fn a_gateway_that_is_off_opens_no_line() {
    let home = home().await;
    home.gateway.configure(false).await.unwrap();

    assert!(home.line().await.is_err());
}

// traces: D17 keep "a request reusing an id still in flight is refused"
#[tokio::test]
async fn a_request_reusing_an_id_still_in_flight_is_refused_and_the_first_answers_alone() {
    let home = home_holding(true).await;
    let (_line, credential) = home.paired().await;
    let mut phone = RawPhone::open(&home).await;
    phone.release(1, Some(&credential)).await;
    home.entered.clone().wait_for(|count| *count == 1).await.unwrap();

    phone.release(1, Some(&credential)).await;
    phone.release(2, None).await;

    assert_eq!(phone.answer().await, (1, 409));
    assert_eq!(phone.answer().await, (2, 401));
    home.release.send_replace(true);
    assert_eq!(phone.answer().await, (1, 200));
    assert_eq!(*home.entered.borrow(), 1);
}

// traces: D17 keep "a phone resending one id cannot run more than the cap at once"
#[tokio::test]
async fn a_phone_resending_one_id_past_the_cap_runs_it_once() {
    let home = home_holding(true).await;
    let (_line, credential) = home.paired().await;
    let mut phone = RawPhone::open(&home).await;

    for _ in 0..=IN_FLIGHT {
        phone.release(1, Some(&credential)).await;
    }
    phone.release(2, None).await;

    let mut heard = Vec::new();
    for _ in 0..=IN_FLIGHT {
        heard.push(phone.answer().await);
    }
    let mut refused = vec![(1, 409); IN_FLIGHT];
    refused.push((2, 401));
    assert_eq!(heard, refused);
    home.release.send_replace(true);
    assert_eq!(phone.answer().await, (1, 200));
    assert_eq!(*home.entered.borrow(), 1);
}

// traces: D17 keep "a finished answer clears only its own flight"
#[tokio::test]
async fn a_finished_answer_leaves_the_one_still_running_in_flight() {
    let home = home_holding(true).await;
    let (_line, credential) = home.paired().await;
    let mut phone = RawPhone::open(&home).await;
    phone.release(1, Some(&credential)).await;
    home.entered.clone().wait_for(|count| *count == 1).await.unwrap();
    phone.release(2, None).await;
    assert_eq!(phone.answer().await, (2, 401));
    phone.ended(2).await;

    phone.release(1, Some(&credential)).await;
    phone.release(3, None).await;

    assert_eq!(phone.answer().await, (1, 409));
    assert_eq!(phone.answer().await, (3, 401));
}

impl Home {
    /// The next daemon's gateway on this home: this one lets go of the document, and the next opens
    /// it and answers the relay's pipes from here on.
    async fn next_gateway(&mut self) {
        let socket = self.dir.path().join("daemon.sock");
        self.state.let_go();
        let state = Arc::new(tend_state::Writer::open(std::path::Path::new("/state"), &self.fake.world).await.unwrap().0);
        self.gateway = Gateway::open(self.fake.world.clone(), Daemon { socket, app: APP.to_owned() }, 7520, state.clone()).await;
        self.state = state;
        let mut homes = self.relay.homes();
        let doors = self.gateway.clone();
        self.tasks.push(tokio::spawn(async move {
            while let Some(socket) = homes.next().await {
                let door = doors.clone();
                tokio::spawn(async move { door.door(socket).await });
            }
        }));
    }
}

// traces: D17 keep "Access, the seal and the phones are kept across a restart and a handover"
#[tokio::test]
async fn a_phone_paired_before_the_daemon_changed_still_reaches_the_home_and_a_revoked_one_stays_out() {
    let mut home = home().await;
    let (_line, kept) = home.paired().await;
    let kept_phone = home.gateway.status().devices[0].id.clone();
    let (_out_line, out) = home.paired().await;
    let out_phone = home.gateway.status().devices.iter().map(|device| device.id.clone()).find(|id| *id != kept_phone).unwrap();
    home.gateway.revoke(&DeviceId::new(out_phone)).await;
    let pinned = home.fingerprint();

    home.next_gateway().await;

    assert_eq!(home.fingerprint(), pinned, "the next daemon holds another seal");
    assert_eq!(home.gateway.status().devices.iter().map(|device| device.id.clone()).collect::<Vec<_>>(), [kept_phone], "the next daemon lists other phones");
    let line = home.line().await.unwrap();
    let (reached, _) = read(&line, release_as(&kept)).await;
    assert_eq!(reached, 200, "a phone paired before the daemon changed was signed out");
    let line = home.line().await.unwrap();
    assert!(matches!(line.request(release_as(&out)).await.map(|answer| answer.status), Err(_) | Ok(401)), "a revoked phone came back");
}

#[tokio::test]
async fn the_kept_document_holds_a_hash_of_a_phones_credential_never_the_credential() {
    let home = home().await;
    let (_line, credential) = home.paired().await;

    let doc = home.state.watch().borrow().clone();
    let kept = doc.get::<Value>(&tend_state::Key::parse("phones/gateway").unwrap()).unwrap().unwrap();

    assert_eq!(kept["devices"].as_array().unwrap().len(), 1);
    assert!(!kept.to_string().contains(&credential), "the document holds a credential that signs a phone in");
}

#[tokio::test]
async fn a_pairing_the_state_document_refused_pairs_no_phone() {
    let home = home().await;
    let code = home.code();
    home.state.let_go();

    let answer = home.gateway.pair(PairOffer { code, name: "Pixel".to_owned() }).await;

    assert!(matches!(&answer, Answer::Refused(r) if r.kind == RefusalKind::Unreachable), "{answer:?}");
    assert!(home.gateway.status().devices.is_empty());
}
