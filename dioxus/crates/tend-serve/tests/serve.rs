#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use bytes::Bytes;
use futures::future::BoxFuture;
use http_body_util::{BodyExt, Full};
use hyper::body::Incoming;
use hyper::{Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use serde_json::{Value, json};
use tend_client::{Client, ClientError};
use tend_sdk::testing::FakeMcpTools;
use tend_sdk::{Listed, McpTools, MonitorId, Schema, ToolId, ToolListing};
use tend_serve::{BuildId, Collection, Listings, PAGE, Server, Snapshot, Speakers, UpdateHolds};
use tend_wire::r#gen::types::{Empty, HostReleaseInput, PermissionsJudgeInput, ProgramJudgment, ProgramJudgmentVerdict};
use tend_wire::r#gen::{host, permissions};
use tend_wire::next::{Answer, Done, HoldLine, MachineFault, MachineReason, Refusal, RefusalKind, SessionId};
use tokio::net::UnixStream;
use tokio::sync::watch;
use tokio::task::JoinHandle;

const BUILD: &str = "build-7";
const CREDENTIAL: &str = "0123456789abcdef0123456789abcdef";
const APP: &str = "a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0";

/// The person's app, with the credential its daemon minted for it.
fn app(socket: &Path) -> Client {
    Client::for_app(socket, APP).unwrap()
}

/// A daemon served on a socket in its own temp folder, stopped when dropped.
struct Daemon {
    _dir: tempfile::TempDir,
    socket: PathBuf,
    serving: JoinHandle<()>,
}

impl Drop for Daemon {
    fn drop(&mut self) {
        self.serving.abort();
    }
}

async fn serve(server: Server) -> Daemon {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("daemon.sock");
    let at = socket.clone();
    let serving = tokio::spawn(async move { server.serve(&at).await.unwrap() });
    // The socket's file appears a moment before it listens.
    while tokio::net::UnixStream::connect(&socket).await.is_err() {
        tokio::task::yield_now().await;
    }
    Daemon { _dir: dir, socket, serving }
}

fn board(revision: u64) -> Snapshot {
    Snapshot { revision, rows: json!([]) }
}

fn session(text: &str) -> SessionId {
    SessionId::parse(text).unwrap()
}

fn tool(text: &str) -> ToolId {
    ToolId::parse(text).unwrap()
}

fn listing(tools: &[&str]) -> ToolListing {
    ToolListing { tools: tools.iter().map(|id| Listed { id: tool(id), input: Schema(json!({ "type": "object" })) }).collect() }
}

/// The one session `CREDENTIAL` speaks for.
struct OneSpeaker;

impl Speakers for OneSpeaker {
    fn speaker(&self, credential: &str) -> Option<SessionId> {
        (credential == CREDENTIAL).then(|| session("s-quiet-heron"))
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

struct Mcp {
    daemon: Daemon,
    tools: Arc<Changing>,
    listings: Listings,
    board: watch::Sender<Snapshot>,
}

async fn mcp_daemon(tools: &[&str]) -> Mcp {
    let tools = Changing::serving(tools);
    let (board, watching) = watch::channel(board(1));
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker));
    server.stream(watching);
    let listings = server.mcp(tools.clone());
    Mcp { daemon: serve(server).await, tools, listings, board }
}

async fn send(socket: &Path, request: Request<Full<Bytes>>) -> Response<Incoming> {
    let stream = UnixStream::connect(socket).await.unwrap();
    let (mut sender, connection) = hyper::client::conn::http1::handshake(TokioIo::new(stream)).await.unwrap();
    tokio::spawn(connection);
    sender.send_request(request).await.unwrap()
}

async fn post(socket: &Path, path: &str, credential: Option<&str>, body: Value) -> (StatusCode, Value) {
    let mut request = Request::post(path).header("host", "tend.local");
    if let Some(credential) = credential {
        request = request.header("authorization", format!("Bearer {credential}"));
    }
    let response = send(socket, request.body(Full::new(Bytes::from(body.to_string()))).unwrap()).await;
    let status = response.status();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    (status, if body.is_empty() { Value::Null } else { serde_json::from_slice(&body).unwrap() })
}

async fn rpc(socket: &Path, id: u64, method: &str, params: Value) -> Value {
    let (status, reply) = post(socket, "/v1/mcp", Some(CREDENTIAL), json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })).await;
    assert_eq!(status, StatusCode::OK, "{reply}");
    reply
}

/// The lines of a streamed answer, read one at a time.
struct Lines {
    body: Incoming,
    buffer: Vec<u8>,
}

impl Lines {
    async fn open(socket: &Path, path: &str, credential: &str) -> Lines {
        let request =
            Request::get(path).header("host", "tend.local").header("authorization", format!("Bearer {credential}")).body(Full::new(Bytes::new())).unwrap();
        let response = send(socket, request).await;
        assert_eq!(response.status(), StatusCode::OK);
        Lines { body: response.into_body(), buffer: Vec::new() }
    }

    async fn next(&mut self) -> Value {
        loop {
            if let Some(end) = self.buffer.iter().position(|byte| *byte == b'\n') {
                let line: Vec<u8> = self.buffer.drain(..=end).collect();
                return serde_json::from_slice(&line).unwrap();
            }
            let frame = self.body.frame().await.expect("the stream ended").unwrap();
            self.buffer.extend_from_slice(frame.data_ref().unwrap());
        }
    }
}

fn names(listed: &Value) -> Vec<String> {
    listed["result"]["tools"].as_array().unwrap().iter().map(|tool| tool["name"].as_str().unwrap().to_owned()).collect()
}

fn version(listed: &Value) -> String {
    listed["result"]["_meta"]["tend/version"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn a_procedure_the_root_registers_answers_its_generated_input() {
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker));
    server.handle::<host::Release>(|input: HostReleaseInput| async move {
        assert_eq!(input.station_id, "home");
        Ok(Empty {})
    });
    let daemon = serve(server).await;

    let answer = app(&daemon.socket).call::<host::Release>(&HostReleaseInput { station_id: "home".to_owned() }).await.unwrap();

    assert_eq!(answer, Empty {});
}

#[tokio::test]
async fn a_handlers_refusal_reaches_the_caller_in_its_own_words() {
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker));
    server.handle::<host::Release>(|_: HostReleaseInput| async move { Err(Refusal { kind: RefusalKind::Gone, why: "home released already".to_owned() }) });
    let daemon = serve(server).await;

    let refused = app(&daemon.socket).call::<host::Release>(&HostReleaseInput { station_id: "home".to_owned() }).await.unwrap_err();

    match refused {
        ClientError::Refused { code, message } => {
            assert_eq!(code.as_deref(), Some("gone"));
            assert_eq!(message, "home released already");
        }
        other => panic!("expected a refusal, got {other}"),
    }
}

// traces: D10 keep "crosses the wire with machine id, reason and wait; the answer names that machine and the procedure"
#[tokio::test]
async fn a_refusal_of_a_call_forwarded_to_another_machine_reaches_the_caller_with_that_machines_fault() {
    let fault =
        MachineFault { id: "devbox".to_owned(), procedure: "host.release".to_owned(), reason: MachineReason::Unreachable, waited: Duration::from_millis(1200) };
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker));
    let answered = fault.clone();
    server.handle::<host::Release>(move |_: HostReleaseInput| {
        let fault = answered.clone();
        async move { Err(Refusal { why: fault.to_string(), kind: RefusalKind::Machine(fault) }) }
    });
    let daemon = serve(server).await;

    let refused = app(&daemon.socket).call::<host::Release>(&HostReleaseInput { station_id: "home".to_owned() }).await.unwrap_err();

    let ClientError::Machine(got) = &refused else { panic!("expected the machine's fault, got {refused}") };
    assert_eq!(got, &fault);
    assert_eq!(refused.to_string(), "the link to devbox is down, so host.release got no answer");
}

#[tokio::test]
async fn an_input_with_a_field_its_procedure_does_not_name_is_refused() {
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker));
    server.handle::<host::Release>(|_: HostReleaseInput| async move { Ok(Empty {}) });
    let daemon = serve(server).await;

    let (status, refusal) = post(&daemon.socket, "/v1/rpc/host.release", Some(APP), json!({ "stationId": "home", "force": true })).await;

    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(refusal["error"]["code"], "invalid");
    assert!(refusal["error"]["message"].as_str().unwrap().contains("force"), "{refusal}");
}

#[tokio::test]
async fn a_procedure_nothing_serves_is_refused_by_its_name() {
    let daemon = serve(Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker))).await;

    let refused = app(&daemon.socket).call::<host::Release>(&HostReleaseInput { station_id: "home".to_owned() }).await.unwrap_err();

    assert!(refused.to_string().contains("host.release"), "{refused}");
}

#[tokio::test]
async fn health_names_the_build_the_daemon_runs() {
    let daemon = serve(Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker))).await;

    let health = Client::new(&daemon.socket).health().await.unwrap();

    assert_eq!(health.build_id, BUILD);
    assert_eq!(health.status, "ok");
}

#[tokio::test]
async fn the_board_stream_says_hello_with_the_build_then_follows_the_board() {
    let (moves, watching) = watch::channel(board(3));
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker));
    server.stream(watching);
    let daemon = serve(server).await;
    let mut stream = app(&daemon.socket).board().await.unwrap();

    assert_eq!(stream.next().await.unwrap().unwrap().revision, 3);
    moves.send(board(4)).unwrap();

    assert_eq!(stream.next().await.unwrap().unwrap().revision, 4);
    assert_eq!(stream.build_id(), Some(&BuildId::from_static(BUILD)));
}

/// Each line the hold's watch holds, from the one it holds now.
struct Holds(watch::Receiver<HoldLine>);

impl UpdateHolds for Holds {
    fn hold(&self) -> futures::stream::BoxStream<'static, HoldLine> {
        let lines = futures::stream::unfold((self.0.clone(), true), |(mut held, first)| async move {
            if !first {
                held.changed().await.ok()?;
            }
            let line = *held.borrow_and_update();
            Some((line, (held, false)))
        });
        Box::pin(lines)
    }
}

#[tokio::test]
async fn the_update_hold_says_how_many_sessions_still_work_on_each_change_then_holds_and_answers_only_the_persons_app() {
    let (holds, held) = watch::channel(HoldLine::Waiting { working: 2 });
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker));
    server.update_hold(Holds(held));
    let daemon = serve(server).await;
    let mut hold = app(&daemon.socket).update_hold().await.unwrap();

    let first = hold.next().await.unwrap();
    holds.send(HoldLine::Waiting { working: 1 }).unwrap();
    let second = hold.next().await.unwrap();
    holds.send(HoldLine::Held).unwrap();
    let third = hold.next().await.unwrap();
    let agent = Client::for_session(&daemon.socket, "a-session-credential").unwrap().update_hold().await;

    assert_eq!([first, second, third], [Some(HoldLine::Waiting { working: 2 }), Some(HoldLine::Waiting { working: 1 }), Some(HoldLine::Held)]);
    assert!(agent.is_err(), "a session's caller held the daemon for an update");
}

// traces: D2 not "Streams that restart from a whole snapshot"
#[tokio::test]
async fn a_board_stream_resumed_from_a_revision_sends_only_the_boards_after_it() {
    let (moves, watching) = watch::channel(board(3));
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker));
    server.stream(watching);
    let daemon = serve(server).await;
    let mut lines = Lines::open(&daemon.socket, "/v1/board/stream?from=3", APP).await;
    assert_eq!(lines.next().await["type"], "hello");

    moves.send(board(4)).unwrap();

    let next = lines.next().await;
    assert_eq!(next["snapshot"]["revision"], 4, "the board the caller held came again: {next}");
    assert_eq!(next["sequence"], 1);
}

// traces: D2 keep "The tool list per session is versioned"
#[tokio::test]
async fn a_sessions_listing_carries_a_version_that_moves_with_its_tools() {
    let mcp = mcp_daemon(&["echo"]).await;
    let first = rpc(&mcp.daemon.socket, 1, "tools/list", json!({})).await;
    let again = rpc(&mcp.daemon.socket, 2, "tools/list", json!({})).await;

    mcp.tools.become_(&["echo", "mail"]);
    let moved = rpc(&mcp.daemon.socket, 3, "tools/list", json!({})).await;

    assert_eq!(version(&first), version(&again));
    assert_ne!(version(&first), version(&moved));
    assert_eq!(names(&moved), ["echo", "mail"]);
}

// traces: D2 keep "a session is told `tools/list_changed` only when its own list changes"
#[tokio::test]
async fn the_changes_feed_names_a_new_version_only_when_the_sessions_own_listing_changes() {
    let mcp = mcp_daemon(&["echo"]).await;
    let mut feed = Lines::open(&mcp.daemon.socket, "/v1/mcp/changes", CREDENTIAL).await;
    let before = feed.next().await["version"].clone();
    for revision in 2..=4 {
        let peeks = mcp.tools.now().listed().len();
        mcp.board.send(board(revision)).unwrap();
        while mcp.tools.now().listed().len() == peeks {
            tokio::task::yield_now().await;
        }
    }

    mcp.tools.become_(&["echo", "mail"]);
    mcp.board.send(board(5)).unwrap();

    let after = feed.next().await["version"].clone();
    assert_ne!(before, after, "a board change that left the tools alone was named");
    assert_eq!(after.as_str().unwrap(), version(&rpc(&mcp.daemon.socket, 1, "tools/list", json!({})).await));
}

// traces: D2 keep "the daemon's own reads of a listing are peeks, never a client's listing"
#[tokio::test]
async fn the_daemons_own_reads_of_a_listing_never_count_as_the_programs_listing() {
    let mcp = mcp_daemon(&["echo"]).await;
    let heron = session("s-quiet-heron");
    rpc(&mcp.daemon.socket, 1, "tools/list", json!({})).await;
    mcp.tools.become_(&["echo", "mail"]);
    let mut feed = Lines::open(&mcp.daemon.socket, "/v1/mcp/changes", CREDENTIAL).await;

    feed.next().await;
    rpc(&mcp.daemon.socket, 2, "tools/call", json!({ "name": "echo", "arguments": {} })).await;

    assert!(mcp.listings.cannot_reach(&heron), "a peek or a call counted as the program's listing");
}

// traces: D2 keep "a session whose last listing lacks its scarf's tools shows \"can't reach its tools\" on its row"
#[tokio::test]
async fn a_session_whose_last_listing_lacks_a_tool_it_is_served_cannot_reach_its_tools() {
    let mcp = mcp_daemon(&["echo"]).await;
    let heron = session("s-quiet-heron");
    assert!(!mcp.listings.cannot_reach(&heron), "a program that has not listed yet is judged");
    rpc(&mcp.daemon.socket, 1, "tools/list", json!({})).await;
    assert!(!mcp.listings.cannot_reach(&heron));

    mcp.tools.become_(&["echo", "mail"]);
    assert!(mcp.listings.cannot_reach(&heron));

    rpc(&mcp.daemon.socket, 2, "tools/list", json!({})).await;
    assert!(!mcp.listings.cannot_reach(&heron));
}

#[tokio::test]
async fn a_tool_call_runs_as_the_session_its_credential_speaks_for() {
    let mcp = mcp_daemon(&["echo"]).await;
    mcp.tools.now().answer(tool("echo"), Answer::Done(Done::new("said", "hello")));

    let reply = rpc(&mcp.daemon.socket, 1, "tools/call", json!({ "name": "echo", "arguments": { "words": "hello" } })).await;

    assert_eq!(reply["result"]["isError"], false);
    assert_eq!(reply["result"]["structuredContent"]["done"]["said"], "hello", "{reply}");
    let called = mcp.tools.now().called();
    assert_eq!(called.len(), 1);
    assert_eq!(called[0].caller, session("s-quiet-heron"));
    assert_eq!(called[0].input, json!({ "words": "hello" }));
}

#[tokio::test]
async fn a_refused_tool_call_is_an_error_result_in_the_tools_words() {
    let mcp = mcp_daemon(&["echo"]).await;
    mcp.tools.now().answer(tool("echo"), Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "the link to devbox is down".to_owned() }));

    let reply = rpc(&mcp.daemon.socket, 1, "tools/call", json!({ "name": "echo", "arguments": {} })).await;

    assert_eq!(reply["result"]["isError"], true);
    assert!(reply["result"]["content"][0]["text"].as_str().unwrap().contains("the link to devbox is down"), "{reply}");
}

#[tokio::test]
async fn a_tool_whose_id_programs_cannot_spell_is_listed_and_called_by_its_mcp_name() {
    let mcp = mcp_daemon(&["board.read"]).await;
    mcp.tools.now().answer(tool("board.read"), Answer::Done(Done::new("shapes", 0)));

    let listed = rpc(&mcp.daemon.socket, 1, "tools/list", json!({})).await;
    let reply = rpc(&mcp.daemon.socket, 2, "tools/call", json!({ "name": "board_read", "arguments": {} })).await;

    assert_eq!(names(&listed), ["board_read"]);
    assert_eq!(reply["result"]["structuredContent"]["done"]["shapes"], 0, "{reply}");
}

#[tokio::test]
async fn an_mcp_message_without_a_credential_a_session_holds_is_refused() {
    let mcp = mcp_daemon(&["echo"]).await;
    let message = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" });

    let (unnamed, _) = post(&mcp.daemon.socket, "/v1/mcp", None, message.clone()).await;
    let (unheld, _) = post(&mcp.daemon.socket, "/v1/mcp", Some("ffffffffffffffffffffffffffffffff"), message.clone()).await;
    let (the_app, _) = post(&mcp.daemon.socket, "/v1/mcp", Some(APP), message).await;

    assert_eq!(unnamed, StatusCode::UNAUTHORIZED);
    assert_eq!(unheld, StatusCode::UNAUTHORIZED);
    assert_eq!(the_app, StatusCode::UNAUTHORIZED, "the app is no session");
    assert!(mcp.tools.now().listed().is_empty());
}

// traces: D2 keep "A `tools/call` names a tool in that session's current listing or is refused `Unknown`"
#[tokio::test]
async fn a_call_naming_a_tool_the_listing_does_not_hold_is_refused_unknown_and_never_run() {
    let mcp = mcp_daemon(&["echo"]).await;

    let reply = rpc(&mcp.daemon.socket, 1, "tools/call", json!({ "name": "mail", "arguments": {} })).await;

    assert_eq!(reply["result"]["isError"], true);
    let answer: Answer = serde_json::from_value(reply["result"]["structuredContent"].clone()).unwrap();
    let Answer::Refused(Refusal { kind: RefusalKind::Unknown { closest }, why }) = answer else { panic!("{reply}") };
    assert_eq!(closest, ["echo"]);
    assert!(why.contains("mail"), "{why}");
    assert!(mcp.tools.now().called().is_empty(), "a name the listing does not hold reached the tools");
}

// traces: D2 keep "Procedures and the board stream answer only the app's credential"
#[tokio::test]
async fn procedures_and_the_board_stream_answer_only_the_apps_credential() {
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker));
    let released = Arc::new(Mutex::new(0));
    let count = released.clone();
    server.handle::<host::Release>(move |_: HostReleaseInput| {
        *count.lock().unwrap() += 1;
        async move { Ok(Empty {}) }
    });
    server.stream(watch::channel(board(1)).1);
    let daemon = serve(server).await;
    let release = HostReleaseInput { station_id: "home".to_owned() };

    for caller in [Client::new(&daemon.socket), Client::for_session(&daemon.socket, CREDENTIAL).unwrap()] {
        let procedure = caller.call::<host::Release>(&release).await.unwrap_err();
        let board = caller.board().await.err().unwrap();
        for refused in [procedure, board] {
            assert!(matches!(&refused, ClientError::Refused { code: Some(code), .. } if code == "denied"), "{refused}");
        }
    }
    assert_eq!(*released.lock().unwrap(), 0, "a caller other than the app reached a procedure");

    app(&daemon.socket).call::<host::Release>(&release).await.unwrap();
    assert!(app(&daemon.socket).board().await.is_ok());
    assert_eq!(*released.lock().unwrap(), 1);
}

/// 1,000 ended sessions, as `sessions.archived` will serve them, at a revision a test moves.
struct Ended {
    revision: Arc<AtomicU64>,
    rows: Vec<Value>,
}

impl Collection for Ended {
    fn revision(&self) -> u64 {
        self.revision.load(Ordering::Relaxed)
    }

    fn items(&self, from: usize, limit: usize) -> Vec<Value> {
        self.rows.iter().skip(from).take(limit).cloned().collect()
    }
}

// traces: D2 test "No procedure answers a growing collection whole on every call"
#[tokio::test]
async fn a_growing_collection_answers_its_revision_unchanged_to_a_caller_at_it_and_pages_the_rest() {
    let revision = Arc::new(AtomicU64::new(7));
    let rows = (0..1_000).map(|n| json!({ "id": format!("s-ended-{n}"), "callsign": "quiet heron", "history": "x".repeat(200) })).collect();
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker));
    server.collection("sessions.archived", Ended { revision: revision.clone(), rows });
    let daemon = serve(server).await;
    let ask = |asked: Value| post(&daemon.socket, "/v1/rpc/sessions.archived", Some(APP), asked);

    let (_, first) = ask(json!({})).await;
    let (_, second) = ask(json!({ "revision": 7, "from": 100 })).await;
    let (_, last) = ask(json!({ "revision": 7, "from": 900 })).await;
    let (_, again) = ask(json!({ "revision": 7 })).await;
    revision.store(8, Ordering::Relaxed);
    let (_, moved) = ask(json!({ "revision": 7 })).await;
    let (stray, _) = ask(json!({ "revision": 7, "all": true })).await;
    let (stranger, _) = post(&daemon.socket, "/v1/rpc/sessions.archived", Some(CREDENTIAL), json!({})).await;

    assert_eq!((first["revision"].as_u64(), first["items"].as_array().unwrap().len(), first["next"].as_u64()), (Some(7), PAGE, Some(100)));
    assert_eq!(second["items"][0]["id"], "s-ended-100");
    assert_eq!(second["next"], 200);
    assert_eq!((last["items"].as_array().unwrap().len(), &last["next"]), (100, &Value::Null), "{}", last["next"]);
    assert_eq!(again, json!({ "revision": 7, "unchanged": true }));
    assert!(serde_json::to_vec(&again).unwrap().len() < 1024);
    assert_eq!((moved["revision"].as_u64(), moved["items"][0]["id"].as_str()), (Some(8), Some("s-ended-0")));
    assert_eq!(stray, StatusCode::BAD_REQUEST);
    assert_eq!(stranger, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn an_mcp_message_with_a_field_json_rpc_does_not_name_is_refused() {
    let mcp = mcp_daemon(&["echo"]).await;

    let (status, reply) =
        post(&mcp.daemon.socket, "/v1/mcp", Some(CREDENTIAL), json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list", "session": "s-bold-finch" })).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(reply["error"]["code"], -32600, "{reply}");
    assert!(mcp.tools.now().listed().is_empty());
}

#[tokio::test]
async fn initialize_offers_tools_that_announce_their_changes() {
    let mcp = mcp_daemon(&["echo"]).await;

    let reply = rpc(
        &mcp.daemon.socket,
        1,
        "initialize",
        json!({ "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "claude-code", "version": "2" } }),
    )
    .await;

    assert_eq!(reply["result"]["capabilities"]["tools"]["listChanged"], true);
    assert_eq!(reply["result"]["serverInfo"]["version"], BUILD);
    assert_eq!(reply["result"]["protocolVersion"], "2025-06-18");
}

#[tokio::test]
async fn a_notification_is_taken_without_an_answer() {
    let mcp = mcp_daemon(&["echo"]).await;

    let (status, reply) = post(&mcp.daemon.socket, "/v1/mcp", Some(CREDENTIAL), json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;

    assert_eq!(status, StatusCode::ACCEPTED);
    assert_eq!(reply, Value::Null);
}

fn judged(input: &PermissionsJudgeInput) -> ProgramJudgment {
    ProgramJudgment { verdict: ProgramJudgmentVerdict::Allowed, reason: "checker".to_owned(), text: input.tool.clone(), stops_turn: false }
}

fn bash() -> PermissionsJudgeInput {
    PermissionsJudgeInput { door: "claude-code".to_owned(), tool: "Bash".to_owned(), input: json!({ "command": "ls" }), cwd: None }
}

/// A daemon serving `permissions.judge` as the calling session, with the calls it ran.
async fn judging() -> (Daemon, Arc<Mutex<Vec<(SessionId, PermissionsJudgeInput)>>>) {
    let asked = Arc::new(Mutex::new(Vec::new()));
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(OneSpeaker));
    let record = asked.clone();
    server.handle_as::<permissions::Judge>(move |caller: SessionId, input: PermissionsJudgeInput| {
        let answer = judged(&input);
        record.lock().unwrap().push((caller, input));
        async move { Ok(answer) }
    });
    (serve(server).await, asked)
}

#[tokio::test]
async fn a_session_procedure_runs_as_the_session_its_credential_speaks_for() {
    let (daemon, asked) = judging().await;

    let answer = Client::for_session(&daemon.socket, CREDENTIAL).unwrap().call::<permissions::Judge>(&bash()).await.unwrap();

    assert_eq!(answer.verdict, ProgramJudgmentVerdict::Allowed);
    assert_eq!(*asked.lock().unwrap(), [(session("s-quiet-heron"), bash())]);
}

#[tokio::test]
async fn a_session_procedure_refuses_a_caller_no_session_holds() {
    let (daemon, asked) = judging().await;

    let unnamed = Client::new(&daemon.socket).call::<permissions::Judge>(&bash()).await.unwrap_err();
    let the_app = app(&daemon.socket).call::<permissions::Judge>(&bash()).await.unwrap_err();
    let stranger = Client::for_session(&daemon.socket, "ffffffffffffffffffffffffffffffff").unwrap().call::<permissions::Judge>(&bash()).await.unwrap_err();

    for refused in [unnamed, the_app, stranger] {
        assert!(matches!(&refused, ClientError::Refused { code: Some(code), .. } if code == "denied"), "{refused}");
    }
    assert!(asked.lock().unwrap().is_empty(), "a caller no session holds reached the handler");
}
