//! Comments on the elements of the pages sessions draw: each thread as D31 keeps and serves it,
//! the Smart draw mark a comment points with, and the letter the person's Send hands D31 for one
//! recipient.

use serde::{Deserialize, Serialize};

use super::{AskId, Asker, Hand, PageId, SessionId, ThreadId};

/// A comment on an element of a session's page, with its replies. A resolved thread no longer
/// shows, and neither does its mark.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Thread {
    pub id: ThreadId,
    /// The session whose page it is, as a page entry names it.
    pub session: SessionId,
    pub page: PageId,
    /// `#<id>`, or the element's `data-board-*` attribute as a selector.
    pub element: String,
    /// The element's words when the comment was written.
    pub quote: String,
    pub body: String,
    pub replies: Vec<Reply>,
    pub resolved: bool,
    pub mark: Option<Mark>,
}

/// A reply on a thread, and whose hand wrote it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reply {
    pub from: Hand,
    pub body: String,
}

/// The Smart draw mark a comment points with, in CSS pixels from the top-left of its element, so
/// it moves with the element.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Mark {
    Arrow { from: Point, to: Point },
    Line { from: Point, to: Point },
    Ring(Rect),
    Path(Vec<Point>),
}

/// A point, in CSS pixels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

/// A box: its top-left corner and its size, in CSS pixels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// What the person's Send hands D31 for one recipient: the answers to an asker's open asks, or the
/// comments on elements of pages a session drew.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Letter {
    Answers { to: Asker, answers: Vec<Answering> },
    Comments { to: SessionId, comments: Vec<NewComment> },
}

/// The person's answer to one open ask: a value per question, in order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Answering {
    pub ask: AskId,
    pub values: Vec<String>,
}

/// A comment the person wrote on an element of a page the letter's session drew, before it is a
/// thread.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewComment {
    pub page: PageId,
    /// `#<id>`, or the element's `data-board-*` attribute as a selector.
    pub element: String,
    /// The element's words when the comment was written.
    pub quote: String,
    pub body: String,
    pub mark: Option<Mark>,
}
