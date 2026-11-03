//! K4's side of N2 -> D17, D17 -> A22 and D17 -> A23: what the phone's line, its pairing and its
//! runtime need from the home's gateway, met through N2's `Line` over N2's `FakeRelay`.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;

use futures::StreamExt;
use serde_json::{Value, json};
use tend_line::{Deadlines, FakeRelay, Heartbeat, Line, LineConfig, LineFault, Request};
use tend_phone::{Daemon, DeviceId, Gateway, IN_FLIGHT, SIGNED_OUT};
use tend_serve::{BuildId, Server, Snapshot, Speakers};
use tend_wire::r#gen::host;
use tend_wire::r#gen::types::{Empty, HostReleaseInput};
use tend_wire::next::{LinkState, SessionId};
use tend_world::{Bytes, FakeWorld};
use tokio::sync::watch;
use tokio::task::JoinHandle;

const APP: &str = "b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1";
const DOOR: &str = "wss://relay.test/home";

struct NoSessions;

impl Speakers for NoSessions {
    fn speaker(&self, _: &str) -> Option<SessionId> {
        None
    }
}

struct Home {
    _dir: tempfile::TempDir,
    _board: watch::Sender<Snapshot>,
    gateway: Gateway,
    relay: FakeRelay,
    tasks: Vec<JoinHandle<()>>,
}

impl Drop for Home {
    fn drop(&mut self) {
        self.tasks.iter().for_each(JoinHandle::abort);
    }
}

async fn home_with(stations: Value) -> Home {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("daemon.sock");
    let (board, watching) = watch::channel(Snapshot { revision: 1, stations });
    let mut server = Server::new(BuildId::from_static("build-k4"), APP.to_owned(), Arc::new(NoSessions));
    server.stream(watching);
    server.handle::<host::Release>(|_: HostReleaseInput| async { Ok(Empty {}) });
    let at = socket.clone();
    let serving = tokio::spawn(async move { server.serve(&at).await.unwrap() });
    while tokio::net::UnixStream::connect(&socket).await.is_err() {
        tokio::task::yield_now().await;
    }
    let fake = FakeWorld::new();
    let state = Arc::new(tend_state::Writer::open(std::path::Path::new("/state"), &fake.world).await.unwrap().0);
    let gateway = Gateway::open(fake.world.clone(), Daemon { socket, app: APP.to_owned() }, 7521, state).await;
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
    Home { _dir: dir, _board: board, gateway, relay, tasks: vec![serving, answering] }
}

async fn home() -> Home {
    home_with(json!([])).await
}

impl Home {
    async fn line(&self) -> Line {
        let phone = FakeWorld::new();
        let cfg = LineConfig {
            doors: vec![DOOR.to_owned()],
            fingerprint: self.gateway.status().fingerprint.unwrap(),
            dial: Arc::new(self.relay.clone()),
            heartbeat: Heartbeat::STANDARD,
            deadlines: Deadlines::STANDARD,
        };
        Line::open(cfg, &phone.world).await.unwrap()
    }

    async fn paired(&self) -> (Arc<Line>, String) {
        let line = Arc::new(self.line().await);
        let code = self.gateway.show_code().code.unwrap().code;
        let body = Bytes::from(json!({ "code": code, "name": "Pixel" }).to_string());
        let pair = Request { method: "POST".into(), path: "/v1/pair".into(), headers: Vec::new(), body: Some(body) };
        let (status, answer) = read(&line, pair).await;
        assert_eq!(status, 200, "{answer}");
        assert!(answer["deviceId"].is_string(), "{answer}");
        (line, answer["credential"].as_str().unwrap().to_owned())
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

fn release_as(bearer: &str) -> Request {
    Request {
        method: "POST".into(),
        path: "/v1/rpc/host.release".into(),
        headers: vec![("authorization".into(), format!("Bearer {bearer}"))],
        body: Some(Bytes::from(json!({ "stationId": "home" }).to_string())),
    }
}

fn board_as(bearer: &str) -> Request {
    Request { method: "GET".into(), path: "/v1/board/stream".into(), headers: vec![("authorization".into(), format!("Bearer {bearer}"))], body: None }
}

fn health() -> Request {
    Request { method: "GET".into(), path: "/v1/health".into(), headers: Vec::new(), body: None }
}

// traces: N2 keep "the words shown come only from the sealed refusal"
#[tokio::test]
async fn a_phone_revoked_on_the_line_it_paired_over_is_signed_out_in_the_homes_sealed_words() {
    let home = home().await;
    let (line, _credential) = home.paired().await;
    let device = home.gateway.status().devices.remove(0).id;

    home.gateway.revoke(&DeviceId::new(device)).await;
    let after = line.request(health()).await.err();

    assert_eq!(after, Some(LineFault::Refused(SIGNED_OUT.to_owned())));
    assert_eq!(*line.state().borrow(), LinkState::SignedOut);
}

#[tokio::test]
async fn a_phone_that_just_paired_is_listed_connected() {
    let home = home().await;
    let (_line, _credential) = home.paired().await;

    assert!(home.gateway.status().devices[0].connected);
}

#[tokio::test]
async fn rekeying_drops_an_open_line_without_signing_it_out() {
    let home = home().await;
    let (line, credential) = home.paired().await;
    assert_eq!(read(&line, release_as(&credential)).await.0, 200);

    home.gateway.rekey().await.unwrap();
    line.state().wait_for(|state| matches!(state, LinkState::Down { .. })).await.unwrap();

    assert_ne!(*line.state().borrow(), LinkState::SignedOut);
}

#[tokio::test]
async fn a_paired_phone_stays_paired_when_access_is_turned_off_and_on_again() {
    let home = home().await;
    let (line, credential) = home.paired().await;
    home.gateway.configure(false).await.unwrap();
    line.state().wait_for(|state| matches!(state, LinkState::Down { .. })).await.unwrap();

    home.gateway.configure(true).await.unwrap();
    let (status, _) = read(&line, release_as(&credential)).await;

    assert_eq!(status, 200);
    assert_eq!(*line.state().borrow(), LinkState::Connected);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn answers_the_phone_dropped_free_their_flights_for_the_next_requests() {
    let home = home().await;
    let (line, credential) = home.paired().await;
    let mut open = Vec::new();
    for _ in 0..IN_FLIGHT {
        let answer = line.request(board_as(&credential)).await.unwrap();
        assert_eq!(answer.status, 200);
        open.push(answer);
    }

    drop(open);
    let mut again = Vec::new();
    for _ in 0..IN_FLIGHT {
        again.push(line.request(board_as(&credential)).await.unwrap().status);
    }

    assert_eq!(again, vec![200; IN_FLIGHT]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_answer_read_to_its_end_frees_its_flight_for_the_next_request() {
    let home = home().await;
    let (line, credential) = home.paired().await;
    let mut open = Vec::new();
    for _ in 1..IN_FLIGHT {
        open.push(line.request(board_as(&credential)).await.unwrap());
    }

    let mut last = Vec::new();
    for _ in 0..200 {
        last.push(read(&line, release_as(&credential)).await.0);
    }

    assert_eq!(last, vec![200; 200]);
}

#[tokio::test]
async fn a_board_larger_than_a_chunk_reaches_the_phone_whole() {
    let blob = "k".repeat(300 * 1024);
    let home = home_with(json!([{ "id": "big", "blob": blob }])).await;
    let (line, credential) = home.paired().await;

    let mut answer = line.request(board_as(&credential)).await.unwrap();
    let mut held = Vec::new();
    let snapshot = loop {
        if let Some(end) = held.iter().position(|byte| *byte == b'\n') {
            let event: Value = serde_json::from_slice(&held.drain(..=end).collect::<Vec<u8>>()).unwrap();
            if event.get("snapshot").is_some() {
                break event;
            }
        } else {
            held.extend_from_slice(&answer.body.next().await.unwrap().unwrap());
        }
    };

    assert_eq!(snapshot["snapshot"]["stations"][0]["blob"].as_str().map(str::len), Some(300 * 1024));
}
