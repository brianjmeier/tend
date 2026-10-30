//! A running OpenCode, spoken to as ACP JSON-RPC lines over its standard input and output: the
//! requests that open its session, then prompts on that session.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use futures::channel::{mpsc, oneshot};
use futures::future::BoxFuture;
use futures::io::BufReader;
use futures::stream::BoxStream;
use futures::{AsyncBufReadExt, AsyncWrite, AsyncWriteExt, FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{Delivery, DeliveryFault, Interrupt, LaunchRefusal, Mode, ProgramEvent, Running};
use tend_world::{Exit, Piped};

use crate::translate::translate;

type Input = Arc<tokio::sync::Mutex<Box<dyn AsyncWrite + Send + Unpin>>>;
type Waiting = Mutex<HashMap<u64, oneshot::Sender<Value>>>;

#[derive(Default)]
struct Shared {
    /// A prompt is out and its turn not yet ended.
    turn: AtomicBool,
    gone: AtomicBool,
    /// Requests waiting on their answer, by id; emptied when OpenCode's output ends.
    waiting: Waiting,
    next: AtomicU64,
}

impl Shared {
    fn waiting(&self) -> std::sync::MutexGuard<'_, HashMap<u64, oneshot::Sender<Value>>> {
        self.waiting.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub(crate) struct Live {
    input: Input,
    events: mpsc::UnboundedReceiver<ProgramEvent>,
    /// The port's own events, ACP saying nothing when a turn starts.
    said: mpsc::UnboundedSender<ProgramEvent>,
    shared: Arc<Shared>,
    session: String,
    /// Dropping it ends the reader, and with it the program.
    _alive: oneshot::Sender<()>,
}

async fn write(input: &Input, frame: &Value) -> std::io::Result<()> {
    let mut line = frame.to_string();
    line.push('\n');
    let mut input = input.lock().await;
    input.write_all(line.as_bytes()).await?;
    input.flush().await
}

/// OpenCode's own ask, answered: a permission is cancelled and anything else refused, since no
/// gate is reachable from here; the plugin already held the call on the gate.
pub(crate) fn refusal_of_ask(id: &Value, method: &str) -> Value {
    if method == "session/request_permission" {
        json!({ "jsonrpc": "2.0", "id": id, "result": { "outcome": { "outcome": "cancelled" } } })
    } else {
        json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": format!("Tend does not serve {method}") } })
    }
}

/// What one line of OpenCode's output does besides its events: answers a waiting request, or has
/// an ask refused. Answers whether it refused a prompt, whose turn then ends.
async fn follow(line: &str, shared: &Shared, input: &Input) -> bool {
    let Ok(frame) = serde_json::from_str::<Value>(line) else { return false };
    match (frame.get("id"), frame.get("method").and_then(Value::as_str)) {
        (Some(id), Some(method)) => {
            let _ = write(input, &refusal_of_ask(id, method)).await;
            false
        }
        (Some(id), None) => match id.as_u64().and_then(|id| shared.waiting().remove(&id)) {
            Some(answer) => {
                let _ = answer.send(frame);
                false
            }
            None => frame.get("error").is_some(),
        },
        _ => false,
    }
}

/// How a launch opens OpenCode's session.
pub(crate) struct Opening {
    pub(crate) launched: ProgramEvent,
    pub(crate) cwd: String,
    pub(crate) mcp_servers: Value,
    /// The session to load, when the launch resumes one.
    pub(crate) resume: Option<String>,
}

impl Live {
    /// Opens OpenCode's session: its events start with `launched`, then its output as it comes,
    /// then `Exited` with its exit code once its output ends.
    pub(crate) async fn open(opening: Opening, piped: Piped) -> Result<Live, LaunchRefusal> {
        let Piped { mut group, input, output } = piped;
        let (events, heard) = mpsc::unbounded();
        let _ = events.unbounded_send(opening.launched);
        let (alive, mut dropped) = oneshot::channel::<()>();
        let shared = Arc::new(Shared::default());
        let input: Input = Arc::new(tokio::sync::Mutex::new(input));
        let (reading, answering, said) = (shared.clone(), input.clone(), events.clone());
        tokio::spawn(async move {
            let mut lines = BufReader::new(output).lines();
            loop {
                let line = tokio::select! {
                    _ = &mut dropped => return,
                    line = lines.next() => line,
                };
                let Some(Ok(line)) = line else { break };
                let refused = follow(&line, &reading, &answering).await;
                for event in translate(&line).into_iter().chain(refused.then_some(ProgramEvent::TurnEnded)) {
                    if event == ProgramEvent::TurnEnded {
                        reading.turn.store(false, Ordering::SeqCst);
                    }
                    let _ = events.unbounded_send(event);
                }
            }
            reading.gone.store(true, Ordering::SeqCst);
            reading.turn.store(false, Ordering::SeqCst);
            reading.waiting().clear();
            let code = match group.wait().await {
                Exit::Code(code) => Some(code),
                Exit::Signal(_) | Exit::NotStarted(_) => None,
            };
            let _ = events.unbounded_send(ProgramEvent::Exited { code });
        });
        let mut live = Live { input, events: heard, said, shared, session: String::new(), _alive: alive };
        let opened = |what: &str, answer: Result<Value, String>| answer.map_err(|why| LaunchRefusal::Missing(format!("OpenCode would not {what}: {why}")));
        let client = json!({ "protocolVersion": 1, "clientCapabilities": { "fs": { "readTextFile": false, "writeTextFile": false }, "terminal": false } });
        opened("start", live.request("initialize", client).await)?;
        let mut session = json!({ "cwd": opening.cwd, "mcpServers": opening.mcp_servers });
        let method = match &opening.resume {
            Some(id) => {
                session["sessionId"] = json!(id);
                "session/load"
            }
            None => "session/new",
        };
        let answer = opened("open its session", live.request(method, session).await)?;
        live.session = match (answer["sessionId"].as_str(), opening.resume) {
            (Some(id), _) => id.to_owned(),
            (None, Some(id)) => id,
            (None, None) => return Err(LaunchRefusal::Missing(format!("OpenCode opened a session it did not name: {answer}"))),
        };
        Ok(live)
    }

    /// Sends a request and waits on its answer: the result, or why there is none.
    async fn request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.shared.next.fetch_add(1, Ordering::SeqCst) + 1;
        let (answer, answered) = oneshot::channel();
        self.shared.waiting().insert(id, answer);
        write(&self.input, &json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))
            .await
            .map_err(|error| format!("its input is closed: {error}"))?;
        let frame = answered.await.map_err(|_| "it ended first".to_owned())?;
        match frame.get("error") {
            Some(error) => Err(error["message"].as_str().unwrap_or("no reason given").to_owned()),
            None => Ok(frame["result"].clone()),
        }
    }
}

impl Running for Live {
    /// A prompt starts a turn between turns; its answer, when the turn ends, ends it. OpenCode takes
    /// no steer, queue or follow-up.
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        async move {
            if self.shared.gone.load(Ordering::SeqCst) {
                return Err(DeliveryFault::Gone);
            }
            if d.mode != Mode::Prompt {
                return Err(DeliveryFault::Unsupported(d.mode));
            }
            if self.shared.turn.swap(true, Ordering::SeqCst) {
                return Err(DeliveryFault::Busy);
            }
            let id = self.shared.next.fetch_add(1, Ordering::SeqCst) + 1;
            let prompt = json!({ "jsonrpc": "2.0", "id": id, "method": "session/prompt", "params": { "sessionId": self.session, "prompt": [{ "type": "text", "text": d.text }] } });
            write(&self.input, &prompt).await.map_err(|_| DeliveryFault::Gone)?;
            let _ = self.said.unbounded_send(ProgramEvent::TurnStarted);
            Ok(())
        }
        .boxed()
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        (&mut self.events).boxed()
    }

    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        async move {
            if !self.shared.turn.load(Ordering::SeqCst) {
                return Interrupt::NothingRunning;
            }
            match write(&self.input, &json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": self.session } })).await {
                Ok(()) => Interrupt::Accepted,
                Err(error) => Interrupt::Refused(format!("OpenCode's input is closed: {error}")),
            }
        }
        .boxed()
    }
}
