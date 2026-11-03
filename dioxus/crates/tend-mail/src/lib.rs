//! Mail between sessions, on this machine or another one (home mail). The address is a session's id
//! or callsign, resolved through the roster at the edge; mail for a session another machine hosts
//! goes over that machine's link, keyed so the far end delivers it once; mail for a session here goes
//! into its conversation through D5, the one queue that holds words a session cannot take yet. What
//! one delivery finds is one `Readiness`, matched once: no retry loop (KI-2). A hold that sticks past
//! `STUCK` tells each sender waiting on it, once. Mail for a session the daemon stopped waits here
//! until the roster has it back, then goes after its revive.
//!
//! Links run one way, from home to the machines it reaches, so mail a far machine's session sends to
//! a session it does not host waits in that machine's outbox until home collects it. The outbox and
//! who collects it are kept over the state writer, so a daemon that restarts or hands over still has
//! them. Home delivers a collected letter only from a sender the forwarding machine hosts, signed
//! from its own record of that sender, and tells the sender when it cannot. A hand-off to a garden
//! that lives on another machine travels the same way, as a letter to its role.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError, Weak};
use std::time::Duration;

use futures::stream::{BoxStream, FuturesUnordered};
use futures::{FutureExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_link::{Link, Links, Request};
use tend_programs::{BoxFuture, Hand, SessionId, TurnEvent, TurnEvents};
use tend_sdk::wire::{Answer, Condition, Done, GardenId, MachineReason, Refusal, RefusalKind, RoleName, Waits, closest};
use tend_sdk::{Brief, Caller, Roster, RosterEntry, SessionLookup, SessionRef, Verb, Verbs, Work, WorkState};
use tend_state::{Key, Writer};
use tend_turns::{Conversations, Delivered, Delivery, When};
use tend_world::{MachineId, World};
use tokio::sync::{mpsc, watch};

pub use tend_turns::Wait as WaitReason;

/// How long a session may hold mail before its senders hear why.
pub const STUCK: Duration = Duration::from_secs(10 * 60);

/// The procedure a far daemon runs for home mail, which R2 hands to that daemon's `Mail::deliver`.
pub const DELIVER: &str = "mail.deliver";

/// The procedure home's courier calls on each machine it reaches, which R2 hands to that daemon's
/// `Mail::collect`: the letters waiting there for home, once those named done are dropped.
pub const COLLECT: &str = "mail.collect";

/// How often home's courier collects from each machine it reaches.
pub const COLLECT_EVERY: Duration = Duration::from_secs(5);

/// What a sender mails. Its length is never refused: long words travel as an attachment (KI-9).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Message {
    pub body: String,
}

impl Message {
    pub fn new(body: impl Into<String>) -> Message {
        Message { body: body.into() }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GoneReason {
    /// The sessions' owner says the session has ended.
    Ended,
    /// Its program ended, so its conversation takes no more words.
    ProgramEnded,
}

/// What a delivery found.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Readiness {
    Ready,
    Wait(WaitReason),
    Gone(GoneReason),
}

/// What the watcher hears of a mail. `Owed` goes before the mail reaches D5, so the watcher has it
/// before any turn event the mail causes. `Parked` is mail for a session the daemon stopped, delivered
/// once the roster has it back.
enum Note {
    Owed { sender: SessionId, to: SessionId },
    Held { to: SessionId, wait: WaitReason },
    Parked { to: SessionId, delivery: Delivery },
}

/// Home mail as it crosses a link.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Forwarded {
    to: SessionId,
    words: String,
    key: String,
}

/// Who a letter is for: a session, or the holder of a role in a garden on another machine.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
enum Addressed {
    Session(SessionId),
    Role { garden: GardenId, role: RoleName, title: String },
}

/// Mail a session here sent to a session this machine does not host, waiting for home to collect it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Letter {
    to: Addressed,
    from: SessionId,
    body: String,
    key: String,
}

/// The part of the state document that keeps the letters waiting here.
const OUTBOX: &str = "mail/outbox";

/// The letters waiting here for home, and the machine that last collected here: home, once it has.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Outbox {
    home: Option<String>,
    letters: Vec<Letter>,
}

/// What home's courier asks for: the letters it delivered since it last collected.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Collect {
    done: Vec<String>,
}

pub struct Mail {
    sessions: Arc<dyn SessionLookup>,
    conversations: Conversations,
    links: Links,
    w: World,
    /// The keys of home mail under way here. A delivered key leaves its answer as a receipt in the
    /// receiver's conversation, which the next daemon reads too.
    arriving: Mutex<BTreeSet<String>>,
    notes: mpsc::UnboundedSender<Note>,
    /// The state document's one writer, which keeps the outbox.
    writer: Arc<Writer>,
    /// The verbs a hand-off another machine handed up runs through, once R2 has composed them.
    verbs: OnceLock<Weak<dyn Verbs>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

fn waiting(wait: WaitReason) -> &'static str {
    match wait {
        WaitReason::Stopped => "to be continued by the person, who stopped it",
        WaitReason::Switching => "to finish switching its program",
        WaitReason::Compacting => "to finish compacting its context",
        WaitReason::Reviving => "to be revived after this machine's daemon stopped it",
    }
}

fn gone(to: &SessionId, reason: GoneReason) -> Refusal {
    let why = match reason {
        GoneReason::Ended => format!("{to} has ended; mail to it is not delivered"),
        GoneReason::ProgramEnded => format!("{to}'s program has ended; mail to it is not delivered"),
    };
    Refusal { kind: RefusalKind::Gone, why }
}

fn answer(to: &SessionId, readiness: Readiness) -> Answer {
    match readiness {
        Readiness::Ready => Answer::Done(Done::new("mailed", to.as_str())),
        Readiness::Wait(wait) => Answer::Queued(Condition { waits_for: format!("{to} {}", waiting(wait)), on: Waits::Session }),
        Readiness::Gone(reason) => Answer::Refused(gone(to, reason)),
    }
}

/// Sends home mail once, and once more under the same key when it may have run, so the far end
/// answers what that run answered.
async fn forward(link: &Link, from: &Hand, to: &SessionId, words: String, key: String) -> Answer {
    ask(link, from, Request { procedure: DELIVER.to_owned(), input: json!({ "to": to, "words": words, "key": key }) }).await
}

/// The far machine's answer to `r`, asked once more when the first may have run unanswered.
async fn ask(link: &Link, from: &Hand, r: Request) -> Answer {
    let mut sent = link.request(from, r.clone()).await;
    if matches!(&sent, Err(fault) if fault.reason == MachineReason::Deadline) {
        sent = link.request(from, r).await;
    }
    match sent {
        Ok(value) => serde_json::from_value(value)
            .unwrap_or_else(|error| refused(RefusalKind::Invalid, format!("the far machine answered something that is not an answer: {error}"))),
        Err(fault) => refused(RefusalKind::Machine(fault.clone()), fault.to_string()),
    }
}

fn machine_of(hand: &Hand) -> Option<MachineId> {
    let Hand::Machine(m) = hand else { return None };
    MachineId::parse(m).ok()
}

/// The letters a collection answered, or why it answered none.
fn letters_of(answer: Answer) -> Result<Vec<Letter>, String> {
    let Answer::Done(done) = answer else { return Err(format!("the machine answered {answer:?}")) };
    let letters = done.fields().get("letters").cloned().unwrap_or_default();
    serde_json::from_value(letters).map_err(|error| format!("the machine's letters do not read: {error}"))
}

impl Mail {
    /// `conversations` is this machine's, which mail for its sessions goes into; `links` reach the
    /// machines whose sessions it forwards to; `writer` keeps what waits for home.
    pub fn new(sessions: Arc<dyn SessionLookup>, conversations: Conversations, links: Links, writer: Arc<Writer>, w: World) -> Mail {
        let (notes, heard) = mpsc::unbounded_channel();
        let watcher = Watcher { conversations: conversations.clone(), w: w.clone(), owed: BTreeMap::new(), parked: BTreeMap::new(), holds: 0 };
        tokio::spawn(watcher.run(heard, conversations.subscribe(), sessions.watch()));
        Mail { sessions, conversations, links, w, arriving: Mutex::default(), notes, writer, verbs: OnceLock::new() }
    }

    /// The verbs a hand-off another machine handed up runs through.
    pub fn hands_off_through(&self, verbs: &Arc<dyn Verbs>) {
        let _ = self.verbs.set(Arc::downgrade(verbs));
    }

    /// Keeps `work`, which `sender` here handed to `role` in a garden no machine this one knows keeps,
    /// for home to collect. None when home has never collected here: then nothing can carry it.
    pub async fn hand_up_work(&self, sender: &SessionId, garden: GardenId, role: RoleName, work: Work) -> Option<Answer> {
        let key = self.w.ids.mint().to_string();
        let waits_for = format!("{role} in {garden}");
        let to = Addressed::Role { garden, role, title: work.title };
        let handed = self
            .in_outbox(|outbox| {
                let home = outbox.home.clone()?;
                outbox.letters.push(Letter { to, from: sender.clone(), body: work.brief.text, key });
                Some(home)
            })
            .await;
        match handed {
            Ok(Some(home)) => Some(Answer::Queued(Condition { waits_for: format!("{home} to collect it for {waits_for}"), on: Waits::Delivery })),
            Ok(None) => None,
            Err(refusal) => Some(Answer::Refused(refusal)),
        }
    }

    /// The session `to` names, by id or callsign: `Gone` once it has ended, otherwise `Unknown`
    /// with the live ids closest to it.
    ///
    /// # Errors
    /// The refusal mail to `to` would get.
    pub fn address(&self, to: &SessionId) -> Result<SessionId, Refusal> {
        self.sessions.find(&SessionRef::from(to)).map(|entry| entry.id).ok_or_else(|| self.missing(to))
    }

    /// Mails `to`, by id or callsign, wherever it is hosted.
    pub async fn send(&self, from: Hand, to: SessionId, m: Message) -> Answer {
        let Some(entry) = self.sessions.find(&SessionRef::from(&to)) else { return self.hand_up(&from, &to, m.body).await };
        let words = format!("Mail from {}:\n\n{}", self.name_of(&from), m.body);
        let link = self.links.borrow().get(&entry.host).cloned();
        match link {
            Some(link) => forward(&link, &from, &entry.id, words, self.w.ids.mint().to_string()).await,
            None => self.local(from, entry, words).await,
        }
    }

    /// Home mail another machine forwarded, as `by`: each key is delivered once.
    pub async fn deliver(&self, by: Hand, input: Value) -> Answer {
        let Forwarded { to, words, key } = match serde_json::from_value(input) {
            Ok(forwarded) => forwarded,
            Err(error) => return refused(RefusalKind::Invalid, format!("that is not mail: {error}")),
        };
        let Some(entry) = self.sessions.find(&SessionRef::from(&to)) else { return Answer::Refused(self.missing(&to)) };
        if self.links.borrow().contains_key(&entry.host) {
            return refused(RefusalKind::Unreachable, format!("{} is not hosted on this machine", entry.id));
        }
        self.once(by, entry, words, key).await
    }

    /// Mail for a session here under `key`, delivered once whoever sends it again.
    async fn once(&self, by: Hand, entry: RosterEntry, words: String, key: String) -> Answer {
        if !lock(&self.arriving).insert(key.clone()) {
            return Answer::Queued(Condition { waits_for: "the same mail, sent before, to be delivered".to_owned(), on: Waits::Delivery });
        }
        let hex: String = key.bytes().map(|b| format!("{b:02x}")).collect();
        let receipt = self.conversations.folder(&entry.id).join(format!("{hex}.mail"));
        let kept = self.w.files.read(&receipt).await.ok().and_then(|bytes| serde_json::from_slice(&bytes).ok());
        let answer = match kept {
            Some(answer) => answer,
            None => {
                let answer = self.local(by, entry, words).await;
                if let Err(error) = self.w.files.write_atomic(&receipt, serde_json::to_vec(&answer).unwrap_or_default().into()).await {
                    tracing::warn!(path = %receipt.display(), %error, "a home-mail receipt was not written");
                }
                answer
            }
        };
        lock(&self.arriving).remove(&key);
        answer
    }

    /// Changes the outbox and keeps it in one commit, answering what `change` answers.
    async fn in_outbox<T>(&self, change: impl FnOnce(&mut Outbox) -> T) -> Result<T, Refusal> {
        let unkept = |why: String| Refusal { kind: RefusalKind::Unreachable, why: format!("this machine could not keep its outbox: {why}") };
        let key = Key::parse(OUTBOX).map_err(|error| unkept(error.to_string()))?;
        self.writer
            .try_commit(|doc| {
                let mut outbox = doc.get::<Outbox>(&key).ok().flatten().map(|kept| (*kept).clone()).unwrap_or_default();
                let answer = change(&mut outbox);
                doc.put(key, outbox).map(|()| answer).map_err(|error| unkept(error.to_string()))
            })
            .await
            .map_err(|fault| unkept(fault.to_string()))?
    }

    /// Mail for a session no machine this one knows hosts: kept in the outbox for home, when a
    /// session here sends it and home has collected here; otherwise refused as no such session.
    async fn hand_up(&self, from: &Hand, to: &SessionId, body: String) -> Answer {
        let Hand::Session(sender) = from else { return Answer::Refused(self.missing(to)) };
        if self.sessions.ended(&SessionRef::from(to)) || self.sessions.ambiguous(&SessionRef::from(to)).is_some() {
            return Answer::Refused(self.missing(to));
        }
        let key = self.w.ids.mint().to_string();
        let handed = self
            .in_outbox(|outbox| {
                let home = outbox.home.clone()?;
                outbox.letters.push(Letter { to: Addressed::Session(to.clone()), from: sender.clone(), body, key });
                Some(home)
            })
            .await;
        match handed {
            Ok(Some(home)) => Answer::Queued(Condition { waits_for: format!("{home} to collect it for {to}"), on: Waits::Delivery }),
            Ok(None) => Answer::Refused(self.missing(to)),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// The letters waiting here for home, as `by`, the machine that collects them, once those its
    /// last collection delivered are dropped.
    pub async fn collect(&self, by: Hand, input: Value) -> Answer {
        let Some(home) = machine_of(&by) else { return refused(RefusalKind::Denied, "only a machine collects mail".to_owned()) };
        let Collect { done } = match serde_json::from_value(input) {
            Ok(collect) => collect,
            Err(error) => return refused(RefusalKind::Invalid, format!("that is not a collection: {error}")),
        };
        let waiting = self
            .in_outbox(|outbox| {
                outbox.home = Some(home.to_string());
                outbox.letters.retain(|letter| !done.contains(&letter.key));
                outbox.letters.clone()
            })
            .await;
        match waiting {
            Ok(letters) => Answer::Done(Done::new("letters", serde_json::to_value(letters).unwrap_or_default())),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// Home's courier: collects from each machine it reaches every `COLLECT_EVERY` and delivers what
    /// it collects. R2 runs it for as long as the daemon runs.
    pub async fn courier(&self) {
        let mut done: BTreeMap<MachineId, Vec<String>> = BTreeMap::new();
        loop {
            self.w.timers.sleep_until(self.w.clock.now() + COLLECT_EVERY).await;
            let links = self.links.borrow().clone();
            for (machine, link) in links {
                let input = json!({ "done": done.get(&machine).cloned().unwrap_or_default() });
                match letters_of(ask(&link, &Hand::Tend, Request { procedure: COLLECT.to_owned(), input }).await) {
                    Ok(letters) => {
                        let keys = letters.iter().map(|letter| letter.key.clone()).collect();
                        for letter in letters {
                            self.handed_up(&machine, letter).await;
                        }
                        done.insert(machine, keys);
                    }
                    Err(why) => tracing::warn!(%machine, %why, "home could not collect a machine's mail"),
                }
            }
        }
    }

    /// A letter `machine` handed up, delivered only from a session that machine hosts, signed from
    /// this machine's record of it; its sender hears when it is refused.
    async fn handed_up(&self, machine: &MachineId, Letter { to, from, body, key }: Letter) {
        let Some(sender) = self.sessions.get(&from).filter(|entry| entry.host == *machine) else {
            tracing::warn!(%machine, sender = %from, "a machine handed up mail from a session it does not host");
            return;
        };
        let by = Hand::Machine(machine.to_string());
        let (answer, to) = match to {
            Addressed::Session(to) => {
                let words = format!("Mail from {} ({from}):\n\n{body}", sender.callsign);
                let answer = match self.sessions.find(&SessionRef::from(&to)) {
                    None => Answer::Refused(self.missing(&to)),
                    Some(entry) => {
                        let link = self.links.borrow().get(&entry.host).cloned();
                        match link {
                            Some(link) => forward(&link, &by, &entry.id, words, key).await,
                            None => self.once(by, entry, words, key).await,
                        }
                    }
                };
                (answer, to.to_string())
            }
            // shortcut: a hand-off keeps no receipt: a home that restarts between handing it on and its next collection hands it on again, and the holder hears it twice.
            Addressed::Role { garden, role, title } => {
                let named = format!("{role} in {garden}");
                let caller = Caller { who: by, scarf: sender.scarf.clone(), garden: sender.garden.clone() };
                let work = Work { title, brief: Brief::new(body), report: None };
                let answer = match self.verbs.get().and_then(Weak::upgrade) {
                    Some(verbs) => verbs.act(&caller, Verb::HandOff { garden, to: role, work }).await,
                    None => refused(RefusalKind::Unreachable, "this machine cannot hand work on yet".to_owned()),
                };
                (answer, named)
            }
        };
        if let Answer::Refused(refusal) = answer {
            let told = Message::new(format!("Your mail to {to} was not delivered: {}.", refusal.why));
            if let Answer::Refused(refusal) = self.send(Hand::Tend, from.clone(), told).await {
                tracing::warn!(sender = %from, %to, why = %refusal.why, "a sender could not hear that its mail was not delivered");
            }
        }
    }

    fn name_of(&self, from: &Hand) -> String {
        match from {
            Hand::Session(s) => self.sessions.get(s).map_or_else(|| s.to_string(), |entry| format!("{} ({s})", entry.callsign)),
            Hand::Tendy(t) => t.to_string(),
            Hand::Tend => "Tend".to_owned(),
            Hand::Machine(m) => format!("the machine {m}"),
            Hand::Person => "the person".to_owned(),
        }
    }

    /// An address the roster does not list: ended when the sessions' owner says so, else unknown,
    /// with the live sessions closest to it.
    fn missing(&self, to: &SessionId) -> Refusal {
        if let Some(why) = self.sessions.ambiguous(&SessionRef::from(to)) {
            return Refusal { kind: RefusalKind::Invalid, why };
        }
        if self.sessions.ended(&SessionRef::from(to)) {
            return gone(to, GoneReason::Ended);
        }
        let roster = self.sessions.watch().borrow().clone();
        let closest = closest(to.as_str(), roster.entries.iter().map(|entry| entry.id.as_str()));
        Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no session is called {to}") }
    }

    /// Into the conversation here; the person's words are a prompt, never mail (KI-14).
    /// A session the daemon stopped gets the mail once it is revived.
    async fn local(&self, from: Hand, entry: RosterEntry, words: String) -> Answer {
        if from == Hand::Person {
            return refused(RefusalKind::Invalid, "the person's words go to a session as their own prompt, never as mail".to_owned());
        }
        let RosterEntry { id: to, state, .. } = entry;
        if let Hand::Session(sender) = &from {
            let _ = self.notes.send(Note::Owed { sender: sender.clone(), to: to.clone() });
        }
        let delivery = Delivery { words, from, when: When::Queue, files: Vec::new() };
        if state == WorkState::StoppedByDaemon {
            let _ = self.notes.send(Note::Parked { to: to.clone(), delivery });
            return answer(&to, Readiness::Wait(WaitReason::Reviving));
        }
        let readiness = match self.conversations.deliver(&to, delivery).await {
            Err(_) => return refused(RefusalKind::Unreachable, format!("no program runs for {to} on this machine")),
            Ok(Delivered::Started | Delivered::Queued | Delivered::Steered) => Readiness::Ready,
            Ok(Delivered::Held(wait)) => Readiness::Wait(wait),
            Ok(Delivered::Refused(Refusal { kind: RefusalKind::Gone, .. })) => Readiness::Gone(GoneReason::ProgramEnded),
            Ok(Delivered::Refused(refusal)) => return Answer::Refused(refusal),
        };
        if let Readiness::Wait(wait) = readiness {
            let _ = self.notes.send(Note::Held { to: to.clone(), wait });
        }
        answer(&to, readiness)
    }
}

/// The file in a session's conversation folder that holds the mail parked for its revive.
const PARKED: &str = "parked.words";

/// The senders a session's mail is owed to, until a turn carries it through, and its hold.
#[derive(Default)]
struct Owed {
    senders: BTreeSet<SessionId>,
    hold: Option<(u64, WaitReason)>,
}

/// Watches the turns of sessions owed mail and the roster, tells senders of a hold that sticks or a
/// receiver that ended, and delivers mail parked for a session once the daemon revived it.
struct Watcher {
    conversations: Conversations,
    w: World,
    owed: BTreeMap<SessionId, Owed>,
    /// Mail for sessions the daemon stopped, in the order it came.
    parked: BTreeMap<SessionId, Vec<Delivery>>,
    holds: u64,
}

type Sticking = BoxFuture<'static, (SessionId, u64)>;

impl Watcher {
    async fn run(
        mut self,
        mut notes: mpsc::UnboundedReceiver<Note>,
        mut events: BoxStream<'static, (SessionId, TurnEvent)>,
        mut roster: watch::Receiver<Arc<Roster>>,
    ) {
        let mut sticking = FuturesUnordered::new();
        let first = roster.borrow_and_update().clone();
        self.unpark(&first).await;
        loop {
            tokio::select! {
                biased;
                note = notes.recv() => match note {
                    None => return,
                    Some(Note::Owed { sender, to }) => drop(self.owed.entry(to).or_default().senders.insert(sender)),
                    Some(Note::Held { to, wait }) => sticking.extend(self.hold(&to, wait)),
                    Some(Note::Parked { to, delivery }) => {
                        sticking.extend(self.hold(&to, WaitReason::Reviving));
                        self.parked.entry(to.clone()).or_default().push(delivery);
                        self.keep_parked(&to).await;
                        roster.mark_changed();
                    }
                },
                Some((s, event)) = events.next() => sticking.extend(self.heard(&s, &event)),
                Ok(()) = roster.changed() => {
                    let now = roster.borrow_and_update().clone();
                    sticking.extend(self.moved(&now).await);
                }
                Some((s, hold)) = sticking.next() => self.stuck(&s, hold).await,
            }
        }
    }

    /// Mail parked for a session the daemon before this one stopped, kept in its conversation's
    /// folder, parked again here until the roster has it back.
    async fn unpark(&mut self, roster: &Roster) {
        for entry in roster.entries.iter().filter(|entry| entry.state == WorkState::StoppedByDaemon) {
            let Ok(bytes) = self.w.files.read(&self.conversations.folder(&entry.id).join(PARKED)).await else { continue };
            match serde_json::from_slice(&bytes) {
                Ok(mail) => drop(self.parked.insert(entry.id.clone(), mail)),
                Err(error) => tracing::warn!(session = %entry.id, %error, "mail parked for a revive does not read"),
            }
        }
    }

    /// Writes down the mail parked for `s`, or that none is.
    async fn keep_parked(&self, s: &SessionId) {
        let path = self.conversations.folder(s).join(PARKED);
        let written = match self.parked.get(s) {
            Some(mail) => match serde_json::to_vec(mail) {
                Ok(bytes) => self.w.files.write_atomic(&path, bytes.into()).await,
                Err(error) => Err(error.into()),
            },
            None => self.w.files.remove(&path).await,
        };
        if let Err(error) = written {
            tracing::warn!(session = %s, %error, "mail parked for a revive was not kept");
        }
    }

    /// A receiver the roster no longer lists takes its mail with it, and the senders of mail it held
    /// hear so, once; one the daemon revived gets its parked mail, after its revive's words, and the
    /// senders of mail it then refuses hear why, once.
    async fn moved(&mut self, roster: &Roster) -> Vec<Sticking> {
        let ended: Vec<(SessionId, Owed)> = self.owed.extract_if(.., |s, _| roster.get(s).is_none()).collect();
        for (s, owed) in ended.into_iter().filter(|(_, owed)| owed.hold.is_some()) {
            self.tell(owed.senders, &s, &format!("Your mail to {s} was not delivered: {s} has ended.")).await;
        }
        let back: Vec<(SessionId, Vec<Delivery>)> =
            self.parked.extract_if(.., |s, _| roster.get(s).is_none_or(|entry| entry.state != WorkState::StoppedByDaemon)).collect();
        let mut sticking = Vec::new();
        for (s, mail) in back.into_iter().filter(|(s, _)| roster.get(s).is_some()) {
            if let Some(owed) = self.owed.get_mut(&s) {
                owed.hold = None;
            }
            for delivery in mail {
                match self.conversations.deliver(&s, delivery).await {
                    Ok(Delivered::Held(wait)) => sticking.extend(self.hold(&s, wait)),
                    Ok(Delivered::Refused(refusal)) | Err(refusal) => {
                        let senders = self.owed.remove(&s).map(|owed| owed.senders).unwrap_or_default();
                        self.tell(senders, &s, &format!("Your mail to {s} was not delivered: {}.", refusal.why)).await;
                    }
                    Ok(Delivered::Started | Delivered::Queued | Delivered::Steered) => {}
                }
            }
            self.keep_parked(&s).await;
        }
        sticking
    }

    /// The session holds its mail from now; a hold already under way keeps its start.
    fn hold(&mut self, s: &SessionId, wait: WaitReason) -> Option<Sticking> {
        let owed = self.owed.get_mut(s).filter(|owed| owed.hold.is_none())?;
        self.holds += 1;
        owed.hold = Some((self.holds, wait));
        let (s, hold) = (s.clone(), self.holds);
        Some(self.w.timers.sleep_until(self.w.clock.now() + STUCK).map(move |()| (s, hold)).boxed())
    }

    /// A turn that starts ends the hold; one that ends with no hold carried the mail through.
    /// shortcut: mail queued behind a turn counts as carried when that turn ends; track it per turn
    /// when senders need to hear about mail stopped in a later one.
    fn heard(&mut self, s: &SessionId, event: &TurnEvent) -> Option<Sticking> {
        match event {
            TurnEvent::Stopped(Hand::Person) => self.hold(s, WaitReason::Stopped),
            TurnEvent::Compacting => self.hold(s, WaitReason::Compacting),
            TurnEvent::Started | TurnEvent::Switched(_) => {
                self.owed.get_mut(s)?.hold = None;
                None
            }
            TurnEvent::Ended => {
                if self.owed.get(s)?.hold.is_none() {
                    self.owed.remove(s);
                }
                None
            }
            _ => None,
        }
    }

    /// Each sender waiting on a hold that stuck hears why, once.
    async fn stuck(&mut self, s: &SessionId, hold: u64) {
        let Some(owed) = self.owed.get_mut(s) else { return };
        let Some((_, wait)) = owed.hold.filter(|(at, _)| *at == hold) else { return };
        let senders = std::mem::take(&mut owed.senders);
        self.tell(senders, s, &format!("Your mail to {s} still waits for {s} {}.", waiting(wait))).await;
    }

    async fn tell(&self, senders: BTreeSet<SessionId>, to: &SessionId, words: &str) {
        for sender in senders {
            if let Err(refusal) =
                self.conversations.deliver(&sender, Delivery { words: words.to_owned(), from: Hand::Tend, when: When::Queue, files: Vec::new() }).await
            {
                tracing::warn!(sender = %sender, to = %to, why = %refusal.why, "a sender could not hear what became of its mail");
            }
        }
    }
}
