//! The report verbs: one per kind of work, each taking only the outcomes that work files.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::{At, Hand};

/// What a fix files.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FixOutcome {
    Pushed,
    Ready,
    Blocked,
    Question,
    Nothing,
    Failed,
}

/// What a review files.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReviewOutcome {
    Reviewed,
    /// It holds: `why` gives the reason and the findings, which go to the PR's Builder.
    Holds,
    Question,
    Nothing,
    Failed,
}

/// What a judgment files: its answer goes in `why`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum JudgmentOutcome {
    Answered,
    Question,
    Failed,
}

/// A report verb's input: `O` is the outcomes its work files, so any other is refused naming them.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReportIn<O> {
    pub(crate) pr: crate::PrRef,
    pub(crate) outcome: O,
    pub(crate) why: String,
}

/// The report a caller last filed on a PR.
#[derive(Serialize, Deserialize)]
pub(crate) struct Filed {
    pub(crate) by: Hand,
    pub(crate) outcome: Value,
    pub(crate) why: String,
    pub(crate) at: At,
}

pub(crate) fn outcomes(verb: &str) -> Value {
    match verb {
        "pr.report_fix" => json!(["pushed", "ready", "blocked", "question", "nothing", "failed"]),
        "pr.report_judgment" => json!(["answered", "question", "failed"]),
        _ => json!(["reviewed", "holds", "question", "nothing", "failed"]),
    }
}
