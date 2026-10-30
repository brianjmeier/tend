//! A running Claude Code, spoken to as JSON lines over its standard input and output.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use futures::channel::{mpsc, oneshot};
use futures::future::BoxFuture;
use futures::io::BufReader;
use futures::stream::BoxStream;
use futures::{AsyncBufReadExt, AsyncWrite, AsyncWriteExt, FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{Delivery, DeliveryFault, Interrupt, Launched, Mode, ProgramEvent, Running};
use tend_world::{Exit, Piped};

use crate::translate::translate;

pub(crate) struct Live {
    input: Box<dyn AsyncWrite + Send + Unpin>,
    events: mpsc::UnboundedReceiver<ProgramEvent>,
    turn: Arc<AtomicBool>,
    gone: Arc<AtomicBool>,
    requests: u64,
    /// Dropping it ends the reader, and with it the program's group.
    _alive: oneshot::Sender<()>,
}

impl Live {
    /// The program's events start with `launched`, then its output as it comes, then `Exited` with
    /// its exit code once its output ends.
    pub(crate) fn start(launched: Launched, piped: Piped) -> Live {
        let Piped { mut group, input, output } = piped;
        let (events, heard) = mpsc::unbounded();
        let _ = events.unbounded_send(ProgramEvent::Launched(launched));
        let (alive, mut dropped) = oneshot::channel::<()>();
        let turn = Arc::new(AtomicBool::new(false));
        let gone = Arc::new(AtomicBool::new(false));
        let (reading, ending) = (turn.clone(), gone.clone());
        tokio::spawn(async move {
            let mut lines = BufReader::new(output).lines();
            loop {
                let line = tokio::select! {
                    _ = &mut dropped => return,
                    line = lines.next() => line,
                };
                let Some(Ok(line)) = line else { break };
                for event in translate(&line) {
                    if event == ProgramEvent::TurnEnded {
                        reading.store(false, Ordering::SeqCst);
                    }
                    let _ = events.unbounded_send(event);
                }
            }
            ending.store(true, Ordering::SeqCst);
            reading.store(false, Ordering::SeqCst);
            let code = match group.wait().await {
                Exit::Code(code) => Some(code),
                Exit::Signal(_) | Exit::NotStarted(_) => None,
            };
            let _ = events.unbounded_send(ProgramEvent::Exited { code });
        });
        Live { input, events: heard, turn, gone, requests: 0, _alive: alive }
    }

    async fn send(&mut self, message: Value) -> std::io::Result<()> {
        let mut line = message.to_string();
        line.push('\n');
        self.input.write_all(line.as_bytes()).await?;
        self.input.flush().await
    }
}

fn said(text: String) -> Value {
    json!({ "type": "user", "message": { "role": "user", "content": [{ "type": "text", "text": text }] } })
}

impl Running for Live {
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
            self.send(said(d.text)).await.map_err(|_| DeliveryFault::Gone)
        }
        .boxed()
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        (&mut self.events).boxed()
    }

    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        async move {
            if !self.turn.load(Ordering::SeqCst) {
                return Interrupt::NothingRunning;
            }
            self.requests += 1;
            let interrupt = json!({ "type": "control_request", "request_id": format!("tend-stop-{}", self.requests), "request": { "subtype": "interrupt" } });
            match self.send(interrupt).await {
                Ok(()) => Interrupt::Accepted,
                Err(error) => Interrupt::Refused(format!("Claude Code's input is closed: {error}")),
            }
        }
        .boxed()
    }
}
