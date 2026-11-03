#![allow(clippy::unwrap_used, clippy::expect_used)]
//! What the person set stays set: a daemon that stops and starts again, and a newcomer taking over
//! from a running daemon, each read what the one before kept.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::StreamExt;
use tend_client::Client;
use tend_daemon::{Daemon, app_credential, compose, tracer};
use tend_programs::{Capabilities, FakeProgram};
use tend_repo::FakeRepo;
use tend_terminal::FakeTerminal;
use tend_wire::r#gen::types::{GatewayConfigureInput, NoInput};
use tend_wire::r#gen::{gateway, memory};
use tend_wire::next::{MemoryConfigure, MemoryFloor};
use tend_world::{Bytes, FakeWorld, Install, MachineId, World};

const GIB: u64 = 1 << 30;

struct Bed {
    _dir: tempfile::TempDir,
    fake: FakeWorld,
    install: Install,
}

impl Bed {
    async fn new() -> Bed {
        let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
        let fake = World::fake();
        let meminfo = format!("MemTotal: {} kB\nMemAvailable: {} kB\n", 16 * GIB / 1024, 8 * GIB / 1024);
        fake.world.files.write_atomic(Path::new("/proc/meminfo"), Bytes::from(meminfo)).await.unwrap();
        let install = Install::under(dir.path());
        Bed { _dir: dir, fake, install }
    }

    async fn daemon(&self) -> Daemon {
        let program = FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), self.fake.world.clone());
        let far: tend_daemon::TakeLanes = Box::new(|| Ok(futures::stream::empty().boxed()));
        let (repo, terminal) = (Arc::new(FakeRepo::default()), Arc::new(FakeTerminal::default()));
        let parts = tracer::parts("test", MachineId::parse("mac").unwrap(), vec![Arc::new(program)], PathBuf::from("/helper"), repo, terminal, far).unwrap();
        compose(self.fake.world.clone(), self.install.clone(), parts).await.unwrap()
    }

    async fn person(&self) -> Client {
        let app = self.fake.world.files.read(&app_credential(&self.install)).await.unwrap();
        Client::for_app(self.install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap()
    }

    /// A daemon that stops, then one that starts on the same install.
    async fn restart(&self, first: Daemon) -> Daemon {
        first.run(futures::future::ready(())).await.unwrap();
        self.daemon().await
    }

    /// A newcomer that takes over from the running `first`, which stops once it has let go.
    async fn hand_over(&self, first: Daemon) -> Daemon {
        let second = self.daemon().await;
        first.run(std::future::pending()).await.unwrap();
        second
    }

    async fn floor(&self) -> u64 {
        let hosts = self.person().await.call::<memory::Machines>(&NoInput {}).await.unwrap().hosts;
        hosts[0].memory.floor_bytes.as_u64().unwrap()
    }

    async fn set_floor(&self, floor_bytes: Option<u64>) {
        self.person().await.call::<MemoryConfigure>(&MemoryFloor { machine: "mac".to_owned(), floor_bytes }).await.unwrap();
    }
}

// traces: D16 keep "The person's floor is kept across a restart and a handover; the floor taken away stays away"
#[tokio::test]
async fn the_persons_memory_floor_survives_a_restart_and_taking_it_away_survives_too() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    bed.set_floor(Some(6 * GIB)).await;

    let second = bed.restart(first).await;
    assert_eq!(bed.floor().await, 6 * GIB, "a restart forgot the person's floor");

    bed.set_floor(None).await;
    let _third = bed.restart(second).await;
    assert_eq!(bed.floor().await, 4 * GIB, "a floor taken away came back; a quarter of the machine was expected");
}

// traces: D16 keep "The person's floor is kept across a restart and a handover; the floor taken away stays away"
#[tokio::test]
async fn the_persons_memory_floor_survives_a_handover() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    bed.set_floor(Some(6 * GIB)).await;

    let _second = bed.hand_over(first).await;

    assert_eq!(bed.floor().await, 6 * GIB, "the newcomer did not take the person's floor over");
}

async fn phone_access_on(bed: &Bed) -> String {
    let on = bed.person().await.call::<gateway::Configure>(&GatewayConfigureInput { enabled: true }).await.unwrap();
    on.fingerprint.unwrap()
}

// traces: D17 keep "Access, the seal and the phones are kept across a restart and a handover"
#[tokio::test]
async fn phone_access_and_the_seal_phones_pinned_survive_a_restart() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let pinned = phone_access_on(&bed).await;

    let _second = bed.restart(first).await;

    let status = bed.person().await.call::<gateway::Status>(&NoInput {}).await.unwrap();
    assert!(status.enabled, "a restart turned phone access off");
    assert_eq!(status.fingerprint.unwrap(), pinned, "a restart changed the seal, so every phone would pair again");
}

// traces: D17 keep "Access, the seal and the phones are kept across a restart and a handover"
#[tokio::test]
async fn phone_access_and_the_seal_phones_pinned_survive_a_handover() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let pinned = phone_access_on(&bed).await;

    let _second = bed.hand_over(first).await;

    let status = bed.person().await.call::<gateway::Status>(&NoInput {}).await.unwrap();
    assert!(status.enabled, "a handover turned phone access off");
    assert_eq!(status.fingerprint.unwrap(), pinned, "a handover changed the seal, so every phone would pair again");
}
