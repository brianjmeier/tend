
use std::net::SocketAddr;
use std::collections::BTreeMap;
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
const CACHE_HEADERS: &[&str] = &["cache-control", "expires"];
const BROWSER_STATE_HEADERS: &[&str] = &["clear-site-data", "set-cookie2", "refresh", "report-to", "reporting-endpoints", "nel", "alt-svc", "strict-transport-security", "service-worker-allowed"];
/// The door's word on who a proof over this line is for: `<route>.<fingerprint>`.
pub const AUDIENCE_HEADER: &str = "tend-line-audience";
const NONCE_PATH: &str = "/v1/session/nonce";
fn plain_v1_path(path: &str) -> bool {
    let path = path.split('?').next().unwrap_or(path);
    if !path.starts_with("/v1/") { return false; }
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

fn page_navigation(method: &str, path: &str, mode: Option<&str>, destination: Option<&str>) -> bool {
    method == "GET" && mode == Some("navigate") && destination == Some("document") && path != "/v1" && !path.starts_with("/v1/") && !path.starts_with("/_tend/peers")
}

fn trusted_asset_response_from(path: &str, files: &[(&str, &'static [u8])]) -> Response<Body> {
    if files.is_empty() {
        return plain(StatusCode::SERVICE_UNAVAILABLE, "This native build has no trusted mobile app.");
    }
    let Some(bytes) = trusted_app::asset_in(path, files) else { return plain(StatusCode::NOT_FOUND, "No bundled mobile asset at this path."); };
    let body = if matches!(path, "/" | "/index.html") {
        // The paired React app treats a missing marker as the home shell. A
        // changed bundle must fail closed before any machine view is loaded.
        let Ok(html) = std::str::from_utf8(bytes) else { return plain(StatusCode::SERVICE_UNAVAILABLE, "The trusted mobile shell is invalid."); };
        if html.matches("</head>").count() != 1 { return plain(StatusCode::SERVICE_UNAVAILABLE, "The trusted mobile shell has no unique isolation boundary."); }
        Bytes::from(html.replacen("</head>", "<meta name=\"tend-isolated-machine-views\" content=\"required\"></head>", 1))
    } else { Bytes::from_static(bytes) };
    let response = Response::builder().status(StatusCode::OK)
        .header("content-type", trusted_app::content_type(path))
        .header("cache-control", "no-store")
        .header("x-content-type-options", "nosniff")
        .header("access-control-allow-origin", "*");
    // The shell/key origin stays stable; only native loopback API ports vary.
    // Native IPC is the other approved connection surface. Authored frames
    // receive their own trusted document and cannot use this origin's key.
    let response = if matches!(path, "/" | "/index.html") {
        response.header("content-security-policy", "connect-src 'self' http://127.0.0.1:* ipc: http://ipc.localhost")
    } else { response };
    response
        .body(Full::new(body).map_err(|never| match never {}).boxed())
        .unwrap_or_else(|_| plain(StatusCode::INTERNAL_SERVER_ERROR, "The trusted mobile asset could not be served."))
}
fn harden_machine_response(response: hyper::http::response::Builder) -> hyper::http::response::Builder {
    let response = if response.headers_ref().is_some_and(|headers| !headers.contains_key("content-type")) {
        response.header("content-type", "application/octet-stream")
    } else { response };
    response.header("content-security-policy", "sandbox; default-src 'none'; script-src 'none'")
        .header("content-disposition", "attachment")
        .header("x-content-type-options", "nosniff")
}
fn machine_active_content(headers: &[(String, String)]) -> bool {
    let types: Vec<_> = headers.iter().filter(|(name, _)| name.eq_ignore_ascii_case("content-type")).map(|(_, value)| value.as_str()).collect();
    if types.len() > 1 { return true; }
    let Some(value) = types.first() else { return false; };
    let mime = value.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    !matches!(mime.as_str(), "application/json" | "application/x-ndjson" | "application/x-tend-objects" |
        "application/octet-stream" | "text/plain" | "text/event-stream" |
        "image/png" | "image/jpeg" | "image/gif" | "image/webp")
}

/// Peer paths are native-derived from the complete pinned endpoint, never
/// supplied by a daemon response or by authored view code.
pub fn peer_prefix(keeper: &LineKeeper) -> String {
    format!("/_tend/peers/{:x}", Sha256::digest(keeper.endpoint_key().as_bytes()))
}

struct Peer {
    keeper: Arc<LineKeeper>,
    session: Mutex<Option<SessionCookie>>,
    cookie_name: String,
    cookie_path: String,
}

impl Peer {
    fn new(keeper: Arc<LineKeeper>, cookie_path: String) -> Self {
        Self {
            cookie_name: format!("tend_proxy_session_{:x}", Sha256::digest(keeper.endpoint_key().as_bytes())),
            keeper, session: Mutex::new(None), cookie_path,
        }
    }
}

enum DoorCommand {
    Replace { keeper: Arc<LineKeeper>, done: tokio::sync::oneshot::Sender<Result<(), String>> },
    Mount { keepers: Vec<Arc<LineKeeper>>, done: tokio::sync::oneshot::Sender<Result<(), String>> },
    Close,
}

#[derive(Clone)]
struct ApiAccess { root_origin: String, prefix: String }

struct MountedApi { keeper: Arc<LineKeeper>, door: LocalDoor }

pub struct LocalDoor {
    pub address: SocketAddr,
    commands: tokio::sync::mpsc::Sender<DoorCommand>,
    serving: Mutex<Option<tokio::task::JoinHandle<Result<(), String>>>>,
    bases: Arc<Mutex<BTreeMap<String, String>>>,
}

impl LocalDoor {
    pub fn url(&self) -> String {
        format!("http://{}/", self.address)
    }

    pub fn peer_base(&self, keeper: &LineKeeper) -> Option<String> {
        self.bases.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(&keeper.endpoint_key()).cloned()
    }

    /// Mounting is lazy: an unavailable home never prevents another admitted
    /// daemon from being read. Unchanged endpoints retain their native session.
    pub async fn mount_keepers(&self, keepers: Vec<Arc<LineKeeper>>) -> std::io::Result<()> {
        let (done, finished) = tokio::sync::oneshot::channel();
        self.commands.send(DoorCommand::Mount { keepers, done }).await
            .map_err(|_| std::io::Error::other("The local connection door has closed."))?;
        finished.await.map_err(|_| std::io::Error::other("The local peer mounting did not finish."))?
            .map_err(std::io::Error::other)
    }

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

async fn drain_connections(connections: &mut tokio::task::JoinSet<()>) -> Option<String> {
    connections.abort_all();
    let mut failure = None;
    while let Some(result) = connections.join_next().await {
        if let Err(error) = result { if !error.is_cancelled() { failure = Some(error.to_string()); } }
    }
    failure
}

async fn close_api(api: &MountedApi, retire_keeper: bool) -> Option<String> {
    let listener = api.door.close_joined().await;
    let seal = if retire_keeper { api.keeper.close_checked().await } else { Ok(()) };
    listener.err().or_else(|| seal.err())
}

async fn close_sources(selected: &Arc<Peer>, peers: &BTreeMap<String, MountedApi>) -> Option<String> {
    let mut failure = None;
    for api in peers.values() {
        if let Some(error) = close_api(api, true).await { if failure.is_none() { failure = Some(error); } }
    }
    if let Err(error) = selected.keeper.close_checked().await { if failure.is_none() { failure = Some(error); } }
    failure
}

fn open_api(keeper: Arc<LineKeeper>, root: SocketAddr) -> std::pin::Pin<Box<dyn std::future::Future<Output = std::io::Result<LocalDoor>> + Send>> {
    Box::pin(async move {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
        let access = ApiAccess { root_origin: format!("http://{root}"), prefix: peer_prefix(&keeper) };
        start_listener(keeper, listener, Some(access))
    })
}

pub async fn open_listener(keeper: Arc<LineKeeper>, listener: TcpListener) -> std::io::Result<LocalDoor> {
    start_listener(keeper, listener, None)
}

/// Shell and API doors use the same forwarding, cookie and request owners.
/// An API door has no executable assets or credential/key storage surface.
fn start_listener(keeper: Arc<LineKeeper>, listener: TcpListener, access: Option<ApiAccess>) -> std::io::Result<LocalDoor> {
    let address = listener.local_addr()?;
    let (commands, mut incoming) = tokio::sync::mpsc::channel(8);
    let bases = Arc::new(Mutex::new(BTreeMap::new()));
    let published_bases = bases.clone();
    let serving = tokio::spawn(async move {
        let mut connections = tokio::task::JoinSet::new();
        let cookie_path = access.as_ref().map_or_else(|| "/v1".into(), |access| format!("{}/v1", access.prefix));
        let mut selected = Arc::new(Peer::new(keeper, cookie_path));
        let mut peers = BTreeMap::<String, MountedApi>::new();
        loop {
            tokio::select! {
                command = incoming.recv() => {
                    match command {
                        Some(DoorCommand::Replace { keeper: next, done }) => {
                            if access.is_some() {
                                if done.send(Err("An API listener cannot change its pinned owner.".into())).is_err() { }
                                continue;
                            }
                            let mut drain_failure = drain_connections(&mut connections).await;
                            if let Some(error) = close_sources(&selected, &peers).await { if drain_failure.is_none() { drain_failure = Some(error); } }
                            if let Some(error) = drain_failure {
                                next.close().await;
                                if done.send(Err(error.clone())).is_err() { }
                                return Err(error);
                            }
                            selected = Arc::new(Peer::new(next, "/v1".into()));
                            peers.clear();
                            published_bases.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
                            if done.send(Ok(())).is_err() {  }
                        }
                        Some(DoorCommand::Mount { keepers, done }) => {
                            if access.is_some() || keepers.len() > 33 {
                                if done.send(Err("Only the shell can mount at most 32 peer APIs and its home.".into())).is_err() { }
                                continue;
                            }
                            let wanted = keepers.into_iter().map(|keeper| (keeper.endpoint_key(), keeper)).collect::<BTreeMap<_, _>>();
                            let removed = peers.keys().filter(|key| !wanted.contains_key(*key)).cloned().collect::<Vec<_>>();
                            let mut failure = None;
                            for key in removed {
                                if let Some(api) = peers.remove(&key) {
                                    if let Some(error) = close_api(&api, !Arc::ptr_eq(&api.keeper, &selected.keeper)).await { if failure.is_none() { failure = Some(error); } }
                                    published_bases.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(&key);
                                }
                            }
                            let mut added = BTreeMap::new();
                            let mut opening_failure = None;
                            for (key, keeper) in &wanted {
                                if peers.contains_key(key) { continue; }
                                match open_api(keeper.clone(), address).await {
                                    Ok(door) => { added.insert(key.clone(), MountedApi { keeper: keeper.clone(), door }); }
                                    Err(error) => { opening_failure = Some(error.to_string()); break; }
                                }
                            }
                            if let Some(error) = opening_failure {
                                for api in added.values() {
                                    if let Some(close_error) = close_api(api, !Arc::ptr_eq(&api.keeper, &selected.keeper)).await { eprintln!("[tend connection] {close_error}"); }
                                }
                                if done.send(Err(error)).is_err() { }
                                continue;
                            }
                            // Additive updates never cancel an unchanged source's
                            // streams, session opening, or catalog publication.
                            peers.extend(added);
                            {
                                let mut bases = published_bases.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                                bases.clear();
                                for (key, api) in &peers {
                                    bases.insert(key.clone(), format!("http://{}{}/", api.door.address, peer_prefix(&api.keeper)));
                                }
                            }
                            if done.send(failure.map_or(Ok(()), Err)).is_err() { }
                        }
                        Some(DoorCommand::Close) | None => {
                            let mut drain_failure = drain_connections(&mut connections).await;
                            if access.is_none() {
                                if let Some(error) = close_sources(&selected, &peers).await { if drain_failure.is_none() { drain_failure = Some(error); } }
                            }
                            published_bases.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
                            return drain_failure.map_or(Ok(()), Err);
                        },
                    }
                }
                accepted = listener.accept() => {
                    let Ok((stream, _)) = accepted else { continue };
                    let selected = selected.clone();
                    let access = access.clone();
                    connections.spawn(async move {
                        let io = TokioIo::new(stream);
                        let service = service_fn(move |request| answer(selected.clone(), access.clone(), address, request));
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
    Ok(LocalDoor { address, commands, serving: Mutex::new(Some(serving)), bases })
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

fn peer_request_path(path: &str) -> Option<(String, String)> {
    let (key, path) = path.strip_prefix("/_tend/peers/")?.split_once('/')?;
    if key.len() != 64 || !key.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)) { return None; }
    let path = format!("/{path}");
    if !plain_v1_path(&path) { return None; }
    Some((format!("/_tend/peers/{key}"), path))
}

fn api_preflight(path: &str, method: Option<&str>, headers: Option<&str>) -> bool {
    let Some(method @ ("GET" | "HEAD" | "POST")) = method else { return false; };
    if !matches!(machine_route(method, path), MachineRoute::Api | MachineRoute::ViewData) { return false; }
    let Some(headers) = headers else { return true; };
    if headers.len() > 256 { return false; }
    let mut found = std::collections::HashSet::new();
    headers.split(',').map(|header| header.trim().to_ascii_lowercase()).all(|header|
        matches!(header.as_str(), "content-type" | "accept") && found.insert(header))
}

fn api_cors(mut response: Response<Body>, root: &str, preflight: bool) -> Response<Body> {
    // A gateway cannot select a CORS audience or expose a forged native head.
    let foreign = response.headers().keys().filter(|name| name.as_str().starts_with("access-control-")).cloned().collect::<Vec<_>>();
    for name in foreign { response.headers_mut().remove(name); }
    let Ok(root) = hyper::header::HeaderValue::from_str(root) else { return plain(StatusCode::FORBIDDEN, "The trusted shell origin is invalid."); };
    response.headers_mut().insert("access-control-allow-origin", root);
    response.headers_mut().insert("access-control-allow-credentials", hyper::header::HeaderValue::from_static("true"));
    if response.headers().contains_key(AUDIENCE_HEADER) {
        response.headers_mut().insert("access-control-expose-headers", hyper::header::HeaderValue::from_static(AUDIENCE_HEADER));
    }
    if preflight && response.status() == StatusCode::NO_CONTENT {
        response.headers_mut().insert("access-control-allow-methods", hyper::header::HeaderValue::from_static("GET, HEAD, POST"));
        response.headers_mut().insert("access-control-allow-headers", hyper::header::HeaderValue::from_static("content-type, accept"));
    }
    response.headers_mut().insert("vary", hyper::header::HeaderValue::from_static("Origin"));
    response
}

async fn answer(selected: Arc<Peer>, access: Option<ApiAccess>, address: SocketAddr, request: Request<Incoming>) -> Result<Response<Body>, hyper::Error> {
    let trusted = access.as_ref().is_some_and(|access|
        request.headers().get("host").and_then(|value| value.to_str().ok()) == Some(address.to_string().as_str()) &&
        request.headers().get("origin").and_then(|value| value.to_str().ok()) == Some(access.root_origin.as_str()) && request.headers().get_all("origin").iter().count() == 1);
    let preflight = request.method() == "OPTIONS";
    let response = answer_line(selected, access.as_ref(), address, request).await?;
    Ok(match access { Some(access) if trusted => api_cors(response, &access.root_origin, preflight), _ => response })
}

async fn answer_line(peer: Arc<Peer>, access: Option<&ApiAccess>, address: SocketAddr, request: Request<Incoming>) -> Result<Response<Body>, hyper::Error> {
    let host = address.to_string();
    let origin = format!("http://{host}");
    let method = request.method().as_str().to_string();
    let requested_path = request.uri().path_and_query().map(|pq| pq.as_str().to_string()).unwrap_or_else(|| "/".to_string());
    let header = |name: &str| request.headers().get(name).and_then(|value| value.to_str().ok());
    if let Some(access) = access {
        if header("host") != Some(host.as_str()) || header("origin") != Some(access.root_origin.as_str()) || request.headers().get_all("origin").iter().count() != 1 {
            return Ok(plain(StatusCode::FORBIDDEN, "Only the exact trusted shell origin may request this API."));
        }
    }
    let path = if let Some(access) = access {
        let Some((prefix, path)) = peer_request_path(&requested_path) else { return Ok(plain(StatusCode::FORBIDDEN, "The peer request does not name a plain Tend API path.")); };
        if prefix != access.prefix { return Ok(plain(StatusCode::FORBIDDEN, "This API port serves another pinned owner.")); }
        path
    } else {
        if requested_path.starts_with("/_tend/peers") { return Ok(plain(StatusCode::FORBIDDEN, "Peer APIs have their own data-only listeners.")); }
        requested_path
    };
    let keeper = &peer.keeper;
    // Every page is native bundled code, including a home page. Every daemon
    // view crosses this origin as opaque data for an isolated view frame.
    let route = machine_route(&method, &path);
    let trusted_asset = access.is_none() && route == MachineRoute::TrustedAsset;
    let admitted = access.is_some() || origin_admitted(header("origin"), header("sec-fetch-site"), &origin, trusted_asset) ||
        page_navigation(&method, request.uri().path(), header("sec-fetch-mode"), header("sec-fetch-dest"));
    if header("host") != Some(host.as_str()) || !admitted {
        return Ok(plain(StatusCode::FORBIDDEN, "The request does not belong to this local connection origin."));
    }
    if request.headers().contains_key("service-worker") {
        return Ok(plain(StatusCode::FORBIDDEN, "A service worker would outlive this connection; the local door serves none."));
    }
    if access.is_some() && method == "OPTIONS" {
        return Ok(if api_preflight(&path, header("access-control-request-method"), header("access-control-request-headers")) {
            plain(StatusCode::NO_CONTENT, "")
        } else { plain(StatusCode::FORBIDDEN, "The API preflight request was refused.") });
    }
    if access.is_some() && !matches!(method.as_str(), "GET" | "HEAD" | "POST") {
        return Ok(plain(StatusCode::FORBIDDEN, "The API request method was refused."));
    }
    let nonce = method == "GET" && path.split('?').next() == Some(NONCE_PATH);
    match route {
        MachineRoute::Api | MachineRoute::ViewData => {}
        MachineRoute::TrustedAsset if trusted_asset => return Ok(trusted_asset_response_from(request.uri().path(), trusted_app::TRUSTED_MOBILE_ASSETS)),
        MachineRoute::TrustedAsset | MachineRoute::Refuse => return Ok(plain(StatusCode::FORBIDDEN, "A daemon line serves only Tend API data; its views cannot run beside the phone key.")),
    }
    let mut headers: Vec<(String, String)> = request
        .headers()
        .iter()
        .filter(|(name, _)| !HOP_HEADERS.contains(&name.as_str()) && !matches!(name.as_str(), "cookie" | "origin" | AUDIENCE_HEADER))
        .filter_map(|(name, value)| value.to_str().ok().map(|v| (name.as_str().to_string(), v.to_string())))
        .collect();
    if path == "/v1" || path.starts_with("/v1/") {
        let gates: Vec<_> = request.headers().get_all("cookie").iter().filter_map(|value| value.to_str().ok())
            .flat_map(|value| value.split(';')).filter_map(|part| part.trim().split_once('='))
            .filter_map(|(name, value)| (name == peer.cookie_name).then_some(value)).collect();
        if let Some(cookie) = peer.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref() {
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
    if (300..400).contains(&answered.status) {
        // Fetch follows redirects before its caller can check the native
        // audience. A redirect must never move a proof or RPC body to another
        // peer, the home, or an external server.
        return Ok(plain(StatusCode::BAD_GATEWAY, "A daemon API answer cannot redirect this connection."));
    }
    let view_data = route == MachineRoute::ViewData;
    if view_data && (answered.status != 200 || !answered.headers.iter().any(|(name, value)| name.eq_ignore_ascii_case("content-type") && value.to_ascii_lowercase().starts_with("text/javascript"))) {
        return Ok(plain(StatusCode::BAD_GATEWAY, "The machine view bundle is not JavaScript data."));
    }
    if !view_data && machine_active_content(&answered.headers) {
        return Ok(plain(StatusCode::BAD_GATEWAY, "A machine API answer cannot serve executable content."));
    }
    let mut response = Response::builder().status(answered.status);
    if path == "/v1/session" && method == "POST" && answered.status == 200 {
        let cookies: Vec<_> = answered.headers.iter().filter(|(name, value)| name.eq_ignore_ascii_case("set-cookie") && value.starts_with("tend_session=")).collect();
        if cookies.len() == 1 {
            if let Some(cookie) = session_cookie(&cookies[0].1) {
                let (gate, seconds) = cookie.as_ref().map_or(("", 0), |cookie| (cookie.browser_gate.as_str(), cookie.seconds));
                response = response.header("set-cookie", format!("{}={gate}; Path={}; Max-Age={seconds}; HttpOnly; SameSite=Strict", peer.cookie_name, peer.cookie_path));
                *peer.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = cookie;
            }
        }
    }
    for (name, value) in &answered.headers {
        if name.eq_ignore_ascii_case("set-cookie") || name.eq_ignore_ascii_case(AUDIENCE_HEADER) || BROWSER_STATE_HEADERS.iter().any(|header| name.eq_ignore_ascii_case(header)) || (view_data && name.eq_ignore_ascii_case("content-type")) { continue; }
        if HOP_HEADERS.contains(&name.as_str()) {
            continue;
        }
        if CACHE_HEADERS.iter().any(|header| name.eq_ignore_ascii_case(header)) ||
            ["content-security-policy", "content-disposition", "x-content-type-options"].iter().any(|header| name.eq_ignore_ascii_case(header)) { continue; }
        response = response.header(name, value);
    }
    response = response.header("cache-control", "no-store");
    if view_data { response = response.header("content-type", "text/plain; charset=utf-8"); }
    response = harden_machine_response(response);
    if let Some(audience) = keeper.audience().filter(|_| nonce) {
        response = response.header(AUDIENCE_HEADER, audience);
    }
    let body = StreamBody::new(body_of(answered.body)).boxed();
    Ok(response.body(body).unwrap_or_else(|_| plain(StatusCode::BAD_GATEWAY, "The answer's head could not be built.")))
}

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

    #[tokio::test]
    async fn forgetting_trust_clears_the_saved_origins_even_when_the_previous_door_cannot_drain() {
        let root = std::env::temp_dir().join(format!("tend-forget-drain-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let lines = vec!["wss://relay.test/r/abcdefghijklmnopqrstuvwxyz/pipe".to_string()];
        let pin = "abcdefghijklmnopqrstuvwxyz234567";
        let mut index = super::super::OriginIndex::read(&root).unwrap();
        index.value.origins.push(super::super::Origin { group: "installation:https://relay.test/another".into(), port: 49152 });
        index.save().unwrap();
        let (group, endpoint) = super::super::selection_identity(&lines, pin, &super::super::Audience::Home).unwrap();
        let keeper = Arc::new(LineKeeper::new(lines, pin.into(), super::super::Audience::Home));
        let door = open(keeper.clone()).await.unwrap();
        door.serving.lock().unwrap().as_ref().unwrap().abort();
        let held = super::super::Held::default();
        *held.0.lock().await = Some(super::super::Selection { group, endpoint, keeper, door });

        assert!(held.forget(&root).await.is_err(), "the drain failure is still reported");
        assert!(std::fs::symlink_metadata(root.join("sealed-origins").join("origins-v1.json")).is_err(), "the saved origins are gone anyway");
        assert!(held.0.lock().await.is_none());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn api_preflights_only_admit_canonical_data_methods_and_exact_supported_headers() {
        assert!(api_preflight("/v1/session", Some("POST"), Some("Content-Type, Accept")));
        assert!(api_preflight("/v1/session/nonce", Some("GET"), None));
        for (path, method, headers) in [("/", Some("GET"), None), ("/v1/%76iews/Workers/ABC", Some("GET"), None),
            ("/v1/session", None, None), ("/v1/session", Some("DELETE"), None), ("/v1/views/Workers/ABC", Some("POST"), None),
            ("/v1/session", Some("POST"), Some("content-type, cookie")), ("/v1/session", Some("POST"), Some("content-type, content-type")),
            ("/v1/session", Some("POST"), Some(""))] {
            assert!(!api_preflight(path, method, headers), "{path} {method:?} {headers:?}");
        }
    }

    #[test]
    fn only_native_cors_can_name_the_root_and_expose_the_actual_nonce_audience() {
        let root = "http://127.0.0.1:42001";
        let mut forged = plain(StatusCode::OK, "data");
        forged.headers_mut().insert("access-control-allow-origin", hyper::header::HeaderValue::from_static("*"));
        forged.headers_mut().insert("access-control-expose-headers", hyper::header::HeaderValue::from_static("set-cookie"));
        let response = api_cors(forged, root, false);
        assert_eq!(response.headers()["access-control-allow-origin"], root);
        assert_eq!(response.headers()["access-control-allow-credentials"], "true");
        assert!(!response.headers().contains_key("access-control-expose-headers"));
        let mut nonce = plain(StatusCode::OK, "nonce");
        nonce.headers_mut().insert(AUDIENCE_HEADER, hyper::header::HeaderValue::from_static("home.abcdefghijklmnopqrstuvwxyz234567"));
        assert_eq!(api_cors(nonce, root, false).headers()["access-control-expose-headers"], AUDIENCE_HEADER);
    }

    #[test]
    fn peer_paths_are_exact_native_names_with_only_plain_api_paths() {
        let key = "a".repeat(64);
        let prefix = format!("/_tend/peers/{key}");
        assert_eq!(peer_request_path(&format!("{prefix}/v1/health?x=1")), Some((prefix.clone(), "/v1/health?x=1".into())));
        for path in [format!("{prefix}/"), format!("{prefix}/assets/app.js"), format!("{prefix}/v1/%76iews/Workers/ABC"), format!("{prefix}/v1/../health"), format!("{prefix}/v1//health"), format!("{prefix}/v1\\health"), format!("{prefix}0/v1/health"), "/_tend/peers/home/v1/health".into()] {
            assert!(peer_request_path(&path).is_none(), "refused {path}");
        }
    }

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
        assert!(!page_navigation("GET", &format!("/_tend/peers/{}/v1/health", "a".repeat(64)), Some("navigate"), Some("document")));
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
        for malformed in [b"<HEAD></HEAD><body>unmarked".as_slice(), b"<head></head></head><body>ambiguous".as_slice(), b"<head>\xff</head>".as_slice()] {
            let malformed_files: &[(&str, &'static [u8])] = &[("/index.html", malformed)];
            assert_eq!(trusted_asset_response_from("/", malformed_files).status(), StatusCode::SERVICE_UNAVAILABLE);
        }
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
