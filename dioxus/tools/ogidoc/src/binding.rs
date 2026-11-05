//! What the toolset keeps for each Builder running Ogidoc, in its store: the session's name,
//! checkout and port, whether its server runs, what was drawn, the prompt last handed over and
//! the last one replied to, its open ask, its follower's monitor, and which board comment is which
//! Ogidoc thread. A reload keeps all of it, and a waiting prompt is neither lost nor handed twice.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tend_sdk::{Refusal, RefusalKind, SessionId, Store};

use crate::page::Standing;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Binding {
    pub name: String,
    pub checkout: PathBuf,
    pub port: u16,
    pub standing: Standing,
    /// Checks in a row the server did not answer.
    pub failures: u32,
    /// The page as last drawn, so only a change is drawn again.
    pub drawn: Option<String>,
    pub handed: Option<String>,
    pub replied: Option<String>,
    pub ask: Option<String>,
    pub monitor: Option<String>,
    pub links: Vec<Link>,
}

/// A board comment's thread and the Ogidoc thread it opened, with how much of Ogidoc's side the
/// board shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Link {
    pub thread: String,
    pub ogidoc: String,
    pub mirrored: usize,
    pub resolved: bool,
}

fn key(session: &SessionId) -> String {
    format!("session/{session}")
}

fn closed(_: tend_sdk::StoreFault) -> Refusal {
    Refusal { kind: RefusalKind::Gone, why: "the call ended before Ogidoc's record was written".to_owned() }
}

pub fn load(store: &dyn Store, session: &SessionId) -> Option<Binding> {
    store.get(&key(session)).and_then(|value| serde_json::from_value(value).ok())
}

/// Puts `binding` in place of whatever the session held.
///
/// # Errors
/// When the store no longer takes writes.
pub fn put(store: &dyn Store, session: &SessionId, binding: &Binding) -> Result<(), Refusal> {
    let value = serde_json::to_value(binding).map_err(|error| Refusal { kind: RefusalKind::Invalid, why: error.to_string() })?;
    store.put(&key(session), value).map_err(closed)
}

/// Forgets what was kept for the session.
///
/// # Errors
/// When the store no longer takes writes.
pub fn forget(store: &dyn Store, session: &SessionId) -> Result<(), Refusal> {
    store.remove(&key(session)).map_err(closed)
}

/// Changes the session's binding as it stands now, with no other write between, and answers what
/// `f` answered; none when the session holds no binding.
///
/// # Errors
/// When the store no longer takes writes.
pub fn change<T>(store: &dyn Store, session: &SessionId, mut f: impl FnMut(&mut Binding) -> T) -> Result<Option<T>, Refusal> {
    let mut answered = None;
    store
        .update(&key(session), &mut |value: &mut Option<Value>| {
            let Some(mut binding) = value.clone().and_then(|held| serde_json::from_value::<Binding>(held).ok()) else { return };
            answered = Some(f(&mut binding));
            *value = serde_json::to_value(&binding).ok();
        })
        .map_err(closed)?;
    Ok(answered)
}
