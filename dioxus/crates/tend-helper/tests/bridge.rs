#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use clap::Parser;
use futures::future::BoxFuture;
use serde_json::{Value, json};
use tend_helper::{Daemon, HOOK_BLOCKS, Job, hook, mcp};
use tend_sdk::testing::FakeMcpTools;
use tend_sdk::{Listed, McpTools, Schema, ToolId, ToolListing};
use tend_serve::{BuildId, Server, Snapshot, Speakers};
use tend_wire::next::{Answer, Done, Refusal, RefusalKind, SessionId};
use tend_world::{FakeWorld, World};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream, Lines};
use tokio::sync::watch;
use tokio::task::JoinHandle;

const CREDENTIAL: &str = "0123456789abcdef0123456789abcdef";

fn session() -> SessionId {
    SessionId::parse("s-quiet-heron").unwrap()
}

fn tool(text: &str) -> ToolId {
    ToolId::parse(text).unwrap()
}

fn listing(tools: &[&str]) -> ToolListing {
    ToolListing { tools: tools.iter().map(|id| Listed { id: tool(id), input: Schema(json!({ "type": "object" })) }).collect() }
}

struct OneSpeaker;

impl Speakers for OneSpeaker {
    fn speaker(&self, credential: &str) -> Option<SessionId> {
        (credential == CREDENTIAL).then(session)
    }
}

/// Tools that change when a test says so, as a move to another scarf changes them.
struct Changing(Mutex<Arc<FakeMcpTools>>);

impl Changing {
    fn serving(tools: &[&str]) -> Arc<Changing> {
        Arc::new(Changing(Mutex::new(Arc::new(FakeMcpTools::new(listing(tools))))))
    }

    fn become_(&self, tools: &[&str]) {
        *self.0.lock().unwrap() = Arc::new(FakeMcpTools::new(listing(tools)));
    }

    fn now(&self) -> Arc<FakeMcpTools> {
        self.0.lock().unwrap().clone()
    }
}

impl McpTools for Changing {
    fn list(&self, caller: &SessionId) -> ToolListing {
        self.now().list(caller)
    }

    fn call(&self, caller: &SessionId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        let tools = self.now();
        let (caller, tool) = (caller.clone(), tool.clone());
        Box::pin(async move { tools.call(&caller, &tool, input).await })
    }
}

/// One daemon (D2, served for real) on a socket, with tools a test can change and a board it can
/// move. Dropping it takes the daemon down and frees the socket for the next one.
struct FakeDaemon {
    socket: PathBuf,
    tools: Arc<Changing>,
    board: watch::Sender<Snapshot>,
    serving: JoinHandle<()>,
}

impl FakeDaemon {
    async fn up(socket: &Path, tools: &[&str]) -> FakeDaemon {
        let tools = Changing::serving(tools);
        let (board, watching) = watch::channel(Snapshot { revision: 1, stations: json!([]) });
        let mut server = Server::new(BuildId::new("build-7"), Arc::new(OneSpeaker));
        server.stream(watching);
        server.mcp(tools.clone());
        let at = socket.to_owned();
        let serving = tokio::spawn(async move { server.serve(&at).await.unwrap() });
        // The socket's file appears a moment before it listens.
        while tokio::net::UnixStream::connect(&socket).await.is_err() {
            tokio::task::yield_now().await;
        }
        FakeDaemon { socket: socket.to_owned(), tools, board, serving }
    }

    async fn down(self) {
        self.serving.abort();
        let _ = self.serving.await;
        std::fs::remove_file(&self.socket).unwrap();
    }

    fn move_board(&self) {
        self.board.send_modify(|board| board.revision += 1);
    }

    /// Waits until something has read this daemon's listing `n` times: the helper's feed or its
    /// program.
    async fn listed(&self, n: usize) {
        while self.tools.now().listed().len() < n {
            tokio::task::yield_now().await;
        }
    }
}

/// The program's side of the helper: what it writes to the helper's stdin and reads from its
/// stdout.
struct Program {
    to_helper: DuplexStream,
    from_helper: Lines<BufReader<DuplexStream>>,
    _helper: JoinHandle<()>,
    _ticking: JoinHandle<()>,
}

impl Program {
    fn launch(socket: &Path) -> Program {
        let fake = FakeWorld::new();
        let world: World = fake.world.clone();
        let (to_helper, helper_in) = tokio::io::duplex(1 << 16);
        let (helper_out, from_helper) = tokio::io::duplex(1 << 16);
        let daemon = Daemon::new(socket.to_owned(), CREDENTIAL).unwrap();
        let helper = tokio::spawn(async move { mcp(daemon, helper_in, helper_out, world).await.unwrap() });
        // Time passes only where the helper waits to redial.
        let clock = fake.clock.clone();
        let ticking = tokio::spawn(async move {
            loop {
                if clock.sleeping() > 0 {
                    clock.advance(Duration::from_secs(5));
                }
                tokio::task::yield_now().await;
            }
        });
        Program { to_helper, from_helper: BufReader::new(from_helper).lines(), _helper: helper, _ticking: ticking }
    }

    async fn send(&mut self, message: Value) {
        self.to_helper.write_all(format!("{message}\n").as_bytes()).await.unwrap();
    }

    async fn read(&mut self) -> Value {
        serde_json::from_str(&self.from_helper.next_line().await.unwrap().expect("the helper hung up")).unwrap()
    }

    async fn ask(&mut self, id: u64, method: &str, params: Value) -> Value {
        self.send(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })).await;
        self.read().await
    }

    async fn start(&mut self) {
        self.ask(0, "initialize", json!({ "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "claude-code", "version": "2" } }))
            .await;
        self.send(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
    }
}

fn is_list_changed(line: &Value) -> bool {
    line["method"] == "notifications/tools/list_changed"
}

fn names(listed: &Value) -> Vec<String> {
    listed["result"]["tools"].as_array().unwrap().iter().map(|tool| tool["name"].as_str().unwrap().to_owned()).collect()
}

fn socket_in(dir: &tempfile::TempDir) -> PathBuf {
    dir.path().join("daemon.sock")
}

#[tokio::test(flavor = "multi_thread")]
async fn a_tool_call_travels_from_the_program_through_the_daemon_to_its_tool_and_back() {
    let dir = tempfile::tempdir().unwrap();
    let daemon = FakeDaemon::up(&socket_in(&dir), &["echo"]).await;
    daemon.tools.now().answer(tool("echo"), Answer::Done(Done::new("said", "hello")));
    let mut program = Program::launch(&daemon.socket);

    program.start().await;
    let listed = program.ask(1, "tools/list", json!({})).await;
    let called = program.ask(2, "tools/call", json!({ "name": "echo", "arguments": { "words": "hello" } })).await;

    assert_eq!(names(&listed), ["echo"]);
    assert_eq!(called["id"], 2);
    assert_eq!(called["result"]["structuredContent"]["done"]["said"], "hello", "{called}");
    assert_eq!(daemon.tools.now().called()[0].caller, session());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_sent_while_the_daemon_restarts_is_answered_once_it_is_back() {
    let dir = tempfile::tempdir().unwrap();
    let socket = socket_in(&dir);
    let daemon = FakeDaemon::up(&socket, &["echo"]).await;
    let mut program = Program::launch(&socket);
    program.start().await;
    daemon.down().await;

    program.send(json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" })).await;
    let _back = FakeDaemon::up(&socket, &["echo"]).await;

    let listed = program.read().await;
    assert_eq!(listed["id"], 1);
    assert_eq!(names(&listed), ["echo"]);
}

// traces: D8 keep "a handover onto a build with different tools), the helper sends `notifications/tools/list_changed`"
#[tokio::test(flavor = "multi_thread")]
async fn a_handover_onto_a_daemon_with_other_tools_tells_the_program_its_tools_changed() {
    let dir = tempfile::tempdir().unwrap();
    let socket = socket_in(&dir);
    let old = FakeDaemon::up(&socket, &["echo"]).await;
    let mut program = Program::launch(&socket);
    program.start().await;
    program.ask(1, "tools/list", json!({})).await;
    old.down().await;

    let new = FakeDaemon::up(&socket, &["echo", "mail"]).await;

    assert!(is_list_changed(&program.read().await));
    let listed = program.ask(2, "tools/list", json!({})).await;
    assert_eq!(names(&listed), ["echo", "mail"]);
    drop(new);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_handover_onto_a_daemon_with_the_same_tools_tells_the_program_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let socket = socket_in(&dir);
    let old = FakeDaemon::up(&socket, &["echo"]).await;
    let mut program = Program::launch(&socket);
    program.start().await;
    program.ask(1, "tools/list", json!({})).await;
    old.down().await;

    let new = FakeDaemon::up(&socket, &["echo"]).await;
    new.listed(1).await;
    new.tools.become_(&["echo", "mail"]);
    new.move_board();

    assert!(is_list_changed(&program.read().await));
    let pong = program.ask(2, "ping", json!({})).await;
    assert_eq!(pong["id"], 2, "a handover onto the same tools told the program they changed: {pong}");
}

// traces: D8 keep "and again on each change until the client calls `tools/list`"
#[tokio::test(flavor = "multi_thread")]
async fn the_program_is_told_again_on_each_change_until_it_lists_its_tools() {
    let dir = tempfile::tempdir().unwrap();
    let daemon = FakeDaemon::up(&socket_in(&dir), &["echo"]).await;
    let mut program = Program::launch(&daemon.socket);
    daemon.listed(1).await;
    program.start().await;
    program.ask(1, "tools/list", json!({})).await;

    daemon.tools.become_(&["echo", "mail"]);
    daemon.move_board();
    assert!(is_list_changed(&program.read().await));
    daemon.move_board();
    assert!(is_list_changed(&program.read().await), "a program that missed the word is not told again");

    program.ask(2, "tools/list", json!({})).await;
    let peeks = daemon.tools.now().listed().len();
    daemon.move_board();
    daemon.listed(peeks + 1).await;
    daemon.tools.become_(&["echo", "mail", "ask"]);
    daemon.move_board();
    assert!(is_list_changed(&program.read().await));
    let pong = program.ask(3, "ping", json!({})).await;
    assert_eq!(pong["id"], 3, "the program was told after it listed the tools it is served: {pong}");
}

// traces: D8 not "a forwarded call's link failure reaching the caller as its own daemon being down"
#[tokio::test(flavor = "multi_thread")]
async fn a_forwarded_calls_link_failure_reaches_the_program_in_the_remote_machines_words() {
    let dir = tempfile::tempdir().unwrap();
    let daemon = FakeDaemon::up(&socket_in(&dir), &["echo"]).await;
    daemon
        .tools
        .now()
        .answer(tool("echo"), Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "the link to devbox is down; it redials in 4 s".to_owned() }));
    let mut program = Program::launch(&daemon.socket);
    program.start().await;

    let called = program.ask(1, "tools/call", json!({ "name": "echo", "arguments": {} })).await;

    let text = called["result"]["content"][0]["text"].as_str().unwrap();
    assert_eq!(called["result"]["isError"], true);
    assert!(text.contains("devbox"), "{text}");
    assert!(!text.contains("daemon"), "{text}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_message_from_a_credential_no_session_holds_is_refused_in_the_daemons_words() {
    let dir = tempfile::tempdir().unwrap();
    let daemon = FakeDaemon::up(&socket_in(&dir), &["echo"]).await;
    let (to_helper, helper_in) = tokio::io::duplex(1 << 12);
    let (helper_out, from_helper) = tokio::io::duplex(1 << 12);
    let stranger = Daemon::new(daemon.socket.clone(), "ffffffffffffffffffffffffffffffff").unwrap();
    let _helper = tokio::spawn(mcp(stranger, helper_in, helper_out, FakeWorld::new().world));
    let mut program =
        Program { to_helper, from_helper: BufReader::new(from_helper).lines(), _helper: tokio::spawn(async {}), _ticking: tokio::spawn(async {}) };

    let refused = program.ask(1, "tools/list", json!({})).await;

    assert_eq!(refused["id"], 1);
    assert!(refused["error"]["message"].as_str().unwrap().contains("credential"), "{refused}");
}

// traces: D8 not "a hook that lets a command through when it can't reach the gate"
#[test]
fn the_hook_blocks_a_command_whenever_it_cannot_ask_the_gate() {
    assert_eq!(Job::try_parse_from(["tend-helper", "hook", "claude-code"]).unwrap(), Job::Hook { program: "claude-code".to_owned() });
    assert_eq!(HOOK_BLOCKS, 2, "Claude Code blocks a command only on exit status 2");
    assert!(hook("claude-code").contains("blocked"));
}

// traces: D8 not "KI-28: stray input dropped"
#[test]
fn a_stray_argument_is_refused_not_dropped() {
    assert!(Job::try_parse_from(["tend-helper", "mcp", "--socket", "/tmp/d.sock", "--session", "s-quiet-heron"]).is_err());
    assert!(Job::try_parse_from(["tend-helper", "hook", "claude-code", "Bash"]).is_err());
    assert_eq!(Job::try_parse_from(["tend-helper", "mcp", "--socket", "/tmp/d.sock"]).unwrap(), Job::Mcp { socket: PathBuf::from("/tmp/d.sock") });
}

// traces: D8 not "`call`, `action` and `diagnose` commands"
#[test]
fn the_helper_has_no_call_action_or_diagnose_job() {
    for job in ["call", "action", "diagnose"] {
        assert!(Job::try_parse_from(["tend-helper", job]).is_err(), "{job} is a job");
    }
}

// traces: D8 not "a `tend` command on PATH"
#[test]
fn the_helper_is_never_a_command_called_tend() {
    let binary = Path::new(env!("CARGO_BIN_EXE_tend-helper"));
    assert_ne!(binary.file_name().unwrap(), "tend");
}
