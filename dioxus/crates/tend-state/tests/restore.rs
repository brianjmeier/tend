#![allow(clippy::unwrap_used, clippy::expect_used)]

mod support;

use std::path::Path;

use serde_json::{Value, json};
use support::{Disk, disk, key};
use tend_state::{Change, Doc, OpenRefusal, RestoreRefusal, Revision, Writer, restore};
use tend_world::Install;

fn value(doc: &Doc, k: &str) -> Option<Value> {
    doc.get::<Value>(&key(k)).unwrap().map(|v| (*v).clone())
}

fn install(d: &Disk) -> Install {
    let install = Install::under(d.dir.parent().unwrap());
    assert_eq!(tend_state::folder(&install), d.dir);
    install
}

/// Commits `notes/a` = each of `values` in turn, then lets the writer go.
async fn written(d: &Disk, values: &[i64]) -> Revision {
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let mut last = Revision::default();
    for v in values {
        last = writer
            .commit(|doc| {
                doc.put(key("notes/a"), json!(v)).unwrap();
                Change::Write
            })
            .await
            .unwrap();
    }
    last
}

async fn current(d: &Disk) -> Doc {
    Writer::open(&d.dir, &d.world).await.unwrap().1
}

/// Each kept document file and its bytes.
fn bytes_of(dir: &Path) -> Vec<(String, Vec<u8>)> {
    support::names_in(dir)
        .into_iter()
        .filter(|n| n.starts_with("state.json") && dir.join(n).is_file())
        .map(|n| (n.clone(), std::fs::read(dir.join(n)).unwrap()))
        .collect()
}

// traces: D1 keep "restore(install, generation) puts a kept generation back as the current document, keeping the one it replaces as a generation"
#[tokio::test]
async fn a_restored_generation_is_the_current_document_and_the_one_it_replaces_is_kept() {
    let d = disk();
    written(&d, &[1, 2, 3, 4]).await;

    restore(&install(&d), 3, &d.world).await.unwrap();
    assert_eq!(value(&current(&d).await, "notes/a"), Some(json!(1)));

    restore(&install(&d), 1, &d.world).await.unwrap();
    assert_eq!(value(&current(&d).await, "notes/a"), Some(json!(4)));
}

#[tokio::test]
async fn a_restored_document_takes_a_revision_past_every_kept_one() {
    let d = disk();
    let last = written(&d, &[1, 2, 3]).await;

    let restored = restore(&install(&d), 2, &d.world).await.unwrap();

    assert!(restored > last);
    assert_eq!(current(&d).await.revision(), restored);
}

// traces: D1 keep "it runs only while no daemon holds the writer (the file lock) and refuses otherwise"
#[tokio::test]
async fn a_restore_while_a_daemon_holds_the_writer_is_refused_naming_it_and_changes_nothing() {
    let d = disk();
    written(&d, &[1, 2]).await;
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let before = bytes_of(&d.dir);

    let refused = restore(&install(&d), 1, &d.world).await.unwrap_err();

    let holder = format!("process {}", std::process::id());
    assert!(matches!(&refused, RestoreRefusal::Open(OpenRefusal::Held { by }) if by.contains(&holder)), "{refused:?}");
    assert!(refused.to_string().contains(&holder), "the words the helper shows name the holder: {refused}");
    assert_eq!(bytes_of(&d.dir), before);
    drop(writer);
    assert_eq!(value(&current(&d).await, "notes/a"), Some(json!(2)));
}

#[tokio::test]
async fn a_restore_after_the_current_document_was_set_aside_still_puts_the_generation_back() {
    let d = disk();
    written(&d, &[1, 2, 3]).await;
    std::fs::write(d.dir.join("state.json"), b"broken").unwrap();
    drop(Writer::open(&d.dir, &d.world).await.unwrap());

    restore(&install(&d), 2, &d.world).await.unwrap();

    assert_eq!(value(&current(&d).await, "notes/a"), Some(json!(1)));
}

#[tokio::test]
async fn a_restore_whose_move_the_disk_refuses_fails_and_never_writes_over_the_current_document() {
    let d = disk();
    written(&d, &[1, 2]).await;
    d.files.refuse_renames();
    let before = bytes_of(&d.dir);

    let refused = restore(&install(&d), 1, &d.world).await.unwrap_err();

    assert!(matches!(refused, RestoreRefusal::Write(_)), "{refused:?}");
    assert_eq!(bytes_of(&d.dir), before);
}

#[tokio::test]
async fn a_kept_document_the_disk_cannot_read_refuses_the_restore_and_changes_nothing() {
    let d = disk();
    written(&d, &[1, 2, 3]).await;
    std::fs::remove_file(d.dir.join("state.json.2")).unwrap();
    std::fs::create_dir(d.dir.join("state.json.2")).unwrap();
    let before = bytes_of(&d.dir);

    let refused = restore(&install(&d), 1, &d.world).await.unwrap_err();

    assert!(matches!(refused, RestoreRefusal::Open(OpenRefusal::Io(_))), "{refused:?}");
    assert_eq!(bytes_of(&d.dir), before);
}

#[tokio::test]
async fn a_generation_that_is_not_kept_is_refused() {
    let d = disk();
    written(&d, &[1, 2]).await;
    let before = bytes_of(&d.dir);

    for generation in [0, 2, 4] {
        let refused = restore(&install(&d), generation, &d.world).await.unwrap_err();
        assert!(matches!(refused, RestoreRefusal::NotKept(g) if g == generation), "{refused:?}");
    }
    assert_eq!(bytes_of(&d.dir), before);
}

#[tokio::test]
async fn a_generation_that_does_not_read_back_whole_is_refused_and_changes_nothing() {
    let d = disk();
    written(&d, &[1, 2]).await;
    std::fs::write(d.dir.join("state.json.1"), br#"{"schema":1,"revision":1,"root":"0000000000000000000000000000000000000000000000000000000000000000"}"#)
        .unwrap();
    let before = bytes_of(&d.dir);

    let refused = restore(&install(&d), 1, &d.world).await.unwrap_err();

    assert!(matches!(&refused, RestoreRefusal::Unreadable(_)), "{refused:?}");
    assert_eq!(bytes_of(&d.dir), before);
    assert_eq!(value(&current(&d).await, "notes/a"), Some(json!(2)));
}

#[tokio::test]
async fn a_generation_newer_than_this_build_is_refused_and_changes_nothing() {
    let d = disk();
    written(&d, &[1, 2]).await;
    std::fs::write(d.dir.join("state.json.1"), format!(r#"{{"schema":{},"revision":1,"root":null}}"#, tend_state::SCHEMA + 1)).unwrap();
    let before = bytes_of(&d.dir);

    let refused = restore(&install(&d), 1, &d.world).await.unwrap_err();

    assert!(matches!(&refused, RestoreRefusal::Unreadable(why) if why.contains("newer")), "{refused:?}");
    assert_eq!(bytes_of(&d.dir), before);
}
