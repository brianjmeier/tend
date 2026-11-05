//! The Lander, the code Tendy that wears a garden's PR rules. Each tick it reads the open PRs of
//! every managed repository with PRs placed in its own garden (T3's `pr.placed`), one item at a
//! time, and acts on those placed PRs alone, and only on a trusted one (`pr::trusted`): keeps its
//! merge rules (T3's `pr.keep_rules`) and lands one that meets every gate and rule, in the person's
//! working hours; asks the Reviewer for its self-review once, as it opens; hands what it owes
//! (review findings, red CI, a conflict) to the garden's Fixer, once per set of obligations, while
//! self-review findings go from the Reviewer to the PR's Builder; and tells the Fixer fixing a
//! stacked PR to restack, bottom-up, once per head the PR below moves to. A Fixer that stalls on a
//! fix climbs the unblock ladder: a retry hands the fix again, a give-back lets the next tick hand
//! it afresh. A tick that could not read a repository with PRs placed here fails, naming each. Once
//! a PR it handed someone merges, by its own merge or any other hand's, it ends each resting session
//! it handed that PR to that holds no other; one closed unmerged is let go, ending no one.
//!
//! A PR whose fixes only answered review bots for `plan.bot_rounds` rounds in a row is paused for
//! bot findings (R-458): its next bot finding waits, under a Fix these press on the Lander's board,
//! until the person presses it. The pause holds across head moves and rounds owed to people, CI or a
//! conflict, which are still handed (R-473).

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use github::{Item, PrFacts, PullsQuery};
use pr::brief::{self, FIXER, REVIEWER, Round};
use pr::{FindQuery, MergeHow, Owed, PrRef, PrState, Rulings, Standing};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::wire::{ActionId, Control, Press, PressGlyph, RegionId, Stack, View, WorkState};
use tend_sdk::world::CommitId;
use tend_sdk::{
    Answer, BoxFuture, Brief, Cx, Event, EventKind, Hand, Outcome, Refusal, RefusalKind, RoleName, Rule, RuleId, SessionId, SettingDecl, SettingId, ToolId,
    Work,
};
use unblock::{Cleared, Holder, ItemId, Rung, StuckReason, WorkRef};

const REVIEWED: &str = "reviewed:";
const FIXING: &str = "fixing:";
const RESTACKED: &str = "restacked:";
const BOT_ROUNDS: &str = "bot-rounds:";
/// The PRs each session was handed by this Lander, by session: `handed:<session>`.
const HANDED: &str = "handed:";
const BOT_ROUND_LIMIT: SettingId = SettingId::from_static("plan.bot_rounds");
const FIX_THESE: ActionId = ActionId::from_static("fix-these");
const BUTTONS: RegionId = RegionId::from_static("buttons");

/// A PR's fix rounds in a row that only answered review bots, and whether they reached the limit:
/// a pause no head move or other round lifts, only the person's Fix these press.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BotRounds {
    rounds: u32,
    paused: bool,
}

/// The fix handed to a Fixer: what it owed, who it reached, at which head, with which brief.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Fixing {
    at: PrRef,
    owes: Vec<String>,
    session: Option<SessionId>,
    head: String,
    brief: String,
}

fn key(kind: &str, at: &PrRef) -> String {
    format!("{kind}{}#{}", at.repo, at.number)
}

fn why(answer: &Answer) -> String {
    match answer {
        Answer::Refused(refusal) => refusal.why.clone(),
        Answer::Queued(condition) => format!("it waits for {}", condition.waits_for),
        Answer::Done(_) => "it answered".to_owned(),
    }
}

fn named(at: &PrRef) -> String {
    format!("{}#{}", at.repo, at.number)
}

/// Each session this Lander handed a PR, with the store key that keeps what it holds.
fn handed_sessions(cx: &Cx) -> impl Iterator<Item = (String, SessionId)> {
    cx.store().keys().into_iter().filter_map(|key| {
        let session = SessionId::parse(key.strip_prefix(HANDED)?).ok()?;
        Some((key, session))
    })
}

fn handed_to(cx: &Cx, session: &SessionId) -> Vec<String> {
    cx.store().get(&format!("{HANDED}{session}")).and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default()
}

/// Hands work on `at` to `role` in the Lander's own garden, answering the session it reached, which
/// is kept as holding `at` until it merges.
async fn hand(cx: &Cx, role: RoleName, at: &PrRef, brief: Brief) -> Result<Option<SessionId>, String> {
    let work = Work { title: named(at), brief, report: None };
    let reached = match cx.hand_off(cx.caller().garden.clone(), role.clone(), work).await {
        Answer::Done(done) => done.fields().get("reached").and_then(|reached| SessionId::parse(reached.as_str()?).ok()),
        other => return Err(format!("{role} was not handed it: {}", why(&other))),
    };
    if let Some(session) = &reached {
        let mut holds = handed_to(cx, session);
        if !holds.contains(&named(at)) {
            holds.push(named(at));
            let _ = cx.store().put(&format!("{HANDED}{session}"), json!(holds));
        }
    }
    Ok(reached)
}

/// How a PR this Lander handed someone left the open PRs.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Left {
    Merged,
    Closed,
}

/// `at` left the open PRs: each session this Lander handed it to holds it no more. Once it `Merged`,
/// one that holds no other PR is ended while it rests (D11 lets the code Tendy that handed it work
/// end it); one still working is left to finish. One `Closed` unmerged ends no one.
async fn left(cx: &Cx, at: &PrRef, how: Left) {
    let pr = named(at);
    let holding = handed_sessions(cx).filter_map(|(key, session)| {
        let holds = handed_to(cx, &session);
        holds.contains(&pr).then(|| (key, session, holds.into_iter().filter(|held| *held != pr).collect::<Vec<_>>()))
    });
    for (key, session, rest) in holding.collect::<Vec<_>>() {
        match rest.is_empty() {
            false => drop(cx.store().put(&key, json!(rest))),
            true => {
                let _ = cx.store().remove(&key);
                if how == Left::Merged
                    && let Answer::Refused(refused) = cx.end(&session, format!("{pr} merged, and it holds no other PR")).await
                {
                    tracing::info!("lander: {pr}: {session} stays: {}", refused.why);
                }
            }
        }
    }
}

/// What holds the PR once T3 keeps its merge rules and named gates this tick, judged from the
/// facts and open PRs this tick read: its unmet rules, the person's hold, its open gates, or a keep
/// that failed.
async fn unmet_rules(cx: &Cx, at: &PrRef, pr: &PrFacts, open: &[u64]) -> Vec<String> {
    match pr::keep_rules(cx, at, Some((pr, open))).await {
        Ok(kept) => {
            for trouble in &kept.troubles {
                tracing::warn!("lander: {}#{}: merge rules: {trouble}", at.repo, at.number);
            }
            let hold = kept.held.then(|| "the person's Draft press holds it until their own Merge press".to_owned());
            kept.unmet.into_iter().chain(hold).chain(kept.gated.into_iter().map(|gate| format!("its gate {gate}"))).collect()
        }
        Err(answer) => vec![format!("its merge rules were not kept: {}", why(&answer))],
    }
}

fn bot_rounds(cx: &Cx, at: &PrRef) -> BotRounds {
    cx.store().get(&key(BOT_ROUNDS, at)).and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default()
}

/// What of `owed` goes to the Fixer this round, and the bot rounds it leaves: everything while
/// the PR is not paused, counting a round that only answers bots, and at `limit` such rounds the
/// pause, which keeps bot findings back until the person's press; while paused, what people, CI or a
/// conflict owe still goes, and counts nothing.
fn this_round(owed: Owed, before: BotRounds, limit: u32) -> (Owed, BotRounds) {
    let bot_only = !owed.fix.is_empty() && owed.fix.iter().all(|owes| owes.bot);
    let paused = before.paused || (bot_only && before.rounds >= limit);
    if paused {
        let fix = owed.fix.into_iter().filter(|owes| !owes.bot).collect();
        return (Owed { fix, ..owed }, BotRounds { paused, ..before });
    }
    let rounds = if bot_only { before.rounds + 1 } else { 0 };
    (owed, BotRounds { rounds, paused })
}

/// Draws a Fix these press for each PR whose bot findings wait for the person.
async fn draw_paused(cx: &Cx) {
    let presses = cx.store().keys().into_iter().filter_map(|kept| {
        let at = kept.strip_prefix(BOT_ROUNDS)?;
        let rounds: BotRounds = serde_json::from_value(cx.store().get(&kept)?).ok()?;
        let (repo, number) = at.rsplit_once('#')?;
        let input = json!({ "repo": repo, "number": number.parse::<u64>().ok()? });
        rounds.paused.then(|| View::Press(Press { label: format!("Fix these on {at}"), action: FIX_THESE, input, glyph: Some(PressGlyph::Play) }))
    });
    if let Answer::Refused(refused) = cx.draw(BUTTONS, View::Stack(Stack { items: presses.collect() })).await {
        tracing::warn!("lander: the Fix these presses were not drawn: {}", refused.why);
    }
}

/// The person's Fix these press: the PR's waiting bot findings go to the Fixer on the next tick,
/// and its bot rounds count from none again.
async fn fix_these(cx: &Cx, input: &Value, by: &Hand) -> Outcome {
    if *by != Hand::Person {
        return Outcome::Failed(Refusal { kind: RefusalKind::Denied, why: "Fix these is the person's press".to_owned() });
    }
    let Ok(at) = serde_json::from_value::<PrRef>(input.clone()) else {
        return Outcome::Failed(Refusal { kind: RefusalKind::Invalid, why: format!("Fix these names a PR as its repo and number, not {input}") });
    };
    let _ = cx.store().remove(&key(BOT_ROUNDS, &at));
    let _ = cx.store().remove(&key(FIXING, &at));
    draw_paused(cx).await;
    Outcome::Settled
}

/// What one PR's tick does; an error troubles this PR alone.
async fn tend_one(cx: &Cx, rulings: &Rulings, working: bool, at: PrRef, pr: &PrFacts, open: &[u64]) -> Result<(), String> {
    let held = unmet_rules(cx, &at, pr, open).await;
    if pr::gates(pr, rulings).land.is_empty() {
        return match (working, held.is_empty()) {
            (true, true) => {
                pr::merge(cx, &at, MergeHow::Squash).await.into_done().map_err(|answer| format!("it did not land: {}", why(&answer)))?;
                left(cx, &at, Left::Merged).await;
                Ok(())
            }
            (_, false) => Err(format!("its merge rules hold it: {}", held.join("; "))),
            (false, true) => Ok(()),
        };
    }
    if cx.store().get(&key(REVIEWED, &at)).is_none() {
        hand(cx, REVIEWER, &at, brief::review(&at, pr, &Round::Open)).await?;
        let _ = cx.store().put(&key(REVIEWED, &at), json!(&pr.head));
    }
    let limit = cx.setting::<u32>(&BOT_ROUND_LIMIT).map_err(|refusal| refusal.why)?;
    let before = bot_rounds(cx, &at);
    let (owed, after) = this_round(pr::owes(pr, &Standing::default(), rulings), before, limit);
    let owes: Vec<String> = owed.fix.iter().map(|owes| owes.id.clone()).collect();
    let handed: Option<Fixing> = cx.store().get(&key(FIXING, &at)).and_then(|kept| serde_json::from_value(kept).ok());
    if let Some(fixing) = handed.as_ref().filter(|fixing| fixing.head != pr.head) {
        unstuck(cx, &at, &fixing.head, &pr.head).await;
    }
    if after.paused && !before.paused {
        let _ = cx.store().put(&key(BOT_ROUNDS, &at), json!(after));
        draw_paused(cx).await;
    }
    if owes.is_empty() || handed.is_some_and(|handed| handed.owes == owes) {
        return Ok(());
    }
    let fix = brief::fix(&at, pr, &owed);
    let session = hand(cx, FIXER, &at, fix.clone()).await?;
    let _ = cx.store().put(&key(FIXING, &at), json!(Fixing { at: at.clone(), owes, session, head: pr.head.clone(), brief: fix.text }));
    let _ = cx.store().put(&key(BOT_ROUNDS, &at), json!(after));
    Ok(())
}

async fn land(cx: &Cx) -> Outcome {
    let rulings = match Rulings::read(cx) {
        Ok(rulings) => rulings,
        Err(answer) => return answer.into(),
    };
    let working = match tool_hours::now(cx).await {
        Ok(hours) => hours.working,
        Err(refusal) => return Outcome::Failed(refusal),
    };
    let mut unread = Vec::new();
    for repo in &rulings.repositories {
        if let Err(why) = land_repo(cx, &rulings, working, repo).await {
            unread.push(why);
        }
    }
    if unread.is_empty() { Outcome::Settled } else { Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: unread.join("; ") }) }
}

/// Tends the PRs of `repo` placed in the Lander's garden; one PR's trouble is logged and the rest
/// go on. Then each PR it handed someone that is no longer open is let go, as it merged or closed. A
/// repository whose placements or PRs could not be read answers why.
async fn land_repo(cx: &Cx, rulings: &Rulings, working: bool, repo: &str) -> Result<(), String> {
    let placed = pr::placed(cx, repo).await.map_err(|answer| format!("{repo}'s placements were not read: {}", why(&answer)))?;
    let open = match repo.split_once('/').filter(|_| !placed.is_empty()) {
        Some((owner, name)) => tend_placed(cx, rulings, working, repo, (owner, name), &placed).await?,
        None => Vec::new(),
    };
    let_go(cx, repo, &open).await;
    Ok(())
}

/// Tends the open PRs of `repo` placed in the Lander's garden, answering every PR open now, read or
/// not.
async fn tend_placed(cx: &Cx, rulings: &Rulings, working: bool, repo: &str, (owner, name): (&str, &str), placed: &[u64]) -> Result<Vec<u64>, String> {
    let query = PullsQuery { owner: owner.to_owned(), repo: name.to_owned() };
    let items = github::pulls(cx, query).await.map_err(|answer| format!("{repo} was not read: {}", why(&answer)))?;
    let mut read = Vec::new();
    let mut unread = Vec::new();
    for item in items {
        match item {
            Item::Read { facts, .. } => read.push(facts),
            Item::Failed { number, fault } => {
                tracing::warn!("lander: {repo}#{number} was skipped this tick: {fault}");
                unread.push(number);
            }
        }
    }
    let open: Vec<u64> = read.iter().map(|pr| pr.number).collect();
    for pr in read.iter().filter(|pr| placed.contains(&pr.number) && pr::trusted(pr)) {
        let at = PrRef { repo: repo.to_owned(), number: pr.number };
        if let Err(trouble) = tend_one(cx, rulings, working, at, pr, &open).await {
            tracing::warn!("lander: {repo}#{}: {trouble}", pr.number);
        }
    }
    restack(cx, repo, &read, placed).await;
    Ok(open.into_iter().chain(unread).collect())
}

/// The PRs of `repo` this Lander handed a session that are not among `open`, by number.
fn handed_gone(cx: &Cx, repo: &str, open: &[u64]) -> BTreeSet<u64> {
    let prefix = format!("{repo}#");
    handed_sessions(cx)
        .flat_map(|(_, session)| handed_to(cx, &session))
        .filter_map(|pr| pr.strip_prefix(&prefix)?.parse::<u64>().ok())
        .filter(|number| !open.contains(number))
        .collect()
}

/// Lets go of each PR of `repo` this Lander handed someone that is no longer open: a merge by any
/// hand, the person's press or GitHub's queue as much as its own, ends its resting holders as its
/// own merge does, and a PR closed unmerged ends no one. A read of the merged PRs that fails lets
/// go of nothing until the next tick.
async fn let_go(cx: &Cx, repo: &str, open: &[u64]) {
    let gone = handed_gone(cx, repo, open);
    if gone.is_empty() {
        return;
    }
    let query = FindQuery { repo: repo.to_owned(), state: PrState::Merged, head: None, base: None };
    let merged: Vec<u64> = match pr::find(cx, &query).await.into_done() {
        Ok(done) => done.fields().get("prs").and_then(Value::as_array).into_iter().flatten().filter_map(|pr| pr["number"].as_u64()).collect(),
        Err(answer) => {
            tracing::warn!("lander: {repo}'s merged PRs were not read: {}", why(&answer));
            return;
        }
    };
    for number in gone {
        let how = if merged.contains(&number) { Left::Merged } else { Left::Closed };
        left(cx, &PrRef { repo: repo.to_owned(), number }, how).await;
    }
}

/// How many PRs `pr` is stacked on, counting down to one on no open PR's branch.
fn depth(pr: &PrFacts, below: &BTreeMap<&str, &PrFacts>) -> usize {
    let mut at = pr;
    let mut depth = 0;
    while let Some(next) = below.get(at.base_ref.as_str()).filter(|_| depth < below.len()) {
        at = next;
        depth += 1;
    }
    depth
}

/// Tells the Fixer fixing each placed stacked PR when the PR below it moved, lowest first, once
/// per head, among trusted PRs only, so a fork's branch name never joins a stack. A Fixer that is
/// gone drops its fix, so the next tick hands it afresh; the rest of the pass goes on.
async fn restack(cx: &Cx, repo: &str, prs: &[PrFacts], placed: &[u64]) {
    let trusted: Vec<&PrFacts> = prs.iter().filter(|pr| pr::trusted(pr)).collect();
    let by_branch: BTreeMap<&str, &PrFacts> = trusted.iter().map(|pr| (pr.head_ref.as_str(), *pr)).collect();
    let mut stacked: Vec<(&PrFacts, &PrFacts)> =
        trusted.iter().filter(|pr| placed.contains(&pr.number)).filter_map(|pr| Some((*pr, *by_branch.get(pr.base_ref.as_str())?))).collect();
    stacked.sort_by_key(|(upper, _)| depth(upper, &by_branch));
    for (upper, lower) in stacked {
        let at = PrRef { repo: repo.to_owned(), number: upper.number };
        let told = key(RESTACKED, &at);
        let seen = cx.store().get(&told);
        if seen.is_none() || seen == Some(json!(lower.head)) {
            let _ = cx.store().put(&told, json!(lower.head));
            continue;
        }
        let fixing: Option<Fixing> = cx.store().get(&key(FIXING, &at)).and_then(|kept| serde_json::from_value(kept).ok());
        let Some(session) = fixing.and_then(|fixing| fixing.session) else { continue };
        let body = format!("PR {repo}#{} moved to {}: rebase {repo}#{} onto it.", lower.number, lower.head, upper.number);
        match cx.mail(session.clone(), body).await {
            Answer::Done(_) => {
                let _ = cx.store().put(&told, json!(lower.head));
            }
            Answer::Refused(Refusal { kind: RefusalKind::Gone | RefusalKind::Unknown { .. }, why }) => {
                tracing::warn!("lander: {repo}#{}: {session} is gone ({why}); its fix is dropped", upper.number);
                let _ = cx.store().remove(&key(FIXING, &at));
            }
            other => tracing::warn!("lander: {repo}#{}: the restack was not told: {}", upper.number, why(&other)),
        }
    }
}

/// The fix of `at` moved past the head it was handed at, so its stall climb ends and the ladder
/// withdraws its ask, if it raised one, naming the move (UPK-194).
async fn unstuck(cx: &Cx, at: &PrRef, from: &str, to: &str) {
    let (Ok(item), Ok(head)) = (ItemId::parse(&named(at)), CommitId::parse(to)) else { return };
    if let Err(answer) = unblock::clear(cx, &WorkRef { item, head, holder: None }, StuckReason::Stalled, Cleared::Unstuck).await {
        tracing::warn!("lander: {}#{}: the stall from {from} was not cleared: {}", at.repo, at.number, why(&answer));
    }
}

/// A Fixer working a fix stalled: one rung of the unblock ladder. A Fixer the daemon stopped
/// waits for its revive and climbs nothing (KI-8).
async fn progress(cx: &Cx, session: SessionId, state: WorkState) -> Outcome {
    let WorkState::Stalled { silent_for } = state else { return Outcome::Settled };
    let held = cx.store().keys().into_iter().filter(|key| key.starts_with(FIXING)).find_map(|key| {
        let fixing: Fixing = serde_json::from_value(cx.store().get(&key)?).ok()?;
        (fixing.session.as_ref() == Some(&session)).then_some((key, fixing))
    });
    let Some((kept, fixing)) = held else { return Outcome::Settled };
    let (Ok(item), Ok(head)) = (ItemId::parse(kept.trim_start_matches(FIXING)), CommitId::parse(&fixing.head)) else { return Outcome::Settled };
    let now = cx.world().clock.wall();
    let idle_since = now.checked_sub(silent_for).unwrap_or(now);
    let holder = Holder { session, running: false, reported: false, open_ask: false, parked: false, idle_since, briefed_at: head.clone() };
    let rung = match unblock::step(cx, &WorkRef { item: item.clone(), head, holder: Some(holder) }, StuckReason::Stalled).await {
        Ok(rung) => rung,
        Err(answer) => return answer.into(),
    };
    match rung {
        Rung::Retry { .. } => match hand(cx, FIXER, &fixing.at, Brief::new(fixing.brief.clone())).await {
            Ok(session) => {
                let _ = cx.store().put(&kept, json!(Fixing { session, ..fixing }));
            }
            Err(trouble) => tracing::warn!("lander: {item}: the retry was not handed on: {trouble}"),
        },
        Rung::GiveBack => {
            let _ = cx.store().remove(&kept);
        }
        _ => {}
    }
    Outcome::Settled
}

#[derive(Clone, Copy)]
enum Which {
    Land,
    Progress,
    FixThese,
}

struct LanderRule(Which);

impl Rule for LanderRule {
    fn id(&self) -> RuleId {
        RuleId::from_static(match self.0 {
            Which::Land => "lander.land",
            Which::Progress => "lander.progress",
            Which::FixThese => "lander.fix-these",
        })
    }

    fn wakes_on(&self) -> &[EventKind] {
        match self.0 {
            Which::Land => &[EventKind::Tick],
            Which::Progress => &[EventKind::SessionChanged],
            Which::FixThese => &[EventKind::Pressed],
        }
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            match (self.0, event) {
                (Which::Land, Event::Tick { .. }) => land(cx).await,
                (Which::Progress, Event::SessionChanged { session, state }) => progress(cx, session, state).await,
                (Which::FixThese, Event::Pressed { action, input, by }) if action == FIX_THESE => fix_these(cx, &input, &by).await,
                (Which::FixThese, Event::Pressed { action, .. }) => Outcome::Failed(Refusal {
                    kind: RefusalKind::Unknown { closest: vec![FIX_THESE.to_string()] },
                    why: format!("the Lander has no press {action}"),
                }),
                _ => Outcome::Settled,
            }
        })
    }
}

const TOOLS: [ToolId; 10] = [
    ToolId::from_static("hours.now"),
    ToolId::from_static("github.pulls"),
    ToolId::from_static("pr.find"),
    ToolId::from_static("pr.placed"),
    ToolId::from_static("pr.merge"),
    ToolId::from_static("pr.gates"),
    ToolId::from_static("pr.owes"),
    ToolId::from_static("pr.keep_rules"),
    ToolId::from_static("unblock.step"),
    ToolId::from_static("unblock.clear"),
];

/// What landing adds to the garden's rules: its tools, its rules and its one setting.
pub(crate) fn parts() -> (Vec<ToolId>, Vec<Arc<dyn Rule>>, SettingDecl) {
    let rules: Vec<Arc<dyn Rule>> = vec![Arc::new(LanderRule(Which::Land)), Arc::new(LanderRule(Which::Progress)), Arc::new(LanderRule(Which::FixThese))];
    let bot_rounds =
        super::setting(BOT_ROUND_LIMIT, "Fix rounds in a row that only answer review bots before the fixer waits for your Fix these", json!(3), Control::Json);
    (TOOLS.to_vec(), rules, bot_rounds)
}
