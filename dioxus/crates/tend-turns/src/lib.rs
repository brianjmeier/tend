//! Conversations: each one owned by one task that holds its program's `Running`, its turn state
//! machine and its transcript. The task is the only place a turn starts, so a stop is checked at
//! every dispatch rather than latched on each path (KI-1). One assembler makes the transcript of
//! every program's semantic events; each finished row is written once, as its own file under the
//! session's folder, and kept in memory, so a page never touches the disk. A program switch lands
//! between turns and settles within its deadline, or the session stays where it was.

mod assembler;
mod conversation;

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::channel::{mpsc, oneshot};
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use tend_programs::{BoxFuture, Hand, LaunchRefusal, Refusal, RefusalKind, Route, Running, SessionId, TurnEvent, TurnEvents, World};
use tend_wire::r#gen::types::{ConversationItemRole, ConversationPart, ConversationTranscriptRow, LetterContent, LetterSender};
use tend_world::At;
use tokio::sync::mpsc::{UnboundedSender, WeakUnboundedSender, unbounded_channel};

pub use assembler::assemble;

/// One row of a transcript, as the wire carries it.
pub type Row = ConversationTranscriptRow;

/// How long a refused interrupt is given before it is sent again and its turn is put to rest.
pub const STOP_GRACE: Duration = Duration::from_secs(5);

/// How long a program switch has to settle before the session stays where it was.
pub const SWITCH_DEADLINE: Duration = Duration::from_secs(60);

/// How long a running turn's program may say nothing before the conversation reads as stalled.
pub const STALL_SILENCE: Duration = Duration::from_secs(15 * 60);

/// How many rows a page holds.
pub const PAGE: usize = 50;

/// Words past this many bytes travel as an attachment with a preview, never refused for length (KI-9).
pub const INLINE: usize = 16 * 1024;

/// How many characters of long words their preview shows.
pub const PREVIEW: usize = 600;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What Tend tells a conversation whose work was cut short to carry on.
pub const CONTINUE: &str = "Continue the interrupted work.";

/// Words for a conversation, and who says them.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Delivery {
    pub words: String,
    pub from: Hand,
    pub when: When,
    /// Files these words carry, already in the conversation's folder.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<AttachedFile>,
}

/// A file the person attached, as its words carry it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct AttachedFile {
    pub name: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub path: std::path::PathBuf,
}

/// Where words go when a turn is running.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum When {
    /// After the running turn, as the next one.
    Queue,
    /// Into the running turn, once, when its program takes words mid-turn; else queued.
    Steer,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Delivered {
    Started,
    Queued,
    Steered,
    Held(Wait),
    Refused(Refusal),
}

/// What held words wait for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wait {
    /// The conversation was stopped; the person's own words or Continue start the next turn.
    Stopped,
    /// Its program is being switched; the words follow wherever the switch leaves the session.
    Switching,
    /// Its program is compacting its context; the words go once the context starts over (KI-2).
    Compacting,
    /// The daemon stopped the session and has not revived it yet; mail holds the words until it is
    /// back, then delivers them after its revive's own (KI-8).
    Reviving,
}

/// Launches a session's program on a new route, as a switch asks.
pub trait Launcher: Send + Sync {
    fn launch(&self, s: &SessionId, to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>>;
}

/// What a stop answers at once: whether a turn was running, and the person's queued words it took
/// back.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stopped {
    pub stopping: bool,
    pub withdrawn: Vec<String>,
}

/// Which rows a page reads, by a row's cursor.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cursor {
    Recent,
    Before(usize),
    After(usize),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TranscriptPage {
    pub rows: Vec<Row>,
    /// Rows older than this page remain.
    pub older: bool,
    /// Rows newer than this page remain.
    pub newer: bool,
    /// Words given back to the composer, as a stop took them back.
    pub draft: Option<String>,
}

/// One line the person said, whole, with the agent message it answered when one came between it
/// and the line before.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PersonLine {
    pub line: String,
    pub answered: Option<String>,
    pub at: At,
}

/// What every handle on a conversation reads without asking its task.
#[derive(Default)]
struct Transcript {
    rows: Vec<Row>,
    draft: Option<String>,
    /// The person's words whole, by row, where the row shows only their preview.
    /// shortcut: kept in memory, so a long line of a conversation read back from disk reads as its
    /// preview, until a row keeps where its whole words are attached.
    whole: BTreeMap<usize, String>,
}

/// A row's text parts, joined.
fn text(row: &Row) -> String {
    let texts = row.item.parts.iter().filter_map(|part| match part {
        ConversationPart::Text { text } => Some(text.as_str()),
        _ => None,
    });
    texts.collect::<Vec<_>>().join("\n")
}

type Listener = mpsc::UnboundedSender<(SessionId, TurnEvent)>;

enum Command {
    Deliver(Delivery, oneshot::Sender<Delivered>),
    Notice(String, oneshot::Sender<()>),
    Stop(Hand, oneshot::Sender<Stopped>),
    Rest(Hand, oneshot::Sender<Vec<Delivery>>),
    LetGo(oneshot::Sender<bool>),
    Resume(oneshot::Sender<()>),
    Switch(Route, oneshot::Sender<Result<(), Refusal>>),
    Compact(String, oneshot::Sender<Result<(), Refusal>>),
    Note(String, serde_json::Value, oneshot::Sender<()>),
}

/// Every conversation this daemon runs, and the turn events of all of them.
#[derive(Clone)]
pub struct Conversations {
    world: World,
    root: PathBuf,
    launcher: Arc<dyn Launcher>,
    listeners: Arc<Mutex<Vec<Listener>>>,
    /// Each running conversation's task, held weakly so the task ends with its last `Turns`.
    tasks: Arc<Mutex<HashMap<SessionId, WeakUnboundedSender<Command>>>>,
}

impl Conversations {
    /// Each session's rows live in their own folder under `root`; `launcher` carries out switches.
    pub fn new(world: World, root: impl Into<PathBuf>, launcher: Arc<dyn Launcher>) -> Conversations {
        Conversations { world, root: root.into(), launcher, listeners: Arc::default(), tasks: Arc::default() }
    }

    /// Starts the conversation's task once it has read the rows its session already has.
    pub async fn start(&self, id: SessionId, running: Box<dyn Running>) -> Turns {
        let transcript = Arc::new(Mutex::new(Transcript::default()));
        let (commands, inbox) = unbounded_channel();
        self.register(&id, &commands);
        let folder = self.folder(&id);
        let task = conversation::Conversation::load(id, running, self.clone(), folder, transcript.clone()).await;
        tokio::spawn(task.run(inbox));
        Turns { commands, transcript }
    }

    /// The rows the session's folder holds, read with no program running for it.
    pub async fn rows(&self, s: &SessionId) -> Pages {
        let transcript = Arc::new(Mutex::new(Transcript::default()));
        conversation::read_rows(s, &self.folder(s), self, &transcript).await;
        Pages(transcript)
    }

    /// Where the session's conversation lives: its rows, its attachments and what mail keeps of it.
    pub fn folder(&self, s: &SessionId) -> PathBuf {
        self.root.join(s.as_str())
    }

    /// `Turns::deliver` on the session's conversation here, found by its id; `Err` when it has none on
    /// this machine.
    pub fn deliver(&self, s: &SessionId, d: Delivery) -> impl Future<Output = Result<Delivered, Refusal>> + Send + 'static {
        self.ask(s, |answer| Command::Deliver(d, answer))
    }

    /// Tells the session what changed about it, whatever it is doing and whether or not a conversation
    /// runs for it: no turn starts for it and nothing steers it in. It goes first in the next turn
    /// something else starts, and a later notice replaces it. With no conversation it waits in the
    /// session's folder, so nothing may start one for it meanwhile.
    ///
    /// # Errors
    /// `Unreachable` when its folder cannot keep them.
    pub async fn notify(&self, s: &SessionId, words: String) -> Result<(), Refusal> {
        let told = words.clone();
        if self.ask(s, |answer| Command::Notice(told, answer)).await.is_ok() {
            return Ok(());
        }
        match conversation::keep_notice(&self.folder(s), &self.world.files, words).await {
            Ok(()) => Ok(()),
            Err(error) => Err(Refusal { kind: RefusalKind::Unreachable, why: format!("{s}'s folder did not keep what changed: {error}") }),
        }
    }

    /// Wakes the session with Tend's `words` as a turn of their own: a resting one starts it now, a
    /// running one queues it behind what it holds, and with no conversation here it waits in the
    /// session's folder for the next one. No wake replaces another.
    ///
    /// # Errors
    /// What its conversation refused; `Unreachable` when its folder cannot keep them.
    pub async fn wake(&self, s: &SessionId, words: String) -> Result<(), Refusal> {
        let d = Delivery { words, from: Hand::Tend, when: When::Queue, files: Vec::new() };
        match self.deliver(s, d.clone()).await {
            Ok(_) => Ok(()),
            Err(refusal) if refusal.kind == RefusalKind::Gone => conversation::keep_words(&self.folder(s), &self.world.files, d)
                .await
                .map_err(|error| Refusal { kind: RefusalKind::Unreachable, why: format!("{s}'s folder did not keep its wake: {error}") }),
            Err(refusal) => Err(refusal),
        }
    }

    /// The session compacts itself once its running turn rests, keeping `keep`, and is then told to
    /// carry on from that note, or why it could not compact. A later ask before it runs replaces
    /// the note.
    ///
    /// # Errors
    /// `Gone` with no conversation here; `Invalid` when its program cannot compact or a compaction it
    /// asked for runs now.
    pub fn compact(&self, s: &SessionId, keep: String) -> impl Future<Output = Result<(), Refusal>> + Send + 'static {
        self.ask(s, |answer| Command::Compact(keep, answer)).map(Result::flatten)
    }

    /// Where a switch finds the session's task; tasks whose conversations ended are forgotten.
    fn register(&self, id: &SessionId, commands: &UnboundedSender<Command>) {
        let mut tasks = lock(&self.tasks);
        tasks.retain(|_, task| task.strong_count() > 0);
        tasks.insert(id.clone(), commands.downgrade());
    }

    fn send(&self, s: &SessionId, event: TurnEvent) {
        lock(&self.listeners).retain(|listener| listener.unbounded_send((s.clone(), event.clone())).is_ok());
    }

    /// What the session's task answers `command`, or `Gone` when the session has no conversation here.
    fn ask<T: Send + 'static>(
        &self,
        s: &SessionId,
        command: impl FnOnce(oneshot::Sender<T>) -> Command,
    ) -> impl Future<Output = Result<T, Refusal>> + Send + 'static {
        let gone = Refusal { kind: RefusalKind::Gone, why: format!("{s} has no conversation here") };
        let (answer, answered) = oneshot::channel();
        let task = lock(&self.tasks).get(s).and_then(WeakUnboundedSender::upgrade);
        let sent = task.is_some_and(|task| task.send(command(answer)).is_ok());
        async move { if sent { answered.await.map_err(|_| gone) } else { Err(gone) } }
    }
}

impl TurnEvents for Conversations {
    fn subscribe(&self) -> BoxStream<'static, (SessionId, TurnEvent)> {
        let (listener, events) = mpsc::unbounded();
        lock(&self.listeners).push(listener);
        events.boxed()
    }

    /// Lands once the running turn rests, and answers once the switch settled or its deadline passed.
    fn switch(&self, s: &SessionId, to: Route) -> BoxFuture<'_, Result<(), Refusal>> {
        self.ask(s, |answer| Command::Switch(to, answer)).map(Result::flatten).boxed()
    }

    fn ask_again(&self, s: &SessionId) -> BoxFuture<'_, Result<(), Refusal>> {
        self.deliver(s, Delivery { words: CONTINUE.to_owned(), from: Hand::Tend, when: When::Queue, files: Vec::new() })
            .map(|delivered| delivered.map(drop))
            .boxed()
    }

    fn notify(&self, s: &SessionId, words: String) -> BoxFuture<'_, Result<(), Refusal>> {
        let s = s.clone();
        async move { Conversations::notify(self, &s, words).await }.boxed()
    }

    fn wake(&self, s: &SessionId, words: String) -> BoxFuture<'_, Result<(), Refusal>> {
        let s = s.clone();
        async move { Conversations::wake(self, &s, words).await }.boxed()
    }

    /// A system note row carrying `detail`, written at once whatever the turn is doing.
    fn note(&self, s: &SessionId, text: String, detail: serde_json::Value) -> BoxFuture<'_, Result<(), Refusal>> {
        self.ask(s, |answer| Command::Note(text, detail, answer)).boxed()
    }

    /// A stop by `by`, as `Turns::stop` makes it; answers once the interrupt is sent.
    fn stop(&self, s: &SessionId, by: Hand) -> BoxFuture<'_, Result<(), Refusal>> {
        self.ask(s, |answer| Command::Stop(by, answer)).map(|stopped| stopped.map(drop)).boxed()
    }
}

/// A conversation's pages, as `Turns::pages` hands them out.
#[derive(Clone)]
pub struct Pages(Arc<Mutex<Transcript>>);

impl Pages {
    pub fn page(&self, at: Cursor) -> TranscriptPage {
        let transcript = lock(&self.0);
        let total = transcript.rows.len();
        let (from, to) = match at {
            Cursor::Recent => (total.saturating_sub(PAGE), total),
            Cursor::Before(row) => (row.min(total).saturating_sub(PAGE), row.min(total)),
            Cursor::After(row) => (row.saturating_add(1).min(total), row.saturating_add(1).saturating_add(PAGE).min(total)),
        };
        TranscriptPage { rows: transcript.rows[from..to].to_vec(), older: from > 0, newer: to < total, draft: transcript.draft.clone() }
    }

    /// What the conversation said last, as one line of plain words: the last line of its agent's
    /// last answer, else of the person's last words.
    pub fn last_line(&self) -> Option<String> {
        let transcript = lock(&self.0);
        let answered = transcript.rows.iter().rev().find(|row| row.item.role == ConversationItemRole::Agent && !text(row).trim().is_empty()).map(text);
        let words = answered.or_else(|| transcript.rows.iter().rev().find_map(person_words))?;
        words.lines().rev().map(plain).find(|line| !line.is_empty())
    }
}

/// The person's own words on `row`, mail and notes aside.
fn person_words(row: &Row) -> Option<String> {
    if row.item.role != ConversationItemRole::User {
        return None;
    }
    let Some(said) = &row.said else { return Some(text(row)) };
    said.letters.iter().rev().find_map(|letter| match (&letter.from, &letter.mail, &letter.content) {
        (LetterSender::User {}, None, LetterContent::Words { body }) => Some(body.clone()),
        _ => None,
    })
}

/// One markdown line as plain words: no heading, list, quote or emphasis marks, a link as its text.
fn plain(line: &str) -> String {
    let line = line.trim().trim_start_matches(['#', '-', '*', '+', '>', ' ']);
    let mut plain = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(open) = rest.find('[') {
        let linked = rest[open..].find("](").zip(rest[open..].find(')')).filter(|(mid, close)| mid < close);
        let Some((mid, close)) = linked else { break };
        plain.push_str(&rest[..open]);
        plain.push_str(&rest[open + 1..open + mid]);
        rest = &rest[open + close + 1..];
    }
    plain.push_str(rest);
    plain.replace(['*', '`'], "").trim().to_owned()
}

/// A handle on one conversation; every clone reaches the same task.
#[derive(Clone)]
pub struct Turns {
    commands: UnboundedSender<Command>,
    transcript: Arc<Mutex<Transcript>>,
}

impl Turns {
    pub async fn deliver(&self, d: Delivery) -> Delivered {
        let gone = Delivered::Refused(Refusal { kind: RefusalKind::Gone, why: "the conversation has ended".to_owned() });
        self.ask(|answer| Command::Deliver(d, answer), gone).await
    }

    pub async fn stop(&self, by: Hand) -> Stopped {
        self.ask(|answer| Command::Stop(by, answer), Stopped { stopping: false, withdrawn: Vec::new() }).await
    }

    /// Puts the conversation to rest: its turn stops as `by` stops it and its task ends. Every word
    /// still held stays in its folder for the conversation that wakes it, and comes back here too,
    /// oldest first. Words sent after it are refused `Gone`, never lost.
    pub async fn rest(&self, by: Hand) -> Vec<Delivery> {
        self.ask(|answer| Command::Rest(by, answer), Vec::new()).await
    }

    /// Lets a conversation with no turn running go, with no stop, row or event, keeping its Stop, its
    /// words and its notice for the next one; answers whether it did. Words sent after it are refused
    /// `Gone`, never lost. One running a turn or landing a switch stays as it is.
    pub async fn let_go(&self) -> bool {
        self.ask(Command::LetGo, false).await
    }

    /// Continue: a stopped conversation takes its held words again.
    pub async fn resume(&self, _by: Hand) {
        self.ask(Command::Resume, ()).await;
    }

    /// The task's answer, or `ended` once the task is gone.
    async fn ask<T>(&self, command: impl FnOnce(oneshot::Sender<T>) -> Command, ended: T) -> T {
        let (answer, answered) = oneshot::channel();
        match self.commands.send(command(answer)) {
            Ok(()) => answered.await.unwrap_or(ended),
            Err(_) => ended,
        }
    }

    pub fn page(&self, at: Cursor) -> TranscriptPage {
        self.pages().page(at)
    }

    /// Its pages, read without holding its task: they still read once the conversation has ended.
    pub fn pages(&self) -> Pages {
        Pages(self.transcript.clone())
    }

    /// Each line the person said, oldest first, for C5's `Words`: mail, agent text and notes are
    /// never a line.
    pub fn person_lines(&self) -> Vec<PersonLine> {
        let transcript = lock(&self.transcript);
        let mut lines = Vec::new();
        let mut answered: Option<&Row> = None;
        for (n, row) in transcript.rows.iter().enumerate() {
            match row.item.role {
                ConversationItemRole::Agent if row.item.parts.iter().any(|part| matches!(part, ConversationPart::Text { .. })) => answered = Some(row),
                ConversationItemRole::User if row.said.is_none() => {
                    if let Some(at) = row.item.at.as_deref().and_then(|at| at.parse().ok()) {
                        let line = transcript.whole.get(&n).cloned().unwrap_or_else(|| text(row));
                        lines.push(PersonLine { line, answered: answered.take().map(text), at });
                    }
                }
                _ => {}
            }
        }
        lines
    }
}
