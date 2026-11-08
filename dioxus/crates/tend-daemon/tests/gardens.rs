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
use tend_wire::r#gen::sessions;
use tend_wire::r#gen::types::{NoInput, SessionsMoveInput};
use tend_wire::next::{
    GardenEnding, GardenId, GardenOf, GardensAccept, GardensCreate, GardensDismiss, GardensEnd, GardensKeepOpen, GardensList, GardensSettings,
    GardensSuggestions, NewGarden, ScarfId, SessionId, SessionOf, SessionsHosting, SessionsSpawnOn, SettingChoice, SettingId, SettingsWrite, SpawnOn,
    TendiesList, TendiesStart, TendyStart,
};
use tend_world::{Install, MachineId, World};

struct Bed {
    _dir: tempfile::TempDir,
    _daemon: Daemon,
    install: Install,
    person: Client,
}

async fn bed() -> Bed {
    bed_with(&[]).await
}

/// A bed whose install's data folder holds `files`, each at its path inside it, before the daemon starts.
async fn bed_with(files: &[(&str, &str)]) -> Bed {
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    let fake = World::fake();
    for (path, body) in files {
        let path = Install::under(dir.path()).data_dir.join(path);
        fake.world.files.create_dir_all(path.parent().unwrap()).await.unwrap();
        fake.world.files.write_atomic(&path, body.as_bytes().to_vec().into()).await.unwrap();
    }
    let program = FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), fake.world.clone());
    let far: tend_daemon::TakeLanes = Box::new(|| Ok(futures::stream::empty().boxed()));
    let machine = MachineId::parse("home").unwrap();
    let parts = tracer::parts("test", machine, vec![Arc::new(program)], PathBuf::from("/helper"), Arc::new(FakeRepo::default()), far).unwrap();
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

fn choice(garden: &GardenId, id: &str, value: serde_json::Value) -> SettingChoice {
    SettingChoice { garden: garden.clone(), id: SettingId::parse(id).unwrap(), path: Vec::new(), value }
}

async fn repository_in(person: &Client, garden: &GardenId) -> (serde_json::Value, bool) {
    let listed = person.call::<GardensSettings>(&GardenOf { garden: garden.clone() }).await.unwrap();
    let repository = listed.into_iter().find(|listed| listed.setting.id.as_str() == "builder.repository").unwrap();
    (repository.setting.value, repository.chosen)
}

// traces: D13 keep "A new garden starts with Home's settings"
#[tokio::test]
async fn a_new_garden_starts_with_homes_settings_and_changes_only_what_differs_until_it_ends() {
    let bed = bed().await;
    let home = GardenId::parse("home").unwrap();
    let rewrite = GardenId::parse("billing-rewrite").unwrap();
    bed.person.call::<SettingsWrite>(&choice(&home, "builder.repository", serde_json::json!("https://example.test/home.git"))).await.unwrap();
    bed.person.call::<GardensCreate>(&billing()).await.unwrap();

    let started = repository_in(&bed.person, &rewrite).await;
    bed.person.call::<SettingsWrite>(&choice(&rewrite, "builder.repository", serde_json::json!("https://example.test/billing.git"))).await.unwrap();
    let changed = repository_in(&bed.person, &rewrite).await;
    let errands = repository_in(&bed.person, &GardenId::parse("errands").unwrap()).await;

    assert_eq!(started, (serde_json::json!("https://example.test/home.git"), false));
    assert_eq!(changed, (serde_json::json!("https://example.test/billing.git"), true));
    assert_eq!(errands, (serde_json::json!("https://example.test/home.git"), false));

    bed.person.call::<GardensEnd>(&GardenEnding { garden: rewrite.clone(), why: "done".to_owned() }).await.unwrap();
    bed.person.call::<GardensCreate>(&billing()).await.unwrap();
    assert_eq!(repository_in(&bed.person, &rewrite).await, (serde_json::json!("https://example.test/home.git"), false));
}

// traces: D13 keep "A setting Tend reads for all of Home"
#[tokio::test]
async fn tend_reads_stay_in_home_a_garden_nobody_has_takes_no_choice_and_no_session_credential_writes() {
    let bed = bed().await;
    let errands = GardenId::parse("errands").unwrap();
    let session = Client::for_session(bed.install.socket.clone(), "a-session-credential").unwrap();

    for id in ["models.agents", "machines.linked", "automations.run", "appearance.mode"] {
        let refused = bed.person.call::<SettingsWrite>(&choice(&errands, id, serde_json::json!("off"))).await;
        assert!(matches!(refused, Err(ClientError::Refused { .. })), "{id}: {refused:?}");
    }
    let nobody = bed.person.call::<SettingsWrite>(&choice(&GardenId::parse("nobody").unwrap(), "builder.repository", serde_json::json!("x"))).await;
    let by_session = session.call::<SettingsWrite>(&choice(&errands, "builder.repository", serde_json::json!("x"))).await;
    let read_by_session = session.call::<GardensSettings>(&GardenOf { garden: errands }).await;

    assert!(matches!(nobody, Err(ClientError::Refused { .. })), "{nobody:?}");
    assert!(matches!(by_session, Err(ClientError::Refused { .. } | ClientError::Status(..))), "{by_session:?}");
    assert!(matches!(read_by_session, Err(ClientError::Refused { .. } | ClientError::Status(..))), "{read_by_session:?}");
}

fn spawn_in(garden: &GardenId, scarf: &str) -> SpawnOn {
    let spawn = serde_json::json!({
        "stationId": scarf,
        "displayName": "worker",
        "conversation": { "program": "claude-code", "keepAlive": true },
    });
    SpawnOn { machine: "home".to_owned(), garden: garden.clone(), spawn: serde_json::from_value(spawn).unwrap() }
}

// traces: D20 keep "A session and a code Tendy start in the garden the person names"
#[tokio::test]
async fn sessions_and_code_tendies_start_in_the_garden_named_and_go_when_it_ends() {
    let bed = bed().await;
    let garden = GardenId::parse("billing-rewrite").unwrap();
    let new = NewGarden { scarves: vec![ScarfId::from_static("builder"), ScarfId::from_static("pantry")], ..billing() };
    bed.person.call::<GardensCreate>(&new).await.unwrap();

    let session = bed.person.call::<SessionsSpawnOn>(&spawn_in(&garden, "builder")).await.unwrap();
    let start = TendyStart { scarf: ScarfId::from_static("pantry"), garden: garden.clone(), machine: "home".to_owned() };
    bed.person.call::<TendiesStart>(&start).await.unwrap();
    let nowhere = bed.person.call::<SessionsSpawnOn>(&spawn_in(&GardenId::parse("nobody").unwrap(), "builder")).await;
    let pantries = |listed: Vec<tend_wire::next::CodeTendy>| {
        listed.into_iter().filter(|tendy| tendy.scarf.as_str() == "pantry").map(|tendy| tendy.garden).collect::<Vec<_>>()
    };
    assert_eq!(pantries(bed.person.call::<TendiesList>(&NoInput {}).await.unwrap()), std::slice::from_ref(&garden));
    assert!(matches!(nowhere, Err(ClientError::Refused { .. })), "{nowhere:?}");

    let ended = bed.person.call::<GardensEnd>(&GardenEnding { garden: garden.clone(), why: "done".to_owned() }).await.unwrap();

    assert_eq!(ended.fields()["sessions"], serde_json::json!([session.id]));
    assert!(bed.person.call::<TendiesList>(&NoInput {}).await.unwrap().iter().all(|tendy| tendy.garden != garden));
}

/// Which code Tendy stands in each garden but Home, by the scarf it wears.
async fn tending(person: &Client) -> Vec<(String, String)> {
    let listed = person.call::<TendiesList>(&NoInput {}).await.unwrap();
    let mut tending: Vec<(String, String)> =
        listed.into_iter().filter(|tendy| tendy.garden.as_str() != "home").map(|tendy| (tendy.garden.to_string(), tendy.scarf.to_string())).collect();
    tending.sort();
    tending
}

// traces: D20 keep "Each garden but Home runs one code Tendy of its rules, standing in the garden it tends"
#[tokio::test]
async fn each_garden_starts_with_one_code_tendy_of_its_rules_standing_in_it_and_it_ends_with_the_garden() {
    let bed = bed().await;
    assert_eq!(tending(&bed.person).await, [("errands".to_owned(), "no-rules".to_owned())], "the Errands garden picks no rules");

    let ruled = NewGarden { scarves: vec![ScarfId::from_static("builder"), ScarfId::from_static("plan")], ..billing() };
    bed.person.call::<GardensCreate>(&ruled).await.unwrap();
    bed.person.call::<GardensCreate>(&NewGarden { name: "Docs".to_owned(), ..billing() }).await.unwrap();

    let started = [("billing-rewrite", "plan"), ("docs", "no-rules"), ("errands", "no-rules")].map(|(garden, scarf)| (garden.to_owned(), scarf.to_owned()));
    assert_eq!(tending(&bed.person).await, started);

    bed.person.call::<GardensEnd>(&GardenEnding { garden: GardenId::parse("billing-rewrite").unwrap(), why: "done".to_owned() }).await.unwrap();
    assert_eq!(tending(&bed.person).await, started[1..]);
}

// traces: D20 keep "Each garden but Home runs one code Tendy of its rules, standing in the garden it tends"
#[tokio::test]
async fn a_garden_picking_a_code_scarf_runs_that_scarf_as_its_one_code_tendy_and_nothing_beside_it() {
    let bed = bed().await;
    let upkeep = NewGarden { name: "Upkeep".to_owned(), scarves: vec![ScarfId::from_static("upkeep")], ..billing() };
    bed.person.call::<GardensCreate>(&upkeep).await.unwrap();
    let start = TendyStart { scarf: ScarfId::from_static("upkeep"), garden: GardenId::from_static("upkeep"), machine: "home".to_owned() };
    bed.person.call::<TendiesStart>(&start).await.unwrap();

    let upkeeps: Vec<_> = tending(&bed.person).await.into_iter().filter(|(garden, _)| garden == "upkeep").collect();
    assert_eq!(upkeeps, [("upkeep".to_owned(), "upkeep".to_owned())], "Upkeep's garden carries a Tendy beside the one of its rules");
}

fn refused_naming<T: std::fmt::Debug>(answer: Result<T, ClientError>, picks: &str) {
    let Err(ClientError::Refused { message, .. }) = &answer else { panic!("{answer:?}") };
    assert!(message.ends_with(&format!("it picks {picks}")), "{message}");
}

fn reviewers() -> NewGarden {
    NewGarden { name: "Reviewers".to_owned(), scarves: vec![ScarfId::from_static("reviewer")], ..billing() }
}

// traces: D20 keep "A garden picks its own scarves"
#[tokio::test]
async fn a_reviewers_garden_cannot_start_or_change_a_tendy_into_home_or_a_builder_and_each_refusal_names_what_it_picks() {
    let bed = bed().await;
    let garden = GardenId::from_static("reviewers");
    bed.person.call::<GardensCreate>(&reviewers()).await.unwrap();

    for scarf in ["home", "builder"] {
        refused_naming(bed.person.call::<SessionsSpawnOn>(&spawn_in(&garden, scarf)).await, "reviewer");
    }
    let code = TendyStart { scarf: ScarfId::from_static("pantry"), garden: garden.clone(), machine: "home".to_owned() };
    refused_naming(bed.person.call::<TendiesStart>(&code).await, "reviewer");

    let session = bed.person.call::<SessionsSpawnOn>(&spawn_in(&garden, "reviewer")).await.unwrap();
    for scarf in ["home", "builder"] {
        let change = SessionsMoveInput { id: session.id.clone(), station_id: scarf.to_owned() };
        refused_naming(bed.person.call::<sessions::Move>(&change).await, "reviewer");
    }
    let of = SessionOf { session: SessionId::parse(&session.id).unwrap() };
    assert_eq!(bed.person.call::<SessionsHosting>(&of).await.unwrap().scarf, ScarfId::from_static("reviewer"));
}

// traces: D20 keep "A garden picks its own scarves"
#[tokio::test]
async fn home_holds_every_scarf_and_errands_only_the_ones_it_picks_itself() {
    let bed = bed().await;
    let (home, errands) = (GardenId::from_static("home"), GardenId::from_static("errands"));

    let builder = bed.person.call::<SessionsSpawnOn>(&spawn_in(&home, "builder")).await.unwrap();
    let change = SessionsMoveInput { id: builder.id, station_id: "scout".to_owned() };
    bed.person.call::<sessions::Move>(&change).await.unwrap();
    bed.person.call::<SessionsSpawnOn>(&spawn_in(&errands, "builder")).await.unwrap();

    refused_naming(bed.person.call::<SessionsSpawnOn>(&spawn_in(&errands, "home")).await, "builder, reviewer, scout, spec-writer");
}

// traces: D20 keep "A garden picks its own scarves"
#[tokio::test]
async fn a_role_cannot_be_held_in_a_scarf_only_home_picks() {
    let bed = bed().await;
    let new = NewGarden { roles: BTreeMap::from([("steward".parse().unwrap(), ScarfId::from_static("home"))]), ..reviewers() };

    let refused = bed.person.call::<GardensCreate>(&new).await;

    assert!(matches!(refused, Err(ClientError::Refused { .. })), "{refused:?}");
}

const KNITTED: &str = r#"{
  "name": "Migration checker",
  "garden": "billing-rewrite",
  "why": "No scarf here reads the schema before review.",
  "tools": ["pr.view", "pr.diff"],
  "skills": ["migrations"],
  "proposedBy": "s-worker",
  "lockedAt": "2026-01-05T09:00:00Z"
}"#;

// traces: D20 keep "A scarf knitted for one garden (T20) is picked by that garden alone"
#[tokio::test]
async fn a_scarf_the_person_knitted_is_read_from_their_library_at_start_and_picked_by_its_garden_alone() {
    let bed = bed_with(&[
        ("library/scarves/migration-checker/scarf.json", KNITTED),
        ("library/scarves/migration-checker/skills/migrations.md", "Read each migration against main.\n"),
    ])
    .await;
    bed.person.call::<GardensCreate>(&billing()).await.unwrap();

    let gardens = bed.person.call::<GardensList>(&NoInput {}).await.unwrap();
    let picks = |id: &str| gardens.iter().find(|garden| garden.id.as_str() == id).map(|garden| garden.scarves.clone()).unwrap();
    assert!(picks("billing-rewrite").contains(&ScarfId::from_static("migration-checker")), "{:?}", picks("billing-rewrite"));
    assert!(!picks("errands").contains(&ScarfId::from_static("migration-checker")));
    assert!(!picks("home").contains(&ScarfId::from_static("migration-checker")), "Home does not list a scarf knitted for one garden");
}
