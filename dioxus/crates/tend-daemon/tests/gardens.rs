#![allow(clippy::unwrap_used, clippy::expect_used)]
//! R2 serves gardens to the person: only their app's credential makes or ends one.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use futures::StreamExt;
use tend_client::{Client, ClientError};
use tend_daemon::{Daemon, compose, tracer};
use tend_programs::{Capabilities, FakeProgram};
use tend_repo::FakeRepo;
use tend_terminal::FakeTerminal;
use tend_wire::r#gen::types::NoInput;
use tend_wire::next::{
    GardenEnding, GardenId, GardenOf, GardensAccept, GardensCreate, GardensDismiss, GardensEnd, GardensKeepOpen, GardensList, GardensSuggestions, NewGarden,
    ScarfId,
};
use tend_world::{Install, MachineId, World};

struct Bed {
    _dir: tempfile::TempDir,
    _daemon: Daemon,
    install: Install,
    person: Client,
}

async fn bed() -> Bed {
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    let fake = World::fake();
    let program = FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), fake.world.clone());
    let far: tend_daemon::TakeLanes = Box::new(|| Ok(futures::stream::empty().boxed()));
    let machine = MachineId::parse("home").unwrap();
    let parts = tracer::parts(
        "test",
        machine,
        vec![Arc::new(program)],
        PathBuf::from("/helper"),
        Arc::new(FakeRepo::default()),
        Arc::new(FakeTerminal::default()),
        far,
    )
    .unwrap();
    let install = Install::under(dir.path());
    let daemon = compose(fake.world.clone(), install.clone(), parts).await.unwrap();
    let app = fake.world.files.read(&tend_daemon::app_credential(&install)).await.unwrap();
    let person = Client::for_app(install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap();
    Bed { _dir: dir, _daemon: daemon, install, person }
}

fn billing() -> NewGarden {
    NewGarden {
        name: "Billing rewrite".to_owned(),
        goal: "Move every plan to the new billing service".to_owned(),
        end_condition: Some("new billing is live for all plans".to_owned()),
        scarves: vec![ScarfId::from_static("builder")],
        roles: BTreeMap::new(),
    }
}

async fn ids(person: &Client) -> Vec<String> {
    person.call::<GardensList>(&NoInput {}).await.unwrap().into_iter().map(|garden| garden.id.to_string()).collect()
}

// traces: D20 keep "Only the person starts a garden"
#[tokio::test]
async fn the_person_makes_and_ends_a_garden_and_no_session_credential_reaches_either() {
    let bed = bed().await;
    let session = Client::for_session(bed.install.socket.clone(), "a-session-credential").unwrap();

    let made = bed.person.call::<GardensCreate>(&billing()).await.unwrap();
    let garden = GardenId::parse(made.fields()["garden"].as_str().unwrap()).unwrap();
    let ending = GardenEnding { garden: garden.clone(), why: "the end was met".to_owned() };
    let by_session = session.call::<GardensCreate>(&billing()).await;
    let ended_by_session = session.call::<GardensEnd>(&ending).await;
    let listed = ids(&bed.person).await;
    bed.person.call::<GardensEnd>(&ending).await.unwrap();

    assert_eq!(listed, ["home", "billing-rewrite", "errands"]);
    assert_eq!(ids(&bed.person).await, ["home", "errands"]);
    assert!(matches!(by_session, Err(ClientError::Refused { .. } | ClientError::Status(..))), "{by_session:?}");
    assert!(matches!(ended_by_session, Err(ClientError::Refused { .. } | ClientError::Status(..))), "{ended_by_session:?}");
}

#[tokio::test]
async fn no_session_credential_reaches_what_only_the_person_presses_on_a_suggestion_or_an_end_met() {
    let bed = bed().await;
    let session = Client::for_session(bed.install.socket.clone(), "a-session-credential").unwrap();
    let of = GardenOf { garden: GardenId::parse("anything").unwrap() };

    let kept = session.call::<GardensKeepOpen>(&of).await;
    let read = session.call::<GardensSuggestions>(&NoInput {}).await;
    let accepted = session.call::<GardensAccept>(&of).await;
    let dismissed = session.call::<GardensDismiss>(&of).await;
    let waiting = bed.person.call::<GardensSuggestions>(&NoInput {}).await.unwrap();

    assert!(waiting.is_empty(), "{waiting:?}");
    assert!(matches!(kept, Err(ClientError::Refused { .. } | ClientError::Status(..))), "{kept:?}");
    assert!(matches!(read, Err(ClientError::Refused { .. } | ClientError::Status(..))), "{read:?}");
    assert!(matches!(accepted, Err(ClientError::Refused { .. } | ClientError::Status(..))), "{accepted:?}");
    assert!(matches!(dismissed, Err(ClientError::Refused { .. } | ClientError::Status(..))), "{dismissed:?}");
}
