#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use clap::Parser;
use futures::future::BoxFuture;
use serde_json::{Value, json};
use tend_client::Client;
use tend_helper::{HOOK_PATIENCE, Hooked, Job, TELL_EVERY, hook, mcp};
use tend_sdk::testing::FakeMcpTools;
use tend_sdk::{Listed, McpTools, MonitorId, Schema, ToolId, ToolListing};
use tend_serve::{BuildId, Server, Snapshot, Speakers};
use tend_wire::r#gen::permissions;
use tend_wire::r#gen::types::{PermissionsJudgeInput, ProgramJudgment, ProgramJudgmentVerdict};
use tend_wire::next::{Answer, Done, MachineFault, MachineReason, Refusal, RefusalKind, SessionId};
use tend_world::{FakeWorld, World};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream, Lines};
use tokio::sync::watch;
use tokio::task::JoinHandle;

const CREDENTIAL: &str = "0123456789abcdef0123456789abcdef";
const APP: &str = "a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0";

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

    fn check(&self, caller: &SessionId, _monitor: &MonitorId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        self.call(caller, tool, input)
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
        let (board, watching) = watch::channel(Snapshot { revision: 1, rows: json!([]) });
        let mut server = Server::new(BuildId::from_static("build-7"), APP.to_owned(), Arc::new(OneSpeaker));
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
    /// A program whose helper speaks for the session `credential` names, on `world`'s clock,
    /// which only the test moves.
    fn bridged(socket: &Path, credential: &str, world: World) -> Program {
        let (to_helper, helper_in) = tokio::io::duplex(1 << 16);
        let (helper_out, from_helper) = tokio::io::duplex(1 << 16);
        let daemon = Client::for_session(socket, credential).unwrap();
        let helper = tokio::spawn(async move { mcp(daemon, helper_in, helper_out, world).await.unwrap() });
        Program { to_helper, from_helper: BufReader::new(from_helper).lines(), _helper: helper, _ticking: tokio::spawn(async {}) }
    }

    /// A program whose helper speaks for `credential`'s session, on a clock that moves whenever
    /// the helper waits.
    fn launch_as(socket: &Path, credential: &str) -> Program {
        let fake = FakeWorld::new();
        let mut program = Program::bridged(socket, credential, fake.world.clone());
        let clock = fake.clock.clone();
        program._ticking = tokio::spawn(async move {
            loop {
                if clock.sleeping() > 0 {
                    clock.advance(Duration::from_secs(5));
                }
                tokio::task::yield_now().await;
            }
        });
        program
    }

    fn launch(socket: &Path) -> Program {
        Program::launch_as(socket, CREDENTIAL)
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

// traces: D8 keep "sends `notifications/tools/list_changed` once; it repeats at most once a second, and only while that session's list still differs from what its client last listed"
#[tokio::test(flavor = "multi_thread")]
async fn the_program_is_told_once_per_change_at_most_once_a_second_and_not_once_it_has_listed() {
    let dir = tempfile::tempdir().unwrap();
    let daemon = FakeDaemon::up(&socket_in(&dir), &["echo"]).await;
    let fake = FakeWorld::new();
    let mut program = Program::bridged(&daemon.socket, CREDENTIAL, fake.world.clone());
    daemon.listed(1).await;
    program.start().await;
    program.ask(1, "tools/list", json!({})).await;

    daemon.tools.become_(&["echo", "mail"]);
    daemon.move_board();
    assert!(is_list_changed(&program.read().await), "the first change is told at once");

    daemon.tools.become_(&["echo", "mail", "ask"]);
    daemon.move_board();
    while fake.clock.sleeping() == 0 {
        tokio::task::yield_now().await;
    }
    fake.clock.advance(TELL_EVERY);
    assert!(is_list_changed(&program.read().await), "a second change within the second is told once it has passed");

    daemon.tools.become_(&["echo", "mail", "ask", "draw"]);
    daemon.move_board();
    while fake.clock.sleeping() == 0 {
        tokio::task::yield_now().await;
    }
    let listed = program.ask(2, "tools/list", json!({})).await;
    fake.clock.advance(TELL_EVERY);
    let pong = program.ask(3, "ping", json!({})).await;
    assert_eq!(names(&listed), ["echo", "mail", "ask", "draw"]);
    assert_eq!(pong["id"], 3, "the program was told after it listed the tools it is served: {pong}");
}

/// Five sessions, each with its own tools, which a test can change one at a time; each listing
/// is counted, the daemon's own peeks among them.
struct Five {
    tools: Mutex<Vec<ToolListing>>,
    looked: Mutex<Vec<usize>>,
}

const FIVE: [&str; 5] = ["s-quiet-heron", "s-bold-finch", "s-calm-otter", "s-swift-wren", "s-dark-pike"];

fn five_credential(n: usize) -> String {
    format!("{n:032x}")
}

fn which(session: &SessionId) -> usize {
    FIVE.iter().position(|name| *name == session.as_str()).unwrap()
}

impl Five {
    fn looked(&self) -> Vec<usize> {
        self.looked.lock().unwrap().clone()
    }

    /// Waits until every session's listing has been read more often than `before`.
    async fn looked_past(&self, before: &[usize]) {
        while self.looked().iter().zip(before).any(|(now, then)| now <= then) {
            tokio::task::yield_now().await;
        }
    }
}

impl Speakers for Five {
    fn speaker(&self, credential: &str) -> Option<SessionId> {
        (0..FIVE.len()).find(|n| five_credential(*n) == credential).map(|n| SessionId::parse(FIVE[n]).unwrap())
    }
}

impl McpTools for Five {
    fn list(&self, caller: &SessionId) -> ToolListing {
        self.looked.lock().unwrap()[which(caller)] += 1;
        self.tools.lock().unwrap()[which(caller)].clone()
    }

    fn call(&self, _caller: &SessionId, tool: &ToolId, _input: Value) -> BoxFuture<'_, Answer> {
        let refused = Refusal { kind: RefusalKind::Unreachable, why: format!("nothing answers {tool}") };
        Box::pin(async move { Answer::Refused(refused) })
    }

    fn check(&self, caller: &SessionId, _monitor: &MonitorId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        self.call(caller, tool, input)
    }
}

// traces: D2 test "Five helpers see 100 board changes and make no `tools/list` call"
// traces: D8 keep "A change anywhere else never reaches the helper"
#[tokio::test(flavor = "multi_thread")]
async fn five_helpers_hear_nothing_of_board_changes_and_one_sessions_change_reaches_only_its_helper() {
    let dir = tempfile::tempdir().unwrap();
    let socket = socket_in(&dir);
    let five = Arc::new(Five { tools: Mutex::new(vec![listing(&["echo"]); 5]), looked: Mutex::new(vec![0; 5]) });
    let (board, watching) = watch::channel(Snapshot { revision: 1, rows: json!([]) });
    let mut server = Server::new(BuildId::from_static("build-7"), APP.to_owned(), five.clone());
    server.stream(watching);
    server.mcp(five.clone());
    let at = socket.clone();
    let _serving = tokio::spawn(async move { server.serve(&at).await.unwrap() });
    while tokio::net::UnixStream::connect(&socket).await.is_err() {
        tokio::task::yield_now().await;
    }
    let mut programs: Vec<Program> = (0..5).map(|n| Program::launch_as(&socket, &five_credential(n))).collect();
    for program in &mut programs {
        program.start().await;
        program.ask(1, "tools/list", json!({})).await;
    }
    five.looked_past(&[1; 5]).await;

    for revision in 2..=101 {
        let before = five.looked();
        board.send_modify(|board| board.revision = revision);
        five.looked_past(&before).await;
    }
    five.tools.lock().unwrap()[2] = listing(&["echo", "mail"]);
    board.send_modify(|board| board.revision += 1);

    assert!(is_list_changed(&programs[2].read().await));
    assert_eq!(names(&programs[2].ask(2, "tools/list", json!({})).await), ["echo", "mail"]);
    for (n, program) in programs.iter_mut().enumerate() {
        let pong = program.ask(3, "ping", json!({})).await;
        assert_eq!(pong["id"], 3, "helper {n} told its program something more: {pong}");
    }
}

// traces: D8 not "a forwarded call's link failure reaching the caller as its own daemon being down"
#[tokio::test(flavor = "multi_thread")]
async fn a_forwarded_calls_link_failure_reaches_the_program_in_the_remote_machines_words() {
    let dir = tempfile::tempdir().unwrap();
    let daemon = FakeDaemon::up(&socket_in(&dir), &["echo"]).await;
    let fault = MachineFault { id: "devbox".to_owned(), procedure: "echo".to_owned(), reason: MachineReason::Unreachable, waited: Duration::ZERO };
    daemon.tools.now().answer(tool("echo"), Answer::Refused(Refusal { why: fault.to_string(), kind: RefusalKind::Machine(fault) }));
    let mut program = Program::launch(&daemon.socket);
    program.start().await;

    let called = program.ask(1, "tools/call", json!({ "name": "echo", "arguments": {} })).await;

    let refused = &called["result"]["structuredContent"]["refused"];
    assert_eq!(called["result"]["isError"], true);
    assert_eq!(refused["kind"]["machine"]["id"], "devbox", "{called}");
    assert_eq!(refused["why"], "the link to devbox is down, so echo got no answer");
    assert!(!called["result"]["content"][0]["text"].as_str().unwrap().contains("daemon"), "{called}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_message_from_a_credential_no_session_holds_is_refused_in_the_daemons_words() {
    let dir = tempfile::tempdir().unwrap();
    let daemon = FakeDaemon::up(&socket_in(&dir), &["echo"]).await;
    let (to_helper, helper_in) = tokio::io::duplex(1 << 12);
    let (helper_out, from_helper) = tokio::io::duplex(1 << 12);
    let stranger = Client::for_session(&daemon.socket, "ffffffffffffffffffffffffffffffff").unwrap();
    let _helper = tokio::spawn(mcp(stranger, helper_in, helper_out, FakeWorld::new().world));
    let mut program =
        Program { to_helper, from_helper: BufReader::new(from_helper).lines(), _helper: tokio::spawn(async {}), _ticking: tokio::spawn(async {}) };

    let refused = program.ask(1, "tools/list", json!({})).await;

    assert_eq!(refused["id"], 1);
    assert!(refused["error"]["message"].as_str().unwrap().contains("credential"), "{refused}");
}

type Asked = Arc<Mutex<Vec<(SessionId, PermissionsJudgeInput)>>>;

/// A daemon whose gate answers `verdict` to every command, or never answers when there is none,
/// with the questions it was asked.
async fn gate(socket: &Path, verdict: Option<ProgramJudgmentVerdict>) -> (JoinHandle<()>, Asked) {
    let asked = Asked::default();
    let mut server = Server::new(BuildId::from_static("build-7"), APP.to_owned(), Arc::new(OneSpeaker));
    let record = asked.clone();
    server.handle_as::<permissions::Judge>(move |caller: SessionId, input: PermissionsJudgeInput| {
        record.lock().unwrap().push((caller, input));
        let verdict = verdict.clone();
        async move {
            match verdict {
                Some(verdict) => Ok(ProgramJudgment { verdict, reason: "checker".to_owned(), text: "Not in this worktree.".to_owned(), stops_turn: false }),
                None => futures::future::pending::<Result<ProgramJudgment, Refusal>>().await,
            }
        }
    });
    let at = socket.to_owned();
    let serving = tokio::spawn(async move { server.serve(&at).await.unwrap() });
    while tokio::net::UnixStream::connect(socket).await.is_err() {
        tokio::task::yield_now().await;
    }
    (serving, asked)
}

const BASH: &str = r#"{"session_id":"abc","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"rm -rf build"},"cwd":"/work/tend"}"#;

async fn hook_as(socket: &Path, credential: &str, program: &str, stdin: &str) -> Hooked {
    hook(socket.to_owned(), credential, program, stdin, &FakeWorld::new().world).await
}

fn blocked(hooked: &Hooked) -> bool {
    matches!(hooked, Hooked::Blocked(words) if words.contains("blocked")) && hooked.status() == 2
}

#[tokio::test(flavor = "multi_thread")]
async fn the_hook_asks_the_gate_as_its_session_and_lets_an_allowed_command_run() {
    let dir = tempfile::tempdir().unwrap();
    let (_gate, asked) = gate(&socket_in(&dir), Some(ProgramJudgmentVerdict::Allowed)).await;

    let hooked = hook_as(&socket_in(&dir), CREDENTIAL, "claude-code", BASH).await;

    assert_eq!(hooked, Hooked::Allowed);
    assert_eq!(hooked.status(), 0);
    let asked = asked.lock().unwrap().clone();
    let question = PermissionsJudgeInput {
        door: "claude-code".to_owned(),
        tool: "Bash".to_owned(),
        input: json!({ "command": "rm -rf build" }),
        cwd: Some("/work/tend".to_owned()),
    };
    assert_eq!(asked, [(session(), question)]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_command_the_gate_does_not_allow_is_denied_in_the_gates_words() {
    for verdict in [ProgramJudgmentVerdict::Refused, ProgramJudgmentVerdict::Unavailable, ProgramJudgmentVerdict::Pending] {
        let dir = tempfile::tempdir().unwrap();
        let (_gate, _) = gate(&socket_in(&dir), Some(verdict.clone())).await;

        let hooked = hook_as(&socket_in(&dir), CREDENTIAL, "claude-code", BASH).await;

        let Hooked::Denied(answer) = &hooked else { panic!("{verdict:?} answered {hooked:?}") };
        let answer: Value = serde_json::from_str(answer).unwrap();
        assert_eq!(answer["hookSpecificOutput"]["permissionDecision"], "deny");
        assert_eq!(answer["hookSpecificOutput"]["permissionDecisionReason"], "Not in this worktree.");
        assert_eq!(hooked.status(), 0, "Claude Code reads a deny only from a hook that exits 0");
    }
}

// traces: D8 not "a hook that lets a command through when it can't reach the gate"
#[tokio::test(flavor = "multi_thread")]
async fn the_hook_blocks_a_command_when_no_daemon_answers_its_socket() {
    let dir = tempfile::tempdir().unwrap();

    let hooked = hook_as(&socket_in(&dir), CREDENTIAL, "claude-code", BASH).await;

    assert!(blocked(&hooked), "{hooked:?}");
}

// traces: D8 not "a hook that lets a command through when it can't reach the gate"
#[tokio::test(flavor = "multi_thread")]
async fn the_hook_blocks_a_command_when_the_socket_drops_while_the_gate_judges() {
    let dir = tempfile::tempdir().unwrap();
    let listener = tokio::net::UnixListener::bind(socket_in(&dir)).unwrap();
    let dropping = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut read = [0; 64];
        let _ = tokio::io::AsyncReadExt::read(&mut stream, &mut read).await;
    });

    let hooked = hook_as(&socket_in(&dir), CREDENTIAL, "claude-code", BASH).await;

    dropping.await.unwrap();
    assert!(blocked(&hooked), "{hooked:?}");
}

// traces: D8 not "a hook that lets a command through when it can't reach the gate"
#[tokio::test(flavor = "multi_thread")]
async fn the_hook_blocks_a_command_when_the_gate_is_past_its_wait() {
    let dir = tempfile::tempdir().unwrap();
    let (_gate, asked) = gate(&socket_in(&dir), None).await;
    let fake = FakeWorld::new();
    let world = fake.world.clone();
    let socket = socket_in(&dir);
    let hooking = tokio::spawn(async move { hook(socket, CREDENTIAL, "claude-code", BASH, &world).await });
    while fake.clock.sleeping() == 0 || asked.lock().unwrap().is_empty() {
        tokio::task::yield_now().await;
    }

    fake.clock.advance(HOOK_PATIENCE);

    let hooked = hooking.await.unwrap();
    assert!(blocked(&hooked), "{hooked:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_hook_blocks_a_command_for_a_credential_no_session_holds() {
    let dir = tempfile::tempdir().unwrap();
    let (_gate, asked) = gate(&socket_in(&dir), Some(ProgramJudgmentVerdict::Allowed)).await;

    let stranger = hook_as(&socket_in(&dir), "ffffffffffffffffffffffffffffffff", "claude-code", BASH).await;
    let nobody = hook_as(&socket_in(&dir), "", "claude-code", BASH).await;

    assert!(blocked(&stranger), "{stranger:?}");
    assert!(blocked(&nobody), "{nobody:?}");
    assert!(asked.lock().unwrap().is_empty());
}

// traces: D8 not "KI-28: stray input dropped"
#[tokio::test(flavor = "multi_thread")]
async fn the_hook_blocks_a_command_it_cannot_read_or_a_program_it_does_not_speak() {
    let dir = tempfile::tempdir().unwrap();
    let (_gate, asked) = gate(&socket_in(&dir), Some(ProgramJudgmentVerdict::Allowed)).await;

    for (program, stdin) in [("claude-code", "rm -rf build"), ("claude-code", r#"{"tool_input":{"command":"ls"}}"#), ("cursor", BASH)] {
        let hooked = hook_as(&socket_in(&dir), CREDENTIAL, program, stdin).await;
        assert!(blocked(&hooked), "{program} {stdin}: {hooked:?}");
    }
    assert!(asked.lock().unwrap().is_empty());
}

#[test]
fn the_helpers_hook_exits_two_so_its_program_blocks_the_command() {
    let dir = tempfile::tempdir().unwrap();
    let mut helper = std::process::Command::new(env!("CARGO_BIN_EXE_tend-helper"))
        .args(["hook", "--socket"])
        .arg(socket_in(&dir))
        .arg("claude-code")
        .env("TEND_SESSION_TOKEN", CREDENTIAL)
        .stdin(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    std::io::Write::write_all(&mut helper.stdin.take().unwrap(), BASH.as_bytes()).unwrap();

    let ran = helper.wait_with_output().unwrap();

    assert_eq!(ran.status.code(), Some(2), "Claude Code blocks a command only on exit status 2");
    assert!(String::from_utf8_lossy(&ran.stderr).contains("blocked"));
}

// traces: D8 not "KI-28: stray input dropped"
#[test]
fn a_stray_argument_is_refused_not_dropped() {
    assert!(Job::try_parse_from(["tend-helper", "mcp", "--socket", "/tmp/d.sock", "--session", "s-quiet-heron"]).is_err());
    assert!(Job::try_parse_from(["tend-helper", "hook", "--socket", "/tmp/d.sock", "claude-code", "Bash"]).is_err());
    assert_eq!(Job::try_parse_from(["tend-helper", "mcp", "--socket", "/tmp/d.sock"]).unwrap(), Job::Mcp { socket: PathBuf::from("/tmp/d.sock") });
    assert_eq!(
        Job::try_parse_from(["tend-helper", "hook", "--socket", "/tmp/d.sock", "claude-code"]).unwrap(),
        Job::Hook { socket: PathBuf::from("/tmp/d.sock"), program: "claude-code".to_owned() }
    );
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
