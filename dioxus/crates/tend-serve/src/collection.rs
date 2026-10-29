//! A collection that grows without bound (ended sessions, log groups, reports), served so that no
//! call answers it whole: every answer names the collection's revision, a caller that already holds
//! that revision is answered `unchanged`, and the items come a page at a time (R-359).

use serde::Deserialize;
use serde_json::{Value, json};

/// The most items one answer carries.
pub const PAGE: usize = 100;

/// What a list procedure serves. The root implements it over its own state.
pub trait Collection: Send + Sync + 'static {
    /// Moves whenever the collection changes.
    fn revision(&self) -> u64;
    /// At most `limit` items from position `from` on, each as the wire carries it.
    fn items(&self, from: usize, limit: usize) -> Vec<Value>;
}

/// What a caller asks: the revision it already holds, and where its next page starts.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Asked {
    #[serde(default)]
    revision: Option<u64>,
    #[serde(default)]
    from: Option<usize>,
}

/// `{revision, unchanged: true}` to a caller that holds the revision and asks for no page;
/// otherwise `{revision, items, next}`, `next` naming where the following page starts, or null.
pub(crate) fn answer(c: &impl Collection, body: &[u8]) -> Result<Value, serde_json::Error> {
    let asked = serde_json::from_slice::<Asked>(body)?;
    // The revision is read before the items, so a caller never holds a revision older than its items.
    let revision = c.revision();
    let Some(from) = asked.from.or_else(|| (asked.revision != Some(revision)).then_some(0)) else {
        return Ok(json!({ "revision": revision, "unchanged": true }));
    };
    let mut items = c.items(from, PAGE + 1);
    let next = (items.len() > PAGE).then_some(from + PAGE);
    items.truncate(PAGE);
    Ok(json!({ "revision": revision, "items": items, "next": next }))
}
