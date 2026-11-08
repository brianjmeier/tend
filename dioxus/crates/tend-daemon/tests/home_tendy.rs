#![allow(clippy::unwrap_used, clippy::expect_used)]
//! The Home Tendy stands from the first boot: a session resting in Home, wearing Home's scarf. It
//! launches nothing and spends nothing until the person's words reach it, however many boots pass.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::StreamExt;
use tend_client::Client;
use tend_daemon::{Daemon, app_credential, compose, tracer};
use tend_programs::{Capabilities, FakeProgram};
use tend_repo::FakeRepo;
use tend_wire::r#gen::sessions;
use tend_wire::r#gen::types::{NoInput, SessionsPromptInput, SessionsPromptInputDelivery};
use tend_wire::next::{HomeTendyOf, SessionId, TendiesList};
use tend_world::{Bytes, FakeWorld, Install, MachineId, World};

const GIB: u64 = 1 << 30;

struct Bed {
    _dir: tempfile::TempDir,
    fake: FakeWorld,
    install: Install,
    program: Arc<FakeProgram>,
}

impl Bed {
    async fn new() -> Bed {
        let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
        let fake = World::fake();
        let meminfo = format!("MemTotal: {} kB\nMemAvailable: {} kB\n", 16 * GIB / 1024, 8 * GIB / 1024);
        fake.world.files.write_atomic(Path::new("/proc/meminfo"), Bytes::from(meminfo)).await.unwrap();
        let install = Install::under(dir.path());
        let program = Arc::new(FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), fake.world.clone()));
        Bed { _dir: dir, fake, install, program }
    }

    async fn daemon(&self) -> Daemon {
        let far: tend_daemon::TakeLanes = Box::new(|| Ok(futures::stream::empty().boxed()));
        let parts =
            tracer::parts("test", MachineId::parse("mac").unwrap(), vec![self.program.clone()], PathBuf::from("/helper"), Arc::new(FakeRepo::default()), far)
                .unwrap();
        let parts = tracer::home_tendies(tracer::safety(parts));
        compose(self.fake.world.clone(), self.install.clone(), parts).await.unwrap()
    }

    async fn person(&self) -> Client {
        let app = self.fake.world.files.read(&app_credential(&self.install)).await.unwrap();
        Client::for_app(self.install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap()
    }

    async fn home_tendy(&self) -> SessionId {
        self.person().await.call::<HomeTendyOf>(&NoInput {}).await.unwrap().expect("no Home Tendy stands")
    }

    async fn a_while(&self) {
        for _ in 0..4 {
            self.fake.clock.advance(Duration::from_secs(61));
            for _ in 0..2_000 {
                tokio::task::yield_now().await;
            }
        }
    }
}

// traces: S20 keep "The Home Tendy stands resting from the first boot"
#[tokio::test]
async fn the_home_tendy_stands_resting_through_boots_and_nothing_launches_until_the_persons_words_reach_it() {
    let bed = Bed::new().await;

    let first = bed.daemon().await;
    let tendy = bed.home_tendy().await;
    bed.a_while().await;
    first.run(futures::future::ready(())).await.unwrap();
    let second = bed.daemon().await;
    bed.a_while().await;

    assert_eq!(bed.home_tendy().await, tendy, "a second boot stood another Home Tendy");
    assert!(bed.program.launches().is_empty(), "the Home Tendy launched with nobody speaking to it: {:?}", bed.program.launches().len());
    assert!(bed.program.deliveries().is_empty(), "the Home Tendy heard words nobody said");

    let said = SessionsPromptInput {
        id: tendy.to_string(),
        message: "good morning".to_owned(),
        attachments: None,
        delivery: SessionsPromptInputDelivery::Queue,
        recall: None,
        request_id: None,
        expected_input_revision: None,
    };
    bed.person().await.call::<sessions::Prompt>(&said).await.unwrap();
    bed.a_while().await;

    let launches = bed.program.launches();
    assert_eq!(launches.len(), 1, "the person's words did not wake it, once");
    assert!(launches[0].guidance.items.iter().any(|item| item.contains("You are the Home Tendy")), "it woke not knowing what it is");
    let words: Vec<String> = bed.program.deliveries().into_iter().map(|delivery| delivery.text).collect();
    assert_eq!(words, ["good morning"], "it heard more than the person said");
    drop(second);
}

// traces: S22 keep "Each proposal is put to the person once"
#[tokio::test]
async fn knitting_stands_in_home_beside_the_other_code_tendies_from_the_first_boot() {
    let bed = Bed::new().await;
    let _daemon = bed.daemon().await;
    let tendies = bed.person().await.call::<TendiesList>(&NoInput {}).await.unwrap();
    let home: Vec<&str> = tendies.iter().filter(|tendy| tendy.garden.as_str() == "home").map(|tendy| tendy.scarf.as_str()).collect();
    assert!(home.contains(&"knitting"), "{home:?}");
}
