//! What one PR read says: `PrFacts`, decoded from GitHub's GraphQL answer through its own typed
//! shape, so a field GitHub sends wrong fails only that PR.

use serde::{Deserialize, Serialize};
use serde_json::Value;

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

// shortcut: each connection reads its first or last 100 nodes and no further page; page on when a
// PR outgrows one.
pub(crate) const DETAIL_QUERY: &str = "
query($owner: String!, $name: String!, $number: Int!) {
  rateLimit { cost remaining resetAt }
  viewer { login }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      id number title url author { __typename login } labels(first: 20) { nodes { name } } headRefOid headRefName baseRefName baseRefOid isDraft mergeable
      mergeQueueEntry { position } autoMergeRequest { enabledAt }
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } } } }
      reviews(last: 100) { nodes { id author { __typename login } state body commit { oid } viewerDidAuthor } }
      timelineItems(itemTypes: [REVIEW_DISMISSED_EVENT], last: 100) { nodes { ... on ReviewDismissedEvent { actor { login } previousReviewState review { id } } } }
      comments(last: 100) { nodes { id author { __typename login } body } }
      reviewThreads(first: 100) { nodes { id isResolved comments(first: 1) { nodes { author { __typename login } } } } }
    }
  }
}";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Author {
    pub login: String,
    pub bot: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Mergeable {
    Mergeable,
    Conflicting,
    Unknown,
}

/// The head commit's CI rollup.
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
    /// Made through Tend's own token (`github.token`'s account).
    #[serde(default)]
    pub by_tend: bool,
    /// What the review was when Tend's own token dismissed it.
    #[serde(default)]
    pub tend_dismissed: Option<ReviewState>,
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
    pub requested_reviewers: Vec<String>,
    pub reviews: Vec<Review>,
    pub comments: Vec<Comment>,
    pub threads: Vec<Thread>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Nodes<T> {
    nodes: Vec<T>,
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
    #[serde(default, rename = "viewerDidAuthor")]
    by_viewer: bool,
}

#[derive(Deserialize)]
struct ReviewId {
    id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Dismissal {
    actor: Option<Login>,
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
    reviews: Nodes<RawReview>,
    #[serde(default)]
    timeline_items: Option<Nodes<Dismissal>>,
    comments: Nodes<RawComment>,
    review_threads: Nodes<RawThread>,
}

fn ci_of(commits: Nodes<CommitNode>) -> Option<Ci> {
    let rollup = commits.nodes.into_iter().next()?.commit.status_check_rollup?;
    match rollup.state.as_str() {
        "SUCCESS" => Some(Ci::Green),
        "FAILURE" | "ERROR" => Some(Ci::Red),
        _ => Some(Ci::Running),
    }
}

/// The PR in a detail answer's `repository.pullRequest`, its reviews and dismissals by `viewer`
/// (the token's own login) marked Tend's; `Ok(None)` when GitHub has no open PR by that number any
/// more.
pub(crate) fn facts_of(pull: Value, viewer: Option<&str>) -> Result<Option<PrFacts>, serde_json::Error> {
    let Some(raw) = serde_json::from_value::<Option<RawPull>>(pull)? else { return Ok(None) };
    let opener = |thread: &mut RawThread| thread.comments.nodes.pop().and_then(|opener| opener.author);
    let dismissals = raw.timeline_items.map(|items| items.nodes).unwrap_or_default();
    let tend_dismissed = |id: &str| {
        dismissals
            .iter()
            .rev()
            .find(|event| event.review.as_ref().is_some_and(|review| review.id == id))
            .filter(|event| viewer.is_some() && event.actor.as_ref().and_then(|actor| actor.login.as_deref()) == viewer)
            .map(|event| event.previous_review_state)
    };
    Ok(Some(PrFacts {
        id: raw.id,
        number: raw.number,
        title: raw.title,
        url: raw.url,
        author: raw.author.into(),
        labels: raw.labels.map(|labels| labels.nodes.into_iter().map(|label| label.name).collect()).unwrap_or_default(),
        head: raw.head_ref_oid,
        head_ref: raw.head_ref_name,
        base_ref: raw.base_ref_name,
        base_head: raw.base_ref_oid,
        draft: raw.is_draft,
        mergeable: raw.mergeable,
        queue_position: raw.merge_queue_entry.map(|entry| entry.position),
        auto_merge: raw.auto_merge_request.is_some_and(|request| !request.is_null()),
        ci: ci_of(raw.commits),
        requested_reviewers: raw.review_requests.nodes.into_iter().filter_map(|asked| asked.requested_reviewer?.login).collect(),
        reviews: raw
            .reviews
            .nodes
            .into_iter()
            .map(|review| Review {
                tend_dismissed: (review.state == ReviewState::Dismissed).then(|| tend_dismissed(&review.id)).flatten(),
                id: review.id,
                by: review.author.into(),
                state: review.state,
                head: review.commit.map(|commit| commit.oid),
                body: review.body,
                by_tend: review.by_viewer,
            })
            .collect(),
        comments: raw.comments.nodes.into_iter().map(|comment| Comment { id: comment.id, by: comment.author.into(), body: comment.body }).collect(),
        threads: raw
            .review_threads
            .nodes
            .into_iter()
            .map(|mut thread| Thread { opened_by: opener(&mut thread).into(), id: thread.id, resolved: thread.is_resolved })
            .collect(),
    }))
}
