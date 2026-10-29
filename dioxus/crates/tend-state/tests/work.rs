#![allow(clippy::unwrap_used, clippy::expect_used)]

mod support;

use std::cell::Cell;

use serde::{Deserialize, Deserializer};
use serde_json::{Value, json};
use support::{disk, key};
use tend_state::{Change, Doc, Writer};

thread_local! {
    static DECODED: Cell<usize> = const { Cell::new(0) };
}

/// A part read through this type counts each time it is decoded.
struct Counted;

impl<'de> Deserialize<'de> for Counted {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Value::deserialize(d)?;
        DECODED.with(|n| n.set(n.get() + 1));
        Ok(Counted)
    }
}

fn decoded() -> usize {
    DECODED.with(Cell::get)
}

/// What a board read does: every part, once.
fn read_board(doc: &Doc) {
    for k in doc.keys("") {
        doc.get::<Counted>(k).unwrap().unwrap();
    }
}

fn assignment(n: usize, settled: &str) -> Value {
    json!({"item": format!("item-{}", n % 300), "worker": format!("s-worker-{n}"), "settled": settled, "note": "x".repeat(40)})
}

async fn fixture(writer: &Writer) {
    writer
        .commit(|doc| {
            for n in 0..300 {
                doc.put(key(&format!("items/item-{n}")), json!({"title": format!("item {n}"), "head": "c".repeat(40)})).unwrap();
            }
            for n in 0..3_300 {
                doc.put(key(&format!("assignments/a-{n}")), assignment(n, "pushed")).unwrap();
            }
            Change::Write
        })
        .await
        .unwrap();
}

// traces: D1 test "a commit that changes one assignment hands Files::write_atomic only the parts it changed"
#[tokio::test]
async fn a_commit_that_changes_one_assignment_writes_only_what_changed() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    fixture(&writer).await;
    let whole: usize = d.files.take_written().iter().map(|(_, b)| b.len()).sum();

    let changed = assignment(1_234, "merged");
    writer
        .commit(|doc| {
            doc.put(key("assignments/a-1234"), changed.clone()).unwrap();
            Change::Write
        })
        .await
        .unwrap();

    let written = d.files.take_written();
    let bytes: usize = written.iter().map(|(_, b)| b.len()).sum();
    let encoded = serde_json::to_vec(&changed).unwrap();
    assert_eq!(written.iter().filter(|(_, b)| **b == encoded).count(), 1, "the changed assignment is written once");
    assert!(bytes < 8 * 1024, "{bytes} bytes written for one assignment");
    assert!(whole > 300 * 1024, "the fixture is {whole} bytes");
}

// traces: D1 test "a board read decodes each part once per revision (reads counted)"
#[tokio::test]
async fn a_board_read_decodes_each_part_once_per_revision() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    fixture(&writer).await;
    drop(writer);
    let (writer, doc) = Writer::open(&d.dir, &d.world).await.unwrap();
    let start = decoded();

    read_board(&doc);
    read_board(&doc);
    assert_eq!(decoded() - start, 3_600);

    writer
        .commit(|doc| {
            doc.put(key("assignments/a-7"), assignment(7, "merged")).unwrap();
            Change::Write
        })
        .await
        .unwrap();
    let next = writer.watch().borrow().clone();
    read_board(&next);
    read_board(&next);
    assert_eq!(decoded() - start, 3_601, "only the changed part is decoded again");
}
