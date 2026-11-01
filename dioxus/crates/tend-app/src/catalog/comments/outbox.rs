//! The board's one Send: every draft on it goes at once, one letter per recipient, the answers to
//! each asker before any comment, and a recipient that refuses keeps its drafts for the next Send.

use std::collections::BTreeSet;

use tend_view::{Asker, Mark, PageId, SessionId, ThreadId};

use crate::catalog::ask::Answer;
use crate::catalog::conversation::composer::Call;

/// A comment the person wrote and has not sent yet, on an element of a page `to` drew.
#[derive(Debug, Clone, PartialEq)]
pub struct Draft {
    pub id: u64,
    pub to: SessionId,
    pub page: PageId,
    pub element: String,
    /// The words the element showed when the comment was started.
    pub quote: String,
    pub body: String,
    pub mark: Option<Mark>,
}

/// One message to one recipient.
#[derive(Debug, Clone, PartialEq)]
pub enum Letter {
    Answers { to: Asker, answers: Vec<Answer> },
    Comments { to: SessionId, comments: Vec<Draft> },
}

/// The daemon's comment calls (D31); each answers with why when it refuses.
pub trait Outbox {
    fn deliver<'a>(&'a self, letter: &'a Letter) -> Call<'a, ()>;
    fn reply<'a>(&'a self, thread: &'a ThreadId, body: &'a str) -> Call<'a, ()>;
    fn resolve<'a>(&'a self, thread: &'a ThreadId) -> Call<'a, ()>;
}

/// What a Send kept: the drafts whose recipient refused, and why.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Kept {
    pub answers: Vec<Answer>,
    pub drafts: Vec<Draft>,
    pub refused: Vec<String>,
}

/// The letters one Send makes: each asker's answers, then each recipient's comments, every
/// recipient once, in the order its first draft was made.
pub fn letters(answers: Vec<Answer>, drafts: Vec<Draft>) -> Vec<Letter> {
    let mut letters: Vec<Letter> = Vec::new();
    for answer in answers {
        match letters.iter_mut().find(|letter| matches!(letter, Letter::Answers { to, .. } if *to == answer.from)) {
            Some(Letter::Answers { answers, .. }) => answers.push(answer),
            _ => letters.push(Letter::Answers { to: answer.from.clone(), answers: vec![answer] }),
        }
    }
    for draft in drafts {
        match letters.iter_mut().find(|letter| matches!(letter, Letter::Comments { to, .. } if *to == draft.to)) {
            Some(Letter::Comments { comments, .. }) => comments.push(draft),
            _ => letters.push(Letter::Comments { to: draft.to.clone(), comments: vec![draft] }),
        }
    }
    letters
}

/// Sends every letter in order. A recipient whose answers were refused gets no comments either,
/// so it never reads a comment before the answer it was sent after.
pub async fn send(outbox: &dyn Outbox, answers: Vec<Answer>, drafts: Vec<Draft>) -> Kept {
    let mut kept = Kept::default();
    let mut refused: BTreeSet<SessionId> = BTreeSet::new();
    for letter in letters(answers, drafts) {
        let waits = matches!(&letter, Letter::Comments { to, .. } if refused.contains(to));
        let outcome = if waits { Ok(()) } else { outbox.deliver(&letter).await };
        match (letter, outcome) {
            (Letter::Comments { comments, .. }, _) if waits => kept.drafts.extend(comments),
            (_, Ok(())) => {}
            (Letter::Answers { to, answers }, Err(why)) => {
                if let Asker::Session(session) = to {
                    refused.insert(session);
                }
                kept.answers.extend(answers);
                kept.refused.push(why);
            }
            (Letter::Comments { comments, .. }, Err(why)) => {
                kept.drafts.extend(comments);
                kept.refused.push(why);
            }
        }
    }
    kept
}
