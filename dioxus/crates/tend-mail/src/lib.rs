//! Mail between sessions, on this machine or another one (home mail). The address is a session's id
//! or callsign, resolved through the roster at the edge; mail for a session another machine hosts
//! goes over that machine's link, keyed so the far end delivers it once; mail for a session here goes
//! into its conversation through D5, the one queue that holds words a session cannot take yet. What
//! one delivery finds is one `Readiness`, matched once: no retry loop (KI-2). A hold that sticks past
//! `STUCK` tells each sender waiting on it, once.

use std::cmp::Reverse;
use std::collections::btree_map::Entry;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::stream::{BoxStream, FuturesUnordered};
use futures::{FutureExt, StreamExt};
use serde::Deserialize;
use serde_json::{Value, json};
use tend_link::{Link, Links, Request};
use tend_programs::{BoxFuture, Hand, SessionId, TurnEvent, TurnEvents};
use tend_sdk::wire::{Answer, Condition, Done, MachineReason, Refusal, RefusalKind};
use tend_sdk::{Roster, SessionLookup, SessionRef};
use tend_turns::{Conversations, Delivered, Delivery, When};
use tend_world::World;
use tokio::sync::{mpsc, watch};

pub use tend_turns::Wait as WaitReason;

/// How long a session may hold mail before its senders hear why.
pub const STUCK: Duration = Duration::from_secs(10 * 60);

/// The procedure a far daemon runs for home mail, which R2 hands to that daemon's `Mail::deliver`.
pub const DELIVER: &str = "mail.deliver";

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
    /// The roster listed the session and lists it no more.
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
/// before any turn event the mail causes.
enum Note {
    Owed { sender: SessionId, to: SessionId },
    Held { to: SessionId, wait: WaitReason },
}

/// Home mail as it crosses a link.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Forwarded {
    to: SessionId,
    words: String,
    key: String,
}

pub struct Mail {
    sessions: Arc<dyn SessionLookup>,
    conversations: Conversations,
    links: Links,
    w: World,
    /// Every id the roster has listed, so one it no longer lists reads as ended.
    /// shortcut: kept in memory since this daemon started, so a session that ended before it reads
    /// as unknown; upgrade when C5's `SessionLookup` says whether an id ended.
    seen: Arc<Mutex<BTreeSet<SessionId>>>,
    /// Each key home mail reached this machine with, and its answer once delivered.
    /// shortcut: every key since the daemon started; bound it when home mail is heavy.
    delivered: Mutex<BTreeMap<String, Option<Answer>>>,
    notes: mpsc::UnboundedSender<Note>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

fn ids(roster: &Roster) -> impl Iterator<Item = SessionId> + '_ {
    roster.entries.iter().map(|entry| entry.id.clone())
}

fn waiting(wait: WaitReason) -> &'static str {
    match wait {
        WaitReason::Stopped => "to be continued by the person, who stopped it",
        WaitReason::Switching => "to finish switching its program",
        WaitReason::Compacting => "to finish compacting its context",
    }
}

fn answer(to: &SessionId, readiness: Readiness) -> Answer {
    match readiness {
        Readiness::Ready => Answer::Done(Done::new("mailed", to.as_str())),
        Readiness::Wait(wait) => Answer::Queued(Condition { waits_for: format!("{to} {}", waiting(wait)) }),
        Readiness::Gone(GoneReason::Ended) => refused(RefusalKind::Gone, format!("{to} has ended; mail to it is not delivered")),
        Readiness::Gone(GoneReason::ProgramEnded) => refused(RefusalKind::Gone, format!("{to}'s program has ended; mail to it is not delivered")),
    }
}

/// Sends home mail once, and once more under the same key when it may have run, so the far end
/// answers what that run answered.
async fn forward(link: &Link, from: &Hand, to: &SessionId, words: String, key: String) -> Answer {
    let r = Request { procedure: DELIVER.to_owned(), input: json!({ "to": to, "words": words, "key": key }) };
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

impl Mail {
    /// `conversations` is this machine's, which mail for its sessions goes into; `links` reach the
    /// machines whose sessions it forwards to.
    pub fn new(sessions: Arc<dyn SessionLookup>, conversations: Conversations, links: Links, w: World) -> Mail {
        let roster = sessions.watch();
        let seen = Arc::new(Mutex::new(ids(&roster.borrow()).collect()));
        let (notes, heard) = mpsc::unbounded_channel();
        let watcher = Watcher { conversations: conversations.clone(), w: w.clone(), seen: seen.clone(), owed: BTreeMap::new(), holds: 0 };
        tokio::spawn(watcher.run(heard, conversations.subscribe(), roster));
        Mail { sessions, conversations, links, w, seen, delivered: Mutex::default(), notes }
    }

    /// Mails `to`, by id or callsign, wherever it is hosted.
    pub async fn send(&self, from: Hand, to: SessionId, m: Message) -> Answer {
        let Some(entry) = self.sessions.find(&SessionRef::from(&to)) else { return self.missing(&to) };
        lock(&self.seen).insert(entry.id.clone());
        let words = format!("Mail from {}:\n\n{}", self.name_of(&from), m.body);
        let link = self.links.borrow().get(&entry.host).cloned();
        match link {
            Some(link) => forward(&link, &from, &entry.id, words, self.w.ids.mint().to_string()).await,
            None => self.local(from, entry.id, words).await,
        }
    }

    /// Home mail another machine forwarded, as `by`: each key is delivered once.
    pub async fn deliver(&self, by: Hand, input: Value) -> Answer {
        let Forwarded { to, words, key } = match serde_json::from_value(input) {
            Ok(forwarded) => forwarded,
            Err(error) => return refused(RefusalKind::Invalid, format!("that is not mail: {error}")),
        };
        let kept = match lock(&self.delivered).entry(key.clone()) {
            Entry::Occupied(kept) => Some(kept.get().clone()),
            Entry::Vacant(slot) => {
                slot.insert(None);
                None
            }
        };
        match kept {
            Some(Some(answer)) => return answer,
            Some(None) => return Answer::Queued(Condition { waits_for: "the same mail, sent before, to be delivered".to_owned() }),
            None => {}
        }
        let answer = match self.sessions.find(&SessionRef::from(&to)) {
            Some(entry) if !self.links.borrow().contains_key(&entry.host) => self.local(by, entry.id, words).await,
            Some(entry) => refused(RefusalKind::Unreachable, format!("{} is not hosted on this machine", entry.id)),
            None => self.missing(&to),
        };
        lock(&self.delivered).insert(key, Some(answer.clone()));
        answer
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

    /// An address the roster does not list: ended when it once did, else unknown, with the live
    /// sessions closest to it.
    fn missing(&self, to: &SessionId) -> Answer {
        if lock(&self.seen).contains(to) {
            return answer(to, Readiness::Gone(GoneReason::Ended));
        }
        let roster = self.sessions.watch().borrow().clone();
        let shared = |other: &str| to.as_str().chars().zip(other.chars()).take_while(|(a, b)| a == b).count();
        let mut live: Vec<&str> = roster.entries.iter().map(|entry| entry.id.as_str()).collect();
        live.sort_by_key(|other| Reverse(shared(other)));
        let closest = live.into_iter().take(3).map(str::to_owned).collect();
        refused(RefusalKind::Unknown { closest }, format!("no session is called {to}"))
    }

    /// Into the conversation here; the person's words are a prompt, never mail (KI-14).
    async fn local(&self, from: Hand, to: SessionId, words: String) -> Answer {
        if from == Hand::Person {
            return refused(RefusalKind::Invalid, "the person's words go to a session as their own prompt, never as mail".to_owned());
        }
        if let Hand::Session(sender) = &from {
            let _ = self.notes.send(Note::Owed { sender: sender.clone(), to: to.clone() });
        }
        let readiness = match self.conversations.deliver(&to, Delivery { words, from, when: When::Queue }).await {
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

/// The senders a session's mail is owed to, until a turn carries it through, and its hold.
#[derive(Default)]
struct Owed {
    senders: BTreeSet<SessionId>,
    hold: Option<(u64, WaitReason)>,
}

/// Watches the roster for ids and the turns of sessions owed mail, and tells senders of a hold
/// that sticks.
struct Watcher {
    conversations: Conversations,
    w: World,
    seen: Arc<Mutex<BTreeSet<SessionId>>>,
    owed: BTreeMap<SessionId, Owed>,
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
        loop {
            tokio::select! {
                biased;
                note = notes.recv() => match note {
                    None => return,
                    Some(Note::Owed { sender, to }) => drop(self.owed.entry(to).or_default().senders.insert(sender)),
                    Some(Note::Held { to, wait }) => sticking.extend(self.hold(&to, wait)),
                },
                Some((s, event)) = events.next() => sticking.extend(self.heard(&s, &event)),
                Ok(()) = roster.changed() => lock(&self.seen).extend(ids(&roster.borrow_and_update())),
                Some((s, hold)) = sticking.next() => self.stuck(&s, hold).await,
            }
        }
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
        for sender in std::mem::take(&mut owed.senders) {
            let words = format!("Your mail to {s} still waits for {s} {}.", waiting(wait));
            if let Err(refusal) = self.conversations.deliver(&sender, Delivery { words, from: Hand::Tend, when: When::Queue }).await {
                tracing::warn!(sender = %sender, to = %s, why = %refusal.why, "a sender could not hear that its mail waits");
            }
        }
    }
}
