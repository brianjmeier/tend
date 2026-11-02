#![allow(clippy::unwrap_used, clippy::expect_used)]
//! R2 serves D17's `gateway.*` and `devices.*` and D16's `memory.machines` to the person's app.

use std::path::PathBuf;
use std::sync::Arc;

use tend_client::{Client, ClientError};
use tend_daemon::{Daemon, app_credential, compose, tracer};
use tend_programs::{Capabilities, FakeProgram};
use tend_repo::FakeRepo;
use tend_wire::r#gen::types::{DevicesRevokeInput, GatewayConfigureInput, NoInput};
use tend_wire::r#gen::{devices, gateway, memory};
use tend_world::{Install, MachineId, World};

struct Home {
    _dir: tempfile::TempDir,
    _daemon: Daemon,
    person: Client,
}

async fn home() -> Home {
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    let fake = World::fake();
    let install = Install::under(dir.path());
    let program = FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), fake.world.clone());
    let far: tend_daemon::TakeLanes = Box::new(|| Ok(Box::pin(futures::stream::empty())));
    let (repo, terminal) = (Arc::new(FakeRepo::default()), Arc::new(tend_terminal::FakeTerminal::default()));
    let parts = tracer::parts("test", MachineId::parse("mac").unwrap(), vec![Arc::new(program)], PathBuf::from("/helper"), repo, terminal, far).unwrap();
    let daemon = compose(fake.world.clone(), install.clone(), parts).await.unwrap();
    let app = fake.world.files.read(&app_credential(&install)).await.unwrap();
    let person = Client::for_app(install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap();
    Home { _dir: dir, _daemon: daemon, person }
}

#[tokio::test]
async fn the_code_the_person_shows_is_the_one_the_gateway_reports_with_access_turned_on() {
    let h = home().await;

    let shown = h.person.call::<devices::Pair>(&NoInput {}).await.unwrap();
    let on = h.person.call::<gateway::Configure>(&GatewayConfigureInput { enabled: true }).await.unwrap();
    let status = h.person.call::<gateway::Status>(&NoInput {}).await.unwrap();

    let code = shown.code.expect("devices.pair showed no code").code;
    assert!(on.enabled, "gateway.configure left access off");
    assert_eq!(status.code.map(|live| live.code), Some(code), "gateway.status reports another code than the one shown");
    assert!(status.enabled, "gateway.status reads access off after it was turned on");
}

#[tokio::test]
async fn a_rekey_keeps_access_on_and_revoking_a_phone_never_paired_is_refused() {
    let h = home().await;
    h.person.call::<gateway::Configure>(&GatewayConfigureInput { enabled: true }).await.unwrap();

    let rekeyed = h.person.call::<gateway::Rekey>(&NoInput {}).await.unwrap();
    let revoked = h.person.call::<devices::Revoke>(&DevicesRevokeInput { id: "never-paired".to_owned() }).await;

    assert!(rekeyed.enabled, "a rekey turned phone access off");
    assert!(rekeyed.devices.is_empty(), "a rekey listed a phone");
    assert!(matches!(&revoked, Err(ClientError::Refused { .. })), "revoking a phone never paired answered {revoked:?}");
}

#[tokio::test]
async fn memory_lists_no_machine_while_nothing_reads_this_ones() {
    let h = home().await;

    let read = h.person.call::<memory::Machines>(&NoInput {}).await.unwrap();

    assert!(read.hosts.is_empty(), "memory.machines listed a reading no one took: {:?}", read.hosts);
}
