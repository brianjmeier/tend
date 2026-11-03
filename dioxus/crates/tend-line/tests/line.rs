#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;
use std::time::Duration;

use futures::stream::BoxStream;
use futures::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tend_line::seal::{HomeSeal, Opener, Plain, Sealer, decode_plain, encode_chunk, encode_control};
use tend_line::{Deadlines, Dial, FakeRelay, Frame, Heartbeat, Line, LineConfig, LineFault, Request, Socket, WebSocketDial};
use tend_wire::next::LinkState;
use tend_world::{Bytes, Clock, FakeWorld, SeededRandom};

const NEAR: &str = "ws://192.168.1.20:7777/line";
const RELAY: &str = "wss://relay.tend.dev/line/home-1";

/// The home's end of one sealed socket, as the home's gateway would hold it.
struct HomeEnd {
    socket: Socket,
    sealer: Sealer,
    opener: Opener,
    /// Text frames the phone sent the relay: its acks.
    acks: Vec<Value>,
}

impl HomeEnd {
    async fn welcome(mut socket: Socket, seal: &HomeSeal) -> HomeEnd {
        let Some(Frame::Binary(hello)) = socket.recv.next().await else { panic!("no hello") };
        let (welcome, sealer, opener) = seal.welcome(&hello, &SeededRandom::new(11)).unwrap();
        socket.send.send(Frame::Binary(welcome.into())).await.unwrap();
        HomeEnd { socket, sealer, opener, acks: Vec::new() }
    }

    /// The next control the phone sent, its acks set aside.
    async fn heard(&mut self) -> Value {
        loop {
            match self.socket.recv.next().await.expect("the phone hung up") {
                Frame::Binary(sealed) => {
                    let plain = self.opener.open(&sealed).unwrap();
                    let Some(Plain::Control(text)) = decode_plain(&plain) else { panic!("not a control") };
                    return serde_json::from_str(text).unwrap();
                }
                Frame::Text(ack) => self.acks.push(serde_json::from_str(&ack).unwrap()),
                other => panic!("the home heard {other:?}"),
            }
        }
    }

    async fn say(&mut self, plain: Vec<u8>) {
        let sealed = self.sealer.seal(&plain).unwrap();
        self.socket.send.send(Frame::Binary(sealed.into())).await.unwrap();
    }

    async fn control(&mut self, control: Value) {
        self.say(encode_control(&control.to_string())).await;
    }

    async fn answer(&mut self, id: &Value, status: u16, body: &[u8]) {
        self.control(json!({ "t": "res", "id": id, "status": status, "headers": { "content-type": "text/plain" } })).await;
        self.say(encode_chunk(u32::try_from(id.as_u64().unwrap()).unwrap(), body)).await;
        self.control(json!({ "t": "end", "id": id })).await;
    }
}

struct Bench {
    w: FakeWorld,
    relay: FakeRelay,
    homes: BoxStream<'static, Socket>,
    seal: HomeSeal,
}

fn bench() -> Bench {
    let relay = FakeRelay::default();
    let homes = relay.homes();
    Bench { w: FakeWorld::new(), relay, homes, seal: HomeSeal::new(&SeededRandom::new(2)) }
}

impl Bench {
    fn config(&self, doors: &[&str]) -> LineConfig {
        LineConfig {
            doors: doors.iter().map(|door| (*door).to_owned()).collect(),
            fingerprint: self.seal.fingerprint(),
            dial: Arc::new(self.relay.clone()),
            heartbeat: Heartbeat::STANDARD,
            deadlines: Deadlines::STANDARD,
        }
    }

    /// Opens a line through the relay with the home welcoming it.
    async fn open(&mut self) -> (Line, HomeEnd) {
        let opening = Line::open(self.config(&[RELAY]), &self.w.world);
        let (line, home) = tokio::join!(opening, async { HomeEnd::welcome(self.homes.next().await.unwrap(), &self.seal).await });
        (line.unwrap(), home)
    }

    /// Moves time on a heartbeat at a time, letting the line answer each beat as time would.
    async fn pass(&self, by: Duration) {
        let mut left = by;
        while !left.is_zero() {
            let step = left.min(Heartbeat::STANDARD.every);
            self.w.clock.advance(step);
            settle().await;
            left -= step;
        }
    }
}

/// Lets every task the last step woke run until each waits again.
async fn settle() {
    for _ in 0..64 {
        tokio::task::yield_now().await;
    }
}

/// Sends one more request and returns the next control the home hears, which comes before it
/// answers: nothing else the phone sent sits between.
async fn heard_next(line: &Line, home: &mut HomeEnd) -> Value {
    tokio::select! {
        _ = line.request(get("/v1/next")) => panic!("the home never answered"),
        next = home.heard() => next,
    }
}

fn get(path: &str) -> Request {
    Request { method: "GET".into(), path: path.into(), headers: vec![("Accept".into(), "text/plain".into())], body: None }
}

#[tokio::test]
async fn the_line_seals_through_the_first_door_that_welcomes_and_is_connected() {
    let mut b = bench();
    b.relay.refuse(NEAR);
    let opening = Line::open(b.config(&[NEAR, RELAY]), &b.w.world);
    let (line, _home) = tokio::join!(opening, async { HomeEnd::welcome(b.homes.next().await.unwrap(), &b.seal).await });

    assert_eq!(b.relay.dialed(), vec![NEAR.to_owned(), RELAY.to_owned()]);
    assert_eq!(*line.unwrap().state().borrow(), LinkState::Connected);
}

#[tokio::test]
async fn a_line_no_door_welcomes_does_not_open_and_names_the_last_doors_fault() {
    let b = bench();
    b.relay.refuse(RELAY);

    let opened = Line::open(b.config(&[RELAY]), &b.w.world).await;

    assert!(matches!(opened, Err(LineFault::Dial(why)) if why.contains("refused")));
}

#[tokio::test]
async fn a_home_that_never_welcomes_fails_the_open_once_the_handshake_wait_has_passed() {
    let mut b = bench();
    let (cfg, w) = (b.config(&[RELAY]), b.w.world.clone());
    let opening = tokio::spawn(async move { Line::open(cfg, &w).await.err() });
    let _silent = b.homes.next().await.unwrap();

    b.pass(Deadlines::STANDARD.handshake).await;

    assert!(matches!(opening.await.unwrap(), Some(LineFault::Dial(why)) if why.contains("in time")));
}

#[tokio::test]
async fn a_close_before_the_welcome_is_a_plain_drop_whatever_its_code() {
    let mut b = bench();
    let opening = Line::open(b.config(&[RELAY]), &b.w.world);
    let refusing = async {
        let mut home = b.homes.next().await.unwrap();
        home.send.send(Frame::Close(tend_line::SEAL_REFUSED, "this phone is not paired".into())).await.unwrap();
        home
    };

    let (opened, _home) = tokio::join!(opening, refusing);

    assert!(matches!(opened.err(), Some(LineFault::Closed { code: tend_line::SEAL_REFUSED, .. })));
}

// traces: N2 keep "Only a refusal sealed by the home signs a line out"
#[tokio::test]
async fn only_a_refusal_sealed_by_the_home_signs_the_line_out_and_its_words_are_the_ones_shown() {
    let mut b = bench();
    let (line, mut home) = b.open().await;

    home.control(json!({ "t": "refused", "reason": "this phone was signed out at home" })).await;
    home.socket.send.send(Frame::Close(tend_line::SEAL_REFUSED, "words the relay could have forged".into())).await.unwrap();
    settle().await;
    let next = line.request(get("/v1/health")).await;

    assert_eq!(*line.state().borrow(), LinkState::SignedOut);
    assert_eq!(next.err(), Some(LineFault::Refused("this phone was signed out at home".into())));
    assert_eq!(b.relay.dialed().len(), 1, "a signed-out line does not redial");
}

// traces: N2 keep "any unsealed close (whatever its code or words, since the relay can forge them) is a plain drop that reconnects"
#[tokio::test]
async fn an_unsealed_close_with_the_refusal_code_is_a_plain_drop_that_reconnects() {
    let mut b = bench();
    let (line, mut home) = b.open().await;
    let went_down = b.w.clock.wall();

    home.socket.send.send(Frame::Close(tend_line::SEAL_REFUSED, "this device was revoked".into())).await.unwrap();
    settle().await;
    let down = line.state().borrow().clone();
    let (answer, _home) = tokio::join!(line.request(get("/v1/health")), async {
        let mut home = HomeEnd::welcome(b.homes.next().await.unwrap(), &b.seal).await;
        let request = home.heard().await;
        home.answer(&request["id"], 200, b"ok").await;
        home
    });

    assert_eq!(down, LinkState::Down { since: went_down });
    assert_eq!(answer.unwrap().status, 200);
    assert_eq!(*line.state().borrow(), LinkState::Connected);
}

#[tokio::test]
async fn a_request_rides_the_line_sealed_and_its_answer_streams_back_in_chunks() {
    let mut b = bench();
    let (line, mut home) = b.open().await;
    let posted = Request { method: "POST".into(), path: "/v1/rpc/stations.load".into(), headers: vec![], body: Some(Bytes::from_static(b"{}")) };

    let (answer, ()) = tokio::join!(line.request(posted), async {
        let request = home.heard().await;
        assert_eq!(request["t"], "req");
        assert_eq!(request["method"], "POST");
        assert_eq!(request["path"], "/v1/rpc/stations.load");
        assert_eq!(request["body"], "e30=");
        home.control(json!({ "t": "res", "id": request["id"], "status": 201, "headers": { "content-type": "application/json" } })).await;
        let id = u32::try_from(request["id"].as_u64().unwrap()).unwrap();
        home.say(encode_chunk(id, b"{\"ok\"")).await;
        home.say(encode_chunk(id, b":true}")).await;
        home.control(json!({ "t": "end", "id": id })).await;
    });
    let mut answer = answer.unwrap();
    let mut body = Vec::new();
    while let Some(chunk) = answer.body.next().await {
        body.extend_from_slice(&chunk.unwrap());
    }

    assert_eq!(answer.status, 201);
    assert_eq!(answer.headers, vec![("content-type".to_owned(), "application/json".to_owned())]);
    assert_eq!(body, b"{\"ok\":true}");
}

#[tokio::test]
async fn request_headers_ride_lowercased() {
    let mut b = bench();
    let (line, mut home) = b.open().await;

    let _pending = tokio::spawn(async move { line.request(get("/v1/health")).await.map(|answer| answer.status) });

    assert_eq!(home.heard().await["headers"], json!({ "accept": "text/plain" }));
}

#[tokio::test]
async fn a_pong_after_missed_pings_is_connected_again_and_silence_is_slow_then_down() {
    let mut b = bench();
    let (line, mut home) = b.open().await;
    let state = line.state();
    b.pass(Heartbeat::STANDARD.every).await;
    b.relay.silence();

    b.pass(Heartbeat::STANDARD.every).await;
    b.pass(Heartbeat::STANDARD.every).await;
    let slow = state.borrow().clone();
    b.relay.answer();
    b.pass(Heartbeat::STANDARD.every).await;
    let back = state.borrow().clone();
    b.relay.silence();
    let waiting = tokio::spawn(async move {
        let answered = line.request(get("/v1/board")).await;
        (answered.map(|answer| answer.status), line)
    });
    let _request = home.heard().await;
    for _ in 0..5 {
        b.pass(Heartbeat::STANDARD.every).await;
    }

    assert_eq!(slow, LinkState::Slow);
    assert_eq!(back, LinkState::Connected);
    assert_eq!(*state.borrow(), LinkState::Down { since: b.w.clock.wall() });
    let (answered, _line) = waiting.await.unwrap();
    assert!(matches!(answered, Err(LineFault::Closed { code: tend_line::SILENT, .. })), "{answered:?}");
}

#[tokio::test]
async fn a_door_that_never_pongs_is_not_declared_silent() {
    let mut b = bench();
    b.relay.silence();
    let (line, _home) = b.open().await;

    for _ in 0..10 {
        b.pass(Heartbeat::STANDARD.every).await;
    }

    assert_eq!(*line.state().borrow(), LinkState::Connected);
}

#[tokio::test]
async fn a_line_the_home_hung_up_is_down_and_redials_on_the_next_request() {
    let mut b = bench();
    let (line, home) = b.open().await;
    let went_down = b.w.clock.wall();
    drop(home);
    settle().await;
    let down = line.state().borrow().clone();
    b.pass(Duration::from_secs(30)).await;

    let (answer, _home) = tokio::join!(line.request(get("/v1/health")), async {
        let mut home = HomeEnd::welcome(b.homes.next().await.unwrap(), &b.seal).await;
        let request = home.heard().await;
        home.answer(&request["id"], 200, b"ok").await;
        home
    });

    assert_eq!(down, LinkState::Down { since: went_down });
    assert_eq!(answer.unwrap().status, 200);
    assert_eq!(*line.state().borrow(), LinkState::Connected);
    assert_eq!(b.relay.dialed().len(), 2);
}

#[tokio::test]
async fn a_head_that_does_not_come_in_time_is_a_timeout_and_the_home_is_told_to_stop() {
    let mut b = bench();
    let (line, mut home) = b.open().await;
    let line = Arc::new(line);
    let waiting = tokio::spawn({
        let line = line.clone();
        async move { line.request(get("/v1/board")).await.err() }
    });
    let request = home.heard().await;

    b.pass(Deadlines::STANDARD.head).await;

    assert_eq!(waiting.await.unwrap(), Some(LineFault::Timeout { what: "the answer's head" }));
    assert_eq!(home.heard().await, json!({ "t": "abort", "id": request["id"] }));
}

#[test]
fn every_wait_on_the_home_has_a_deadline_and_the_parked_call_names_its_own() {
    let d = Deadlines::STANDARD;
    assert_eq!(d.head_for("GET", "/v1/board/stream", 0), Duration::from_secs(30));
    assert_eq!(d.head_for("POST", "/v1/rpc/stations.load", 512), Duration::from_secs(30));
    assert_eq!(d.head_for("POST", "/v1/rpc/sessions.await?x=1", 64), Duration::from_secs(2 * 60 * 60 + 60));
    assert_eq!(d.head_for("POST", "/v1/rpc/sessions.prompt", 64), Duration::from_secs(10 * 60 + 10));
    assert_eq!(d.head_for("POST", "/v1/rpc/actions.workers.replyToWorker", 64), Duration::from_secs(12 * 60 + 20));
    assert_eq!(d.head_for("GET", "/v1/rpc/actions.workers.replyToWorker", 0), Duration::from_secs(30));
    assert_eq!(d.head_for("POST", "/v1/rpc/machines.upload.append", 6 * 1024 * 1024), Duration::from_secs(30 + 60 + 12));
    assert_eq!(d.head_for("POST", "/v1/rpc/machines.upload.append", 6 * 1024 * 1024 + 1), Duration::from_secs(30 + 60 + 14));
    assert_eq!(d.head_for("GET", "/v1/rpc/machines.upload.append", 16 * 1024 * 1024), Duration::from_secs(30));
    assert_eq!(d.body_idle, Duration::from_secs(300));
    assert_eq!(d.handshake, Duration::from_secs(10));
}

#[tokio::test]
async fn a_body_silent_past_its_idle_wait_is_a_timeout_and_the_home_is_told_to_stop() {
    let mut b = bench();
    let (line, mut home) = b.open().await;

    let (answer, request) = tokio::join!(line.request(get("/v1/board/stream")), async {
        let request = home.heard().await;
        home.control(json!({ "t": "res", "id": request["id"], "status": 200, "headers": {} })).await;
        request
    });
    let mut answer = answer.unwrap();
    let reading = tokio::spawn(async move { answer.body.next().await });
    settle().await;
    b.pass(Deadlines::STANDARD.body_idle).await;

    assert_eq!(reading.await.unwrap().unwrap().err(), Some(LineFault::Timeout { what: "the answer's body went silent" }));
    assert_eq!(home.heard().await, json!({ "t": "abort", "id": request["id"] }));
}

#[tokio::test]
async fn a_body_dropped_before_its_end_tells_the_home_to_stop_and_one_read_to_its_end_does_not() {
    let mut b = bench();
    let (line, mut home) = b.open().await;

    let (dropped, first) = tokio::join!(line.request(get("/v1/board/stream")), async {
        let request = home.heard().await;
        home.control(json!({ "t": "res", "id": request["id"], "status": 200, "headers": {} })).await;
        request
    });
    drop(dropped.unwrap());
    let stop = home.heard().await;
    let (read, ()) = tokio::join!(line.request(get("/v1/health")), async {
        let request = home.heard().await;
        home.answer(&request["id"], 200, b"ok").await;
    });
    let mut read = read.unwrap();
    while read.body.next().await.is_some() {}
    drop(read);
    let next = heard_next(&line, &mut home).await;

    assert_eq!(stop, json!({ "t": "abort", "id": first["id"] }));
    assert_eq!(next["t"], "req", "no abort came between");
}

#[tokio::test]
async fn a_door_that_stops_reading_ends_the_line_after_the_missed_ping_window() {
    let mut b = bench();
    let (line, _home) = b.open().await;
    let line = Arc::new(line);
    let state = line.state();
    let requests: Vec<_> = (0..400)
        .map(|_| {
            let line = line.clone();
            tokio::spawn(async move { line.request(get("/v1/board")).await.map(|answer| answer.status) })
        })
        .collect();
    settle().await;
    let window = Heartbeat::STANDARD.every * Heartbeat::STANDARD.misses;

    b.pass(window - Heartbeat::STANDARD.every).await;
    let inside = state.borrow().clone();
    b.pass(Heartbeat::STANDARD.every).await;

    assert!(!matches!(inside, LinkState::Down { .. }), "{inside:?}");
    assert_eq!(*state.borrow(), LinkState::Down { since: b.w.clock.wall() });
    for request in requests {
        let answered = request.await.unwrap();
        assert!(matches!(answered, Err(LineFault::Closed { code: tend_line::SILENT, .. })), "{answered:?}");
    }
}

#[tokio::test]
async fn a_dropped_bodys_stop_reaches_the_home_before_the_request_sent_after_it() {
    let mut b = bench();
    let (line, mut home) = b.open().await;
    let (dropped, first) = tokio::join!(line.request(get("/v1/board/stream")), async {
        let request = home.heard().await;
        home.control(json!({ "t": "res", "id": request["id"], "status": 200, "headers": {} })).await;
        request
    });

    drop(dropped.unwrap());
    let next = heard_next(&line, &mut home).await;

    assert_eq!(next, json!({ "t": "abort", "id": first["id"] }));
}

#[tokio::test]
async fn a_request_larger_than_the_seal_carries_is_refused_and_the_line_stays_up() {
    let mut b = bench();
    let (line, mut home) = b.open().await;
    let huge = Request { body: Some(Bytes::from(vec![0u8; tend_line::seal::SEAL_FRAME_BOUND])), ..get("/v1/rpc/machines.upload.append") };

    let refused = line.request(huge).await.err();
    let next = heard_next(&line, &mut home).await;

    assert_eq!(refused, Some(LineFault::Seal(tend_line::seal::SealBroken("a request larger than the seal carries".into()))));
    assert_eq!(next["path"], "/v1/next");
    assert_eq!(*line.state().borrow(), LinkState::Connected);
}

#[tokio::test]
async fn an_answer_the_home_aborts_is_aborted() {
    let mut b = bench();
    let (line, mut home) = b.open().await;

    let (answer, ()) = tokio::join!(line.request(get("/v1/board")), async {
        let request = home.heard().await;
        home.control(json!({ "t": "abort", "id": request["id"] })).await;
    });

    assert_eq!(answer.err(), Some(LineFault::Aborted));
}

#[tokio::test]
async fn a_frame_that_does_not_open_ends_the_line_as_a_broken_seal() {
    let mut b = bench();
    let (line, mut home) = b.open().await;

    let (answer, ()) = tokio::join!(line.request(get("/v1/board")), async {
        let _request = home.heard().await;
        home.socket.send.send(Frame::Binary(Bytes::from_static(b"not sealed by the home at all"))).await.unwrap();
    });

    let answer = answer.err();
    assert!(matches!(answer, Some(LineFault::Closed { code: tend_line::SEAL_BROKEN, .. })), "{answer:?}");
}

#[tokio::test]
async fn what_the_phone_reads_it_acknowledges_to_the_relay() {
    let mut b = bench();
    let (line, mut home) = b.open().await;
    let big = vec![b'x'; 70 * 1024];

    let (answer, ()) = tokio::join!(line.request(get("/v1/big")), async {
        let request = home.heard().await;
        home.answer(&request["id"], 200, &big).await;
    });
    let mut answer = answer.unwrap();
    while answer.body.next().await.is_some() {}
    let next = heard_next(&line, &mut home).await;

    assert_eq!(next["t"], "req");
    assert_eq!(home.acks.len(), 1);
    assert_eq!(home.acks[0]["t"], "ack");
    assert!(home.acks[0]["bytes"].as_u64().unwrap() >= 70 * 1024);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_app_client_reaches_its_home_through_the_bridge_as_it_reaches_a_daemon() {
    let mut b = bench();
    let (line, mut home) = b.open().await;
    let dir = tempfile::tempdir().unwrap();
    let at = dir.path().join("home.sock");
    let _bridge = tend_line::bridge(Arc::new(line), &at).unwrap();
    let health = br#"{"protocolVersion":1,"daemonInstanceId":"one","buildId":"0.2.0","status":"ready"}"#;

    let client = tend_client::Client::new(&at);
    let (answered, ()) = tokio::join!(client.health(), async {
        let request = home.heard().await;
        assert_eq!(request["path"], "/v1/health");
        home.answer(&request["id"], 200, health).await;
    });

    assert_eq!(answered.unwrap().build_id, "0.2.0");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_bridge_answers_a_line_that_cannot_reach_its_home_as_a_bad_gateway() {
    let mut b = bench();
    let (line, home) = b.open().await;
    let dir = tempfile::tempdir().unwrap();
    let at = dir.path().join("home.sock");
    let _bridge = tend_line::bridge(Arc::new(line), &at).unwrap();
    b.relay.refuse(RELAY);
    drop(home);

    let answered = tend_client::Client::new(&at).health().await;

    assert!(answered.unwrap_err().to_string().contains("502"), "the bridge says the line is down");
}

/// A home on a real loopback WebSocket, sealed the same way.
#[tokio::test(flavor = "multi_thread")]
async fn the_real_websocket_carries_a_sealed_request_and_its_answer() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}/line", listener.local_addr().unwrap());
    let seal = HomeSeal::new(&SeededRandom::new(2));
    let fingerprint = seal.fingerprint();
    tokio::spawn(async move {
        let (tcp, _) = listener.accept().await.unwrap();
        let ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
        let (mut sink, stream) = ws.split();
        let (send, mut outgoing) = futures::channel::mpsc::channel::<Frame>(8);
        tokio::spawn(async move {
            while let Some(Frame::Binary(bytes)) = outgoing.next().await {
                sink.send(tokio_tungstenite::tungstenite::Message::Binary(bytes)).await.unwrap();
            }
        });
        let recv = stream
            .filter_map(|message| async move {
                match message.ok()? {
                    tokio_tungstenite::tungstenite::Message::Binary(bytes) => Some(Frame::Binary(bytes)),
                    _ => None,
                }
            })
            .boxed();
        let mut home = HomeEnd::welcome(Socket { send, recv }, &seal).await;
        let request = home.heard().await;
        home.answer(&request["id"], 200, b"over the wire").await;
        std::future::pending::<()>().await;
    });
    let w = FakeWorld::new();
    let cfg = LineConfig { doors: vec![url], fingerprint, dial: Arc::new(WebSocketDial), heartbeat: Heartbeat::STANDARD, deadlines: Deadlines::STANDARD };

    let line = Line::open(cfg, &w.world).await.unwrap();
    let mut answer = line.request(get("/v1/health")).await.unwrap();

    assert_eq!(answer.status, 200);
    assert_eq!(&answer.body.next().await.unwrap().unwrap()[..], b"over the wire");
    assert!(WebSocketDial.dial("ws://127.0.0.1:1/none").await.is_err());
}
