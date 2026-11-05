//! A holder resting with work outside a PR: files no commit holds, commits on no remote, or a pushed
//! branch ahead of its base with no open PR. The first rest with it wakes the holder once to open
//! the PR or say why not; resting again with it asks the person once, and the ask is withdrawn once
//! the checkout reads clean (R-450). Its checkout is read through the repository port
//! (`Cx::checkout`), never by running git in it, once per rest and on each tick while the person is
//! asked.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::wire::{AskOption, Question, Wait};
use tend_sdk::{Answer, Ask, AskId, Asker, At, Cx, Refusal, RefusalKind, SessionId, WorkState};

const KEY: &str = "rested:";

/// What the store keeps of a holder that rested with work outside a PR.
#[derive(Serialize, Deserialize)]
struct Rested {
    what: String,
    ask: Option<AskId>,
}

fn key(session: &SessionId) -> String {
    format!("{KEY}{session}")
}

fn unreachable(why: String) -> Refusal {
    Refusal { kind: RefusalKind::Unreachable, why }
}

/// `owner/name` of a GitHub remote's address.
fn repository(remote: &str) -> Option<String> {
    let path = remote.strip_prefix("git@github.com:").or_else(|| remote.split_once("github.com/").map(|(_, path)| path))?;
    let path = path.trim_end_matches('/').trim_end_matches(".git");
    (path.split('/').count() == 2).then(|| path.to_owned())
}

fn counted(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// The work in `session`'s checkout no PR holds, in words; none when there is none.
async fn outside(cx: &Cx, session: &SessionId) -> Result<Option<String>, Refusal> {
    let checkout = cx.checkout(session).await?;
    let mut what = Vec::new();
    if checkout.changed {
        what.push("changes no commit holds".to_owned());
    }
    if checkout.unpushed > 0 {
        what.push(format!("{} on no remote", counted(checkout.unpushed, "commit", "commits")));
    }
    let repo = repository(&checkout.remote).filter(|_| what.is_empty() && checkout.ahead > 0);
    if let Some(repo) = repo {
        let branch = checkout.branch.as_str();
        let found = cx.call(&tend_sdk::ToolId::from_static("pr.find"), json!({ "repo": repo, "state": "open", "head": branch })).await;
        let prs = match found {
            Answer::Done(done) => done.fields().get("prs").and_then(Value::as_array).map_or(0, Vec::len),
            Answer::Refused(refused) => return Err(refused),
            Answer::Queued(_) => return Ok(None),
        };
        if prs == 0 {
            what.push(format!("{branch} pushed {} ahead of its base with no open PR", counted(checkout.ahead, "commit", "commits")));
        }
    }
    Ok((!what.is_empty()).then(|| what.join(", ")))
}

fn ask_of(session: &SessionId, callsign: &str, what: &str, from: Asker, id: AskId, at: At) -> Ask {
    let option = |label: &str, consequence: &str| AskOption { label: label.to_owned(), consequence: consequence.to_owned(), lean: false, whole: None };
    Ask {
        id,
        from,
        context: format!("{callsign} ({session}) rested twice with {what}. It was asked once to open the PR or say why not."),
        questions: vec![Question {
            question: format!("{callsign} rested with work outside a PR: {what}. What happens to it?"),
            options: vec![
                option("Open it", "Look at its checkout and tell it what to do with the work."),
                option("Leave it", "The work stays where it is; this question goes until it changes."),
            ],
        }],
        wait: Wait::Assumption("The work stays where it is until you answer.".to_owned()),
        raised_at: at,
        answer_by: at.checked_add(jiff::SignedDuration::from_hours(24)).unwrap_or(at),
    }
}

fn kept(cx: &Cx, session: &SessionId) -> Option<Rested> {
    cx.store().get(&key(session)).and_then(|kept| serde_json::from_value(kept).ok())
}

fn keep(cx: &Cx, session: &SessionId, rested: &Rested) -> Result<(), Refusal> {
    cx.store().put(&key(session), json!(rested)).map_err(|fault| unreachable(format!("the plan could not keep {session}'s rest: {fault:?}")))
}

/// Lets go of what was kept for `session`, withdrawing its ask.
async fn clear(cx: &Cx, session: &SessionId, why: &str) -> Result<(), Refusal> {
    if let Some(ask) = kept(cx, session).and_then(|rested| rested.ask) {
        let _ = cx.withdraw(&ask, why.to_owned()).await;
    }
    cx.store().remove(&key(session)).map_err(|fault| unreachable(format!("the plan could not let go of {session}'s rest: {fault:?}")))
}

/// `session`, which holds cells, rested or changed: reads its checkout when it rests.
pub(crate) async fn changed(cx: &Cx, session: &SessionId, state: &WorkState) -> Result<(), Refusal> {
    let entry = cx.roster().get(session).cloned();
    let (Some(entry), WorkState::Idle) = (entry, state) else {
        return match state {
            WorkState::Done { .. } => clear(cx, session, "its holder is done").await,
            _ => Ok(()),
        };
    };
    if entry.worktree.is_none() {
        return Ok(());
    }
    let Some(what) = outside(cx, session).await? else {
        return clear(cx, session, "its checkout holds no work outside a PR now").await;
    };
    match kept(cx, session) {
        None => {
            let body = format!("You rested with {what}. Open the PR (or commit and push first), or reply with why this work should not become a PR.");
            if let Answer::Refused(refused) = cx.mail(session.clone(), body).await {
                return Err(refused);
            }
            keep(cx, session, &Rested { what, ask: None })
        }
        Some(Rested { ask: None, .. }) => {
            let Some(from) = Asker::of(&cx.caller().who) else { return Ok(()) };
            let id = AskId::parse(format!("ask:{}", cx.world().ids.mint())).map_err(|error| unreachable(error.to_string()))?;
            if let Answer::Refused(refused) = cx.ask(ask_of(session, &entry.callsign, &what, from, id.clone(), cx.world().clock.wall())).await {
                return Err(refused);
            }
            keep(cx, session, &Rested { what, ask: Some(id) })
        }
        Some(Rested { ask: Some(_), .. }) => Ok(()),
    }
}

/// Each holder the person was asked about is read again; a clean checkout, or a holder gone,
/// withdraws its ask.
pub(crate) async fn reread(cx: &Cx) -> Result<(), Refusal> {
    let roster = cx.roster();
    let kept_for = cx.store().keys().into_iter().filter_map(|key| key.strip_prefix(KEY)?.parse::<SessionId>().ok());
    let asked: Vec<SessionId> = kept_for.filter(|session| kept(cx, session).is_some_and(|rested| rested.ask.is_some())).collect();
    for session in asked {
        match roster.get(&session).and_then(|entry| entry.worktree.as_ref()) {
            None => clear(cx, &session, "its holder has gone").await?,
            Some(_) if outside(cx, &session).await?.is_none() => clear(cx, &session, "its checkout holds no work outside a PR now").await?,
            Some(_) => {}
        }
    }
    Ok(())
}
