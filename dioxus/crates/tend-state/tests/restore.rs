#![allow(clippy::unwrap_used, clippy::expect_used)]

mod support;

use serde_json::{Value, json};
use support::disk;
use tend_state::{Change, Key, OpenRefusal, RestoreRefusal, Writer};

async fn note(writer: &Writer, value: i64) {
    writer
        .commit(|doc| {
            doc.put(Key::parse("notes/n").unwrap(), json!(value)).unwrap();
            Change::Write
        })
        .await
        .unwrap();
}

fn n(doc: &tend_state::Doc) -> Option<Value> {
    doc.get::<Value>(&Key::parse("notes/n").unwrap()).unwrap().as_deref().cloned()
}

// traces: D1 keep "puts a kept generation back as the current document, keeping the one it replaces as a generation"
#[tokio::test]
async fn a_restored_generation_is_the_document_the_next_writer_opens_and_the_one_it_replaced_is_kept() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    for value in 1..=3 {
        note(&writer, value).await;
    }
    drop(writer);

    Writer::restore(&d.dir, &d.world, 2).await.unwrap();

    let (writer, doc) = Writer::open(&d.dir, &d.world).await.unwrap();
    assert_eq!(n(&doc), Some(json!(1)), "generation 2 held the first note");
    drop(writer);
    Writer::restore(&d.dir, &d.world, 1).await.unwrap();
    let (_, doc) = Writer::open(&d.dir, &d.world).await.unwrap();
    assert_eq!(n(&doc), Some(json!(3)), "the document the restore replaced is kept as generation 1");
}

// traces: D1 keep "it runs only while no daemon holds the writer (the file lock) and refuses otherwise"
#[tokio::test]
async fn a_restore_while_a_writer_holds_the_folder_is_refused_and_changes_nothing() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    note(&writer, 1).await;
    note(&writer, 2).await;

    let refused = Writer::restore(&d.dir, &d.world, 1).await.err();
    assert!(matches!(refused, Some(RestoreRefusal::Open(OpenRefusal::Held { .. }))), "{refused:?}");
    drop(writer);
    let (_, doc) = Writer::open(&d.dir, &d.world).await.unwrap();
    assert_eq!(n(&doc), Some(json!(2)));
}

// traces: D1 keep "puts a kept generation back as the current document"
#[tokio::test]
async fn a_generation_that_is_not_kept_is_refused() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    note(&writer, 1).await;
    drop(writer);

    assert!(matches!(Writer::restore(&d.dir, &d.world, 0).await, Err(RestoreRefusal::NotKept(0))));
    assert!(matches!(Writer::restore(&d.dir, &d.world, 3).await, Err(RestoreRefusal::NotKept(3))));
    assert!(matches!(Writer::restore(&d.dir, &d.world, 4).await, Err(RestoreRefusal::NotKept(4))));
}
