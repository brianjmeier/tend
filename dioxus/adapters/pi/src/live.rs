//! A running Pi, spoken to as `--mode rpc` JSON lines over its standard input and output.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use futures::channel::{mpsc, oneshot};
use futures::future::BoxFuture;
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{Delivery, DeliveryFault, Interrupt, Mode, ProgramEvent, Running};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};

use crate::translate::translate;

pub(crate) struct Live {
    input: Box<dyn AsyncWrite + Send + Unpin>,
    events: mpsc::UnboundedReceiver<ProgramEvent>,
    turn: Arc<AtomicBool>,
    gone: Arc<AtomicBool>,
    /// Dropping it ends the reader, and with it the program.
    _alive: oneshot::Sender<()>,
}

/// Pi refused a prompt it was sent, so no turn started from it.
fn prompt_refused(line: &str) -> bool {
    let Ok(frame) = serde_json::from_str::<Value>(line) else { return false };
    frame["type"] == "response" && frame["command"] == "prompt" && frame["success"] == false
}

impl Live {
    /// The program's events start with `opening`, then its output as it comes, then `Exited` with
    /// what `ended` answers once its output ends.
    pub(crate) fn start(
        opening: Vec<ProgramEvent>,
        input: impl AsyncWrite + Send + Unpin + 'static,
        output: impl AsyncRead + Send + Unpin + 'static,
        ended: BoxFuture<'static, Option<i32>>,
    ) -> Live {
        let (events, heard) = mpsc::unbounded();
        for event in opening {
            let _ = events.unbounded_send(event);
        }
        let (alive, mut dropped) = oneshot::channel::<()>();
        let turn = Arc::new(AtomicBool::new(false));
        let gone = Arc::new(AtomicBool::new(false));
        let (reading, ending) = (turn.clone(), gone.clone());
        tokio::spawn(async move {
            let mut lines = BufReader::new(output).lines();
            loop {
                let line = tokio::select! {
                    _ = &mut dropped => return,
                    line = lines.next_line() => line,
                };
                let Ok(Some(line)) = line else { break };
                if prompt_refused(&line) {
                    reading.store(false, Ordering::SeqCst);
                }
                for event in translate(&line) {
                    match event {
                        ProgramEvent::TurnStarted => reading.store(true, Ordering::SeqCst),
                        ProgramEvent::TurnEnded => reading.store(false, Ordering::SeqCst),
                        _ => {}
                    }
                    let _ = events.unbounded_send(event);
                }
            }
            ending.store(true, Ordering::SeqCst);
            reading.store(false, Ordering::SeqCst);
            let code = ended.await;
            let _ = events.unbounded_send(ProgramEvent::Exited { code });
        });
        Live { input: Box::new(input), events: heard, turn, gone, _alive: alive }
    }

    async fn send(&mut self, command: Value) -> std::io::Result<()> {
        let mut line = command.to_string();
        line.push('\n');
        self.input.write_all(line.as_bytes()).await?;
        self.input.flush().await
    }
}

impl Running for Live {
    /// A prompt starts a turn between turns. Mid-turn, a steer goes into the running turn and a
    /// follow-up waits for it to end; between turns either starts one. Pi takes no queue.
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        async move {
            if self.gone.load(Ordering::SeqCst) {
                return Err(DeliveryFault::Gone);
            }
            let running = self.turn.swap(true, Ordering::SeqCst);
            let command = match (d.mode, running) {
                (Mode::Queue, _) => {
                    self.turn.store(running, Ordering::SeqCst);
                    return Err(DeliveryFault::Unsupported(d.mode));
                }
                (Mode::Prompt, true) => return Err(DeliveryFault::Busy),
                (Mode::Steer, true) => "steer",
                (Mode::FollowUp, true) => "follow_up",
                (_, false) => "prompt",
            };
            self.send(json!({ "type": command, "message": d.text })).await.map_err(|_| DeliveryFault::Gone)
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
            match self.send(json!({ "type": "abort" })).await {
                Ok(()) => Interrupt::Accepted,
                Err(error) => Interrupt::Refused(format!("Pi's input is closed: {error}")),
            }
        }
        .boxed()
    }
}
