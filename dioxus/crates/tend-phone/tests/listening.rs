//! The door as a phone dials it: a real WebSocket on a real port, open only while phone access is on.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;

use serde_json::{Value, json};
use tend_line::{Deadlines, Heartbeat, Line, LineConfig, LineFault, Request, WebSocketDial};
use tend_phone::{Daemon, Gateway, Reach};
use tend_wire::r#gen::types::{GatewayLine, GatewayLineKind};
use tend_world::{Bytes, FakeWorld};

const APP: &str = "a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0";

struct Home {
    _dir: tempfile::TempDir,
    world: tend_world::World,
    gateway: Gateway,
    _listening: tend_phone::Listening,
}

async fn home() -> Home {
    let dir = tempfile::tempdir().unwrap();
    let world = FakeWorld::new().world;
    let state = Arc::new(tend_state::Writer::open(std::path::Path::new("/state"), &world).await.unwrap().0);
    let gateway = Gateway::open(world.clone(), Daemon { socket: dir.path().join("daemon.sock"), app: APP.to_owned() }, 0, state).await;
    let listening = gateway.listen(Reach::ThisMachine);
    Home { _dir: dir, world, gateway, _listening: listening }
}

impl Home {
    async fn until_listening(&self, listening: bool) {
        while self.gateway.status().listening != listening {
            tokio::task::yield_now().await;
        }
    }

    async fn dial(&self, door: String) -> Result<Line, LineFault> {
        let cfg = LineConfig {
            doors: vec![door],
            fingerprint: self.gateway.status().fingerprint.unwrap(),
            dial: Arc::new(WebSocketDial),
            heartbeat: Heartbeat::STANDARD,
            deadlines: Deadlines::STANDARD,
        };
        Line::open(cfg, &self.world).await
    }
}

async fn offer(line: &Line, code: &str) -> (u16, Value) {
    let request = Request {
        method: "POST".into(),
        path: "/v1/pair".into(),
        headers: vec![("content-type".into(), "application/json".into())],
        body: Some(Bytes::from(json!({ "code": code, "name": "Pixel" }).to_string())),
    };
    let mut answer = line.request(request).await.unwrap();
    let mut body = Vec::new();
    while let Some(chunk) = answer.body.next().await {
        body.extend_from_slice(&chunk.unwrap());
    }
    (answer.status, serde_json::from_slice(&body).unwrap())
}

#[tokio::test]
async fn while_access_is_off_no_door_is_listed_and_none_listens() {
    let h = home().await;

    tokio::task::yield_now().await;

    let status = h.gateway.status();
    assert!(!status.listening);
    assert_eq!(status.lines, Vec::<GatewayLine>::new());
}

#[tokio::test]
async fn with_access_on_a_phone_dials_the_listed_door_and_pairs_over_it() {
    let h = home().await;

    h.gateway.configure(true).await.unwrap();
    h.until_listening(true).await;

    let status = h.gateway.status();
    let [line] = status.lines.as_slice() else { panic!("one door, got {:?}", status.lines) };
    assert_eq!(line.kind, GatewayLineKind::Lan);
    assert_eq!(line.url, format!("ws://127.0.0.1:{}/", status.port));
    assert_ne!(status.port.as_u64(), Some(0), "the status names the port the system chose");

    let phone = h.dial(line.url.clone()).await.unwrap();
    let code = h.gateway.show_code().code.unwrap().code;
    let (answered, minted) = offer(&phone, &code).await;

    assert_eq!(answered, 200, "{minted}");
    assert!(minted["credential"].as_str().is_some_and(|credential| !credential.is_empty()));
    assert_eq!(h.gateway.status().devices.len(), 1);
}

#[tokio::test]
async fn turning_access_off_closes_the_door_and_turning_it_on_opens_it_again() {
    let h = home().await;
    h.gateway.configure(true).await.unwrap();
    h.until_listening(true).await;
    let door = h.gateway.status().lines[0].url.clone();

    h.gateway.configure(false).await.unwrap();
    h.until_listening(false).await;

    assert_eq!(h.gateway.status().lines, Vec::<GatewayLine>::new());
    assert!(matches!(h.dial(door).await, Err(LineFault::Dial(_))), "a closed door dials nothing");

    h.gateway.configure(true).await.unwrap();
    h.until_listening(true).await;
    let door = h.gateway.status().lines[0].url.clone();
    assert!(h.dial(door).await.is_ok());
}
