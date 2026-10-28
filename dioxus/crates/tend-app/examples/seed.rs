use std::time::Duration;

use serde::Deserialize;
use serde_json::json;
use tend_client::Client;
use tend_wire::transcript::{Part, TranscriptRead, TranscriptRequest};

#[derive(Deserialize)]
struct Spawned {
    id: String,
}

async fn until_said(client: &Client, id: &str, said: &str) {
    let request = TranscriptRequest { id: id.into(), read: TranscriptRead::Recent };
    for _ in 0..600 {
        let transcript = client.transcript(&request).await.unwrap();
        if transcript.items.iter().flat_map(|row| &row.item.parts).any(|part| matches!(part, Part::Text { text } if text.contains(said))) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    panic!("the agent never said {said:?}");
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let mut args = std::env::args().skip(1);
    let (Some(flag), Some(socket), None) = (args.next(), args.next(), args.next()) else {
        panic!("usage: seed --socket <path>");
    };
    assert_eq!(flag, "--socket", "usage: seed --socket <path>");
    let client = Client::new(socket);
    let run = std::process::id();
    for _ in 0..300 {
        if client.health().await.is_ok() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }

    let spawned: Spawned = client
        .rpc(
            "sessions.spawn",
            &json!({
                "stationId": "chats",
                "displayName": format!("POC chat {run}"),
                "conversation": {"keepAlive": false, "prompt": "hello wire"},
                "invocationId": format!("seed-spawn-{run}"),
            }),
        )
        .await
        .unwrap();
    until_said(&client, &spawned.id, "You said: hello wire").await;

    let _: serde_json::Value = client
        .rpc(
            "sessions.prompt",
            &json!({"id": spawned.id, "message": "draw the plan", "delivery": "steer", "recall": null, "invocationId": format!("seed-prompt-{run}")}),
        )
        .await
        .unwrap();
    until_said(&client, &spawned.id, "You said: draw the plan").await;

    let shapes = [
        json!({"id": "parse", "kind": "rect", "x": 40, "y": 40, "w": 160, "h": 56, "text": "parse"}),
        json!({"id": "plan", "kind": "ellipse", "x": 280, "y": 40, "w": 140, "h": 56, "text": "plan"}),
        json!({"id": "ok", "kind": "diamond", "x": 500, "y": 28, "w": 100, "h": 80, "text": "ok?"}),
        json!({"id": "a1", "kind": "arrow", "from": "parse", "to": "plan"}),
        json!({"id": "a2", "kind": "arrow", "from": "plan", "to": "ok", "text": "then"}),
        json!({"id": "note", "kind": "text", "x": 40, "y": 150, "text": "seeded by examples/seed.rs"}),
        json!({"id": "page", "kind": "html", "x": 40, "y": 180, "w": 300, "h": 160, "html": "<p>agent page</p>"}),
    ];
    let ops: Vec<serde_json::Value> = shapes.into_iter().map(|shape| json!({"op": "add", "shape": shape})).collect();
    let _: serde_json::Value = client
        .rpc("board.patch", &json!({"session": spawned.id, "board": "b-poc", "create": true, "ops": ops, "invocationId": format!("seed-patch-{run}")}))
        .await
        .unwrap();
    println!("seeded session {}", spawned.id);
}
