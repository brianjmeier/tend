//! Asks: questions a session or a code Tendy puts to the person, each its asker's own (`Ask.from`).
//! The person answers, or a Tendy answers for them, stamped with who did; the answer waits `UNDO`
//! so it can be taken back, then goes to its asker once: into a session's conversation through D5,
//! or to a code Tendy's rules. A Send's answers (`answer_all`) are checked together, answered in one
//! change and go at once, the Send's drafts having been their Undo. Only the asker withdraws its
//! ask, saying why, and a withdrawn ask tells no one. An answered or withdrawn ask stays so. An ask whose asker has ended is open no
//! more, and an answer to it is refused naming that asker (KI-26). `answer_by` only informs. Open
//! asks come from this machine and from every linked machine, each machine's fault beside the
//! others' asks.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::future::join_all;
use serde_json::Value;
use tend_link::{Links, Request};
use tend_sdk::wire::{AnsweredBy, Answering, AskOption, MachineFault, MachineReason, Wait, Whole, closest};
use tend_sdk::world::{Instant, MachineId};
use tend_sdk::{Answer, Answered, Ask, AskId, Asker, Done, Hand, Refusal, RefusalKind, SessionId, SessionLookup, TendyId, World};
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
}

struct Kept {
    ask: Ask,
    state: State,
    /// Counts answers, so an answer undone and given again goes once, as the later one.
    round: u64,
}

struct Inner {
    sessions: Arc<dyn SessionLookup>,
    conversations: Conversations,
    links: Links,
    tendies: mpsc::UnboundedSender<(TendyId, Answered)>,
    w: World,
    /// shortcut: asks live in memory, so a daemon restart drops the open ones; keep them in the
    /// asker's conversation folder when a restart must keep them.
    asks: Mutex<BTreeMap<AskId, Kept>>,
}

/// Every ask raised on this machine.
pub struct Asks {
    inner: Arc<Inner>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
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
    /// machines whose open asks `open` reads.
    pub fn new(
        sessions: Arc<dyn SessionLookup>,
        conversations: Conversations,
        links: Links,
        tendies: mpsc::UnboundedSender<(TendyId, Answered)>,
        w: World,
    ) -> Asks {
        Asks { inner: Arc::new(Inner { sessions, conversations, links, tendies, w, asks: Mutex::default() }) }
    }

    /// Raises `a` as `by`'s own, whatever its `from` says, its options' long fields clipped. Refused
    /// `Denied` for a hand that asks nothing and for an id already raised, which stays as it was.
    ///
    /// # Errors
    /// The refusal, with nothing raised.
    pub fn raise(&self, by: &Hand, mut a: Ask) -> Result<AskId, Refusal> {
        let denied = |why: String| Refusal { kind: RefusalKind::Denied, why };
        a.from = Asker::of(by).ok_or_else(|| denied("only a session or a code Tendy asks the person".to_owned()))?;
        let mut asks = lock(&self.inner.asks);
        if asks.contains_key(&a.id) {
            return Err(denied(format!("{} is already raised", a.id)));
        }
        let id = a.id.clone();
        asks.insert(id.clone(), Kept { ask: capped(a), state: State::Open, round: 0 });
        Ok(id)
    }

    /// Answers the ask as `by`: the person, or a Tendy for them. It goes to its asker once `UNDO`
    /// has passed, unless it is taken back first.
    pub async fn answer(&self, id: &AskId, a: AnswerBody, by: Hand) -> Answer {
        let inner = &self.inner;
        let mut asks = lock(&inner.asks);
        let kept = match settled(&mut asks, id) {
            Ok(kept) => kept,
            Err(answer) => return answer,
        };
        let answered = match inner.stamped(id, kept, a.values, &by, UNDO) {
            Ok(answered) => answered,
            Err(answer) => return answer,
        };
        kept.round += 1;
        kept.state = State::Answered { answered: answered.clone(), by: by.clone(), sent: false };
        let send = inner.clone().send(id.clone(), kept.round, by, inner.w.clock.now() + UNDO);
        drop(asks);
        tokio::spawn(send);
        Answer::Done(Done::new("answered", serde_json::to_value(&answered).unwrap_or(Value::Null)))
    }

    /// Answers every ask of `to` that `answers` names, as `by`, in one change, and sends them to
    /// `to` at once as one message: the drafts the person sent were the Undo. Every ask and every
    /// body is checked first, so a refusal answers none of them.
    pub async fn answer_all(&self, to: &Asker, answers: Vec<Answering>, by: Hand) -> Answer {
        let inner = &self.inner;
        if answers.is_empty() {
            return refused(RefusalKind::Invalid, "answer at least one ask".to_owned());
        }
        let sent = {
            let mut asks = lock(&inner.asks);
            let mut checked: Vec<Answered> = Vec::with_capacity(answers.len());
            for Answering { ask: id, values } in answers {
                if checked.iter().any(|answered| answered.ask == id) {
                    return refused(RefusalKind::Invalid, format!("{id} is answered twice; answer each ask once"));
                }
                let kept = match settled(&mut asks, &id) {
                    Ok(kept) => kept,
                    Err(answer) => return answer,
                };
                if kept.ask.from != *to {
                    return refused(RefusalKind::Gone, format!("{id} is not an open ask of {}; no answer was sent", name_of(to)));
                }
                match inner.stamped(&id, kept, values, &by, Duration::ZERO) {
                    Ok(answered) => checked.push(answered),
                    Err(answer) => return answer,
                }
            }
            let mut sent = Vec::with_capacity(checked.len());
            for answered in checked {
                let Some(kept) = asks.get_mut(&answered.ask) else { continue };
                kept.round += 1;
                kept.state = State::Answered { answered: answered.clone(), by: by.clone(), sent: true };
                sent.push((kept.ask.clone(), answered));
            }
            sent
        };
        let answered: Vec<&Answered> = sent.iter().map(|(_, answered)| answered).collect();
        let done = Done::new("answered", serde_json::to_value(&answered).unwrap_or(Value::Null));
        inner.hand(to, &sent, &by).await;
        Answer::Done(done)
    }

    /// Withdraws the ask `by` raised and no longer needs, saying why. It settles as its asker's and
    /// tells no one.
    pub fn withdraw(&self, id: &AskId, why: String, by: &Hand) -> Answer {
        let mut asks = lock(&self.inner.asks);
        let kept = match settled(&mut asks, id) {
            Ok(kept) => kept,
            Err(answer) => return answer,
        };
        if Asker::of(by).as_ref() != Some(&kept.ask.from) {
            return refused(RefusalKind::Denied, format!("{id} is its asker's to withdraw"));
        }
        if why.trim().is_empty() {
            return refused(RefusalKind::Invalid, format!("say why {id} is withdrawn"));
        }
        kept.state = State::Withdrawn { why };
        Answer::Done(Done::new("withdrawn", id.as_str()))
    }

    /// Takes the answer back while Undo lasts, as `by`, the hand that gave it; the ask is open
    /// again. Any other hand is refused `Denied`.
    pub fn undo(&self, id: &AskId, by: &Hand) -> Answer {
        let now = self.inner.w.clock.wall();
        let mut asks = lock(&self.inner.asks);
        match asks.get_mut(id) {
            Some(kept) => match &kept.state {
                State::Answered { by: answerer, .. } if answerer != by => {
                    refused(RefusalKind::Denied, format!("the answer to {id} is its answerer's to take back"))
                }
                State::Answered { answered, sent: false, .. } if now < answered.undo_until => {
                    kept.state = State::Open;
                    Answer::Done(Done::new("undone", id.as_str()))
                }
                State::Answered { .. } => refused(RefusalKind::Gone, format!("the answer to {id} has gone to its asker; it stands")),
                State::Open => refused(RefusalKind::Gone, format!("{id} has no answer to take back")),
                State::Withdrawn { why } => refused(RefusalKind::Gone, format!("{id} was withdrawn by its asker: {why}")),
            },
            None => refused(RefusalKind::Unknown { closest: closest(id.as_str(), asks.keys().map(AskId::as_str)) }, format!("no ask {id} was raised")),
        }
    }

    /// This machine's open asks whose askers are still here: what a far daemon serves for `OPEN`.
    pub fn here(&self) -> Vec<Ask> {
        let asks = lock(&self.inner.asks);
        asks.values().filter(|kept| matches!(kept.state, State::Open) && self.inner.is_live(&kept.ask.from)).map(|kept| kept.ask.clone()).collect()
    }

    /// The person's `words` to session `s`, followed by one Tend line naming each ask `s` raised
    /// that is still open, by id and first question, so it can withdraw one the words answer.
    pub fn with_open_asks(&self, s: &SessionId, words: String) -> String {
        let asker = Asker::Session(s.clone());
        let asks = lock(&self.inner.asks);
        let named: Vec<String> = asks
            .values()
            .filter(|kept| matches!(kept.state, State::Open) && kept.ask.from == asker)
            .map(|kept| {
                let first = kept.ask.questions.first().map(|q| q.question.split_whitespace().collect::<Vec<_>>().join(" ")).unwrap_or_default();
                format!("{} \"{first}\"", kept.ask.id)
            })
            .collect();
        match named.is_empty() {
            true => words,
            false => format!(
                "{words}\n\n[tend] Your open questions: {}. If these words answer one, close it with messages.withdraw {{ ask, why }}.",
                named.join("; ")
            ),
        }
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

fn name_of(asker: &Asker) -> String {
    match asker {
        Asker::Session(s) => s.to_string(),
        Asker::Tendy(t) => t.to_string(),
    }
}

/// The ask, while it is open; why it cannot be answered or withdrawn otherwise.
fn settled<'a>(asks: &'a mut BTreeMap<AskId, Kept>, id: &AskId) -> Result<&'a mut Kept, Answer> {
    if !asks.contains_key(id) {
        let open = asks.iter().filter(|(_, kept)| matches!(kept.state, State::Open)).map(|(id, _)| id.as_str());
        return Err(refused(RefusalKind::Unknown { closest: closest(id.as_str(), open) }, format!("no ask {id} is open")));
    }
    let kept = asks.get_mut(id).ok_or_else(|| refused(RefusalKind::Unknown { closest: Vec::new() }, format!("no ask {id} is open")))?;
    match &kept.state {
        State::Open => Ok(kept),
        State::Answered { .. } => Err(refused(RefusalKind::Gone, format!("{id} is already answered"))),
        State::Withdrawn { why } => Err(refused(RefusalKind::Gone, format!("{id} was withdrawn by its asker: {why}"))),
    }
}

impl Inner {
    fn is_live(&self, asker: &Asker) -> bool {
        match asker {
            Asker::Session(s) => self.sessions.get(s).is_some(),
            Asker::Tendy(_) => true,
        }
    }

    /// The answer `values` gives the open ask `kept` as `by`, which Undo can take back for `undo`;
    /// why it cannot be given otherwise.
    fn stamped(&self, id: &AskId, kept: &Kept, values: Vec<String>, by: &Hand, undo: Duration) -> Result<Answered, Answer> {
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
        let sent = {
            let mut asks = lock(&self.asks);
            let Some(kept) = asks.get_mut(&id).filter(|kept| kept.round == round) else { return };
            let State::Answered { answered, sent, .. } = &mut kept.state else { return };
            *sent = true;
            (kept.ask.clone(), answered.clone())
        };
        let to = sent.0.from.clone();
        self.hand(&to, &[sent], &by).await;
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
                match self.conversations.deliver(s, Delivery { words, from: Hand::Tend, when: When::Queue }).await {
                    Err(refusal) | Ok(Delivered::Refused(refusal)) => {
                        tracing::warn!(session = %s, why = %refusal.why, "an answer did not reach its asker");
                    }
                    Ok(_) => {}
                }
            }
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
