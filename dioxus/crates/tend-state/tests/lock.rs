#![allow(clippy::unwrap_used, clippy::expect_used)]

mod support;

use support::disk;
use tend_state::{OpenRefusal, Writer};

fn held_by(refused: Option<OpenRefusal>) -> String {
    match refused {
        Some(OpenRefusal::Held { by }) => by,
        other => panic!("expected a refusal naming the holder, got {other:?}"),
    }
}

// traces: D1 test "while one writer holds the state directory, a second Writer::open is refused naming the holder"
#[tokio::test]
async fn a_second_writer_on_one_folder_is_refused_naming_the_holder() {
    let d = disk();
    let (first, _) = Writer::open(&d.dir, &d.world).await.unwrap();

    let by = held_by(Writer::open(&d.dir, &d.world).await.err());
    assert!(by.contains(&format!("process {}", std::process::id())), "{by}");
    assert!(by.contains("2026-01-05T09:00:00Z"), "{by}");

    drop(first);
    assert!(Writer::open(&d.dir, &d.world).await.is_ok());
}

// traces: D1 test "while one writer holds the state directory, a second Writer::open is refused naming the holder"
#[tokio::test]
async fn the_writers_lock_holds_over_the_fake_worlds_files() {
    let fake = tend_world::World::fake();
    let dir = std::path::Path::new("/state");
    let (first, _) = Writer::open(dir, &fake.world).await.unwrap();

    let by = held_by(Writer::open(dir, &fake.world).await.err());
    assert!(by.contains(&format!("process {}", std::process::id())), "{by}");

    drop(first);
    assert!(Writer::open(dir, &fake.world).await.is_ok());
}

// traces: D1 test "while one writer holds the state directory, a second Writer::open is refused naming the holder"
#[tokio::test]
async fn a_holder_that_has_not_written_its_name_is_still_named_in_the_refusal() {
    let d = disk();
    d.files.hold_unnamed();

    let by = held_by(Writer::open(&d.dir, &d.world).await.err());

    assert_eq!(by, "a writer that has not named itself yet");
}
