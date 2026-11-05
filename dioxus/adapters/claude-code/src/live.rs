//! A running Claude Code, spoken to as JSON lines over its standard input and output.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use futures::channel::{mpsc, oneshot};
use futures::future::BoxFuture;
use futures::io::BufReader;
use futures::stream::BoxStream;
use futures::{AsyncBufReadExt, FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{Delivery, DeliveryFault, InlineImage, Interrupt, Launched, Mode, ProgramEvent, Running};
use tend_world::{Exit, Piped};

use crate::input::Input;
use crate::translate::translate;

/// The stop waiting on Claude Code's answer to its interrupt, by the interrupt's `request_id`.
#[derive(Default)]
struct Stopping(Mutex<Option<(String, oneshot::Sender<Interrupt>)>>);

impl Stopping {
    fn slot(&self) -> MutexGuard<'_, Option<(String, oneshot::Sender<Interrupt>)>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Hands a `control_response` to the stop whose interrupt it answers: success accepts it, an
    /// error refuses it in Claude Code's words.
    fn answer(&self, line: &str) {
        let Ok(frame) = serde_json::from_str::<Value>(line) else { return };
        if frame["type"] != "control_response" {
            return;
        }
        let response = &frame["response"];
        if let Some((_, ack)) = self.slot().take_if(|(id, _)| response["request_id"] == id.as_str()) {
            let _ = ack.send(match response["subtype"].as_str() {
                Some("success") => Interrupt::Accepted,
                _ => Interrupt::Refused(format!("Claude Code would not interrupt its turn: {}", response["error"].as_str().unwrap_or("no reason given"))),
            });
        }
    }
}

pub(crate) struct Live {
    pid: u32,
    input: Input,
    events: mpsc::UnboundedReceiver<ProgramEvent>,
    turn: Arc<AtomicBool>,
    gone: Arc<AtomicBool>,
    stopping: Arc<Stopping>,
    requests: u64,
    /// Dropping it ends the reader, and with it the program's group.
    _alive: oneshot::Sender<()>,
}

impl Live {
    /// The program's events start with `launched`, then its output as it comes, then `Exited` with
    /// its exit code once its output ends.
    pub(crate) fn start(launched: Launched, piped: Piped) -> Live {
        let Piped { mut group, input, output } = piped;
        let pid = group.id().leader();
        let (events, heard) = mpsc::unbounded();
        let _ = events.unbounded_send(ProgramEvent::Launched(launched));
        let (alive, mut dropped) = oneshot::channel::<()>();
        let turn = Arc::new(AtomicBool::new(false));
        let gone = Arc::new(AtomicBool::new(false));
        let stopping = Arc::new(Stopping::default());
        let (reading, ending, answering) = (turn.clone(), gone.clone(), stopping.clone());
        tokio::spawn(async move {
            let mut lines = BufReader::new(output).lines();
            loop {
                let line = tokio::select! {
                    _ = &mut dropped => return,
                    line = lines.next() => line,
                };
                let Some(Ok(line)) = line else { break };
                answering.answer(&line);
                for event in translate(&line) {
                    if event == ProgramEvent::TurnEnded {
                        reading.store(false, Ordering::SeqCst);
                    }
                    let _ = events.unbounded_send(event);
                }
            }
            ending.store(true, Ordering::SeqCst);
            reading.store(false, Ordering::SeqCst);
            answering.slot().take();
            let code = match group.wait().await {
                Exit::Code(code) => Some(code),
                Exit::Signal(_) | Exit::NotStarted(_) => None,
            };
            let _ = events.unbounded_send(ProgramEvent::Exited { code });
        });
        Live { pid, input: Input::start(input), events: heard, turn, gone, stopping, requests: 0, _alive: alive }
    }
}

fn said(text: String, images: &[InlineImage]) -> Value {
    let image = |image: &InlineImage| json!({ "type": "image", "source": { "type": "base64", "media_type": image.mime_type, "data": image.base64 } });
    let content: Vec<Value> = std::iter::once(json!({ "type": "text", "text": text })).chain(images.iter().map(image)).collect();
    json!({ "type": "user", "message": { "role": "user", "content": content } })
}

impl Running for Live {
    fn pid(&self) -> Option<u32> {
        Some(self.pid)
    }

    /// A prompt starts a turn between turns; a steer goes into the running turn, which Claude Code
    /// reads at its next step. It takes no queue or follow-up.
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        async move {
            if self.gone.load(Ordering::SeqCst) {
                return Err(DeliveryFault::Gone);
            }
            match d.mode {
                Mode::Prompt if self.turn.swap(true, Ordering::SeqCst) => return Err(DeliveryFault::Busy),
                Mode::Prompt => {}
                Mode::Steer => self.turn.store(true, Ordering::SeqCst),
                Mode::Queue | Mode::FollowUp => return Err(DeliveryFault::Unsupported(d.mode)),
            }
            self.input.send(&said(d.text, &d.images)).await.map_err(|_| DeliveryFault::Gone)
        }
        .boxed()
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        (&mut self.events).boxed()
    }

    fn compacts(&self) -> bool {
        true
    }

    /// Claude Code's own `/compact`, with the note as what it keeps: a turn of its own.
    fn compact(&mut self, keep: String) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        self.deliver(Delivery::prompt(format!("/compact {keep}")))
    }

    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        async move {
            if !self.turn.load(Ordering::SeqCst) {
                return Interrupt::NothingRunning;
            }
            self.requests += 1;
            let id = format!("tend-stop-{}", self.requests);
            let (ack, acked) = oneshot::channel();
            *self.stopping.slot() = Some((id.clone(), ack));
            let interrupt = json!({ "type": "control_request", "request_id": id, "request": { "subtype": "interrupt" } });
            if let Err(error) = self.input.send(&interrupt).await {
                return Interrupt::Refused(format!("Claude Code's input is closed: {error}"));
            }
            // No answer means Claude Code ended first, and nothing runs any more.
            acked.await.unwrap_or(Interrupt::NothingRunning)
        }
        .boxed()
    }
}
