//! D8 helper: the small binary every program launches by absolute path. `mcp` is a standard stdio
//! MCP server that relays each message to the daemon's MCP endpoint (D2) as the session its
//! credential names, redialling a dropped socket so the program keeps its MCP session across a
//! daemon restart. `hook` asks the gate (D28) about each of the program's commands and blocks it
//! whenever the gate cannot answer. The helper decides nothing: the daemon answers every message.

use std::io;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use clap::Parser;
use serde_json::{Value, json};
use tend_client::{Client, ClientError, McpPosted};
use tend_wire::r#gen::permissions;
use tend_wire::r#gen::types::{PermissionsJudgeInput, ProgramJudgment, ProgramJudgmentVerdict};
use tend_world::World;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;
use tokio::task::JoinSet;

/// The helper's jobs. Anything else on its command line is refused (KI-28).
#[derive(Debug, PartialEq, Eq, Parser)]
#[command(name = "tend-helper")]
pub enum Job {
    /// Serves the program's MCP over stdio, as the session `TEND_SESSION_TOKEN` names.
    Mcp {
        #[arg(long)]
        socket: PathBuf,
    },
    /// Asks the gate about one of the program's commands, as the session `TEND_SESSION_TOKEN`
    /// names; blocks it whenever the gate cannot answer.
    Hook {
        #[arg(long)]
        socket: PathBuf,
        program: String,
    },
}

/// How long the hook waits for the gate before it blocks the command.
pub const HOOK_PATIENCE: Duration = Duration::from_secs(140);

/// The programs whose hook input and answer the helper speaks.
const DOORS: &[&str] = &["claude-code"];

/// What the hook tells its program.
#[derive(Debug, PartialEq, Eq)]
pub enum Hooked {
    /// The gate allowed the command.
    Allowed,
    /// The gate did not allow it: the program's own deny, carrying the gate's words, for stdout.
    Denied(String),
    /// The gate could not answer, in words for stderr.
    Blocked(String),
}

impl Hooked {
    /// The hook's exit status: 2 is the only one that blocks a command.
    pub fn status(&self) -> u8 {
        match self {
            Hooked::Allowed | Hooked::Denied(_) => 0,
            Hooked::Blocked(_) => 2,
        }
    }
}

/// Asks the gate behind `socket`, as the session `credential` names, about the command `program`
/// describes on its hook's stdin. Anything that keeps the gate from answering blocks the command.
pub async fn hook(socket: PathBuf, credential: &str, program: &str, stdin: &str, world: &World) -> Hooked {
    match judge(socket, credential, program, stdin, world).await {
        Ok(judgment) if judgment.verdict == ProgramJudgmentVerdict::Allowed => Hooked::Allowed,
        Ok(judgment) => Hooked::Denied(
            json!({ "hookSpecificOutput": { "hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": judgment.text } })
                .to_string(),
        ),
        Err(why) => Hooked::Blocked(format!("Tend could not judge this call, so it was blocked: {why}")),
    }
}

async fn judge(socket: PathBuf, credential: &str, program: &str, stdin: &str, world: &World) -> Result<ProgramJudgment, String> {
    if !DOORS.contains(&program) {
        return Err(format!("the hook takes one program: {}.", DOORS.join(", ")));
    }
    if credential.is_empty() {
        return Err("no session credential (TEND_SESSION_TOKEN); the hook speaks only for a Tend session.".to_owned());
    }
    let call = serde_json::from_str::<Value>(stdin).map_err(|error| format!("the program's hook input is not JSON: {error}"))?;
    let tool = call.get("tool_name").and_then(Value::as_str).ok_or("the program's hook input names no tool.")?;
    let input = PermissionsJudgeInput {
        door: program.to_owned(),
        tool: tool.to_owned(),
        input: call.get("tool_input").filter(|input| !input.is_null()).cloned().unwrap_or_else(|| json!({})),
        cwd: call.get("cwd").and_then(Value::as_str).map(str::to_owned),
    };
    let client = Client::for_session(socket, credential).map_err(|error| error.to_string())?;
    let late = world.timers.sleep_until(world.clock.now() + HOOK_PATIENCE);
    tokio::select! {
        answer = client.call::<permissions::Judge>(&input) => answer.map_err(|error| error.to_string()),
        () = late => Err(format!("the gate did not answer within {} seconds.", HOOK_PATIENCE.as_secs())),
    }
}

/// What the program last listed and the daemon's latest version, so the helper tells the program
/// its tools changed on every change until it lists them again.
#[derive(Default)]
struct Listed {
    listed: Option<String>,
    latest: Option<String>,
}

impl Listed {
    /// The program asked for a listing and got `version`; true when the daemon has moved past it.
    fn listed(&mut self, version: String) -> bool {
        self.listed = Some(version);
        self.stale()
    }

    /// The daemon's listing is `version` now; true when the program's listing is not it.
    fn latest(&mut self, version: String) -> bool {
        self.latest = Some(version);
        self.stale()
    }

    fn stale(&self) -> bool {
        self.listed.is_some() && self.latest.is_some() && self.listed != self.latest
    }
}

const LIST_CHANGED: &str = r#"{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}"#;
const FIRST_WAIT: Duration = Duration::from_millis(250);
const LONGEST_WAIT: Duration = Duration::from_secs(5);

/// A redial's wait, doubling from a quarter second to five.
struct Backoff(Duration);

impl Backoff {
    fn new() -> Backoff {
        Backoff(FIRST_WAIT)
    }

    async fn wait(&mut self, world: &World) {
        let at = world.clock.now() + self.0;
        self.0 = (self.0 * 2).min(LONGEST_WAIT);
        world.timers.sleep_until(at).await;
    }
}

/// Serves the program's MCP, as the session `daemon` speaks for, until the program closes its end.
///
/// # Errors
/// Reading the program's messages failed.
pub async fn mcp(daemon: Client, from_program: impl AsyncRead + Unpin, to_program: impl AsyncWrite + Unpin + Send + 'static, world: World) -> io::Result<()> {
    let daemon = Arc::new(daemon);
    let listed = Arc::new(Mutex::new(Listed::default()));
    let (out, outbox) = mpsc::unbounded_channel();
    let mut tasks = JoinSet::new();
    tasks.spawn(write(to_program, outbox));
    tasks.spawn(announce(daemon.clone(), listed.clone(), out.clone(), world.clone()));
    let mut lines = BufReader::new(from_program).lines();
    while let Some(line) = lines.next_line().await? {
        if !line.trim().is_empty() {
            tasks.spawn(relay(daemon.clone(), line, listed.clone(), out.clone(), world.clone()));
        }
        while tasks.try_join_next().is_some() {}
    }
    Ok(())
}

async fn write(mut to_program: impl AsyncWrite + Unpin, mut outbox: mpsc::UnboundedReceiver<String>) {
    while let Some(mut line) = outbox.recv().await {
        line.push('\n');
        if to_program.write_all(line.as_bytes()).await.is_err() || to_program.flush().await.is_err() {
            return;
        }
    }
}

/// Hands one message to the daemon and its answer back. A message that never reached the daemon
/// waits for it; one that may have reached it is sent again only when running it twice is
/// harmless, which a tool call is not.
async fn relay(daemon: Arc<Client>, line: String, listed: Arc<Mutex<Listed>>, out: mpsc::UnboundedSender<String>, world: World) {
    let message = serde_json::from_str::<Value>(&line).ok();
    let id = message.as_ref().and_then(|message| message.get("id")).cloned();
    let method = message.as_ref().and_then(|message| message.get("method")).and_then(Value::as_str).map(str::to_owned);
    let mut backoff = Backoff::new();
    let posted = loop {
        match daemon.mcp(&line).await {
            Ok(posted) => break posted,
            Err(ClientError::Http(why)) if method.as_deref() == Some("tools/call") => {
                break McpPosted::Refused(format!("Tend's daemon went away while this call ran, so it may or may not have run: {why}"));
            }
            Err(ClientError::Io(_) | ClientError::Http(_)) => backoff.wait(&world).await,
            Err(other) => break McpPosted::Refused(other.to_string()),
        }
    };
    let (answer, stale) = match posted {
        McpPosted::Accepted => return,
        McpPosted::Answer(text) => {
            let reply = serde_json::from_str::<Value>(&text).ok();
            let version = reply.as_ref().and_then(|reply| reply.pointer("/result/_meta/tend~1version")).and_then(Value::as_str);
            let stale = version.filter(|_| method.as_deref() == Some("tools/list")).is_some_and(|version| lock(&listed).listed(version.to_owned()));
            (text, stale)
        }
        McpPosted::Refused(words) => match id {
            Some(id) => (json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32000, "message": words } }).to_string(), false),
            None => return,
        },
    };
    // The program closing its end ends the bridge; an answer it no longer reads is moot.
    let _ = out.send(answer);
    if stale {
        let _ = out.send(LIST_CHANGED.to_owned());
    }
}

/// Follows the daemon's changes feed for this session, redialling it whenever it drops, and tells
/// the program its tools changed whenever the daemon's version is not the one it last listed.
async fn announce(daemon: Arc<Client>, listed: Arc<Mutex<Listed>>, out: mpsc::UnboundedSender<String>, world: World) {
    let mut backoff = Backoff::new();
    loop {
        if let Ok(mut feed) = daemon.tool_changes().await {
            while let Ok(Some(version)) = feed.next().await {
                backoff = Backoff::new();
                if lock(&listed).latest(version) && out.send(LIST_CHANGED.to_owned()).is_err() {
                    return;
                }
            }
        }
        backoff.wait(&world).await;
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
