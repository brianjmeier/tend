//! The gate's checker: a check goes to the scarf whose rule wakes on the judge event, and waits
//! for the verdict its rule, or a reviewer after it, settles the check with.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use futures::FutureExt;
use futures::channel::oneshot;
use tend_sdk::{Answer, BoxFuture, Caller, CheckId, Checker, Done, Event, GatedCall, Hand, Outcome, Refusal, RefusalKind, Verdict};

use crate::host::Inner;
use crate::runs::lock;

#[derive(Default)]
pub(crate) struct Checks {
    waiting: BTreeMap<CheckId, oneshot::Sender<Verdict>>,
    // shortcut: every settled or given-up check is kept for the daemon's life, to answer a late verdict `Gone`; prune by age if it grows.
    ended: BTreeSet<CheckId>,
}

pub(crate) struct RuntimeChecker(pub(crate) Arc<Inner>);

impl Checker for RuntimeChecker {
    fn check(&self, call: GatedCall) -> BoxFuture<'_, Verdict> {
        self.0.check(call).boxed()
    }
}

/// Ends its check when the wait for it ends, settled or given up.
struct Waiting<'a> {
    inner: &'a Inner,
    check: CheckId,
}

impl Drop for Waiting<'_> {
    fn drop(&mut self) {
        let mut checks = lock(&self.inner.checks);
        checks.waiting.remove(&self.check);
        checks.ended.insert(self.check.clone());
    }
}

impl Inner {
    async fn check(self: &Arc<Self>, call: GatedCall) -> Verdict {
        let Some(judging) = self.rules.judging() else {
            return Verdict::Unavailable { why: "no scarf answers judge events".to_owned() };
        };
        let (tell, mut told) = oneshot::channel();
        lock(&self.checks).waiting.insert(call.check.clone(), tell);
        let _waiting = Waiting { inner: self, check: call.check.clone() };
        let judge = Caller { who: Hand::Tend, scarf: judging.clone(), garden: call.caller.garden.clone() };
        let ran = self.emit(&judge, Event::Judge(call)).await;
        let failed = ran.into_iter().find_map(|(rule, outcome)| match outcome {
            Outcome::Failed(refusal) => Some(format!("{rule} could not judge: {}", refusal.why)),
            Outcome::Settled | Outcome::Parked(_) => None,
        });
        match (told.try_recv(), failed) {
            (Ok(Some(verdict)), _) => verdict,
            (_, Some(why)) => Verdict::Unavailable { why },
            _ => told.await.unwrap_or_else(|_| Verdict::Unavailable { why: "the check ended with no verdict".to_owned() }),
        }
    }

    /// Hands `verdict` to the check waiting on it. A check nothing waits on is refused `Unknown`;
    /// one already settled or given up, `Gone`.
    pub(crate) fn settle(&self, check: &CheckId, verdict: Verdict) -> Answer {
        let mut checks = lock(&self.checks);
        if let Some(tell) = checks.waiting.remove(check) {
            checks.ended.insert(check.clone());
            let _ = tell.send(verdict);
            return Answer::Done(Done::new("settled", check.as_str()));
        }
        let (kind, why) = match checks.ended.contains(check) {
            true => (RefusalKind::Gone, format!("check {check} is already settled or given up")),
            false => (
                RefusalKind::Unknown { closest: checks.waiting.keys().take(3).map(|c| c.as_str().to_owned()).collect() },
                format!("no check {check} waits for a verdict"),
            ),
        };
        Answer::Refused(Refusal { kind, why })
    }
}
