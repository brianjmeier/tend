//! The GitHub client: GraphQL and REST over `World::http`, every call charged to the one budget
//! kept in the calling tool's store. GitHub's rate limit is read from what it answers (status,
//! headers, the GraphQL `rateLimit` block and error types), never from message text.

use std::fmt;
use std::time::Duration;

use futures::future::{self, Either};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::world::{Bytes, HttpFault, HttpRequest, HttpResponse, Method};
use tend_sdk::{At, BoxFuture, Cx, SettingId};

const GRAPHQL: &str = "https://api.github.com/graphql";
const REST: &str = "https://api.github.com";
const BUDGET: &str = "budget";

/// The first rest when GitHub refuses without saying for how long; each refusal in a row doubles
/// it, up to `LONGEST_BLIND_REST`.
const FIRST_REST: Duration = Duration::from_secs(5 * 60);
const LONGEST_BLIND_REST: Duration = Duration::from_secs(30 * 60);
/// No rest lasts longer, whatever GitHub names.
const LONGEST_REST: Duration = Duration::from_secs(60 * 60);

/// How long one write may go unanswered before it counts as timed out.
pub const WRITE_STALL: Duration = Duration::from_secs(12);
/// The sends a write gets while the fault it meets may pass. Three stalls and their pauses stay
/// inside the tool deadline.
pub const WRITE_TRIES: u32 = 3;
/// The pause after a write's first failed send; it doubles after each one.
pub const FIRST_PAUSE: Duration = Duration::from_secs(2);

/// Reads whether a write that met a fault landed anyway: what it made when it did, `None` when it
/// did not.
pub type Landed<'a> = dyn Fn() -> BoxFuture<'a, Result<Option<Value>, Fault>> + Send + Sync + 'a;

/// What sending a write again would do.
pub enum Again<'a> {
    /// Sending it twice ends as sending it once (auto-merge on, a label, a PR's body): it is sent
    /// again.
    Safe,
    /// It must land once (a comment, a review, a reply): it is sent again only when `Landed` reads
    /// that it did not land, and when it cannot tell, the fault stands.
    Unless(&'a Landed<'a>),
}

pub(crate) fn token_id() -> SettingId {
    SettingId::parse("github.token").unwrap_or_else(|error| unreachable!("{error}"))
}

/// Why a GitHub call answered nothing usable. Each is typed from what GitHub sent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "fault")]
pub enum Fault {
    /// `github.token` is not given yet.
    NoToken,
    /// GitHub's rate limit was hit; nothing is sent until `until`.
    Resting {
        until: At,
    },
    Unreachable {
        why: String,
    },
    /// The call did not answer in time.
    Timeout,
    /// A write met a fault that may pass on each of its tries; `last` is the last one's.
    Tried {
        tries: u32,
        last: Box<Fault>,
    },
    Status {
        status: u16,
    },
    /// The answer was not the JSON or the shape asked for.
    Decode {
        why: String,
    },
    /// GitHub answered with GraphQL errors.
    Graphql {
        why: String,
    },
}

impl Fault {
    /// A fault that may pass by itself: no answer in time, no connection, or GitHub's gateway.
    fn passing(&self) -> bool {
        matches!(self, Fault::Timeout | Fault::Unreachable { .. } | Fault::Status { status: 502..=504 })
    }
}

impl fmt::Display for Fault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Fault::NoToken => f.write_str("github.token is not given yet"),
            Fault::Resting { until } => write!(f, "GitHub rate limit hit, resting until {until}"),
            Fault::Unreachable { why } => write!(f, "GitHub could not be reached: {why}"),
            Fault::Timeout => f.write_str("GitHub did not answer in time"),
            Fault::Tried { tries, last } => write!(f, "{last}, {tries} times"),
            Fault::Status { status } => write!(f, "GitHub answered HTTP {status}"),
            Fault::Decode { why } => write!(f, "GitHub's answer could not be read: {why}"),
            Fault::Graphql { why } => write!(f, "GitHub refused the query: {why}"),
        }
    }
}

/// The budget every call is charged to: the rest in force and the refusals in a row.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Budget {
    until: Option<At>,
    refusals: u32,
}

impl Budget {
    fn resting(&self, now: At) -> Option<At> {
        self.until.filter(|until| *until > now)
    }

    /// GitHub refused: rest until `reset` when it named one, else for a blind rest that doubles.
    fn refuse(&mut self, reset: Option<At>, now: At) -> At {
        self.refusals = self.refusals.saturating_add(1);
        let doubled = FIRST_REST.saturating_mul(2u32.saturating_pow(self.refusals - 1));
        let blind = later(now, doubled.min(LONGEST_BLIND_REST));
        let asked = reset.unwrap_or(blind).min(later(now, LONGEST_REST));
        let until = match reset {
            Some(_) => asked,
            None => self.until.map_or(asked, |until| until.max(asked)),
        };
        self.until = Some(until);
        until
    }
}

fn later(at: At, by: Duration) -> At {
    jiff::SignedDuration::try_from(by).ok().and_then(|by| at.checked_add(by).ok()).unwrap_or(At::MAX)
}

/// GraphQL and REST over the caller's world, charged to the budget in the caller's store.
#[derive(Clone)]
pub struct Client {
    cx: Cx,
}

pub fn client(cx: &Cx) -> Client {
    Client { cx: cx.clone() }
}

impl Client {
    fn budget(&self) -> Budget {
        self.cx.store().get(BUDGET).and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default()
    }

    /// Changes the kept budget with no other write between its read and its write. A store closed
    /// by a cancelled run keeps nothing more, and `f` then changes a copy the next run never reads.
    fn change<T>(&self, f: impl FnOnce(&mut Budget) -> T) -> T {
        let mut f = Some(f);
        let mut out = None;
        let _ = self.cx.store().update(BUDGET, &mut |slot| {
            let Some(f) = f.take() else { return };
            let mut budget: Budget = slot.clone().and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default();
            out = Some(f(&mut budget));
            *slot = Some(json!(budget));
        });
        match (out, f) {
            (Some(out), _) => out,
            (None, Some(f)) => f(&mut self.budget()),
            (None, None) => unreachable!("update ran f without ending it"),
        }
    }

    /// Runs `query` with `variables`, answering its `data`.
    pub async fn graphql(&self, query: &str, variables: Value) -> Result<Value, Fault> {
        let body = json!({ "query": query, "variables": variables });
        let mut answer = self.send(Method::Post, GRAPHQL.to_owned(), Some(body)).await?;
        let errors = answer.get("errors").and_then(Value::as_array).cloned().unwrap_or_default();
        if errors.iter().any(|error| error.get("type").and_then(Value::as_str) == Some("RATE_LIMITED")) {
            return Err(self.refused(None));
        }
        let now = self.cx.world().clock.wall();
        let spent = answer.get("data").and_then(|data| data.get("rateLimit"));
        let exhausted = spent.is_some_and(|spent| spent.get("remaining").and_then(Value::as_u64) == Some(0));
        let reset = spent.and_then(|spent| spent.get("resetAt")?.as_str()?.parse::<At>().ok());
        self.answered(reset.filter(|reset| exhausted && *reset > now));
        match (answer.get_mut("data").map(Value::take), errors.first()) {
            (Some(data), None) if !data.is_null() => Ok(data),
            (_, Some(error)) => Err(Fault::Graphql { why: error.get("message").and_then(Value::as_str).unwrap_or("an error without a message").to_owned() }),
            _ => Err(Fault::Decode { why: "no data".to_owned() }),
        }
    }

    /// Sends `body` to the REST `path` (`/repos/o/r/pulls/1/merge`), answering the JSON GitHub
    /// sent back, or `null` for an empty answer.
    pub async fn rest(&self, method: Method, path: &str, body: Option<Value>) -> Result<Value, Fault> {
        let answer = self.send(method, format!("{REST}{path}"), body).await?;
        self.answered(None);
        Ok(answer)
    }

    /// Sends a REST write, trying it again as `again` allows when it meets a fault that may pass.
    pub async fn rest_write(&self, method: Method, path: &str, body: Option<Value>, again: Again<'_>) -> Result<Value, Fault> {
        self.tried(|| self.rest(method, path, body.clone()), again).await
    }

    /// Runs a GraphQL mutation, trying it again as `again` allows when it meets a fault that may pass.
    pub async fn graphql_write(&self, mutation: &str, variables: Value, again: Again<'_>) -> Result<Value, Fault> {
        self.tried(|| self.graphql(mutation, variables.clone()), again).await
    }

    /// Up to `WRITE_TRIES` sends, each given `WRITE_STALL` to answer, with a pause that doubles
    /// after each. A fault that will not pass ends the tries at once. Under `Again::Unless`, each
    /// pause is followed by a read of whether the write landed, so a write is never sent again
    /// once it has, nor reported failed.
    async fn tried<F: Future<Output = Result<Value, Fault>>>(&self, send: impl Fn() -> F, again: Again<'_>) -> Result<Value, Fault> {
        let world = self.cx.world();
        let mut tries = 0;
        loop {
            tries += 1;
            let stall = world.timers.sleep_until(world.clock.now() + WRITE_STALL);
            let fault = match future::select(std::pin::pin!(send()), stall).await {
                Either::Left((Ok(answer), _)) => return Ok(answer),
                Either::Left((Err(fault), _)) => fault,
                Either::Right(((), _)) => Fault::Timeout,
            };
            let spent = tries >= WRITE_TRIES;
            match (&again, fault.passing()) {
                (_, false) => return Err(fault),
                (Again::Safe, true) if spent => return Err(Fault::Tried { tries, last: Box::new(fault) }),
                _ => world.timers.sleep_until(world.clock.now() + FIRST_PAUSE.saturating_mul(2u32.saturating_pow(tries - 1))).await,
            }
            if let Again::Unless(landed) = &again {
                match landed().await {
                    Ok(Some(found)) => return Ok(found),
                    Ok(None) if spent => return Err(Fault::Tried { tries, last: Box::new(fault) }),
                    Ok(None) => {}
                    Err(_) => return Err(fault),
                }
            }
        }
    }

    async fn send(&self, method: Method, url: String, body: Option<Value>) -> Result<Value, Fault> {
        let now = self.cx.world().clock.wall();
        if let Some(until) = self.budget().resting(now) {
            return Err(Fault::Resting { until });
        }
        let token = self.cx.setting::<Option<String>>(&token_id()).ok().flatten();
        let token = token.ok_or(Fault::NoToken)?;
        let headers = vec![
            ("authorization".to_owned(), format!("bearer {token}")),
            ("user-agent".to_owned(), "tend".to_owned()),
            ("accept".to_owned(), "application/vnd.github+json".to_owned()),
        ];
        let body = body.map_or_else(Bytes::new, |body| Bytes::from(body.to_string()));
        let answer = self.cx.world().http.send(HttpRequest { method, url, headers, body }).await;
        let answer = answer.map_err(|fault| match fault {
            HttpFault::Unreachable(why) | HttpFault::Broken(why) => Fault::Unreachable { why },
        })?;
        if let Some(reset) = rate_limited(&answer, now) {
            return Err(self.refused(reset));
        }
        if !(200..300).contains(&answer.status) {
            return Err(Fault::Status { status: answer.status });
        }
        match answer.body.is_empty() {
            true => Ok(Value::Null),
            false => serde_json::from_slice(&answer.body).map_err(|error| Fault::Decode { why: error.to_string() }),
        }
    }

    /// GitHub answered: the run of refusals ends, unless a call in flight beside this one was
    /// refused meanwhile and its rest is in force.
    fn answered(&self, until: Option<At>) {
        let now = self.cx.world().clock.wall();
        self.change(|budget| {
            if budget.resting(now).is_none() {
                *budget = Budget { until, refusals: 0 };
            }
        });
    }

    fn refused(&self, reset: Option<At>) -> Fault {
        let now = self.cx.world().clock.wall();
        Fault::Resting { until: self.change(|budget| budget.refuse(reset, now)) }
    }
}

fn header<'a>(answer: &'a HttpResponse, name: &str) -> Option<&'a str> {
    answer.headers.iter().find(|(each, _)| each.eq_ignore_ascii_case(name)).map(|(_, value)| value.trim())
}

/// `None` when GitHub did not refuse for its rate limit; `Some(reset)` when it did, with the
/// moment it named, if any.
fn rate_limited(answer: &HttpResponse, now: At) -> Option<Option<At>> {
    let retry_after = header(answer, "retry-after").and_then(|secs| secs.parse::<u64>().ok());
    let exhausted = header(answer, "x-ratelimit-remaining") == Some("0");
    let refused = answer.status == 429 || (answer.status == 403 && (retry_after.is_some() || exhausted));
    if !refused {
        return None;
    }
    let reset_at = header(answer, "x-ratelimit-reset").and_then(|secs| secs.parse::<i64>().ok()).and_then(|secs| At::from_second(secs).ok());
    Some(retry_after.map(|secs| later(now, Duration::from_secs(secs))).or(reset_at.filter(|_| exhausted)))
}
