//! K9's edge onto N2: D17 (the phone gateway) is the home end of this line. These tests stand a home
//! up from what N2 hands D17 (`seal::HomeSeal`, the plain frames, `FakeRelay::homes`, the close
//! codes) and the relay wire the TS home speaks (`req` with a base64 `body`, `res`, chunks, `end`,
//! `abort`), and check the phone's `Line` against it.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::stream::BoxStream;
use futures::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tend_line::seal::{HomeSeal, Opener, Plain, Sealer, decode_plain, encode_chunk, encode_control};
use tend_line::{Deadlines, FakeRelay, Frame, Heartbeat, Line, LineConfig, LineFault, Request, SEAL_REFUSED, Socket, bridge};
use tend_wire::next::LinkState;
use tend_world::{Bytes, FakeWorld, SeededRandom, World};
use tokio::sync::watch;

const DOOR: &str = "wss://relay.test/home/edge";

struct Home {
    socket: Socket,
    sealer: Sealer,
    opener: Opener,
}

impl Home {
    /// Takes the next socket the relay hands the home and answers its hello as D17 will.
    async fn accept(homes: &mut BoxStream<'static, Socket>, seal: &HomeSeal) -> Option<Home> {
        let mut socket = homes.next().await?;
        let hello = loop {
            match socket.recv.next().await? {
                Frame::Binary(hello) => break hello,
                _ => continue,
            }
        };
        match seal.welcome(&hello, &SeededRandom::new(11)) {
            Ok((welcome, sealer, opener)) => {
                socket.send.send(Frame::Binary(Bytes::from(welcome))).await.ok()?;
                Some(Home { socket, sealer, opener })
            }
            Err(_) => {
                let _ = socket.send.send(Frame::Close(SEAL_REFUSED, "not a device this home knows".to_owned())).await;
                None
            }
        }
    }

    /// The next control the phone sealed, skipping what the relay itself is told (acks, pings).
    async fn control(&mut self) -> Value {
        loop {
            let Some(frame) = self.socket.recv.next().await else { panic!("the phone's socket ended before a control") };
            let Frame::Binary(sealed) = frame else { continue };
            let plain = self.opener.open(&sealed).unwrap();
            if let Some(Plain::Control(text)) = decode_plain(&plain) {
                return serde_json::from_str(text).unwrap();
            }
        }
    }

    async fn send_control(&mut self, control: Value) {
        let sealed = self.sealer.seal(&encode_control(&control.to_string())).unwrap();
        self.socket.send.send(Frame::Binary(Bytes::from(sealed))).await.unwrap();
    }

    async fn send_chunk(&mut self, id: u32, data: &[u8]) {
        let sealed = self.sealer.seal(&encode_chunk(id, data)).unwrap();
        self.socket.send.send(Frame::Binary(Bytes::from(sealed))).await.unwrap();
    }

    async fn close(&mut self, code: u16, reason: &str) {
        self.socket.send.send(Frame::Close(code, reason.to_owned())).await.unwrap();
    }
}

fn config(relay: &FakeRelay, fingerprint: String) -> LineConfig {
    LineConfig { doors: vec![DOOR.to_owned()], fingerprint, dial: Arc::new(relay.clone()), heartbeat: Heartbeat::STANDARD, deadlines: Deadlines::STANDARD }
}

fn get(path: &str) -> Request {
    Request { method: "GET".to_owned(), path: path.to_owned(), headers: vec![("accept".to_owned(), "application/json".to_owned())], body: None }
}

/// A phone line opened against a home sealed with `seal`; the home is answered by `serve`.
async fn open_with<F, Fut>(world: &World, seal: HomeSeal, serve: F) -> (Line, tokio::task::JoinHandle<()>)
where
    F: FnOnce(Home) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = ()> + Send + 'static,
{
    let relay = FakeRelay::default();
    let mut homes = relay.homes();
    let fingerprint = seal.fingerprint();
    let home = tokio::spawn(async move {
        if let Some(home) = Home::accept(&mut homes, &seal).await {
            serve(home).await;
        }
    });
    let line = Line::open(config(&relay, fingerprint), world).await.unwrap();
    (line, home)
}

fn home_seal() -> HomeSeal {
    HomeSeal::new(&SeededRandom::new(3))
}

async fn body_of(answer: &mut tend_line::Answer) -> Result<Vec<u8>, LineFault> {
    let mut body = Vec::new();
    while let Some(chunk) = answer.body.next().await {
        body.extend_from_slice(&chunk?);
    }
    Ok(body)
}

#[tokio::test]
async fn an_open_line_says_connected_in_c2s_link_state_the_one_d10_and_the_app_read() {
    let w = FakeWorld::new();
    let (line, _home) = open_with(&w.world, home_seal(), |home| async move {
        let _held = home;
        std::future::pending::<()>().await;
    })
    .await;

    let state: watch::Receiver<LinkState> = line.state();

    assert_eq!(*state.borrow(), LinkState::Connected);
}

#[tokio::test]
async fn a_home_answers_a_request_with_a_head_chunks_and_end_and_the_phone_reads_them_whole() {
    let w = FakeWorld::new();
    let (seen_tx, seen_rx) = tokio::sync::oneshot::channel();
    let (line, _home) = open_with(&w.world, home_seal(), |mut home| async move {
        let req = home.control().await;
        let id = req["id"].as_u64().unwrap();
        home.send_control(json!({"t": "res", "id": id, "status": 200, "headers": {"content-type": "application/json"}})).await;
        home.send_chunk(u32::try_from(id).unwrap(), b"{\"build\":").await;
        home.send_chunk(u32::try_from(id).unwrap(), b"\"b-1\"}").await;
        home.send_control(json!({"t": "end", "id": id})).await;
        let _ = seen_tx.send(req);
        std::future::pending::<()>().await;
    })
    .await;

    let mut answer = line.request(get("/v1/health")).await.unwrap();
    let body = body_of(&mut answer).await.unwrap();
    let req = seen_rx.await.unwrap();

    assert_eq!(req["t"], "req");
    assert_eq!(req["method"], "GET");
    assert_eq!(req["path"], "/v1/health");
    assert_eq!(req["headers"]["accept"], "application/json");
    assert_eq!(answer.status, 200);
    assert!(answer.headers.iter().any(|(name, value)| name.eq_ignore_ascii_case("content-type") && value == "application/json"));
    assert_eq!(body, b"{\"build\":\"b-1\"}");
}

#[tokio::test]
async fn a_request_body_reaches_the_home_as_base64_in_the_req_control_as_the_ts_home_reads_it() {
    let w = FakeWorld::new();
    let (seen_tx, seen_rx) = tokio::sync::oneshot::channel();
    let (line, _home) = open_with(&w.world, home_seal(), |mut home| async move {
        let req = home.control().await;
        let id = req["id"].clone();
        home.send_control(json!({"t": "res", "id": id, "status": 204, "headers": {}})).await;
        home.send_control(json!({"t": "end", "id": id})).await;
        let _ = seen_tx.send(req);
        std::future::pending::<()>().await;
    })
    .await;

    let sent = Request {
        method: "POST".to_owned(),
        path: "/v1/rpc/sessions.send".to_owned(),
        headers: vec![("content-type".to_owned(), "application/json".to_owned())],
        body: Some(Bytes::from_static(b"{\"text\":\"hi\"}")),
    };
    let answer = line.request(sent).await.unwrap();
    let req = seen_rx.await.unwrap();

    assert_eq!(answer.status, 204);
    assert_eq!(req["method"], "POST");
    let body = STANDARD.decode(req["body"].as_str().unwrap()).unwrap();
    assert_eq!(body, b"{\"text\":\"hi\"}");
}

#[tokio::test]
async fn the_homes_abort_ends_the_phones_answer_as_aborted_not_as_a_short_body() {
    let w = FakeWorld::new();
    let (line, _home) = open_with(&w.world, home_seal(), |mut home| async move {
        let req = home.control().await;
        let id = req["id"].as_u64().unwrap();
        home.send_control(json!({"t": "res", "id": id, "status": 200, "headers": {}})).await;
        home.send_chunk(u32::try_from(id).unwrap(), b"partial").await;
        home.send_control(json!({"t": "abort", "id": id})).await;
        std::future::pending::<()>().await;
    })
    .await;

    let mut answer = line.request(get("/v1/board/stream")).await.unwrap();

    assert_eq!(body_of(&mut answer).await, Err(LineFault::Aborted));
}

#[tokio::test]
async fn a_phone_that_drops_an_answer_tells_the_home_to_abort_that_request() {
    let w = FakeWorld::new();
    let (seen_tx, seen_rx) = tokio::sync::oneshot::channel();
    let (line, _home) = open_with(&w.world, home_seal(), |mut home| async move {
        let req = home.control().await;
        let id = req["id"].clone();
        home.send_control(json!({"t": "res", "id": id, "status": 200, "headers": {}})).await;
        let next = home.control().await;
        let _ = seen_tx.send((id, next));
        std::future::pending::<()>().await;
    })
    .await;

    let answer = line.request(get("/v1/board/stream")).await.unwrap();
    drop(answer);
    let (id, next) = seen_rx.await.unwrap();

    assert_eq!(next, json!({"t": "abort", "id": id}));
}

#[tokio::test]
async fn a_home_that_refuses_the_phone_sealed_then_closes_leaves_it_signed_out_to_pair_again() {
    let w = FakeWorld::new();
    let (line, _home) = open_with(&w.world, home_seal(), |mut home| async move {
        home.send_control(serde_json::json!({ "t": "refused", "reason": "this device was revoked" })).await;
        home.close(SEAL_REFUSED, "this device was revoked").await;
        std::future::pending::<()>().await;
    })
    .await;

    let mut state = line.state();
    let seen = state.wait_for(|s| *s != LinkState::Connected).await.unwrap().clone();

    assert_eq!(seen, LinkState::SignedOut);
}

#[tokio::test]
async fn a_phone_pinned_to_another_homes_fingerprint_never_opens() {
    let w = FakeWorld::new();
    let relay = FakeRelay::default();
    let mut homes = relay.homes();
    let other = HomeSeal::new(&SeededRandom::new(99)).fingerprint();
    let seal = home_seal();
    let _home = tokio::spawn(async move {
        let _ = Home::accept(&mut homes, &seal).await;
    });

    let opened = Line::open(config(&relay, other), &w.world).await;

    assert!(opened.is_err(), "a line opened to a home it was not paired with");
}

#[tokio::test]
async fn the_phone_apps_client_reads_the_homes_health_through_the_bridge_as_d2_serves_it() {
    let w = FakeWorld::new();
    let (line, _home) = open_with(&w.world, home_seal(), |mut home| async move {
        loop {
            let req = home.control().await;
            if req["t"] != "req" {
                continue;
            }
            let id = req["id"].as_u64().unwrap();
            assert_eq!(req["path"], "/v1/health");
            let health = json!({"status": "ok", "protocolVersion": 1, "daemonInstanceId": "b-1", "buildId": "b-1"}).to_string();
            home.send_control(json!({"t": "res", "id": id, "status": 200, "headers": {"content-type": "application/json"}})).await;
            home.send_chunk(u32::try_from(id).unwrap(), health.as_bytes()).await;
            home.send_control(json!({"t": "end", "id": id})).await;
        }
    })
    .await;
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("phone.sock");
    let _bridge = bridge(Arc::new(line), &socket).unwrap();

    let health = tend_client::Client::new(&socket).health().await.unwrap();

    assert_eq!(health.build_id, "b-1");
}

/// Answers every request this home is sent with an empty 200, as D17's door will for a health read.
async fn answer_every_request(mut home: Home) {
    loop {
        let req = home.control().await;
        if req["t"] != "req" {
            continue;
        }
        let id = req["id"].clone();
        home.send_control(json!({"t": "res", "id": id, "status": 200, "headers": {}})).await;
        home.send_control(json!({"t": "end", "id": id})).await;
    }
}

#[tokio::test]
async fn an_unsealed_close_with_the_refusal_code_is_a_drop_and_the_next_request_redials() {
    let w = FakeWorld::new();
    let relay = FakeRelay::default();
    let mut homes = relay.homes();
    let seal = home_seal();
    let fingerprint = seal.fingerprint();
    let _home = tokio::spawn(async move {
        let mut first = Home::accept(&mut homes, &seal).await.unwrap();
        // The relay can forge a close's code and words; only the home's sealed refusal signs out.
        first.close(SEAL_REFUSED, "this device was revoked").await;
        let second = Home::accept(&mut homes, &seal).await.unwrap();
        answer_every_request(second).await;
    });
    let line = Line::open(config(&relay, fingerprint), &w.world).await.unwrap();
    let mut state = line.state();

    let dropped = state.wait_for(|s| *s != LinkState::Connected).await.unwrap().clone();
    let answer = line.request(get("/v1/health")).await;

    assert!(matches!(dropped, LinkState::Down { .. }), "an unsealed close read as {dropped:?}");
    assert_eq!(answer.map(|a| a.status), Ok(200));
}

#[tokio::test]
async fn a_request_cut_off_by_an_unsealed_close_never_shows_the_closes_words() {
    let w = FakeWorld::new();
    let (line, _home) = open_with(&w.world, home_seal(), |mut home| async move {
        let _asked = home.control().await;
        home.close(SEAL_REFUSED, "this device was revoked").await;
        std::future::pending::<()>().await;
    })
    .await;

    let answer = line.request(get("/v1/health")).await;

    let fault = answer.err().expect("a request answered after its line was closed");
    assert!(!fault.to_string().contains("revoked"), "the phone shows words a relay could forge: {fault}");
}

#[tokio::test]
async fn a_signed_out_phone_answers_the_sealed_refusals_words_never_the_closes_and_never_redials() {
    let w = FakeWorld::new();
    let relay = FakeRelay::default();
    let mut homes = relay.homes();
    let seal = home_seal();
    let fingerprint = seal.fingerprint();
    let reached = Arc::new(AtomicUsize::new(0));
    let _home = tokio::spawn({
        let reached = reached.clone();
        async move {
            let mut first = Home::accept(&mut homes, &seal).await.unwrap();
            reached.fetch_add(1, Ordering::SeqCst);
            first.send_control(json!({"t": "refused", "reason": "this device was revoked"})).await;
            first.close(SEAL_REFUSED, "words a relay could have forged").await;
            while let Some(later) = Home::accept(&mut homes, &seal).await {
                reached.fetch_add(1, Ordering::SeqCst);
                tokio::spawn(answer_every_request(later));
            }
        }
    });
    let line = Line::open(config(&relay, fingerprint), &w.world).await.unwrap();
    let mut state = line.state();
    state.wait_for(|s| *s == LinkState::SignedOut).await.unwrap();

    let answer = line.request(get("/v1/health")).await;

    match answer {
        Err(LineFault::Refused(reason)) => assert_eq!(reason, "this device was revoked"),
        Err(other) => panic!("a signed-out line answered {other:?}"),
        Ok(answer) => panic!("a signed-out line redialed and was answered {}", answer.status),
    }
    assert_eq!(reached.load(Ordering::SeqCst), 1, "a signed-out line dialed the home again");
}
