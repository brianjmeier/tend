#![allow(clippy::unwrap_used, clippy::expect_used)]

mod support;

use serde_json::{Value, json};
use support::{disk, key, names_in};
use tend_state::{Change, Doc, OpenRefusal, Revision, SCHEMA, Writer};

fn value(doc: &Doc, k: &str) -> Option<Value> {
    doc.get::<Value>(&key(k)).unwrap().map(|v| (*v).clone())
}

async fn put(writer: &Writer, k: &str, v: Value) -> Revision {
    writer
        .commit(|doc| {
            doc.put(key(k), v).unwrap();
            Change::Write
        })
        .await
        .unwrap()
}

#[tokio::test]
async fn a_fresh_folder_opens_empty_and_writes_nothing() {
    let d = disk();
    let (writer, doc) = Writer::open(&d.dir, &d.world).await.unwrap();
    assert_eq!(doc.revision(), Revision::default());
    assert!(doc.is_empty());
    assert!(d.files.take_written().is_empty());
    assert_eq!(writer.opened().read_schema, SCHEMA);
}

#[tokio::test]
async fn a_change_that_refuses_writes_nothing_and_one_that_answers_is_written() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();

    let refused = writer
        .try_commit(|doc| {
            doc.put(key("notes/a"), json!(1)).unwrap();
            Err::<(), _>("no")
        })
        .await
        .unwrap();
    assert_eq!(refused, Err("no"));
    assert_eq!(value(&writer.watch().borrow(), "notes/a"), None, "a refused change was written");

    let answered = writer
        .try_commit(|doc| {
            doc.put(key("notes/a"), json!(2)).unwrap();
            Ok::<_, ()>("kept")
        })
        .await
        .unwrap();
    assert_eq!(answered, Ok("kept"));
    assert_eq!(value(&writer.watch().borrow(), "notes/a"), Some(json!(2)));
}

#[tokio::test]
async fn a_writer_that_lets_go_frees_the_folder_for_the_next_at_once_and_writes_nothing_after() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let kept = std::sync::Arc::new(writer);
    let still_held = kept.clone();
    put(&kept, "notes/a", json!(1)).await;

    kept.let_go();
    let (next, doc) = Writer::open(&d.dir, &d.world).await.expect("a writer that let go still holds the folder");
    let late = still_held.commit(|doc| {
        doc.put(key("notes/a"), json!(2)).unwrap();
        Change::Write
    });

    assert!(late.await.is_err(), "a writer that let go still writes");
    assert_eq!(value(&doc, "notes/a"), Some(json!(1)));
    assert_eq!(value(&next.watch().borrow(), "notes/a"), Some(json!(1)));
}

#[tokio::test]
async fn a_commit_survives_a_reopen() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    put(&writer, "journal/x", json!(0)).await;
    put(&writer, "notes/a", json!({"words": "kept"})).await;
    let revision = put(&writer, "notes/b", json!(2)).await;
    drop(writer);

    let (_, doc) = Writer::open(&d.dir, &d.world).await.unwrap();
    assert_eq!(doc.revision(), revision);
    assert_eq!(revision.to_string(), "3");
    assert!(!doc.is_empty());
    assert_eq!(value(&doc, "notes/a"), Some(json!({"words": "kept"})));
    assert_eq!(value(&doc, "notes/b"), Some(json!(2)));
    assert_eq!(doc.keys("notes").map(ToString::to_string).collect::<Vec<_>>(), ["notes/a", "notes/b"]);
}

#[tokio::test]
async fn a_removed_part_stays_removed_after_a_reopen() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    put(&writer, "notes/a", json!(1)).await;
    writer
        .commit(|doc| {
            doc.remove(&key("notes/a"));
            Change::Write
        })
        .await
        .unwrap();
    drop(writer);

    let (_, doc) = Writer::open(&d.dir, &d.world).await.unwrap();
    assert_eq!(value(&doc, "notes/a"), None);
    assert!(doc.is_empty());
}

#[tokio::test]
async fn a_discarded_change_writes_nothing_and_keeps_the_revision() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let before = put(&writer, "notes/a", json!(1)).await;
    d.files.take_written();

    let after = writer
        .commit(|doc| {
            doc.put(key("notes/a"), json!(2)).unwrap();
            Change::Discard
        })
        .await
        .unwrap();

    assert_eq!(after, before);
    assert!(d.files.take_written().is_empty());
    assert_eq!(value(&writer.watch().borrow(), "notes/a"), Some(json!(1)));
}

#[tokio::test]
async fn a_commit_that_changes_nothing_writes_nothing() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let before = put(&writer, "notes/a", json!(1)).await;
    d.files.take_written();

    let after = put(&writer, "notes/a", json!(1)).await;

    assert_eq!(after, before);
    assert!(d.files.take_written().is_empty());
}

#[tokio::test]
async fn watchers_see_each_committed_revision() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let mut watching = writer.watch();
    let revision = put(&writer, "notes/a", json!("seen")).await;

    watching.changed().await.unwrap();
    let seen = watching.borrow_and_update().clone();
    assert_eq!(seen.revision(), revision);
    assert_eq!(value(&seen, "notes/a"), Some(json!("seen")));
}

// traces: D1 keep "written in the same commit as the step's spawn (D33)"
#[tokio::test]
async fn a_run_journal_step_and_its_spawn_land_in_one_commit_or_not_at_all() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let step = json!({"session": "s-quiet-heron", "answer": null});
    let spawned = json!({"callsign": "quiet-heron"});
    let one_commit = |doc: &mut Doc| {
        doc.put(key("journal/run-1/9f2c"), step.clone()).unwrap();
        doc.put(key("sessions/s-quiet-heron"), spawned.clone()).unwrap();
        Change::Write
    };

    d.files.refuse_the_document(true);
    let fault = writer.commit(one_commit).await.unwrap_err();
    assert!(fault.to_string().contains("the disk is full"), "{fault}");
    assert_eq!(value(&writer.watch().borrow(), "journal/run-1/9f2c"), None);
    drop(writer);
    d.files.refuse_the_document(false);
    let (writer, doc) = Writer::open(&d.dir, &d.world).await.unwrap();
    assert_eq!((value(&doc, "journal/run-1/9f2c"), value(&doc, "sessions/s-quiet-heron")), (None, None));

    writer.commit(one_commit).await.unwrap();
    drop(writer);
    let (_, doc) = Writer::open(&d.dir, &d.world).await.unwrap();
    assert_eq!(value(&doc, "journal/run-1/9f2c"), Some(step));
    assert_eq!(value(&doc, "sessions/s-quiet-heron"), Some(spawned));
}

#[tokio::test]
async fn an_unreadable_document_is_set_aside_and_the_kept_one_boots() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    put(&writer, "notes/a", json!(1)).await;
    let kept = put(&writer, "notes/a", json!(2)).await;
    put(&writer, "notes/a", json!(3)).await;
    drop(writer);
    std::fs::write(d.dir.join("state.json"), b"{ not json").unwrap();

    let (writer, doc) = Writer::open(&d.dir, &d.world).await.unwrap();

    assert_eq!(doc.revision(), kept);
    assert_eq!(value(&doc, "notes/a"), Some(json!(2)));
    let opened = writer.opened();
    assert_eq!(opened.generation, 1);
    assert_eq!(opened.set_aside.len(), 1);
    assert_eq!(std::fs::read(&opened.set_aside[0]).unwrap(), b"{ not json");
    assert!(!d.dir.join("state.json").exists());
}

#[tokio::test]
async fn with_no_readable_generation_it_starts_empty_with_each_set_aside() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let mut served = Revision::default();
    for n in 0..4 {
        served = put(&writer, "notes/a", json!(n)).await;
    }
    drop(writer);
    std::fs::remove_dir_all(d.dir.join("parts")).unwrap();

    let (writer, doc) = Writer::open(&d.dir, &d.world).await.unwrap();

    assert!(doc.is_empty());
    assert!(doc.revision() > served, "a client served {served} is never told the empty document is unchanged");
    assert_eq!(writer.opened().set_aside.len(), 4);
    let kept: Vec<String> = names_in(&d.dir).into_iter().filter(|n| n.starts_with("state.json") && !n.contains(".rejected-")).collect();
    assert_eq!(kept, ["state.json"]);
}

#[tokio::test]
async fn the_oldest_kept_generation_still_boots() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let revisions = [put(&writer, "notes/a", json!(1)).await, put(&writer, "notes/a", json!(2)).await];
    for n in 3..=5 {
        put(&writer, "notes/a", json!(n)).await;
    }
    drop(writer);
    drop(Writer::open(&d.dir, &d.world).await.unwrap());
    for broken in ["state.json", "state.json.1", "state.json.2"] {
        std::fs::write(d.dir.join(broken), b"broken").unwrap();
    }

    let (writer, doc) = Writer::open(&d.dir, &d.world).await.unwrap();

    assert_eq!(writer.opened().generation, 3);
    assert_eq!(doc.revision(), revisions[1]);
    assert_eq!(value(&doc, "notes/a"), Some(json!(2)));
}

#[tokio::test]
async fn parts_no_kept_generation_names_are_removed() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    for n in 0..20 {
        put(&writer, "notes/a", json!(n)).await;
    }

    // four kept documents, each naming its value and the three nodes above it
    let kept = names_in(&d.dir.join("parts")).len();
    assert!(kept <= 16, "{kept} parts kept");
}

#[tokio::test]
async fn parts_a_crash_left_behind_are_swept_at_open() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    put(&writer, "notes/a", json!(1)).await;
    drop(writer);
    let stray = d.dir.join("parts").join(format!("{}.json", "0".repeat(64)));
    std::fs::write(&stray, b"left by a crash").unwrap();

    Writer::open(&d.dir, &d.world).await.unwrap();

    assert!(!stray.exists());
}

#[tokio::test]
async fn a_newer_schema_is_refused_and_left_in_place() {
    let d = disk();
    std::fs::create_dir_all(&d.dir).unwrap();
    let newer = format!(r#"{{"schema":{},"revision":4,"root":null}}"#, SCHEMA + 1);
    std::fs::write(d.dir.join("state.json"), &newer).unwrap();

    let refused = Writer::open(&d.dir, &d.world).await.err();

    assert_eq!(refused, Some(OpenRefusal::Newer { found: SCHEMA + 1, ours: SCHEMA }));
    let words = refused.unwrap().to_string();
    assert!(words.contains(&format!("schema {}", SCHEMA + 1)) && words.contains(&format!("this build's {SCHEMA}")), "{words}");
    assert_eq!(std::fs::read_to_string(d.dir.join("state.json")).unwrap(), newer);
}

// traces: D1 not "a rung that reads the TS state document"
#[tokio::test]
async fn the_ts_state_document_is_never_read() {
    let d = disk();
    std::fs::create_dir_all(&d.dir).unwrap();
    let ts = r#"{"schemaVersion":42,"revision":900,"stations":[{"id":"workers","sessions":[]}]}"#;
    std::fs::write(d.dir.join("state-document.json"), ts).unwrap();

    let (writer, doc) = Writer::open(&d.dir, &d.world).await.unwrap();

    assert!(doc.is_empty());
    assert_eq!(doc.revision(), Revision::default());
    assert!(writer.opened().set_aside.is_empty());
    assert_eq!(std::fs::read_to_string(d.dir.join("state-document.json")).unwrap(), ts);
}

// traces: D1 not "Ad hoc backfills outside the ladder"
#[tokio::test]
async fn opening_a_document_of_this_schema_changes_nothing_in_it() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let revision = put(&writer, "notes/a", json!({"only": "this"})).await;
    drop(writer);
    d.files.take_written();

    let (writer, doc) = Writer::open(&d.dir, &d.world).await.unwrap();

    assert!(d.files.take_written().is_empty());
    assert_eq!(doc.revision(), revision);
    assert_eq!(value(&doc, "notes/a"), Some(json!({"only": "this"})));
    assert_eq!(writer.opened().read_schema, SCHEMA);
}

#[test]
fn a_key_takes_only_its_grammar() {
    for good in ["notes/a", "journal/run-1/9f2c", "sessions/s-quiet-heron", "a.b_c:d@e"] {
        assert!(tend_state::Key::parse(good).is_ok(), "{good}");
    }
    assert!(tend_state::Key::parse("a b").unwrap_err().to_string().contains("\"a b\""));
    for bad in ["", "/front", "trail/", "a//b", "a b", "a\nb", "ü"] {
        assert!(tend_state::Key::parse(bad).is_err(), "{bad:?}");
    }
}

#[test]
fn a_key_holds_a_gardens_choice_of_the_longest_setting_and_a_scarfs_store_key_and_not_one_byte_more() {
    let choice = format!("settings/gardens/{}/{}", "g".repeat(128), "s".repeat(134));
    let longest = format!("stores/scarf/{}/{}/{}", "g".repeat(128), "s".repeat(128), "h".repeat(64));
    assert_eq!(longest.len(), 335);
    assert!(tend_state::Key::parse(&choice).is_ok());
    assert!(tend_state::Key::parse(&longest).is_ok());
    assert!(tend_state::Key::parse(&format!("{longest}s")).is_err());
}

#[tokio::test]
async fn a_document_of_schema_zero_is_set_aside() {
    let d = disk();
    std::fs::create_dir_all(&d.dir).unwrap();
    std::fs::write(d.dir.join("state.json"), r#"{"schema":0,"revision":4,"root":null}"#).unwrap();

    let (writer, doc) = Writer::open(&d.dir, &d.world).await.unwrap();

    assert_eq!(doc.revision(), Revision::default());
    assert_eq!(writer.opened().set_aside.len(), 1);
}

#[tokio::test]
async fn a_document_that_cannot_be_read_at_all_refuses_the_open() {
    let d = disk();
    std::fs::create_dir_all(d.dir.join("state.json")).unwrap();

    let refused = Writer::open(&d.dir, &d.world).await.err();

    assert!(matches!(refused, Some(OpenRefusal::Io(_))), "{refused:?}");
    assert!(d.dir.join("state.json").is_dir());
}

#[tokio::test]
async fn a_part_a_kept_document_holds_is_not_written_again() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let back = json!({"words": "the same again"});
    put(&writer, "notes/a", back.clone()).await;
    put(&writer, "notes/a", json!(2)).await;
    d.files.take_written();

    put(&writer, "notes/a", back.clone()).await;
    writer
        .commit(|doc| {
            doc.put(key("notes/b"), json!("twice")).unwrap();
            doc.put(key("notes/c"), json!("twice")).unwrap();
            Change::Write
        })
        .await
        .unwrap();

    let written = d.files.take_written();
    let times = |v: &Value| written.iter().filter(|(_, b)| **b == serde_json::to_vec(v).unwrap()).count();
    assert_eq!((times(&back), times(&json!("twice"))), (0, 1));
}

#[tokio::test]
async fn a_commit_that_cannot_keep_the_document_before_it_fails_and_keeps_the_revision() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    let before = put(&writer, "notes/a", json!(1)).await;
    std::fs::create_dir_all(d.dir.join("state.json.1").join("in the way")).unwrap();

    let failed = writer
        .commit(|doc| {
            doc.put(key("notes/a"), json!(2)).unwrap();
            Change::Write
        })
        .await;

    assert!(failed.is_err());
    assert_eq!(writer.watch().borrow().revision(), before);
}

#[tokio::test]
async fn a_reopened_document_changed_in_one_part_keeps_every_other_part() {
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    writer
        .commit(|doc| {
            for n in 0..400 {
                doc.put(key(&format!("notes/n-{n}")), json!(n)).unwrap();
            }
            Change::Write
        })
        .await
        .unwrap();
    drop(writer);

    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    for n in [7, 211, 399] {
        put(&writer, &format!("notes/n-{n}"), json!(-n)).await;
    }
    drop(writer);

    let (_, doc) = Writer::open(&d.dir, &d.world).await.unwrap();
    assert_eq!(doc.keys("notes").count(), 400);
    for n in 0..400 {
        let expected = if [7, 211, 399].contains(&n) { json!(-n) } else { json!(n) };
        assert_eq!(value(&doc, &format!("notes/n-{n}")), Some(expected), "notes/n-{n}");
    }
}

#[tokio::test]
async fn a_part_the_disk_cannot_read_now_refuses_the_open_and_sets_nothing_aside() {
    use std::os::unix::fs::PermissionsExt;
    let d = disk();
    let (writer, _) = Writer::open(&d.dir, &d.world).await.unwrap();
    put(&writer, "notes/a", json!(1)).await;
    put(&writer, "notes/a", json!(2)).await;
    drop(writer);
    let parts = d.dir.join("parts");
    let kept = names_in(&parts);
    std::fs::set_permissions(&parts, std::fs::Permissions::from_mode(0o000)).unwrap();

    let refused = Writer::open(&d.dir, &d.world).await.err();

    std::fs::set_permissions(&parts, std::fs::Permissions::from_mode(0o700)).unwrap();
    assert!(matches!(refused, Some(OpenRefusal::Io(_))), "{refused:?}");
    assert!(names_in(&d.dir).iter().all(|n| !n.contains(".rejected-")));
    assert_eq!(names_in(&parts), kept);
    let (_, doc) = Writer::open(&d.dir, &d.world).await.unwrap();
    assert_eq!(value(&doc, "notes/a"), Some(json!(2)));
}

#[tokio::test]
async fn a_tree_node_of_the_wrong_width_sets_its_document_aside() {
    use sha2::{Digest, Sha256};
    let d = disk();
    let node = format!(r#"{{"branch":[{}]}}"#, vec!["null"; 17].join(","));
    let name: String = Sha256::digest(node.as_bytes()).iter().map(|b| format!("{b:02x}")).collect();
    std::fs::create_dir_all(d.dir.join("parts")).unwrap();
    std::fs::write(d.dir.join("parts").join(format!("{name}.json")), &node).unwrap();
    std::fs::write(d.dir.join("state.json"), format!(r#"{{"schema":1,"revision":3,"root":"{name}"}}"#)).unwrap();

    let (writer, doc) = Writer::open(&d.dir, &d.world).await.unwrap();

    assert_eq!(writer.opened().set_aside.len(), 1);
    assert!(doc.is_empty());
}
