//! Named gates, which are locks (ported from `examples/stations/brian/lib/pr-gates.ts` and
//! `stations/prs/leases.ts`, 39699bf6d, 2d029d9d8): a gate the person or an agent sets on a PR by
//! name, open until a check of that name passes at the PR's head, or until a file it names is filed
//! on its setter's desk (D29). While one is open, each keep
//! puts the PR back to draft and turns auto-merge off if they drifted, no hand marks it ready, and
//! no hand but the person's merges it. A keep lifts a gate whose check passed and tells the session
//! that set it; the person lifts any gate (`pr.lift_gate`). A session replaces only a gate it set.
//! TS filed under the Workers state directory; here a file gate reads its setter's worktree, so one
//! whose setter has ended waits for the person.

use std::path::PathBuf;

use github::PrFacts;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tend_sdk::{Allowed, Answer, At, Cx, Done, Hand, RefusalKind};

use crate::verbs::{Scoped, hand_words, refused};

/// What lifts a gate.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Until {
    Check(String),
    /// A path relative to the setter's desk; only the file name may hold one `*`.
    File(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Lock {
    name: String,
    until: Until,
    by: Hand,
    at: At,
}

fn words(lock: &Lock) -> String {
    match &lock.until {
        Until::Check(check) => format!("{} (until its {check} check passes)", lock.name),
        Until::File(pattern) => format!("{} (until {pattern} is filed)", lock.name),
    }
}

fn met_words(until: &Until) -> String {
    match until {
        Until::Check(check) => format!("its {check} check passed"),
        Until::File(pattern) => format!("{pattern} was filed"),
    }
}

/// Why `until` names nothing a gate can wait on for the hand `by`.
fn until_refusal(cx: &Cx, until: &Until, by: &Hand) -> Option<String> {
    match until {
        Until::Check(check) => (check.is_empty() || check.chars().count() > 200).then(|| "a gate waits for a check named in at most 200 characters".to_owned()),
        Until::File(pattern) => {
            pattern_refusal(pattern).or_else(|| desk_of(cx, by).is_none().then(|| "a file gate waits on your desk, and you hold none".to_owned()))
        }
    }
}

fn pattern_refusal(pattern: &str) -> Option<String> {
    let parts: Vec<&str> = pattern.split('/').collect();
    let (name, folders) = parts.split_last()?;
    let unsafe_path = pattern.len() > 400 || parts.iter().any(|part| part.is_empty() || *part == "." || *part == "..");
    let unsafe_star = folders.iter().any(|part| part.contains('*')) || name.matches('*').count() > 1;
    (unsafe_path || unsafe_star).then(|| format!("{pattern:?} is no path in a working folder: only its file name may hold one *"))
}

/// The worktree of the session `by` names, as the roster has it now.
fn desk_of(cx: &Cx, by: &Hand) -> Option<PathBuf> {
    let Hand::Session(session) = by else { return None };
    cx.roster().get(session)?.worktree.clone()
}

/// Whether the desk of the hand that set the gate holds a file `pattern` names.
async fn filed(cx: &Cx, by: &Hand, pattern: &str) -> bool {
    let Some(desk) = desk_of(cx, by) else { return false };
    let (folder, name) = pattern.rsplit_once('/').unwrap_or(("", pattern));
    let Ok(listed) = cx.world().files.list(&desk.join(folder)).await else { return false };
    let named = |path: &PathBuf| path.file_name().and_then(|file| file.to_str()).is_some_and(|file| matches_name(file, name));
    listed.iter().any(named)
}

fn matches_name(file: &str, pattern: &str) -> bool {
    match pattern.split_once('*') {
        Some((head, tail)) => file.len() >= head.len() + tail.len() && file.starts_with(head) && file.ends_with(tail),
        None => file == pattern,
    }
}

async fn met(cx: &Cx, facts: &PrFacts, lock: &Lock) -> bool {
    match &lock.until {
        Until::Check(check) => facts.passed_checks.contains(check),
        Until::File(pattern) => filed(cx, &lock.by, pattern).await,
    }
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
pub(crate) fn persons(who: &Hand, checked: Option<&Allowed>) -> bool {
    *who == Hand::Person || checked.is_some_and(|allowed| allowed.by == Hand::Person)
}

/// `pr.set_gate`: gates the PR by `name` until `until` holds.
pub(crate) fn set(cx: &Cx, pr: &Scoped, name: &str, until: Until) -> Result<Done, Answer> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(refused(RefusalKind::Invalid, "a gate takes a name of at most 80 characters"));
    }
    let by = cx.caller().who.clone();
    if let Some(why) = until_refusal(cx, &until, &by) {
        return Err(refused(RefusalKind::Invalid, why));
    }
    let lock = Lock { name: name.to_owned(), until, by: by.clone(), at: cx.world().clock.wall() };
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
    let mut lifting = Vec::new();
    for lock in load(cx, pr) {
        if met(cx, facts, &lock).await {
            lifting.push(lock);
        }
    }
    let mut untold = Vec::new();
    if !lifting.is_empty() {
        let lifted = update(cx, pr, |locks| {
            locks.retain(|held| !lifting.contains(held));
            Ok(())
        });
        if lifted.is_ok() {
            for lock in &lifting {
                if let Hand::Session(setter) = &lock.by {
                    let body = format!(
                        "The {} gate on #{} lifted: {}. Tend no longer keeps #{} a draft for it.",
                        lock.name,
                        pr.number,
                        met_words(&lock.until),
                        pr.number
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
