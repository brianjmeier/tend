//! What the composer does to the person's words before they go: setting them aside with ⌘S,
//! walking back through what was said, and naming another agent with @. Pure; the composer holds
//! the state and the caret.

use tend_view::{Agent, SessionId};

/// How many agents the @ menu lists.
pub const MENTION_ROWS: usize = 8;

/// ⌘S: words in the draft are set aside; an empty draft takes back the latest set aside.
pub fn stash_toggle(draft: &str, stash: &[String]) -> (String, Vec<String>) {
    let words = draft.trim();
    if !words.is_empty() {
        let mut kept = stash.to_vec();
        kept.push(words.to_owned());
        return (String::new(), kept);
    }
    match stash.split_last() {
        Some((latest, rest)) => (latest.clone(), rest.to_vec()),
        None => (draft.to_owned(), Vec::new()),
    }
}

/// Brings back the words at `index`; words in the draft take their place among those set aside.
pub fn stash_restore(draft: &str, stash: &[String], index: usize) -> (String, Vec<String>) {
    let Some(chosen) = stash.get(index) else { return (draft.to_owned(), stash.to_vec()) };
    let mut rest: Vec<String> = stash.iter().enumerate().filter(|(at, _)| *at != index).map(|(_, words)| words.clone()).collect();
    if !draft.trim().is_empty() {
        rest.push(draft.trim().to_owned());
    }
    (chosen.clone(), rest)
}

/// Which way the walk through what was said goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Walk {
    Older,
    Newer,
}

/// A walk under way: where it stands, and the draft it left, which walking past the newest returns.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Browsing {
    pub index: usize,
    pub held: String,
}

/// One step through `said`, oldest first. A draft edited since the last step starts a new walk.
/// None when there is nowhere further to go.
pub fn history_step(said: &[String], browsing: Option<&Browsing>, draft: &str, walk: Walk) -> Option<(String, Option<Browsing>)> {
    let current = browsing.filter(|browsing| said.get(browsing.index).is_some_and(|words| words == draft));
    let Some(current) = current else {
        let newest = said.len().checked_sub(1).filter(|_| walk == Walk::Older)?;
        return Some((said[newest].clone(), Some(Browsing { index: newest, held: draft.to_owned() })));
    };
    match walk {
        Walk::Older => {
            let index = current.index.checked_sub(1)?;
            Some((said[index].clone(), Some(Browsing { index, held: current.held.clone() })))
        }
        Walk::Newer => match said.get(current.index + 1) {
            Some(words) => Some((words.clone(), Some(Browsing { index: current.index + 1, held: current.held.clone() }))),
            None => Some((current.held.clone(), None)),
        },
    }
}

/// An @ being typed: the byte its `@` sits at, and what follows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mention {
    pub start: usize,
    pub query: String,
}

fn name_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '-'
}

/// The @ the caret, a byte offset, is finishing; none when it sits inside a longer word.
pub fn mention_query_of(draft: &str, caret: usize) -> Option<Mention> {
    let (before, after) = (draft.get(..caret)?, draft.get(caret..)?);
    if after.chars().next().is_some_and(name_char) {
        return None;
    }
    let start = before.rfind(|c| !name_char(c))?;
    if !before[start..].starts_with('@') {
        return None;
    }
    if before[..start].chars().next_back().is_some_and(|c| !c.is_whitespace()) {
        return None;
    }
    Some(Mention { start, query: before[start + 1..].to_owned() })
}

/// Who an @ can name: every other agent, those whose callsign starts with the query first, then
/// those whose callsign holds it.
pub fn mention_rows<'a>(agents: &'a [Agent], query: &str, own: &SessionId) -> Vec<&'a Agent> {
    let query = query.to_lowercase();
    let others = || agents.iter().filter(|agent| &agent.session != own);
    let starts = others().filter(|agent| agent.callsign.starts_with(&query));
    let holds = others().filter(|agent| !agent.callsign.starts_with(&query) && agent.callsign.contains(&query));
    starts.chain(holds).take(MENTION_ROWS).collect()
}

/// The draft with the @ finished, and the byte its caret goes to.
pub fn complete_mention(draft: &str, mention: &Mention, callsign: &str) -> (String, usize) {
    let inserted = format!("@{callsign} ");
    let end = mention.start + 1 + mention.query.len();
    let caret = mention.start + inserted.len();
    (format!("{}{inserted}{}", &draft[..mention.start], &draft[end..]), caret)
}

/// The byte a caret the webview counts in UTF-16 units stands at.
pub fn byte_of_caret(draft: &str, units: usize) -> usize {
    let mut counted = 0;
    for (at, c) in draft.char_indices() {
        if counted >= units {
            return at;
        }
        counted += c.len_utf16();
    }
    draft.len()
}

/// The webview's count of a caret at byte `at`.
pub fn caret_of_byte(draft: &str, at: usize) -> usize {
    draft.get(..at).map_or(0, |before| before.encode_utf16().count())
}

/// What the chat itself does, typed as `/` and a word.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Slash {
    Compact,
    Continue,
    Reload,
}

impl Slash {
    const ALL: [Slash; 3] = [Slash::Compact, Slash::Continue, Slash::Reload];

    pub fn typed(self) -> &'static str {
        match self {
            Slash::Compact => "/compact",
            Slash::Continue => "/continue",
            Slash::Reload => "/reload",
        }
    }

    pub fn does(self) -> &'static str {
        match self {
            Slash::Compact => "Compact the context",
            Slash::Continue => "Pick up the stopped turn",
            Slash::Reload => "Restart its program on this chat",
        }
    }
}

/// The commands a draft that is one `/` word could become; words past it are the person's own.
pub fn slash_rows(draft: &str) -> Vec<Slash> {
    if !draft.starts_with('/') || draft.contains(char::is_whitespace) {
        return Vec::new();
    }
    Slash::ALL.into_iter().filter(|slash| slash.typed().starts_with(draft)).collect()
}
