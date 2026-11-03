//! D2 serve: the daemon side of the wire. One private Unix socket carries the health answer with
//! the build id, the procedures the root registers, the board stream resumed from a revision, and
//! the MCP endpoint the helper (D8) bridges an agent's program to. The endpoint's tools are
//! whatever the root hands in through C5's `McpTools`, so this crate knows none of them.
//!
//! Every request is resolved once to its caller by its bearer: the person's app answers to the
//! procedures and the board stream; a session's credential reaches the MCP endpoint and the
//! procedures served as a session (the gate behind its hook), nothing else.

mod collection;
mod mcp;

use std::collections::HashMap;
use std::convert::Infallible;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use bytes::Bytes;
use futures::FutureExt;
use futures::future::{BoxFuture, ready};
use futures::stream::{BoxStream, Stream, StreamExt};
use http_body_util::combinators::BoxBody;
use http_body_util::{BodyExt, Full, StreamBody};
use hyper::body::{Frame, Incoming};
use hyper::header::{AUTHORIZATION, CONTENT_TYPE};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use serde::Serialize;
use serde_json::{Map, Value, json};
use subtle::ConstantTimeEq;
use tend_sdk::McpTools;
use tend_wire::Procedure;
use tend_wire::r#gen::types::Health;
use tend_wire::next::{HoldLine, Refusal, RefusalKind, SessionId};
use tend_wire::stream::PROTOCOL_VERSION;
use tokio::net::UnixListener;
use tokio::sync::watch;
use tokio::task::JoinSet;

pub use collection::{Collection, PAGE};
pub use mcp::{Listings, mcp_name};
pub use tend_wire::stream::BuildId;

/// Answers one procedure. The root registers one per procedure it serves; a closure from the
/// generated input to the generated answer is one.
pub trait Handler<P: Procedure>: Send + Sync + 'static {
    fn handle(&self, input: P::Input) -> BoxFuture<'static, Result<P::Output, Refusal>>;
}

impl<P, F, Fut> Handler<P> for F
where
    P: Procedure,
    F: Fn(P::Input) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = Result<P::Output, Refusal>> + Send + 'static,
{
    fn handle(&self, input: P::Input) -> BoxFuture<'static, Result<P::Output, Refusal>> {
        self(input).boxed()
    }
}

/// Answers one procedure as the session that calls it: `permissions.judge` from an agent's hook,
/// say. The caller is the session its credential speaks for; a caller no session holds is refused
/// before the handler runs.
pub trait SessionHandler<P: Procedure>: Send + Sync + 'static {
    fn handle(&self, caller: SessionId, input: P::Input) -> BoxFuture<'static, Result<P::Output, Refusal>>;
}

impl<P, F, Fut> SessionHandler<P> for F
where
    P: Procedure,
    F: Fn(SessionId, P::Input) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = Result<P::Output, Refusal>> + Send + 'static,
{
    fn handle(&self, caller: SessionId, input: P::Input) -> BoxFuture<'static, Result<P::Output, Refusal>> {
        self(caller, input).boxed()
    }
}

/// Who an agent's credential speaks for. The root fills it from the sessions that launched the
/// programs; a credential no session holds speaks for nobody.
pub trait Speakers: Send + Sync {
    fn speaker(&self, credential: &str) -> Option<SessionId>;
}

/// The board at one revision, as the stream's `snapshot` event carries it.
#[derive(Debug, Clone, PartialEq)]
pub struct Snapshot {
    pub revision: u64,
    pub rows: Value,
}

/// Where the board stream reads the board: the latest snapshot, and a wake on each new one.
pub trait SnapshotSource {
    fn subscribe(&self) -> watch::Receiver<Snapshot>;
}

impl SnapshotSource for watch::Receiver<Snapshot> {
    fn subscribe(&self) -> watch::Receiver<Snapshot> {
        self.clone()
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ServeFault {
    #[error("cannot listen on the daemon's socket: {0}")]
    Bind(std::io::Error),
    #[error("the daemon's socket stopped taking connections: {0}")]
    Accept(std::io::Error),
}

type Body = BoxBody<Bytes, Infallible>;
type Reply = Response<Body>;
type Dispatch = Arc<dyn Fn(Caller, Bytes) -> BoxFuture<'static, Reply> + Send + Sync>;
type Answering<O> = BoxFuture<'static, Result<O, Refusal>>;

/// Whether a bearer is `credential`, in time that does not depend on where they differ.
pub fn same_credential(bearer: &str, credential: &str) -> bool {
    bool::from(bearer.as_bytes().ct_eq(credential.as_bytes()))
}

/// Who sent a request, by its bearer.
enum Caller {
    App,
    Session(SessionId),
    Nobody,
}

pub struct Server {
    build: BuildId,
    /// The bearer the person's app sends; the root mints it and hands it only to the app.
    app: String,
    speakers: Arc<dyn Speakers>,
    procedures: HashMap<&'static str, Dispatch>,
    board: Option<watch::Receiver<Snapshot>>,
    holds: Option<Arc<dyn UpdateHolds>>,
    mcp: Option<mcp::Endpoint>,
}

/// The update hold the person's app takes before an update: each hold says how many sessions still
/// work, at once and on each change, until none does, then that it holds. Dropping its stream lets
/// that hold go.
pub trait UpdateHolds: Send + Sync + 'static {
    fn hold(&self) -> BoxStream<'static, HoldLine>;
}

impl Server {
    /// A daemon of `build` whose app sends `app` as its bearer and whose agents' credentials
    /// `speakers` names.
    pub fn new(build: BuildId, app: String, speakers: Arc<dyn Speakers>) -> Self {
        Server { build, app, speakers, procedures: HashMap::new(), board: None, holds: None, mcp: None }
    }

    /// Serves `P` with `h` to the person's app; any other caller is refused, `denied`. An input
    /// that is not `P`'s generated input, a stray field included, is refused before `h` sees it
    /// (KI-28).
    pub fn handle<P>(&mut self, h: impl Handler<P>)
    where
        P: Procedure + 'static,
        P::Output: Send,
    {
        self.register::<P, ()>(app_only, "answers only the person's app", move |(), input| h.handle(input));
    }

    /// Serves `P` with `h` as the calling session, which `h` is handed; a caller whose credential
    /// no session holds is refused, `denied`, and `h` never runs.
    pub fn handle_as<P>(&mut self, h: impl SessionHandler<P>)
    where
        P: Procedure + 'static,
        P::Output: Send,
    {
        self.register::<P, SessionId>(session_only, "speaks only for a session, by the credential its launch gave it", move |caller, input| {
            h.handle(caller, input)
        });
    }

    fn register<P, Who: 'static>(
        &mut self,
        who: fn(Caller) -> Option<Who>,
        only: &'static str,
        run: impl Fn(Who, P::Input) -> Answering<P::Output> + Send + Sync + 'static,
    ) where
        P: Procedure + 'static,
        P::Output: Send,
    {
        let dispatch: Dispatch = Arc::new(move |caller, body: Bytes| {
            let Some(caller) = who(caller) else {
                return ready(refused(StatusCode::BAD_REQUEST, "denied", &format!("{} {only}", P::NAME))).boxed();
            };
            match serde_json::from_slice::<P::Input>(&body) {
                Err(error) => ready(refused(StatusCode::BAD_REQUEST, "invalid", &format!("{} takes another input: {error}", P::NAME))).boxed(),
                Ok(input) => run(caller, input)
                    .map(|answer| match answer {
                        Ok(output) => json_reply(StatusCode::OK, &output),
                        Err(refusal) => handler_refused(&refusal),
                    })
                    .boxed(),
            }
        });
        self.procedures.insert(P::NAME, dispatch);
    }

    /// Serves `c` as the procedure `name`, to the person's app: every answer carries the
    /// collection's revision, a caller that already holds it is answered `unchanged`, and the
    /// items come a page at a time.
    pub fn collection(&mut self, name: &'static str, c: impl Collection) {
        let dispatch: Dispatch = Arc::new(move |caller, body: Bytes| {
            let answer = match app_only(caller).map(|()| collection::answer(&c, &body)) {
                None => refused(StatusCode::BAD_REQUEST, "denied", &format!("{name} answers only the person's app")),
                Some(Ok(answer)) => json_reply(StatusCode::OK, &answer),
                Some(Err(error)) => refused(StatusCode::BAD_REQUEST, "invalid", &format!("{name} takes {{revision?, from?}}: {error}")),
            };
            ready(answer).boxed()
        });
        self.procedures.insert(name, dispatch);
    }

    pub fn stream(&mut self, s: impl SnapshotSource) {
        self.board = Some(s.subscribe());
    }

    /// Serves `GET /v1/update/hold` to the person's app alone: one hold per request, its lines as
    /// NDJSON; the caller hanging up drops the hold.
    pub fn update_hold(&mut self, h: impl UpdateHolds) {
        self.holds = Some(Arc::new(h));
    }

    /// Serves `tools` to each agent as the session its credential speaks for, and answers the
    /// listings each session's program asked for, so a row can say a session cannot reach its tools.
    pub fn mcp(&mut self, tools: Arc<dyn McpTools>) -> Listings {
        let endpoint = mcp::Endpoint::new(tools, self.build.clone());
        let listings = endpoint.listings();
        self.mcp = Some(endpoint);
        listings
    }

    /// Serves until the socket fails. Dropping the future closes every connection it holds.
    pub async fn serve(self, sock: &Path) -> Result<(), ServeFault> {
        let listener = UnixListener::bind(sock).map_err(ServeFault::Bind)?;
        let routes = Arc::new(Routes { server: self, streams: AtomicU64::new(0) });
        let mut connections = JoinSet::new();
        loop {
            let (stream, _) = listener.accept().await.map_err(ServeFault::Accept)?;
            let routes = routes.clone();
            connections.spawn(async move {
                let service = service_fn(move |request| {
                    let routes = routes.clone();
                    async move { Ok::<_, Infallible>(routes.route(request).await) }
                });
                // A connection ends when its caller hangs up; that is no fault of the daemon's.
                let _ = http1::Builder::new().serve_connection(TokioIo::new(stream), service).await;
            });
            while connections.try_join_next().is_some() {}
        }
    }
}

struct Routes {
    server: Server,
    streams: AtomicU64,
}

impl Routes {
    fn caller(&self, request: &Request<Incoming>) -> Caller {
        let bearer = request.headers().get(AUTHORIZATION).and_then(|value| value.to_str().ok()).and_then(|value| value.strip_prefix("Bearer "));
        match bearer {
            Some(credential) if same_credential(credential, &self.server.app) => Caller::App,
            Some(credential) => self.server.speakers.speaker(credential).map_or(Caller::Nobody, Caller::Session),
            None => Caller::Nobody,
        }
    }

    async fn route(&self, request: Request<Incoming>) -> Reply {
        let method = request.method().clone();
        let path = request.uri().path().to_owned();
        let query = request.uri().query().map(str::to_owned);
        let server = &self.server;
        let caller = self.caller(&request);
        match (method, path.as_str()) {
            (Method::GET, "/v1/health") => json_reply(StatusCode::OK, &self.health()),
            (Method::GET, "/v1/board/stream") => match app_only(caller) {
                Some(()) => self.board(query.as_deref()),
                None => refused(StatusCode::BAD_REQUEST, "denied", "the board stream answers only the person's app"),
            },
            (Method::GET, "/v1/update/hold") => match (app_only(caller), &server.holds) {
                (None, _) => refused(StatusCode::BAD_REQUEST, "denied", "the update hold answers only the person's app"),
                (Some(()), None) => refused(StatusCode::NOT_FOUND, "unknown", "this daemon keeps no update hold"),
                (Some(()), Some(holds)) => {
                    let hold = std::sync::Mutex::new(holds.hold());
                    let lines = futures::stream::poll_fn(move |cx| hold.lock().unwrap_or_else(std::sync::PoisonError::into_inner).poll_next_unpin(cx));
                    streaming(lines.map(|line| ndjson(&json!(line))))
                }
            },
            (Method::GET, "/v1/mcp/changes") => match &server.mcp {
                Some(endpoint) => endpoint.changes(session_only(caller), server.board.clone()),
                None => serves_no_mcp(),
            },
            (Method::POST, "/v1/mcp") => match (&server.mcp, body(request).await) {
                (None, _) => serves_no_mcp(),
                (Some(_), Err(error)) => unread(&error),
                (Some(endpoint), Ok(body)) => endpoint.message(session_only(caller), &body).await,
            },
            (Method::POST, route) => match route.strip_prefix("/v1/rpc/").and_then(|name| server.procedures.get(name)) {
                Some(dispatch) => match body(request).await {
                    Ok(body) => dispatch(caller, body).await,
                    Err(error) => unread(&error),
                },
                None => refused(StatusCode::NOT_FOUND, "unknown", &format!("this daemon serves no {route}")),
            },
            (_, route) => refused(StatusCode::NOT_FOUND, "unknown", &format!("this daemon serves no {route}")),
        }
    }

    fn health(&self) -> Health {
        let build = self.server.build.as_str().to_owned();
        // shortcut: the build id stands in for the instance id until boot (D32) mints one per start.
        Health {
            gateway: None,
            status: "ok".to_owned(),
            artifact_generation: None,
            protocol_version: PROTOCOL_VERSION.into(),
            daemon_instance_id: build.clone(),
            build_id: build,
        }
    }

    /// `hello` with the build, then each snapshot past `from` (the revision the caller already
    /// holds), as the board moves.
    fn board(&self, query: Option<&str>) -> Reply {
        let Some(board) = self.server.board.clone() else {
            return refused(StatusCode::NOT_FOUND, "unknown", "this daemon serves no board");
        };
        let from = match query.and_then(|query| query.strip_prefix("from=")).map(str::parse::<u64>) {
            None => None,
            Some(Ok(revision)) => Some(revision),
            Some(Err(_)) => return refused(StatusCode::BAD_REQUEST, "invalid", "from= takes a revision"),
        };
        let head = Head { instance: self.server.build.as_str().to_owned(), stream: format!("board-{}", self.streams.fetch_add(1, Ordering::Relaxed)) };
        let build = self.server.build.as_str().to_owned();
        // shortcut: each snapshot is one plain line, so a board past the reader's 128 KiB line limit is refused; send begin/block/end transfers once boards grow.
        let lines = async_stream::stream! {
            let mut board = board;
            yield head.line(0, json!({ "type": "hello", "buildId": build, "artifactGeneration": null }));
            let (mut sequence, mut held) = (1, from);
            loop {
                let due = {
                    let snapshot = board.borrow_and_update();
                    held.is_none_or(|held| snapshot.revision > held).then(|| (snapshot.revision, json!({ "type": "snapshot", "snapshot": { "revision": snapshot.revision, "stations": snapshot.rows } })))
                };
                if let Some((revision, event)) = due {
                    yield head.line(sequence, event);
                    sequence += 1;
                    held = Some(revision);
                }
                if board.changed().await.is_err() {
                    break;
                }
            }
        };
        streaming(lines)
    }
}

/// The head every line of one stream carries, so a reader knows the stream and its order.
struct Head {
    instance: String,
    stream: String,
}

impl Head {
    fn line(&self, sequence: u64, event: Value) -> Bytes {
        let mut object = Map::from_iter([
            ("protocolVersion".to_owned(), json!(PROTOCOL_VERSION)),
            ("daemonInstanceId".to_owned(), json!(self.instance)),
            ("streamId".to_owned(), json!(self.stream)),
            ("sequence".to_owned(), json!(sequence)),
        ]);
        if let Value::Object(fields) = event {
            object.extend(fields);
        }
        ndjson(&Value::Object(object))
    }
}

fn app_only(caller: Caller) -> Option<()> {
    matches!(caller, Caller::App).then_some(())
}

fn session_only(caller: Caller) -> Option<SessionId> {
    match caller {
        Caller::Session(session) => Some(session),
        Caller::App | Caller::Nobody => None,
    }
}

async fn body(request: Request<Incoming>) -> Result<Bytes, hyper::Error> {
    Ok(request.into_body().collect().await?.to_bytes())
}

fn unread(error: &hyper::Error) -> Reply {
    refused(StatusCode::BAD_REQUEST, "invalid", &format!("the request's body did not arrive: {error}"))
}

fn serves_no_mcp() -> Reply {
    refused(StatusCode::NOT_FOUND, "unknown", "this daemon serves no MCP endpoint")
}

fn ndjson(value: &Value) -> Bytes {
    let mut line = value.to_string();
    line.push('\n');
    Bytes::from(line)
}

fn streaming(lines: impl Stream<Item = Bytes> + Send + Sync + 'static) -> Reply {
    let body = StreamBody::new(lines.map(|line| Ok::<_, Infallible>(Frame::data(line))));
    reply(StatusCode::OK, "application/x-ndjson", BodyExt::boxed(body))
}

fn json_reply(status: StatusCode, value: &impl Serialize) -> Reply {
    match serde_json::to_vec(value) {
        Ok(bytes) => reply(status, "application/json", Full::new(Bytes::from(bytes)).boxed()),
        Err(error) => refused(StatusCode::INTERNAL_SERVER_ERROR, "invalid", &format!("the answer could not be written: {error}")),
    }
}

/// A refusal as today's wire carries it: `{"error": {"message", "code"}}`.
fn refused(status: StatusCode, code: &str, message: &str) -> Reply {
    error_reply(status, json!({ "message": message, "code": code }))
}

/// A handler's refusal; a call forwarded to another machine carries that machine's fault as
/// `machine` beside the words.
fn handler_refused(Refusal { kind, why }: &Refusal) -> Reply {
    let mut error = json!({ "message": why, "code": code(kind) });
    if let RefusalKind::Machine(fault) = kind {
        error["machine"] = json!(fault);
    }
    error_reply(StatusCode::BAD_REQUEST, error)
}

fn error_reply(status: StatusCode, error: Value) -> Reply {
    let body = json!({ "error": error }).to_string();
    reply(status, "application/json", Full::new(Bytes::from(body)).boxed())
}

fn reply(status: StatusCode, content_type: &'static str, body: Body) -> Reply {
    let mut response = Response::new(body);
    *response.status_mut() = status;
    response.headers_mut().insert(CONTENT_TYPE, hyper::header::HeaderValue::from_static(content_type));
    response
}

fn code(kind: &RefusalKind) -> &'static str {
    match kind {
        RefusalKind::Unknown { .. } => "unknown",
        RefusalKind::Unreachable => "unreachable",
        RefusalKind::Gone => "gone",
        RefusalKind::Denied => "denied",
        RefusalKind::Invalid => "invalid",
        RefusalKind::Machine(_) => "machine-unavailable",
    }
}
