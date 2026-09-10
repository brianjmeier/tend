//! The one issue shape every native refusal takes: a static `code` the
//! renderer branches on and a static `message` it may show as written,
//! serialized `{ code, message }`. Eight modules each declared this struct;
//! this is their one home, and each module keeps only its constructors.
use serde::Serialize;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub code: &'static str,
    pub message: &'static str,
}

impl Issue {
    pub const fn new(code: &'static str, message: &'static str) -> Self {
        Self { code, message }
    }
}
