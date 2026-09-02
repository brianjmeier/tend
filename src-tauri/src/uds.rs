use std::{
    io::{Read, Write},
    path::Path,
    time::Duration,
};

use serde::{Deserialize, Serialize};

const BRIDGE_UNAVAILABLE_MESSAGE: &str = "The Tend daemon bridge is unavailable.";
const INVALID_REQUEST_MESSAGE: &str = "The Tend daemon request is invalid.";
const MAX_REQUEST_BYTES: usize = 64 * 1024;
/* A 10 MiB machine file expands to roughly 13.4 MiB as base64 inside JSON.
 * Keep every other opaque RPC at the established 64 KiB boundary. */
const MAX_MACHINE_UPLOAD_REQUEST_BYTES: usize = 16 * 1024 * 1024;
const MAX_RPC_PATH_BYTES: usize = 200;
const MAX_RESPONSE_HEADER_BYTES: usize = 16 * 1024;
const MAX_RESPONSE_BYTES: usize = 1024 * 1024;
const RESPONSE_READ_BYTES: usize = 8 * 1024;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "UPPERCASE")]
pub enum DaemonMethod {
    Get,
    Post,
}

impl DaemonMethod {
    fn as_str(self) -> &'static str {
        match self {
            Self::Get => "GET",
            Self::Post => "POST",
        }
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct DaemonRequest {
    pub method: DaemonMethod,
    pub path: String,
    pub body: Option<Vec<u8>>,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DaemonResponse {
    pub status: u16,
    pub content_type: Option<String>,
    pub body: Vec<u8>,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeIssue {
    pub code: &'static str,
    pub message: &'static str,
}

impl BridgeIssue {
    pub(crate) fn invalid_request() -> Self {
        Self {
            code: "bridge-invalid-request",
            message: INVALID_REQUEST_MESSAGE,
        }
    }

    pub(crate) fn unavailable() -> Self {
        Self {
            code: "bridge-unavailable",
            message: BRIDGE_UNAVAILABLE_MESSAGE,
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum RoundTripFailure {
    Refused,
    InvalidRequest,
    Unavailable,
}

impl RoundTripFailure {
    fn issue(self) -> BridgeIssue {
        match self {
            Self::InvalidRequest => BridgeIssue::invalid_request(),
            Self::Refused | Self::Unavailable => BridgeIssue::unavailable(),
        }
    }
}

/// The §7 procedure namespace: `POST /v1/rpc/<name>` where the name is
/// dotted segments of `[A-Za-z0-9_-]`. The bridge checks shape, never
/// meaning — the daemon's procedure table is the authority on which names
/// exist, and an unknown one answers its speakable 400 from over there.
fn is_rpc_path(path: &str) -> bool {
    if path.len() > MAX_RPC_PATH_BYTES || path.contains(['?', '#']) {
        return false;
    }
    let Some(name) = path.strip_prefix("/v1/rpc/") else {
        return false;
    };
    !name.is_empty()
        && name.split('.').all(|segment| {
            !segment.is_empty()
                && segment
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
        })
}

/// The §8 view bundles: `GET /v1/views/<contextId>/<fingerprint>`, the
/// context's own React the renderer imports, immutable per fingerprint. The
/// shape mirrors the daemon's route — a context id of 1-80 characters that
/// opens alphanumeric, then a fingerprint of plain alphanumerics — and the
/// daemon stays the authority on which bundles were actually compiled.
fn is_view_path(path: &str) -> bool {
    if path.len() > MAX_RPC_PATH_BYTES || path.contains(['?', '#']) {
        return false;
    }
    let Some((context_id, fingerprint)) = path
        .strip_prefix("/v1/views/")
        .and_then(|rest| rest.split_once('/'))
    else {
        return false;
    };
    let mut id_bytes = context_id.bytes();
    let Some(first) = id_bytes.next() else {
        return false;
    };
    context_id.len() <= 80
        && first.is_ascii_alphanumeric()
        && id_bytes.all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
        && !fingerprint.is_empty()
        && fingerprint.bytes().all(|byte| byte.is_ascii_alphanumeric())
}

/// The §12 allowlist, whole: the probe, the procedure namespace every verb
/// and action rides, and the §8 view bundles the renderer imports. The
/// board stream is deliberately absent — it rides `native_board_stream`'s
/// own channel, not this unary bridge — and every old-world route is gone
/// with the wire that spoke it.
fn validate_request(request: &DaemonRequest) -> Result<(), BridgeIssue> {
    let is_valid = match (
        request.method,
        request.path.as_str(),
        request.body.as_deref(),
    ) {
        (DaemonMethod::Get, "/v1/health", None) => true,
        (DaemonMethod::Get, path, None) if is_view_path(path) => true,
        (DaemonMethod::Post, path, Some(body)) if is_rpc_path(path) => {
            let limit = if path == "/v1/rpc/machines.upload" {
                MAX_MACHINE_UPLOAD_REQUEST_BYTES
            } else {
                MAX_REQUEST_BYTES
            };
            !body.is_empty() && body.len() <= limit
        }
        _ => false,
    };
    if is_valid {
        Ok(())
    } else {
        Err(BridgeIssue::invalid_request())
    }
}

fn encode_request(request: &DaemonRequest) -> Result<Vec<u8>, BridgeIssue> {
    validate_request(request)?;
    let body = request.body.as_deref().unwrap_or_default();
    let mut encoded = format!(
        "{} {} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nContent-Length: {}\r\n",
        request.method.as_str(),
        request.path,
        body.len()
    )
    .into_bytes();
    if !body.is_empty() {
        encoded.extend_from_slice(b"Content-Type: application/json\r\n");
    }
    encoded.extend_from_slice(b"\r\n");
    encoded.extend_from_slice(body);
    Ok(encoded)
}

fn header_end(response: &[u8]) -> Option<usize> {
    response
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
        .map(|index| index + 4)
}

struct ResponseHead {
    status: u16,
    content_type: Option<String>,
    body_start: usize,
    frame_length: usize,
}

fn parse_response_head(response: &[u8]) -> Result<Option<ResponseHead>, BridgeIssue> {
    let Some(body_start) = header_end(response) else {
        return if response.len() <= MAX_RESPONSE_HEADER_BYTES {
            Ok(None)
        } else {
            Err(BridgeIssue::unavailable())
        };
    };
    if body_start > MAX_RESPONSE_HEADER_BYTES {
        return Err(BridgeIssue::unavailable());
    }
    let headers =
        std::str::from_utf8(&response[..body_start]).map_err(|_| BridgeIssue::unavailable())?;
    let mut lines = headers.split("\r\n");
    let status = lines
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|value| value.parse::<u16>().ok())
        .filter(|status| (100..=599).contains(status))
        .ok_or_else(BridgeIssue::unavailable)?;
    let mut content_type = None;
    let mut content_length = None;
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        if name.eq_ignore_ascii_case("content-type") {
            content_type = Some(value.trim().to_owned());
        } else if name.eq_ignore_ascii_case("content-length") {
            let length = value
                .trim()
                .parse::<usize>()
                .map_err(|_| BridgeIssue::unavailable())?;
            if content_length.replace(length).is_some() {
                return Err(BridgeIssue::unavailable());
            }
        } else if name.eq_ignore_ascii_case("transfer-encoding") {
            return Err(BridgeIssue::unavailable());
        }
    }
    let content_length = content_length.ok_or_else(BridgeIssue::unavailable)?;
    if content_length > MAX_RESPONSE_BYTES {
        return Err(BridgeIssue::unavailable());
    }
    let frame_length = body_start
        .checked_add(content_length)
        .ok_or_else(BridgeIssue::unavailable)?;
    Ok(Some(ResponseHead {
        status,
        content_type,
        body_start,
        frame_length,
    }))
}

fn parse_response(response: &[u8]) -> Result<DaemonResponse, BridgeIssue> {
    let head = parse_response_head(response)?.ok_or_else(BridgeIssue::unavailable)?;
    if response.len() != head.frame_length {
        return Err(BridgeIssue::unavailable());
    }
    Ok(DaemonResponse {
        status: head.status,
        content_type: head.content_type,
        body: response[head.body_start..].to_vec(),
    })
}

fn read_response(reader: &mut impl Read) -> Result<DaemonResponse, BridgeIssue> {
    let mut response = Vec::new();
    let mut buffer = [0_u8; RESPONSE_READ_BYTES];
    loop {
        let head = parse_response_head(&response)?;
        let maximum_read = match head {
            Some(ref head) => {
                if response.len() == head.frame_length {
                    return parse_response(&response);
                }
                if response.len() > head.frame_length {
                    return Err(BridgeIssue::unavailable());
                }
                head.frame_length - response.len()
            }
            None => MAX_RESPONSE_HEADER_BYTES + 1 - response.len(),
        }
        .min(buffer.len());
        let read = reader
            .read(&mut buffer[..maximum_read])
            .map_err(|_| BridgeIssue::unavailable())?;
        if read == 0 {
            return Err(BridgeIssue::unavailable());
        }
        response.extend_from_slice(&buffer[..read]);
    }
}

/// The read budget for a user request. Actions legitimately run for minutes
/// — the first Worker delegation clones a whole monorepo — and a slow answer
/// is not an unreachable service: connecting to a dead socket still fails
/// instantly, and a daemon that dies mid-request closes the stream at once.
/// The timeout only bounds a daemon that is alive but wedged, so it is sized
/// to the longest honest work the daemon performs, not to impatience.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30 * 60);

pub fn round_trip(
    socket_path: &Path,
    request: &DaemonRequest,
) -> Result<DaemonResponse, BridgeIssue> {
    round_trip_classified(socket_path, request, REQUEST_TIMEOUT).map_err(RoundTripFailure::issue)
}

pub(crate) fn round_trip_classified(
    socket_path: &Path,
    request: &DaemonRequest,
    timeout: Duration,
) -> Result<DaemonResponse, RoundTripFailure> {
    validate_request(request).map_err(|_| RoundTripFailure::InvalidRequest)?;
    #[cfg(unix)]
    {
        use std::os::unix::net::UnixStream;

        let mut stream = UnixStream::connect(socket_path).map_err(|error| {
            if matches!(
                error.kind(),
                std::io::ErrorKind::NotFound | std::io::ErrorKind::ConnectionRefused
            ) {
                RoundTripFailure::Refused
            } else {
                RoundTripFailure::Unavailable
            }
        })?;
        stream
            .set_read_timeout(Some(timeout))
            .and_then(|()| stream.set_write_timeout(Some(timeout)))
            .map_err(|_| RoundTripFailure::Unavailable)?;
        stream
            .write_all(&encode_request(request).map_err(|_| RoundTripFailure::InvalidRequest)?)
            .map_err(|_| RoundTripFailure::Unavailable)?;
        read_response(&mut stream).map_err(|_| RoundTripFailure::Unavailable)
    }
    #[cfg(not(unix))]
    {
        let _ = socket_path;
        Err(RoundTripFailure::Unavailable)
    }
}

#[cfg(test)]
mod tests {
    use super::{
        encode_request, is_view_path, parse_response, round_trip_classified, validate_request,
        BridgeIssue, DaemonMethod, DaemonRequest, DaemonResponse, RoundTripFailure,
        MAX_MACHINE_UPLOAD_REQUEST_BYTES, MAX_REQUEST_BYTES, MAX_RPC_PATH_BYTES,
    };

    const CONTEXT_VIEW_SURFACE_SOURCE: &str = include_str!("../../src/context-view-surface.ts");

    fn typescript_string_constant(name: &str) -> &str {
        let anchor = format!("export const {name} =");
        let rest = CONTEXT_VIEW_SURFACE_SOURCE
            .split_once(&anchor)
            .unwrap_or_else(|| panic!("src/context-view-surface.ts no longer declares {name}"))
            .1
            .trim_start()
            .strip_prefix('"')
            .unwrap_or_else(|| panic!("{name} is no longer a double-quoted string"));
        rest.split_once('"')
            .unwrap_or_else(|| panic!("{name} is no longer a double-quoted string"))
            .0
    }

    #[test]
    fn bridge_view_path_mirrors_the_typescript_route_source() {
        let route_pattern = typescript_string_constant("CONTEXT_VIEW_ROUTE_PATTERN");
        assert_eq!(
            route_pattern, "^/v1/views/([A-Za-z0-9][A-Za-z0-9_-]{0,79})/([A-Za-z0-9]+)$",
            "is_view_path and src/context-view-surface.ts disagree about the view route",
        );

        assert!(is_view_path("/v1/views/a/0"));
        assert!(!is_view_path("/v1/views/-a/0"));
        assert!(!is_view_path("/v1/views/a/fingerprint.with.dots"));
    }

    #[test]
    fn bridge_accepts_only_the_probe_the_procedures_and_the_view_bundles() {
        let valid_requests = [
            (DaemonMethod::Get, "/v1/health", None),
            (DaemonMethod::Get, "/v1/views/pr-babysitters/abc123", None),
            (
                DaemonMethod::Post,
                "/v1/rpc/sessions.spawn",
                Some(br#"{"displayName":"PR #15"}"#.as_slice()),
            ),
            (
                DaemonMethod::Post,
                "/v1/rpc/actions.pr-babysitters.babysit-pr",
                Some(br#"{"url":"https://example.test/pr/15"}"#.as_slice()),
            ),
            (
                DaemonMethod::Post,
                "/v1/rpc/draw",
                Some(br#"{"contextId":"workers","view":null}"#.as_slice()),
            ),
        ];
        for (method, path, body) in valid_requests {
            let request = DaemonRequest {
                method,
                path: path.into(),
                body: body.map(<[u8]>::to_vec),
            };
            assert_eq!(
                validate_request(&request),
                Ok(()),
                "expected {path} accepted"
            );
        }

        let oversized_view_id = format!("/v1/views/{}/abc123", "a".repeat(81));
        let oversized_view_path = format!("/v1/views/context/{}", "f".repeat(MAX_RPC_PATH_BYTES));
        let refused_requests = [
            // The stream rides its own channel, never this unary bridge.
            (DaemonMethod::Get, "/v1/board/stream", None),
            // The old world is gone with the wire that spoke it.
            (DaemonMethod::Get, "/v1/sessions", None),
            (DaemonMethod::Get, "/v1/sessions/agent-a/artifacts", None),
            (DaemonMethod::Get, "/v1/contexts/workers/board", None),
            (DaemonMethod::Get, "/v1/contexts/workers/view", None),
            (
                DaemonMethod::Post,
                "/v1/sessions/transfer",
                Some(br#"{}"#.as_slice()),
            ),
            (
                DaemonMethod::Post,
                "/v1/context-builder/start",
                Some(b"".as_slice()),
            ),
            // A procedure call is a POST with a message; anything else is not
            // a procedure call.
            (DaemonMethod::Get, "/v1/rpc/sessions.spawn", None),
            (DaemonMethod::Post, "/v1/rpc/sessions.spawn", None),
            (
                DaemonMethod::Post,
                "/v1/rpc/sessions.spawn",
                Some(b"".as_slice()),
            ),
            (DaemonMethod::Post, "/v1/health", Some(br#"{}"#.as_slice())),
            // A view bundle is a bodiless GET at the daemon's own shape:
            // one context id, one fingerprint, nothing else.
            (
                DaemonMethod::Post,
                "/v1/views/pr-babysitters/abc123",
                Some(br#"{}"#.as_slice()),
            ),
            (DaemonMethod::Get, "/v1/views/pr-babysitters", None),
            (
                DaemonMethod::Get,
                "/v1/views/pr-babysitters/abc123/extra",
                None,
            ),
            (DaemonMethod::Get, "/v1/views/-leading/abc", None),
            (DaemonMethod::Get, "/v1/views/pr.dots/abc", None),
            (DaemonMethod::Get, "/v1/views/a/fp?x=1", None),
            (DaemonMethod::Get, oversized_view_id.as_str(), None),
            (DaemonMethod::Get, oversized_view_path.as_str(), None),
            (DaemonMethod::Get, "/v1/mystery", None),
        ];
        for (method, path, body) in refused_requests {
            let request = DaemonRequest {
                method,
                path: path.into(),
                body: body.map(<[u8]>::to_vec),
            };
            assert_eq!(
                validate_request(&request),
                Err(BridgeIssue {
                    code: "bridge-invalid-request",
                    message: "The Tend daemon request is invalid.",
                }),
                "expected {path} refused",
            );
        }
    }

    #[test]
    fn bridge_bounds_procedure_names_to_the_dotted_shape() {
        let body = Some(br#"{}"#.as_slice().to_vec());
        let refused_paths = [
            "/v1/rpc/",
            "/v1/rpc/.leading",
            "/v1/rpc/trailing.",
            "/v1/rpc/two..dots",
            "/v1/rpc/has/slash",
            "/v1/rpc/percent%2Descape",
            "/v1/rpc/question?mark",
            "/v1/rpc/spaced name",
        ];
        for path in refused_paths {
            let request = DaemonRequest {
                method: DaemonMethod::Post,
                path: path.into(),
                body: body.clone(),
            };
            assert!(
                validate_request(&request).is_err(),
                "expected {path} refused"
            );
        }

        let oversized = DaemonRequest {
            method: DaemonMethod::Post,
            path: format!("/v1/rpc/{}", "a".repeat(MAX_RPC_PATH_BYTES)),
            body: body.clone(),
        };
        assert!(validate_request(&oversized).is_err());

        let accepted = DaemonRequest {
            method: DaemonMethod::Post,
            path: "/v1/rpc/actions.a_context.do-thing".into(),
            body,
        };
        assert_eq!(validate_request(&accepted), Ok(()));
    }

    #[test]
    fn bridge_bounds_opaque_post_bodies_without_parsing_procedures() {
        let at_limit = DaemonRequest {
            method: DaemonMethod::Post,
            path: "/v1/rpc/sessions.spawn".into(),
            body: Some(vec![b'x'; MAX_REQUEST_BYTES]),
        };
        assert_eq!(validate_request(&at_limit), Ok(()));

        let over_limit = DaemonRequest {
            body: Some(vec![b'x'; MAX_REQUEST_BYTES + 1]),
            ..at_limit
        };
        assert_eq!(
            validate_request(&over_limit),
            Err(BridgeIssue {
                code: "bridge-invalid-request",
                message: "The Tend daemon request is invalid.",
            })
        );

        let upload_at_limit = DaemonRequest {
            method: DaemonMethod::Post,
            path: "/v1/rpc/machines.upload".into(),
            body: Some(vec![b'x'; MAX_MACHINE_UPLOAD_REQUEST_BYTES]),
        };
        assert_eq!(validate_request(&upload_at_limit), Ok(()));

        let upload_over_limit = DaemonRequest {
            body: Some(vec![b'x'; MAX_MACHINE_UPLOAD_REQUEST_BYTES + 1]),
            ..upload_at_limit
        };
        assert_eq!(
            validate_request(&upload_over_limit),
            Err(BridgeIssue {
                code: "bridge-invalid-request",
                message: "The Tend daemon request is invalid.",
            })
        );
    }

    #[test]
    fn bridge_forwards_procedure_payloads_exactly() {
        let path = "/v1/rpc/actions.pr-babysitters.babysit-pr";
        let body = br#"{"url":"https://example.test/pr/15","invocationId":"inv-1"}"#.as_slice();
        let request = DaemonRequest {
            method: DaemonMethod::Post,
            path: path.into(),
            body: Some(body.to_vec()),
        };
        let encoded = encode_request(&request).expect("encode request");
        let header_end = super::header_end(&encoded).expect("complete HTTP headers");
        let headers = std::str::from_utf8(&encoded[..header_end]).expect("UTF-8 headers");

        assert!(headers.starts_with(&format!("POST {path} HTTP/1.1\r\n")));
        assert!(headers.contains("Content-Type: application/json\r\n"));
        assert!(headers.contains(&format!("Content-Length: {}\r\n", body.len())));
        assert_eq!(&encoded[header_end..], body);
    }

    #[test]
    fn bridge_rejects_ambiguous_or_incomplete_unary_response_framing() {
        let cases = [
            (
                "missing content length",
                b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{}".as_slice(),
            ),
            (
                "duplicate content length",
                b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nContent-Length: 2\r\n\r\n{}".as_slice(),
            ),
            (
                "short body",
                b"HTTP/1.1 200 OK\r\nContent-Length: 3\r\n\r\n{}".as_slice(),
            ),
            (
                "surplus body",
                b"HTTP/1.1 200 OK\r\nContent-Length: 1\r\n\r\n{}".as_slice(),
            ),
            (
                "content length plus transfer encoding",
                b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nTransfer-Encoding: chunked\r\n\r\n{}"
                    .as_slice(),
            ),
            (
                "chunked transfer encoding",
                b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2\r\n{}\r\n0\r\n\r\n"
                    .as_slice(),
            ),
        ];

        for (name, raw) in cases {
            assert_eq!(
                parse_response(raw),
                Err(BridgeIssue::unavailable()),
                "expected {name} to be rejected",
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn bridge_returns_a_complete_length_delimited_response_without_waiting_for_eof() {
        use std::{
            io::{Read, Write},
            os::unix::net::UnixListener,
            sync::mpsc,
            thread,
            time::{Duration, Instant, SystemTime},
        };

        let socket_path = std::env::temp_dir().join(format!(
            "tend-uds-{}-{}.sock",
            std::process::id(),
            SystemTime::now()
                .duration_since(SystemTime::UNIX_EPOCH)
                .expect("current time")
                .as_nanos(),
        ));
        let listener = UnixListener::bind(&socket_path).expect("bind test socket");
        let (release_server, hold_connection) = mpsc::channel();
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept request");
            let mut request = [0_u8; 1024];
            stream.read(&mut request).expect("read request");
            stream
                .write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}",
                )
                .expect("write response");
            hold_connection
                .recv_timeout(Duration::from_secs(2))
                .expect("client returned while connection remained open");
        });

        let read_timeout = Duration::from_millis(500);
        let started = Instant::now();
        let response = round_trip_classified(
            &socket_path,
            &DaemonRequest {
                method: DaemonMethod::Get,
                path: "/v1/health".into(),
                body: None,
            },
            read_timeout,
        );
        let elapsed = started.elapsed();

        release_server.send(()).expect("release held-open server");
        server.join().expect("join test server");
        std::fs::remove_file(&socket_path).expect("remove test socket");
        assert_eq!(
            response,
            Ok(DaemonResponse {
                status: 200,
                content_type: Some("application/json".into()),
                body: b"{}".to_vec(),
            }),
        );
        assert!(
            elapsed < read_timeout,
            "complete response waited {elapsed:?} for the {read_timeout:?} read timeout",
        );
    }

    #[cfg(unix)]
    #[test]
    fn post_write_timeout_close_truncation_and_malformed_response_are_ambiguous() {
        use std::{
            io::{Read, Write},
            os::unix::net::UnixListener,
            sync::mpsc,
            thread,
            time::{Duration, SystemTime},
        };

        let cases: [(&str, Option<&[u8]>, Duration); 4] = [
            ("read timeout", None, Duration::from_millis(100)),
            ("early close", None, Duration::ZERO),
            (
                "truncated response",
                Some(b"HTTP/1.1 200 OK\r\nContent-Length: 20\r\n\r\n{}"),
                Duration::ZERO,
            ),
            (
                "malformed response",
                Some(b"this is not an HTTP response"),
                Duration::ZERO,
            ),
        ];

        for (index, (name, response, hold)) in cases.into_iter().enumerate() {
            let socket_path = std::env::temp_dir().join(format!(
                "tend-uds-ambiguous-{}-{}-{index}.sock",
                std::process::id(),
                SystemTime::now()
                    .duration_since(SystemTime::UNIX_EPOCH)
                    .expect("current time")
                    .as_nanos(),
            ));
            let listener = UnixListener::bind(&socket_path).expect("bind test socket");
            let response = response.map(<[u8]>::to_vec);
            let request = DaemonRequest {
                method: DaemonMethod::Post,
                path: "/v1/rpc/host.reload".into(),
                body: Some(br#"{"contextId":"workers","invocationId":"reload-1"}"#.to_vec()),
            };
            let expected_request_bytes = encode_request(&request).expect("encode request").len();
            let (request_seen, seen) = mpsc::channel();
            let server = thread::spawn(move || {
                let (mut stream, _) = listener.accept().expect("accept request");
                let mut request_bytes = Vec::new();
                while request_bytes.len() < expected_request_bytes {
                    let mut buffer = [0_u8; 1024];
                    let read = stream.read(&mut buffer).expect("read request");
                    assert!(read > 0, "client wrote the complete request");
                    request_bytes.extend_from_slice(&buffer[..read]);
                }
                request_seen.send(()).expect("record request write");
                if let Some(response) = response {
                    stream.write_all(&response).expect("write broken response");
                }
                thread::sleep(hold);
            });

            let result = round_trip_classified(&socket_path, &request, Duration::from_millis(20));

            seen.recv_timeout(Duration::from_secs(1))
                .expect("server observed the complete client write");
            server.join().expect("join test server");
            std::fs::remove_file(&socket_path).expect("remove test socket");
            assert_eq!(
                result,
                Err(RoundTripFailure::Unavailable),
                "{name} after the request write must remain ambiguous",
            );
        }
    }
}
