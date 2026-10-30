#![allow(clippy::unwrap_used, clippy::expect_used)]

mod support;

use serde_json::json;
use support::{disk, key};
use tend_state::{Change, Writer};

#[tokio::test]
async fn a_daemon_can_open_the_writer_and_commit_from_a_spawned_task() {
    let d = disk();
    let (dir, world) = (d.dir.clone(), d.world.clone());
    let revision = tokio::spawn(async move {
        let (writer, _) = Writer::open(&dir, &world).await.unwrap();
        writer
            .commit(|doc| {
                doc.put(key("notes/a"), json!(1)).unwrap();
                Change::Write
            })
            .await
            .unwrap()
    })
    .await
    .unwrap();
    assert_eq!(revision.to_string(), "1");
}
