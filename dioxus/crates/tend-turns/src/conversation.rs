//! The task that owns one conversation: its program, its turn state machine and its transcript.

use crate::CONTINUE;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use std::collections::VecDeque;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use futures::channel::oneshot;
use futures::future::pending;
use futures::{FutureExt, StreamExt};
use serde::{Deserialize, Serialize};
use tend_programs::{BoxFuture, DeliveryFault, Hand, Interrupt, LaunchRefusal, ProgramEvent, Refusal, RefusalKind, Route, Running, SessionId, TurnEvent};
use tend_wire::r#gen::types::{
    ConversationItemRole, ConversationPart, ConversationPartNoteNote, ConversationPreview, ConversationPreviewOmitted, Letter, LetterContent, LetterSender,
    Said,
};
use tend_wire::next::plain_file_name;
use tend_world::{Files, Instant, Timers};
use tokio::sync::mpsc::UnboundedReceiver;

use crate::assembler::{self, Assembler};
use crate::{
    Command, Conversations, Delivered, Delivery, INLINE, PREVIEW, Row, STALL_SILENCE, STOP_GRACE, SWITCH_DEADLINE, Stopped, Transcript, Wait, When, lock,
};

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
    Silence,
    Landed(Landing),
}

type Landing = Result<Box<dyn Running>, String>;

/// A program switch: asked, then landing once no turn runs.
struct Switch {
    to: Route,
    answer: oneshot::Sender<Result<(), Refusal>>,
    /// The launch raced against its deadline, from when it began.
    landing: Option<(Instant, BoxFuture<'static, Landing>)>,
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
    /// Since the person's Stop, only the person's own words or Continue start a turn (KI-1).
    stopped: bool,
    queue: VecDeque<Delivery>,
    /// What changed about its session, for the first words of the next turn; words of their own, so
    /// nothing counts it as queued and nothing waits on it.
    notice: Option<String>,
    /// What the folder holds of the queue, the stop, the notice and the draft, for the conversation after this one.
    kept: Kept,
    /// The queue came from the conversation before this one: its words go first, once something
    /// wakes this one.
    woken_by_next: bool,
    grace: Option<BoxFuture<'static, ()>>,
    /// The running turn's program last said something then; the window ends `STALL_SILENCE` later.
    heard: Instant,
    silence: Option<BoxFuture<'static, ()>>,
    /// The running turn stalled, until its program speaks again or the turn rests.
    stalled: bool,
    /// The program is compacting its context, until it starts over (KI-2).
    compacting: bool,
    /// What the session asked to keep when it compacts itself, once its turn rests.
    compact: Option<String>,
    /// The note of the compaction the session asked for that runs now, for the words that follow it.
    compacting_for: Option<String>,
    switch: Option<Switch>,
    gone: bool,
}

/// The file in a conversation's folder that holds what the next conversation takes on. Its rows
/// are `.json`, its attachments `.txt`, and mail's receipts `.mail`.
const HELD: &str = "held.words";

/// The image type `bytes` start as, of those a provider takes: another would have it refuse the
/// message, and a refused message holds the conversation.
fn image_type(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, ..] => Some("image/png"),
        [0xFF, 0xD8, 0xFF, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', b'7' | b'9', b'a', ..] => Some("image/gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}

/// A MIME type as a line of the prompt may hold it: a `type/subtype` token, else unknown.
fn plain_type(mime_type: &str) -> &str {
    let token = |part: &str| !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || "!#$&^_.+-".contains(c));
    match mime_type.split_once('/') {
        Some((kind, sub)) if token(kind) && token(sub) => mime_type,
        _ => "application/octet-stream",
    }
}

/// An image past this goes by its path alone.
const MOST_INLINE_IMAGE_BYTES: u64 = 8 * 1024 * 1024;
const MOST_INLINE_IMAGES: usize = 4;

/// What a conversation still held, and whether the person's Stop still held it, as its next one
/// reads it after a rest, a restart or a handover.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Kept {
    stopped: bool,
    words: Vec<Delivery>,
    #[serde(default)]
    notice: Option<String>,
    /// The words a stop gave back, still in the composer.
    #[serde(default)]
    draft: Option<String>,
    /// What the session asked to keep, for a compaction that has not run yet.
    #[serde(default)]
    compact: Option<String>,
}

/// What a session that compacted itself hears next.
fn carry_on(keep: &str) -> String {
    format!("Tend compacted your conversation. Carry on from your note: {keep}")
}

/// What a session whose own compaction did not run hears next.
fn could_not(why: &str, keep: &str) -> String {
    format!("Tend could not compact: {why}. Carry on from your note: {keep}")
}

/// `words` as the notice of the session whose folder is `folder`, while no conversation runs for it.
pub(crate) async fn keep_notice(folder: &Path, files: &Arc<dyn Files>, words: String) -> io::Result<()> {
    let path = folder.join(HELD);
    let mut kept = match files.read(&path).await {
        Ok(bytes) => serde_json::from_slice::<Kept>(&bytes)?,
        Err(error) if error.kind() == io::ErrorKind::NotFound => Kept::default(),
        Err(error) => return Err(error),
    };
    kept.notice = Some(words);
    files.write_atomic(&path, serde_json::to_vec(&kept)?.into()).await
}

/// `d` after the words the session whose folder is `folder` holds for its next conversation, while
/// none runs for it: each kept in turn, none replacing another.
pub(crate) async fn keep_words(folder: &Path, files: &Arc<dyn Files>, d: Delivery) -> io::Result<()> {
    let path = folder.join(HELD);
    let mut kept = match files.read(&path).await {
        Ok(bytes) => serde_json::from_slice::<Kept>(&bytes)?,
        Err(error) if error.kind() == io::ErrorKind::NotFound => Kept::default(),
        Err(error) => return Err(error),
    };
    kept.words.push(d);
    files.write_atomic(&path, serde_json::to_vec(&kept)?.into()).await
}

/// The rows the session's folder holds, into `transcript`, answering whether it holds words kept
/// for the next conversation too; `None` when the folder cannot be read.
pub(crate) async fn read_rows(id: &SessionId, folder: &Path, hub: &Conversations, transcript: &Mutex<Transcript>) -> Option<bool> {
    let files = hub.world.files.clone();
    let listed = match files.list(folder).await {
        Ok(listed) => listed,
        Err(error) if error.kind() == io::ErrorKind::NotFound => Vec::new(),
        Err(error) => {
            tracing::warn!(session = %id, %error, "the transcript's folder could not be read; its rows stay in memory");
            return None;
        }
    };
    let held = listed.iter().any(|path| path.file_name().is_some_and(|name| name == HELD));
    let mut rows = Vec::with_capacity(listed.len());
    for path in listed.into_iter().filter(|path| path.extension().is_some_and(|ext| ext == "json")) {
        let read = files.read(&path).await.map_err(|error| error.to_string());
        match read.and_then(|bytes| serde_json::from_slice::<Row>(&bytes).map_err(|error| error.to_string())) {
            Ok(row) => rows.push(row),
            Err(error) => {
                tracing::warn!(session = %id, path = %path.display(), %error, "a transcript row could not be read");
                assembler::note(&mut rows, ConversationPartNoteNote::Error, "This row could not be read.", hub.world.clock.wall());
            }
        }
    }
    lock(transcript).rows = rows;
    Some(held)
}

fn gone() -> Refusal {
    Refusal { kind: RefusalKind::Gone, why: "the conversation's program has ended".to_owned() }
}

/// Why a program did not take what it was sent, in words.
fn fault_words(fault: &DeliveryFault) -> String {
    match fault {
        DeliveryFault::Busy => "its program was still busy".to_owned(),
        DeliveryFault::Unsupported(mode) => format!("its program takes no {mode:?}"),
        DeliveryFault::Refused(why) => why.clone(),
        DeliveryFault::Gone => "its program has ended".to_owned(),
    }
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

/// The program's answer to a stop already sent, or a refusal when none comes by the grace.
async fn acknowledged(sent: Option<Interrupt>, ack: BoxFuture<'_, Interrupt>, timers: &dyn Timers, grace: Instant) -> Interrupt {
    if let Some(answer) = sent {
        return answer;
    }
    tokio::select! {
        answer = ack => answer,
        () = timers.sleep_until(grace) => Interrupt::Refused("no answer within the grace".to_owned()),
    }
}

async fn land(switch: &mut Option<Switch>) -> Landing {
    match switch.as_mut().and_then(|switch| switch.landing.as_mut()) {
        Some((_, landing)) => landing.await,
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
        let held = read_rows(&id, &folder, &hub, &transcript).await;
        let kept = match held {
            Some(true) => match hub.world.files.read(&folder.join(HELD)).await.map_err(|error| error.to_string()) {
                Ok(bytes) => serde_json::from_slice::<Kept>(&bytes).map_err(|error| error.to_string()),
                Err(error) => Err(error),
            }
            .unwrap_or_else(|error| {
                tracing::warn!(session = %id, %error, "the words this conversation held do not read");
                Kept::default()
            }),
            Some(false) | None => Kept::default(),
        };
        let folder = held.map(|_| folder);
        lock(&transcript).draft.clone_from(&kept.draft);
        let heard = hub.world.clock.now();
        Conversation {
            id,
            running,
            hub,
            folder,
            transcript,
            assembler: Assembler::default(),
            turn: Turn::Idle,
            stops: 0,
            stopped: kept.stopped,
            queue: kept.words.iter().cloned().collect(),
            woken_by_next: !kept.words.is_empty(),
            notice: kept.notice.clone(),
            compact: kept.compact.clone(),
            compacting_for: None,
            kept,
            grace: None,
            heard,
            silence: None,
            stalled: false,
            compacting: false,
            switch: None,
            gone: false,
        }
    }

    pub(crate) async fn run(mut self, mut inbox: UnboundedReceiver<Command>) {
        loop {
            let next = {
                let mut events = self.running.events();
                tokio::select! {
                    biased;
                    command = inbox.recv() => Next::Command(command),
                    () = wait(&mut self.grace) => Next::Grace,
                    landed = land(&mut self.switch) => Next::Landed(landed),
                    event = events.next(), if !self.gone => Next::Event(event),
                    () = wait(&mut self.silence) => Next::Silence,
                }
            };
            match next {
                Next::Command(None) => return,
                Next::Command(Some(Command::Deliver(d, answer))) => {
                    let delivered = self.deliver(d).await;
                    self.keep().await;
                    let _ = answer.send(delivered);
                }
                Next::Command(Some(Command::Note(text, detail, answer))) => {
                    let n = {
                        let mut transcript = lock(&self.transcript);
                        let n = assembler::note(&mut transcript.rows, ConversationPartNoteNote::System, &text, self.hub.world.clock.wall());
                        transcript.rows[n].item.detail = Some(detail);
                        n
                    };
                    self.write(vec![n]).await;
                    let _ = answer.send(());
                }
                Next::Command(Some(Command::Notice(words, answer))) => {
                    self.notice = Some(words);
                    self.keep().await;
                    let _ = answer.send(());
                }
                Next::Command(Some(Command::Stop(by, answer))) => self.stop(by, answer).await,
                Next::Command(Some(Command::Rest(by, answer))) => {
                    let held: Vec<Delivery> = self.queue.drain(..).collect();
                    self.stop(by, oneshot::channel().0).await;
                    self.put_to_rest().await;
                    self.queue = held.iter().cloned().collect();
                    // The next conversation wakes on what wakes it; this rest's stop ends here.
                    self.stopped = false;
                    self.keep().await;
                    let _ = answer.send(held);
                    return;
                }
                Next::Command(Some(Command::LetGo(answer))) if matches!(self.turn, Turn::Idle) && self.switch.is_none() => {
                    self.keep().await;
                    let _ = answer.send(true);
                    return;
                }
                Next::Command(Some(Command::LetGo(answer))) => {
                    let _ = answer.send(false);
                }
                Next::Command(Some(Command::Resume(answer))) => {
                    self.stopped = false;
                    self.dispatch().await;
                    let _ = answer.send(());
                }
                Next::Command(Some(Command::Switch(to, answer))) => self.ask_switch(to, answer),
                Next::Command(Some(Command::Compact(keep, answer))) => {
                    let asked = self.ask_compact(keep);
                    self.keep().await;
                    let _ = answer.send(asked);
                    self.dispatch().await;
                }
                Next::Landed(landed) => self.landed(landed).await,
                Next::Grace => {
                    let _ = self.running.stop().now_or_never();
                    self.rest().await;
                }
                Next::Silence => self.silent().await,
                Next::Event(Some(event)) => self.read(event).await,
                Next::Event(None) => self.read(ProgramEvent::Exited { code: None }).await,
            }
            self.keep().await;
        }
    }

    async fn deliver(&mut self, d: Delivery) -> Delivered {
        let switching = self.switch.is_some() && matches!(self.turn, Turn::Idle);
        if self.gone && !switching {
            return Delivered::Refused(gone());
        }
        if d.from == Hand::Person {
            self.stopped = false;
            lock(&self.transcript).draft = None;
            self.hub.send(&self.id, TurnEvent::PersonSaid);
        }
        match (&self.turn, d.when) {
            (Turn::Idle, _) if switching => {
                self.queue.push_back(d);
                Delivered::Held(Wait::Switching)
            }
            _ if self.compacting => {
                self.queue.push_back(d);
                Delivered::Held(Wait::Compacting)
            }
            (Turn::Idle, _) if self.stopped => {
                self.queue.push_back(d);
                Delivered::Held(Wait::Stopped)
            }
            (Turn::Idle, _) if self.woken_by_next || self.compact.is_some() => {
                self.woken_by_next = false;
                self.queue.push_back(d);
                self.dispatch().await;
                Delivered::Queued
            }
            (Turn::Idle, _) => self.prompt(d).await,
            (Turn::Running(_), _) if self.assembler.holding() => self.steer(d).await,
            (Turn::Running(_), _) if self.taking_words_while_silent() => {
                if self.steer_waiting().await {
                    self.steer(d).await
                } else {
                    self.queue.push_back(d);
                    Delivered::Queued
                }
            }
            (Turn::Running(_), When::Steer) => self.steer(d).await,
            (Turn::Running(_), When::Queue) => {
                self.queue.push_back(d);
                Delivered::Queued
            }
        }
    }

    async fn prompt(&mut self, d: Delivery) -> Delivered {
        let words = self.heard(&d.words);
        let (text, images) = self.with_files(&d, &words).await;
        match self.running.deliver(tend_programs::Delivery { text, mode: tend_programs::Mode::Prompt, images }).await {
            Ok(()) => {
                self.told().await;
                let unanswered = (d.from == Hand::Person).then(|| d.words.clone());
                self.turn = Turn::Running(Live { stops: self.stops, started: false, output: false, aborted: false, unanswered });
                self.hub.send(&self.id, TurnEvent::Started);
                self.listen();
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
        match self.say_into_turn(&d).await {
            Ok(()) => Delivered::Steered,
            Err(DeliveryFault::Unsupported(_) | DeliveryFault::Busy) => {
                self.queue.push_back(d);
                Delivered::Queued
            }
            Err(fault) => refused(fault),
        }
    }

    async fn say_into_turn(&mut self, d: &Delivery) -> Result<(), DeliveryFault> {
        let (text, images) = self.with_files(d, &d.words).await;
        self.running.deliver(tend_programs::Delivery { text, mode: tend_programs::Mode::Steer, images }).await?;
        self.said(d).await;
        Ok(())
    }

    /// A stalled turn may never end to take what waits behind it, so whoever's words go into it. A
    /// turn being stopped is about to end, and compaction holds words until it is done.
    fn taking_words_while_silent(&self) -> bool {
        self.stalled && !self.compacting && matches!(&self.turn, Turn::Running(live) if !live.aborted)
    }

    /// What waits goes into the silent turn in order, answering whether all of it went. A program
    /// that refuses keeps the rest for its next turn; one that takes no steer at all, as OpenCode,
    /// holds them until its turn ends.
    async fn steer_waiting(&mut self) -> bool {
        while let Some(d) = self.queue.pop_front() {
            if self.say_into_turn(&d).await.is_err() {
                self.queue.push_front(d);
                return false;
            }
        }
        true
    }

    /// The interrupt goes before anything else; the answer follows at once, and the take-back after it,
    /// before the program acknowledges. Only the person's Stop holds later turns and takes the
    /// person's words back (KI-1); another hand's, the gate's at its refusal limit, interrupts the
    /// running turn and leaves them be.
    async fn stop(&mut self, by: Hand, answer: oneshot::Sender<Stopped>) {
        let grace = self.hub.world.clock.now() + STOP_GRACE;
        let mut ack = self.running.stop();
        let sent = (&mut ack).now_or_never();
        self.stops += 1;
        let person = by == Hand::Person;
        self.stopped |= person;
        let (withdrawn, kept): (Vec<Delivery>, Vec<Delivery>) = self.queue.drain(..).partition(|d| person && d.from == Hand::Person);
        self.queue = kept.into_iter().filter(|d| !(d.from == Hand::Tend && d.words == CONTINUE)).collect();
        let stopping = matches!(self.turn, Turn::Running(_));
        let _ = answer.send(Stopped { stopping, withdrawn: withdrawn.into_iter().map(|d| d.words).collect() });
        self.hub.send(&self.id, TurnEvent::Stopped(by));
        let Turn::Running(live) = &mut self.turn else { return };
        live.aborted = true;
        let taken = if live.output || !person { None } else { live.unanswered.take() };
        if let Some(words) = taken {
            let mut transcript = lock(&self.transcript);
            let draft = transcript.draft.take();
            transcript.draft = Some(draft.map_or_else(|| words.clone(), |draft| format!("{words}\n\n{draft}")));
        }
        let interrupt = acknowledged(sent, ack, &*self.hub.world.timers, grace).await;
        self.keep_stopping(interrupt, grace);
    }

    /// Asks the program to interrupt its turn.
    async fn interrupt(&mut self) {
        let grace = self.hub.world.clock.now() + STOP_GRACE;
        let interrupt = acknowledged(None, self.running.stop(), &*self.hub.world.timers, grace).await;
        self.keep_stopping(interrupt, grace);
    }

    /// A program that refused the interrupt, or never answered it, is asked again at the grace.
    fn keep_stopping(&mut self, interrupt: Interrupt, grace: Instant) {
        if let Interrupt::Refused(_) = interrupt {
            self.grace = Some(self.hub.world.timers.sleep_until(grace));
        }
    }

    async fn read(&mut self, event: ProgramEvent) {
        match &event {
            ProgramEvent::TurnStarted => self.started().await,
            ProgramEvent::ItemOpened { .. } => {
                if let Turn::Running(live) = &mut self.turn {
                    live.output = true;
                    live.unanswered = None;
                }
            }
            ProgramEvent::Exited { .. } => self.gone = true,
            ProgramEvent::Compacting => {
                self.compacting = true;
                self.hub.send(&self.id, TurnEvent::Compacting);
            }
            ProgramEvent::SessionReset => {
                self.compacting = false;
                if let Some(keep) = self.compacting_for.take() {
                    self.tell(carry_on(&keep));
                }
            }
            ProgramEvent::CompactionFailed => {
                self.compacting = false;
                if let Some(keep) = self.compacting_for.take() {
                    self.tell(could_not("its program's compaction failed", &keep));
                }
            }
            ProgramEvent::Resumable(token) => self.hub.send(&self.id, TurnEvent::Resumable(token.clone())),
            ProgramEvent::ModelRefused(refusal) => self.hub.send(&self.id, TurnEvent::ModelRefused(refusal.clone())),
            _ => {}
        }
        let finished = {
            let mut transcript = lock(&self.transcript);
            self.assembler.read(&mut transcript.rows, &event, self.hub.world.clock.wall())
        };
        self.write(finished).await;
        if self.assembler.resting() {
            self.rest().await;
        } else if let Turn::Running(_) = self.turn {
            self.listen();
        }
        if let ProgramEvent::SessionReset | ProgramEvent::CompactionFailed = event {
            self.dispatch().await;
        }
    }

    /// The running turn's program spoke: its silence starts over, and a stall ends.
    fn listen(&mut self) {
        self.heard = self.hub.world.clock.now();
        if std::mem::take(&mut self.stalled) {
            self.hub.send(&self.id, TurnEvent::Working);
        }
        if self.silence.is_none() {
            self.watch_silence();
        }
    }

    fn watch_silence(&mut self) {
        self.silence = Some(self.hub.world.timers.sleep_until(self.heard + STALL_SILENCE));
    }

    /// The window ended: a turn silent all of it stalls, once until its program speaks again, and takes
    /// what waited behind it. Only a running turn watches its silence; resting ends the watch.
    async fn silent(&mut self) {
        let quiet = self.hub.world.clock.now().since(self.heard);
        if quiet < STALL_SILENCE {
            self.watch_silence();
        } else {
            self.silence = None;
            self.stalled = true;
            self.hub.send(&self.id, TurnEvent::Stalled { silent_for: quiet });
            if self.taking_words_while_silent() {
                let _ = self.steer_waiting().await;
            }
        }
    }

    /// A turn the stop came before, or one the program started while stopped, is interrupted at once.
    async fn started(&mut self) {
        let stops = self.stops;
        if let Turn::Idle = self.turn {
            self.turn = Turn::Running(Live { stops, started: false, output: false, aborted: false, unanswered: None });
            self.hub.send(&self.id, TurnEvent::Started);
        }
        let Turn::Running(live) = &mut self.turn else { return };
        if live.started {
            return;
        }
        live.started = true;
        let late = self.stopped || live.stops < stops;
        live.aborted = live.aborted || late;
        if late {
            self.interrupt().await;
        }
    }

    /// Puts the running turn to rest, whether it ended or its stop's grace ran out, then sends what waits.
    async fn rest(&mut self) {
        self.put_to_rest().await;
        if let Some(keep) = self.compacting_for.take() {
            self.tell(could_not("its program ended the compaction without saying it was done", &keep));
        }
        self.begin_switch();
        self.dispatch().await;
    }

    async fn put_to_rest(&mut self) {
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
            self.silence = None;
            self.stalled = false;
            self.hub.send(&self.id, TurnEvent::Ended);
        }
    }

    /// One switch at a time; it begins at once between turns, else when the running turn rests.
    fn ask_switch(&mut self, to: Route, answer: oneshot::Sender<Result<(), Refusal>>) {
        if self.switch.is_some() {
            let _ = answer.send(Err(Refusal { kind: RefusalKind::Invalid, why: "the program is already being switched".to_owned() }));
            return;
        }
        self.switch = Some(Switch { to, answer, landing: None });
        if let Turn::Idle = self.turn {
            self.begin_switch();
        }
    }

    fn begin_switch(&mut self) {
        let Some(switch) = self.switch.as_mut().filter(|switch| switch.landing.is_none()) else { return };
        let (launcher, id, to) = (self.hub.launcher.clone(), self.id.clone(), switch.to.clone());
        let now = self.hub.world.clock.now();
        let deadline = self.hub.world.timers.sleep_until(now + SWITCH_DEADLINE);
        let landing = async move {
            tokio::select! {
                launched = launcher.launch(&id, to) => launched.map_err(|(LaunchRefusal::Missing(why) | LaunchRefusal::Invalid(why))| why),
                () = deadline => Err(format!("no answer within {} seconds", SWITCH_DEADLINE.as_secs())),
            }
        };
        switch.landing = Some((now, landing.boxed()));
    }

    /// A settled switch rests a turn the prior program started meanwhile and replaces the program;
    /// one that did not leaves the session on its prior program, or stalled when that program is
    /// gone. The launch is dropped either way, so held words follow that state and never reach a
    /// late launch.
    async fn landed(&mut self, landed: Landing) {
        let Some(Switch { to, answer, landing }) = self.switch.take() else { return };
        match landed {
            Ok(running) => {
                self.put_to_rest().await;
                self.running = running;
                self.gone = false;
                self.compacting = false;
                self.assembler = Assembler::default();
                self.hub.send(&self.id, TurnEvent::Switched(to));
                let _ = answer.send(Ok(()));
            }
            Err(why) => {
                let why = format!("The switch to {} did not settle: {why}", to.program);
                let n = assembler::note(&mut lock(&self.transcript).rows, ConversationPartNoteNote::Error, &why, self.hub.world.clock.wall());
                self.write(vec![n]).await;
                if self.gone {
                    let now = self.hub.world.clock.now();
                    let began = landing.map_or(now, |(began, _)| began);
                    self.hub.send(&self.id, TurnEvent::Stalled { silent_for: now.since(began) });
                }
                let _ = answer.send(Err(Refusal { kind: RefusalKind::Unreachable, why }));
            }
        }
        self.dispatch().await;
    }

    /// Writes what the next conversation takes on, when it changed; one that cannot be written is
    /// tried again on the next change, and the words stay held here meanwhile.
    async fn keep(&mut self) {
        let draft = lock(&self.transcript).draft.clone();
        if self.stopped == self.kept.stopped
            && self.notice == self.kept.notice
            && draft == self.kept.draft
            && self.compact == self.kept.compact
            && self.queue.iter().eq(self.kept.words.iter())
        {
            return;
        }
        let Some(folder) = &self.folder else { return };
        let kept =
            Kept { stopped: self.stopped, words: self.queue.iter().cloned().collect(), notice: self.notice.clone(), draft, compact: self.compact.clone() };
        let path = folder.join(HELD);
        let files = &self.hub.world.files;
        let written = match kept == Kept::default() {
            true => files.remove(&path).await,
            false => match serde_json::to_vec(&kept) {
                Ok(bytes) => files.write_atomic(&path, bytes.into()).await,
                Err(error) => Err(error.into()),
            },
        };
        match written {
            Ok(()) => self.kept = kept,
            Err(error) => tracing::warn!(session = %self.id, %error, "the words this conversation holds were not kept"),
        }
    }

    async fn dispatch(&mut self) {
        if self.stopped || self.gone || self.compacting || self.switch.is_some() || matches!(self.turn, Turn::Running(_)) {
            return;
        }
        if let Some(keep) = self.compact.take() {
            match self.running.compact(keep.clone()).await {
                Ok(()) => {
                    self.compacting_for = Some(keep);
                    self.turn = Turn::Running(Live { stops: self.stops, started: false, output: false, aborted: false, unanswered: None });
                    self.hub.send(&self.id, TurnEvent::Started);
                    self.listen();
                    return;
                }
                Err(fault) => self.tell(could_not(&fault_words(&fault), &keep)),
            }
        }
        if let Some(next) = self.queue.pop_front() {
            self.prompt(next).await;
        }
    }

    /// Words from Tend that go before everything waiting.
    fn tell(&mut self, words: String) {
        self.queue.push_front(Delivery { words, from: Hand::Tend, when: When::Queue, files: Vec::new() });
    }

    /// The session asks to compact itself once its turn rests; a later ask replaces the note.
    fn ask_compact(&mut self, keep: String) -> Result<(), Refusal> {
        let refused = |why: &str| Err(Refusal { kind: RefusalKind::Invalid, why: why.to_owned() });
        if !self.running.compacts() {
            return refused("This conversation's program cannot compact it.");
        }
        if self.compacting || self.compacting_for.is_some() {
            return refused("Tend is compacting this conversation now; ask again once it tells you to carry on.");
        }
        self.compact = Some(keep);
        Ok(())
    }

    /// The words that start a turn as the program hears them: what changed first, once they reach it.
    fn heard(&self, words: &str) -> String {
        match &self.notice {
            Some(notice) => format!("{notice}\n\n{words}"),
            None => words.to_owned(),
        }
    }

    /// The notice reached the program: its own row, as Tend's, and never again.
    async fn told(&mut self) {
        if let Some(words) = self.notice.take() {
            self.said(&Delivery { words, from: Hand::Tend, when: When::Queue, files: Vec::new() }).await;
        }
    }

    /// The words and files as the program takes them: the images that fit going with the words, and
    /// a line naming the path of every other file. An image that cannot be read goes by its path alone.
    async fn with_files(&mut self, d: &Delivery, words: &str) -> (String, Vec<tend_programs::InlineImage>) {
        let spoken = self.spoken(words).await;
        if d.files.is_empty() {
            return (spoken, Vec::new());
        }
        let words = if spoken.is_empty() { "Please inspect the attached files.".to_owned() } else { spoken };
        let mut images = Vec::new();
        let mut lines = Vec::new();
        for file in &d.files {
            let line = format!(
                "[Attached file \"{}\" ({}, {} bytes) is saved at: {}]",
                plain_file_name(&file.name),
                plain_type(&file.mime_type),
                file.size_bytes,
                file.path.display()
            );
            if file.mime_type.starts_with("image/") && file.size_bytes <= MOST_INLINE_IMAGE_BYTES && images.len() < MOST_INLINE_IMAGES {
                match self.hub.world.files.read(&file.path).await {
                    Ok(bytes) if image_type(&bytes) == Some(file.mime_type.as_str()) => {
                        images.push(tend_programs::InlineImage { mime_type: file.mime_type.clone(), base64: STANDARD.encode(&bytes), path_line: line });
                        continue;
                    }
                    Ok(_) => {
                        tracing::warn!(session = %self.id, path = %file.path.display(), "an attached file is not the image it claims; it goes by its path")
                    }
                    Err(error) => tracing::warn!(session = %self.id, path = %file.path.display(), %error, "an attached image goes by its path alone"),
                }
            }
            lines.push(line);
        }
        match lines.is_empty() {
            true => (words, images),
            false => (format!("{words}\n\nAttached files:\n{}", lines.join("\n")), images),
        }
    }

    /// The words as the program takes them: past `INLINE`, kept whole in a file beside the
    /// transcript, with a preview naming it in their place (KI-9).
    async fn spoken(&mut self, words: &str) -> String {
        let Some(folder) = self.folder.as_ref().filter(|_| words.len() > INLINE) else { return words.to_owned() };
        let path = folder.join(format!("{}.txt", self.hub.world.ids.mint()));
        match self.hub.world.files.write_atomic(&path, words.as_bytes().to_vec().into()).await {
            Ok(()) => format!("The message is attached as {}. Read the whole file and answer it. It begins:\n\n{}", path.display(), preview(words)),
            Err(error) => {
                tracing::warn!(session = %self.id, path = %path.display(), %error, "long words were not attached; they go whole");
                words.to_owned()
            }
        }
    }

    /// The words as the conversation's row, with who said them when it was not the person; long
    /// words show their preview and how much it leaves out.
    async fn said(&mut self, d: &Delivery) {
        let at = self.hub.world.clock.wall();
        let shown = if d.words.len() > INLINE { preview(&d.words) } else { &d.words };
        let n = {
            let mut transcript = lock(&self.transcript);
            let n = transcript.rows.len();
            let mut row = assembler::row(n, (ConversationItemRole::User, ConversationPart::Text { text: shown.to_owned() }), at);
            row.said = said_by(&d.from, shown);
            let names = d.files.iter().map(|file| ConversationPart::Note { text: file.name.clone(), note: None, switched: None });
            row.item.parts.extend(names);
            row.preview = (shown.len() < d.words.len()).then(|| omitted(&d.words[shown.len()..]));
            if row.preview.is_some() && d.from == Hand::Person {
                transcript.whole.insert(n, d.words.clone());
            }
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

/// The start of long words, cut at a character.
fn preview(words: &str) -> &str {
    words.char_indices().nth(PREVIEW).map_or(words, |(at, _)| &words[..at])
}

fn omitted(rest: &str) -> ConversationPreview {
    let omitted = ConversationPreviewOmitted { bytes: rest.len().into(), lines: rest.lines().count().into() };
    ConversationPreview { omitted: Some(omitted), fingerprint: None, submitted_fingerprint: None }
}

fn said_by(from: &Hand, words: &str) -> Option<Said> {
    let from = match from {
        Hand::Person => return None,
        Hand::Session(s) => LetterSender::Session { name: s.to_string() },
        Hand::Tendy(_) | Hand::Tend | Hand::Machine(_) => LetterSender::Tend {},
    };
    Some(Said { letters: vec![Letter { from, mail: None, content: LetterContent::Words { body: words.to_owned() } }] })
}
