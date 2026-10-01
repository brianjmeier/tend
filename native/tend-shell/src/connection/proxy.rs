//! The local door: an HTTP/1.1 server on 127.0.0.1 that answers the webview
//! from the sealed line. The trusted home can serve the page. A machine can
//! supply only API data, never the shell or assets. An authored view bundle
//! crosses as inert text to an opaque frame, never as script in this origin;
//! every allowed fetch leaves sealed and returns on loopback;
//! `http://127.0.0.1:<port>/` is a secure context to the webview, so the
//! phone's P-256 device key works exactly as it does behind https.
//!
//! This door enforces the browser origin and removes Origin on the sealed hop.
//! Endpoint session cookies require a browser-held possession gate.
//! The session nonce's answer, and no other, carries the audience of the
//! line that carried it — the route and the seal this door pinned —
//! whatever the home said, so the phone signs a session proof for this line
//! and no other (LD-10a); that answer is never cached, so the pin stays out
//! of the origin's storage. Every route's page shares this one origin, so
//! nothing one route serves may answer for the next: no page may register a
//! service worker, and only the home's answers may stay in the HTTP cache —
//! a machine's are all `no-store` and sandboxed if navigated as documents.
//! Bodies are bounded before collection, with a larger upload allowance;
//! answers stream chunk by chunk as the home sends them.

use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use sha2::{Digest, Sha256};

use bytes::Bytes;
use http_body_util::{combinators::BoxBody, BodyExt, Full, Limited, StreamBody};
use hyper::body::{Frame, Incoming};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use tokio::net::TcpListener;

use crate::connection::line::{LineBody, LineError, LineKeeper};
use crate::connection::trusted_app;

const HOP_HEADERS: &[&str] = &["connection", "keep-alive", "transfer-encoding", "upgrade", "content-length", "proxy-connection"];
/// What would let an answer outlive its line in the browser's HTTP cache.
const CACHE_HEADERS: &[&str] = &["cache-control", "expires"];
/// The door's word on who a proof over this line is for: `<route>.<fingerprint>`.
pub const AUDIENCE_HEADER: &str = "tend-line-audience";
/// The one answer that names the audience: the challenge a proof signs.
const NONCE_PATH: &str = "/v1/session/nonce";
/// A machine supplies only data through this origin. In particular, its
/// authored view bundle is executable JavaScript and cannot be imported here.
fn plain_v1_path(path: &str) -> bool {
    let path = path.split('?').next().unwrap_or(path);
    if !path.starts_with("/v1/") { return false; }
    /* The daemon and browser may decode or normalize in different orders.
       Admit one plain spelling only; an encoded slash, dot or letter could
       turn an apparently safe API path into executable /v1/views. */
    if path.bytes().any(|byte| byte == b'%' || byte == b'\\' || !byte.is_ascii() || byte.is_ascii_control()) || path.contains("//") { return false; }
    !path.split('/').any(|segment| segment == "." || segment == "..")
}
fn machine_api_path(path: &str) -> bool {
    let path = path.split('?').next().unwrap_or(path);
    let folded = path.to_ascii_lowercase();
    plain_v1_path(path) && folded != "/v1/views" && !folded.starts_with("/v1/views/")
}
fn machine_view_data_path(path: &str) -> bool {
    let path = path.split('?').next().unwrap_or(path);
    if !plain_v1_path(path) { return false; }
    let parts: Vec<_> = path.split('/').collect();
    parts.len() == 5 && parts[1] == "v1" && parts[2] == "views" &&
        !parts[3].is_empty() && parts[3].len() <= 80 && parts[3].bytes().enumerate().all(|(index, byte)| byte.is_ascii_alphanumeric() || (index > 0 && matches!(byte, b'_' | b'-'))) &&
        !parts[4].is_empty() && parts[4].bytes().all(|byte| byte.is_ascii_alphanumeric())
}
#[derive(Debug, PartialEq, Eq)]
enum MachineRoute { Api, ViewData, TrustedAsset, Refuse }

fn machine_route(method: &str, path: &str) -> MachineRoute {
    if method == "GET" && machine_view_data_path(path) { MachineRoute::ViewData }
    else if machine_api_path(path) { MachineRoute::Api }
    else if path.starts_with("/v1") { MachineRoute::Refuse }
    else if method == "GET" { MachineRoute::TrustedAsset }
    else { MachineRoute::Refuse }
}

fn origin_admitted(origin: Option<&str>, site: Option<&str>, expected: &str, trusted_asset: bool) -> bool {
    if trusted_asset && origin == Some("null") { return true; }
    origin.is_none_or(|origin| origin == expected) && site.is_none_or(|site| matches!(site, "same-origin" | "none"))
}

/// The launcher (tauri.localhost) enters the page by a top-level navigation,
/// which is cross-site by definition. A document load of the page is admitted
/// from anywhere; the API under /v1 never is.
fn page_navigation(method: &str, path: &str, mode: Option<&str>, destination: Option<&str>) -> bool {
    method == "GET" && mode == Some("navigate") && destination == Some("document") && path != "/v1" && !path.starts_with("/v1/")
}

fn trusted_asset_response_from(path: &str, files: &[(&str, &'static [u8])]) -> Response<Body> {
    if files.is_empty() {
        return plain(StatusCode::SERVICE_UNAVAILABLE, "This native build has no trusted mobile app.");
    }
    let Some(bytes) = trusted_app::asset_in(path, files) else { return plain(StatusCode::NOT_FOUND, "No bundled mobile asset at this path."); };
    let body = if matches!(path, "/" | "/index.html") {
        let html = String::from_utf8_lossy(bytes).replace("</head>", "<meta name=\"tend-isolated-machine-views\" content=\"required\"></head>");
        Bytes::from(html)
    } else { Bytes::from_static(bytes) };
    Response::builder().status(StatusCode::OK)
        .header("content-type", trusted_app::content_type(path))
        .header("cache-control", "no-store")
        .header("x-content-type-options", "nosniff")
        .header("access-control-allow-origin", "*")
        .body(Full::new(body).map_err(|never| match never {}).boxed())
        .unwrap_or_else(|_| plain(StatusCode::INTERNAL_SERVER_ERROR, "The trusted mobile asset could not be served."))
}
fn harden_machine_response(response: hyper::http::response::Builder) -> hyper::http::response::Builder {
    /* A machine API answer navigated as a document has an opaque sandbox;
       the response cannot become active content in the key origin. */
    let response = if response.headers_ref().is_some_and(|headers| !headers.contains_key("content-type")) {
        response.header("content-type", "application/octet-stream")
    } else { response };
    response.header("content-security-policy", "sandbox; default-src 'none'; script-src 'none'")
        .header("content-disposition", "attachment")
        .header("x-content-type-options", "nosniff")
}
/// Module imports require a JavaScript MIME type even with nosniff; reject
/// every active or unrecognized type rather than trusting disposition or CSP
/// on a subresource fetch. Known data types are all the machine may supply.
fn machine_active_content(headers: &[(String, String)]) -> bool {
    let types: Vec<_> = headers.iter().filter(|(name, _)| name.eq_ignore_ascii_case("content-type")).map(|(_, value)| value.as_str()).collect();
    if types.len() > 1 { return true; }
    let Some(value) = types.first() else { return false; }; // The door adds octet-stream.
    let mime = value.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    !matches!(mime.as_str(), "application/json" | "application/x-ndjson" | "application/x-tend-objects" |
        "application/octet-stream" | "text/plain" | "text/event-stream" |
        "image/png" | "image/jpeg" | "image/gif" | "image/webp")
}

enum DoorCommand {
    Replace { keeper: Arc<LineKeeper>, done: tokio::sync::oneshot::Sender<Result<(), String>> },
    Close,
}

pub struct LocalDoor {
    pub address: SocketAddr,
    commands: tokio::sync::mpsc::Sender<DoorCommand>,
    serving: Mutex<Option<tokio::task::JoinHandle<Result<(), String>>>>,
}

impl LocalDoor {
    pub fn url(&self) -> String {
        format!("http://{}/", self.address)
    }

    /// End every old HTTP connection before exposing the replacement keeper.
    /// The listener stays bound, so browser credential storage keeps its origin.
    pub async fn replace_keeper(&self, keeper: Arc<LineKeeper>) -> std::io::Result<()> {
        let (done, finished) = tokio::sync::oneshot::channel();
        self.commands.send(DoorCommand::Replace { keeper, done }).await
            .map_err(|_| std::io::Error::other("The local connection door has closed."))?;
        finished.await.map_err(|_| std::io::Error::other("The local connection replacement did not finish."))?
            .map_err(std::io::Error::other)
    }

    pub fn close(&self) {
        if self.commands.try_send(DoorCommand::Close).is_err() {
            if let Some(serving) = self.serving.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref() {
                serving.abort();
            }
        }
    }

    pub async fn close_joined(&self) -> Result<(), String> {
        self.close();
        let serving = self.serving.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
        if let Some(serving) = serving {
            return serving.await.map_err(|error| format!("The local connection could not drain: {error}"))?;
        }
        Ok(())
    }
}

impl Drop for LocalDoor {
    fn drop(&mut self) {
        if let Some(serving) = self.serving.get_mut().unwrap_or_else(std::sync::PoisonError::into_inner).take() {
            serving.abort();
        }
    }
}

/// Test/ephemeral entry. The native keeper uses open_at with its owned durable port.
pub async fn open(keeper: Arc<LineKeeper>) -> std::io::Result<LocalDoor> {
    open_at(keeper, 0).await
}

/// A nonzero owned port never falls back to an unrelated origin if occupied.
pub async fn open_at(keeper: Arc<LineKeeper>, port: u16) -> std::io::Result<LocalDoor> {
    let listener = TcpListener::bind(("127.0.0.1", port)).await?;
    open_listener(keeper, listener).await
}

pub async fn open_listener(mut keeper: Arc<LineKeeper>, listener: TcpListener) -> std::io::Result<LocalDoor> {
    let address = listener.local_addr()?;
    let (commands, mut incoming) = tokio::sync::mpsc::channel(8);
    let serving = tokio::spawn(async move {
        let mut connections = tokio::task::JoinSet::new();
        let mut session = Arc::new(Mutex::new(None));
        let mut cookie_name = Arc::new(format!("tend_proxy_session_{:x}", Sha256::digest(keeper.endpoint_key().as_bytes())));
        loop {
            tokio::select! {
                command = incoming.recv() => {
                    connections.abort_all();
                    let mut drain_failure = None;
                    while let Some(result) = connections.join_next().await {
                        if let Err(error) = result { if !error.is_cancelled() { drain_failure = Some(error.to_string()); } }
                    }
                    match command {
                        Some(DoorCommand::Replace { keeper: next, done }) => {
                            if let Err(error) = keeper.close_checked().await { drain_failure = Some(error); }
                            if let Some(error) = drain_failure {
                                next.close().await;
                                let _ = done.send(Err(error.clone()));
                                return Err(error);
                            }
                            keeper = next;
                            // A session belongs to this endpoint, never the shared browser origin.
                            session = Arc::new(Mutex::new(None));
                            cookie_name = Arc::new(format!("tend_proxy_session_{:x}", Sha256::digest(keeper.endpoint_key().as_bytes())));
                            if done.send(Ok(())).is_err() { /* The caller left after the owned switch completed. */ }
                        }
                        Some(DoorCommand::Close) | None => {
                            if let Err(error) = keeper.close_checked().await { drain_failure = Some(error); }
                            return drain_failure.map_or(Ok(()), Err);
                        },
                    }
                }
                accepted = listener.accept() => {
                    let Ok((stream, _)) = accepted else { continue };
                    let keeper = keeper.clone();
                    let session = session.clone();
                    let cookie_name = cookie_name.clone();
                    connections.spawn(async move {
                        let io = TokioIo::new(stream);
                        let service = service_fn(move |request| answer(keeper.clone(), session.clone(), cookie_name.clone(), address, request));
                        if let Err(error) = http1::Builder::new()
                            .keep_alive(true)
                            .serve_connection(io, service)
                            .await
                        {
                            eprintln!("[tend connection] transport=door outcome=connection-failed detail={error}");
                        }
                    });
                }
                Some(_) = connections.join_next(), if !connections.is_empty() => {}
            }
        }
    });
    Ok(LocalDoor { address, commands, serving: Mutex::new(Some(serving)) })
}

type Body = BoxBody<Bytes, std::io::Error>;

#[allow(clippy::expect_used, reason = "a static status and two literal headers cannot fail to build")]
fn plain(status: StatusCode, text: &str) -> Response<Body> {
    Response::builder()
        .status(status)
        .header("content-type", "text/plain; charset=utf-8")
        .header("cache-control", "no-store")
        .body(Full::new(Bytes::from(text.to_string())).map_err(|never| match never {}).boxed())
        .expect("a plain answer")
}

/// A line that is not there, told plainly — the page's retry ladder reads it.
/// A home that is on the line but did not answer in time is a 504, the
/// same word the relay uses, so the page tells a stall from an absence.
fn not_on_the_line(error: LineError) -> Response<Body> {
    match error {
        LineError::Closed { code, reason } => {
            plain(StatusCode::BAD_GATEWAY, &format!("Tend at home is not on the line ({code} {reason})."))
        }
        timeout @ LineError::Timeout { .. } => plain(StatusCode::GATEWAY_TIMEOUT, &timeout.to_string()),
        other => plain(StatusCode::BAD_GATEWAY, &other.to_string()),
    }
}

#[derive(Clone)]
struct SessionCookie { value: String, browser_gate: String, expires: std::time::Instant, seconds: u64 }

fn session_cookie(value: &str) -> Option<Option<SessionCookie>> {
    if value.len() > 2048 || value.contains(['\r', '\n']) { return None; }
    let mut parts = value.split(';').map(str::trim);
    let token = parts.next()?.strip_prefix("tend_session=")?;
    let attributes: Vec<_> = parts.collect();
    let ages: Vec<_> = attributes.iter().filter_map(|part| part.strip_prefix("Max-Age=")).collect();
    if ages.len() != 1 || !attributes.contains(&"Path=/v1") { return None; }
    let age = ages[0].parse::<u64>().ok()?;
    if age == 0 && token.is_empty() { return Some(None); }
    if age == 0 || age > 3600 || token.len() != 64 || !token.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)) { return None; }
    let mut random = [0u8; 32]; rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut random);
    let browser_gate = random.iter().map(|byte| format!("{byte:02x}")).collect::<String>();
    Some(Some(SessionCookie { value: format!("tend_session={token}"), browser_gate, seconds: age, expires: std::time::Instant::now() + std::time::Duration::from_secs(age) }))
}

async fn answer(keeper: Arc<LineKeeper>, session: Arc<Mutex<Option<SessionCookie>>>, cookie_name: Arc<String>, address: SocketAddr, request: Request<Incoming>) -> Result<Response<Body>, hyper::Error> {
    let host = address.to_string();
    let origin = format!("http://{host}");
    let method = request.method().as_str().to_string();
    let path = request.uri().path_and_query().map(|pq| pq.as_str().to_string()).unwrap_or_else(|| "/".to_string());
    let machine_route = if keeper.serves_home() { None } else { Some(machine_route(&method, &path)) };
    let trusted_asset = machine_route == Some(MachineRoute::TrustedAsset);
    let header = |name: &str| request.headers().get(name).and_then(|value| value.to_str().ok());
    let admitted = origin_admitted(header("origin"), header("sec-fetch-site"), &origin, trusted_asset) ||
        page_navigation(&method, request.uri().path(), header("sec-fetch-mode"), header("sec-fetch-dest"));
    if header("host") != Some(host.as_str()) || !admitted {
        return Ok(plain(StatusCode::FORBIDDEN, "The request does not belong to this local connection origin."));
    }
    if request.headers().contains_key("service-worker") {
        return Ok(plain(StatusCode::FORBIDDEN, "A service worker would outlive this connection; the local door serves none."));
    }
    let nonce = method == "GET" && request.uri().path() == NONCE_PATH;
    if let Some(route) = &machine_route {
        match route {
            MachineRoute::Api => {}
            MachineRoute::ViewData => {}
            MachineRoute::TrustedAsset => return Ok(trusted_asset_response_from(request.uri().path(), trusted_app::TRUSTED_MOBILE_ASSETS)),
            MachineRoute::Refuse => return Ok(plain(StatusCode::FORBIDDEN, "A machine line serves only Tend API data; its views cannot run beside the phone key.")),
        }
    }
    let mut headers: Vec<(String, String)> = request
        .headers()
        .iter()
        .filter(|(name, _)| !HOP_HEADERS.contains(&name.as_str()) && !matches!(name.as_str(), "cookie" | "origin"))
        .filter_map(|(name, value)| value.to_str().ok().map(|v| (name.as_str().to_string(), v.to_string())))
        .collect();
    if path == "/v1" || path.starts_with("/v1/") {
        let gates: Vec<_> = request.headers().get_all("cookie").iter().filter_map(|value| value.to_str().ok())
            .flat_map(|value| value.split(';')).filter_map(|part| part.trim().split_once('='))
            .filter_map(|(name, value)| (name == cookie_name.as_str()).then_some(value)).collect();
        if let Some(cookie) = session.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref() {
            if cookie.expires > std::time::Instant::now() && gates.len() == 1 && gates[0] == cookie.browser_gate {
                headers.push(("cookie".into(), cookie.value.clone()));
            }
        }
    }
    let bound = crate::request_limits::request_body_bound(&method, &path);
    if request.headers().get("content-length").and_then(|value| value.to_str().ok()).and_then(|value| value.parse::<usize>().ok()).is_some_and(|length| length > bound) {
        return Ok(plain(StatusCode::PAYLOAD_TOO_LARGE, "The request is larger than Tend carries."));
    }
    let body = match Limited::new(request.into_body(), bound).collect().await {
        Ok(collected) => collected.to_bytes(),
        Err(error) if error.is::<http_body_util::LengthLimitError>() => return Ok(plain(StatusCode::PAYLOAD_TOO_LARGE, "The request is larger than Tend carries.")),
        Err(error) => return Ok(plain(StatusCode::BAD_REQUEST, &format!("The request body could not be read: {error}."))),
    };
    let body = if body.is_empty() && (method == "GET" || method == "HEAD") { None } else { Some(&body[..]) };

    let line = match keeper.line().await {
        Ok(line) => line,
        Err(error) => return Ok(not_on_the_line(error)),
    };
    let answered = match line.request(&method, &path, &headers, body).await {
        Ok(answered) => answered,
        Err(error) => return Ok(not_on_the_line(error)),
    };
    let view_data = machine_route == Some(MachineRoute::ViewData);
    if view_data && (answered.status != 200 || !answered.headers.iter().any(|(name, value)| name.eq_ignore_ascii_case("content-type") && value.to_ascii_lowercase().starts_with("text/javascript"))) {
        return Ok(plain(StatusCode::BAD_GATEWAY, "The machine view bundle is not JavaScript data."));
    }
    if !keeper.serves_home() && !view_data && machine_active_content(&answered.headers) {
        return Ok(plain(StatusCode::BAD_GATEWAY, "A machine API answer cannot serve executable content."));
    }
    let mut response = Response::builder().status(answered.status);
    if path == "/v1/session" && method == "POST" && answered.status == 200 {
        let cookies: Vec<_> = answered.headers.iter().filter(|(name, value)| name.eq_ignore_ascii_case("set-cookie") && value.starts_with("tend_session=")).collect();
        if cookies.len() == 1 {
            if let Some(cookie) = session_cookie(&cookies[0].1) {
                let (gate, seconds) = cookie.as_ref().map_or(("", 0), |cookie| (cookie.browser_gate.as_str(), cookie.seconds));
                response = response.header("set-cookie", format!("{cookie_name}={gate}; Path=/v1; Max-Age={seconds}; HttpOnly; SameSite=Strict"));
                *session.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = cookie;
            }
        }
    }
    /* The shared origin's cache keeps only what the home serves, and never
       the nonce that names the pin. */
    let uncached = nonce || !keeper.serves_home();
    for (name, value) in &answered.headers {
        /* The home never names the audience: this door does, below. */
        if name.eq_ignore_ascii_case("set-cookie") || name.eq_ignore_ascii_case(AUDIENCE_HEADER) || (view_data && name.eq_ignore_ascii_case("content-type")) { continue; }
        if HOP_HEADERS.contains(&name.as_str()) {
            continue;
        }
        if uncached && (CACHE_HEADERS.iter().any(|header| name.eq_ignore_ascii_case(header)) ||
            ["content-security-policy", "content-disposition", "x-content-type-options"].iter().any(|header| name.eq_ignore_ascii_case(header))) { continue; }
        response = response.header(name, value);
    }
    if uncached {
        response = response.header("cache-control", "no-store");
    }
    if !keeper.serves_home() {
        if view_data { response = response.header("content-type", "text/plain; charset=utf-8"); }
        response = harden_machine_response(response);
    }
    if let Some(audience) = keeper.audience().filter(|_| nonce) {
        response = response.header(AUDIENCE_HEADER, audience);
    }
    let body = StreamBody::new(body_of(answered.body)).boxed();
    Ok(response.body(body).unwrap_or_else(|_| plain(StatusCode::BAD_GATEWAY, "The answer's head could not be built.")))
}

/// The line's answer as a hyper body: each chunk a data frame, an abort an
/// error, the channel's end the body's end. Hyper drops this stream when the
/// webview goes — and the `LineBody` inside it tells the home to stop.
fn body_of(mut body: LineBody) -> impl futures_util::Stream<Item = Result<Frame<Bytes>, std::io::Error>> {
    futures_util::stream::poll_fn(move |cx| {
        body.poll_chunk(cx).map(|next| match next {
            Some(Ok(bytes)) => Some(Ok(Frame::data(bytes))),
            Some(Err(error)) => Some(Err(std::io::Error::other(error.to_string()))),
            None => None,
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn direct_machine_reload_uses_bundled_shell_and_never_machine_code() {
        assert_eq!(machine_route("GET", "/"), MachineRoute::TrustedAsset);
        assert_eq!(machine_route("GET", "/assets/app-123.js"), MachineRoute::TrustedAsset);
        assert_eq!(machine_route("GET", "/v1/health"), MachineRoute::Api);
        assert_eq!(machine_route("GET", "/v1/views/workers/bundle"), MachineRoute::ViewData);
        assert_eq!(machine_route("GET", "/v1/views/Workers/ABC123"), MachineRoute::ViewData);
        assert_eq!(machine_route("GET", "/v1/%76iews/workers/bundle"), MachineRoute::Refuse);
        assert_eq!(machine_route("POST", "/v1/rpc/actions.Workers.fix"), MachineRoute::Api);
        assert_eq!(machine_route("GET", "/v1/Views/Workers/ABC123"), MachineRoute::Refuse);
        assert_eq!(machine_route("POST", "/assets/app-123.js"), MachineRoute::Refuse);
        let local = "http://127.0.0.1:41873";
        assert!(origin_admitted(Some("null"), Some("cross-site"), local, true));
        assert!(!origin_admitted(Some("null"), Some("cross-site"), local, false));
        assert!(!origin_admitted(Some("https://evil.test"), Some("cross-site"), local, true));
    }

    #[test]
    fn the_launcher_enters_the_page_by_navigation_but_never_the_api() {
        assert!(page_navigation("GET", "/", Some("navigate"), Some("document")));
        assert!(page_navigation("GET", "/assets/app.js", Some("navigate"), Some("document")));
        assert!(!page_navigation("GET", "/v1/health", Some("navigate"), Some("document")));
        assert!(!page_navigation("GET", "/v1", Some("navigate"), Some("document")));
        assert!(!page_navigation("POST", "/", Some("navigate"), Some("document")));
        assert!(!page_navigation("GET", "/", Some("cors"), Some("empty")));
        assert!(!page_navigation("GET", "/", Some("navigate"), Some("iframe")));
        assert!(!page_navigation("GET", "/", None, None));
    }

    #[tokio::test]
    async fn direct_reload_reads_trusted_bytes_and_machine_view_js_stays_blocked() {
        let files: &[(&str, &'static [u8])] = &[("/index.html", b"<head></head><body>trusted-native-shell"), ("/assets/app.js", b"trusted-native-script")];
        let page = trusted_asset_response_from("/", files);
        assert_eq!(page.status(), StatusCode::OK);
        assert_eq!(page.headers().get("content-type").and_then(|value| value.to_str().ok()), Some("text/html; charset=utf-8"));
        let html = page.into_body().collect().await.expect("trusted body").to_bytes();
        assert!(String::from_utf8_lossy(&html).contains("<meta name=\"tend-isolated-machine-views\" content=\"required\">"));
        assert!(String::from_utf8_lossy(&html).contains("trusted-native-shell"));
        let script = trusted_asset_response_from("/assets/app.js", files);
        assert_eq!(script.into_body().collect().await.expect("trusted script").to_bytes(), Bytes::from_static(b"trusted-native-script"));
        assert_eq!(trusted_asset_response_from("/assets/attacker.js", files).status(), StatusCode::NOT_FOUND);
        assert_eq!(machine_route("GET", "/v1/views/workers/attacker"), MachineRoute::ViewData);
        let hardened = harden_machine_response(Response::builder());
        let headers = hardened.headers_ref().expect("hardened headers");
        assert_eq!(headers.get("content-security-policy").and_then(|value| value.to_str().ok()), Some("sandbox; default-src 'none'; script-src 'none'"));
        assert_eq!(headers.get("content-disposition").and_then(|value| value.to_str().ok()), Some("attachment"));
        assert_eq!(headers.get("x-content-type-options").and_then(|value| value.to_str().ok()), Some("nosniff"));
        assert_eq!(headers.get("content-type").and_then(|value| value.to_str().ok()), Some("application/octet-stream"));
    }

    #[test]
    fn machine_script_paths_cannot_enter_the_phone_key_origin() {
        for path in ["/", "/index.html", "/assets/app.js", "/v1/views/workers/fingerprint", "/v1/views/workers/fingerprint?x=1", "/v1", "/v1evil/health",
            "/v1/%76iews/workers/fingerprint", "/v1/%2e/views/workers/fingerprint", "/v1%2fviews/workers/fingerprint",
            "/v1/./views/workers/fingerprint", "/v1//views/workers/fingerprint", "/v1/..%2fviews/workers/fingerprint",
            "/v1/\\views/workers/fingerprint", "/v1/Views/workers/fingerprint"] {
            assert!(!machine_api_path(path), "machine served {path}");
        }
        for path in ["/v1/health", "/v1/session/nonce", "/v1/board/stream", "/v1/rpc/tools"] {
            assert!(machine_api_path(path), "machine API {path}");
        }
    }

    #[test]
    fn a_machine_api_answer_cannot_be_a_module_or_document() {
        for content_type in ["text/javascript", "application/javascript; charset=utf-8", "application/ecmascript", "text/html", "application/xhtml+xml", "image/svg+xml"] {
            assert!(machine_active_content(&[("content-type".into(), content_type.into())]), "{content_type}");
        }
        assert!(!machine_active_content(&[("content-type".into(), "application/json".into())]));
        assert!(!machine_active_content(&[("content-type".into(), "text/event-stream".into())]));
        assert!(!machine_active_content(&[("content-type".into(), "application/x-tend-objects".into())]));
        assert!(machine_active_content(&[("content-type".into(), "application/json".into()), ("content-type".into(), "text/javascript".into())]));
        assert!(machine_active_content(&[("content-type".into(), "application/pdf".into())]));
    }

    #[test]
    fn session_cookie_is_bounded_expiring_and_never_a_browser_supplied_token() {
        let token = "a".repeat(64);
        let cookie = session_cookie(&format!("tend_session={token}; Path=/v1; Max-Age=3600; HttpOnly; SameSite=Strict")).unwrap().unwrap();
        assert_eq!(cookie.value, format!("tend_session={token}"));
        assert!(cookie.expires > std::time::Instant::now());
        assert!(session_cookie("tend_session=; Path=/v1; Max-Age=0").unwrap().is_none());
        for value in [format!("tend_session={token}; Path=/v1; Max-Age=3601"), format!("tend_session={token}; Path=/v1; Max-Age=3600; Max-Age=1"), "tend_session=short; Path=/v1; Max-Age=3600".into(), format!("other={token}; Path=/v1; Max-Age=3600")] {
            assert!(session_cookie(&value).is_none());
        }
    }
}
