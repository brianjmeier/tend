use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::Deserialize;
use tend_client::{BoardStream, Client};
use tend_wire::board::{Shape, Snapshot};
use tend_wire::transcript::{Part, TranscriptRead, TranscriptRequest};
use tokio::process::{Child, Command};

struct IsolatedDaemon {
    child: Child,
    socket: PathBuf,
}

impl IsolatedDaemon {
    async fn start(worktree: &Path, root: &Path) -> Self {
        let state = root.join("state");
        if state.exists() {
            std::fs::remove_dir_all(&state).unwrap();
        }
        for dir in ["stations/chats", "home", "gcloud", "unused", "state"] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
        }
        std::fs::set_permissions(&state, std::os::unix::fs::PermissionsExt::from_mode(0o700)).unwrap();
        let fake_pi = worktree.join("tests/acceptance/agents/fake-pi");
        std::fs::write(
            root.join("stations/chats/tend.station.ts"),
            format!(
                "import {{ defineStation, local }} from \"tend\"\nimport {{ zellij }} from \"tend/terminals\"\nimport {{ pi }} from \"tend/agents\"\n\nexport default defineStation({{\n  id: \"chats\",\n  title: \"Chats\",\n  machine: local({{ terminal: zellij(), agent: pi({{ executable: {:?} }}) }}),\n}})\n",
                fake_pi.display().to_string()
            ),
        )
        .unwrap();
        let socket = state.join("tend.sock");
        let child = Command::new("bun")
            .current_dir(worktree)
            .env("HOME", root.join("home"))
            .env("CLOUDSDK_CONFIG", root.join("gcloud"))
            .env("TEND_RELAY_URL", "ws://127.0.0.1:9")
            .env_remove("TEND_SOCKET")
            .arg(worktree.join("apps/daemon/src/bootstrap/sidecar-entry.ts"))
            .arg("--socket-path")
            .arg(&socket)
            .arg("--stations-directory")
            .arg(root.join("stations"))
            .arg("--linux-runtime-path")
            .arg(root.join("unused/linux-runtime.gz"))
            .arg("--linux-daemon-bundle-path")
            .arg(root.join("unused/linux-daemon.mjs"))
            .arg("--linux-artifact-descriptor-path")
            .arg(root.join("unused/linux-artifact.json"))
            .stdin(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .expect("bun is not on PATH; run through `nix develop --command`");
        Self { child, socket }
    }

    async fn stop(mut self) {
        let pid = self.child.id().unwrap();
        let status = std::process::Command::new("kill").arg("-TERM").arg(pid.to_string()).status().unwrap();
        assert!(status.success());
        let exit = tokio::time::timeout(Duration::from_secs(30), self.child.wait()).await.unwrap().unwrap();
        assert!(exit.success(), "daemon exited {exit}");
        assert!(!self.socket.exists());
    }
}

async fn until<T, F: AsyncFnMut() -> Option<T>>(what: &str, mut probe: F) -> T {
    for _ in 0..300 {
        if let Some(value) = probe().await {
            return value;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    panic!("timed out waiting for {what}");
}

async fn board_until(board: &mut BoardStream, wanted: impl Fn(&Snapshot) -> bool) {
    while !board.latest().is_some_and(&wanted) {
        let next = tokio::time::timeout(Duration::from_secs(30), board.next()).await;
        assert!(next.expect("a snapshot within 30s").unwrap().is_some(), "the board stream ended");
    }
}

#[derive(Deserialize)]
struct Spawned {
    id: String,
}

fn drawn(snapshot: &Snapshot, session: &str) -> bool {
    snapshot.stations.iter().flat_map(|station| &station.sessions).any(|s| {
        s.id == session
            && s.conversation.as_ref().is_some_and(|c| {
                c.boards.get("b-poc").is_some_and(|board| {
                    board.shapes.iter().any(|shape| matches!(shape, Shape::Rect(rect) if rect.id == "a" && rect.text.as_deref() == Some("parse")))
                })
            })
    })
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "starts an isolated daemon from this worktree under .cache/dioxus-poc"]
async fn reads_a_real_session_board_and_chat() {
    let worktree = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..").canonicalize().unwrap();
    let root = worktree.join(".cache/dioxus-poc");
    let daemon = IsolatedDaemon::start(&worktree, &root).await;
    let client = Client::new(&daemon.socket);

    let health = until("health", async || client.health().await.ok()).await;
    assert_eq!(health.status, "ready");

    let mut board = client.board().await.unwrap();
    board_until(&mut board, |snapshot| snapshot.stations.iter().any(|station| station.id == "chats")).await;

    let spawned: Spawned = client
        .rpc(
            "sessions.spawn",
            &serde_json::json!({
                "stationId": "chats",
                "displayName": "POC chat",
                "conversation": {"keepAlive": false, "prompt": "hello wire"},
                "invocationId": "poc-spawn-1",
            }),
        )
        .await
        .unwrap();

    let _: serde_json::Value = client
        .rpc(
            "board.patch",
            &serde_json::json!({
                "session": spawned.id,
                "board": "b-poc",
                "create": true,
                "ops": [{"op": "add", "shape": {"id": "a", "kind": "rect", "x": 40, "y": 40, "w": 160, "h": 56, "text": "parse"}}],
                "invocationId": "poc-patch-1",
            }),
        )
        .await
        .unwrap();

    board_until(&mut board, |snapshot| drawn(snapshot, &spawned.id)).await;

    let request = TranscriptRequest { id: spawned.id.clone(), read: TranscriptRead::Recent };
    until("the agent's answer", async || {
        let transcript = client.transcript(&request).await.unwrap();
        transcript
            .items
            .iter()
            .flat_map(|row| &row.item.parts)
            .any(|part| matches!(part, Part::Text { text } if text.contains("You said: hello wire")))
            .then_some(())
    })
    .await;

    drop(board);
    daemon.stop().await;
}
