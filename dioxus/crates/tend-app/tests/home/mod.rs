//! A home a phone reaches: its daemon served for real on a temp socket, its gateway on with phone
//! access, and every pipe N2's in-process relay opens answered by D17's door.
#![allow(dead_code, clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;

use futures::StreamExt;
use serde_json::json;
use tend_app::pairing::{FakeScanner, Invitation, PairRefusal, Paired, pair};
use tend_line::FakeRelay;
use tend_phone::{Daemon, Gateway};
use tend_serve::{BuildId, Server, Snapshot, Speakers};
use tend_wire::r#gen::host;
use tend_wire::r#gen::types::{Empty, GatewayLine, GatewayLineKind, HostReleaseInput};
use tend_wire::next::SessionId;
use tend_world::FakeWorld;
use tokio::task::JoinHandle;

const APP: &str = "a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0";
pub const DOOR: &str = "wss://relay.test/home";

struct NoSessions;

impl Speakers for NoSessions {
    fn speaker(&self, _: &str) -> Option<SessionId> {
        None
    }
}

pub struct Home {
    _dir: tempfile::TempDir,
    pub gateway: Gateway,
    pub relay: FakeRelay,
    tasks: Vec<JoinHandle<()>>,
}

impl Drop for Home {
    fn drop(&mut self) {
        self.tasks.iter().for_each(JoinHandle::abort);
    }
}

/// A home whose daemon runs `build`.
pub async fn home(build: &'static str) -> Home {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("daemon.sock");
    let (_, watching) = tokio::sync::watch::channel(Snapshot { revision: 1, stations: json!([]) });
    let mut server = Server::new(BuildId::from_static(build), APP.to_owned(), Arc::new(NoSessions));
    server.stream(watching);
    server.handle::<host::Release>(|_: HostReleaseInput| async { Ok(Empty {}) });
    let at = socket.clone();
    let serving = tokio::spawn(async move { server.serve(&at).await.unwrap() });
    while tokio::net::UnixStream::connect(&socket).await.is_err() {
        tokio::task::yield_now().await;
    }
    let world = FakeWorld::new().world;
    let state = Arc::new(tend_state::Writer::open(std::path::Path::new("/state"), &world).await.unwrap().0);
    let gateway = Gateway::open(world, Daemon { socket, app: APP.to_owned() }, 7520, state).await;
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
    Home { _dir: dir, gateway, relay, tasks: vec![serving, answering] }
}

impl Home {
    /// The invitation the Mac's dialog would draw for this home, its code freshly shown.
    pub fn invitation(&self) -> Invitation {
        let mut status = self.gateway.show_code();
        status.lines = vec![GatewayLine { kind: GatewayLineKind::Relay, url: DOOR.to_owned() }];
        Invitation::of(&status).unwrap()
    }

    /// A phone of its own world pairing as "Pixel" with whatever its camera reads.
    pub async fn scanned(&self, text: Result<String, String>) -> Result<Paired, PairRefusal> {
        pair(&FakeWorld::new().world, Arc::new(self.relay.clone()), Arc::new(FakeScanner(text)), "Pixel").await
    }
}
