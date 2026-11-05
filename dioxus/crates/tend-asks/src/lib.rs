//! Asks: questions a session or a code Tendy puts to the person, each its asker's own (`Ask.from`).
//! The person answers, or a Tendy answers for them, stamped with who did; the answer waits `UNDO`
//! so it can be taken back, then goes to its asker once: into a session's conversation through D5,
//! or to a code Tendy's rules. Only the asker withdraws its
//! ask, saying why, and a withdrawn ask tells no one. Another session may close a session's ask that
//! went stale or was answered elsewhere (`close`), saying why: it settles with the closer and why,
//! and the asker hears it from the closer, never in Tend's voice or as the person's answer (4ecaf956b). A code Tendy's
//! ask closes only through it or the person. An answered, withdrawn or closed ask stays so. An ask whose asker has ended is open no
//! more, and an answer to it is refused naming that asker (KI-26). `answer_by` only informs. Open
//! asks come from this machine and from every linked machine, each machine's fault beside the
//! others' asks. Every ask is a part of the state document, its one copy, changed before anything
//! answers: a restart or a handover keeps it, and `resume` sends what was waiting out its Undo.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tend_link::{Links, Request};
use tend_sdk::wire::{AnsweredBy, AskOption, MachineFault, MachineReason, Wait, Whole, closest, sign_in_host};
use tend_sdk::world::{Instant, MachineId};
use tend_sdk::{Answer, Answered, Ask, AskId, Asker, Done, Hand, Refusal, RefusalKind, SessionId, SessionLookup, TendyId, World};
use tend_state::{Change, Doc, Key, Writer};
use tend_turns::{Conversations, Delivered, Delivery, When};
use tokio::sync::mpsc;

/// The procedure a far daemon runs to list its open asks, which R2 hands to that daemon's
/// `Asks::here`.
pub const OPEN: &str = "asks.open";

/// How long an answer can be taken back before it goes to its asker.
pub const UNDO: Duration = Duration::from_secs(10);

/// The most characters an option's label shows; the rest is kept in its `whole`.
pub const LABEL_CAP: usize = 80;

/// The most characters an option's consequence shows; the rest is kept in its `whole`.
pub const CONSEQUENCE_CAP: usize = 240;

/// Where the state document keeps the asks, one part each.
const FOLDER: &str = "asks";

/// What is kept and said back in place of each value a secret ask is answered with.
const SECRET_SHOWN: &str = "(a secret, kept nowhere)";
/// What a secret ask's asker hears when the daemon holding the answer restarted before it went.
const SECRET_LOST: &str = "(a secret, lost when Tend restarted before it went: ask again)";

/// How long a settled ask stays once a daemon starts, to say what became of it.
// shortcut: a settled ask stays until a daemon starts this long after it was raised; drop it with its asker once D11's end tells D27.
const SETTLED_KEPT: Duration = Duration::from_hours(30 * 24);

/// An answer: one value per question, in order, chosen or in the answerer's own words.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AnswerBody {
    pub values: Vec<String>,
}

/// One machine's open ask, or why a machine's could not be read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpenAsk {
    Here(Ask),
    Far { machine: MachineId, ask: Ask },
    Unreachable(MachineFault),
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase", deny_unknown_fields)]
enum State {
    Open,
    /// Answered by `by`, the one hand that can take it back; `sent` once it went to its asker,
    /// after which Undo is over.
    Answered {
        answered: Answered,
        by: Hand,
        sent: bool,
    },
    Withdrawn {
        why: String,
    },
    /// Closed by a session other than its asker, saying why.
    Closed {
        by: SessionId,
        why: String,
    },
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Kept {
    ask: Ask,
    state: State,
    /// Counts answers, so an answer undone and given again goes once, as the later one.
    round: u64,
}

struct Inner {
    /// Each secret ask's answer, by its round, until it goes to its asker: never written down.
    secrets: Mutex<HashMap<AskId, (u64, Vec<String>)>>,
    sessions: Arc<dyn SessionLookup>,
    conversations: Conversations,
    links: Links,
    tendies: mpsc::UnboundedSender<(TendyId, Answered)>,
    writer: Arc<Writer>,
    w: World,
}

/// Every ask raised on this machine.
pub struct Asks {
    inner: Arc<Inner>,
}

fn key_of(id: &AskId) -> Result<Key, Refusal> {
    Key::parse(&format!("{FOLDER}/{id}")).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))
}

/// The ask `id` as `doc` keeps it.
fn kept_of(doc: &Doc, id: &AskId) -> Option<Kept> {
    doc.get::<Kept>(&key_of(id).ok()?).ok().flatten().map(|kept| (*kept).clone())
}

/// Every ask `doc` keeps, in id order.
fn every(doc: &Doc) -> impl Iterator<Item = Arc<Kept>> + '_ {
    doc.keys(FOLDER).filter_map(|key| match doc.get::<Kept>(key) {
        Ok(kept) => kept,
        Err(error) => {
            tracing::warn!(%key, %error, "a kept ask does not read");
            None
        }
    })
}

fn put(doc: &mut Doc, kept: &Kept) -> Result<(), Refusal> {
    let key = key_of(&kept.ask.id)?;
    doc.put(key, kept).map_err(|error| refused(RefusalKind::Unreachable, format!("the ask could not be written: {error}")))
}

fn refused(kind: RefusalKind, why: String) -> Refusal {
    Refusal { kind, why }
}

/// `text` within `cap` characters, cut at a character with an ellipsis, and whether it was cut.
fn clip(text: &str, cap: usize) -> (String, bool) {
    match text.chars().count() > cap {
        true => (text.chars().take(cap.saturating_sub(1)).chain(['…']).collect(), true),
        false => (text.to_owned(), false),
    }
}

/// The ask as it shows: each option's label and consequence within their caps, the whole text
/// kept beside any it cut and no other.
fn capped(mut ask: Ask) -> Ask {
    for option in ask.questions.iter_mut().flat_map(|question| question.options.iter_mut()) {
        let AskOption { label, consequence, whole, .. } = option;
        let ((shown_label, cut_label), (shown_consequence, cut_consequence)) = (clip(label, LABEL_CAP), clip(consequence, CONSEQUENCE_CAP));
        let (label, consequence) = (std::mem::replace(label, shown_label), std::mem::replace(consequence, shown_consequence));
        *whole = (cut_label || cut_consequence).then_some(Whole { label, consequence });
    }
    ask
}

impl Asks {
    /// `conversations` is this machine's, which a session's answer goes into; `tendies` takes each
    /// code Tendy's answer to its rules (R2 hands it on as `Event::Answered`); `links` reach the
    /// machines whose open asks `open` reads; `writer` keeps every ask.
    pub fn new(
        sessions: Arc<dyn SessionLookup>,
        conversations: Conversations,
        links: Links,
        tendies: mpsc::UnboundedSender<(TendyId, Answered)>,
        writer: Arc<Writer>,
        w: World,
    ) -> Asks {
        Asks { inner: Arc::new(Inner { secrets: Mutex::default(), sessions, conversations, links, tendies, writer, w }) }
    }

    fn doc(&self) -> Arc<Doc> {
        self.inner.writer.watch().borrow().clone()
    }

    /// Picks up what the daemon before this one left, once the sessions are back: each answer
    /// waiting out its Undo goes once the Undo is over, and a settled ask whose asker has ended, or
    /// that was raised long ago, is let go.
    pub async fn resume(&self) {
        let inner = &self.inner;
        let (doc, now, wall) = (self.doc(), inner.w.clock.now(), inner.w.clock.wall());
        let mut stale = Vec::new();
        for kept in every(&doc) {
            match &kept.state {
                State::Answered { answered, by, sent: false } => {
                    let left = Duration::try_from(answered.undo_until.duration_since(wall)).unwrap_or_default();
                    tokio::spawn(inner.clone().send(kept.ask.id.clone(), kept.round, by.clone(), now + left));
                }
                State::Open => {}
                State::Answered { .. } | State::Withdrawn { .. } | State::Closed { .. } => {
                    let aged = Duration::try_from(wall.duration_since(kept.ask.raised_at)).is_ok_and(|age| age > SETTLED_KEPT);
                    if aged || !inner.is_live(&kept.ask.from) {
                        stale.extend(key_of(&kept.ask.id));
                    }
                }
            }
        }
        if stale.is_empty() {
            return;
        }
        let let_go = inner.writer.commit(|doc| {
            stale.iter().for_each(|key| doc.remove(key));
            Change::Write
        });
        if let Err(fault) = let_go.await {
            tracing::warn!(%fault, "settled asks stay in the state document");
        }
    }

    /// Raises `a` as `by`'s own, whatever its `from` says, its options' long fields clipped. Refused
    /// `Denied` for a hand that asks nothing and for an id already raised, which stays as it was.
    ///
    /// # Errors
    /// The refusal, with nothing raised.
    pub async fn raise(&self, by: &Hand, mut a: Ask) -> Result<AskId, Refusal> {
        let denied = |why: String| Refusal { kind: RefusalKind::Denied, why };
        a.from = Asker::of(by).ok_or_else(|| denied("only a session or a code Tendy asks the person".to_owned()))?;
        if let Some(page) = a.field.page().filter(|page| sign_in_host(page).is_none()) {
            return Err(refused(RefusalKind::Invalid, format!("a sign-in page must be an absolute https address with no user in it, not {page}")));
        }
        let id = a.id.clone();
        self.inner
            .change(|doc| {
                if kept_of(doc, &a.id).is_some() {
                    return Err(refused(RefusalKind::Denied, format!("{} is already raised", a.id)));
                }
                put(doc, &Kept { ask: capped(a), state: State::Open, round: 0 })
            })
            .await?;
        Ok(id)
    }

    /// Answers the ask as `by`: the person, or a Tendy for them. It goes to its asker once `UNDO`
    /// has passed, unless it is taken back first.
    pub async fn answer(&self, id: &AskId, a: AnswerBody, by: Hand) -> Answer {
        let inner = &self.inner;
        let given = inner
            .change(|doc| {
                let mut kept = settled(doc, id)?;
                let answered = inner.stamped(id, &kept, a.values, &by, UNDO)?;
                kept.round += 1;
                let round = kept.round;
                let secret = kept.ask.field.is_secret();
                let shown =
                    if secret { Answered { values: vec![SECRET_SHOWN.to_owned(); answered.values.len()], ..answered.clone() } } else { answered.clone() };
                kept.state = State::Answered { answered: shown.clone(), by: by.clone(), sent: false };
                put(doc, &kept)?;
                Ok((answered, shown, round, secret))
            })
            .await;
        let (given, answered, round, secret) = match given {
            Ok(given) => given,
            Err(refusal) => return Answer::Refused(refusal),
        };
        if secret {
            inner.secrets().insert(id.clone(), (round, given.values));
        }
        tokio::spawn(inner.clone().send(id.clone(), round, by, inner.w.clock.now() + UNDO));
        Answer::Done(Done::new("answered", serde_json::to_value(&answered).unwrap_or(Value::Null)))
    }

    /// Withdraws the ask `by` raised and no longer needs, saying why. It settles as its asker's and
    /// tells no one.
    pub async fn withdraw(&self, id: &AskId, why: String, by: &Hand) -> Answer {
        let withdrawn = self
            .inner
            .change(|doc| {
                let mut kept = settled(doc, id)?;
                if Asker::of(by).as_ref() != Some(&kept.ask.from) {
                    return Err(refused(RefusalKind::Denied, format!("{id} is its asker's to withdraw")));
                }
                if why.trim().is_empty() {
                    return Err(refused(RefusalKind::Invalid, format!("say why {id} is withdrawn")));
                }
                kept.state = State::Withdrawn { why };
                put(doc, &kept)
            })
            .await;
        withdrawn.map_or_else(Answer::Refused, |()| Answer::Done(Done::new("withdrawn", id.as_str())))
    }

    /// Closes the open ask `id` as `by`: its asker's own withdraws it as `withdraw` does; another
    /// session closes a session's ask that went stale or was answered elsewhere, saying why, and its
    /// asker hears from the closer who closed it, why, and what it says the person answered elsewhere. A code Tendy's ask
    /// closes only through it or the person, and only a session closes another's: anything else is
    /// refused `Denied`.
    pub async fn close(&self, id: &AskId, why: String, answered_elsewhere: Option<String>, by: &Hand) -> Answer {
        let own = settled(&self.doc(), id).is_ok_and(|kept| Asker::of(by).as_ref() == Some(&kept.ask.from));
        if own {
            return self.withdraw(id, why, by).await;
        }
        let inner = &self.inner;
        let closed = inner
            .change(|doc| {
                let mut kept = settled(doc, id)?;
                let (Hand::Session(closer), Asker::Session(asker)) = (by, kept.ask.from.clone()) else {
                    return Err(refused(RefusalKind::Denied, format!("{id} closes only through its asker or the person")));
                };
                if why.trim().is_empty() {
                    return Err(refused(RefusalKind::Invalid, format!("say why {id} is closed")));
                }
                let elsewhere = answered_elsewhere.map(|words| words.trim().to_owned()).filter(|words| !words.is_empty());
                let words = inner.closed_words(&kept.ask, closer, &why, elsewhere.as_deref());
                kept.state = State::Closed { by: closer.clone(), why };
                put(doc, &kept)?;
                Ok((asker, closer.clone(), words))
            })
            .await;
        let (asker, closer, words) = match closed {
            Ok(closed) => closed,
            Err(refusal) => return Answer::Refused(refusal),
        };
        let inner = inner.clone();
        tokio::spawn(async move {
            let told = inner.conversations.deliver(&asker, Delivery { words, from: Hand::Session(closer), when: When::Queue, files: Vec::new() }).await;
            if let Err(refusal) | Ok(Delivered::Refused(refusal)) = told {
                tracing::warn!(session = %asker, why = %refusal.why, "a closed ask's asker did not hear it");
            }
        });
        Answer::Done(Done::new("closed", id.as_str()))
    }

    /// Takes the answer back while Undo lasts, as `by`, the hand that gave it; the ask is open
    /// again. Any other hand is refused `Denied`.
    pub async fn undo(&self, id: &AskId, by: &Hand) -> Answer {
        let now = self.inner.w.clock.wall();
        let undone = self
            .inner
            .change(|doc| {
                let Some(mut kept) = kept_of(doc, id) else {
                    let raised: Vec<Arc<Kept>> = every(doc).collect();
                    let closest = closest(id.as_str(), raised.iter().map(|kept| kept.ask.id.as_str()));
                    return Err(refused(RefusalKind::Unknown { closest }, format!("no ask {id} was raised")));
                };
                match &kept.state {
                    State::Answered { by: answerer, .. } if answerer != by => {
                        Err(refused(RefusalKind::Denied, format!("the answer to {id} is its answerer's to take back")))
                    }
                    State::Answered { answered, sent: false, .. } if now < answered.undo_until => {
                        kept.state = State::Open;
                        self.inner.secrets().remove(id);
                        put(doc, &kept)
                    }
                    State::Answered { .. } => Err(refused(RefusalKind::Gone, format!("the answer to {id} has gone to its asker; it stands"))),
                    State::Open => Err(refused(RefusalKind::Gone, format!("{id} has no answer to take back"))),
                    State::Withdrawn { why } => Err(refused(RefusalKind::Gone, format!("{id} was withdrawn by its asker: {why}"))),
                    State::Closed { by, why } => Err(refused(RefusalKind::Gone, format!("{id} was closed by {by}: {why}"))),
                }
            })
            .await;
        undone.map_or_else(Answer::Refused, |()| Answer::Done(Done::new("undone", id.as_str())))
    }

    /// This machine's open asks whose askers are still here: what a far daemon serves for `OPEN`.
    pub fn here(&self) -> Vec<Ask> {
        every(&self.doc()).filter(|kept| matches!(kept.state, State::Open) && self.inner.is_live(&kept.ask.from)).map(|kept| kept.ask.clone()).collect()
    }

    /// Tend's one line to session `s` after the person's words, naming each ask `s` raised that is
    /// still open, by id and first question, so it can withdraw one the words answer; none when it
    /// holds no open ask. The person's own words are never changed.
    pub fn open_asks_line(&self, s: &SessionId) -> Option<String> {
        let asker = Asker::Session(s.clone());
        let named: Vec<String> = every(&self.doc())
            .filter(|kept| matches!(kept.state, State::Open) && kept.ask.from == asker)
            .map(|kept| {
                let first = kept.ask.questions.first().map(|q| q.question.split_whitespace().collect::<Vec<_>>().join(" ")).unwrap_or_default();
                format!("{} \"{first}\"", kept.ask.id)
            })
            .collect();
        (!named.is_empty())
            .then(|| format!("Your open questions: {}. If the person's words answer one, close it with messages.withdraw {{ ask, why }}.", named.join("; ")))
    }

    /// The open asks here and on every linked machine, read side by side; a machine that cannot be
    /// read shows its fault.
    pub async fn open(&self) -> Vec<OpenAsk> {
        let links = self.inner.links.borrow().clone();
        let far = join_all(links.into_iter().map(|(machine, link)| async move {
            let read = link.request(&Hand::Tend, Request { procedure: OPEN.to_owned(), input: Value::Null }).await;
            let asks = read.and_then(|value| {
                serde_json::from_value::<Vec<Ask>>(value).map_err(|error| MachineFault {
                    id: machine.to_string(),
                    procedure: OPEN.to_owned(),
                    reason: MachineReason::Refused { why: format!("it answered something that is not asks: {error}") },
                    waited: Duration::ZERO,
                })
            });
            match asks {
                Ok(asks) => asks.into_iter().map(|ask| OpenAsk::Far { machine: machine.clone(), ask }).collect(),
                Err(fault) => vec![OpenAsk::Unreachable(fault)],
            }
        }))
        .await;
        self.here().into_iter().map(OpenAsk::Here).chain(far.into_iter().flatten()).collect()
    }
}

/// The ask, while it is open; why it cannot be answered or withdrawn otherwise.
fn settled(doc: &Doc, id: &AskId) -> Result<Kept, Refusal> {
    let Some(kept) = kept_of(doc, id) else {
        let open: Vec<Arc<Kept>> = every(doc).filter(|kept| matches!(kept.state, State::Open)).collect();
        let closest = closest(id.as_str(), open.iter().map(|kept| kept.ask.id.as_str()));
        return Err(refused(RefusalKind::Unknown { closest }, format!("no ask {id} is open")));
    };
    match &kept.state {
        State::Open => Ok(kept),
        State::Answered { .. } => Err(refused(RefusalKind::Gone, format!("{id} is already answered"))),
        State::Withdrawn { why } => Err(refused(RefusalKind::Gone, format!("{id} was withdrawn by its asker: {why}"))),
        State::Closed { by, why } => Err(refused(RefusalKind::Gone, format!("{id} was closed by {by}: {why}"))),
    }
}

impl Inner {
    /// Changes the asks in one commit; what `change` refuses, or a commit that does not land, is the
    /// refusal, with the asks as they were.
    async fn change<T>(&self, change: impl FnOnce(&mut Doc) -> Result<T, Refusal>) -> Result<T, Refusal> {
        self.writer.try_commit(change).await.map_err(|fault| refused(RefusalKind::Unreachable, format!("this could not be kept: {fault}")))?
    }

    fn is_live(&self, asker: &Asker) -> bool {
        match asker {
            Asker::Session(s) => self.sessions.get(s).is_some(),
            Asker::Tendy(_) => true,
        }
    }

    /// The answer `values` gives the open ask `kept` as `by`, which Undo can take back for `undo`;
    /// why it cannot be given otherwise.
    fn stamped(&self, id: &AskId, kept: &Kept, values: Vec<String>, by: &Hand, undo: Duration) -> Result<Answered, Refusal> {
        if *by == Hand::Tend || Asker::of(by).as_ref() == Some(&kept.ask.from) {
            return Err(refused(RefusalKind::Denied, format!("{id} is the person's to answer; its asker withdraws it instead")));
        }
        if values.len() != kept.ask.questions.len() || values.iter().any(|value| value.trim().is_empty()) {
            return Err(refused(RefusalKind::Invalid, format!("{id} asks {} question(s); answer each with one value", kept.ask.questions.len())));
        }
        if let Asker::Session(s) = &kept.ask.from
            && self.sessions.get(s).is_none()
        {
            return Err(refused(RefusalKind::Gone, format!("{s} has ended, so nothing would hear the answer to {id}")));
        }
        let stamp = if *by == Hand::Person { AnsweredBy::Person } else { AnsweredBy::Tendy };
        let at = self.w.clock.wall();
        Ok(Answered { ask: id.clone(), by: stamp, at, values, undo_until: at.checked_add(undo).unwrap_or(at) })
    }

    /// Once Undo is over, sends the answer of `round` to its asker, unless it was taken back.
    async fn send(self: Arc<Inner>, id: AskId, round: u64, by: Hand, at: Instant) {
        self.w.timers.sleep_until(at).await;
        // Marked sent before it goes: a daemon that let go of the document sends nothing, as the next
        // one does, and one that dies between the two has told the asker nothing.
        let sent = self
            .change(|doc| {
                let Some(mut kept) = kept_of(doc, &id).filter(|kept| kept.round == round) else { return Ok(None) };
                let State::Answered { answered, sent, .. } = &mut kept.state else { return Ok(None) };
                if std::mem::replace(sent, true) {
                    return Ok(None);
                }
                let sent = (kept.ask.clone(), answered.clone());
                put(doc, &kept)?;
                Ok(Some(sent))
            })
            .await;
        let Ok(Some((ask, mut answered))) = sent else { return };
        if ask.field.is_secret() {
            answered.values = match self.secrets().remove(&id) {
                Some((kept, values)) if kept == round => values,
                _ => vec![SECRET_LOST.to_owned(); answered.values.len()],
            };
        }
        let to = ask.from.clone();
        self.hand(&to, &[(ask, answered)], &by).await;
    }

    fn secrets(&self) -> MutexGuard<'_, HashMap<AskId, (u64, Vec<String>)>> {
        self.secrets.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Hands `to` its answers: a code Tendy's rules each one, a session all of them as one message.
    async fn hand(&self, to: &Asker, sent: &[(Ask, Answered)], by: &Hand) {
        match to {
            Asker::Tendy(tendy) => {
                for (ask, answered) in sent {
                    if self.tendies.send((tendy.clone(), answered.clone())).is_err() {
                        tracing::warn!(ask = %ask.id, tendy = %tendy, "no one takes code Tendies' answers");
                    }
                }
            }
            Asker::Session(s) => {
                let words = sent.iter().map(|(ask, answered)| self.words(ask, answered, by)).collect::<Vec<_>>().join("\n\n");
                match self.conversations.deliver(s, Delivery { words, from: Hand::Tend, when: When::Queue, files: Vec::new() }).await {
                    Err(refusal) | Ok(Delivered::Refused(refusal)) => {
                        tracing::warn!(session = %s, why = %refusal.why, "an answer did not reach its asker");
                    }
                    Ok(_) => {}
                }
            }
        }
    }

    /// The closed ask as its asking session reads it, in the closer's words: who closed it and why,
    /// and what the closer says the person answered elsewhere, never shaped as the person's answer.
    fn closed_words(&self, ask: &Ask, closer: &SessionId, why: &str, elsewhere: Option<&str>) -> String {
        let who = self.sessions.get(closer).map_or_else(|| closer.to_string(), |entry| format!("{} ({closer})", entry.callsign));
        let closed = format!("Your ask {}, raised while {}, was closed by {who}: {why}", ask.id, ask.context);
        match elsewhere {
            Some(answer) => format!("{closed}. It says the person answered it elsewhere: {answer}"),
            None => closed,
        }
    }

    /// The answer as its asking session reads it.
    fn words(&self, ask: &Ask, answered: &Answered, by: &Hand) -> String {
        let mut lines = vec![format!("Answer to your ask {}, raised while {}:", ask.id, ask.context)];
        lines.extend(ask.questions.iter().zip(&answered.values).enumerate().map(|(n, (q, value))| format!("{}. {} → {value}", n + 1, q.question)));
        if let Wait::Assumption(assumed) = &ask.wait {
            lines.push(format!("You went on assuming: {assumed}. Check the work that relied on it."));
        }
        lines.push(match by {
            Hand::Person => "Answered by the person.".to_owned(),
            Hand::Session(s) => match self.sessions.get(s) {
                Some(entry) => format!("Answered by {} ({s}) for the person.", entry.callsign),
                None => format!("Answered by {s} for the person."),
            },
            Hand::Tendy(t) => format!("Answered by {t} for the person."),
            Hand::Machine(m) => format!("Answered from the machine {m} for the person."),
            Hand::Tend => "Answered by Tend.".to_owned(),
        });
        lines.join("\n")
    }
}

#[cfg(test)]
mod tests {
    use super::clip;

    #[test]
    fn a_clip_cuts_at_a_character_never_inside_one() {
        assert_eq!(clip("ééé", 2), ("é…".to_owned(), true));
        assert_eq!(clip("éé", 2), ("éé".to_owned(), false));
    }
}
