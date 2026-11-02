//! Comments on the elements of the pages sessions draw. The person's Send hands each recipient one
//! letter (C2's `Letter`): the answers drafted to an asker's open asks, or the comments on pages a
//! session drew. A comment letter goes to that session as one message (D26), and each comment
//! becomes a thread on the element it anchors to (`#id` or a `data-board-*` attribute, never a shape
//! or a place), kept in the state document (D1), where the session or the person replies on it and
//! resolves it. An answer letter is checked against its asker's open asks and answers them all as
//! the person (D27), or none. Neither letter writes an answer down.

use std::sync::Arc;

use tend_asks::{AnswerBody, Asks};
use tend_boards::{BoardRef, Boards};
use tend_mail::{Mail, Message};
use tend_state::{Change, Doc, Key, Writer};
use tend_wire::next::{
    Answer, Answering, AskId, Asker, Done, Hand, Letter, Mark, NewComment, Refusal, RefusalKind, Reply, SessionId, Subject, Thread, ThreadId, closest,
};
use tend_world::Ids;

const PART: &str = "comments";

fn refused(kind: RefusalKind, why: impl Into<String>) -> Answer {
    Answer::Refused(Refusal { kind, why: why.into() })
}

/// Whether `element` names an element of a page as the app measured it: `#` and the escaped id, or
/// `[data-board-<name>="<value>"]`.
fn is_anchor(element: &str) -> bool {
    element.strip_prefix('#').is_some_and(|id| !id.is_empty())
        || element.strip_prefix("[data-board-").and_then(|rest| rest.strip_suffix("\"]")).is_some_and(|rest| rest.contains("=\""))
}

fn asker_name(asker: &Asker) -> String {
    match asker {
        Asker::Session(s) => s.to_string(),
        Asker::Tendy(t) => t.to_string(),
    }
}

fn marked_as(mark: &Mark) -> &'static str {
    match mark {
        Mark::Arrow { .. } => "an arrow",
        Mark::Line { .. } => "a line",
        Mark::Ring(_) => "a ring",
        Mark::Path(_) => "a stroke",
    }
}

/// The one message a session gets for the person's comments on its pages.
fn comment_words(threads: &[Thread]) -> String {
    let count = match threads.len() {
        1 => "a comment".to_owned(),
        n => format!("{n} comments"),
    };
    let mut lines = vec![format!("The person left {count} on your pages. Reply on or resolve each by its thread.")];
    for (n, t) in threads.iter().enumerate() {
        let mark = t.mark.as_ref().map(|mark| format!(", marked with {}", marked_as(mark))).unwrap_or_default();
        let body = t.body.lines().map(|line| format!("   {line}")).collect::<Vec<_>>().join("\n");
        lines.push(format!("{}. Thread {} on {} of page {}, which read “{}”{mark}:\n{body}", n + 1, t.id, t.element, t.page, t.quote));
    }
    lines.join("\n\n")
}

fn key_of(s: &SessionId) -> Option<Key> {
    Key::parse(&format!("{PART}/{s}")).ok()
}

fn threads_in(doc: &Doc, key: &Key) -> Vec<Thread> {
    doc.get::<Vec<Thread>>(key).ok().flatten().map(|kept| (*kept).clone()).unwrap_or_default()
}

pub struct Comments {
    writer: Arc<Writer>,
    boards: Arc<Boards>,
    mail: Arc<Mail>,
    asks: Arc<Asks>,
    ids: Arc<dyn Ids>,
}

impl Comments {
    pub fn new(writer: Arc<Writer>, boards: Arc<Boards>, mail: Arc<Mail>, asks: Arc<Asks>, ids: Arc<dyn Ids>) -> Comments {
        Comments { writer, boards, mail, asks, ids }
    }

    /// Hands one recipient its letter from a Send. A letter refused delivers nothing of itself, so
    /// its drafts stay the person's to send again.
    pub async fn deliver(&self, letter: Letter) -> Answer {
        match letter {
            Letter::Answers { to, answers } => self.answer(&to, answers).await,
            Letter::Comments { to, comments } => self.comment(to, comments).await,
        }
    }

    /// Answers each of `to`'s open asks the letter names, as the person, or none of them.
    async fn answer(&self, to: &Asker, answers: Vec<Answering>) -> Answer {
        if answers.is_empty() {
            return refused(RefusalKind::Invalid, "a letter of answers answers at least one ask");
        }
        let open: Vec<AskId> = self.asks.here().into_iter().filter(|ask| ask.from == *to).map(|ask| ask.id).collect();
        if let Some(stray) = answers.iter().find(|a| !open.contains(&a.ask)) {
            return refused(RefusalKind::Gone, format!("{} is not an open ask of {}; no answer in this letter was sent", stray.ask, asker_name(to)));
        }
        let mut answered: Vec<AskId> = Vec::new();
        for Answering { ask, values } in answers {
            if let Answer::Refused(Refusal { kind, why }) = self.asks.answer(&ask, AnswerBody { values }, Hand::Person).await {
                let stand: Vec<&str> = answered.iter().filter(|id| matches!(self.asks.undo(id), Answer::Refused(_))).map(AskId::as_str).collect();
                let why = match stand.is_empty() {
                    true => why,
                    false => format!("{why}; the answers to {} had already gone and stand", stand.join(", ")),
                };
                return Answer::Refused(Refusal { kind, why });
            }
            answered.push(ask);
        }
        let ids: Vec<&str> = answered.iter().map(AskId::as_str).collect();
        Answer::Done(Done::new("answered", ids.join(", ")))
    }

    /// Mails `to` every comment as one message, then keeps a thread for each.
    async fn comment(&self, to: SessionId, comments: Vec<NewComment>) -> Answer {
        if comments.is_empty() {
            return refused(RefusalKind::Invalid, "a letter of comments carries at least one comment");
        }
        let drawn = self.boards.read(&Subject::Agent(to.clone())).pages;
        for c in &comments {
            if !drawn.iter().any(|p| p.page == c.page) {
                return refused(RefusalKind::Invalid, format!("{to} draws no page {}; a comment goes to the session that drew its page", c.page));
            }
            if !is_anchor(&c.element) {
                return refused(
                    RefusalKind::Invalid,
                    format!("a comment anchors on an element, `#id` or its `[data-board-…]` attribute, never {:?}", c.element),
                );
            }
            if c.body.trim().is_empty() {
                return refused(RefusalKind::Invalid, "a comment needs words");
            }
        }
        let mut threads = Vec::with_capacity(comments.len());
        for NewComment { page, element, quote, body, mark } in comments {
            let Ok(id) = ThreadId::parse(self.ids.mint().to_string()) else {
                return refused(RefusalKind::Unreachable, "no thread id could be minted");
            };
            threads.push(Thread { id, session: to.clone(), page, element, quote, body, replies: Vec::new(), resolved: false, mark });
        }
        if let Answer::Refused(refusal) = self.mail.send(Hand::Tend, to.clone(), Message::new(comment_words(&threads))).await {
            return Answer::Refused(refusal);
        }
        let ids: Vec<String> = threads.iter().map(|t| t.id.to_string()).collect();
        let sent = Done::new("sent", ids.join(", ")).with("to", to.as_str());
        match self.change(&to, |kept| kept.extend(threads)).await {
            Ok(()) => Answer::Done(sent),
            Err(why) => Answer::Done(sent.with("unkept", format!("{to} has your comments, but their threads were not kept: {why}"))),
        }
    }

    /// Replies on `t` as `by`: its session or the person. The person's reply goes to the session.
    pub async fn reply(&self, by: Hand, t: &ThreadId, body: String) -> Answer {
        let thread = match self.find(&by, t) {
            Ok(thread) => thread,
            Err(answer) => return answer,
        };
        if body.trim().is_empty() {
            return refused(RefusalKind::Invalid, "a reply needs words");
        }
        if by == Hand::Person {
            let words = format!("The person replied on thread {t}, on {} of your page {}:\n\n{body}", thread.element, thread.page);
            if let Answer::Refused(refusal) = self.mail.send(Hand::Tend, thread.session.clone(), Message::new(words)).await {
                return Answer::Refused(refusal);
            }
        }
        let replied = self
            .change(&thread.session, |kept| {
                if let Some(k) = kept.iter_mut().find(|k| k.id == *t) {
                    k.replies.push(Reply { from: by, body });
                }
            })
            .await;
        match replied {
            Ok(()) => Answer::Done(Done::new("replied", t.as_str())),
            Err(why) => refused(RefusalKind::Unreachable, why),
        }
    }

    /// Resolves `t` as `by`: its session or the person. A resolved thread stays resolved.
    pub async fn resolve(&self, by: Hand, t: &ThreadId) -> Answer {
        let thread = match self.find(&by, t) {
            Ok(thread) => thread,
            Err(answer) => return answer,
        };
        let resolved = self
            .change(&thread.session, |kept| {
                if let Some(k) = kept.iter_mut().find(|k| k.id == *t) {
                    k.resolved = true;
                }
            })
            .await;
        match resolved {
            Ok(()) => Answer::Done(Done::new("resolved", t.as_str())),
            Err(why) => refused(RefusalKind::Unreachable, why),
        }
    }

    /// Every thread on the pages of `b`, resolved ones among them, in the order they were sent.
    /// shortcut: an ended session's threads stay in the document; drop them with its fills when a
    /// board's end must free them.
    pub fn threads(&self, b: &BoardRef) -> Vec<Thread> {
        let Subject::Agent(s) = b else { return Vec::new() };
        let Some(key) = key_of(s) else { return Vec::new() };
        threads_in(&self.writer.watch().borrow(), &key)
    }

    /// Thread `t`, when `by` may touch it: its session or the person.
    fn find(&self, by: &Hand, t: &ThreadId) -> Result<Thread, Answer> {
        let doc = self.writer.watch().borrow().clone();
        let mut ids = Vec::new();
        for key in doc.keys(PART) {
            let threads = threads_in(&doc, key);
            match threads.iter().find(|k| k.id == *t) {
                None => ids.extend(threads.iter().map(|k| k.id.to_string())),
                Some(thread) if *by == Hand::Person || *by == Hand::Session(thread.session.clone()) => return Ok(thread.clone()),
                Some(Thread { session, .. }) => {
                    return Err(refused(RefusalKind::Denied, format!("{t} is on {session}'s page; only {session} or the person replies on it or resolves it")));
                }
            }
        }
        Err(refused(RefusalKind::Unknown { closest: closest(t.as_str(), ids.iter().map(String::as_str)) }, format!("no thread {t} was sent")))
    }

    /// Changes `s`'s threads in one commit.
    async fn change(&self, s: &SessionId, f: impl FnOnce(&mut Vec<Thread>)) -> Result<(), String> {
        let key = key_of(s).ok_or_else(|| format!("{s}'s threads have no place in the state document"))?;
        let mut failed = None;
        let committed = self
            .writer
            .commit(|doc| {
                let mut threads = threads_in(doc, &key);
                f(&mut threads);
                match doc.put(key, threads) {
                    Ok(()) => Change::Write,
                    Err(error) => {
                        failed = Some(error.to_string());
                        Change::Discard
                    }
                }
            })
            .await;
        failed.or_else(|| committed.err().map(|fault| fault.to_string())).map_or(Ok(()), Err)
    }
}
