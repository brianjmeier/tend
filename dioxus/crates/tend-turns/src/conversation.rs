//! The task that owns one conversation: its program, its turn state machine and its transcript.

use std::collections::VecDeque;
use std::io;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use futures::StreamExt;
use futures::channel::{mpsc, oneshot};
use futures::future::pending;
use tend_programs::{BoxFuture, DeliveryFault, Hand, Interrupt, ProgramEvent, Refusal, RefusalKind, Running, SessionId, TurnEvent};
use tend_wire::r#gen::types::{ConversationItemRole, ConversationPart, ConversationPartNoteNote, Letter, LetterContent, LetterSender, Said};

use crate::assembler::{self, Assembler};
use crate::{Command, Conversations, Delivered, Delivery, Row, STOP_GRACE, Stopped, Transcript, Wait, When, lock};

enum Turn {
    Idle,
    Running(Live),
}

struct Live {
    /// How many stops came before the words that started it; a later stop interrupts it.
    stops: u64,
    started: bool,
    output: bool,
    aborted: bool,
    /// The person's words that started it, until it says something.
    unanswered: Option<String>,
}

enum Next {
    Command(Option<Command>),
    Event(Option<ProgramEvent>),
    Grace,
}

pub(crate) struct Conversation {
    id: SessionId,
    running: Box<dyn Running>,
    hub: Conversations,
    /// Where finished rows are written; `None` when the folder could not be read, so no row is lost
    /// to a file it would overwrite.
    folder: Option<PathBuf>,
    transcript: Arc<Mutex<Transcript>>,
    assembler: Assembler,
    turn: Turn,
    stops: u64,
    /// Since a stop, only the person's own words or Continue start a turn (KI-1).
    stopped: bool,
    queue: VecDeque<Delivery>,
    grace: Option<BoxFuture<'static, ()>>,
    gone: bool,
}

fn gone() -> Refusal {
    Refusal { kind: RefusalKind::Gone, why: "the conversation's program has ended".to_owned() }
}

fn refused(fault: DeliveryFault) -> Delivered {
    match fault {
        DeliveryFault::Gone => Delivered::Refused(gone()),
        fault => Delivered::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("the program refused the words: {fault:?}") }),
    }
}

async fn wait(grace: &mut Option<BoxFuture<'static, ()>>) {
    match grace {
        Some(sleep) => sleep.await,
        None => pending().await,
    }
}

impl Conversation {
    /// Reads every row the session's folder already holds, each once.
    pub(crate) async fn load(
        id: SessionId,
        running: Box<dyn Running>,
        hub: Conversations,
        folder: PathBuf,
        transcript: Arc<Mutex<Transcript>>,
    ) -> Conversation {
        let files = hub.world.files.clone();
        let (listed, folder) = match files.list(&folder).await {
            Ok(listed) => (listed, Some(folder)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => (Vec::new(), Some(folder)),
            Err(error) => {
                tracing::warn!(session = %id, %error, "the transcript's folder could not be read; its rows stay in memory");
                (Vec::new(), None)
            }
        };
        let mut rows = Vec::with_capacity(listed.len());
        for path in listed {
            let read = files.read(&path).await.map_err(|error| error.to_string());
            match read.and_then(|bytes| serde_json::from_slice::<Row>(&bytes).map_err(|error| error.to_string())) {
                Ok(row) => rows.push(row),
                Err(error) => {
                    tracing::warn!(session = %id, path = %path.display(), %error, "a transcript row could not be read");
                    assembler::note(&mut rows, ConversationPartNoteNote::Error, "This row could not be read.", hub.world.clock.wall());
                }
            }
        }
        lock(&transcript).rows = rows;
        Conversation {
            id,
            running,
            hub,
            folder,
            transcript,
            assembler: Assembler::default(),
            turn: Turn::Idle,
            stops: 0,
            stopped: false,
            queue: VecDeque::new(),
            grace: None,
            gone: false,
        }
    }

    pub(crate) async fn run(mut self, mut inbox: mpsc::UnboundedReceiver<Command>) {
        loop {
            let next = {
                let mut events = self.running.events();
                tokio::select! {
                    biased;
                    command = inbox.next() => Next::Command(command),
                    () = wait(&mut self.grace) => Next::Grace,
                    event = events.next(), if !self.gone => Next::Event(event),
                }
            };
            match next {
                Next::Command(None) => return,
                Next::Command(Some(Command::Deliver(d, answer))) => {
                    let delivered = self.deliver(d).await;
                    let _ = answer.send(delivered);
                }
                Next::Command(Some(Command::Stop(by, answer))) => self.stop(by, answer).await,
                Next::Command(Some(Command::Resume(answer))) => {
                    self.stopped = false;
                    self.dispatch().await;
                    let _ = answer.send(());
                }
                Next::Grace => {
                    let _ = self.running.stop().await;
                    self.rest().await;
                }
                Next::Event(Some(event)) => self.read(event).await,
                Next::Event(None) => self.gone = true,
            }
        }
    }

    async fn deliver(&mut self, d: Delivery) -> Delivered {
        if self.gone {
            return Delivered::Refused(gone());
        }
        if d.from == Hand::Person {
            self.stopped = false;
            self.hub.send(&self.id, TurnEvent::PersonSaid);
        }
        match (&self.turn, d.when) {
            (Turn::Idle, _) if self.stopped => {
                self.queue.push_back(d);
                Delivered::Held(Wait::Stopped)
            }
            (Turn::Idle, _) => self.prompt(d).await,
            (Turn::Running(_), When::Steer) => self.steer(d).await,
            (Turn::Running(_), When::Queue) => {
                self.queue.push_back(d);
                Delivered::Queued
            }
        }
    }

    async fn prompt(&mut self, d: Delivery) -> Delivered {
        match self.running.deliver(tend_programs::Delivery::prompt(d.words.clone())).await {
            Ok(()) => {
                let unanswered = (d.from == Hand::Person).then(|| d.words.clone());
                self.turn = Turn::Running(Live { stops: self.stops, started: false, output: false, aborted: false, unanswered });
                self.said(&d).await;
                Delivered::Started
            }
            Err(DeliveryFault::Busy) => {
                self.queue.push_front(d);
                Delivered::Queued
            }
            Err(fault) => refused(fault),
        }
    }

    /// Into the running turn once; a program that takes no words mid-turn gets them as the next turn.
    async fn steer(&mut self, d: Delivery) -> Delivered {
        let steer = tend_programs::Delivery { text: d.words.clone(), mode: tend_programs::Mode::Steer };
        match self.running.deliver(steer).await {
            Ok(()) => {
                self.said(&d).await;
                Delivered::Steered
            }
            Err(DeliveryFault::Unsupported(_) | DeliveryFault::Busy) => {
                self.queue.push_back(d);
                Delivered::Queued
            }
            Err(fault) => refused(fault),
        }
    }

    /// The interrupt goes before anything else; the answer follows at once, and the take-back after it.
    async fn stop(&mut self, by: Hand, answer: oneshot::Sender<Stopped>) {
        let interrupt = self.running.stop().await;
        self.stops += 1;
        self.stopped = true;
        let (withdrawn, kept): (Vec<Delivery>, Vec<Delivery>) = self.queue.drain(..).partition(|d| d.from == Hand::Person);
        self.queue = kept.into();
        let stopping = matches!(self.turn, Turn::Running(_));
        let _ = answer.send(Stopped { stopping, withdrawn: withdrawn.into_iter().map(|d| d.words).collect() });
        self.hub.send(&self.id, TurnEvent::Stopped(by));
        let Turn::Running(live) = &mut self.turn else { return };
        live.aborted = true;
        let taken = if live.output { None } else { live.unanswered.take() };
        if let Some(words) = taken {
            let mut transcript = lock(&self.transcript);
            let draft = transcript.draft.take();
            transcript.draft = Some(draft.map_or_else(|| words.clone(), |draft| format!("{words}\n\n{draft}")));
        }
        self.keep_stopping(interrupt);
    }

    /// Asks the program to interrupt its turn.
    async fn interrupt(&mut self) {
        let interrupt = self.running.stop().await;
        self.keep_stopping(interrupt);
    }

    /// A program that refused the interrupt is asked again after the grace.
    fn keep_stopping(&mut self, interrupt: Interrupt) {
        if let Interrupt::Refused(_) = interrupt {
            self.grace = Some(self.hub.world.timers.sleep_until(self.hub.world.clock.now() + STOP_GRACE));
        }
    }

    async fn read(&mut self, event: ProgramEvent) {
        match &event {
            ProgramEvent::TurnStarted => return self.started().await,
            ProgramEvent::ItemOpened { .. } => {
                if let Turn::Running(live) = &mut self.turn {
                    live.output = true;
                    live.unanswered = None;
                }
            }
            ProgramEvent::Exited { .. } => self.gone = true,
            _ => {}
        }
        let finished = {
            let mut transcript = lock(&self.transcript);
            self.assembler.read(&mut transcript.rows, &event, self.hub.world.clock.wall())
        };
        self.write(finished).await;
        if matches!(event, ProgramEvent::TurnEnded | ProgramEvent::Exited { .. }) {
            self.rest().await;
        }
    }

    /// A turn the stop came before, or one the program started while stopped, is interrupted at once.
    async fn started(&mut self) {
        let stops = self.stops;
        if let Turn::Idle = self.turn {
            self.turn = Turn::Running(Live { stops, started: false, output: false, aborted: false, unanswered: None });
        }
        let Turn::Running(live) = &mut self.turn else { return };
        if live.started {
            return;
        }
        live.started = true;
        let late = self.stopped || live.stops < stops;
        live.aborted = live.aborted || late;
        self.hub.send(&self.id, TurnEvent::Started);
        if late {
            self.interrupt().await;
        }
    }

    /// Puts the running turn to rest, whether it ended or its stop's grace ran out, then sends what waits.
    async fn rest(&mut self) {
        if let Turn::Running(live) = std::mem::replace(&mut self.turn, Turn::Idle) {
            let mut finished = {
                let mut transcript = lock(&self.transcript);
                self.assembler.rest(&mut transcript.rows)
            };
            if live.aborted {
                let mut transcript = lock(&self.transcript);
                finished.push(assembler::note(&mut transcript.rows, ConversationPartNoteNote::Aborted, "Stopped.", self.hub.world.clock.wall()));
            }
            self.write(finished).await;
            self.grace = None;
            self.hub.send(&self.id, TurnEvent::Ended);
        }
        self.dispatch().await;
    }

    async fn dispatch(&mut self) {
        if self.stopped || self.gone || matches!(self.turn, Turn::Running(_)) {
            return;
        }
        if let Some(next) = self.queue.pop_front() {
            self.prompt(next).await;
        }
    }

    /// The words as the conversation's row, with who said them when it was not the person.
    async fn said(&mut self, d: &Delivery) {
        let at = self.hub.world.clock.wall();
        let n = {
            let mut transcript = lock(&self.transcript);
            let n = transcript.rows.len();
            let mut row = assembler::row(n, (ConversationItemRole::User, ConversationPart::Text { text: d.words.clone() }), at);
            row.said = said_by(&d.from, &d.words);
            transcript.rows.push(row);
            n
        };
        self.write(vec![n]).await;
    }

    async fn write(&mut self, finished: Vec<usize>) {
        let Some(folder) = &self.folder else { return };
        for n in finished {
            let bytes = serde_json::to_vec(&lock(&self.transcript).rows[n]).unwrap_or_default();
            let path = folder.join(format!("{n:012}.json"));
            if let Err(error) = self.hub.world.files.write_atomic(&path, bytes.into()).await {
                tracing::warn!(session = %self.id, path = %path.display(), %error, "a transcript row was not written");
            }
        }
    }
}

fn said_by(from: &Hand, words: &str) -> Option<Said> {
    let from = match from {
        Hand::Person => return None,
        Hand::Session(s) => LetterSender::Session { name: s.to_string() },
        Hand::Tendy(_) | Hand::Tend => LetterSender::Tend {},
    };
    Some(Said { letters: vec![Letter { from, mail: None, content: LetterContent::Words { body: words.to_owned() } }] })
}
