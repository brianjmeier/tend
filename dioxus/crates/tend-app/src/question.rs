//! The app's one way to ask its page a question and await the answer.

use std::sync::atomic::{AtomicU64, Ordering};

use dioxus::document::{self, EvalError};
use serde::de::DeserializeOwned;

static ASKED: AtomicU64 = AtomicU64::new(0);

/// What the page answers `script`. Dioxus lets an eval's channel go as it answers, and once the page
/// collects it Rust drops the eval, so an answer not yet read is lost as `EvalError::Finished`: the
/// page holds the channel until the answer is read, then lets it go.
pub async fn ask<T: DeserializeOwned>(script: &str) -> Result<T, EvalError> {
    let question = ASKED.fetch_add(1, Ordering::Relaxed);
    let answered = document::eval(&format!("(window.tendHeld ??= new Map()).set({question}, dioxus);\n{script}")).join().await;
    document::eval(&format!("window.tendHeld?.delete({question});"));
    answered
}
