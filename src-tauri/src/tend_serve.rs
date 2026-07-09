//! Localhost HTTP/SSE transport for the Tend renderer.
//!
//! This is a *second mode* of the same binary: `tend-tauri serve [host:port]`
//! serves the built React renderer plus two data routes (`POST /invoke`,
//! `GET /events`) that reuse the **exact** command handlers the Tauri desktop
//! path uses. Canonical authority is preserved because the POST handler funnels
//! the raw renderer envelope through `crate::dispatch_tend`, which runs the
//! same `load_tend_app_state` + `authorized_*` rehydration as desktop.
//!
//! Implemented on `std::net::TcpListener` to keep dependencies minimal (no new
//! crates) and to match the synchronous, `std::thread`-based style of the rest
//! of the codebase.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{sync_channel, Receiver, SyncSender, TrySendError};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::Value;

use crate::tend_journal::{JournalTail, JournalTailManager, TEND_JOURNAL_RECORDS};
use crate::tend_terminal::{EventSink, TerminalManager};
use crate::{dispatch_tend, DispatchRequest, IpcResult, JournalTailState, TerminalManagerState};

const KEEPALIVE_INTERVAL: Duration = Duration::from_secs(15);
const MAX_REQUEST_BODY: usize = 4 * 1024 * 1024;
/// Per-connection read/write timeouts (slow-loris / stalled-write guard).
const READ_TIMEOUT: Duration = Duration::from_secs(15);
const WRITE_TIMEOUT: Duration = Duration::from_secs(30);
/// Bounded SSE buffer: a slow subscriber drops frames instead of growing memory.
const SSE_BUFFER: usize = 512;
/// Journal tail (per-connection): poll cadence + max records per SSE frame. A
/// slow client simply blocks on the write (Connection: close), so no unbounded
/// buffer grows — the tail advances only as fast as frames flush.
const JOURNAL_POLL: Duration = Duration::from_millis(300);
const JOURNAL_SSE_BATCH: usize = 200;
/// Header-section caps (memory guard on the request reader).
const MAX_HEADER_LINES: usize = 200;
const MAX_LINE_BYTES: usize = 16 * 1024;

/// Subscriber key: (sessionId, terminalId).
type SubKey = (String, String);

/// `EventSink` that fans terminal output out to SSE subscribers.
///
/// This is the same trait the Tauri `AppHandleSink` implements; the only
/// difference is the fan-out target. Each subscriber registers its
/// `(sessionId, terminalId)` and receives only frames whose payload matches.
pub struct BroadcastSink {
    next_id: Mutex<u64>,
    subscribers: Mutex<Vec<Subscriber>>,
}

struct Subscriber {
    id: u64,
    key: SubKey,
    sender: SyncSender<String>,
}

impl BroadcastSink {
    pub fn new() -> Self {
        Self {
            next_id: Mutex::new(0),
            subscribers: Mutex::new(Vec::new()),
        }
    }

    /// Register an SSE subscriber for a specific terminal. Returns the receiver
    /// of pre-formatted SSE frames and a guard id used to unsubscribe.
    fn subscribe(&self, key: SubKey) -> (u64, Receiver<String>) {
        let (sender, receiver) = sync_channel(SSE_BUFFER);
        let id = {
            let mut next = self.next_id.lock().unwrap();
            *next += 1;
            *next
        };
        self.subscribers
            .lock()
            .unwrap()
            .push(Subscriber { id, key, sender });
        (id, receiver)
    }

    fn unsubscribe(&self, id: u64) {
        self.subscribers.lock().unwrap().retain(|sub| sub.id != id);
    }
}

impl EventSink for BroadcastSink {
    fn emit(&self, name: &str, payload: Value) {
        let session_id = payload
            .get("sessionId")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let terminal_id = payload
            .get("terminalId")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let frame = format!("event: {}\ndata: {}\n\n", name, payload);
        let mut subscribers = self.subscribers.lock().unwrap();
        subscribers.retain(|sub| {
            if sub.key.0 != session_id || sub.key.1 != terminal_id {
                return true;
            }
            // Keep slow subscribers (drop the frame); remove only hung-up ones.
            match sub.sender.try_send(frame.clone()) {
                Ok(()) => true,
                Err(TrySendError::Full(_)) => true,
                Err(TrySendError::Disconnected(_)) => false,
            }
        });
    }
}

/// Per-process serve context shared across worker threads.
struct ServeContext {
    token: String,
    renderer_dir: PathBuf,
    terminal_state: TerminalManagerState,
    journal_tail_state: JournalTailState,
    broadcast: Arc<BroadcastSink>,
    origin: String,
}

/// Parsed HTTP request (the subset we need).
struct HttpRequest {
    method: String,
    path: String,
    query: HashMap<String, String>,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

impl HttpRequest {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(&name.to_ascii_lowercase()).map(String::as_str)
    }

    fn bearer_or_query_token(&self) -> Option<String> {
        if let Some(token) = self.bearer_token() {
            return Some(token);
        }
        self.query.get("token").cloned()
    }

    /// Bearer-header token only (no query fallback). Used for `POST /invoke` so
    /// the token never lands in access logs, browser history, or Referer.
    fn bearer_token(&self) -> Option<String> {
        self.header("authorization")
            .and_then(|auth| auth.strip_prefix("Bearer "))
            .map(|rest| rest.trim().to_string())
    }
}

/// A buffered HTTP response (used for everything except the streaming SSE body).
struct HttpResponse {
    status: u16,
    reason: &'static str,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl HttpResponse {
    fn new(status: u16, reason: &'static str) -> Self {
        Self {
            status,
            reason,
            headers: Vec::new(),
            body: Vec::new(),
        }
    }

    fn with_header(mut self, name: &str, value: &str) -> Self {
        self.headers.push((name.to_string(), value.to_string()));
        self
    }

    fn with_body(mut self, content_type: &str, body: Vec<u8>) -> Self {
        self.headers
            .push(("Content-Type".to_string(), content_type.to_string()));
        self.body = body;
        self
    }

    fn text(status: u16, reason: &'static str, message: &str) -> Self {
        HttpResponse::new(status, reason).with_body("text/plain; charset=utf-8", message.as_bytes().to_vec())
    }

    fn json(value: &Value) -> Self {
        HttpResponse::new(200, "OK")
            .with_body("application/json", value.to_string().into_bytes())
    }

    fn write_to(&self, stream: &mut TcpStream) -> std::io::Result<()> {
        let mut head = format!("HTTP/1.1 {} {}\r\n", self.status, self.reason);
        for (name, value) in &self.headers {
            head.push_str(&format!("{name}: {value}\r\n"));
        }
        head.push_str(&format!("Content-Length: {}\r\n", self.body.len()));
        head.push_str("Connection: close\r\n\r\n");
        stream.write_all(head.as_bytes())?;
        stream.write_all(&self.body)?;
        stream.flush()
    }
}

/// Entry point for serve mode. `addr_opt` is an optional `host:port`; defaults
/// to `127.0.0.1:0` (OS-assigned port). Hosts other than loopback are rejected.
pub fn run_serve(addr_opt: Option<String>) -> std::io::Result<()> {
    let addr = resolve_loopback_addr(addr_opt.as_deref())?;
    let listener = TcpListener::bind(&addr)?;
    let local = listener.local_addr()?;

    let token = generate_token()?;
    let origin = format!("http://{local}");
    let broadcast = Arc::new(BroadcastSink::new());
    let terminal_state = TerminalManagerState(Arc::new(Mutex::new(TerminalManager::new(
        broadcast.clone() as Arc<dyn EventSink + Send + Sync>,
    ))));
    // Serve's journal push is per-connection SSE (the /journal loop), not the
    // shared desktop thread; this manager exists only to satisfy dispatch_tend's
    // signature (a `tend_journal_subscribe` over /invoke returns local-only push
    // metadata but the browser drives push through the SSE URL, not /invoke).
    let journal_tail_state = JournalTailState(Arc::new(JournalTailManager::new(
        broadcast.clone() as Arc<dyn EventSink + Send + Sync>,
    )));
    let context = Arc::new(ServeContext {
        token,
        renderer_dir: resolve_renderer_dir(),
        terminal_state,
        journal_tail_state,
        broadcast,
        origin: origin.clone(),
    });

    // One stdout line for the launcher to scrape.
    println!(
        "TEND_SERVE_URL=http://{local}/?token={}",
        context.token
    );

    for stream in listener.incoming() {
        let Ok(stream) = stream else { continue };
        let context = Arc::clone(&context);
        // One worker thread per connection so a long-lived SSE stream never
        // blocks `/invoke` requests.
        std::thread::spawn(move || {
            let _ = serve_connection(stream, context);
        });
    }
    Ok(())
}

fn serve_connection(mut stream: TcpStream, context: Arc<ServeContext>) -> std::io::Result<()> {
    let _ = stream.set_read_timeout(Some(READ_TIMEOUT));
    let _ = stream.set_write_timeout(Some(WRITE_TIMEOUT));
    let request = match read_request(&mut stream) {
        Ok(request) => request,
        Err(_) => {
            return HttpResponse::text(400, "Bad Request", "malformed request").write_to(&mut stream);
        }
    };

    // SSE is special: it holds the connection open and streams frames itself.
    if request.method == "GET" && request.path == "/events" {
        return serve_events(&mut stream, &request, &context);
    }
    if request.method == "GET" && request.path == "/journal" {
        return serve_journal(&mut stream, &request, &context);
    }

    let response = route(&request, &context);
    response.write_to(&mut stream)
}

/// Pure routing core for buffered responses. Kept separate from socket I/O so it
/// is unit-testable without binding a port.
fn route(request: &HttpRequest, context: &ServeContext) -> HttpResponse {
    let cors_origin = context.origin.as_str();

    if request.method == "OPTIONS" {
        return HttpResponse::new(204, "No Content")
            .with_header("Access-Control-Allow-Origin", cors_origin)
            .with_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            .with_header("Access-Control-Allow-Headers", "authorization, content-type")
            .with_header("Access-Control-Max-Age", "600")
            .with_header("Referrer-Policy", "no-referrer");
    }

    // Reject cross-origin requests outright (defense-in-depth with the token).
    if let Some(origin) = request.header("origin") {
        if origin != cors_origin {
            return HttpResponse::text(403, "Forbidden", "origin not allowed");
        }
    }

    match (request.method.as_str(), request.path.as_str()) {
        ("POST", "/invoke") => handle_invoke(request, context),
        ("GET", "/config.js") => handle_config_js(context),
        ("GET", path) => handle_static(path, context),
        _ => HttpResponse::text(404, "Not Found", "not found"),
    }
    .with_header("Referrer-Policy", "no-referrer")
    .with_header("X-Content-Type-Options", "nosniff")
    // Blocks a cross-origin page from reading the token-bearing /config.js (or any
    // renderer resource) via a no-cors <script>/<img> load, which skips CORS/Origin.
    .with_header("Cross-Origin-Resource-Policy", "same-origin")
    .with_header("Access-Control-Allow-Origin", cors_origin)
}

fn handle_invoke(request: &HttpRequest, context: &ServeContext) -> HttpResponse {
    // /invoke can set headers, so require the Bearer token only — never the
    // query-string fallback (which would leak into logs/history/Referer).
    if !token_ok_bearer(request, context) {
        return HttpResponse::text(401, "Unauthorized", "missing or invalid token");
    }
    if request.body.len() > MAX_REQUEST_BODY {
        return HttpResponse::text(413, "Payload Too Large", "request body too large");
    }
    let dispatch_request: DispatchRequest = match serde_json::from_slice(&request.body) {
        Ok(value) => value,
        Err(error) => {
            return HttpResponse::text(
                400,
                "Bad Request",
                &format!("invalid dispatch envelope: {error}"),
            )
        }
    };
    let result = dispatch_tend(
        &dispatch_request,
        &context.terminal_state,
        &context.journal_tail_state,
    );
    HttpResponse::json(&ipc_result_to_value(&result))
}

fn handle_config_js(context: &ServeContext) -> HttpResponse {
    let body = format!(
        "window.__TEND_SERVE__ = {{ token: {}, base: \"\" }};\n",
        serde_json::to_string(&context.token).unwrap_or_else(|_| "\"\"".to_string())
    );
    HttpResponse::new(200, "OK")
        .with_header("Cache-Control", "no-store")
        .with_body("text/javascript; charset=utf-8", body.into_bytes())
}

fn handle_static(path: &str, context: &ServeContext) -> HttpResponse {
    let rel = if path == "/" { "/index.html" } else { path };
    let rel = rel.trim_start_matches('/');
    // Path-traversal guard: reject any `..` component before touching disk.
    if Path::new(rel)
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return HttpResponse::text(403, "Forbidden", "path traversal rejected");
    }
    let resolved = context.renderer_dir.join(rel);
    let bytes = match std::fs::read(&resolved) {
        Ok(bytes) => bytes,
        Err(_) => return HttpResponse::text(404, "Not Found", "not found"),
    };
    HttpResponse::new(200, "OK").with_body(content_type_for(&resolved), bytes)
}

fn serve_events(
    stream: &mut TcpStream,
    request: &HttpRequest,
    context: &ServeContext,
) -> std::io::Result<()> {
    if let Some(response) = events_guard(request, context) {
        return response.write_to(stream);
    }
    let session_id = request.query.get("session").cloned().unwrap_or_default();
    let terminal_id = request
        .query
        .get("terminal")
        .cloned()
        .unwrap_or_else(|| "pi".to_string());
    if session_id.is_empty() {
        return HttpResponse::text(400, "Bad Request", "session is required").write_to(stream);
    }

    let head = "HTTP/1.1 200 OK\r\n\
        Content-Type: text/event-stream\r\n\
        Cache-Control: no-cache\r\n\
        Connection: keep-alive\r\n\
        Referrer-Policy: no-referrer\r\n\
        X-Content-Type-Options: nosniff\r\n\
        Cross-Origin-Resource-Policy: same-origin\r\n\
        Access-Control-Allow-Origin: "
        .to_string()
        + &context.origin
        + "\r\n\r\n";
    stream.write_all(head.as_bytes())?;
    stream.flush()?;

    let (sub_id, receiver) = context
        .broadcast
        .subscribe((session_id, terminal_id));

    let result = stream_events(stream, &receiver);
    context.broadcast.unsubscribe(sub_id);
    result
}

/// Journal tail SSE endpoint (`GET /journal?token=&segment=&offset=`). Token +
/// origin checked exactly like `/events`; a per-connection `JournalTail` (the
/// SAME reader the desktop thread uses) resumes from the query cursor and writes
/// TEND_JOURNAL_RECORDS frames whose `data` is the same {fromCursor, cursor,
/// records} payload a Tauri listener receives. Exits on client disconnect.
fn serve_journal(
    stream: &mut TcpStream,
    request: &HttpRequest,
    context: &ServeContext,
) -> std::io::Result<()> {
    if let Some(response) = events_guard(request, context) {
        return response.write_to(stream);
    }
    // Serve is a local loopback process, so the journal lives in the default
    // state dir (no per-request stateDir on an SSE GET).
    let journal_dir = match crate::tend_state::resolve_state_dir(&Value::Null) {
        Ok(dir) => dir.join("journal"),
        Err(error) => {
            return HttpResponse::text(400, "Bad Request", &error.message).write_to(stream)
        }
    };
    let cursor = journal_cursor_from_query(request);

    let head = "HTTP/1.1 200 OK\r\n\
        Content-Type: text/event-stream\r\n\
        Cache-Control: no-cache\r\n\
        Connection: keep-alive\r\n\
        Referrer-Policy: no-referrer\r\n\
        X-Content-Type-Options: nosniff\r\n\
        Cross-Origin-Resource-Policy: same-origin\r\n\
        Access-Control-Allow-Origin: "
        .to_string()
        + &context.origin
        + "\r\n\r\n";
    stream.write_all(head.as_bytes())?;
    stream.flush()?;

    let mut tail = JournalTail::new(journal_dir, cursor);
    stream_journal(stream, &mut tail)
}

/// Resume cursor from the `segment`/`offset` query params, falling back to the
/// journal's current end when either is absent (tail only new records).
fn journal_cursor_from_query(request: &HttpRequest) -> Value {
    let parse = |key: &str| request.query.get(key).and_then(|value| value.parse::<u64>().ok());
    match (parse("segment"), parse("offset")) {
        (Some(segment), Some(offset)) => serde_json::json!({ "segment": segment, "offset": offset }),
        _ => {
            let anchor = crate::tend_journal::journal_get(
                &serde_json::json!({ "latest": true }),
            );
            anchor
                .ok()
                .and_then(|value| value.get("cursor").cloned())
                .unwrap_or_else(|| serde_json::json!({ "segment": 1, "offset": 0 }))
        }
    }
}

/// Per-connection tail loop: tick the shared `JournalTail`, write a records frame
/// when there is one, sleep the poll cadence when idle. Keep-alives ride the
/// terminals' 15s interval (not the 300ms poll — that would be 3 frames/sec of
/// noise); a failed write (client gone) ends the loop, dropping the connection.
fn stream_journal(stream: &mut TcpStream, tail: &mut JournalTail) -> std::io::Result<()> {
    let mut last_write = std::time::Instant::now();
    loop {
        match tail.tick(JOURNAL_SSE_BATCH) {
            Some(payload) => {
                let frame = format!("event: {}\ndata: {}\n\n", TEND_JOURNAL_RECORDS, payload);
                if stream.write_all(frame.as_bytes()).is_err() || stream.flush().is_err() {
                    return Ok(());
                }
                last_write = std::time::Instant::now();
            }
            None => {
                if last_write.elapsed() >= KEEPALIVE_INTERVAL {
                    if stream.write_all(b": keep-alive\n\n").is_err() || stream.flush().is_err() {
                        return Ok(());
                    }
                    last_write = std::time::Instant::now();
                }
                std::thread::sleep(JOURNAL_POLL);
            }
        }
    }
}

fn stream_events(stream: &mut TcpStream, receiver: &Receiver<String>) -> std::io::Result<()> {
    loop {
        match receiver.recv_timeout(KEEPALIVE_INTERVAL) {
            Ok(frame) => {
                if stream.write_all(frame.as_bytes()).is_err() || stream.flush().is_err() {
                    return Ok(());
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                if stream.write_all(b": keep-alive\n\n").is_err() || stream.flush().is_err() {
                    return Ok(());
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => return Ok(()),
        }
    }
}

fn token_ok(request: &HttpRequest, context: &ServeContext) -> bool {
    match request.bearer_or_query_token() {
        Some(token) => constant_time_eq(token.as_bytes(), context.token.as_bytes()),
        None => false,
    }
}

/// Bearer-header-only token check (no query fallback) for `POST /invoke`.
fn token_ok_bearer(request: &HttpRequest, context: &ServeContext) -> bool {
    match request.bearer_token() {
        Some(token) => constant_time_eq(token.as_bytes(), context.token.as_bytes()),
        None => false,
    }
}

/// Security precheck for the SSE route: reject cross-origin first, then require a
/// valid token (which may ride in the query because EventSource cannot set
/// headers). Returns an error response to send, or `None` to proceed.
fn events_guard(request: &HttpRequest, context: &ServeContext) -> Option<HttpResponse> {
    if let Some(origin) = request.header("origin") {
        if origin != context.origin {
            return Some(HttpResponse::text(403, "Forbidden", "origin not allowed"));
        }
    }
    if !token_ok(request, context) {
        return Some(HttpResponse::text(401, "Unauthorized", "missing or invalid token"));
    }
    None
}

/// Constant-time comparison to avoid timing oracles on the bearer token.
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (left, right) in a.iter().zip(b.iter()) {
        diff |= left ^ right;
    }
    diff == 0
}

fn ipc_result_to_value(result: &IpcResult) -> Value {
    serde_json::to_value(result).unwrap_or_else(|_| {
        serde_json::json!({ "ok": false, "code": "SERIALIZE_FAILED", "message": "could not serialize result" })
    })
}

/// 256-bit hex token sourced from `/dev/urandom` (no extra crate).
fn generate_token() -> std::io::Result<String> {
    let mut bytes = [0u8; 32];
    let mut file = std::fs::File::open("/dev/urandom")?;
    file.read_exact(&mut bytes)?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

fn resolve_loopback_addr(addr_opt: Option<&str>) -> std::io::Result<String> {
    let Some(addr) = addr_opt else {
        return Ok("127.0.0.1:0".to_string());
    };
    let host = addr.rsplit_once(':').map(|(host, _)| host).unwrap_or(addr);
    let host = host.trim();
    let is_loopback = host == "127.0.0.1" || host == "localhost" || host == "::1";
    if !is_loopback {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            format!("refusing to bind non-loopback host: {host}"),
        ));
    }
    // Normalize bare host to host:0 if no port was supplied.
    if addr.contains(':') {
        Ok(addr.to_string())
    } else {
        Ok(format!("{addr}:0"))
    }
}

/// Locate the built React renderer next to the `src-tauri` crate.
fn resolve_renderer_dir() -> PathBuf {
    if let Ok(dir) = std::env::var("TEND_RENDERER_DIR") {
        return PathBuf::from(dir);
    }
    // CARGO_MANIFEST_DIR points at src-tauri; dist/renderer is its sibling.
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest
        .parent()
        .map(|parent| parent.join("dist").join("renderer"))
        .unwrap_or_else(|| PathBuf::from("dist/renderer"))
}

fn content_type_for(path: &Path) -> &'static str {
    match path.extension().and_then(|ext| ext.to_str()) {
        Some("html") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        _ => "application/octet-stream",
    }
}

/// Minimal HTTP/1.1 request reader: request line, headers, and a
/// `Content-Length`-framed body.
fn read_request(stream: &mut TcpStream) -> std::io::Result<HttpRequest> {
    let mut reader = BufReader::new(stream.try_clone()?);

    let mut request_line = String::new();
    read_line_capped(&mut reader, &mut request_line)?;
    let mut parts = request_line.trim_end().split_whitespace();
    let method = parts.next().unwrap_or_default().to_string();
    let target = parts.next().unwrap_or_default().to_string();

    let (path, query) = split_path_query(&target);

    let mut headers = HashMap::new();
    let mut header_count = 0usize;
    loop {
        let mut line = String::new();
        let read = read_line_capped(&mut reader, &mut line)?;
        if read == 0 {
            break;
        }
        let trimmed = line.trim_end();
        if trimmed.is_empty() {
            break;
        }
        header_count += 1;
        if header_count > MAX_HEADER_LINES {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "too many request headers",
            ));
        }
        if let Some((name, value)) = trimmed.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }

    let content_length = headers
        .get("content-length")
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(0)
        .min(MAX_REQUEST_BODY);
    let mut body = vec![0u8; content_length];
    if content_length > 0 {
        reader.read_exact(&mut body)?;
    }

    Ok(HttpRequest {
        method,
        path,
        query,
        headers,
        body,
    })
}

/// Read one line but never buffer more than `MAX_LINE_BYTES`, so a giant header
/// line (or a slow-loris with no newline) cannot exhaust memory before the
/// read timeout fires.
fn read_line_capped(reader: &mut BufReader<TcpStream>, line: &mut String) -> std::io::Result<usize> {
    let read = reader.by_ref().take(MAX_LINE_BYTES as u64).read_line(line)?;
    if read >= MAX_LINE_BYTES && !line.ends_with('\n') {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "request line too long",
        ));
    }
    Ok(read)
}

fn split_path_query(target: &str) -> (String, HashMap<String, String>) {
    match target.split_once('?') {
        None => (target.to_string(), HashMap::new()),
        Some((path, raw_query)) => {
            let mut query = HashMap::new();
            for pair in raw_query.split('&') {
                if pair.is_empty() {
                    continue;
                }
                let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
                query.insert(percent_decode(key), percent_decode(value));
            }
            (path.to_string(), query)
        }
    }
}

fn percent_decode(input: &str) -> String {
    let mut bytes = Vec::with_capacity(input.len());
    let raw = input.as_bytes();
    let mut index = 0;
    while index < raw.len() {
        match raw[index] {
            b'%' if index + 2 < raw.len() => {
                let hi = hex_value(raw[index + 1]);
                let lo = hex_value(raw[index + 2]);
                if let (Some(hi), Some(lo)) = (hi, lo) {
                    bytes.push(hi << 4 | lo);
                    index += 3;
                } else {
                    bytes.push(raw[index]);
                    index += 1;
                }
            }
            b'+' => {
                bytes.push(b' ');
                index += 1;
            }
            other => {
                bytes.push(other);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&bytes).to_string()
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::Mutex;
    use std::time::{SystemTime, UNIX_EPOCH};

    use crate::tend_terminal::{TerminalManager, TEND_TERMINAL_OUTPUT};
    use serde_json::json;

    fn test_context(renderer_dir: PathBuf) -> ServeContext {
        let broadcast = Arc::new(BroadcastSink::new());
        let terminal_state = TerminalManagerState(Arc::new(Mutex::new(TerminalManager::new(
            broadcast.clone() as Arc<dyn EventSink + Send + Sync>,
        ))));
        let journal_tail_state = JournalTailState(Arc::new(JournalTailManager::new(
            broadcast.clone() as Arc<dyn EventSink + Send + Sync>,
        )));
        ServeContext {
            token: "secret-token".to_string(),
            renderer_dir,
            terminal_state,
            journal_tail_state,
            broadcast,
            origin: "http://127.0.0.1:7777".to_string(),
        }
    }

    fn request(
        method: &str,
        path: &str,
        token: Option<&str>,
        body: &[u8],
    ) -> HttpRequest {
        let mut headers = HashMap::new();
        if let Some(token) = token {
            headers.insert("authorization".to_string(), format!("Bearer {token}"));
        }
        HttpRequest {
            method: method.to_string(),
            path: path.to_string(),
            query: HashMap::new(),
            headers,
            body: body.to_vec(),
        }
    }

    fn make_state_fixture() -> String {
        let root = std::env::temp_dir().join(format!(
            "pi-contexts-serve-state-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(root.join("contexts")).unwrap();
        fs::create_dir_all(root.join("sessions")).unwrap();
        fs::write(
            root.join("contexts").join("working.json"),
            json!({ "kind": "context", "id": "working", "name": "Working Context" }).to_string(),
        )
        .unwrap();
        fs::write(
            root.join("sessions").join("work-1.json"),
            json!({
                "id": "work-1",
                "contextId": "working",
                "status": "running",
                "updatedAt": "2026-06-16T00:00:00.000Z"
            })
            .to_string(),
        )
        .unwrap();
        root.to_string_lossy().to_string()
    }

    #[test]
    fn invoke_with_valid_token_reuses_dispatch_tend() {
        let state_dir = make_state_fixture();
        let context = test_context(PathBuf::from("/nonexistent"));
        let body = json!({
            "command": "tend_board_get",
            "request": { "stateDir": state_dir }
        })
        .to_string();
        let response = route(
            &request("POST", "/invoke", Some("secret-token"), body.as_bytes()),
            &context,
        );
        assert_eq!(response.status, 200);
        let parsed: Value = serde_json::from_slice(&response.body).unwrap();
        assert_eq!(parsed["ok"], true);
        assert_eq!(parsed["data"]["summary"]["sessions"], 1);

        // Deep-equal against a direct dispatch_tend call: same envelope in,
        // same result out -- proves reuse, not a fork.
        let direct = dispatch_tend(
            &serde_json::from_str::<DispatchRequest>(&body).unwrap(),
            &context.terminal_state,
            &context.journal_tail_state,
        );
        assert_eq!(parsed, ipc_result_to_value(&direct));
    }

    #[test]
    fn invoke_without_token_is_rejected_before_dispatch() {
        let state_dir = make_state_fixture();
        let context = test_context(PathBuf::from("/nonexistent"));
        let body = json!({
            "command": "tend_board_get",
            "request": { "stateDir": state_dir }
        })
        .to_string();
        let response = route(
            &request("POST", "/invoke", None, body.as_bytes()),
            &context,
        );
        assert_eq!(response.status, 401);
        // Body must not contain a successful board payload.
        let text = String::from_utf8_lossy(&response.body);
        assert!(!text.contains("summary"));
    }

    #[test]
    fn invoke_with_wrong_token_is_rejected() {
        let context = test_context(PathBuf::from("/nonexistent"));
        let body = json!({ "command": "tend_board_get", "request": {} }).to_string();
        let response = route(
            &request("POST", "/invoke", Some("wrong-token"), body.as_bytes()),
            &context,
        );
        assert_eq!(response.status, 401);
    }

    #[test]
    fn invoke_preserves_canonical_authority_over_http() {
        // Build a trusted board (loaded locally from stateDir). The renderer
        // envelope forges a `session` object claiming a session id that is NOT in
        // the board, plus a forged workspace/transport. Because `dispatch_tend`
        // runs the same `load_tend_app_state` + authority strip as desktop, a
        // command may only operate on a session that EXISTS in the trusted board
        // (which the forged `session` object cannot fake) — so this is rejected as
        // SESSION_NOT_FOUND, proving the property holds over HTTP because it is the
        // same code, not a transport-specific handler.
        //
        // Note: forged ssh/transport fields live inside the claimed `session`,
        // not at the request top level, because the top-level transport governs
        // *board loading* (a separate, also-authorized concern); putting them on
        // `session` exercises the terminal authority strip specifically.
        let state_dir = make_state_fixture();
        let context = test_context(PathBuf::from("/nonexistent"));
        let body = json!({
            "command": "tend_session_terminal_attach",
            "request": {
                "stateDir": state_dir,
                "sessionId": "ghost-session",
                "session": {
                    "id": "ghost-session",
                    "contextId": "working",
                    "workspacePath": "/tmp/forged",
                    "piSessionFile": "/tmp/forged.json",
                    "sshTarget": "evilbox",
                    "transport": { "kind": "ssh", "target": "evilbox" }
                }
            }
        })
        .to_string();
        let response = route(
            &request("POST", "/invoke", Some("secret-token"), body.as_bytes()),
            &context,
        );
        assert_eq!(response.status, 200);
        let parsed: Value = serde_json::from_slice(&response.body).unwrap();
        assert_eq!(parsed["ok"], false);
        assert_eq!(parsed["code"], "SESSION_NOT_FOUND");
    }

    #[test]
    fn config_js_embeds_the_process_token() {
        let context = test_context(PathBuf::from("/nonexistent"));
        let response = route(&request("GET", "/config.js", None, &[]), &context);
        assert_eq!(response.status, 200);
        let body = String::from_utf8_lossy(&response.body);
        assert!(body.contains("window.__TEND_SERVE__"));
        assert!(body.contains("secret-token"));
    }

    #[test]
    fn static_route_serves_renderer_files_and_blocks_traversal() {
        let dir = std::env::temp_dir().join(format!(
            "pi-contexts-serve-renderer-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("index.html"), b"<main>ok</main>").unwrap();
        let context = test_context(dir);

        let root = route(&request("GET", "/", None, &[]), &context);
        assert_eq!(root.status, 200);
        assert!(String::from_utf8_lossy(&root.body).contains("ok"));

        let traversal = route(
            &request("GET", "/../Cargo.toml", None, &[]),
            &context,
        );
        assert_eq!(traversal.status, 403);
    }

    #[test]
    fn options_preflight_locks_origin_and_never_uses_wildcard() {
        let context = test_context(PathBuf::from("/nonexistent"));
        let response = route(&request("OPTIONS", "/invoke", None, &[]), &context);
        assert_eq!(response.status, 204);
        let origin = response
            .headers
            .iter()
            .find(|(name, _)| name == "Access-Control-Allow-Origin")
            .map(|(_, value)| value.clone())
            .unwrap();
        assert_eq!(origin, "http://127.0.0.1:7777");
        assert_ne!(origin, "*");
    }

    #[test]
    fn cross_origin_request_is_forbidden() {
        let context = test_context(PathBuf::from("/nonexistent"));
        let mut req = request("POST", "/invoke", Some("secret-token"), b"{}");
        req.headers
            .insert("origin".to_string(), "http://evil.example".to_string());
        let response = route(&req, &context);
        assert_eq!(response.status, 403);
    }

    #[test]
    fn loopback_bind_guard_accepts_loopback_and_rejects_public() {
        assert_eq!(
            resolve_loopback_addr(Some("127.0.0.1:0")).unwrap(),
            "127.0.0.1:0"
        );
        assert_eq!(
            resolve_loopback_addr(Some("localhost:8080")).unwrap(),
            "localhost:8080"
        );
        assert_eq!(resolve_loopback_addr(None).unwrap(), "127.0.0.1:0");
        assert!(resolve_loopback_addr(Some("0.0.0.0:0")).is_err());
        assert!(resolve_loopback_addr(Some("192.168.1.5:9000")).is_err());
    }

    #[test]
    fn broadcast_sink_routes_frames_to_matching_subscriber_only() {
        let sink = BroadcastSink::new();
        let (_id, rx) = sink.subscribe(("work-1".to_string(), "pi".to_string()));
        // Matching frame is delivered.
        sink.emit(
            TEND_TERMINAL_OUTPUT,
            json!({
                "sessionId": "work-1",
                "terminalId": "pi",
                "event": { "type": "output", "data": "hello" }
            }),
        );
        // Non-matching frame (different session) is filtered out.
        sink.emit(
            TEND_TERMINAL_OUTPUT,
            json!({
                "sessionId": "other",
                "terminalId": "pi",
                "event": { "type": "output", "data": "nope" }
            }),
        );
        let frame = rx.recv_timeout(Duration::from_secs(1)).expect("frame");
        assert!(frame.starts_with(&format!("event: {TEND_TERMINAL_OUTPUT}\n")));
        assert!(frame.contains("hello"));
        assert!(rx.recv_timeout(Duration::from_millis(50)).is_err());
    }

    #[test]
    fn constant_time_eq_matches_only_equal_slices() {
        assert!(constant_time_eq(b"abc", b"abc"));
        assert!(!constant_time_eq(b"abc", b"abd"));
        assert!(!constant_time_eq(b"abc", b"abcd"));
    }

    #[test]
    fn split_path_query_parses_token_and_decodes() {
        let (path, query) = split_path_query("/events?session=work%2D1&terminal=pi&token=abc");
        assert_eq!(path, "/events");
        assert_eq!(query.get("session").unwrap(), "work-1");
        assert_eq!(query.get("token").unwrap(), "abc");
    }

    #[test]
    fn invoke_rejects_query_only_token() {
        // /invoke must require the Bearer header; a query-string token (which
        // would leak into logs/history/Referer) is not accepted.
        let context = test_context(PathBuf::from("/nonexistent"));
        let mut req = request("POST", "/invoke", None, b"{}");
        req.query
            .insert("token".to_string(), "secret-token".to_string());
        let response = route(&req, &context);
        assert_eq!(response.status, 401);
    }

    #[test]
    fn config_js_response_sets_corp_and_nosniff() {
        let context = test_context(PathBuf::from("/nonexistent"));
        let response = route(&request("GET", "/config.js", None, &[]), &context);
        assert_eq!(response.status, 200);
        let has = |name: &str, val: &str| {
            response
                .headers
                .iter()
                .any(|(n, v)| n == name && v == val)
        };
        assert!(has("Cross-Origin-Resource-Policy", "same-origin"));
        assert!(has("X-Content-Type-Options", "nosniff"));
    }

    #[test]
    fn events_guard_enforces_origin_and_allows_same_origin_query_token() {
        let context = test_context(PathBuf::from("/nonexistent"));
        // Cross-origin EventSource is rejected.
        let mut cross = request("GET", "/events", Some("secret-token"), &[]);
        cross
            .headers
            .insert("origin".to_string(), "http://evil.example".to_string());
        assert_eq!(events_guard(&cross, &context).map(|r| r.status), Some(403));
        // Missing token is rejected.
        let no_token = request("GET", "/events", None, &[]);
        assert_eq!(events_guard(&no_token, &context).map(|r| r.status), Some(401));
        // Same-origin (no Origin header) with the token in the query is allowed
        // (EventSource cannot set headers).
        let mut ok = request("GET", "/events", None, &[]);
        ok.query
            .insert("token".to_string(), "secret-token".to_string());
        assert!(events_guard(&ok, &context).is_none());
    }
}
