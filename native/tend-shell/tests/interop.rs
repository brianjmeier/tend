
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::let_underscore_must_use, reason = "an integration test reports by panicking; its helpers are test code the crate-wide test allowance does not reach")]


use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use tend_native::connection::line::{head_deadline_for, LineDeadlines, LineError, LineKeeper, SealedLine};
use tend_native::connection::proxy;
use tend_native::connection::state::{ConnectionState, FailureReason, HeartbeatPolicy};
use tend_native::connection::Audience;

struct Home {
    child: Child,
    port: u16,
    fingerprint: String,
}

impl Home {
    fn start() -> Home {
        let script = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/home.ts");
        let mut child = Command::new("bun")
            .arg(script)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .expect("bun runs the home (is bun on PATH?)");
        let stdout = child.stdout.take().unwrap();
        let mut first = String::new();
        BufReader::new(stdout).read_line(&mut first).unwrap();
        let mut parts = first.split_whitespace();
        let port: u16 = parts.next().expect("a port").parse().expect("a port number");
        let fingerprint = parts.next().expect("a fingerprint").to_string();
        Home { child, port, fingerprint }
    }

    fn pipe_url(&self) -> String {
        format!("ws://127.0.0.1:{}/pipe", self.port)
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        drop(self.child.stdin.take());
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn http(address: &str, request: &str) -> (u16, String, String) {
    http_within(address, request, Duration::from_secs(10))
}

fn http_within(address: &str, request: &str, wait: Duration) -> (u16, String, String) {
    let mut stream = TcpStream::connect(address).unwrap();
    stream.set_read_timeout(Some(wait)).unwrap();
    stream.write_all(request.as_bytes()).unwrap();
    let mut raw = Vec::new();
    let read = stream.read_to_end(&mut raw);
    let text = String::from_utf8_lossy(&raw).to_string();
    let (head, body) = text
        .split_once("\r\n\r\n")
        .unwrap_or_else(|| panic!("a head and a body within {wait:?}, got {} bytes (read ended: {read:?}): {text:?}", raw.len()));
    let status: u16 = head.split_whitespace().nth(1).unwrap().parse().unwrap();
    let body = if head.to_ascii_lowercase().contains("transfer-encoding: chunked") {
        let mut out = String::new();
        let mut rest = body;
        while let Some((size, after)) = rest.split_once("\r\n") {
            let size = usize::from_str_radix(size.trim(), 16).unwrap_or(0);
            if size == 0 {
                break;
            }
            out.push_str(&after[..size]);
            rest = &after[size + 2..];
        }
        out
    } else {
        body.to_string()
    };
    (status, head.to_string(), body)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_shell_reaches_the_daemons_door_through_the_seal() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();

    let (status, _, body) = http(
        &address,
        &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nOrigin: http://{address}\r\nCookie: tend_session=abc\r\nConnection: close\r\n\r\n"),
    );
    assert_eq!(status, 200);
    let seen: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(seen["ok"], true);
    assert!(seen["seen"]["cookie"].is_null(), "browser cookies must never cross an endpoint boundary");
    assert_eq!(seen["seen"]["host"], address);
    assert!(seen["seen"]["origin"].is_null());

    let (status, _, body) = http(
        &address,
        &format!("POST /v1/echo HTTP/1.1\r\nHost: {address}\r\nContent-Type: text/plain\r\nContent-Length: 14\r\nConnection: close\r\n\r\na body, sealed"),
    );
    assert_eq!(status, 200);
    assert_eq!(body, "a body, sealed");

    let (status, head, body) = http(&address, &format!("GET /v1/stream HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200);
    assert!(head.contains("application/x-ndjson"), "{head}");
    assert_eq!(body, "{\"n\":1}\n{\"n\":2}\n{\"n\":3}\n");

    let (status, _, _) = http(&address, &format!("GET /v1/nothing HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 204);

    let (status, _, body) = http(&address, &format!("GET / HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert!(status == 200 || status == 503);
    if status == 200 { assert!(body.contains("tend-isolated-machine-views")); }
    assert!(!body.contains("Tend on a phone"), "even the home cannot replace bundled page code");
    door.close();
}

fn header_values(head: &str, header: &str) -> Vec<String> {
    head.lines()
        .filter_map(|line| line.split_once(':'))
        .filter(|(name, _)| name.trim().eq_ignore_ascii_case(header))
        .map(|(_, value)| value.trim().to_string())
        .collect()
}

fn audiences(head: &str) -> Vec<String> {
    header_values(head, "tend-line-audience")
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn simultaneous_native_peers_keep_their_own_audiences_sessions_and_lifetimes() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let home = Home::start();
    let machine = Home::start();
    let home_keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let route = "bcdefghijklmnopqrstuvwxyza";
    let machine_keeper = Arc::new(LineKeeper::new(vec![format!("ws://127.0.0.1:{}/r/{route}/pipe", machine.port)], machine.fingerprint.clone(), Audience::Machine(route.into())));
    let door = proxy::open(home_keeper.clone()).await.unwrap();
    door.mount_keepers(vec![home_keeper.clone(), machine_keeper.clone()]).await.unwrap();
    let address = door.address.to_string();
    let origin = format!("http://{address}");
    let home_path = door.peer_base(&home_keeper).unwrap().trim_end_matches('/').to_owned();
    let machine_path = door.peer_base(&machine_keeper).unwrap().trim_end_matches('/').to_owned();
    let url_of = |path: &str| tauri::Url::parse(&origin).unwrap().join(path).unwrap();
    let get = |path: &str, cookie: &str| {
        let url = url_of(path);
        let address = format!("127.0.0.1:{}", url.port().unwrap());
        http(&address, &format!("GET {} HTTP/1.1\r\nHost: {address}\r\nOrigin: {origin}\r\nCookie: {cookie}\r\nConnection: close\r\n\r\n", url.path()))
    };
    for base in [&home_path, &machine_path] { assert_ne!(url_of(base).origin(), url_of(&origin).origin()); }
    assert_ne!(url_of(&home_path).origin(), url_of(&machine_path).origin());
    let pair = |prefix: &str| {
        let url = url_of(&format!("{prefix}/v1/session"));
        let address = format!("127.0.0.1:{}", url.port().unwrap());
        let (status, head, _) = http(&address, &format!("POST {} HTTP/1.1\r\nHost: {address}\r\nOrigin: {origin}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", url.path()));
        assert_eq!(status, 200);
        let cookie = header_values(&head, "set-cookie").pop().unwrap();
        assert!(cookie.contains(&format!("Path={};", url.path().trim_end_matches("/session"))), "{cookie}");
        assert!(!cookie.contains(&"a".repeat(64)), "daemon tokens remain native");
        cookie.split(';').next().unwrap().to_owned()
    };
    let nonce_url = url_of(&format!("{home_path}/v1/session/nonce"));
    let api_address = format!("127.0.0.1:{}", nonce_url.port().unwrap());
    let (status, head, _) = http(&api_address, &format!("OPTIONS {} HTTP/1.1\r\nHost: {api_address}\r\nOrigin: {origin}\r\nAccess-Control-Request-Method: GET\r\nConnection: close\r\n\r\n", nonce_url.path()));
    assert_eq!(status, 204);
    assert_eq!(header_values(&head, "access-control-allow-origin"), vec![origin.clone()]);
    assert!(!home_keeper.alive().await, "preflight never dials or forwards to a daemon");
    for path in ["/", "/index.html", "/v1/health", &format!("/_tend/peers/{}/v1/session/nonce", "f".repeat(64))] {
        let (status, _, _) = http(&api_address, &format!("GET {path} HTTP/1.1\r\nHost: {api_address}\r\nOrigin: {origin}\r\nConnection: close\r\n\r\n"));
        assert_eq!(status, 403, "an API port only accepts its exact pinned prefix: {path}");
    }
    let (status, _, _) = http(&api_address, &format!("OPTIONS {} HTTP/1.1\r\nHost: {api_address}\r\nOrigin: {origin}\r\nAccess-Control-Request-Method: POST\r\nAccess-Control-Request-Headers: content-type,cookie\r\nConnection: close\r\n\r\n", nonce_url.path()));
    assert_eq!(status, 403);
    let (status, _, _) = http(&api_address, &format!("GET {} HTTP/1.1\r\nHost: {api_address}\r\nOrigin: {origin}\r\nService-Worker: script\r\nConnection: close\r\n\r\n", nonce_url.path()));
    assert_eq!(status, 403);
    assert!(!home_keeper.alive().await, "rejected paths and preflights do not contact the owning daemon");
    for unwanted in [None, Some("null".to_owned()), Some("https://foreign.test".to_owned()), Some(nonce_url.origin().ascii_serialization())] {
        let origin_header = unwanted.map_or(String::new(), |value| format!("Origin: {value}\r\n"));
        let (status, head, _) = http(&api_address, &format!("GET {} HTTP/1.1\r\nHost: {api_address}\r\n{origin_header}Connection: close\r\n\r\n", nonce_url.path()));
        assert_eq!(status, 403);
        assert!(header_values(&head, "access-control-allow-origin").is_empty());
    }
    for (prefix, audience) in [(&home_path, format!("home.{}", home.fingerprint)), (&machine_path, format!("{route}.{}", machine.fingerprint))] {
        let (status, head, _) = get(&format!("{prefix}/v1/session/nonce"), "");
        assert_eq!(status, 200);
        assert_eq!(audiences(&head), vec![audience]);
        assert_eq!(header_values(&head, "cache-control"), vec!["no-store".to_string()]);
        assert_eq!(header_values(&head, "access-control-allow-origin"), vec![origin.clone()]);
        assert_eq!(header_values(&head, "access-control-expose-headers"), vec!["tend-line-audience".to_owned()]);
    }
    let home_gate = pair(&home_path);
    let machine_gate = pair(&machine_path);
    assert_ne!(home_gate, machine_gate);
    for (prefix, own, other) in [(&home_path, &home_gate, &machine_gate), (&machine_path, &machine_gate, &home_gate)] {
        let (_, _, own_body) = get(&format!("{prefix}/v1/health"), own);
        assert_eq!(serde_json::from_str::<serde_json::Value>(&own_body).unwrap()["seen"]["cookie"], format!("tend_session={}", "a".repeat(64)));
        let (_, _, other_body) = get(&format!("{prefix}/v1/health"), other);
        assert!(serde_json::from_str::<serde_json::Value>(&other_body).unwrap()["seen"]["cookie"].is_null(), "a gate never crosses a peer boundary");
        let (status, head, body) = get(&format!("{prefix}/v1/views/Workers/ABC123"), own);
        assert_eq!(status, 200);
        assert_eq!(header_values(&head, "content-type"), vec!["text/plain; charset=utf-8".to_string()]);
        assert!(body.contains("export default"));
        for path in ["/v1/redirect-peer", "/v1/active-answer"] {
            let (status, head, _) = get(&format!("{prefix}{path}"), own);
            assert_eq!(status, 502, "{prefix}{path}");
            assert!(header_values(&head, "location").is_empty());
        }
        let (status, head, _) = get(&format!("{prefix}/v1/site-state-attack"), own);
        assert_eq!(status, 200);
        assert!(header_values(&head, "clear-site-data").is_empty());
        assert!(header_values(&head, "report-to").is_empty());
    }
    let (_, _, root_body) = get("/v1/health", &home_gate);
    assert!(serde_json::from_str::<serde_json::Value>(&root_body).unwrap()["seen"]["cookie"].is_null(), "the compatibility home route has its own gate");
    let (_, head, _) = get("/v1/site-state-attack", "");
    assert!(header_values(&head, "clear-site-data").is_empty());
    assert_eq!(get(&format!("{machine_path}/assets/app-0123abcd.js"), "").0, 403);
    assert_eq!(get(&format!("/_tend/peers/{}/v1/health", "f".repeat(64)), "").0, 403);
    // Repeated catalog reads retain the already admitted peer's session.
    let same_machine = Arc::new(LineKeeper::new(vec![format!("ws://127.0.0.1:{}/r/{route}/pipe", machine.port)], machine.fingerprint.clone(), Audience::Machine(route.into())));
    door.mount_keepers(vec![home_keeper.clone(), same_machine]).await.unwrap();
    let (_, _, retained) = get(&format!("{machine_path}/v1/health"), &machine_gate);
    assert_eq!(serde_json::from_str::<serde_json::Value>(&retained).unwrap()["seen"]["cookie"], format!("tend_session={}", "a".repeat(64)));

    drop(home);
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(get(&format!("{home_path}/v1/health"), &home_gate).0, 502);
    assert_eq!(get(&format!("{machine_path}/v1/health"), &machine_gate).0, 200, "a stopped Mac cannot interrupt the machine reader");
    let machine_url = url_of(&format!("{machine_path}/v1/forever"));
    let machine_address = format!("127.0.0.1:{}", machine_url.port().unwrap());
    let mut stream = tokio::net::TcpStream::connect(&machine_address).await.unwrap();
    stream.write_all(format!("GET {} HTTP/1.1\r\nHost: {machine_address}\r\nOrigin: {origin}\r\nCookie: {machine_gate}\r\n\r\n", machine_url.path()).as_bytes()).await.unwrap();
    let mut received = Vec::new();
    while !String::from_utf8_lossy(&received).contains("first") { received.push(stream.read_u8().await.unwrap()); }
    door.mount_keepers(vec![home_keeper.clone()]).await.unwrap();
    let mut tail = Vec::new();
    tokio::time::timeout(Duration::from_secs(1), stream.read_to_end(&mut tail)).await.expect("removed peer stream is joined").unwrap();
    assert!(tokio::net::TcpStream::connect(&machine_address).await.is_err(), "retired API listener is closed");
    assert!(door.peer_base(&machine_keeper).is_none());
    assert!(matches!(machine_keeper.line().await, Err(LineError::Closed { .. })), "removed peers cannot redial");
    door.close_joined().await.unwrap();
    assert!(matches!(home_keeper.line().await, Err(LineError::Closed { .. })));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn adding_apis_preserves_the_existing_mixed_home_stream_jar_and_listener() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let home = Home::start();
    let mixed = vec![home.pipe_url(), format!("ws://127.0.0.1:{}/r/{}/pipe", home.port, "a".repeat(26))];
    let keeper = Arc::new(LineKeeper::new(mixed, home.fingerprint.clone(), Audience::Home));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let root = door.url().trim_end_matches('/').to_owned();
    let mut original = tokio::net::TcpStream::connect(door.address).await.unwrap();
    original.write_all(format!("GET /v1/forever HTTP/1.1\r\nHost: {}\r\nOrigin: {root}\r\n\r\n", door.address).as_bytes()).await.unwrap();
    let mut bytes = Vec::new();
    while !bytes.ends_with(b"first\n\r\n") { bytes.push(original.read_u8().await.unwrap()); }
    door.mount_keepers(vec![keeper.clone()]).await.unwrap();
    assert!(tokio::time::timeout(Duration::from_millis(100), original.read_u8()).await.is_err(), "the first API mount must not cancel the shell compatibility stream");
    let base = door.peer_base(&keeper).unwrap();
    let url: tauri::Url = base.parse().unwrap();
    let address = format!("127.0.0.1:{}", url.port().unwrap());
    let (status, head, _) = http(&address, &format!("POST {}v1/session HTTP/1.1\r\nHost: {address}\r\nOrigin: {root}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", url.path()));
    assert_eq!(status, 200);
    let gate = header_values(&head, "set-cookie").pop().unwrap().split(';').next().unwrap().to_owned();
    let mut api_stream = tokio::net::TcpStream::connect(&address).await.unwrap();
    api_stream.write_all(format!("GET {}v1/forever HTTP/1.1\r\nHost: {address}\r\nOrigin: {root}\r\nCookie: {gate}\r\n\r\n", url.path()).as_bytes()).await.unwrap();
    let mut bytes = Vec::new();
    while !bytes.ends_with(b"first\n\r\n") { bytes.push(api_stream.read_u8().await.unwrap()); }
    let peer = Arc::new(LineKeeper::new(vec![format!("ws://127.0.0.1:{}/r/{}/pipe", home.port, "b".repeat(26))], home.fingerprint.clone(), Audience::Machine("b".repeat(26))));
    door.mount_keepers(vec![keeper.clone(), peer]).await.unwrap();
    assert_eq!(door.peer_base(&keeper), Some(base));
    assert!(tokio::time::timeout(Duration::from_millis(100), api_stream.read_u8()).await.is_err(), "an additive peer mount must retain the authenticated home API stream");
    let (status, _, body) = http(&address, &format!("GET {}v1/health HTTP/1.1\r\nHost: {address}\r\nOrigin: {root}\r\nCookie: {gate}\r\nConnection: close\r\n\r\n", url.path()));
    assert_eq!(status, 200);
    assert_eq!(serde_json::from_str::<serde_json::Value>(&body).unwrap()["seen"]["cookie"], format!("tend_session={}", "a".repeat(64)));
    drop(original); drop(api_stream);
    door.close_joined().await.unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_door_names_the_audience_on_the_nonce_alone_and_caches_nothing_a_machine_serves() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();
    let get = |path: &str| http(&address, &format!("GET {path} HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    let asset = "/assets/app-0123abcd.js";

    let (status, head, body) = get("/v1/session/nonce");
    assert_eq!(status, 200);
    assert_eq!(body, "{\"nonce\":\"fixture\"}");
    assert_eq!(audiences(&head), vec![format!("home.{}", home.fingerprint)]);
    assert_eq!(header_values(&head, "cache-control"), vec!["no-store".to_string()]);
    for path in ["/v1/health", "/v1/audience-spoof"] {
        let (status, head, _) = get(path);
        assert_eq!(status, 200, "{path}");
        assert!(audiences(&head).is_empty(), "{path}: {head}");
    }
    let (status, head, body) = get(asset);
    assert!(status == 404 || status == 503);
    assert_ne!(body, "export {}", "the home cannot serve executable code into the installation origin");
    assert_eq!(header_values(&head, "cache-control"), vec!["no-store".to_string()]);
    let (status, _, _) = http(&address, &format!("GET / HTTP/1.1\r\nHost: {address}\r\nService-Worker: script\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 403);

    let machine = "cdefghijklmnopqrstuvwxyzab";
    let machine_line = format!("ws://127.0.0.1:{}/r/{machine}/pipe", home.port);
    let replacement = Arc::new(LineKeeper::new(vec![machine_line], home.fingerprint.clone(), Audience::Machine(machine.into())));
    replacement.line().await.unwrap();
    door.replace_keeper(replacement).await.unwrap();
    assert_eq!(door.address.to_string(), address);
    let (status, head, _) = get("/v1/session/nonce");
    assert_eq!(status, 200);
    assert_eq!(audiences(&head), vec![format!("{machine}.{}", home.fingerprint)]);
    assert_eq!(header_values(&head, "cache-control"), vec!["no-store".to_string()]);
    let (status, head, body) = get(asset);
    assert!(status == 404 || status == 503);
    assert_ne!(body, "export {}", "machine-served code cannot replace a trusted asset");
    assert_eq!(header_values(&head, "cache-control"), vec!["no-store".to_string()]);
    assert!(header_values(&head, "expires").is_empty(), "{head}");
    assert!(audiences(&head).is_empty(), "{head}");
    let (status, _, body) = get("/");
    assert!(status == 200 || status == 503);
    if status == 200 { assert!(body.contains("tend-isolated-machine-views"), "the native shell marks isolated views"); }
    let (status, head, body) = get("/v1/views/Workers/ABC123");
    assert_eq!(status, 200);
    assert_eq!(header_values(&head, "content-type"), vec!["text/plain; charset=utf-8".to_string()]);
    assert!(body.contains("export default"));
    let (_, head, _) = get("/v1/audience-spoof");
    assert!(audiences(&head).is_empty(), "{head}");
    door.close_joined().await.unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn telemetry_context_crosses_the_native_seal() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();
    let traceparent = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";

    let (status, _, body) = http(
        &address,
        &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\ntraceparent: {traceparent}\r\nConnection: close\r\n\r\n"),
    );
    assert_eq!(status, 200);
    let seen: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(seen["seen"]["traceparent"], traceparent);

    let diagnostic = serde_json::json!({ "schemaVersion": 1, "traceparent": traceparent, "attempt": 1 }).to_string();
    let (status, _, body) = http(
        &address,
        &format!("POST /v1/echo HTTP/1.1\r\nHost: {address}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{diagnostic}", diagnostic.len()),
    );
    assert_eq!(status, 200);
    assert_eq!(body, diagnostic);
    door.close();
    keeper.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_wrong_fingerprint_is_refused_with_the_seals_code() {
    let home = Home::start();
    let refused = SealedLine::connect(&home.pipe_url(), "abcdefghijklmnopqrstuvwxyz234567").await;
    match refused {
        Err(LineError::Closed { code, reason }) => {
            assert_eq!(code, 4403);
            assert_eq!(reason, "the phone expects another home");
        }
        other => panic!("expected the seal's refusal, got {:?}", other.err()),
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_door_redials_a_dropped_line_on_the_next_request() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();
    let (status, _, _) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200);
    let line = keeper.line().await.unwrap();
    line.close();
    assert!(!keeper.alive().await);
    let (status, _, _) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200);
    assert!(keeper.alive().await);
    drop(home);
    tokio::time::sleep(Duration::from_millis(200)).await;
    let (status, _, body) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 502, "{body}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn closing_the_door_retires_an_already_accepted_keep_alive_socket() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let mut client = tokio::net::TcpStream::connect(door.address).await.unwrap();
    client.write_all(format!("GET /v1/nothing HTTP/1.1\r\nHost: {}\r\n\r\n", door.address).as_bytes()).await.unwrap();
    let mut head = Vec::new();
    tokio::time::timeout(Duration::from_secs(5), async {
        while !head.ends_with(b"\r\n\r\n") {
            head.push(client.read_u8().await.unwrap());
        }
    }).await.expect("the accepted connection answers its first request");
    assert!(String::from_utf8_lossy(&head).starts_with("HTTP/1.1 204"));

    door.close_joined().await.unwrap();
    if client.write_all(format!("GET /v1/health HTTP/1.1\r\nHost: {}\r\n\r\n", door.address).as_bytes()).await.is_ok() {
        let mut next = [0; 1];
        let received = tokio::time::timeout(Duration::from_secs(1), client.read(&mut next))
            .await.expect("retirement closes the accepted socket promptly");
        assert!(matches!(received, Ok(0) | Err(_)), "a retired socket answered another request: {received:?}");
    }
    keeper.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_retired_keeper_cannot_redial_its_previous_home() {
    let home = Home::start();
    let keeper = LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home);
    keeper.line().await.unwrap();
    keeper.close().await;
    assert!(!keeper.alive().await);
    assert!(matches!(keeper.line().await, Err(LineError::Closed { .. })), "retirement must be permanent");
    assert!(!keeper.alive().await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_webview_that_stops_reading_stops_the_home() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();

    let mut stream = TcpStream::connect(&address).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
    stream
        .write_all(format!("GET /v1/forever HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n").as_bytes())
        .unwrap();
    let mut seen = String::new();
    while !seen.contains("first") {
        let mut piece = [0u8; 256];
        let read = stream.read(&mut piece).expect("the answer's first chunk");
        assert!(read > 0, "the door closed before the first chunk: {seen:?}");
        seen.push_str(&String::from_utf8_lossy(&piece[..read]));
    }
    drop(stream);

    let deadline = std::time::Instant::now() + Duration::from_secs(2);
    loop {
        let (_, _, body) = http(&address, &format!("GET /v1/aborted HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
        let counted: serde_json::Value = serde_json::from_str(&body).unwrap();
        if counted["aborted"] == 1 {
            break;
        }
        assert!(std::time::Instant::now() < deadline, "the home was never told to stop: {body}");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_answer_nobody_reads_is_dropped_and_the_line_carries_on() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();

    let mut flood = TcpStream::connect(&address).unwrap();
    flood
        .write_all(format!("GET /v1/flood HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n").as_bytes())
        .unwrap();

    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    loop {
        let (_, _, body) = http(&address, &format!("GET /v1/aborted HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
        let counted: serde_json::Value = serde_json::from_str(&body).unwrap();
        if counted["aborted"] == 1 {
            break;
        }
        assert!(std::time::Instant::now() < deadline, "the flood was never stopped: {body}");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    let (status, _, _) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200);
    drop(flood);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_large_answer_crosses_the_seal_whole() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();

    let megabytes = 64;
    let mut stream = TcpStream::connect(&address).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(30))).unwrap();
    stream
        .write_all(
            format!("GET /v1/bulk?mb={megabytes} HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n").as_bytes(),
        )
        .unwrap();
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).unwrap();
    let head_end = raw.windows(4).position(|w| w == b"\r\n\r\n").expect("a head") + 4;
    let head = String::from_utf8_lossy(&raw[..head_end]).to_string();
    assert!(head.starts_with("HTTP/1.1 200"), "{head}");
    let body = raw.len() - head_end;
    let want = megabytes * 1024 * 1024;
    assert!(body >= want, "only {body} of {want} bytes crossed the seal");

    let (status, _, _) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200, "the line did not survive the bulk answer");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_native_proxy_carries_uploads_and_bounds_ordinary_bodies() {
    use base64::Engine;
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let door = proxy::open(keeper).await.unwrap();
    let address = door.address.to_string();
    let body = serde_json::json!({
        "machine": "local", "upload": "u-1", "offset": 0,
        "data": base64::engine::general_purpose::STANDARD.encode(vec![0; 8 * 1024 * 1024])
    }).to_string();
    let request = format!("POST /v1/rpc/machines.upload.append HTTP/1.1\r\nHost: {address}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
    let wait = head_deadline_for("POST", "/v1/rpc/machines.upload.append", body.len()) + Duration::from_secs(5);
    let (status, _, answer) = http_within(&address, &request, wait);
    assert_eq!(status, 200, "{answer}");
    assert_eq!(serde_json::from_str::<serde_json::Value>(&answer).unwrap()["bytes"], body.len());

    let (status, _, _) = http(&address, &format!("POST /v1/echo HTTP/1.1\r\nHost: {address}\r\nContent-Length: 65537\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 413);
    let (status, _, _) = http(&address, &format!("POST /v1/rpc/machines.upload.append HTTP/1.1\r\nHost: {address}\r\nContent-Length: 11250349\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 413);
    let chunk = "x".repeat(65537);
    let (status, _, _) = http(&address, &format!("POST /v1/echo HTTP/1.1\r\nHost: {address}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n10001\r\n{chunk}\r\n0\r\n\r\n"));
    assert_eq!(status, 413);
    door.close();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_head_that_never_comes_is_answered_504_and_the_line_carries_on() {
    let home = Home::start();
    let deadlines = LineDeadlines { head: Duration::from_millis(300), ..LineDeadlines::DEFAULT };
    let keeper = Arc::new(LineKeeper::with_policy(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home, HeartbeatPolicy::DEFAULT, deadlines));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();

    let started = std::time::Instant::now();
    let (status, _, body) = http(&address, &format!("GET /v1/never HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 504, "{body}");
    assert!(body.contains("did not answer in time"), "{body}");
    assert!(started.elapsed() < Duration::from_secs(5), "the deadline, not the socket, answered");
    assert!(keeper.alive().await, "a slow answer is not a dead line");
    assert_eq!(keeper.state(), ConnectionState::Connected);

    let (status, _, _) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200);
    door.close();
    keeper.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_body_silent_past_the_idle_bound_ends_and_the_home_is_told_to_stop() {
    let home = Home::start();
    let deadlines = LineDeadlines { body_idle: Duration::from_millis(300), ..LineDeadlines::DEFAULT };
    let keeper = Arc::new(LineKeeper::with_policy(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home, HeartbeatPolicy::DEFAULT, deadlines));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();

    let mut stream = TcpStream::connect(&address).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
    stream
        .write_all(format!("GET /v1/forever HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n").as_bytes())
        .unwrap();
    let started = std::time::Instant::now();
    let mut raw = Vec::new();
    let _ = stream.read_to_end(&mut raw);
    let text = String::from_utf8_lossy(&raw);
    assert!(text.contains("first"), "{text}");
    assert!(started.elapsed() < Duration::from_secs(5), "the idle bound ended the body");

    let deadline = std::time::Instant::now() + Duration::from_secs(2);
    loop {
        let (_, _, body) = http(&address, &format!("GET /v1/aborted HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
        let counted: serde_json::Value = serde_json::from_str(&body).unwrap();
        if counted["aborted"] == 1 {
            break;
        }
        assert!(std::time::Instant::now() < deadline, "the home was never told to stop: {body}");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(keeper.alive().await);
    door.close();
    keeper.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_home_that_stops_answering_pings_is_found_dead_at_the_policys_misses() {
    let mut home = Home::start();
    let policy = HeartbeatPolicy { interval: Duration::from_millis(100), misses_before_dead: 3 };
    let keeper = Arc::new(LineKeeper::with_policy(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home, policy, LineDeadlines::DEFAULT));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();
    let (status, _, _) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200);
    tokio::time::sleep(policy.dead_after() * 3).await;
    assert!(keeper.alive().await, "a pinged home that answers is alive");
    assert_eq!(keeper.state(), ConnectionState::Connected);

    let pid = home.child.id() as i32;
    assert_eq!(unsafe { libc::kill(pid, libc::SIGSTOP) }, 0);
    let dead_by = std::time::Instant::now() + policy.dead_after() * 6;
    while keeper.alive().await {
        assert!(std::time::Instant::now() < dead_by, "the line was never declared dead");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    match keeper.state() {
        ConnectionState::ReconnectFailed { reason: FailureReason::Deadline, .. } => {}
        other => panic!("a paused home reads as a deadline failure, got {other:?}"),
    }
    assert_eq!(unsafe { libc::kill(pid, libc::SIGCONT) }, 0);
    let recovered = std::time::Instant::now() + Duration::from_secs(10);
    loop {
        let (status, _, _) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
        if status == 200 {
            break;
        }
        assert!(std::time::Instant::now() < recovered, "the home never came back on the line");
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(keeper.state(), ConnectionState::Connected);
    door.close();
    keeper.close().await;
    let _ = home.child.kill();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn requests_that_find_the_line_dead_share_one_dial() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let first = keeper.line().await.unwrap();
    first.close();
    assert!(!keeper.alive().await);
    let (a, b) = tokio::join!(keeper.line(), keeper.line());
    let (a, b) = (a.unwrap(), b.unwrap());
    assert!(Arc::ptr_eq(&a, &b), "both waiters got the one dial's line");
    assert!(!Arc::ptr_eq(&a, &first));
    assert_eq!(keeper.state(), ConnectionState::Connected);
    keeper.close().await;
}


#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "launched explicitly by the isolated browser acceptance fixture"]
async fn native_origin_browser_fixture() {
    let root = std::path::PathBuf::from(std::env::var("TEND_ORIGIN_FIXTURE_ROOT").expect("temporary origin root"));
    let held = tend_native::connection::Held::default();
    println!("TEND_ORIGIN_READY");
    for command in std::io::stdin().lock().lines() {
        let value: serde_json::Value = serde_json::from_str(&command.unwrap()).unwrap();
        if value["stop"] == true { break; }
        if value["close"] == true { held.close().await; println!("TEND_ORIGIN_REPLY {{\"closed\":true}}"); continue; }
        let lines: Vec<String> = serde_json::from_value(value["lines"].clone()).unwrap();
        let fingerprint = value["fingerprint"].as_str().unwrap().to_owned();
        let audience = Audience::parse(value["audience"].as_str().unwrap()).unwrap();
        let reply = match held.open(&root, lines, fingerprint, audience).await {
            Ok(url) => serde_json::json!({ "url": url }),
            Err(error) => serde_json::json!({ "error": error }),
        };
        println!("TEND_ORIGIN_REPLY {reply}");
    }
    held.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn native_sessions_require_the_endpoint_browser_gate_and_switch_drains_it() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    let door = proxy::open(keeper).await.unwrap();
    let address = door.address.to_string();
    let (status, head, _) = http(&address, &format!("POST /v1/session HTTP/1.1\r\nHost: {address}\r\nOrigin: http://{address}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200);
    let gate = head.lines().find_map(|line| line.strip_prefix("set-cookie: ")).unwrap().split(';').next().unwrap().to_owned();
    assert!(gate.starts_with("tend_proxy_session_"));
    assert!(!gate.contains(&"a".repeat(64)), "the daemon session stays native");
    for cookie in [String::new(), "tend_session=forged".into(), format!("{gate}; {gate}")] {
        let (_, _, body) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nOrigin: http://{address}\r\nSec-Fetch-Site: same-origin\r\nCookie: {cookie}\r\nConnection: close\r\n\r\n"));
        assert!(serde_json::from_str::<serde_json::Value>(&body).unwrap()["seen"]["cookie"].is_null());
    }
    let (_, _, body) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nCookie: {gate}\r\nConnection: close\r\n\r\n"));
    assert_eq!(serde_json::from_str::<serde_json::Value>(&body).unwrap()["seen"]["cookie"], format!("tend_session={}", "a".repeat(64)));
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut old_keepalive = tokio::net::TcpStream::connect(&address).await.unwrap();
    old_keepalive.write_all(format!("GET /v1/nothing HTTP/1.1\r\nHost: {address}\r\n\r\n").as_bytes()).await.unwrap();
    let mut received = Vec::new();
    while !received.ends_with(b"\r\n\r\n") { received.push(old_keepalive.read_u8().await.unwrap()); }
    assert!(String::from_utf8_lossy(&received).starts_with("HTTP/1.1 204"));
    let mut old_stream = tokio::net::TcpStream::connect(&address).await.unwrap();
    old_stream.write_all(format!("GET /v1/forever HTTP/1.1\r\nHost: {address}\r\n\r\n").as_bytes()).await.unwrap();
    let mut received = Vec::new();
    while !String::from_utf8_lossy(&received).contains("first") { received.push(old_stream.read_u8().await.unwrap()); }
    let replacement = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone(), Audience::Home));
    replacement.line().await.unwrap();
    door.replace_keeper(replacement).await.unwrap();
    for mut retired in [old_keepalive, old_stream] {
        let mut rest = Vec::new();
        tokio::time::timeout(Duration::from_secs(1), retired.read_to_end(&mut rest)).await.expect("old HTTP generation drained").unwrap();
    }
    assert_eq!(door.address.to_string(), address);
    let (_, _, body) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nCookie: {gate}\r\nConnection: close\r\n\r\n"));
    assert!(serde_json::from_str::<serde_json::Value>(&body).unwrap()["seen"]["cookie"].is_null());
    let (status, _, _) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nOrigin: https://foreign.test\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 403);
    door.close_joined().await.unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn saved_native_origin_refuses_occupied_ports_and_changed_evidence_without_fallback() {
    let home = Home::start();
    let root = std::env::temp_dir().join(format!("tend-origin-refusal-{}-{}", std::process::id(), home.port));
    let held = tend_native::connection::Held::default();
    let lines = vec![home.pipe_url()];
    let url = held.open(&root, lines.clone(), home.fingerprint.clone(), Audience::Home).await.unwrap();
    let address = url.trim_start_matches("http://").trim_end_matches('/');
    let before = std::fs::read(root.join("sealed-origins/origins-v1.json")).unwrap();
    let wrong = if home.fingerprint == "a".repeat(32) { "b".repeat(32) } else { "a".repeat(32) };
    assert!(held.open(&root, lines.clone(), wrong, Audience::Home).await.is_err());
    assert_eq!(http(address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n")).0, 200);
    held.close().await;
    let occupied = tokio::net::TcpListener::bind(address).await.unwrap();
    let error = held.open(&root, lines.clone(), home.fingerprint.clone(), Audience::Home).await.unwrap_err();
    assert!(error.contains("occupied"));
    assert_eq!(std::fs::read(root.join("sealed-origins/origins-v1.json")).unwrap(), before);
    drop(occupied);
    assert_eq!(held.open(&root, lines.clone(), home.fingerprint.clone(), Audience::Home).await.unwrap(), url);
    std::fs::remove_file(root.join("sealed-origins/origins-v1.json")).unwrap();
    assert!(held.open(&root, lines, home.fingerprint.clone(), Audience::Home).await.is_err());
    held.close().await;
    std::fs::remove_dir_all(root).unwrap();
}
