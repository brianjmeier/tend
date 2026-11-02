//! Named gates, which are locks (ported from `examples/stations/brian/lib/pr-gates.ts` and
//! `stations/prs/leases.ts`, 39699bf6d, 2d029d9d8): a gate the person or an agent sets on a PR by
//! name, open until a check of that name passes at the PR's head. While one is open, each keep
//! puts the PR back to draft and turns auto-merge off if they drifted, no hand marks it ready, and
//! no hand but the person's merges it. A keep lifts a gate whose check passed and tells the session
//! that set it; the person lifts any gate (`pr.lift_gate`). A session replaces only a gate it set.
//!
//! shortcut: TS also gated until a file under the Workers state directory was filed; Rust's agents
//! have no shared state directory, so only check gates are kept. Add file gates once D29 names one.

use github::PrFacts;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tend_sdk::{Allowed, Answer, At, Cx, Done, Hand, RefusalKind};

use crate::verbs::{Scoped, hand_words, refused};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Lock {
    name: String,
    check: String,
    by: Hand,
    at: At,
}

fn words(lock: &Lock) -> String {
    format!("{} (until its {} check passes)", lock.name, lock.check)
}

fn load(cx: &Cx, pr: &Scoped) -> Vec<Lock> {
    cx.store().get(&pr.key("gates")).and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default()
}

fn update<T>(cx: &Cx, pr: &Scoped, change: impl FnOnce(&mut Vec<Lock>) -> Result<T, Answer>) -> Result<T, Answer> {
    let mut change = Some(change);
    let mut answer = Err(refused(RefusalKind::Gone, "the gates could not be kept: the call ended"));
    let kept = cx.store().update(&pr.key("gates"), &mut |slot| {
        let Some(change) = change.take() else { return };
        let mut locks: Vec<Lock> = slot.clone().and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default();
        answer = change(&mut locks);
        if answer.is_ok() {
            *slot = (!locks.is_empty()).then(|| json!(locks));
        }
    });
    kept.map_err(|_| refused(RefusalKind::Gone, "the gates could not be kept: the call ended"))?;
    answer
}

/// The person's own hand, or a call the gate allowed on the person's word.
fn persons(who: &Hand, checked: Option<&Allowed>) -> bool {
    *who == Hand::Person || checked.is_some_and(|allowed| allowed.by == Hand::Person)
}

/// `pr.set_gate`: gates the PR by `name` until `check` passes at its head.
pub(crate) fn set(cx: &Cx, pr: &Scoped, name: &str, check: &str) -> Result<Done, Answer> {
    let (name, check) = (name.trim(), check.trim());
    if name.is_empty() || check.is_empty() || name.chars().count() > 80 || check.chars().count() > 200 {
        return Err(refused(RefusalKind::Invalid, "a gate takes a name of at most 80 characters and the check it waits for, at most 200"));
    }
    let by = cx.caller().who.clone();
    let lock = Lock { name: name.to_owned(), check: check.to_owned(), by: by.clone(), at: cx.world().clock.wall() };
    let person = persons(&by, cx.checked());
    update(cx, pr, |locks| {
        if let Some(held) = locks.iter().find(|held| held.name == lock.name).filter(|held| !person && held.by != by) {
            return Err(refused(
                RefusalKind::Denied,
                format!(
                    "#{}'s {} gate was set by {}: only they or the person replace it. Set a gate under another name, or ask the person",
                    pr.number,
                    held.name,
                    hand_words(&held.by)
                ),
            ));
        }
        locks.retain(|held| held.name != lock.name);
        locks.push(lock.clone());
        Ok(Done::new("gated", pr.number).with("gate", words(&lock)))
    })
}

/// `pr.lift_gate`: the person lifts the PR's gate `name`.
pub(crate) fn lift(cx: &Cx, pr: &Scoped, name: &str) -> Result<Done, Answer> {
    if !persons(&cx.caller().who, cx.checked()) {
        return Err(refused(RefusalKind::Denied, format!("only the person lifts a gate; an agent waiting on #{}'s {name} gate never lifts it", pr.number)));
    }
    update(cx, pr, |locks| {
        let before = locks.len();
        locks.retain(|held| held.name != name);
        if locks.len() == before {
            return Err(refused(
                RefusalKind::Unknown { closest: locks.iter().map(|held| held.name.clone()).collect() },
                format!("#{} has no gate named {name}", pr.number),
            ));
        }
        Ok(Done::new("lifted", name))
    })
}

/// Whether the PR has any gate, read from the store alone.
pub(crate) fn any(cx: &Cx, pr: &Scoped) -> bool {
    !load(cx, pr).is_empty()
}

/// Why a merge by `who` or any ready press is refused while a gate is open: none for the person's
/// merge.
pub(crate) fn refusal(cx: &Cx, pr: &Scoped, merge: bool) -> Option<String> {
    if merge && persons(&cx.caller().who, cx.checked()) {
        return None;
    }
    let open = load(cx, pr);
    let first = open.first()?;
    Some(format!(
        "#{} is gated by {}: it stays a draft with auto-merge off, and it does not merge, until then. The person can lift the gate with pr.lift_gate",
        pr.number,
        words(first)
    ))
}

/// Lifts each gate whose check passed at the head `facts` show, telling the session that set it,
/// and answers the gates still open, in words, with each setter it could not tell. A gate replaced
/// while this read ran is not lifted: one is lifted only as it was read, by name, time set and
/// check (2d029d9d8).
pub(crate) async fn kept(cx: &Cx, pr: &Scoped, facts: &PrFacts) -> (Vec<String>, Vec<String>) {
    let met: Vec<Lock> = load(cx, pr).into_iter().filter(|lock| facts.passed_checks.contains(&lock.check)).collect();
    let mut untold = Vec::new();
    if !met.is_empty() {
        let lifted = update(cx, pr, |locks| {
            locks.retain(|held| !met.contains(held));
            Ok(())
        });
        if lifted.is_ok() {
            for lock in &met {
                if let Hand::Session(setter) = &lock.by {
                    let body = format!(
                        "The {} gate on #{} lifted: its {} check passed. Tend no longer keeps #{} a draft for it.",
                        lock.name, pr.number, lock.check, pr.number
                    );
                    if let Answer::Refused(refusal) = cx.mail(setter.clone(), body).await {
                        untold.push(format!("the lifted {} gate was not told to {setter}: {}", lock.name, refusal.why));
                    }
                }
            }
        }
    }
    (load(cx, pr).iter().map(words).collect(), untold)
}
