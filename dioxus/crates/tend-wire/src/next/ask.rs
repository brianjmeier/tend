//! A question to the person: who asks it, what it is about, its options with their consequences
//! and the asker's lean, whether it blocks, and when it wants an answer by.

use serde::{Deserialize, Serialize};

use super::{AskId, At, Hand, SessionId, TendyId};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Ask {
    pub id: AskId,
    pub from: Asker,
    pub context: String,
    pub questions: Vec<Question>,
    pub wait: Wait,
    pub raised_at: At,
    pub answer_by: At,
    /// How the person answers it; an ask that names none is a choice.
    #[serde(default, skip_serializing_if = "AskField::is_choice")]
    pub field: AskField,
}

impl Ask {
    /// An ask the person answers by picking among its questions' options.
    pub fn choice(id: AskId, from: Asker, context: String, questions: Vec<Question>, wait: Wait, raised_at: At, answer_by: At) -> Ask {
        Ask { id, from, context, questions, wait, raised_at, answer_by, field: AskField::Choice }
    }
}

/// How the person answers an ask: picking options, typing a secret (beside the page that gives it,
/// when the asker names one), or signing in on a page.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum AskField {
    #[default]
    Choice,
    Secret {
        #[serde(default, rename = "signIn", skip_serializing_if = "Option::is_none")]
        sign_in: Option<String>,
    },
    SignIn {
        url: String,
    },
}

impl AskField {
    pub fn is_choice(&self) -> bool {
        *self == AskField::Choice
    }

    /// The sign-in page it names, if any, as the asker wrote it.
    pub fn page(&self) -> Option<&str> {
        match self {
            AskField::Choice | AskField::Secret { sign_in: None } => None,
            AskField::Secret { sign_in: Some(url) } | AskField::SignIn { url } => Some(url),
        }
    }

    /// Whether the person answers it with a secret, which is never kept or said back.
    pub fn is_secret(&self) -> bool {
        matches!(self, AskField::Secret { .. })
    }
}

/// The host of a sign-in page that may be opened: an absolute https address with no user in it,
/// read by a real URL parser. None for any other, a `javascript:` one among them.
pub fn sign_in_host(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    let plain = parsed.scheme() == "https" && parsed.username().is_empty() && parsed.password().is_none();
    plain.then(|| parsed.host_str().map(str::to_owned)).flatten()
}

/// Who asks: an agent's session or a code Tendy. Its ask is its own: it shows on its board and in
/// Home's asks, and the answer comes back to it. The person, Tend and another machine ask nothing.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Asker {
    Session(SessionId),
    Tendy(TendyId),
}

impl Asker {
    /// The asker `hand` is, if it asks at all.
    pub fn of(hand: &Hand) -> Option<Asker> {
        match hand {
            Hand::Session(session) => Some(Asker::Session(session.clone())),
            Hand::Tendy(tendy) => Some(Asker::Tendy(tendy.clone())),
            Hand::Person | Hand::Tend | Hand::Machine(_) => None,
        }
    }
}

/// One question. At most one of its options carries the agent's lean.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "Draft")]
pub struct Question {
    pub question: String,
    pub options: Vec<AskOption>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AskOption {
    pub label: String,
    pub consequence: String,
    pub lean: bool,
    /// The label and consequence as the asker wrote them, when a display cap clipped either: the
    /// ask's constructor (D27) clips them and keeps them here, so the whole ask shows them (A9).
    pub whole: Option<Whole>,
}

/// An option's label and consequence in full.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Whole {
    pub label: String,
    pub consequence: String,
}

/// Whether the agent stops for the answer or carries on with an assumption.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Wait {
    Blocks,
    Assumption(String),
}

/// An answered ask, with who answered and how long Undo lasts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Answered {
    pub ask: AskId,
    pub by: AnsweredBy,
    pub at: At,
    pub values: Vec<String>,
    pub undo_until: At,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AnsweredBy {
    Person,
    Tendy,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Draft {
    question: String,
    options: Vec<AskOption>,
}

impl TryFrom<Draft> for Question {
    type Error = String;

    fn try_from(draft: Draft) -> Result<Self, String> {
        let leans = draft.options.iter().filter(|option| option.lean).count();
        if leans > 1 {
            return Err(format!("{leans} options lean in {:?}; at most one may", draft.question));
        }
        Ok(Question { question: draft.question, options: draft.options })
    }
}
