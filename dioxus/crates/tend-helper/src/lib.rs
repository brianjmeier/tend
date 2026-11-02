//! D8 helper: the small binary every program launches by absolute path. `mcp` is a standard stdio
//! MCP server that relays each message to the daemon's MCP endpoint (D2) as the session its
//! credential names, redialling a dropped socket so the program keeps its MCP session across a
//! daemon restart. `hook` asks the gate (D28) about each of the program's commands and blocks it
//! whenever the gate cannot answer. `rollback` puts a kept generation of the state document back
//! while no daemon runs. The helper decides nothing: the daemon, or D1's writer, answers.

use std::io;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use clap::Parser;
use serde_json::{Value, json};
use tend_client::{Client, ClientError, McpPosted};
use tend_state::{RestoreRefusal, Revision};
use tend_wire::r#gen::permissions;
use tend_wire::r#gen::types::{PermissionsJudgeInput, ProgramJudgment, ProgramJudgmentVerdict};
use tend_world::{Install, World};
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
    /// Puts kept generation `generation` (1 is the newest) of the state document back, while no
    /// daemon holds it.
    Rollback {
        /// The folder that holds the install.
        /// shortcut: required until D32's boot takes the Rust app's `Install` for this home or checkout.
        #[arg(long)]
        under: PathBuf,
        generation: usize,
    },
}

/// Puts kept generation `generation` of `install`'s state document back as its current document.
///
/// # Errors
/// A daemon holds the state document, or no readable document is kept at that generation.
pub async fn rollback(install: &Install, generation: usize, world: &World) -> Result<Revision, RestoreRefusal> {
    tend_state::restore(install, generation, world).await
}

/// How long the hook waits for the gate before it blocks the command.
pub const HOOK_PATIENCE: Duration = Duration::from_secs(140);

/// The programs whose hook input and answer the helper speaks: Claude Code's `PreToolUse` shape,
/// in which the other ports' plugins and Codex's asks put their calls.
const DOORS: &[&str] = &["claude-code", "codex", "opencode", "pi"];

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

/// What the teller hears: a version of the session's tool listing, as the program got it or as
/// the daemon has it now, or the quiet after its last word ending.
enum Heard {
    Listed(String),
    Latest(String),
    Quiet,
}

/// The program is told at most once in this long.
pub const TELL_EVERY: Duration = Duration::from_secs(1);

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
    let (out, outbox) = mpsc::unbounded_channel();
    let (heard, hearing) = mpsc::unbounded_channel();
    let mut tasks = JoinSet::new();
    tasks.spawn(write(to_program, outbox));
    tasks.spawn(tell(hearing, out.clone(), world.clone()));
    tasks.spawn(follow(daemon.clone(), heard.clone(), world.clone()));
    let mut lines = BufReader::new(from_program).lines();
    while let Some(line) = lines.next_line().await? {
        if !line.trim().is_empty() {
            tasks.spawn(relay(daemon.clone(), line, heard.clone(), out.clone(), world.clone()));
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
async fn relay(daemon: Arc<Client>, line: String, heard: mpsc::UnboundedSender<Heard>, out: mpsc::UnboundedSender<String>, world: World) {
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
    let answer = match posted {
        McpPosted::Accepted => return,
        McpPosted::Answer(text) => {
            let reply = serde_json::from_str::<Value>(&text).ok();
            let version = reply.as_ref().and_then(|reply| reply.pointer("/result/_meta/tend~1version")).and_then(Value::as_str);
            if let Some(version) = version.filter(|_| method.as_deref() == Some("tools/list")) {
                let _ = heard.send(Heard::Listed(version.to_owned()));
            }
            text
        }
        McpPosted::Refused(words) => match id {
            Some(id) => json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32000, "message": words } }).to_string(),
            None => return,
        },
    };
    // The program closing its end ends the bridge; an answer it no longer reads is moot.
    let _ = out.send(answer);
}

/// Follows the daemon's changes feed for this session, redialling it whenever it drops. The feed
/// names the session's version when it opens and again only when that session's listing changes.
async fn follow(daemon: Arc<Client>, heard: mpsc::UnboundedSender<Heard>, world: World) {
    let mut backoff = Backoff::new();
    loop {
        if let Ok(mut feed) = daemon.tool_changes().await {
            while let Ok(Some(version)) = feed.next().await {
                backoff = Backoff::new();
                if heard.send(Heard::Latest(version)).is_err() {
                    return;
                }
            }
        }
        backoff.wait(&world).await;
    }
}

/// The versions the teller knows: what the program last listed, what the daemon has, and what
/// the program was last told of.
#[derive(Default)]
struct Versions {
    listed: Option<String>,
    latest: Option<String>,
    told: Option<String>,
}

impl Versions {
    /// The program listed once, the daemon has moved past that listing, and the program has not
    /// been told of where it moved.
    fn owes_word(&self) -> bool {
        self.listed.is_some() && self.latest.is_some() && self.listed != self.latest && self.told != self.latest
    }

    fn hear(&mut self, heard: Heard) {
        match heard {
            Heard::Listed(version) => {
                self.listed = Some(version);
                self.told = None;
            }
            Heard::Latest(version) => self.latest = Some(version),
            Heard::Quiet => {}
        }
    }
}

/// Tells the program its tools changed: once for each version it has not listed, at most once
/// every `TELL_EVERY`, and never once it has listed what the daemon has.
async fn tell(mut hearing: mpsc::UnboundedReceiver<Heard>, out: mpsc::UnboundedSender<String>, world: World) {
    let mut versions = Versions::default();
    let mut quiet_until = world.clock.now();
    loop {
        if versions.owes_word() && world.clock.now() >= quiet_until {
            if out.send(LIST_CHANGED.to_owned()).is_err() {
                return;
            }
            versions.told.clone_from(&versions.latest);
            quiet_until = world.clock.now() + TELL_EVERY;
        } else {
            let heard = if versions.owes_word() {
                // What the program listed meanwhile wins over the quiet ending, so it is never told of a listing it holds.
                tokio::select! {
                    biased;
                    heard = hearing.recv() => heard,
                    () = world.timers.sleep_until(quiet_until) => Some(Heard::Quiet),
                }
            } else {
                hearing.recv().await
            };
            let Some(heard) = heard else { return };
            versions.hear(heard);
        }
    }
}
