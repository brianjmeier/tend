//! A running Codex, spoken to as `app-server` JSON-RPC lines over its standard input and output:
//! the requests that open its thread, then turns on that thread.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use futures::channel::{mpsc, oneshot};
use futures::future::BoxFuture;
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{Delivery, DeliveryFault, Interrupt, LaunchPlan, LaunchRefusal, Mode, ProgramEvent, Running};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};

use crate::launch;
use crate::translate::translate;

type Input = Arc<tokio::sync::Mutex<Box<dyn AsyncWrite + Send + Unpin>>>;

/// What the reader and the caller share.
#[derive(Default)]
struct Shared {
    /// A turn was asked for or is running.
    busy: AtomicBool,
    gone: AtomicBool,
    /// The running turn, once Codex names it.
    turn: Mutex<Option<String>>,
    /// Requests waiting on their answer, by id; emptied when Codex's output ends.
    waiting: Mutex<HashMap<u64, oneshot::Sender<Value>>>,
    next: AtomicU64,
}

impl Shared {
    fn turn(&self) -> Option<String> {
        self.turn.lock().unwrap_or_else(PoisonError::into_inner).clone()
    }

    fn set_turn(&self, turn: Option<String>) {
        self.busy.store(turn.is_some(), Ordering::SeqCst);
        *self.turn.lock().unwrap_or_else(PoisonError::into_inner) = turn;
    }

    fn waiting(&self) -> std::sync::MutexGuard<'_, HashMap<u64, oneshot::Sender<Value>>> {
        self.waiting.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub(crate) struct Live {
    input: Input,
    events: mpsc::UnboundedReceiver<ProgramEvent>,
    shared: Arc<Shared>,
    thread: String,
    turn_facts: Value,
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

/// Codex's own ask, answered: a command or a file change is declined, any other ask refused. No
/// gate is reachable from here (contract request filed), and no answer is a refusal.
pub(crate) fn refusal_of_ask(id: &Value, method: &str) -> Value {
    if method == "item/commandExecution/requestApproval" || method == "item/fileChange/requestApproval" {
        json!({ "id": id, "result": { "decision": "decline" } })
    } else {
        json!({ "id": id, "error": { "code": -32000, "message": "Tend cannot answer this ask, so it is refused" } })
    }
}

/// What one line of Codex's output does besides its events: answers a waiting request, has an ask
/// answered, or names the running turn.
async fn follow(line: &str, shared: &Shared, input: &Input) {
    let Ok(frame) = serde_json::from_str::<Value>(line) else { return };
    match (frame.get("id"), frame.get("method").and_then(Value::as_str)) {
        (Some(id), Some(method)) => {
            let _ = write(input, &refusal_of_ask(id, method)).await;
        }
        (Some(id), None) => {
            if let Some(answer) = id.as_u64().and_then(|id| shared.waiting().remove(&id)) {
                let _ = answer.send(frame);
            }
        }
        (None, Some("turn/started")) => shared.set_turn(frame["params"]["turn"]["id"].as_str().map(str::to_owned)),
        (None, Some("turn/completed")) => shared.set_turn(None),
        _ => {}
    }
}

/// How a launch opens Codex's thread.
pub(crate) struct Opening {
    pub(crate) launched: ProgramEvent,
    /// The folder of the skills the launch wrote, if it wrote any.
    pub(crate) skills: Option<String>,
    pub(crate) plan: LaunchPlan,
}

impl Live {
    /// Opens Codex's thread: its events start with `launched`, then its output as it comes, then
    /// `Exited` with what `ended` answers once its output ends.
    pub(crate) async fn open(
        opening: Opening,
        input: impl AsyncWrite + Send + Unpin + 'static,
        output: impl AsyncRead + Send + Unpin + 'static,
        ended: BoxFuture<'static, Option<i32>>,
    ) -> Result<Live, LaunchRefusal> {
        let (events, heard) = mpsc::unbounded();
        let _ = events.unbounded_send(opening.launched);
        let (alive, mut dropped) = oneshot::channel::<()>();
        let shared = Arc::new(Shared::default());
        let input: Input = Arc::new(tokio::sync::Mutex::new(Box::new(input)));
        let (reading, answering) = (shared.clone(), input.clone());
        tokio::spawn(async move {
            let mut lines = BufReader::new(output).lines();
            loop {
                let line = tokio::select! {
                    _ = &mut dropped => return,
                    line = lines.next_line() => line,
                };
                let Ok(Some(line)) = line else { break };
                follow(&line, &reading, &answering).await;
                for event in translate(&line) {
                    let _ = events.unbounded_send(event);
                }
            }
            reading.gone.store(true, Ordering::SeqCst);
            reading.set_turn(None);
            reading.waiting().clear();
            let code = ended.await;
            let _ = events.unbounded_send(ProgramEvent::Exited { code });
        });
        let mut live = Live { input, events: heard, shared, thread: String::new(), turn_facts: launch::turn_facts(&opening.plan), _alive: alive };
        let opened = |method: &str, answer: Result<Value, String>| answer.map_err(|why| LaunchRefusal::Missing(format!("Codex would not {method}: {why}")));
        opened("start", live.request("initialize", json!({ "clientInfo": { "name": "tend", "title": "Tend", "version": "0" }, "capabilities": {} })).await)?;
        write(&live.input, &json!({ "method": "initialized" })).await.map_err(|error| LaunchRefusal::Missing(format!("Codex's input is closed: {error}")))?;
        if let Some(folder) = opening.skills {
            opened("take Tend's skills", live.request("skills/extraRoots/set", json!({ "extraRoots": [folder] })).await)?;
        }
        let config = opened("read its config", live.request("config/read", json!({ "cwd": opening.plan.cwd })).await)?;
        let (method, params) = launch::thread(&opening.plan, config["config"]["developer_instructions"].as_str());
        let thread = opened("open its thread", live.request(method, params).await)?;
        live.thread =
            thread["thread"]["id"].as_str().ok_or_else(|| LaunchRefusal::Missing(format!("Codex opened a thread it did not name: {thread}")))?.to_owned();
        Ok(live)
    }

    /// Sends a request and waits on its answer: the result, or why there is none.
    async fn request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.shared.next.fetch_add(1, Ordering::SeqCst) + 1;
        let (answer, answered) = oneshot::channel();
        self.shared.waiting().insert(id, answer);
        write(&self.input, &json!({ "id": id, "method": method, "params": params })).await.map_err(|error| format!("its input is closed: {error}"))?;
        let frame = answered.await.map_err(|_| "it ended first".to_owned())?;
        match frame.get("error") {
            Some(error) => Err(error["message"].as_str().unwrap_or("no reason given").to_owned()),
            None => Ok(frame["result"].clone()),
        }
    }

    fn input_of(text: String) -> Value {
        json!([{ "type": "text", "text": text, "textElements": [] }])
    }
}

impl Running for Live {
    /// A prompt starts a turn between turns; mid-turn a steer goes into the running turn. Codex
    /// takes no queue or follow-up.
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        async move {
            if self.shared.gone.load(Ordering::SeqCst) {
                return Err(DeliveryFault::Gone);
            }
            if matches!(d.mode, Mode::Queue | Mode::FollowUp) {
                return Err(DeliveryFault::Unsupported(d.mode));
            }
            let running = self.shared.busy.swap(true, Ordering::SeqCst);
            match (d.mode, running, self.shared.turn()) {
                (Mode::Steer, true, Some(turn)) => {
                    let steer = json!({ "threadId": self.thread, "input": Live::input_of(d.text), "expectedTurnId": turn });
                    self.request("turn/steer", steer).await.map(drop).map_err(|_| DeliveryFault::Busy)
                }
                (_, true, _) => Err(DeliveryFault::Busy),
                (_, false, _) => {
                    let mut start = self.turn_facts.clone();
                    start["threadId"] = json!(self.thread);
                    start["input"] = Live::input_of(d.text);
                    match self.request("turn/start", start).await {
                        Ok(started) => {
                            if self.shared.busy.load(Ordering::SeqCst) && self.shared.turn().is_none() {
                                *self.shared.turn.lock().unwrap_or_else(PoisonError::into_inner) = started["turn"]["id"].as_str().map(str::to_owned);
                            }
                            Ok(())
                        }
                        Err(_) if self.shared.gone.load(Ordering::SeqCst) => Err(DeliveryFault::Gone),
                        Err(_) => {
                            self.shared.set_turn(None);
                            Err(DeliveryFault::Busy)
                        }
                    }
                }
            }
        }
        .boxed()
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        (&mut self.events).boxed()
    }

    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        async move {
            let Some(turn) = self.shared.turn() else { return Interrupt::NothingRunning };
            match self.request("turn/interrupt", json!({ "threadId": self.thread, "turnId": turn })).await {
                Ok(_) => Interrupt::Accepted,
                Err(why) => Interrupt::Refused(format!("Codex would not interrupt its turn: {why}")),
            }
        }
        .boxed()
    }
}
