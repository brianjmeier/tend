//! What one PR read says: `PrFacts`, decoded from GitHub's GraphQL answer through its own typed
//! shape, so a field GitHub sends wrong fails only that PR.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// The light list fields of one open PR: head, base, mergeable, queue, auto-merge and CI rollup.
/// A PR whose list fields are unchanged and whose detail is fresh is not read again.
pub(crate) const LIST_QUERY: &str = "
query($owner: String!, $name: String!, $after: String) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: 100, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { number updatedAt headRefOid baseRefOid mergeable mergeQueueEntry { position } autoMergeRequest { enabledAt } commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }
    }
  }
}";

// shortcut: labels, review requests, comments and threads read their first or last 100 nodes and
// no further page; page them on when a PR outgrows one. Reviews and dismissals page to their start.
pub(crate) const DETAIL_QUERY: &str = "
query($owner: String!, $name: String!, $number: Int!) {
  rateLimit { cost remaining resetAt }
  viewer { login }
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name }
    pullRequest(number: $number) {
      id number title url author { __typename login } authorAssociation isCrossRepository labels(first: 20) { nodes { name } } headRefOid headRefName baseRefName baseRefOid isDraft mergeable
      mergeQueueEntry { position } autoMergeRequest { enabledAt }
      commits(last: 1) { nodes { commit { statusCheckRollup { state contexts(first: 100) { pageInfo { hasNextPage } nodes { __typename ... on CheckRun { name status conclusion startedAt } ... on StatusContext { context state } } } } } } }
      reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } } } }
      reviews(last: 100) { pageInfo { hasPreviousPage startCursor } nodes { id author { __typename login } state body commit { oid } } }
      timelineItems(itemTypes: [REVIEW_DISMISSED_EVENT], last: 100) { pageInfo { hasPreviousPage startCursor } nodes { ... on ReviewDismissedEvent { actor { __typename login } previousReviewState review { id } } } }
      comments(last: 100) { nodes { id author { __typename login } body } }
      reviewThreads(first: 100) { nodes { id isResolved comments(first: 1) { nodes { author { __typename login } } } } }
    }
  }
}";

/// The page of a PR's reviews just before `$before`.
pub(crate) const OLDER_REVIEWS: &str = "
query($owner: String!, $name: String!, $number: Int!, $before: String!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviews(last: 100, before: $before) { pageInfo { hasPreviousPage startCursor } nodes { id author { __typename login } state body commit { oid } } }
    }
  }
}";

/// The page of a PR's review dismissals just before `$before`.
pub(crate) const OLDER_DISMISSALS: &str = "
query($owner: String!, $name: String!, $number: Int!, $before: String!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      timelineItems(itemTypes: [REVIEW_DISMISSED_EVENT], last: 100, before: $before) { pageInfo { hasPreviousPage startCursor } nodes { ... on ReviewDismissedEvent { actor { __typename login } previousReviewState review { id } } } }
    }
  }
}";

/// The two lists a detail read pages to their start, by their field and the query for an older page.
pub(crate) const PAGED: [(&str, &str); 2] = [("reviews", OLDER_REVIEWS), ("timelineItems", OLDER_DISMISSALS)];

/// The pages one list may take before it counts as cut short.
pub(crate) const MOST_PAGES: usize = 20;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Author {
    pub login: String,
    pub bot: bool,
}

/// How GitHub names a PR author's tie to its repository; every name but these three reads `Other`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Association {
    Owner,
    Member,
    Collaborator,
    #[default]
    #[serde(other)]
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Mergeable {
    Mergeable,
    Conflicting,
    Unknown,
}

/// The head commit's CI: the latest run of each check.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Ci {
    Green,
    Red,
    Running,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ReviewState {
    Approved,
    ChangesRequested,
    Commented,
    Dismissed,
    Pending,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    pub id: String,
    pub by: Author,
    pub state: ReviewState,
    /// The commit it reviewed, when GitHub still has it.
    pub head: Option<String>,
    pub body: String,
}

/// One review's dismissal: who dismissed it (`None` for an account GitHub no longer has) and what
/// it was before.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Dismissal {
    pub review: String,
    pub by: Option<Author>,
    pub was: ReviewState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub id: String,
    pub by: Author,
    pub body: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Thread {
    pub id: String,
    pub resolved: bool,
    pub opened_by: Author,
}

/// One PR as GitHub showed it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrFacts {
    /// GitHub's node id of the PR, which its GraphQL writes name.
    #[serde(default)]
    pub id: String,
    pub number: u64,
    pub title: String,
    pub url: String,
    pub author: Author,
    /// How GitHub names the author's tie to the repository.
    #[serde(default)]
    pub association: Association,
    /// The head lives on a fork, not on the repository itself.
    #[serde(default)]
    pub fork: bool,
    #[serde(default)]
    pub labels: Vec<String>,
    pub head: String,
    pub head_ref: String,
    pub base_ref: String,
    pub base_head: String,
    pub draft: bool,
    pub mergeable: Mergeable,
    pub queue_position: Option<u64>,
    pub auto_merge: bool,
    pub ci: Option<Ci>,
    /// The checks whose latest run at the head passed, by name; none when the check page was cut.
    #[serde(default)]
    pub passed_checks: Vec<String>,
    pub requested_reviewers: Vec<String>,
    pub reviews: Vec<Review>,
    /// Every review dismissal, oldest first.
    #[serde(default)]
    pub dismissals: Vec<Dismissal>,
    /// The login of `github.token`'s account as GitHub named it on this read: Tend's own hand.
    #[serde(default)]
    pub tend: Option<String>,
    /// Reviews and dismissals were read to their start and Tend's login with them; until they are,
    /// neither is trusted.
    #[serde(default)]
    pub whole: bool,
    pub comments: Vec<Comment>,
    pub threads: Vec<Thread>,
}

/// A login as GitHub's lists compare it: without case, and without the `[bot]` suffix an app's
/// account carries in some answers and not in others.
fn login_key(login: &str) -> String {
    let login = login.to_lowercase();
    login.strip_suffix("[bot]").map(str::to_owned).unwrap_or(login)
}

impl PrFacts {
    /// Whether `who` is Tend's own token's account. While this read did not name Tend's login,
    /// everyone might be.
    pub fn tends(&self, who: &Author) -> bool {
        self.tend.as_deref().is_none_or(|tend| login_key(tend) == login_key(&who.login))
    }

    /// The last dismissal of `review`, when one was read.
    pub fn dismissal(&self, review: &str) -> Option<&Dismissal> {
        self.dismissals.iter().rev().find(|dismissal| dismissal.review == review)
    }

    /// Whether a person dismissed `review` last: never a bot, an account GitHub lost, or Tend.
    pub fn dismissed_by_person(&self, review: &str) -> bool {
        self.dismissal(review).and_then(|dismissal| dismissal.by.as_ref()).is_some_and(|by| !by.bot && !self.tends(by))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Nodes<T> {
    nodes: Vec<T>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PageInfo {
    has_previous_page: bool,
}

/// A list paged from its end: whole only when its last page read reached its start.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Paged<T> {
    nodes: Vec<T>,
    page_info: Option<PageInfo>,
}

impl<T> Paged<T> {
    fn whole(&self) -> bool {
        self.page_info.as_ref().is_some_and(|page| !page.has_previous_page)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAuthor {
    #[serde(rename = "__typename")]
    typename: String,
    login: String,
}

impl From<Option<RawAuthor>> for Author {
    fn from(raw: Option<RawAuthor>) -> Author {
        raw.map_or_else(|| Author { login: "ghost".to_owned(), bot: false }, |raw| Author { bot: raw.typename == "Bot", login: raw.login })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Rollup {
    state: String,
    contexts: Option<Checks>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChecksPage {
    has_next_page: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Checks {
    page_info: ChecksPage,
    nodes: Vec<Check>,
}

#[derive(Deserialize)]
#[serde(tag = "__typename")]
enum Check {
    #[serde(rename_all = "camelCase")]
    CheckRun {
        name: String,
        status: String,
        conclusion: Option<String>,
        started_at: Option<String>,
    },
    StatusContext {
        context: String,
        state: String,
    },
}

impl Check {
    /// The check's name, and when its run started: a run still going is the newest, a status at the start.
    fn when(&self) -> (&str, (bool, &str)) {
        match self {
            Check::CheckRun { name, status, started_at, .. } => (name, (status != "COMPLETED", started_at.as_deref().unwrap_or_default())),
            Check::StatusContext { context, .. } => (context, (false, "")),
        }
    }

    fn ci(&self) -> Ci {
        match self {
            Check::CheckRun { status, .. } if status != "COMPLETED" => Ci::Running,
            Check::CheckRun { conclusion, .. } if matches!(conclusion.as_deref(), Some("SUCCESS" | "NEUTRAL" | "SKIPPED")) => Ci::Green,
            Check::CheckRun { .. } => Ci::Red,
            Check::StatusContext { state, .. } => rollup_ci(state),
        }
    }
}

fn rollup_ci(state: &str) -> Ci {
    match state {
        "SUCCESS" => Ci::Green,
        "FAILURE" | "ERROR" => Ci::Red,
        _ => Ci::Running,
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Commit {
    status_check_rollup: Option<Rollup>,
}

#[derive(Deserialize)]
struct CommitNode {
    commit: Commit,
}

#[derive(Deserialize)]
struct Position {
    position: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Requested {
    requested_reviewer: Option<Login>,
}

#[derive(Deserialize)]
struct Login {
    login: Option<String>,
}

#[derive(Deserialize)]
struct Label {
    name: String,
}

#[derive(Deserialize)]
struct Oid {
    oid: String,
}

#[derive(Deserialize)]
struct RawReview {
    id: String,
    author: Option<RawAuthor>,
    state: ReviewState,
    body: String,
    commit: Option<Oid>,
}

#[derive(Deserialize)]
struct ReviewId {
    id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawDismissal {
    actor: Option<RawAuthor>,
    previous_review_state: ReviewState,
    review: Option<ReviewId>,
}

#[derive(Deserialize)]
struct RawComment {
    id: String,
    author: Option<RawAuthor>,
    body: String,
}

#[derive(Deserialize)]
struct Opener {
    author: Option<RawAuthor>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawThread {
    id: String,
    is_resolved: bool,
    comments: Nodes<Opener>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPull {
    #[serde(default)]
    id: String,
    number: u64,
    title: String,
    url: String,
    author: Option<RawAuthor>,
    #[serde(default)]
    author_association: Association,
    #[serde(default)]
    is_cross_repository: bool,
    #[serde(default)]
    labels: Option<Nodes<Label>>,
    head_ref_oid: String,
    head_ref_name: String,
    base_ref_name: String,
    base_ref_oid: String,
    is_draft: bool,
    mergeable: Mergeable,
    merge_queue_entry: Option<Position>,
    auto_merge_request: Option<Value>,
    commits: Nodes<CommitNode>,
    review_requests: Nodes<Requested>,
    reviews: Paged<RawReview>,
    #[serde(default)]
    timeline_items: Option<Paged<RawDismissal>>,
    comments: Nodes<RawComment>,
    review_threads: Nodes<RawThread>,
}

/// The check runs a page of REST `commits/<head>/check-runs` lists, shaped as the rollup's nodes.
pub(crate) fn rest_runs(page: &Value) -> Vec<Value> {
    let runs = page.get("check_runs").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    let upper = |field: &str, run: &Value| run.get(field).and_then(Value::as_str).map(str::to_uppercase);
    runs.iter()
        .map(|run| {
            json!({
                "__typename": "CheckRun",
                "name": run.get("name"),
                "status": upper("status", run),
                "conclusion": upper("conclusion", run),
                "startedAt": run.get("started_at"),
            })
        })
        .collect()
}

/// Adds `runs`, the check runs at the head, to the rollup of the PR in a detail answer. GitHub's
/// rollup leaves out the runs a person dispatched, which is how CI runs on a stacked PR (R-466).
/// The page stays cut short when the rollup's was, or when `runs` stopped before their count.
pub(crate) fn with_runs(pull: &mut Value, runs: Vec<Value>, runs_whole: bool) {
    let Some(commit) = pull.pointer_mut("/commits/nodes/0/commit") else { return };
    let rollup = &mut commit["statusCheckRollup"];
    if rollup.is_null() && runs.is_empty() && runs_whole {
        return;
    }
    let cut = !runs_whole || rollup.pointer("/contexts/pageInfo/hasNextPage") == Some(&Value::Bool(true));
    let mut nodes = rollup.pointer_mut("/contexts/nodes").and_then(Value::as_array_mut).map(std::mem::take).unwrap_or_default();
    nodes.extend(runs);
    let state = rollup.get("state").cloned().unwrap_or_else(|| json!("PENDING"));
    *rollup = json!({ "state": state, "contexts": { "pageInfo": { "hasNextPage": cut }, "nodes": nodes } });
}

/// The worst of `states`: red over running over green.
fn worst(states: impl IntoIterator<Item = Ci>) -> Ci {
    let states: Vec<Ci> = states.into_iter().collect();
    [Ci::Red, Ci::Running].into_iter().find(|worst| states.contains(worst)).unwrap_or(Ci::Green)
}

/// The latest run of each check by start, so a run cancelled for a later one no longer counts. A
/// check page cut short or missing reads no better than GitHub's rollup nor the worst run it shows,
/// and names no check passed.
fn ci_of(commits: Nodes<CommitNode>) -> (Option<Ci>, Vec<String>) {
    let Some(rollup) = commits.nodes.into_iter().next().and_then(|node| node.commit.status_check_rollup) else { return (None, Vec::new()) };
    let Some(checks) = rollup.contexts else { return (Some(rollup_ci(&rollup.state)), Vec::new()) };
    if checks.page_info.has_next_page {
        return (Some(worst(checks.nodes.iter().map(Check::ci).chain([rollup_ci(&rollup.state)]))), Vec::new());
    }
    let mut latest: HashMap<&str, &Check> = HashMap::new();
    for check in &checks.nodes {
        let (name, at) = check.when();
        if latest.get(name).is_none_or(|seen| seen.when().1 <= at) {
            latest.insert(name, check);
        }
    }
    let mut passed: Vec<String> = latest.iter().filter(|(_, check)| check.ci() == Ci::Green).map(|(name, _)| (*name).to_owned()).collect();
    passed.sort();
    (Some(worst(latest.values().map(|check| check.ci()))), passed)
}

/// The PR in a detail answer's `repository.pullRequest` with its reviews and dismissals paged in,
/// and `tend` the login of the token's own account as `viewer` named it; `Ok(None)` when GitHub has
/// no open PR by that number any more.
pub(crate) fn facts_of(pull: Value, tend: Option<String>) -> Result<Option<PrFacts>, serde_json::Error> {
    let Some(raw) = serde_json::from_value::<Option<RawPull>>(pull)? else { return Ok(None) };
    let opener = |thread: &mut RawThread| thread.comments.nodes.pop().and_then(|opener| opener.author);
    let whole = tend.is_some() && raw.reviews.whole() && raw.timeline_items.as_ref().is_some_and(Paged::whole);
    let dismissals = raw.timeline_items.map(|items| items.nodes).unwrap_or_default();
    let (ci, passed_checks) = ci_of(raw.commits);
    Ok(Some(PrFacts {
        id: raw.id,
        number: raw.number,
        title: raw.title,
        url: raw.url,
        author: raw.author.into(),
        association: raw.author_association,
        fork: raw.is_cross_repository,
        labels: raw.labels.map(|labels| labels.nodes.into_iter().map(|label| label.name).collect()).unwrap_or_default(),
        head: raw.head_ref_oid,
        head_ref: raw.head_ref_name,
        base_ref: raw.base_ref_name,
        base_head: raw.base_ref_oid,
        draft: raw.is_draft,
        mergeable: raw.mergeable,
        queue_position: raw.merge_queue_entry.map(|entry| entry.position),
        auto_merge: raw.auto_merge_request.is_some_and(|request| !request.is_null()),
        ci,
        passed_checks,
        requested_reviewers: raw.review_requests.nodes.into_iter().filter_map(|asked| asked.requested_reviewer?.login).collect(),
        reviews: raw
            .reviews
            .nodes
            .into_iter()
            .map(|review| Review {
                id: review.id,
                by: review.author.into(),
                state: review.state,
                head: review.commit.map(|commit| commit.oid),
                body: review.body,
            })
            .collect(),
        dismissals: dismissals
            .into_iter()
            .filter_map(|event| Some(Dismissal { review: event.review?.id, by: event.actor.map(|actor| Some(actor).into()), was: event.previous_review_state }))
            .collect(),
        tend,
        whole,
        comments: raw.comments.nodes.into_iter().map(|comment| Comment { id: comment.id, by: comment.author.into(), body: comment.body }).collect(),
        threads: raw
            .review_threads
            .nodes
            .into_iter()
            .map(|mut thread| Thread { opened_by: opener(&mut thread).into(), id: thread.id, resolved: thread.is_resolved })
            .collect(),
    }))
}
