//! Merge rules: what must hold before a PR merges, beyond its gates (ported from
//! `examples/stations/brian/lib/merge-rules.ts` and `stations/prs/merge-rules.ts`, eeb329f39,
//! 53bec6d78). The rules live in the toolset's store per PR and stay inside Tend: nothing about
//! them is written on GitHub but the draft, auto-merge (581a0e2bda, R-464) and one plain comment
//! when they draft or ready the PR or its rules change, saying why and what releases it, never a
//! status or anything CI reads (06264d13f4, R-484). Each keep judges
//! them at the PR's head: while a rule is unmet, auto-merge off and the PR a draft, approved or
//! not; once every rule holds, ready and auto-merge again. `pr.merge` and `pr.edit`'s ready refuse
//! while a rule is unmet at the head read from GitHub at the press, the person's press included.
//! The person's Draft press holds the PR (aa5d442f5): no keep readies it or turns auto-merge on
//! again, and no hand but theirs merges it or marks it ready, until their own Merge press.

use std::collections::BTreeMap;

use github::{Client, PrFacts};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::world::Method;
use tend_sdk::{Answer, At, Cx, Done, Hand, RefusalKind};

use crate::owed::approvers_at_head;
use crate::verbs::{DRAFT, READY, Scoped, facts, graphql, hand_words, refused, rest};
use crate::{Rulings, gates, locks};

pub(crate) const RULE_KINDS: &str = "after: #<pr>, preview, testRecord, approvals: <n>, note: <text>";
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
    /// When it was set; a rule kept before R-484 has none.
    #[serde(default)]
    at: Option<At>,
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
}

struct Judged {
    rule: Rule,
    met: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Write {
    Draft,
    Ready,
    AutoMergeOff,
    AutoMergeOn,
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
    Ok(Set { rule, by: by.clone(), at: None })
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

/// What puts the PR back to ready for `rule`.
fn release(rule: &Rule) -> String {
    match rule {
        Rule::After { pr } => format!("#{pr} merges"),
        Rule::Preview => "a preview round passes at its head and is recorded".to_owned(),
        Rule::TestRecord => "a test record is posted at its head and recorded".to_owned(),
        Rule::Approvals { count } => format!("it has {count} approvals at its head"),
        Rule::Note { .. } => "the person clears the note".to_owned(),
    }
}

fn listed(words: &[String]) -> String {
    match words {
        [rest @ .., last] if !rest.is_empty() => format!("{} and {last}", rest.join(", ")),
        _ => words.concat(),
    }
}

fn capitalized(words: &str) -> String {
    let mut chars = words.chars();
    chars.next().map(|first| first.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

/// The comment a draft or ready write leaves on the PR, with the id that posts it once.
fn moved_note(book: &Book, judged: &[Judged], write: Write, head: &str) -> Option<(String, String)> {
    let unmet: Vec<&Set> = book.rules.iter().zip(judged).filter(|(_, each)| !each.met).map(|(set, _)| set).collect();
    let words: Vec<String> = unmet.iter().map(|set| unmet_words(&set.rule)).collect();
    match write {
        Write::Draft => {
            let mut lines = vec!["Tend moved this PR to draft: its merge rules are not all met, and a draft is what keeps GitHub from merging it.".to_owned()];
            for set in &unmet {
                let at = set.at.map(|at| format!(" at {at}")).unwrap_or_default();
                lines.push(format!("- {}, set by {}{at}", public_words(&set.rule), inert(&hand_words(&set.by))));
            }
            let releases: Vec<String> = unmet.iter().map(|set| release(&set.rule)).collect();
            lines.push(format!("It goes back to ready once {}.", listed(&releases)));
            Some((format!("{head}:draft:{}", words.join(";")), lines.join("\n")))
        }
        Write::Ready => Some((format!("{head}:ready"), "Every merge rule holds now, so Tend moved this PR back to ready.".to_owned())),
        Write::AutoMergeOff | Write::AutoMergeOn => None,
    }
}

/// The comment a rule change by `by` leaves, from the rules before and the book after, with the id
/// that posts it once; none when no rule changed.
fn changed_note(by: &Hand, at: At, before: &[Rule], now: &Book) -> Option<(String, String)> {
    let after: Vec<Rule> = now.rules.iter().map(|set| set.rule.clone()).collect();
    let added: Vec<String> = after.iter().filter(|rule| !before.contains(rule)).map(public_words).collect();
    let removed: Vec<String> = before.iter().filter(|rule| !after.contains(rule)).map(public_words).collect();
    let change = match (added.is_empty(), removed.is_empty()) {
        (true, true) => return None,
        (false, true) => format!("added {}", listed(&added)),
        (true, false) => format!("cleared {}", listed(&removed)),
        (false, false) => format!("replaced {} with {}", listed(&removed), listed(&added)),
    };
    let unmet: Vec<String> = after.iter().filter(|rule| now.unmet.contains(&unmet_words(rule))).map(public_words).collect();
    let waits = match (now.rules.is_empty(), unmet.is_empty()) {
        (true, _) => "It has no merge rules now.".to_owned(),
        (false, true) => "Every merge rule holds now.".to_owned(),
        (false, false) => format!("It now waits on: {}.", unmet.join("; ")),
    };
    let words = format!("{} changed this PR's merge rules: {change}. {waits}", capitalized(&inert(&hand_words(by))));
    let ids = |rules: &[Rule]| rules.iter().map(unmet_words).collect::<Vec<_>>().join(";");
    Some((format!("set:{at}:{}>{}", ids(before), ids(&after)), words))
}

/// How a comment names `rule`: a note's words stay inside Tend.
fn public_words(rule: &Rule) -> String {
    match rule {
        Rule::Note { .. } => "a note the person must clear".to_owned(),
        rule => unmet_words(rule),
    }
}

/// `text` with no mention or link GitHub would act on.
fn inert(text: &str) -> String {
    text.replace('@', "@\u{200b}").replace("://", ":\u{200b}//")
}

/// Posts `words` on the PR once under `id`; why GitHub did not take it.
async fn noted(cx: &Cx, client: &Client, pr: &Scoped, (id, words): (String, String)) -> Result<(), String> {
    let key = pr.key("rulesNoted");
    if cx.store().get(&key).as_ref().and_then(Value::as_str) == Some(id.as_str()) {
        return Ok(());
    }
    rest(client, Method::Post, &pr.issue("/comments"), Some(json!({ "body": words }))).await.map_err(|answer| format!("note: {answer:?}"))?;
    cx.store().put(&key, json!(id)).map_err(|_| "note: posted, but not remembered: the call ended".to_owned())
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

/// `merged` names, for each PR an after rule names, whether it merged.
fn judged(book: &Book, head: &str, approvers: &[String], merged: &BTreeMap<u64, bool>) -> Vec<Judged> {
    let proved = |kind: ProofKind| book.proofs.iter().any(|held| held.kind == kind && held.head == head);
    let judge = |set: &Set| {
        let met = match &set.rule {
            Rule::After { pr } => merged.get(pr).copied().unwrap_or_default(),
            Rule::Approvals { count } => approvers.len() >= *count,
            Rule::Note { .. } => false,
            Rule::Preview => proved(ProofKind::Preview),
            Rule::TestRecord => proved(ProofKind::TestRecord),
        };
        Judged { rule: set.rule.clone(), met }
    };
    book.rules.iter().map(judge).collect()
}

fn unmet_of(judged: &[Judged]) -> Vec<String> {
    judged.iter().filter(|each| !each.met).map(|each| unmet_words(&each.rule)).collect()
}

/// What a keep writes for `judged` and the book it leaves: while a rule is unmet, auto-merge off
/// (to turn on again later) and the PR a draft, approved or not, which Tend marks ready once every
/// rule holds, with auto-merge on again.
fn lifecycle(book: &Book, judged: &[Judged], pr: &PrFacts) -> (Vec<Write>, Book) {
    let unmet = unmet_of(judged);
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
    if !pr.draft {
        writes.push(Write::Draft);
    }
    (writes, Book { drafted: true, ..next })
}

/// `next` with what `write` would have changed put back, after it failed or a gate kept it.
fn undone(next: Book, before: &Book, write: Write) -> Book {
    match write {
        Write::AutoMergeOff => Book { requeue: before.requeue, notice: before.notice.clone(), ..next },
        Write::AutoMergeOn => Book { requeue: true, notice: before.notice.clone(), ..next },
        Write::Draft | Write::Ready => Book { drafted: before.drafted, ..next },
    }
}

/// Why `number` may not merge or switch auto-merge on at `head`: the rules the last keep found
/// unmet, and every at-head rule while no keep has judged `head`.
fn refusal(number: u64, book: &Book, head: &str) -> Option<String> {
    let stale = book.rules.iter().filter(|set| book.judged_at.as_deref() != Some(head) && at_head(&set.rule)).map(|set| unmet_words(&set.rule));
    let unmet = union(book.unmet.clone(), stale);
    (!unmet.is_empty()).then(|| {
        format!(
            "#{number} has unmet merge rules, so it does not merge and auto-merge stays off: {}. pr.merge_rules lists them; Tend marks it ready once every rule holds",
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
    let at = cx.world().clock.wall();
    let parsed = texts.iter().map(|text| parse(text.trim(), &by)).collect::<Result<Vec<Set>, String>>().map_err(|why| refused(RefusalKind::Invalid, why))?;
    let next = parsed.into_iter().map(|set| Set { at: Some(at), ..set }).collect();
    let mut before = Vec::new();
    updated(cx, pr, |book| {
        let book = book.unwrap_or_default();
        before = book.rules.iter().map(|set| set.rule.clone()).collect();
        with_rules(&book, next, &by).map(Some).map_err(|why| refused(RefusalKind::Denied, why))
    })?;
    let done = kept_now(cx, rulings, client, pr).await?;
    let Some(note) = changed_note(&by, at, &before, &load(cx, pr).unwrap_or_default()) else { return Ok(done) };
    Ok(match noted(cx, client, pr, note).await {
        Ok(()) => done,
        Err(why) => done.with("troubles", json!([why])),
    })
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

/// Whether the PR `number` merged; a merged one is remembered, so it is read once, and one not
/// read counts unmerged.
async fn merged(cx: &Cx, client: &Client, pr: &Scoped, number: u64) -> bool {
    let key = format!("merged:{}/{}#{number}", pr.owner, pr.name);
    if cx.store().get(&key).is_some() {
        return true;
    }
    match rest(client, Method::Get, &pr.path(&format!("/pulls/{number}")), None).await {
        Ok(read) if read["merged"] == true => {
            let _ = cx.store().put(&key, json!(read["head"]["sha"]));
            true
        }
        _ => false,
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
            let at = !open.contains(&number) && merged(cx, client, pr, number).await;
            read.insert(number, at);
        }
    }
    let judged = judged(&book, &facts.head, &approvers_at_head(&facts, rulings), &read);
    let unmet = unmet_of(&judged);
    let (mut writes, mut kept) = lifecycle(&book, &judged, &facts);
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
            Ok(()) => {
                wrote.push(write.words());
                if let Some(note) = moved_note(&book, &judged, write, &facts.head)
                    && let Err(why) = noted(cx, client, pr, note).await
                {
                    troubles.push(why);
                }
            }
            Err(why) => {
                troubles.push(format!("{}: {why}", write.words()));
                kept = undone(kept, &book, write);
            }
        }
    }
    let done_with = judged.is_empty() && !kept.drafted && !kept.requeue;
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
}
