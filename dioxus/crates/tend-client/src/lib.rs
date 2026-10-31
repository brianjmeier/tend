use std::fmt;
use std::path::PathBuf;

use bytes::{Buf, Bytes};
use http_body_util::{BodyExt, Full};
use hyper::body::Incoming;
use hyper::header::{AUTHORIZATION, HeaderValue};
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tend_wire::Procedure;
use tend_wire::board::{BoardEvent, Snapshot};
use tend_wire::r#gen::sessions;
use tend_wire::r#gen::types::Health;
use tend_wire::next::{HoldLine, MachineFault};
use tend_wire::stream::{BOARD_MAX_BYTES, BuildId, StreamReader, WireError};
use tend_wire::transcript::Transcript;
use tokio::net::UnixStream;

/// Why a call failed. `Io` (the socket was not reached) and `Request` (it could not be built) sent
/// nothing; `Http` failed once connected, so the request may have reached the daemon. `Machine` is a
/// refusal of a call the daemon forwarded to another machine, which did not answer it.
#[derive(Debug)]
pub enum ClientError {
    Io(std::io::Error),
    Http(hyper::Error),
    Request(hyper::http::Error),
    Status(StatusCode, String),
    Refused { code: Option<String>, message: String },
    Machine(MachineFault),
    Json(serde_json::Error),
    Wire(WireError),
}

impl fmt::Display for ClientError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(error) => write!(f, "socket: {error}"),
            Self::Http(error) => write!(f, "http: {error}"),
            Self::Request(error) => write!(f, "request: {error}"),
            Self::Status(status, body) => write!(f, "daemon answered {status}: {body}"),
            Self::Refused { code: Some(code), message } => write!(f, "daemon refused ({code}): {message}"),
            Self::Refused { code: None, message } => write!(f, "daemon refused: {message}"),
            Self::Machine(fault) => write!(f, "{fault}"),
            Self::Json(error) => write!(f, "answer: {error}"),
            Self::Wire(error) => write!(f, "stream: {error}"),
        }
    }
}

impl std::error::Error for ClientError {}

impl From<std::io::Error> for ClientError {
    fn from(error: std::io::Error) -> Self {
        Self::Io(error)
    }
}

impl From<hyper::Error> for ClientError {
    fn from(error: hyper::Error) -> Self {
        Self::Http(error)
    }
}

impl From<hyper::http::Error> for ClientError {
    fn from(error: hyper::http::Error) -> Self {
        Self::Request(error)
    }
}

impl From<serde_json::Error> for ClientError {
    fn from(error: serde_json::Error) -> Self {
        Self::Json(error)
    }
}

impl From<WireError> for ClientError {
    fn from(error: WireError) -> Self {
        Self::Wire(error)
    }
}

#[derive(Deserialize)]
struct Refusal {
    error: RefusalBody,
}

#[derive(Deserialize)]
struct RefusalBody {
    message: String,
    code: Option<String>,
    machine: Option<serde_json::Value>,
}

pub struct Client {
    socket: PathBuf,
    /// The bearer this client sends: the app's credential, or the session's it speaks for.
    bearer: Option<HeaderValue>,
}

/// What became of one MCP message handed to the daemon.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum McpPosted {
    /// The daemon's JSON-RPC answer, as it sent it.
    Answer(String),
    /// A notification, taken.
    Accepted,
    /// Not taken, in the daemon's words: a credential it does not know, say.
    Refused(String),
}

impl Client {
    /// A client that sends no credential: the TS daemon's person, or a health probe.
    pub fn new(socket: impl Into<PathBuf>) -> Self {
        Self { socket: socket.into(), bearer: None }
    }

    /// The person's app, sending the credential its daemon minted for it with every request.
    ///
    /// # Errors
    /// `Request` when the credential cannot ride in a header.
    pub fn for_app(socket: impl Into<PathBuf>, credential: &str) -> Result<Self, ClientError> {
        Self::bearing(socket, credential)
    }

    /// A client that speaks for the session `credential` names, as an agent's helper does: every
    /// request carries the credential as its bearer.
    ///
    /// # Errors
    /// `Request` when the credential cannot ride in a header.
    pub fn for_session(socket: impl Into<PathBuf>, credential: &str) -> Result<Self, ClientError> {
        Self::bearing(socket, credential)
    }

    fn bearing(socket: impl Into<PathBuf>, credential: &str) -> Result<Self, ClientError> {
        let bearer = HeaderValue::from_str(&format!("Bearer {credential}")).map_err(hyper::http::Error::from)?;
        Ok(Self { socket: socket.into(), bearer: Some(bearer) })
    }

    /// Hands one MCP message, a JSON-RPC line, to the daemon's MCP endpoint as this client's session.
    pub async fn mcp(&self, message: &str) -> Result<McpPosted, ClientError> {
        let response = self.send(Method::POST, "/v1/mcp", Some(message.as_bytes().to_vec())).await?;
        let status = response.status();
        let text = String::from_utf8_lossy(&response.into_body().collect().await?.to_bytes()).into_owned();
        Ok(match status {
            StatusCode::OK => McpPosted::Answer(text),
            StatusCode::ACCEPTED => McpPosted::Accepted,
            _ => McpPosted::Refused(serde_json::from_str::<Refusal>(&text).map_or(text, |refusal| refusal.error.message)),
        })
    }

    /// The version of this client's session's tool listing: now, and again on every change.
    pub async fn tool_changes(&self) -> Result<ToolChanges, ClientError> {
        Ok(ToolChanges(self.feed("/v1/mcp/changes").await?))
    }

    pub async fn health(&self) -> Result<Health, ClientError> {
        let response = self.send(Method::GET, "/v1/health", None).await?;
        json_answer(response).await
    }

    /// Calls one procedure with its generated input and decodes its generated answer.
    pub async fn call<P: Procedure>(&self, input: &P::Input) -> Result<P::Output, ClientError> {
        self.post(P::NAME, input).await
    }

    /// `sessions.transcript`, decoded as the rows the app renders.
    pub async fn transcript(&self, input: &<sessions::Transcript as Procedure>::Input) -> Result<Transcript, ClientError> {
        self.post(sessions::Transcript::NAME, input).await
    }

    async fn post<I: Serialize, O: DeserializeOwned>(&self, procedure: &str, input: &I) -> Result<O, ClientError> {
        let body = serde_json::to_vec(input)?;
        let response = self.send(Method::POST, &format!("/v1/rpc/{procedure}"), Some(body)).await?;
        json_answer(response).await
    }

    pub async fn board(&self) -> Result<BoardStream, ClientError> {
        Ok(BoardStream { lines: self.feed("/v1/board/stream").await?, reader: StreamReader::new(BOARD_MAX_BYTES), build_id: None, latest: None })
    }

    /// Holds the daemon still for an update, as only the person's app may: it says how many
    /// sessions still work until none does, then that it holds.
    pub async fn update_hold(&self) -> Result<UpdateHold, ClientError> {
        Ok(UpdateHold(self.feed("/v1/update/hold").await?))
    }

    async fn feed(&self, path: &str) -> Result<Lines, ClientError> {
        let response = self.send(Method::GET, path, None).await?;
        if response.status() != StatusCode::OK {
            return Err(refusal(response).await);
        }
        Ok(Lines { body: response.into_body(), buffer: Vec::new() })
    }

    async fn send(&self, method: Method, path: &str, body: Option<Vec<u8>>) -> Result<Response<Incoming>, ClientError> {
        let stream = UnixStream::connect(&self.socket).await?;
        let (mut sender, connection) = hyper::client::conn::http1::handshake(TokioIo::new(stream)).await?;
        tokio::spawn(connection);
        let mut request = Request::builder()
            .method(method)
            .uri(path)
            .header("host", "tend.local")
            .header("content-type", "application/json")
            .header("accept", "application/json");
        if let Some(bearer) = &self.bearer {
            request = request.header(AUTHORIZATION, bearer);
        }
        Ok(sender.send_request(request.body(Full::new(Bytes::from(body.unwrap_or_default())))?).await?)
    }
}

async fn json_answer<O: DeserializeOwned>(response: Response<Incoming>) -> Result<O, ClientError> {
    if response.status() != StatusCode::OK {
        return Err(refusal(response).await);
    }
    let body = response.into_body().collect().await?.aggregate();
    Ok(serde_json::from_reader(body.reader())?)
}

async fn refusal(response: Response<Incoming>) -> ClientError {
    let status = response.status();
    let body = match response.into_body().collect().await {
        Ok(collected) => collected.to_bytes(),
        Err(error) => return error.into(),
    };
    match serde_json::from_slice::<Refusal>(&body) {
        Ok(Refusal { error }) if status == StatusCode::BAD_REQUEST => match error.machine.and_then(|machine| serde_json::from_value(machine).ok()) {
            Some(fault) => ClientError::Machine(fault),
            None => ClientError::Refused { code: error.code, message: error.message },
        },
        _ => ClientError::Status(status, String::from_utf8_lossy(&body).into_owned()),
    }
}

/// A daemon's feed, line by line; no line may pass the board's limit.
#[derive(Debug)]
struct Lines {
    body: Incoming,
    buffer: Vec<u8>,
}

impl Lines {
    async fn next(&mut self) -> Result<Option<Vec<u8>>, ClientError> {
        loop {
            if let Some(end) = self.buffer.iter().position(|byte| *byte == b'\n') {
                return Ok(Some(self.buffer.drain(..=end).collect()));
            }
            let Some(frame) = self.body.frame().await else { return Ok(None) };
            if let Ok(data) = frame?.into_data() {
                self.buffer.extend_from_slice(&data);
            }
            if self.buffer.len() > BOARD_MAX_BYTES {
                return Err(WireError::TooLarge.into());
            }
        }
    }
}

/// The versions of a session's tool listing as the daemon sends them, until it ends the feed.
#[derive(Debug)]
pub struct ToolChanges(Lines);

#[derive(Deserialize)]
struct ToolVersion {
    version: String,
}

impl ToolChanges {
    pub async fn next(&mut self) -> Result<Option<String>, ClientError> {
        let Some(line) = self.0.next().await? else { return Ok(None) };
        Ok(Some(serde_json::from_slice::<ToolVersion>(&line)?.version))
    }
}

/// The daemon's update hold as the app keeps it. Dropping it closes its connection, which lets the
/// hold go, so an app that ends never leaves its daemon held.
#[derive(Debug)]
pub struct UpdateHold(Lines);

impl UpdateHold {
    /// The next line the hold says; `None` once the daemon ended it, holding nothing.
    pub async fn next(&mut self) -> Result<Option<HoldLine>, ClientError> {
        let Some(line) = self.0.next().await? else { return Ok(None) };
        Ok(Some(serde_json::from_slice(&line)?))
    }
}

pub struct BoardStream {
    lines: Lines,
    reader: StreamReader<BoardEvent>,
    build_id: Option<BuildId>,
    latest: Option<Snapshot>,
}

impl BoardStream {
    pub async fn next(&mut self) -> Result<Option<&Snapshot>, ClientError> {
        while let Some(line) = self.lines.next().await? {
            match self.reader.line(&line)? {
                Some(BoardEvent::Hello { build_id, .. }) => self.build_id = Some(build_id),
                Some(BoardEvent::Snapshot { snapshot }) => {
                    self.latest = Some(snapshot);
                    return Ok(self.latest.as_ref());
                }
                Some(BoardEvent::Status { .. }) | None => {}
            }
        }
        Ok(None)
    }

    pub fn latest(&self) -> Option<&Snapshot> {
        self.latest.as_ref()
    }

    pub fn build_id(&self) -> Option<&BuildId> {
        self.build_id.as_ref()
    }
}
