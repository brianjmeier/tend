//! The board's one Send: every comment drafted on it goes at once, one letter per recipient, and a
//! recipient that refuses keeps its drafts for the next Send. An answer never waits for a Send: it
//! goes in one press (277a7f43a).

use tend_view::{Mark, PageId, SessionId, ThreadId};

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

/// One recipient's comments.
#[derive(Debug, Clone, PartialEq)]
pub struct Letter {
    pub to: SessionId,
    pub comments: Vec<Draft>,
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
    pub drafts: Vec<Draft>,
    pub refused: Vec<String>,
}

/// The letters one Send makes: each recipient once, in the order its first draft was made.
pub fn letters(drafts: Vec<Draft>) -> Vec<Letter> {
    let mut letters: Vec<Letter> = Vec::new();
    for draft in drafts {
        match letters.iter_mut().find(|letter| letter.to == draft.to) {
            Some(letter) => letter.comments.push(draft),
            None => letters.push(Letter { to: draft.to.clone(), comments: vec![draft] }),
        }
    }
    letters
}

/// Sends every letter in order; a recipient that refuses keeps its drafts.
pub async fn send(outbox: &dyn Outbox, drafts: Vec<Draft>) -> Kept {
    let mut kept = Kept::default();
    for letter in letters(drafts) {
        if let Err(why) = outbox.deliver(&letter).await {
            kept.drafts.extend(letter.comments);
            kept.refused.push(why);
        }
    }
    kept
}
