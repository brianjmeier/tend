//! A running Pi, spoken to as `--mode rpc` JSON lines over its standard input and output. Each
//! command carries an id; a prompt and an abort wait on Pi's answer to it.

use std::collections::HashMap;
use std::future::Future;
use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use futures::channel::{mpsc, oneshot};
use futures::future::BoxFuture;
use futures::io::BufReader;
use futures::stream::BoxStream;
use futures::{AsyncBufReadExt, FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{Delivery, DeliveryFault, Interrupt, Mode, ProgramEvent, Running};
use tend_world::{Exit, Piped};

use crate::input::Input;
use crate::translate::translate;

/// How Pi refuses words while it works a turn or compacts: send them again once it rests.
const BUSY: [&str; 2] = ["Agent is already processing", "Cannot submit a prompt while compaction is in progress"];

/// What the reader and the caller share.
#[derive(Default)]
struct Shared {
    turn: AtomicBool,
    gone: AtomicBool,
    /// Commands waiting on Pi's answer, by id; emptied when Pi's output ends.
    waiting: Mutex<HashMap<String, oneshot::Sender<Value>>>,
}

impl Shared {
    fn waiting(&self) -> MutexGuard<'_, HashMap<String, oneshot::Sender<Value>>> {
        self.waiting.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub(crate) struct Live {
    pid: u32,
    input: Input,
    events: mpsc::UnboundedReceiver<ProgramEvent>,
    shared: Arc<Shared>,
    sent: u64,
    /// Dropping it ends the reader, and with it the program's group.
    _alive: oneshot::Sender<()>,
}

/// Hands Pi's answer to the command waiting on it.
fn answer(line: &str, shared: &Shared) {
    let Ok(frame) = serde_json::from_str::<Value>(line) else { return };
    if frame["type"] != "response" {
        return;
    }
    if let Some(waiting) = frame["id"].as_str().and_then(|id| shared.waiting().remove(id)) {
        let _ = waiting.send(frame);
    }
}

impl Live {
    /// The program's events start with `opening`, then its output as it comes, then `Exited` with
    /// its exit code once its output ends.
    pub(crate) fn start(opening: Vec<ProgramEvent>, piped: Piped) -> Live {
        let Piped { mut group, input, output } = piped;
        let pid = group.id().leader();
        let (events, heard) = mpsc::unbounded();
        for event in opening {
            let _ = events.unbounded_send(event);
        }
        let (alive, mut dropped) = oneshot::channel::<()>();
        let shared = Arc::new(Shared::default());
        let reading = shared.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(output).lines();
            loop {
                let line = tokio::select! {
                    _ = &mut dropped => return,
                    line = lines.next() => line,
                };
                let Some(Ok(line)) = line else { break };
                answer(&line, &reading);
                for event in translate(&line) {
                    match event {
                        ProgramEvent::TurnStarted => reading.turn.store(true, Ordering::SeqCst),
                        ProgramEvent::TurnEnded => reading.turn.store(false, Ordering::SeqCst),
                        _ => {}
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
        Live { pid, input: Input::start(input), events: heard, shared, sent: 0, _alive: alive }
    }

    /// Queues `command` under an id of its own: the future answers once it is written, the receiver
    /// with Pi's answer to it, none once Pi has ended.
    fn command(&mut self, mut command: Value) -> (impl Future<Output = io::Result<()>> + Send + use<>, oneshot::Receiver<Value>) {
        self.sent += 1;
        let id = format!("tend-{}", self.sent);
        let (answer, answered) = oneshot::channel();
        self.shared.waiting().insert(id.clone(), answer);
        command["id"] = json!(id);
        (self.input.send(&command), answered)
    }
}

impl Running for Live {
    fn pid(&self) -> Option<u32> {
        Some(self.pid)
    }

    /// A prompt starts a turn between turns. Mid-turn, a steer goes into the running turn and a
    /// follow-up waits for it to end; between turns either starts one. Pi takes no queue. A prompt
    /// Pi refuses as busy is `Busy`, to be sent again once its turn ends, and for any other reason
    /// `Refused` in Pi's words. A steer or follow-up resolves once written: Pi answers it only
    /// when its running step is done, and always with success.
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        async move {
            if self.shared.gone.load(Ordering::SeqCst) {
                return Err(DeliveryFault::Gone);
            }
            let running = self.shared.turn.swap(true, Ordering::SeqCst);
            let kind = match (d.mode, running) {
                (Mode::Queue, _) => {
                    self.shared.turn.store(running, Ordering::SeqCst);
                    return Err(DeliveryFault::Unsupported(d.mode));
                }
                (Mode::Prompt, true) => return Err(DeliveryFault::Busy),
                (Mode::Steer, true) => "steer",
                (Mode::FollowUp, true) => "follow_up",
                (_, false) => "prompt",
            };
            let images: Vec<Value> = d.images.iter().map(|image| json!({ "type": "image", "data": image.base64, "mimeType": image.mime_type })).collect();
            let (written, answered) = self.command(match images.is_empty() {
                true => json!({ "type": kind, "message": d.text }),
                false => json!({ "type": kind, "message": d.text, "images": images }),
            });
            written.await.map_err(|_| DeliveryFault::Gone)?;
            if kind != "prompt" {
                return Ok(());
            }
            let answer = answered.await.map_err(|_| DeliveryFault::Gone)?;
            if answer["success"] != false {
                return Ok(());
            }
            self.shared.turn.store(false, Ordering::SeqCst);
            let error = answer["error"].as_str().unwrap_or("no reason given");
            if BUSY.iter().any(|busy| error.starts_with(busy)) { Err(DeliveryFault::Busy) } else { Err(DeliveryFault::Refused(error.to_owned())) }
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
            let (written, answered) = self.command(json!({ "type": "abort" }));
            if let Err(error) = written.await {
                return Interrupt::Refused(format!("Pi's input is closed: {error}"));
            }
            match answered.await {
                Ok(answer) if answer["success"] != false => Interrupt::Accepted,
                Ok(answer) => Interrupt::Refused(format!("Pi would not abort its turn: {}", answer["error"].as_str().unwrap_or("no reason given"))),
                // Pi ended before it answered, and nothing runs any more.
                Err(_) => Interrupt::NothingRunning,
            }
        }
        .boxed()
    }
}
