//! Merge rules: what must hold before a PR merges, beyond its gates (ported from
//! `examples/stations/brian/lib/merge-rules.ts` and `stations/prs/merge-rules.ts`, eeb329f39,
//! 53bec6d78). The rules live in the toolset's store per PR. Each keep judges them at the PR's
//! head: one banner block at the top of its body, the `tend/merge-rules` commit status, auto-merge
//! off and an approved PR back to draft while a rule is unmet, and ready and auto-merge again once
//! every rule holds. `pr.merge` and `pr.edit`'s ready refuse while a rule is unmet at the head read
//! from GitHub at the press, the person's press included. The person's Draft press holds the PR
//! (aa5d442f5): no keep readies it or turns auto-merge on again, and no hand but theirs merges it
//! or marks it ready, until their own Merge press.

use std::collections::BTreeMap;

use github::{Client, PrFacts};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::world::Method;
use tend_sdk::{Answer, At, Cx, Done, Hand, RefusalKind};

use crate::owed::{approved, approvers_at_head};
use crate::verbs::{DRAFT, READY, Scoped, facts, graphql, hand_words, refused, rest};
use crate::{Rulings, gates, locks};

/// The commit status a keep posts at the PR's head.
pub const MERGE_RULES_CHECK: &str = "tend/merge-rules";
pub(crate) const RULE_KINDS: &str = "after: #<pr>, preview, testRecord, approvals: <n>, note: <text>";
const BANNER_START: &str = "<!-- tend:merge-rules -->";
const BANNER_END: &str = "<!-- /tend:merge-rules -->";
const STATUS_AT_MOST: usize = 140;
const NOTE_AT_MOST: usize = 200;
const AUTO_OFF: &str = "mutation($id: ID!) { disablePullRequestAutoMerge(input: { pullRequestId: $id }) { clientMutationId } }";
const AUTO_ON: &str = "mutation($id: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH }) { clientMutationId } }";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Rule {
    After { pr: u64 },
    Preview,
    TestRecord,
    Approvals { count: usize },
    Note { text: String },
}

/// The rules a keep records proof of: a preview round or a test record at the head.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProofKind {
    Preview,
    TestRecord,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Set {
    rule: Rule,
    by: Hand,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Proof {
    kind: ProofKind,
    head: String,
    link: String,
    by: Hand,
    at: At,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum State {
    Pending,
    Success,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Posted {
    head: String,
    state: State,
    description: String,
}

/// One PR's rules, their proofs and what the last keep judged and wrote.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Book {
    rules: Vec<Set>,
    proofs: Vec<Proof>,
    unmet: Vec<String>,
    /// The head the last keep judged; at-head rules count unmet at any other.
    judged_at: Option<String>,
    /// Tend put the PR back to draft for its rules.
    drafted: bool,
    /// Tend turned auto-merge off for its rules, so turns it on again once they hold.
    requeue: bool,
    notice: Option<String>,
    status: Option<Posted>,
}

enum Before {
    Open,
    Merged(String),
    Closed,
    Unknown,
}

struct Judged {
    rule: Rule,
    met: bool,
    by: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Write {
    Draft,
    Ready,
    AutoMergeOff,
    AutoMergeOn,
}

impl ProofKind {
    fn verb(self) -> &'static str {
        match self {
            ProofKind::Preview => "passed",
            ProofKind::TestRecord => "posted",
        }
    }
}

impl Write {
    fn words(self) -> &'static str {
        match self {
            Write::Draft => "draft",
            Write::Ready => "ready",
            Write::AutoMergeOff => "auto-merge off",
            Write::AutoMergeOn => "auto-merge on",
        }
    }
}

fn short(head: &str) -> &str {
    head.get(..7).unwrap_or(head)
}

fn is_plain(text: &str) -> bool {
    !text.contains(['\r', '\n', '<', '>'])
}

fn at_head(rule: &Rule) -> bool {
    matches!(rule, Rule::Preview | Rule::TestRecord | Rule::Approvals { .. })
}

fn parse(text: &str, by: &Hand) -> Result<Set, String> {
    let (name, value) = text.split_once(':').unwrap_or((text, ""));
    let value = value.trim();
    let rule = match name.trim() {
        "after" => Rule::After {
            pr: value
                .trim_start_matches('#')
                .parse()
                .ok()
                .filter(|pr| *pr > 0)
                .ok_or_else(|| format!("{text:?} names no pull request: write after: #<pr>, like after: #4107"))?,
        },
        "preview" => Rule::Preview,
        "testRecord" => Rule::TestRecord,
        "approvals" => Rule::Approvals {
            count: value
                .trim_end_matches("at head")
                .trim()
                .parse()
                .ok()
                .filter(|count| *count > 0)
                .ok_or_else(|| format!("{text:?} counts no approvals: write approvals: <n>, like approvals: 2"))?,
        },
        "note" if !value.is_empty() => {
            if !is_plain(value) || value.chars().count() > NOTE_AT_MOST {
                return Err(format!("a note is one line of at most {NOTE_AT_MOST} characters, without <, > or a line break"));
            }
            Rule::Note { text: value.to_owned() }
        }
        _ => return Err(format!("{text:?} is not a merge rule: write one of {RULE_KINDS}")),
    };
    Ok(Set { rule, by: by.clone() })
}

fn what(rule: &Rule) -> String {
    match rule {
        Rule::After { pr } => format!("Merges after #{pr}"),
        Rule::Preview => "A preview round passed at this head".to_owned(),
        Rule::TestRecord => "A test record posted at this head".to_owned(),
        Rule::Approvals { count } => format!("{count} approvals at this head"),
        Rule::Note { text } => format!("The person clears: {text}"),
    }
}

fn unmet_words(rule: &Rule) -> String {
    let what = what(rule);
    match rule {
        Rule::Note { .. } => what,
        _ => what.chars().next().map(|first| first.to_lowercase().chain(what.chars().skip(1)).collect()).unwrap_or_default(),
    }
}

fn union(mut kept: Vec<String>, more: impl IntoIterator<Item = String>) -> Vec<String> {
    for each in more {
        if !kept.contains(&each) {
            kept.push(each);
        }
    }
    kept
}

/// `book` with `next` as its rules. Only the person or whoever set a rule removes it; only the
/// person clears a note. A rule added counts unmet until a keep judges it.
fn with_rules(book: &Book, next: Vec<Set>, by: &Hand) -> Result<Book, String> {
    let removed: Vec<&Set> = book.rules.iter().filter(|kept| !next.iter().any(|set| set.rule == kept.rule)).collect();
    if *by != Hand::Person {
        for set in &removed {
            match &set.rule {
                Rule::Note { text } => return Err(format!("only the person clears a note: {text}")),
                rule if set.by != *by => {
                    return Err(format!(
                        "only the person or whoever set it removes {}; {} set it. Keep it in rules, or ask the person",
                        unmet_words(rule),
                        hand_words(&set.by)
                    ));
                }
                _ => {}
            }
        }
    }
    let mut rules: Vec<Set> = Vec::new();
    for set in next {
        if !rules.iter().any(|kept| kept.rule == set.rule) {
            rules.push(book.rules.iter().find(|kept| kept.rule == set.rule).cloned().unwrap_or(set));
        }
    }
    let added: Vec<String> = rules.iter().filter(|set| !book.rules.iter().any(|kept| kept.rule == set.rule)).map(|set| unmet_words(&set.rule)).collect();
    let judged_at = if added.is_empty() && removed.is_empty() { book.judged_at.clone() } else { None };
    Ok(Book { unmet: union(book.unmet.clone(), added), judged_at, rules, ..book.clone() })
}

fn with_proof(book: &Book, proof: Proof) -> Result<Book, String> {
    let (rule, name) = match proof.kind {
        ProofKind::Preview => (Rule::Preview, "preview"),
        ProofKind::TestRecord => (Rule::TestRecord, "testRecord"),
    };
    if !book.rules.iter().any(|set| set.rule == rule) {
        return Err(format!("there is no {name} rule to meet; set it with pr.merge_rules first"));
    }
    let mut proofs: Vec<Proof> = book.proofs.iter().filter(|held| held.kind != proof.kind).cloned().collect();
    proofs.push(proof);
    Ok(Book { proofs, judged_at: None, ..book.clone() })
}

fn judged(book: &Book, head: &str, approvers: &[String], before: &BTreeMap<u64, Before>) -> Vec<Judged> {
    let proved = |kind: ProofKind| match book.proofs.iter().find(|held| held.kind == kind) {
        Some(proof) if proof.head == head => (true, format!("[{}]({})", short(&proof.head), proof.link)),
        Some(proof) => (false, format!("last {} at {}; the head is {}", kind.verb(), short(&proof.head), short(head))),
        None => (false, format!("none at {}", short(head))),
    };
    let judge = |set: &Set| {
        let (met, by) = match &set.rule {
            Rule::After { pr } => match before.get(pr).unwrap_or(&Before::Unknown) {
                Before::Merged(at) => (true, format!("#{pr} merged at {}", short(at))),
                Before::Open => (false, format!("#{pr} is open")),
                Before::Closed => (false, format!("#{pr} closed without merging")),
                Before::Unknown => (false, format!("#{pr} is not read yet")),
            },
            Rule::Approvals { count } if approvers.len() >= *count => (true, approvers.join(", ")),
            Rule::Approvals { .. } if approvers.is_empty() => (false, format!("none yet at {}", short(head))),
            Rule::Approvals { count } => (false, format!("{} of {count}: {}", approvers.len(), approvers.join(", "))),
            Rule::Note { .. } => (false, "not cleared".to_owned()),
            Rule::Preview => proved(ProofKind::Preview),
            Rule::TestRecord => proved(ProofKind::TestRecord),
        };
        Judged { rule: set.rule.clone(), met, by }
    };
    book.rules.iter().map(judge).collect()
}

fn unmet_of(judged: &[Judged]) -> Vec<String> {
    judged.iter().filter(|each| !each.met).map(|each| unmet_words(&each.rule)).collect()
}

/// What a keep writes for `judged` and the book it leaves: while a rule is unmet, auto-merge off
/// (to turn on again later) and an approved PR back to draft; once every rule holds, the draft Tend
/// made ready again and auto-merge on again.
fn lifecycle(book: &Book, judged: &[Judged], pr: &PrFacts, approved: bool) -> (Vec<Write>, Book) {
    let unmet = unmet_of(judged);
    let approved = judged.iter().find(|each| matches!(each.rule, Rule::Approvals { .. })).map_or(approved, |each| each.met);
    let mut writes = Vec::new();
    let mut next = Book { unmet: unmet.clone(), judged_at: Some(pr.head.clone()), ..book.clone() };
    if unmet.is_empty() {
        if pr.draft && book.drafted {
            writes.push(Write::Ready);
        }
        if book.requeue && !pr.auto_merge {
            writes.push(Write::AutoMergeOn);
        }
        let notice = if book.requeue { None } else { book.notice.clone() };
        return (writes, Book { drafted: false, requeue: false, notice, ..next });
    }
    if pr.auto_merge {
        writes.push(Write::AutoMergeOff);
        let verb = if unmet.len() == 1 { "is" } else { "are" };
        next.requeue = true;
        next.notice = Some(format!("Auto-merge turned off at {}: {} {verb} unmet.", short(&pr.head), unmet.join("; ")));
    }
    if approved && !pr.draft {
        writes.push(Write::Draft);
        next.drafted = true;
    }
    if !approved && pr.draft && book.drafted {
        writes.push(Write::Ready);
        next.drafted = false;
    }
    (writes, next)
}

/// `next` with what `write` would have changed put back, after it failed or a gate kept it.
fn undone(next: Book, before: &Book, write: Write) -> Book {
    match write {
        Write::AutoMergeOff => Book { requeue: before.requeue, notice: before.notice.clone(), ..next },
        Write::AutoMergeOn => Book { requeue: true, notice: before.notice.clone(), ..next },
        Write::Draft | Write::Ready => Book { drafted: before.drafted, ..next },
    }
}

fn banner(judged: &[Judged], notice: Option<&str>) -> Option<String> {
    if judged.is_empty() {
        return None;
    }
    let lines = judged.iter().map(|each| format!("- [{}] {}: {}", if each.met { "x" } else { " " }, what(&each.rule), each.by));
    let notice = notice.map(|notice| format!("> {notice}"));
    let all: Vec<String> = [BANNER_START.to_owned(), "**Before this merges** · kept by Tend".to_owned()]
        .into_iter()
        .chain(lines)
        .chain(notice)
        .chain([BANNER_END.to_owned()])
        .collect();
    Some(all.join("\n"))
}

/// `body` with its one banner block replaced by `banner`, or removed, or `banner` put first.
fn with_banner(body: &str, banner: Option<&str>) -> String {
    let block = body.find(BANNER_START).and_then(|start| body[start..].find(BANNER_END).map(|end| (start, start + end + BANNER_END.len())));
    let Some((start, end)) = block else {
        return match banner {
            None => body.to_owned(),
            Some(banner) if body.is_empty() => banner.to_owned(),
            Some(banner) => format!("{banner}\n\n{body}"),
        };
    };
    let rest = &body[end..];
    let rest = rest.strip_prefix("\n\n").or_else(|| rest.strip_prefix('\n')).unwrap_or(rest);
    let banner = banner.map(|banner| format!("{banner}\n\n")).unwrap_or_default();
    format!("{}{banner}{rest}", &body[..start])
}

fn status(judged: &[Judged]) -> (State, String) {
    if judged.is_empty() {
        return (State::Success, "No merge rules".to_owned());
    }
    let unmet = unmet_of(judged);
    if unmet.is_empty() {
        return (State::Success, "Every merge rule holds".to_owned());
    }
    let description = format!("Unmet: {}", unmet.join("; "));
    let cut = description.chars().count() > STATUS_AT_MOST;
    (State::Pending, if cut { format!("{}…", description.chars().take(STATUS_AT_MOST - 1).collect::<String>()) } else { description })
}

/// Why `number` may not merge or switch auto-merge on at `head`: the rules the last keep found
/// unmet, and every at-head rule while no keep has judged `head`.
fn refusal(number: u64, book: &Book, head: &str) -> Option<String> {
    let stale = book.rules.iter().filter(|set| book.judged_at.as_deref() != Some(head) && at_head(&set.rule)).map(|set| unmet_words(&set.rule));
    let unmet = union(book.unmet.clone(), stale);
    (!unmet.is_empty()).then(|| {
        format!(
            "#{number} has unmet merge rules, so it does not merge and auto-merge stays off: {}. They head its description; Tend marks it ready once every rule holds",
            unmet.join("; ")
        )
    })
}

/// Whether the person's Draft press holds the PR until their own Merge press.
fn held(cx: &Cx, pr: &Scoped) -> bool {
    cx.store().get(&pr.key("held")).is_some()
}

/// Records or lifts the person's hold on the PR.
pub(crate) fn hold(cx: &Cx, pr: &Scoped, on: bool) -> Result<(), Answer> {
    let key = pr.key("held");
    let kept = if on { cx.store().put(&key, json!(true)) } else { cx.store().remove(&key).map(drop) };
    kept.map_err(|_| refused(RefusalKind::Gone, "the person's hold could not be kept: the call ended"))
}

/// Why `who`'s merge or ready press is refused while the person holds the PR.
pub(crate) fn hold_refusal(cx: &Cx, pr: &Scoped, who: &Hand) -> Option<String> {
    (*who != Hand::Person && held(cx, pr))
        .then(|| format!("the person holds #{}: their Draft press keeps it from merging or leaving draft until their own Merge press", pr.number))
}

fn load(cx: &Cx, pr: &Scoped) -> Option<Book> {
    cx.store().get(&pr.key("rules")).and_then(|kept| serde_json::from_value(kept).ok())
}

/// Changes the PR's book in one store update: `change` answers the book to keep, none to forget it.
fn updated(cx: &Cx, pr: &Scoped, change: impl FnOnce(Option<Book>) -> Result<Option<Book>, Answer>) -> Result<Option<Book>, Answer> {
    let gone = || refused(RefusalKind::Gone, "the merge rules could not be kept: the call ended");
    let mut change = Some(change);
    let mut answer = Err(gone());
    cx.store()
        .update(&pr.key("rules"), &mut |slot| {
            let Some(change) = change.take() else { return };
            answer = change(slot.clone().and_then(|kept| serde_json::from_value(kept).ok()));
            if let Ok(next) = &answer {
                *slot = next.as_ref().map(|book| json!(book));
            }
        })
        .map_err(|_| gone())?;
    answer
}

/// The person's Auto merge press: writes what `facts` do not show yet, and a keep no longer turns
/// it on again for them.
pub(crate) async fn press_auto_merge(cx: &Cx, client: &Client, pr: &Scoped, facts: &PrFacts, on: bool) -> Result<(), Answer> {
    if facts.auto_merge != on {
        written(client, &facts.id, if on { Write::AutoMergeOn } else { Write::AutoMergeOff }).await?;
    }
    updated(cx, pr, |book| Ok(book.map(|book| Book { requeue: false, ..book }))).map(drop)
}

/// Why `pr.merge` refuses `pr` at the head it read now, for its rules.
pub(crate) fn merge_refusal(cx: &Cx, pr: &Scoped, head: &str) -> Option<String> {
    load(cx, pr).and_then(|book| refusal(pr.number, &book, head))
}

/// Why `pr.edit` keeps `pr` a draft at `head`: Tend holds it a draft while a rule is unmet.
pub(crate) fn ready_refusal(cx: &Cx, pr: &Scoped, head: &str) -> Option<String> {
    load(cx, pr).filter(|book| book.drafted && !book.unmet.is_empty()).and_then(|book| refusal(pr.number, &book, head))
}

fn view(pr: &Scoped, book: &Book) -> Done {
    let rules: Vec<Value> = book.rules.iter().map(|set| json!({ "rule": unmet_words(&set.rule), "setBy": hand_words(&set.by) })).collect();
    Done::new("pr", pr.number).with("rules", rules).with("unmet", json!(book.unmet)).with("proofs", json!(book.proofs)).with("notice", json!(book.notice))
}

/// `pr.merge_rules`: replaces the PR's rules, then keeps them at once.
pub(crate) async fn set(cx: &Cx, rulings: &Rulings, client: &Client, pr: &Scoped, texts: &[String]) -> Result<Done, Answer> {
    let by = cx.caller().who.clone();
    let next = texts.iter().map(|text| parse(text.trim(), &by)).collect::<Result<Vec<Set>, String>>().map_err(|why| refused(RefusalKind::Invalid, why))?;
    updated(cx, pr, |book| with_rules(&book.unwrap_or_default(), next, &by).map(Some).map_err(|why| refused(RefusalKind::Denied, why)))?;
    kept_now(cx, rulings, client, pr).await
}

/// `pr.rule_met`: records a preview round or test record at the PR's head as GitHub shows it now.
pub(crate) async fn met(cx: &Cx, rulings: &Rulings, client: &Client, pr: &Scoped, kind: ProofKind, link: &str) -> Result<Done, Answer> {
    let prefix = format!("https://github.com/{}/{}/pull/{}", pr.owner, pr.name, pr.number);
    if !link.starts_with(&prefix) || !is_plain(link) || link.contains(|c: char| c.is_whitespace() || c == '(' || c == ')') {
        return Err(refused(
            RefusalKind::Invalid,
            format!("the link must point into #{}, like {prefix}#issuecomment-123: the comment that records it", pr.number),
        ));
    }
    let head = facts(client, pr).await?.head;
    let proof = Proof { kind, head, link: link.to_owned(), by: cx.caller().who.clone(), at: cx.world().clock.wall() };
    updated(cx, pr, |book| with_proof(&book.unwrap_or_default(), proof).map(Some).map_err(|why| refused(RefusalKind::Invalid, why)))?;
    kept_now(cx, rulings, client, pr).await
}

/// Keeps the PR's rules at once, answering them as kept; a keep that failed is said, and the next
/// keep judges them.
async fn kept_now(cx: &Cx, rulings: &Rulings, client: &Client, pr: &Scoped) -> Result<Done, Answer> {
    let kept = keep(cx, rulings, client, pr, None).await;
    let done = view(pr, &load(cx, pr).unwrap_or_default());
    Ok(match kept {
        Ok(_) => done,
        Err(answer) => done.with("keptLater", format!("the next keep judges them: {answer:?}")),
    })
}

/// Where the PR `number` stands; a merged one is remembered, so it is read once.
async fn before(cx: &Cx, client: &Client, pr: &Scoped, number: u64) -> Before {
    let merged = format!("merged:{}/{}#{number}", pr.owner, pr.name);
    if let Some(head) = cx.store().get(&merged).and_then(|head| head.as_str().map(str::to_owned)) {
        return Before::Merged(head);
    }
    match rest(client, Method::Get, &pr.path(&format!("/pulls/{number}")), None).await {
        Ok(read) if read["merged"] == true => {
            let head = read["head"]["sha"].as_str().unwrap_or_default().to_owned();
            let _ = cx.store().put(&merged, json!(head));
            Before::Merged(head)
        }
        Ok(read) if read["state"] == "open" => Before::Open,
        Ok(read) if read["state"] == "closed" => Before::Closed,
        _ => Before::Unknown,
    }
}

async fn written(client: &Client, id: &str, write: Write) -> Result<(), Answer> {
    let mutation = match write {
        Write::Draft => DRAFT,
        Write::Ready => READY,
        Write::AutoMergeOff => AUTO_OFF,
        Write::AutoMergeOn => AUTO_ON,
    };
    graphql(client, mutation, json!({ "id": id })).await.map(drop)
}

async fn bannered(client: &Client, pr: &Scoped, banner: Option<&str>) -> Result<(), Answer> {
    let read = rest(client, Method::Get, &pr.pull(""), None).await?;
    let body = read["body"].as_str().unwrap_or_default();
    let next = with_banner(body, banner);
    if next != body {
        rest(client, Method::Patch, &pr.pull(""), Some(json!({ "body": next }))).await?;
    }
    Ok(())
}

/// What the caller already read this tick: the PR's facts and the open PRs of its repository, so a
/// keep judges from them instead of reading them again.
pub(crate) struct Seen {
    pub(crate) facts: PrFacts,
    pub(crate) open: Vec<u64>,
}

impl Seen {
    /// Trusted only from Tend's own code (the Lander's rule run, as Tend or a code Tendy), for this
    /// PR at a head it names; an agent's facts are never judged, so it cannot forge an approval, a
    /// passed check or a head to lift a rule or a gate, or post a status on another commit.
    fn trusted(self, cx: &Cx, pr: &Scoped) -> Option<Seen> {
        let ours = matches!(cx.caller().who, Hand::Tend | Hand::Tendy(_));
        (ours && !self.facts.head.is_empty() && self.facts.number == pr.number).then_some(self)
    }
}

/// `pr.keep_rules`: judges the PR's rules at its head now and writes what they ask, answering what
/// is unmet, what could not be written and whether the person holds it. A PR without rules reads
/// and writes nothing.
pub(crate) async fn keep(cx: &Cx, rulings: &Rulings, client: &Client, pr: &Scoped, seen: Option<Seen>) -> Result<Done, Answer> {
    let held = held(cx, pr);
    let book = load(cx, pr);
    if book.is_none() && !locks::any(cx, pr) {
        return Ok(Done::new("unmet", json!([])).with("held", held));
    }
    let (facts, open) = match seen.and_then(|seen| seen.trusted(cx, pr)) {
        Some(Seen { facts, open }) => (facts, open),
        None => (facts(client, pr).await?, Vec::new()),
    };
    let (locked, untold) = locks::kept(cx, pr, &facts).await;
    let drift = |writes: &[Write]| {
        let draft = (!facts.draft).then_some(Write::Draft);
        let auto_off = facts.auto_merge.then_some(Write::AutoMergeOff);
        let fixes: Vec<Write> = [draft, auto_off].into_iter().flatten().filter(|write| !locked.is_empty() && !writes.contains(write)).collect();
        fixes
    };
    let Some(book) = book else {
        let mut wrote = Vec::new();
        let mut troubles = untold;
        for write in drift(&[]) {
            match written(client, &facts.id, write).await {
                Ok(()) => wrote.push(write.words()),
                Err(answer) => troubles.push(format!("{}: {answer:?}", write.words())),
            }
        }
        return Ok(Done::new("unmet", json!([])).with("wrote", json!(wrote)).with("troubles", json!(troubles)).with("held", held).with("gated", json!(locked)));
    };
    let mut read = BTreeMap::new();
    for set in &book.rules {
        if let Rule::After { pr: number } = set.rule {
            let at = if open.contains(&number) { Before::Open } else { before(cx, client, pr, number).await };
            read.insert(number, at);
        }
    }
    let judged = judged(&book, &facts.head, &approvers_at_head(&facts, rulings), &read);
    let unmet = unmet_of(&judged);
    let (mut writes, mut kept) = lifecycle(&book, &judged, &facts, approved(&facts, rulings));
    writes.extend(drift(&writes));
    let mut troubles = untold;
    let mut wrote = Vec::new();
    let gated = gates(&facts, rulings).ready;
    for write in writes {
        if (held || !locked.is_empty()) && matches!(write, Write::Ready | Write::AutoMergeOn) {
            kept = undone(kept, &book, write);
            continue;
        }
        let outcome = match write == Write::Ready && !gated.is_empty() {
            true => Err(format!("its gates keep it a draft: {}", gated.iter().map(|gate| gate.words()).collect::<Vec<_>>().join("; "))),
            false => written(client, &facts.id, write).await.map_err(|answer| format!("{answer:?}")),
        };
        match outcome {
            Ok(()) => wrote.push(write.words()),
            Err(why) => {
                troubles.push(format!("{}: {why}", write.words()));
                kept = undone(kept, &book, write);
            }
        }
    }
    if let Err(answer) = bannered(client, pr, banner(&judged, kept.notice.as_deref()).as_deref()).await {
        troubles.push(format!("the banner: {answer:?}"));
    }
    let (state, description) = status(&judged);
    let posted = Posted { head: facts.head.clone(), state, description };
    if kept.status.as_ref() != Some(&posted) {
        let body = json!({ "state": posted.state, "context": MERGE_RULES_CHECK, "description": posted.description });
        match rest(client, Method::Post, &pr.path(&format!("/statuses/{}", facts.head)), Some(body)).await {
            Ok(_) => kept.status = Some(posted),
            Err(answer) => troubles.push(format!("the {MERGE_RULES_CHECK} status: {answer:?}")),
        }
    }
    let done_with = judged.is_empty() && kept.status.as_ref().is_some_and(|posted| posted.state == State::Success) && !kept.drafted && !kept.requeue;
    kept_since(cx, pr, &book, (!done_with).then_some(kept))?;
    Ok(Done::new("unmet", json!(unmet)).with("wrote", json!(wrote)).with("troubles", json!(troubles)).with("held", held).with("gated", json!(locked)))
}

/// Stores `kept`, unless the rules or proofs changed while it was judged: then their new rules and
/// proofs stay, unjudged.
fn kept_since(cx: &Cx, pr: &Scoped, judged: &Book, kept: Option<Book>) -> Result<(), Answer> {
    updated(cx, pr, |now| {
        Ok(match now {
            Some(now) if now.rules != judged.rules || now.proofs != judged.proofs => {
                let kept = kept.unwrap_or_default();
                let unmet = union(kept.unmet.clone(), now.unmet.clone());
                Some(Book { rules: now.rules, proofs: now.proofs, unmet, judged_at: None, ..kept })
            }
            _ => kept,
        })
    })
    .map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(text: &str) -> Set {
        parse(text, &Hand::Person).unwrap_or_else(|why| panic!("{why}"))
    }

    #[test]
    fn each_rule_kind_reads_from_its_words_and_anything_else_is_refused_naming_the_kinds() {
        assert_eq!(rule("after: #4107").rule, Rule::After { pr: 4107 });
        assert_eq!(rule("approvals: 2 at head").rule, Rule::Approvals { count: 2 });
        assert_eq!(rule("note: wait for the launch").rule, Rule::Note { text: "wait for the launch".to_owned() });
        assert!(parse("soon", &Hand::Person).is_err_and(|why| why.contains(RULE_KINDS)));
        assert!(parse("note: <b>x</b>", &Hand::Person).is_err());
    }

    #[test]
    fn a_banner_replaces_the_one_before_it_and_leaves_the_rest_of_the_body() {
        let first = with_banner("The change.", Some(&format!("{BANNER_START}\none\n{BANNER_END}")));
        let second = with_banner(&first, Some(&format!("{BANNER_START}\ntwo\n{BANNER_END}")));

        assert_eq!(second, format!("{BANNER_START}\ntwo\n{BANNER_END}\n\nThe change."));
        assert_eq!(with_banner(&second, None), "The change.");
    }

    #[test]
    fn a_long_status_is_cut_to_what_github_takes() {
        let book = Book { rules: (1..40).map(|n| rule(&format!("after: #{n}"))).collect(), ..Book::default() };
        let (state, description) = status(&judged(&book, "h", &[], &BTreeMap::new()));

        assert_eq!(state, State::Pending);
        assert_eq!(description.chars().count(), STATUS_AT_MOST);
    }
}
