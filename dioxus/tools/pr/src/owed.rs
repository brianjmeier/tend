//! What a PR owes and whether it may land: pure functions over what GitHub showed, what the lane
//! working it knows, and the rulings.

use github::{Association, Ci, Mergeable, PrFacts, Review, ReviewState};
use serde::{Deserialize, Serialize};

use crate::Rulings;

/// What the lane working a PR knows that GitHub does not show.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Standing {
    /// The stack promotion the PR waits on, once the PR below it merged: its occurrence.
    #[serde(default)]
    pub promotion: Option<String>,
    /// GitHub refused to rebase the PR at its current head.
    #[serde(default)]
    pub rebase_refused: bool,
    /// The person asked for a fix.
    #[serde(default)]
    pub fix_asked: bool,
}

/// One thing a PR owes, under an id that stays the same until what it names changes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Obligation {
    pub id: String,
    pub reason: String,
    /// It is a review bot's finding, so a fixer that only answers bots can be held (R-458).
    pub bot: bool,
}

/// What a PR owes a fixer, and the feedback an outside approval sends to follow-ups instead.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Owed {
    pub fix: Vec<Obligation>,
    pub followups: Vec<Obligation>,
}

/// One condition a PR does not meet yet.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Gate {
    Approval,
    ChangesRequested,
    Ci,
    Conflict,
    Draft,
    Stacked,
    Adr,
    /// Its reviews, their dismissals or Tend's own login were not read whole.
    Unread,
}

impl Gate {
    pub fn words(self) -> &'static str {
        match self {
            Gate::Unread => "its reviews and dismissals were not read whole, so none of them is trusted",
            Gate::Approval => "it has no approval of its head from anyone but its author and Tend",
            Gate::ChangesRequested => "changes are requested and no later approval or person's dismissal cleared them",
            Gate::Ci => "its CI is not green",
            Gate::Conflict => "it conflicts with its base",
            Gate::Draft => "it is a draft",
            Gate::Stacked => "it is stacked on another PR, so it stays a draft until that one lands",
            Gate::Adr => "it carries the adr label, which only the person readies or merges",
        }
    }
}

/// What a PR does not meet yet to land, and to leave draft. Empty means it may.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GateReport {
    pub land: Vec<Gate>,
    pub ready: Vec<Gate>,
}

/// The label that makes a PR an ADR.
pub const ADR_LABEL: &str = "adr";

/// Whether `review`'s author counts as a reviewer of `pr`: anyone but its author, a bot only when
/// the rulings name it a review bot.
fn counts(pr: &PrFacts, rulings: &Rulings, by: &github::Author) -> bool {
    by.login != pr.author.login && (!by.bot || rulings.review_bots.contains(&by.login))
}

/// Each reviewer's standing opinion: their last approval, change request or dismissal.
fn opinions<'a>(pr: &'a PrFacts, rulings: &Rulings) -> Vec<&'a Review> {
    let mut latest: Vec<&Review> = Vec::new();
    let opinion = |review: &&Review| matches!(review.state, ReviewState::Approved | ReviewState::ChangesRequested | ReviewState::Dismissed);
    for review in pr.reviews.iter().filter(opinion).filter(|review| counts(pr, rulings, &review.by)) {
        latest.retain(|kept| kept.by.login != review.by.login);
        latest.push(review);
    }
    latest
}

fn at_head(pr: &PrFacts, review: &Review) -> bool {
    review.head.as_deref() == Some(pr.head.as_str())
}

/// An approval standing from someone other than the PR's author, never a bot's.
pub(crate) fn approved(pr: &PrFacts, rulings: &Rulings) -> bool {
    opinions(pr, rulings).iter().any(|review| review.state == ReviewState::Approved && !review.by.bot)
}

/// Who approves the PR's head: anyone but its author, never a bot or Tend's own login.
pub(crate) fn approvers_at_head(pr: &PrFacts, rulings: &Rulings) -> Vec<String> {
    let approves = |review: &&Review| review.state == ReviewState::Approved && !review.by.bot && !pr.tends(&review.by) && at_head(pr, review);
    opinions(pr, rulings).into_iter().filter(approves).map(|review| review.by.login.clone()).collect()
}

/// A change request stands, whatever head it was made on, until its reviewer approves later or a
/// person dismisses it. A dismissed review whose dismissal was not read stands as one.
fn change_request_stands(pr: &PrFacts, rulings: &Rulings) -> bool {
    opinions(pr, rulings).iter().any(|review| match review.state {
        ReviewState::ChangesRequested => true,
        ReviewState::Dismissed => {
            !pr.dismissed_by_person(&review.id) && pr.dismissal(&review.id).is_none_or(|dismissal| dismissal.was == ReviewState::ChangesRequested)
        }
        _ => false,
    })
}

fn change_requests<'a>(pr: &'a PrFacts, rulings: &Rulings) -> Vec<&'a Review> {
    opinions(pr, rulings).into_iter().filter(|review| review.state == ReviewState::ChangesRequested && at_head(pr, review)).collect()
}

fn obligation(id: String, reason: impl Into<String>) -> Obligation {
    Obligation { id, reason: reason.into(), bot: false }
}

fn bots(owed: Obligation, bot: bool) -> Obligation {
    Obligation { bot, ..owed }
}

/// What `pr` owes. While someone other than its author approves it, its commented reviews,
/// standalone comments and threads go to follow-ups; change requests, red CI, a conflict, a
/// promotion, a refused rebase and an asked fix still owe. A draft that conflicts, neither promoted
/// nor asked to fix, owes only its conflict. A bot's standalone comment never owes.
pub fn owes(pr: &PrFacts, standing: &Standing, rulings: &Rulings) -> Owed {
    let conflict = (pr.mergeable == Mergeable::Conflicting).then(|| obligation(format!("conflict:{}", pr.base_head), "conflict with base"));
    if pr.draft && conflict.is_some() && standing.promotion.is_none() && !standing.fix_asked {
        return Owed { fix: conflict.into_iter().collect(), followups: Vec::new() };
    }
    let mut fix: Vec<Obligation> = standing.promotion.iter().map(|at| obligation(format!("promotion:{at}"), "stack rebase")).collect();
    fix.extend(conflict);
    if pr.ci == Some(Ci::Red) {
        fix.push(obligation(format!("ci:{}", pr.head), "failing CI"));
    }
    fix.extend(change_requests(pr, rulings).into_iter().map(|review| bots(obligation(format!("change:{}", review.id), "changes requested"), review.by.bot)));
    if standing.rebase_refused {
        fix.push(obligation(format!("rebase-refused:{}", pr.head), "GitHub could not rebase it"));
    }
    if standing.fix_asked {
        fix.push(obligation(format!("asked:{}", pr.head), "the person asked for a fix"));
    }
    let verdict_after = |index: usize, review: &Review| {
        pr.reviews[index + 1..].iter().any(|later| later.by.login == review.by.login && at_head(pr, later) && later.state != ReviewState::Commented)
    };
    let commented = pr.reviews.iter().enumerate().filter(|(index, review)| {
        review.state == ReviewState::Commented && at_head(pr, review) && counts(pr, rulings, &review.by) && !verdict_after(*index, review)
    });
    let mut feedback: Vec<Obligation> =
        commented.map(|(_, review)| bots(obligation(format!("comment-review:{}", review.id), "review comments to address"), review.by.bot)).collect();
    let standalone = pr.comments.iter().filter(|comment| !comment.by.bot && comment.by.login != pr.author.login);
    feedback.extend(standalone.map(|comment| obligation(format!("comment:{}", comment.id), format!("a comment from @{} may be a review", comment.by.login))));
    let threads = pr.threads.iter().filter(|thread| !thread.resolved && counts(pr, rulings, &thread.opened_by));
    feedback.extend(threads.map(|thread| bots(obligation(format!("thread:{}", thread.id), "thread awaits author"), thread.opened_by.bot)));
    match approved(pr, rulings) {
        true => Owed { fix, followups: feedback },
        false => {
            fix.extend(feedback);
            Owed { fix, followups: Vec::new() }
        }
    }
}

/// Whether `pr` may reach an agent: it comes from the repository itself, never a fork, and GitHub
/// names its author the repository's owner, a member or a collaborator.
pub fn trusted(pr: &PrFacts) -> bool {
    !pr.fork && matches!(pr.association, Association::Owner | Association::Member | Association::Collaborator)
}

/// What `pr` does not meet yet to land, and to leave draft. A stacked PR stays a draft; an ADR is
/// readied and merged only by the person. Tend's own approvals and dismissals never count, and
/// reviews not read whole are not trusted.
pub fn gates(pr: &PrFacts, rulings: &Rulings) -> GateReport {
    let stacked = pr.base_ref != rulings.trunk;
    let adr = pr.labels.iter().any(|label| label == ADR_LABEL);
    let green = pr.ci == Some(Ci::Green);
    let land = [
        (approvers_at_head(pr, rulings).is_empty(), Gate::Approval),
        (change_request_stands(pr, rulings), Gate::ChangesRequested),
        (!green, Gate::Ci),
        (pr.mergeable == Mergeable::Conflicting, Gate::Conflict),
        (pr.draft, Gate::Draft),
        (stacked, Gate::Stacked),
        (adr, Gate::Adr),
        (!pr.whole, Gate::Unread),
    ];
    let ready = [(stacked, Gate::Stacked), (!green, Gate::Ci), (adr, Gate::Adr)];
    let unmet = |gates: &[(bool, Gate)]| gates.iter().filter(|(unmet, _)| *unmet).map(|(_, gate)| *gate).collect();
    GateReport { land: unmet(&land), ready: unmet(&ready) }
}
