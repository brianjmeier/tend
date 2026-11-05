//! A read the checker judges only after its call stopped waiting runs then, and its answer is
//! mailed to the session that made it, so it never has to make the same call again (R-452). Late
//! outcomes for one session wait while another of its late reads is still being decided, at most
//! `WINDOW` after the first, and go as one mail.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use tend_sdk::{Allowed, Answer, Call, Caller, CheckId, Hand, SessionId, Verb, Verdict};

use crate::automations::Origin;
use crate::host::Inner;

/// What a read still being decided answers: its answer comes by mail.
pub(crate) const WAITS_BY_MAIL: &str = "This call only reads and has not been judged yet, so it did not run. It is not refused: once the checker allows it, Tend runs it and mails you its answer. Do not make it again.";

/// The longest a late outcome waits for the session's other late reads before it is mailed.
pub(crate) const WINDOW: Duration = Duration::from_mins(1);

/// The most characters of a late read's answer a mail carries.
pub(crate) const ANSWER_MAX: usize = 4000;

/// The late outcomes of one session not mailed yet, and how many of its late reads are still being
/// decided.
#[derive(Default)]
struct Batch {
    deciding: usize,
    lines: Vec<String>,
    armed: bool,
}

#[derive(Default)]
pub(crate) struct Batches(Mutex<HashMap<SessionId, Batch>>);

impl Batches {
    fn lock(&self) -> MutexGuard<'_, HashMap<SessionId, Batch>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn label(call: &Call) -> String {
    format!("{} {}", call.tool, call.input)
}

fn cut(text: String) -> String {
    let count = text.chars().count();
    match count > ANSWER_MAX {
        true => format!("{}… ({} more characters left out)", text.chars().take(ANSWER_MAX).collect::<String>(), count - ANSWER_MAX),
        false => text,
    }
}

/// Waits for `check`'s verdict, runs `call` when it is an allow, and has the outcome mailed.
pub(crate) fn run_when_allowed(inner: Arc<Inner>, session: SessionId, check: CheckId, caller: Caller, call: Call, origin: Origin) {
    inner.late.lock().entry(session.clone()).or_default().deciding += 1;
    tokio::spawn(async move {
        let what = label(&call);
        let line = match inner.ports.judge.late(&check).await {
            Some(Verdict::Allow { reason, by, words }) => {
                let answer = inner.run_allowed(caller.clone(), call, Allowed { reason, by, words }, origin).await;
                let answer = serde_json::to_string(&answer).unwrap_or_else(|error| format!("its answer could not be written out: {error}"));
                format!("The checker allowed `{what}` after your call stopped waiting; here is its answer:\n{}", cut(answer))
            }
            Some(Verdict::Refuse { reason, .. }) => format!("The checker refused `{what}` after your call stopped waiting: {reason}"),
            Some(Verdict::Unavailable { why }) => format!("`{what}` could not be judged after your call stopped waiting: {why}"),
            None => format!("`{what}` was not judged in time to run: the person spoke since, or its check ended. Make it again if you still need it."),
        };
        outcome(inner, session, caller, line);
    });
}

/// One late outcome for `session`: mailed with the others once none is still being decided, or
/// `WINDOW` after the first.
fn outcome(inner: Arc<Inner>, session: SessionId, caller: Caller, line: String) {
    let (ready, arm) = {
        let mut batches = inner.late.lock();
        let batch = batches.entry(session.clone()).or_default();
        batch.deciding = batch.deciding.saturating_sub(1);
        batch.lines.push(line);
        let arm = !batch.armed && batch.deciding > 0;
        batch.armed |= arm;
        let ready = (batch.deciding == 0).then(|| std::mem::take(&mut batch.lines));
        (ready, arm)
    };
    if arm {
        let (inner, session, caller) = (inner.clone(), session.clone(), caller.clone());
        tokio::spawn(async move {
            inner.world.timers.sleep_until(inner.world.clock.now() + WINDOW).await;
            let lines = {
                let mut batches = inner.late.lock();
                let batch = batches.entry(session.clone()).or_default();
                batch.armed = false;
                std::mem::take(&mut batch.lines)
            };
            mail(&inner, session, caller, lines).await;
        });
    }
    if let Some(lines) = ready {
        tokio::spawn(async move { mail(&inner, session, caller, lines).await });
    }
}

async fn mail(inner: &Inner, to: SessionId, caller: Caller, lines: Vec<String>) {
    if lines.is_empty() {
        return;
    }
    let tend = Caller { who: Hand::Tend, ..caller };
    if let Answer::Refused(refusal) = inner.ports.verbs.act(&tend, Verb::Mail { to: to.clone(), body: lines.join("\n\n") }).await {
        tracing::warn!(session = %to, why = %refusal.why, "a late read's answer was not mailed");
    }
}
