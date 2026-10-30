#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;

use clap::Parser;
use serde_json::{Value, json};
use tend_helper::{Job, rollback};
use tend_state::{Change, Key, OpenRefusal, RestoreRefusal, Writer};
use tend_world::{Install, World};

/// An install on a temp dir: real files, the fake world's clock and ids.
fn install() -> (tempfile::TempDir, Install, World) {
    let dir = tempfile::tempdir().unwrap();
    let install = Install::under(dir.path());
    let world = World { files: World::real().files, ..World::fake().world };
    (dir, install, world)
}

/// The state document's writer, as the install's daemon opens it.
async fn daemons_writer(install: &Install, world: &World) -> Writer {
    Writer::open(&install.data_dir.join("state"), world).await.unwrap().0
}

async fn note(writer: &Writer, value: i64) {
    writer
        .commit(|doc| {
            doc.put(Key::parse("notes/n").unwrap(), json!(value)).unwrap();
            Change::Write
        })
        .await
        .unwrap();
}

async fn noted(install: &Install, world: &World) -> Option<Value> {
    let (_, doc) = Writer::open(&install.data_dir.join("state"), world).await.unwrap();
    doc.get::<Value>(&Key::parse("notes/n").unwrap()).unwrap().as_deref().cloned()
}

#[tokio::test]
async fn rollback_puts_a_kept_generation_back_on_an_install_no_daemon_holds() {
    let (_dir, install, world) = install();
    let writer = daemons_writer(&install, &world).await;
    for value in 1..=3 {
        note(&writer, value).await;
    }
    drop(writer);

    rollback(&install, 2, &world).await.unwrap();

    assert_eq!(noted(&install, &world).await, Some(json!(1)), "generation 2 held the first note");
}

#[tokio::test]
async fn rollback_is_refused_while_a_daemon_holds_the_installs_state_and_changes_nothing() {
    let (_dir, install, world) = install();
    let writer = daemons_writer(&install, &world).await;
    note(&writer, 1).await;
    note(&writer, 2).await;

    let refused = rollback(&install, 1, &world).await.err();

    assert!(matches!(refused, Some(RestoreRefusal::Open(OpenRefusal::Held { .. }))), "{refused:?}");
    drop(writer);
    assert_eq!(noted(&install, &world).await, Some(json!(2)));
}

// traces: D8 not "KI-28: stray input dropped"
#[test]
fn rollback_names_its_install_and_generation_and_refuses_anything_else() {
    assert_eq!(
        Job::try_parse_from(["tend-helper", "rollback", "--under", "/tmp/i", "2"]).unwrap(),
        Job::Rollback { under: PathBuf::from("/tmp/i"), generation: 2 }
    );
    assert!(Job::try_parse_from(["tend-helper", "rollback", "--under", "/tmp/i"]).is_err(), "a rollback with no generation picked one");
    assert!(Job::try_parse_from(["tend-helper", "rollback", "--under", "/tmp/i", "2", "--force"]).is_err());
    assert!(Job::try_parse_from(["tend-helper", "rollback", "--under", "/tmp/i", "latest"]).is_err());
}

#[test]
fn the_helpers_rollback_fails_and_says_why_when_no_generation_is_kept() {
    let dir = tempfile::tempdir().unwrap();

    let ran = std::process::Command::new(env!("CARGO_BIN_EXE_tend-helper")).args(["rollback", "--under"]).arg(dir.path()).arg("1").output().unwrap();

    assert_eq!(ran.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&ran.stderr).contains("no state document is kept at generation 1"), "{}", String::from_utf8_lossy(&ran.stderr));
}
