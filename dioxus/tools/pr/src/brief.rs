//! The briefs PR work is sent with, rendered by whoever sends it: the Lander's fixes, reviews and
//! judgments, and a reviewer's held findings. They live beside the verbs because no scarf may
//! depend on the scarf that receives the work. Each names only tools its receiver picks, and the
//! receiver by its role, never a session.

use github::PrFacts;
use tend_sdk::{Brief, RoleName};

use crate::{ADR_LABEL, Owed, PrRef};

/// The role a PR's author works in: the Builder on the PR's row, which takes its self-review findings.
pub const BUILDER: RoleName = RoleName::from_static("builder");
/// The role what a PR owes goes to (review findings, red CI, a conflict): the garden's Fixer.
pub const FIXER: RoleName = RoleName::from_static("fixer");
/// The role a review goes to.
pub const REVIEWER: RoleName = RoleName::from_static("reviewer");
/// The role a read-only judgment goes to.
pub const SCOUT: RoleName = RoleName::from_static("scout");

const REBASE_RULE: &str = "Rebase or force-push only for a conflict, a stack promotion, a restack the Lander mails you or a rebase GitHub refused, never because the branch is behind its base. With nothing to change, file `nothing` with `pr.report_fix` and leave the head exactly as it is: no rebase, squash or push.";
const ADR_HELD: &str = "It carries the adr label, so every push waits for the person: commit locally and do not push. File `ready` with `pr.report_fix`, saying what the commit changes; push with `push` only after the person tells you `Push it.`";
const FIX_REPORT: &str = "File where the fix stands with `pr.report_fix`: `pushed`, `ready`, `blocked`, `question`, `nothing` or `failed`, and why.";
const HANDS_BACK: &str = "Change nothing: no commit, push, comment, review or merge. Hand your answer back with `pr.report_judgment`: `answered` with the answer in `why`, `question` when only the person can decide, `failed` when you could not finish.";

fn named(at: &PrRef, pr: &PrFacts) -> String {
    format!("PR {}#{} ({} → {}) at head {}", at.repo, at.number, pr.head_ref, pr.base_ref, pr.head.get(..12).unwrap_or(&pr.head))
}

fn adr(pr: &PrFacts) -> bool {
    pr.labels.iter().any(|label| label == ADR_LABEL)
}

fn lines(lines: impl IntoIterator<Item = String>) -> Brief {
    Brief::new(lines.into_iter().collect::<Vec<_>>().join("\n"))
}

/// What a PR owes, as a Fixer fixes it. On an approved PR `owes` keeps comments and threads in
/// follow-ups, so no line names them. A draft that owes only its conflict gets a rebase-only pass.
pub fn fix(at: &PrRef, pr: &PrFacts, owed: &Owed) -> Brief {
    let only_conflict = !owed.fix.is_empty() && owed.fix.iter().all(|owes| owes.id.starts_with("conflict:"));
    if pr.draft && only_conflict {
        return rebase_only(at, pr);
    }
    let rebase = owed.fix.iter().any(|owes| ["conflict:", "promotion:", "rebase-refused:"].iter().any(|kind| owes.id.starts_with(kind)));
    let feedback = owed.fix.iter().any(|owes| ["comment-review:", "comment:", "thread:"].iter().any(|kind| owes.id.starts_with(kind)));
    let mut said = vec![format!("Fix {}. Read it with `pr.view`, its checks with `pr.logs`.", named(at, pr)), REBASE_RULE.to_owned()];
    said.extend(owed.fix.iter().map(|owes| format!("- It owes: {}.", owes.reason)));
    if rebase {
        said.push(format!("Fetch {} and rebase onto it, resolving what conflicts.", pr.base_ref));
    }
    if feedback {
        said.push("Answer each review thread or comment you address with `pr.reply`.".to_owned());
    }
    said.push("Add a line to the PR's progress with `pr.progress` as each step starts and ends.".to_owned());
    said.push(if adr(pr) { ADR_HELD.to_owned() } else { "Push with `push`, then file `pushed`.".to_owned() });
    said.push(FIX_REPORT.to_owned());
    lines(said)
}

fn rebase_only(at: &PrRef, pr: &PrFacts) -> Brief {
    let push = if adr(pr) { ADR_HELD.to_owned() } else { "Push the rebased branch with `push`, then file `pushed`.".to_owned() };
    lines([
        format!("Fix {}: a rebase-only pass on a draft.", named(at, pr)),
        format!("GitHub reports it conflicts with {}: fetch it, rebase onto it, resolve the conflicts, and run the tests the rebase touched.", pr.base_ref),
        REBASE_RULE.to_owned(),
        push,
        "Do not address review threads or CI, and do not mark it ready: it stays a draft.".to_owned(),
        FIX_REPORT.to_owned(),
    ])
}

/// Which review a Reviewer is asked for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Round {
    /// The self-review, once, as the PR opens.
    Open,
    /// Again, over the diff since the head it last reviewed.
    Since(String),
}

/// A review: the Reviewer lands the PR or holds it with its reason, and its findings go to the
/// PR's Builder by role.
pub fn review(at: &PrRef, pr: &PrFacts, round: &Round) -> Brief {
    let ask = match round {
        Round::Open => format!("Review {}: its self-review, once, as it opens.", named(at, pr)),
        Round::Since(head) => format!("Review {} again: the diff since {head}.", named(at, pr)),
    };
    lines([
        ask,
        "Read it with `pr.view` and `pr.diff`, its checks with `pr.logs`, and what it owes and what keeps it from landing with `pr.owes` and `pr.gates`.".to_owned(),
        "Then land it or hold it with `pr.report_review`: `reviewed` when it may land; `holds` when it may not, with the reason it holds and each finding in `why`. Findings go straight to the Builder on this PR's row.".to_owned(),
        "File `question` when only the person can decide, `failed` when you could not finish.".to_owned(),
    ])
}

/// A read-only question a Scout answers and hands back.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Judgment {
    /// The named check failed: is that flaky, or real?
    Flaky { check: String },
    /// What follow-up work do the PR's approvals ask for beyond it?
    Followups,
    /// Does this standalone comment ask for work on the PR?
    Comment { id: String },
}

pub fn judge(at: &PrRef, pr: &PrFacts, judgment: &Judgment) -> Brief {
    let question = match judgment {
        Judgment::Flaky { check } => {
            format!("Answer one question about {}: is the failure of `{check}` flaky, or real? Read its log with `pr.logs`.", named(at, pr))
        }
        Judgment::Followups => format!(
            "Answer one question about {}: what follow-up work do its approvals ask for beyond it? File each follow-up with `tickets.file`; praise and changes already made are none.",
            named(at, pr)
        ),
        Judgment::Comment { id } => format!("Answer one question about {}: does comment {id} ask for work on it, or for none?", named(at, pr)),
    };
    lines([question, "Read the PR with `pr.view` and `pr.diff`.".to_owned(), HANDS_BACK.to_owned()])
}

/// The findings a Reviewer held a PR for, as its Builder fixes them: the findings come with the
/// work as the Reviewer's report.
pub fn findings(at: &PrRef) -> Brief {
    lines([
        format!("The Reviewer holds PR {}#{}: fix what its findings ask. They come with this work as its report.", at.repo, at.number),
        REBASE_RULE.to_owned(),
        "Answer each finding you address with `pr.reply`, push with `push`, then file `pushed`. On a PR with the adr label, commit, file `ready` and push only after the person tells you `Push it.`".to_owned(),
        FIX_REPORT.to_owned(),
    ])
}
