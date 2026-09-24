//! The shell's sealed line against the daemon's real sealed door: `bun`
//! runs tests/home.ts (tend/apps/daemon/src/phone/sealed-door.ts on a WebSocket), the shell
//! dials it with the fingerprint it printed, and a plain HTTP client speaks
//! to the local door as the webview would.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::let_underscore_must_use, reason = "an integration test reports by panicking; its helpers are test code the crate-wide test allowance does not reach")]


use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use tend_native::connection::line::{head_deadline_for, LineDeadlines, LineError, LineKeeper, SealedLine};
use tend_native::connection::proxy;
use tend_native::connection::state::{ConnectionState, FailureReason, HeartbeatPolicy};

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

/// A raw HTTP/1.1 exchange, the way any client speaks to the door. Ten
/// seconds is plenty for a small request: the door answers under its own
/// deadlines, and a hung test is better dead than parked.
fn http(address: &str, request: &str) -> (u16, String, String) {
    http_within(address, request, Duration::from_secs(10))
}

/// The exchange with its own wait for the head. Sealing and unsealing cost
/// CPU per byte, so a body of megabytes on a slow, loaded runner takes
/// longer than a flat wait allows; a caller sending one waits at least as
/// long as the door itself does for that request (`head_deadline_for`), so
/// the only thing that ends the wait early is the door's own answer.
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
    /* Chunked bodies come as hex-sized pieces; join the pieces. */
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
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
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
    /* The native door validates its own Origin before the sealed hop. */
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

    let (status, _, _) = http(&address, &format!("GET / HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200);
    door.close();
}

/// The values a head carries under one header name, whatever its case.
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

/// D038 as amended by LD-10a: the phone signs for the audience the door
/// names on the session nonce — the route its pinned line serves and that
/// line's seal — and never for one a home put in its own answer. No other
/// answer names it, and the nonce is never cached, so the pin never rests
/// in the origin's storage. Every route's page shares the door's one
/// origin, so nothing a route serves may answer for the next route's page:
/// no service worker, and nothing a machine serves stays in the HTTP cache.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_door_names_the_audience_on_the_nonce_alone_and_caches_nothing_a_machine_serves() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();
    let get = |path: &str| http(&address, &format!("GET {path} HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    let asset = "/assets/app-0123abcd.js";

    /* The home asks for its nonce to be cached and names two audiences of
       its own, in two cases: the door drops all of it and names its line. */
    let (status, head, body) = get("/v1/session/nonce");
    assert_eq!(status, 200);
    assert_eq!(body, "{\"nonce\":\"fixture\"}");
    assert_eq!(audiences(&head), vec![format!("home.{}", home.fingerprint)]);
    assert_eq!(header_values(&head, "cache-control"), vec!["no-store".to_string()]);
    /* Anywhere else the door names no audience, and drops the home's. */
    for path in ["/v1/health", "/v1/audience-spoof", asset] {
        let (status, head, _) = get(path);
        assert_eq!(status, 200, "{path}");
        assert!(audiences(&head).is_empty(), "{path}: {head}");
    }
    /* The home's own hashed asset keeps its year in the cache. */
    let (_, head, _) = get(asset);
    assert_eq!(header_values(&head, "cache-control"), vec!["public, max-age=31536000, immutable".to_string()]);
    let (status, _, _) = http(&address, &format!("GET / HTTP/1.1\r\nHost: {address}\r\nService-Worker: script\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 403);

    /* A switch to a machine's route, on the same door and origin: from the
       next request on, the nonce names the machine, and the machine's answer
       for the very asset the home cached for a year is never stored. */
    let machine = "cdefghijklmnopqrstuvwxyzab";
    let machine_line = format!("ws://127.0.0.1:{}/i/{}/m/{machine}/pipe", home.port, "a".repeat(26));
    let replacement = Arc::new(LineKeeper::new(vec![machine_line], home.fingerprint.clone()));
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
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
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
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();
    let (status, _, _) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200);
    /* The line drops — the phone walked out of coverage. */
    let line = keeper.line().await.unwrap();
    line.close();
    assert!(!keeper.alive().await);
    /* The next request finds it dead and dials again behind the same door. */
    let (status, _, _) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200);
    assert!(keeper.alive().await);
    /* A home that is gone for good: a plain 502, not a hang. */
    drop(home);
    tokio::time::sleep(Duration::from_millis(200)).await;
    let (status, _, body) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 502, "{body}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn closing_the_door_retires_an_already_accepted_keep_alive_socket() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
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
    // Closing the listener must close its accepted sockets too, even while
    // the old home remains available and its keeper could answer requests.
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
    let keeper = LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone());
    keeper.line().await.unwrap();
    keeper.close().await;
    assert!(!keeper.alive().await);
    assert!(matches!(keeper.line().await, Err(LineError::Closed { .. })), "retirement must be permanent");
    assert!(!keeper.alive().await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_webview_that_stops_reading_stops_the_home() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();

    /* An answer that never ends: read its first chunk, then walk away. */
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

    /* The home is told to stop, and cancels the stream it was serving. */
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
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();

    /* Ask for a flood and never read a byte of it. The socket stays open the
       whole way through: this must be the full buffer talking, not a body
       dropped by a client that went away. */
    let mut flood = TcpStream::connect(&address).unwrap();
    flood
        .write_all(format!("GET /v1/flood HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n").as_bytes())
        .unwrap();

    /* The buffer fills, that answer is dropped, and the home is told to stop.
       Every poll below rides the same line the flood is on — a line that had
       stalled could not answer them at all. */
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

/// A big answer must cross the seal whole: the line carried ~18 MB before it
/// broke, so this drives well past that and counts what arrived.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_large_answer_crosses_the_seal_whole() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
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
    /* Chunked framing costs a little; the body must still be all of it. */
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
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
    let door = proxy::open(keeper).await.unwrap();
    let address = door.address.to_string();
    let body = serde_json::json!({
        "machine": "local", "name": "sample.pdf",
        "base64": base64::engine::general_purpose::STANDARD.encode(vec![0; 10 * 1024 * 1024])
    }).to_string();
    let request = format!("POST /v1/rpc/machines.upload HTTP/1.1\r\nHost: {address}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
    /* The wait is the door's own rule for this request (thirty plus sixty
       seconds and two per MiB, CS-03) with room for its answer to cross: a
       flat ten seconds lost the head on a loaded two-vCPU runner, where
       sealing fourteen megabytes took longer than that. */
    let wait = head_deadline_for("POST", "/v1/rpc/machines.upload", body.len()) + Duration::from_secs(5);
    let (status, _, answer) = http_within(&address, &request, wait);
    assert_eq!(status, 200, "{answer}");
    assert_eq!(serde_json::from_str::<serde_json::Value>(&answer).unwrap()["bytes"], body.len());

    let (status, _, _) = http(&address, &format!("POST /v1/echo HTTP/1.1\r\nHost: {address}\r\nContent-Length: 65537\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 413);
    let (status, _, _) = http(&address, &format!("POST /v1/rpc/machines.upload HTTP/1.1\r\nHost: {address}\r\nContent-Length: 16777217\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 413);
    let chunk = "x".repeat(65537);
    let (status, _, _) = http(&address, &format!("POST /v1/echo HTTP/1.1\r\nHost: {address}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n10001\r\n{chunk}\r\n0\r\n\r\n"));
    assert_eq!(status, 413);
    door.close();
}

/// Every wait on the home is bounded (CS-03): a head that never comes is
/// answered 504 under the request's deadline, the home is told to stop, and
/// the line carries on for the next request.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_head_that_never_comes_is_answered_504_and_the_line_carries_on() {
    let home = Home::start();
    let deadlines = LineDeadlines { head: Duration::from_millis(300), ..LineDeadlines::DEFAULT };
    let keeper = Arc::new(LineKeeper::with_policy(vec![home.pipe_url()], home.fingerprint.clone(), HeartbeatPolicy::DEFAULT, deadlines));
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

/// An answer whose body goes silent past the idle bound ends, and the home
/// is told to stop sending it.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_body_silent_past_the_idle_bound_ends_and_the_home_is_told_to_stop() {
    let home = Home::start();
    let deadlines = LineDeadlines { body_idle: Duration::from_millis(300), ..LineDeadlines::DEFAULT };
    let keeper = Arc::new(LineKeeper::with_policy(vec![home.pipe_url()], home.fingerprint.clone(), HeartbeatPolicy::DEFAULT, deadlines));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();

    let mut stream = TcpStream::connect(&address).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
    stream
        .write_all(format!("GET /v1/forever HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n").as_bytes())
        .unwrap();
    let started = std::time::Instant::now();
    let mut raw = Vec::new();
    /* The socket ends — cleanly or with the error hyper makes of the timeout —
       once the body has been silent past the bound. */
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

/// The writer pings; a home that stops answering — paused, the way a phone
/// roaming from Wi-Fi to LTE leaves a socket that accepts writes and never
/// answers — is found dead at the policy's misses, never one, and the next
/// request redials once the home is back.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_home_that_stops_answering_pings_is_found_dead_at_the_policys_misses() {
    let mut home = Home::start();
    let policy = HeartbeatPolicy { interval: Duration::from_millis(100), misses_before_dead: 3 };
    let keeper = Arc::new(LineKeeper::with_policy(vec![home.pipe_url()], home.fingerprint.clone(), policy, LineDeadlines::DEFAULT));
    let door = proxy::open(keeper.clone()).await.unwrap();
    let address = door.address.to_string();
    let (status, _, _) = http(&address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"));
    assert_eq!(status, 200);
    /* A home that answers its pings keeps the line well past the dead count. */
    tokio::time::sleep(policy.dead_after() * 3).await;
    assert!(keeper.alive().await, "a pinged home that answers is alive");
    assert_eq!(keeper.state(), ConnectionState::Connected);

    /* Now the home stops answering everything, the socket still open. */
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
    /* Back on the line: the next request dials again behind the same door. */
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

/// Two requests that find the line dead share one dial: the keeper dials
/// outside its lock and both get the same line.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn requests_that_find_the_line_dead_share_one_dial() {
    let home = Home::start();
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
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


/// A test-only stdin owner for browser credential/remount acceptance. It calls
/// the same durable origin/keeper code as the native command; no production IPC.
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
        let reply = match held.open(&root, lines, fingerprint).await {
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
    let keeper = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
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
    let replacement = Arc::new(LineKeeper::new(vec![home.pipe_url()], home.fingerprint.clone()));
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
    let url = held.open(&root, lines.clone(), home.fingerprint.clone()).await.unwrap();
    let address = url.trim_start_matches("http://").trim_end_matches('/');
    let before = std::fs::read(root.join("sealed-origins/origins-v1.json")).unwrap();
    let wrong = if home.fingerprint == "a".repeat(32) { "b".repeat(32) } else { "a".repeat(32) };
    assert!(held.open(&root, lines.clone(), wrong).await.is_err());
    assert_eq!(http(address, &format!("GET /v1/health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n")).0, 200);
    held.close().await;
    let occupied = tokio::net::TcpListener::bind(address).await.unwrap();
    let error = held.open(&root, lines.clone(), home.fingerprint.clone()).await.unwrap_err();
    assert!(error.contains("occupied"));
    assert_eq!(std::fs::read(root.join("sealed-origins/origins-v1.json")).unwrap(), before);
    drop(occupied);
    assert_eq!(held.open(&root, lines.clone(), home.fingerprint.clone()).await.unwrap(), url);
    std::fs::remove_file(root.join("sealed-origins/origins-v1.json")).unwrap();
    assert!(held.open(&root, lines, home.fingerprint.clone()).await.is_err());
    held.close().await;
    std::fs::remove_dir_all(root).unwrap();
}
