//! D8 helper: the small binary every program launches by absolute path. `mcp` is a standard stdio
//! MCP server that relays each message to the daemon's MCP endpoint (D2) as the session its
//! credential names, redialling a dropped socket so the program never sees a restart or a
//! handover. `hook` answers block whenever the gate cannot answer. The helper decides nothing:
//! the daemon answers every message.

use std::io;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use bytes::Bytes;
use clap::Parser;
use http_body_util::{BodyExt, Full};
use hyper::body::{Body, Incoming};
use hyper::header::{AUTHORIZATION, HeaderValue, InvalidHeaderValue};
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use serde_json::{Value, json};
use tend_world::World;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::net::UnixStream;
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
    /// Runs before each of the program's commands; blocks it whenever the gate cannot answer.
    Hook { program: String },
}

/// The exit status that tells a program its hook blocked the command.
pub const HOOK_BLOCKS: u8 = 2;

/// The words a blocked command carries back to its program.
// shortcut: the wire has no procedure that asks the gate yet, so every command is blocked; the hook asks D28 once the wire carries it.
pub fn hook(program: &str) -> String {
    format!("Tend could not judge this {program} command, so it was blocked: the gate cannot be asked from this build.")
}

/// The daemon's MCP endpoint, reached as one session.
pub struct Daemon {
    socket: PathBuf,
    bearer: HeaderValue,
}

impl Daemon {
    /// The endpoint behind `socket`, as the session `credential` names.
    ///
    /// # Errors
    /// The credential cannot ride in a header.
    pub fn new(socket: PathBuf, credential: &str) -> Result<Daemon, InvalidHeaderValue> {
        Ok(Daemon { socket, bearer: HeaderValue::from_str(&format!("Bearer {credential}"))? })
    }

    async fn send(&self, method: Method, path: &str, body: Bytes) -> Result<Response<Incoming>, Dropped> {
        let stream = UnixStream::connect(&self.socket).await.map_err(|_| Dropped::Unreached)?;
        let (mut sender, connection) = hyper::client::conn::http1::handshake(TokioIo::new(stream)).await.map_err(|_| Dropped::Unreached)?;
        tokio::spawn(connection);
        let request = Request::builder()
            .method(method)
            .uri(path)
            .header("host", "tend.local")
            .header(AUTHORIZATION, self.bearer.clone())
            .body(Full::new(body))
            .map_err(|_| Dropped::Unreached)?;
        sender.send_request(request).await.map_err(|error| Dropped::Midway(error.to_string()))
    }

    async fn post(&self, message: &str) -> Result<Posted, Dropped> {
        let response = self.send(Method::POST, "/v1/mcp", Bytes::from(message.to_owned())).await?;
        let status = response.status();
        let body = response.into_body().collect().await.map_err(|error| Dropped::Midway(error.to_string()))?.to_bytes();
        Ok(match status {
            StatusCode::OK => Posted::Reply(body),
            StatusCode::ACCEPTED => Posted::Accepted,
            _ => Posted::Refused(refusal_words(&body)),
        })
    }

    async fn changes(&self) -> Result<Incoming, Dropped> {
        let response = self.send(Method::GET, "/v1/mcp/changes", Bytes::new()).await?;
        if response.status() != StatusCode::OK {
            return Err(Dropped::Unreached);
        }
        Ok(response.into_body())
    }
}

enum Posted {
    Reply(Bytes),
    Accepted,
    Refused(String),
}

/// Why a message did not reach the daemon: before it was sent, or after.
enum Dropped {
    Unreached,
    Midway(String),
}

fn refusal_words(body: &[u8]) -> String {
    serde_json::from_slice::<Value>(body)
        .ok()
        .and_then(|refusal| refusal.pointer("/error/message").and_then(Value::as_str).map(str::to_owned))
        .unwrap_or_else(|| String::from_utf8_lossy(body).into_owned())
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

/// Serves the program's MCP until it closes its end.
///
/// # Errors
/// Reading the program's messages failed.
pub async fn mcp(daemon: Daemon, from_program: impl AsyncRead + Unpin, to_program: impl AsyncWrite + Unpin + Send + 'static, world: World) -> io::Result<()> {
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
async fn relay(daemon: Arc<Daemon>, line: String, listed: Arc<Mutex<Listed>>, out: mpsc::UnboundedSender<String>, world: World) {
    let message = serde_json::from_str::<Value>(&line).ok();
    let id = message.as_ref().and_then(|message| message.get("id")).cloned();
    let method = message.as_ref().and_then(|message| message.get("method")).and_then(Value::as_str).map(str::to_owned);
    let mut backoff = Backoff::new();
    let posted = loop {
        match daemon.post(&line).await {
            Ok(posted) => break posted,
            Err(Dropped::Midway(why)) if method.as_deref() == Some("tools/call") => {
                break Posted::Refused(format!("Tend's daemon went away while this call ran, so it may or may not have run: {why}"));
            }
            Err(Dropped::Unreached | Dropped::Midway(_)) => backoff.wait(&world).await,
        }
    };
    let (answer, stale) = match posted {
        Posted::Accepted => return,
        Posted::Reply(body) => {
            let reply = serde_json::from_slice::<Value>(&body).ok();
            let version = reply.as_ref().and_then(|reply| reply.pointer("/result/_meta/tend~1version")).and_then(Value::as_str);
            let stale = version.filter(|_| method.as_deref() == Some("tools/list")).is_some_and(|version| lock(&listed).listed(version.to_owned()));
            (String::from_utf8_lossy(&body).into_owned(), stale)
        }
        Posted::Refused(words) => match id {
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
async fn announce(daemon: Arc<Daemon>, listed: Arc<Mutex<Listed>>, out: mpsc::UnboundedSender<String>, world: World) {
    let mut backoff = Backoff::new();
    loop {
        if let Ok(mut feed) = daemon.changes().await {
            let mut buffer = Vec::new();
            while let Some(Ok(frame)) = feed.frame().await {
                buffer.extend_from_slice(frame.data_ref().map_or(&[][..], |data| data.as_ref()));
                while let Some(end) = buffer.iter().position(|byte| *byte == b'\n') {
                    let line: Vec<u8> = buffer.drain(..=end).collect();
                    let version = serde_json::from_slice::<Value>(&line).ok().and_then(|line| line.get("version").and_then(Value::as_str).map(str::to_owned));
                    if let Some(version) = version {
                        backoff = Backoff::new();
                        if lock(&listed).latest(version) && out.send(LIST_CHANGED.to_owned()).is_err() {
                            return;
                        }
                    }
                }
                if feed.is_end_stream() {
                    break;
                }
            }
        }
        backoff.wait(&world).await;
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
